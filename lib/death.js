// Pure death-analysis functions. Candles are CoinGecko OHLCV rows: [t, open, high, low, close, volumeUsd].
const DAY = 86400;
const asc = (l) => [...l].sort((a, b) => a[0] - b[0]);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export const CAUSES = {
  rug: { name: 'Sudden Collapse', blurb: 'Price fell 75%+ within two days: the signature of a liquidity pull or coordinated dump.' },
  whale: { name: 'Choked by Whales', blurb: 'Top 10 wallets (not counting liquidity pools) hold half or more of supply. Few hands, no exit.' },
  ghost: { name: 'Ghost Pool', blurb: 'Under $250 traded in the last 30 days. The pool is still there; nobody comes.' },
  bleed: { name: 'Slow Bleed', blurb: 'Volume drained away over weeks until nobody was left to trade with.' },
};

// Life story from daily candles. Returns null when there is too little history.
export function analyzeLife(daily, { now = Date.now() / 1000, minPeakVol = 25000 } = {}) {
  const c = asc(daily).filter((r) => r[4] > 0);
  if (c.length < 5) return null;
  let pi = 0, ai = 0;
  c.forEach((r, i) => {
    if (r[5] > c[pi][5]) pi = i;
    if (r[4] > c[ai][4]) ai = i;
  });
  const peakVol = c[pi][5];
  const last = c[c.length - 1];
  const floor = Math.max(peakVol * 0.01, 100);

  // Time of death: start of the final run (after peak volume) where daily volume never again reaches 1% of peak.
  let di = -1;
  for (let i = c.length - 1; i > pi; i--) {
    if (c[i][5] >= floor) break;
    di = i;
  }
  const deathT = di >= 0 ? c[di][0] : last[0] + DAY;
  const daysDead = (now - deathT) / DAY;

  // Largest 2-day close-to-close drop between ATH and a few days after death.
  const end = di >= 0 ? Math.min(c.length - 1, di + 3) : c.length - 1;
  let maxDrop = 0, maxDropT = c[ai][0];
  for (let i = Math.max(1, ai); i <= end; i++) {
    const ref = Math.max(c[i - 1][4], i > 1 ? c[i - 2][4] : 0);
    const d = 1 - c[i][4] / ref;
    if (d > maxDrop) { maxDrop = d; maxDropT = c[i][0]; }
  }
  const drawdown = 1 - last[4] / c[ai][4];
  const dead = peakVol >= minPeakVol && drawdown >= 0.9 && daysDead >= 7;
  return {
    dead,
    bornT: c[0][0],
    athT: c[ai][0],
    athClose: c[ai][4],
    lastClose: last[4],
    lastActiveT: last[0],
    peakVolT: c[pi][0],
    peakVol,
    totalVol: c.reduce((s, r) => s + r[5], 0),
    deathT,
    daysDead,
    drawdown,
    maxDrop,
    maxDropT,
    bleedDays: (deathT - c[pi][0]) / DAY,
  };
}

// recentVol: pool volume (USD) over the last 30 days.
export function causeOfDeath(life, top10Pct, now = Date.now() / 1000, recentVol = Infinity) {
  if (life.maxDrop >= 0.75) return 'rug';
  if (top10Pct >= 50) return 'whale';
  if (now - life.lastActiveT > 30 * DAY || recentVol < 250) return 'ghost';
  return 'bleed';
}

// Resample a series to k points by linear interpolation.
export function resample(v, k = 24) {
  if (!v.length) return Array(k).fill(0);
  if (v.length === 1) return Array(k).fill(v[0]);
  return Array.from({ length: k }, (_, i) => {
    const x = (i * (v.length - 1)) / (k - 1), a = Math.floor(x), f = x - a;
    return v[a] * (1 - f) + (v[Math.min(a + 1, v.length - 1)] ?? v[a]) * f;
  });
}

// Fingerprint of the last n candles (shape is scale-free) plus position against the whole
// history passed in (`candles` may hold more than n rows: ATH and peak volume use all of it).
export function fingerprint(candles, { n = 30, holders = [], top10 = null } = {}) {
  const all = asc(candles);
  const c = all.slice(-n);
  if (c.length < 4) return null;
  const pMax = Math.max(...c.map((r) => r[2] || r[4])), vMax = Math.max(...c.map((r) => r[5])) || 1;
  const price = resample(c.map((r) => r[4] / pMax));
  const vol = resample(c.map((r) => Math.sqrt(r[5] / vMax)));
  const tail = c.slice(-3).reduce((s, r) => s + r[5], 0) / Math.min(3, c.length);
  const h = holders.filter(([t]) => t <= c[c.length - 1][0] + DAY && t >= c[0][0] - DAY).map(([, n]) => n);
  const hMax = h.length ? Math.max(...h) : 0;
  const ath = Math.max(...all.map((r) => r[4])), lifeVol = Math.max(...all.map((r) => r[5])) || 1;
  return {
    price,
    vol,
    athDrawdown: clamp(1 - c[c.length - 1][4] / ath),
    lifeVolDecay: clamp(-Math.log10((tail + 1) / (lifeVol + 1)) / 3),
    volLevel: clamp((Math.log10(tail + 1) - 2) / 4), // $100/candle = 0, $1M = 1. A token still trading millions is not in its final days.
    drawdown: clamp(1 - c[c.length - 1][4] / pMax),
    volDecay: clamp(-Math.log10((tail + 1) / (vMax + 1)) / 3),
    holderDrop: hMax ? clamp(1 - h[h.length - 1] / hMax) : null,
    top10: top10 == null ? null : clamp(top10 / 100),
  };
}

const rmse = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0) / a.length);

// 0..100: how closely a living fingerprint matches a dead one's final days.
export function resemblance(live, dead) {
  // Lifetime position (how far from the top, how much trading is left) weighs double: shape alone
  // makes any healthy token's dip look like a dead token's last month.
  // Weights calibrated so dead tokens' final days match each other (leave-one-out median ~66) while
  // liquid tokens (JUP, BONK, WIF, PYTH, JLP) score under 35.
  const W = { athDrawdown: 2, lifeVolDecay: 2, volLevel: 4, drawdown: 1, volDecay: 1, holderDrop: 0.5, top10: 0.5 };
  const feats = Object.keys(W).filter((k) => live[k] != null && dead[k] != null);
  const wsum = feats.reduce((s, k) => s + W[k], 0);
  const featDist = wsum ? feats.reduce((s, k) => s + W[k] * Math.abs(live[k] - dead[k]), 0) / wsum : 0.5;
  const dist = 0.2 * rmse(live.price, dead.price) + 0.1 * rmse(live.vol, dead.vol) + 0.7 * featDist;
  return Math.round(100 * clamp(1 - dist / 0.25));
}

// Plain-language warning signs, each tied to a number.
const below = (decay) => { const p = 100 * (1 - 10 ** (-3 * decay)); return p >= 99 ? (Math.floor(p * 10) / 10).toFixed(1) : p.toFixed(0); };
export function warningSigns(fp) {
  const s = [];
  if (fp.athDrawdown >= 0.7) s.push({ level: fp.athDrawdown >= 0.9 ? 'high' : 'mid', text: `Price is ${(fp.athDrawdown * 100).toFixed(0)}% below its all-time high` });
  if (fp.lifeVolDecay >= 0.5) s.push({ level: fp.lifeVolDecay >= 0.66 ? 'high' : 'mid', text: `Volume is ${below(fp.lifeVolDecay)}% below its best period` });
  if (fp.drawdown >= 0.5) s.push({ level: fp.drawdown >= 0.8 ? 'high' : 'mid', text: `Price is ${(fp.drawdown * 100).toFixed(0)}% below its high in this window` });
  if (fp.volDecay >= 0.33) s.push({ level: fp.volDecay >= 0.66 ? 'high' : 'mid', text: `Recent volume is ${below(fp.volDecay)}% below the window's peak` });
  if (fp.holderDrop != null && fp.holderDrop >= 0.1) s.push({ level: fp.holderDrop >= 0.3 ? 'high' : 'mid', text: `Holder count is down ${(fp.holderDrop * 100).toFixed(0)}% from its peak` });
  if (fp.top10 != null && fp.top10 >= 0.35) s.push({ level: fp.top10 >= 0.5 ? 'high' : 'mid', text: `Top 10 wallets hold ${(fp.top10 * 100).toFixed(0)}% of supply` });
  return s;
}

// Key moments for the Death Replay timeline.
export function replayEvents(daily, holders, life) {
  const c = asc(daily);
  const ev = [];
  const fmtPct = (x) => `${(x * 100).toFixed(0)}%`;
  ev.push({ t: life.athT, kind: 'ath', text: `All-time high close: $${sig(life.athClose)}` });
  ev.push({ t: life.peakVolT, kind: 'peak', text: `Peak trading day: $${usd(life.peakVol)} volume` });
  const q = c.find((r) => r[0] > life.peakVolT && r[5] < life.peakVol * 0.25);
  if (q) ev.push({ t: q[0], kind: 'vol', text: `Volume falls below 25% of peak` });
  const half = c.find((r) => r[0] > life.athT && r[4] < life.athClose * 0.5);
  if (half) ev.push({ t: half[0], kind: 'price', text: `Price halves from its high` });
  if (life.maxDrop >= 0.3) ev.push({ t: life.maxDropT, kind: 'crash', text: `Biggest 2-day crash: -${fmtPct(life.maxDrop)}` });
  if (holders.length > 2) {
    let hi = 0;
    holders.forEach((h, i) => { if (h[1] > holders[hi][1]) hi = i; });
    ev.push({ t: holders[hi][0], kind: 'holders', text: `Holder count peaks at ${holders[hi][1].toLocaleString('en-US')}` });
    const exit = holders.find((h, i) => i > hi && h[1] < holders[hi][1] * 0.8);
    if (exit) ev.push({ t: exit[0], kind: 'holders', text: `20% of holders have left` });
  }
  ev.push({ t: life.deathT, kind: 'death', text: `Time of death: daily volume never again reaches 1% of peak` });
  return ev.sort((a, b) => a.t - b.t);
}

export function sig(x) {
  if (!x) return '0';
  return x >= 1 ? x.toFixed(2) : x.toPrecision(3);
}
export function usd(x) {
  const a = Math.abs(x);
  return a >= 1e9 ? (x / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : a >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : x.toFixed(0);
}
