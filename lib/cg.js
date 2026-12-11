// CoinGecko onchain API client: throttled, retrying, with a disk cache.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import './env.js';

const KEY = process.env.COINGECKO_API_KEY;
const DEMO = (process.env.COINGECKO_PLAN || 'pro').toLowerCase() === 'demo';
const BASE = DEMO ? 'https://api.coingecko.com/api/v3/onchain' : 'https://pro-api.coingecko.com/api/v3/onchain';
const HEADER = DEMO ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key';
const CACHE = path.resolve('.cache');
const GAP_MS = DEMO ? 2100 : 140; // stays under 500 req/min (Analyst) or 30 req/min (Demo)

export const hasKey = Boolean(KEY);
export const NET = 'solana';

let queue = Promise.resolve();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function slot() {
  const p = queue.then(() => sleep(GAP_MS));
  queue = p;
  return p;
}

export async function cg(p, { ttl = 300 } = {}) {
  const file = path.join(CACHE, createHash('sha1').update(p).digest('hex') + '.json');
  try {
    const st = await fs.stat(file);
    if (Date.now() - st.mtimeMs < ttl * 1000) return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {}
  if (!KEY) throw new Error('COINGECKO_API_KEY is not set (see .env.example)');
  let last = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    await slot();
    let r, j;
    try {
      r = await fetch(BASE + p, { headers: { [HEADER]: KEY, accept: 'application/json' } });
      j = await r.json();
    } catch (e) {
      last = e.message;
      await sleep(800 * (attempt + 1));
      continue;
    }
    const code = j?.status?.error_code;
    if (r.status === 429 || r.status >= 500 || code === 408 || code === 429) {
      last = `${r.status} ${code || ''}`;
      await sleep(1200 * (attempt + 1));
      continue;
    }
    if (!r.ok || code) {
      const err = new Error(`CoinGecko ${r.status}: ${j?.status?.error_message || j?.errors?.[0]?.title || 'error'} (${p.split('?')[0]})`);
      err.status = r.status;
      throw err;
    }
    await fs.mkdir(CACHE, { recursive: true });
    await fs.writeFile(file, JSON.stringify(j));
    return j;
  }
  throw new Error(`CoinGecko retries exhausted (${last}) for ${p.split('?')[0]}`);
}

const ohlcvList = (j) => j?.data?.attributes?.ohlcv_list || [];

// Daily candles for a pool, paged back up to `pages` x 180 days. Returned ascending.
export async function dailyCandles(pool, { pages = 4, ttl = 3600 } = {}) {
  const out = new Map();
  let before = '';
  for (let i = 0; i < pages; i++) {
    const j = await cg(`/networks/${NET}/pools/${pool}/ohlcv/day?aggregate=1&limit=1000&currency=usd${before}`, { ttl });
    const l = ohlcvList(j);
    if (!l.length) break;
    for (const r of l) out.set(r[0], r);
    const oldest = Math.min(...l.map((r) => r[0]));
    if (l.length < 170) break;
    before = `&before_timestamp=${oldest}`;
  }
  return [...out.values()].sort((a, b) => a[0] - b[0]);
}

export async function hourCandles(pool, { before, limit = 240, aggregate = 1, ttl = 600 } = {}) {
  const b = before ? `&before_timestamp=${Math.floor(before)}` : '';
  const j = await cg(`/networks/${NET}/pools/${pool}/ohlcv/hour?aggregate=${aggregate}&limit=${limit}&currency=usd${b}`, { ttl });
  return ohlcvList(j).sort((a, b) => a[0] - b[0]);
}

export const poolInfo = (pool, ttl = 300) => cg(`/networks/${NET}/pools/${pool}?include=base_token`, { ttl }).then((j) => j.data);
export const tokenInfo = (mint, ttl = 3600) => cg(`/networks/${NET}/tokens/${mint}/info`, { ttl }).then((j) => j.data.attributes);
export const tokenPools = (mint, ttl = 600) => cg(`/networks/${NET}/tokens/${mint}/pools?page=1`, { ttl }).then((j) => j.data || []);
export const holdersChart = (mint, days = 'max', ttl = 3600) =>
  cg(`/networks/${NET}/tokens/${mint}/holders_chart?days=${days}`, { ttl })
    .then((j) => (j.data?.attributes?.token_holders_list || []).map(([t, n]) => [Date.parse(t) / 1000, n]).sort((a, b) => a[0] - b[0]))
    .catch(() => []);
// Top-10 share of supply held by wallets other than liquidity pools (an LP holding dumped supply is not a whale).
export const topHolders = (mint, ttl = 3600) =>
  cg(`/networks/${NET}/tokens/${mint}/top_holders?holders=20`, { ttl })
    .then((j) => {
      const h = j.data?.attributes?.holders || [];
      const lp = h.filter((x) => x.label === 'LP').reduce((s, x) => s + +x.percentage, 0);
      const top10 = h.filter((x) => x.label !== 'LP').slice(0, 10).reduce((s, x) => s + +x.percentage, 0);
      return h.length ? { top10, lp } : null;
    })
    .catch(() => null);
export const megafilter = (qs, ttl = 3600) => cg(`/pools/megafilter?networks=${NET}&${qs}`, { ttl }).then((j) => j.data || []);

export const isAddress = (s) => typeof s === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
