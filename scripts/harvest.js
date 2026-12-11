// Builds data/graveyard.json and data/replays/*.json from CoinGecko onchain data.
// Usage: npm run harvest   (needs COINGECKO_API_KEY)
import fs from 'node:fs/promises';
import { megafilter, dailyCandles, hourCandles, tokenInfo, tokenPools, holdersChart, topHolders, hasKey } from '../lib/cg.js';
import { analyzeLife, causeOfDeath, fingerprint, replayEvents } from '../lib/death.js';

if (!hasKey) {
  console.error('Set COINGECKO_API_KEY in .env first.');
  process.exit(1);
}
const MAX_GRAVES = Number(process.env.MAX_GRAVES || 72);
const now = Date.now() / 1000;
const STABLE = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);

const DEXES = ['pumpswap', 'raydium', 'raydium-cpmm', 'meteora', 'orca'];
const BASE_Q = 'reserve_in_usd_max=8000&h24_volume_usd_max=200&fdv_usd_min=2000&fdv_usd_max=5000000&sort=h24_tx_count_desc';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function candidates() {
  const seen = new Map();
  for (const dex of DEXES) {
    for (let page = 1; page <= 5; page++) {
      let pools = [];
      try { pools = await megafilter(`dexes=${dex}&${BASE_Q}&page=${page}`); } catch (e) { log('megafilter', dex, page, e.message); break; }
      if (!pools.length) break;
      for (const p of pools) {
        const a = p.attributes;
        const mint = p.relationships.base_token.data.id.replace(/^solana_/, '');
        if (STABLE.has(mint) || seen.has(mint)) continue;
        if (now - Date.parse(a.pool_created_at) / 1000 < 14 * 86400) continue;
        seen.set(mint, { mint, pool: a.address, name: a.name, dex: p.relationships.dex.data.id, createdAt: a.pool_created_at });
      }
    }
    log(`${dex}: ${seen.size} candidate tokens so far`);
  }
  return [...seen.values()];
}

async function examine(c) {
  const daily = await dailyCandles(c.pool, { ttl: 86400 });
  const life = analyzeLife(daily, { now });
  if (!life?.dead) return null;
  // The token must be dead everywhere, not just in this pool.
  const pools = await tokenPools(c.mint, 86400);
  const maxReserve = Math.max(0, ...pools.map((p) => +p.attributes.reserve_in_usd || 0));
  const vol24 = pools.reduce((s, p) => s + (+p.attributes.volume_usd?.h24 || 0), 0);
  if (maxReserve > 50000 || vol24 > 5000) return null;
  return { ...c, daily, life, maxReserve, vol24 };
}

async function bury(g) {
  const [info, holders, th] = await Promise.all([tokenInfo(g.mint, 86400).catch(() => ({})), holdersChart(g.mint, 'max', 86400), topHolders(g.mint, 86400)]);
  const top10 = th ? th.top10 : null;
  const recentVol = g.daily.filter((r) => r[0] > now - 30 * 86400).reduce((s, r) => s + r[5], 0);
  const cause = causeOfDeath(g.life, top10 ?? 0, now, recentVol);
  const hourly = await hourCandles(g.pool, { before: Math.min(now, g.life.deathT + 3 * 86400), limit: 24 * 12, ttl: 86400 }).catch(() => []);
  const preDeath = g.daily.filter((r) => r[0] <= g.life.deathT);
  const fp = fingerprint(preDeath, { holders, top10 });
  const id = g.pool;
  const symbol = (info.symbol || g.name.split(' / ')[0]).slice(0, 14);
  const grave = {
    id,
    pool: g.pool,
    mint: g.mint,
    symbol,
    name: info.name || symbol,
    image: info.image?.small || info.image_url || null,
    dex: g.dex,
    cause,
    bornT: Math.min(Date.parse(g.createdAt) / 1000, g.life.bornT),
    deathT: g.life.deathT,
    athClose: g.life.athClose,
    lastClose: g.life.lastClose,
    drawdown: g.life.drawdown,
    maxDrop: g.life.maxDrop,
    peakVol: g.life.peakVol,
    totalVol: g.life.totalVol,
    bleedDays: g.life.bleedDays,
    daysDead: g.life.daysDead,
    reserveNow: g.maxReserve,
    vol24Now: g.vol24,
    holdersNow: info.holders?.count ?? null,
    holdersPeak: holders.length ? Math.max(...holders.map((h) => h[1])) : null,
    top10,
    lpShare: th ? th.lp : null,
    recentVol,
    mintAuthority: info.mint_authority ?? null,
    freezeAuthority: info.freeze_authority ?? null,
    fp,
  };
  const replay = { grave, daily: g.daily, hourly, holders, events: replayEvents(g.daily, holders, g.life), fetchedAt: new Date().toISOString() };
  await fs.writeFile(`data/replays/${id}.json`, JSON.stringify(replay));
  return grave;
}

const cands = await candidates();
log(`examining ${cands.length} candidates`);
const dead = [];
for (const c of cands) {
  try {
    const g = await examine(c);
    if (g) { dead.push(g); log(`  ✝ ${g.name}  peak vol $${Math.round(g.life.peakVol)}  -${(g.life.drawdown * 100).toFixed(1)}%`); }
  } catch (e) { log('skip', c.name, e.message); }
}
dead.sort((a, b) => b.life.peakVol - a.life.peakVol);
const graves = [];
for (const g of dead.slice(0, MAX_GRAVES)) {
  try { graves.push(await bury(g)); } catch (e) { log('bury failed', g.name, e.message); }
}
await fs.writeFile('data/graveyard.json', JSON.stringify({ source: 'CoinGecko API (onchain, Solana)', harvestedAt: new Date().toISOString(), count: graves.length, graves }, null, 1));
log(`buried ${graves.length} tokens -> data/graveyard.json`);
