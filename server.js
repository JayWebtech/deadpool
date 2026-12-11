// DEADPOOL server: static files + API. Keeps the CoinGecko key server-side.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import './lib/env.js';
import { hasKey, isAddress, tokenPools, tokenInfo, holdersChart, topHolders, hourCandles, dailyCandles } from './lib/cg.js';
import { fingerprint, resemblance, warningSigns, CAUSES } from './lib/death.js';

const PORT = Number(process.env.PORT || 8787);
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const PUB = path.resolve('public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

let yard = null;
async function graveyard() {
  if (!yard) yard = JSON.parse(await fs.readFile('data/graveyard.json', 'utf8'));
  return yard;
}

// Analyse a living token and rank the graves whose final days it most resembles.
async function compare(mint) {
  const pools = await tokenPools(mint, 120);
  if (!pools.length) throw Object.assign(new Error('No Solana pools found for this token on CoinGecko'), { status: 404 });
  const top = pools.reduce((a, b) => (+b.attributes.reserve_in_usd > +a.attributes.reserve_in_usd ? b : a));
  const a = top.attributes;
  const ageDays = (Date.now() - Date.parse(a.pool_created_at)) / 864e5;
  const [info, holders, th] = await Promise.all([tokenInfo(mint, 600).catch(() => ({})), holdersChart(mint, ageDays < 25 ? '30' : 'max', 600), topHolders(mint, 600)]);
  const young = ageDays < 20;
  const history = young ? await hourCandles(a.address, { aggregate: 4, limit: 180, ttl: 120 }) : await dailyCandles(a.address, { pages: 3, ttl: 600 });
  const candles = history.slice(-30);
  const top10 = th ? th.top10 : null;
  const fp = fingerprint(history, { holders, top10 });
  if (!fp) throw Object.assign(new Error('Not enough trading history to compare yet'), { status: 422 });
  const { graves } = await graveyard();
  const matches = graves
    .filter((g) => g.fp)
    .map((g) => ({ id: g.id, symbol: g.symbol, name: g.name, cause: g.cause, score: resemblance(fp, g.fp), price: g.fp.price, vol: g.fp.vol }))
    .sort((x, y) => y.score - x.score)
    .slice(0, 5);
  return {
    token: {
      mint,
      pool: a.address,
      poolName: a.name,
      symbol: info.symbol || a.name.split(' / ')[0],
      name: info.name || a.name,
      image: info.image?.small || null,
      priceUsd: +a.base_token_price_usd,
      reserveUsd: +a.reserve_in_usd,
      fdvUsd: +a.fdv_usd || null,
      vol24: +a.volume_usd?.h24 || 0,
      change24: +a.price_change_percentage?.h24 || 0,
      buys24: a.transactions?.h24?.buys ?? null,
      sells24: a.transactions?.h24?.sells ?? null,
      holders: info.holders?.count ?? null,
      top10,
      lpShare: th ? th.lp : null,
      mintAuthority: info.mint_authority ?? null,
      freezeAuthority: info.freeze_authority ?? null,
      ageDays,
    },
    resolution: young ? '4h' : '1d',
    fp,
    candles,
    signs: warningSigns(fp),
    matches,
    risk: matches[0]?.score ?? 0,
  };
}

// SPL token mints held by a wallet (classic Token + Token-2022), via Solana JSON-RPC.
async function holdings(owner) {
  const programs = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
  const out = [];
  for (const programId of programs) {
    const r = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenAccountsByOwner', params: [owner, { programId }, { encoding: 'jsonParsed' }] }),
    });
    const j = await r.json();
    if (j.error) throw new Error(`Solana RPC: ${j.error.message}`);
    for (const acc of j.result?.value || []) {
      const info = acc.account.data.parsed.info;
      if (+info.tokenAmount.uiAmount > 0) out.push({ mint: info.mint, amount: +info.tokenAmount.uiAmount });
    }
  }
  return out;
}

async function scan(owner) {
  const held = (await holdings(owner)).filter((h) => h.mint !== 'So11111111111111111111111111111111111111112');
  // The CoinGecko client's queue still spaces requests; parallel compares only overlap the waiting.
  const results = await Promise.all(
    held.slice(0, 20).map(async (h) => {
      try {
        const c = await compare(h.mint);
        return { mint: h.mint, amount: h.amount, symbol: c.token.symbol, risk: c.risk, top: c.matches[0], signs: c.signs, valueUsd: h.amount * c.token.priceUsd };
      } catch (e) {
        return { mint: h.mint, amount: h.amount, error: e.message };
      }
    }),
  );
  return { owner, count: held.length, scanned: results.length, results: results.sort((a, b) => (b.risk ?? -1) - (a.risk ?? -1)) };
}

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', name, arg]
  const [, name, arg] = parts;
  if (name === 'graveyard') return send(res, 200, { ...(await graveyard()), causes: CAUSES, live: hasKey });
  if (name === 'replay') {
    if (!isAddress(arg)) return send(res, 400, { error: 'Bad pool address' });
    try {
      return send(res, 200, JSON.parse(await fs.readFile(`data/replays/${arg}.json`, 'utf8')));
    } catch {
      return send(res, 404, { error: 'No replay for this grave' });
    }
  }
  if (name === 'compare') {
    if (!isAddress(arg)) return send(res, 400, { error: 'Paste a Solana token mint address' });
    if (!hasKey) return send(res, 503, { error: 'Live comparison needs COINGECKO_API_KEY in .env' });
    return send(res, 200, await compare(arg));
  }
  if (name === 'scan') {
    if (!isAddress(arg)) return send(res, 400, { error: 'Bad wallet address' });
    if (!hasKey) return send(res, 503, { error: 'Wallet scan needs COINGECKO_API_KEY in .env' });
    return send(res, 200, await scan(arg));
  }
  return send(res, 404, { error: 'Unknown endpoint' });
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      const file = path.join(PUB, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
      if (!file.startsWith(PUB)) return send(res, 403, 'Forbidden', 'text/plain');
      const body = await fs.readFile(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'EISDIR') return send(res, 404, 'Not found', 'text/plain');
      console.error(e.message);
      send(res, e.status && e.status < 600 ? e.status : 500, { error: e.message });
    }
  })
  .listen(PORT, () => console.log(`DEADPOOL rising at http://localhost:${PORT}  (CoinGecko key: ${hasKey ? 'loaded' : 'missing, bundled data only'})`));
