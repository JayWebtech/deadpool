import { createWorld, CAUSE_COLOR } from './scene.js';

const $ = (s, el = document) => el.querySelector(s);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const usd = (x) => (x == null || isNaN(x) ? '–' : '$' + (Math.abs(x) >= 1e9 ? (x / 1e9).toFixed(2) + 'B' : Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : Math.abs(x) >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : x.toFixed(x < 10 ? 2 : 0)));
const price = (x) => (x == null ? '–' : '$' + (x >= 1 ? x.toFixed(3) : x.toPrecision(3)));
const pct = (x, d = 1) => (x == null ? '–' : (x * 100).toFixed(d) + '%');
const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const days = (s) => Math.round(s / 86400);
const short = (a) => a.slice(0, 4) + '…' + a.slice(-4);

async function api(path) {
  const r = await fetch(path);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
function toast(msg, ok) {
  const el = document.createElement('div');
  el.className = 'toast' + (ok ? ' ok' : '');
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 6000);
}

let DATA, CAUSES, world;
const hidden = new Set();
let query = '';

const panel = $('#panel'), body = $('#panelBody');
function openPanel(html) {
  stopReplay();
  body.innerHTML = html;
  panel.hidden = false;
  panel.scrollTop = 0;
}
function closePanel() {
  stopReplay();
  panel.hidden = true;
  world.hideCandle();
}
$('.close', panel).onclick = closePanel;
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) closePanel(); });

function applyFilter() {
  const q = query.toLowerCase();
  world.filter((g) => !hidden.has(g.cause) && (!q || g.symbol.toLowerCase().includes(q) || g.name.toLowerCase().includes(q) || g.mint.toLowerCase() === q || g.pool.toLowerCase() === q));
}

// ---------- Death Replay ----------
let replay = null; // {data, mode, playT, raf, ...}

function windowFor(data, mode) {
  const g = data.grave;
  if (mode === 'hourly' && data.hourly?.length > 6) return { candles: data.hourly, step: 3600 };
  if (mode === 'life') return { candles: data.daily, step: 86400 };
  const from = Math.min(g.deathT - 21 * 86400, g.deathT - (g.bleedDays + 10) * 86400);
  const to = g.deathT + 12 * 86400;
  const c = data.daily.filter((r) => r[0] >= from && r[0] <= to);
  return { candles: c.length > 4 ? c : data.daily, step: 86400 };
}

function drawReplay(cv, data, mode, playT) {
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const x = cv.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, W, H);
  const { candles, step } = windowFor(data, mode);
  if (!candles.length) return;
  const g = data.grave;
  const t0 = candles[0][0], t1 = candles[candles.length - 1][0] + step;
  const L = 44, R = 8, X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const P = { top: 18, h: H * 0.42 }, V = { top: 18 + H * 0.42 + 12, h: H * 0.2 }, Hd = { top: 18 + H * 0.62 + 24, h: H * 0.16 };
  const lp = candles.map((r) => Math.log10(Math.max(r[4], 1e-12)));
  const pMin = Math.min(...lp), pMax = Math.max(...lp) || pMin + 1;
  const vMax = Math.max(...candles.map((r) => r[5])) || 1;
  const hs = data.holders.filter((h) => h[0] >= t0 - 7 * 86400 && h[0] <= t1 + 7 * 86400);
  const hMin = hs.length ? Math.min(...hs.map((h) => h[1])) : 0, hMax = hs.length ? Math.max(...hs.map((h) => h[1])) : 1;
  const Yp = (v) => P.top + P.h - ((v - pMin) / (pMax - pMin || 1)) * P.h;
  const Yh = (v) => Hd.top + Hd.h - ((v - hMin) / (hMax - hMin || 1)) * Hd.h;

  // labels and grid
  x.font = '10px "IBM Plex Mono", monospace';
  x.fillStyle = 'rgba(232,226,208,.5)';
  x.fillText('PRICE (log)', 4, P.top - 6);
  x.fillText('VOLUME', 4, V.top - 3);
  x.fillText('HOLDERS', 4, Hd.top - 3);
  x.fillText(price(10 ** pMax), 4, P.top + 10);
  x.fillText(price(10 ** pMin), 4, P.top + P.h);
  x.fillText(usd(vMax), 4, V.top + 10);
  if (hs.length) { x.fillText(hMax.toLocaleString('en-US'), 4, Hd.top + 10); x.fillText(hMin.toLocaleString('en-US'), 4, Hd.top + Hd.h); }
  x.fillText(mode === 'hourly' ? new Date(t0 * 1000).toISOString().slice(0, 16).replace('T', ' ') : day(t0), L, H - 4);
  x.textAlign = 'right'; x.fillText(mode === 'hourly' ? new Date(t1 * 1000).toISOString().slice(0, 16).replace('T', ' ') : day(t1), W - R, H - 4); x.textAlign = 'left';

  const drawSeries = (alpha) => {
    x.globalAlpha = alpha;
    const bw = Math.max(1, ((W - L - R) / candles.length) * 0.7);
    candles.forEach((r) => {
      const h = Math.sqrt(r[5] / vMax) * V.h;
      x.fillStyle = r[0] >= g.deathT ? 'rgba(255,90,71,.55)' : 'rgba(255,179,71,.8)';
      x.fillRect(X(r[0]), V.top + V.h - h, bw, h);
    });
    const grad = x.createLinearGradient(0, P.top, 0, P.top + P.h);
    grad.addColorStop(0, 'rgba(168,255,96,.25)'); grad.addColorStop(1, 'rgba(168,255,96,0)');
    x.beginPath();
    candles.forEach((r, i) => (i ? x.lineTo : x.moveTo).call(x, X(r[0]) + bw / 2, Yp(lp[i])));
    x.strokeStyle = '#c8f59a'; x.lineWidth = 1.6; x.stroke();
    x.lineTo(X(candles[candles.length - 1][0]) + bw / 2, P.top + P.h); x.lineTo(X(t0), P.top + P.h); x.closePath();
    x.fillStyle = grad; x.fill();
    if (hs.length > 1) {
      x.beginPath();
      hs.forEach((h, i) => (i ? x.lineTo : x.moveTo).call(x, Math.max(L, Math.min(W - R, X(h[0]))), Yh(h[1])));
      x.strokeStyle = '#8fd0ff'; x.lineWidth = 1.4; x.stroke();
    }
    x.globalAlpha = 1;
  };
  drawSeries(0.16);
  x.save();
  x.beginPath(); x.rect(0, 0, Math.max(L, X(playT)), H); x.clip();
  drawSeries(1);
  x.restore();

  // events
  for (const ev of data.events) {
    if (ev.t < t0 || ev.t > t1) continue;
    const ex = X(ev.t), past = ev.t <= playT;
    if (ev.kind === 'death') {
      x.strokeStyle = past ? '#ff5a47' : 'rgba(255,90,71,.35)'; x.setLineDash([4, 4]); x.lineWidth = 1.2;
      x.beginPath(); x.moveTo(ex, P.top - 4); x.lineTo(ex, Hd.top + Hd.h); x.stroke(); x.setLineDash([]);
      x.fillStyle = past ? '#ff5a47' : 'rgba(255,90,71,.5)'; x.font = '13px "IM Fell English SC", serif';
      x.fillText('✝ time of death', Math.min(ex + 4, W - 100), P.top + 2);
    } else {
      x.fillStyle = past ? '#e8e2d0' : 'rgba(232,226,208,.3)';
      x.beginPath(); x.moveTo(ex, P.top + P.h + 2); x.lineTo(ex + 4, P.top + P.h + 7); x.lineTo(ex, P.top + P.h + 12); x.lineTo(ex - 4, P.top + P.h + 7); x.fill();
    }
  }
  // playhead
  if (playT < t1) {
    x.strokeStyle = 'rgba(232,226,208,.7)'; x.lineWidth = 1;
    x.beginPath(); x.moveTo(X(playT), P.top - 6); x.lineTo(X(playT), Hd.top + Hd.h); x.stroke();
  }
  return { t0, t1, candles, vMax };
}

function volAt(candles, t) {
  let v = 0;
  for (const r of candles) { if (r[0] <= t) v = r[5]; else break; }
  return v;
}

function stopReplay() {
  if (replay?.raf) cancelAnimationFrame(replay.raf);
  if (replay) replay.raf = null;
}

function renderReplayFrame() {
  const r = replay, cv = $('#rchart');
  if (!r || !cv) return;
  const info = drawReplay(cv, r.data, r.mode, r.playT);
  if (!info) return;
  $('#scrub').value = String(((r.playT - info.t0) / (info.t1 - info.t0)) * 1000);
  const life = Math.sqrt(volAt(info.candles, r.playT) / info.vMax);
  world.setLife(r.playT >= r.data.grave.deathT ? 0 : life);
  document.querySelectorAll('.events li').forEach((li) => li.classList.toggle('past', +li.dataset.t <= r.playT));
  $('#clock').textContent = r.mode === 'hourly' ? new Date(r.playT * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : day(r.playT);
  return info;
}

function play() {
  const r = replay;
  const info = windowFor(r.data, r.mode);
  const t0 = info.candles[0][0], t1 = info.candles[info.candles.length - 1][0] + info.step;
  if (r.playT >= t1) r.playT = t0;
  const dur = 14000, rate = (t1 - t0) / dur;
  let last = performance.now();
  $('#btnPlay').textContent = '❚❚ Pause';
  const tick = (now) => {
    const prev = r.playT;
    r.playT = Math.min(t1, r.playT + (now - last) * rate);
    last = now;
    if (prev < r.data.grave.deathT && r.playT >= r.data.grave.deathT) {
      world.raiseGhost(r.data.grave.id);
      toast(`$${r.data.grave.symbol} became untradeable on ${day(r.data.grave.deathT)}`);
    }
    renderReplayFrame();
    if (r.playT < t1) r.raf = requestAnimationFrame(tick);
    else { r.raf = null; $('#btnPlay').textContent = '▶ Replay'; }
  };
  r.raf = requestAnimationFrame(tick);
}

async function openGrave(g) {
  world.focus(g.id);
  const c = CAUSES[g.cause];
  openPanel(`
    <span class="badge" style="color:${hex(CAUSE_COLOR[g.cause])}">✝ ${esc(c.name)}</span>
    <h2>$${esc(g.symbol)}</h2>
    <p class="sub">${esc(g.name)} · ${esc(g.dex)} · lived ${days(g.deathT - g.bornT)} days (${day(g.bornT)} → ${day(g.deathT)})</p>
    <p class="epitaph">${esc(c.blurb)}</p>
    <div class="grid">
      <div><span>All-time high</span><b>${price(g.athClose)}</b></div>
      <div><span>Last price</span><b>${price(g.lastClose)}</b></div>
      <div><span>Drawdown</span><b class="neg">-${pct(g.drawdown)}</b></div>
      <div><span>Best trading day</span><b>${usd(g.peakVol)}</b></div>
      <div><span>Lifetime volume</span><b>${usd(g.totalVol)}</b></div>
      <div><span>Worst 2-day fall</span><b class="neg">-${pct(g.maxDrop, 0)}</b></div>
      <div><span>Holders peak → now</span><b>${g.holdersPeak?.toLocaleString('en-US') ?? '–'} → ${g.holdersNow?.toLocaleString('en-US') ?? '–'}</b></div>
      <div><span>Top 10 hold</span><b>${g.top10 == null ? '–' : g.top10.toFixed(1) + '%'}</b></div>
      <div><span>Liquidity today</span><b>${usd(g.reserveNow)}</b></div>
    </div>
    <h3>Death Replay</h3>
    <div class="controls">
      <button id="btnPlay" class="ghost-btn ecto">▶ Replay</button>
      <div class="seg" role="group" aria-label="Replay range">
        <button data-mode="final" class="on">Final days</button><button data-mode="hourly">Hourly</button><button data-mode="life">Whole life</button>
      </div>
      <span id="clock" class="note" style="margin-left:auto;font-family:var(--mono)"></span>
    </div>
    <div class="chartwrap"><canvas id="rchart" class="chart" role="img" aria-label="Price, volume and holder count for $${esc(g.symbol)} around its death"></canvas></div>
    <div class="controls"><input id="scrub" type="range" min="0" max="1000" value="0" aria-label="Scrub timeline"></div>
    <p class="note">The candle on the grave burns with daily volume. It goes out at the time of death: the first day after which volume never again reached 1% of its peak.</p>
    <ol class="events" id="events"><li><span class="spin">Exhuming the records…</span></li></ol>
    <p class="note"><b>Liquidity:</b> CoinGecko reports a pool's current reserve (${usd(g.reserveNow)} across all of this token's pools today), not its history, so DEADPOOL shows that number and does not draw a liquidity curve it cannot verify. Mint authority: ${esc(g.mintAuthority ?? '–')}, freeze authority: ${esc(g.freezeAuthority ?? '–')}.</p>
    <div class="links">
      <a href="https://www.geckoterminal.com/solana/pools/${esc(g.pool)}" target="_blank" rel="noopener">Pool on GeckoTerminal</a>
      <a href="https://solscan.io/token/${esc(g.mint)}" target="_blank" rel="noopener">Mint on Solscan</a>
      <a href="#" id="cmpFrom">Compare a living token →</a>
    </div>
    <p class="disclaimer">Data: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a> (pool OHLCV, token info, holder history). Snapshot harvested ${esc(DATA.harvestedAt.slice(0, 10))}.</p>
  `);
  $('#cmpFrom').onclick = (e) => { e.preventDefault(); openSeance(); };
  let data;
  try {
    data = await api(`/api/replay/${g.id}`);
  } catch (e) {
    $('#events').innerHTML = `<li>${esc(e.message)}</li>`;
    return;
  }
  replay = { data, mode: 'final', playT: 0, raf: null };
  const first = windowFor(data, 'final').candles[0];
  replay.playT = first[0];
  $('#events').innerHTML = data.events.map((ev) => `<li class="${ev.kind}" data-t="${ev.t}"><time>${day(ev.t)}</time><span>${esc(ev.text)}</span></li>`).join('');
  renderReplayFrame();
  $('#btnPlay').onclick = () => (replay.raf ? (stopReplay(), ($('#btnPlay').textContent = '▶ Replay')) : play());
  document.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => {
    document.querySelectorAll('.seg button').forEach((o) => o.classList.toggle('on', o === b));
    stopReplay(); $('#btnPlay').textContent = '▶ Replay';
    replay.mode = b.dataset.mode;
    replay.playT = windowFor(data, replay.mode).candles[0][0];
    world.setLife(1);
    renderReplayFrame();
  }));
  $('#scrub').oninput = (e) => {
    stopReplay(); $('#btnPlay').textContent = '▶ Replay';
    const w = windowFor(data, replay.mode);
    const t0 = w.candles[0][0], t1 = w.candles[w.candles.length - 1][0] + w.step;
    replay.playT = t0 + (+e.target.value / 1000) * (t1 - t0);
    renderReplayFrame();
  };
}

// ---------- Séance: compare a living token ----------
function gauge(score) {
  const a = (score / 100) * 270 - 135, rad = (d) => ((d - 90) * Math.PI) / 180, R = 44;
  const p = (d) => `${55 + R * Math.cos(rad(d))} ${55 + R * Math.sin(rad(d))}`;
  const col = score >= 65 ? 'var(--blood)' : score >= 45 ? 'var(--amber)' : 'var(--ecto)';
  return `<svg class="gauge" viewBox="0 0 110 110" role="img" aria-label="Resemblance ${score} out of 100">
    <path d="M ${p(-135)} A ${R} ${R} 0 1 1 ${p(135)}" stroke="rgba(232,226,208,.12)" stroke-width="9" fill="none" stroke-linecap="round"/>
    <path d="M ${p(-135)} A ${R} ${R} 0 ${a > 45 ? 1 : 0} 1 ${p(a)}" stroke="${col}" stroke-width="9" fill="none" stroke-linecap="round"/>
    <text x="55" y="60" text-anchor="middle" fill="#e8e2d0" font-family="IBM Plex Mono" font-size="24" font-weight="600">${score}</text>
    <text x="55" y="78" text-anchor="middle" fill="#8f9a94" font-size="10">of 100</text></svg>`;
}

function drawOverlay(cv, live, dead) {
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const x = cv.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const X = (i, n) => 10 + (i / (n - 1)) * (W - 20), Y = (v) => 12 + (1 - v) * (H * 0.62);
  const bars = (arr, col, off) => arr.forEach((v, i) => { x.fillStyle = col; const h = v * H * 0.22; x.fillRect(X(i, arr.length) + off, H - 6 - h, 4, h); });
  bars(dead.vol, 'rgba(255,90,71,.45)', -4);
  bars(live.vol, 'rgba(168,255,96,.5)', 1);
  const line = (arr, col, dash) => { x.setLineDash(dash); x.beginPath(); arr.forEach((v, i) => (i ? x.lineTo : x.moveTo).call(x, X(i, arr.length), Y(v))); x.strokeStyle = col; x.lineWidth = 2; x.stroke(); x.setLineDash([]); };
  line(dead.price, '#ff5a47', [5, 4]);
  line(live.price, '#a8ff60', []);
}

let lastCompare = null;
function openSeance(prefill = '') {
  world.hideCandle();
  openPanel(`
    <h2>Hold a séance</h2>
    <p class="sub">Paste a living Solana token. DEADPOOL lays its recent chart over the final days of every token buried here and names the deaths it most resembles.</p>
    <form class="row" id="seanceForm">
      <input class="field" id="mintIn" placeholder="Token mint address" value="${esc(prefill)}" autocomplete="off" spellcheck="false" aria-label="Token mint address">
      <button class="ghost-btn ecto" id="summon">Summon</button>
    </form>
    <div id="seanceOut"></div>
    <p class="disclaimer">Resemblance compares shapes and numbers: price and volume over the last 30 candles (time-normalised), drawdown, volume decay, holder loss and top-10 concentration. It describes the past and is not a prediction or financial advice. Data: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a>.</p>
  `);
  $('#seanceForm').onsubmit = async (e) => {
    e.preventDefault();
    const mint = $('#mintIn').value.trim();
    const out = $('#seanceOut');
    $('#summon').disabled = true;
    out.innerHTML = '<p class="spin">The spirits are reading the chart…</p>';
    try {
      const r = await api(`/api/compare/${encodeURIComponent(mint)}`);
      lastCompare = r;
      renderSeance(r);
      world.reservePlot(r.token, r.matches, r.risk);
    } catch (err) {
      out.innerHTML = `<p class="neg">${esc(err.message)}</p>`;
    } finally {
      $('#summon').disabled = false;
    }
  };
  if (prefill) $('#seanceForm').requestSubmit();
}

function verdict(score) {
  if (score >= 65) return ['Grave danger', 'Its recent chart looks like a token in its final days.'];
  if (score >= 45) return ['Fading', 'Some of the patterns that came before these deaths are present.'];
  return ['Still breathing', 'Its recent chart does not closely match any death in the graveyard.'];
}

function renderSeance(r) {
  const t = r.token, [v, why] = verdict(r.risk), top = r.matches[0];
  const watched = watchlist().some((w) => w.mint === t.mint);
  $('#seanceOut').innerHTML = `
    <h3>$${esc(t.symbol)} <span class="note">${esc(t.name)} · ${esc(t.poolName)}</span></h3>
    <div class="risk">${gauge(r.risk)}<div><div class="verdict">${v}</div><p class="note">${why} Closest match: <b>$${esc(top?.symbol)}</b> (${esc(CAUSES[top?.cause]?.name || '')}).</p>
      <button class="watch ${watched ? 'on' : ''}" id="watchBtn">${watched ? '✓ Watching' : '+ Watch for alerts'}</button></div></div>
    <div class="grid">
      <div><span>Price</span><b>${price(t.priceUsd)}</b></div>
      <div><span>24h change</span><b class="${t.change24 < 0 ? 'neg' : 'pos'}">${t.change24.toFixed(1)}%</b></div>
      <div><span>Liquidity</span><b>${usd(t.reserveUsd)}</b></div>
      <div><span>24h volume</span><b>${usd(t.vol24)}</b></div>
      <div><span>24h buys / sells</span><b>${t.buys24 ?? '–'} / ${t.sells24 ?? '–'}</b></div>
      <div><span>FDV</span><b>${usd(t.fdvUsd)}</b></div>
      <div><span>Holders</span><b>${t.holders?.toLocaleString('en-US') ?? '–'}</b></div>
      <div><span>Top 10 hold</span><b>${t.top10 == null ? '–' : t.top10.toFixed(1) + '%'}</b></div>
      <div><span>Age</span><b>${t.ageDays.toFixed(t.ageDays < 3 ? 1 : 0)} days</b></div>
    </div>
    <h3>Warning signs</h3>
    ${r.signs.length ? `<ul class="signs">${r.signs.map((s) => `<li class="${s.level}">${esc(s.text)}</li>`).join('')}</ul>` : '<p class="note">None of the warning thresholds are crossed.</p>'}
    <h3>Its chart vs. the final days of $${esc(top?.symbol)}</h3>
    <canvas id="ovl" class="chart" style="height:170px" role="img" aria-label="Normalised price and volume of $${esc(t.symbol)} compared with $${esc(top?.symbol)} before death"></canvas>
    <p class="note"><span class="pos">━ $${esc(t.symbol)}</span>, last 30 ${r.resolution} candles &nbsp; <span class="neg">┅ $${esc(top?.symbol)}</span>, last 30 days before death. Both scaled to their own high.</p>
    <h3>Deaths it resembles</h3>
    ${r.matches.map((m) => `<button class="match" data-id="${esc(m.id)}"><span style="color:${hex(CAUSE_COLOR[m.cause])}">✝</span> $${esc(m.symbol)} <span class="note">${esc(CAUSES[m.cause].name)}</span><span class="bar"><i style="width:${m.score}%"></i></span><b>${m.score}</b></button>`).join('')}
    <p class="note">A plot has been reserved for $${esc(t.symbol)} outside the gate. The ghost-light shows which graves it resembles.</p>
  `;
  drawOverlay($('#ovl'), r.fp, top);
  document.querySelectorAll('.match').forEach((b) => (b.onclick = () => openGrave(DATA.graves.find((g) => g.id === b.dataset.id))));
  $('#watchBtn').onclick = () => toggleWatch({ mint: t.mint, symbol: t.symbol, risk: r.risk });
}

// ---------- Wallet, watchlist, alerts ----------
let owner = null;
const wkey = () => `deadpool.watch.${owner || 'local'}`;
const watchlist = () => JSON.parse(localStorage.getItem(wkey()) || '[]');
const saveWatch = (l) => localStorage.setItem(wkey(), JSON.stringify(l));
function toggleWatch(item) {
  const l = watchlist();
  const i = l.findIndex((w) => w.mint === item.mint);
  if (i >= 0) l.splice(i, 1); else l.push({ ...item, since: Date.now() });
  saveWatch(l);
  if (i < 0 && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  toast(i >= 0 ? `Stopped watching $${item.symbol}` : `Watching $${item.symbol}. DEADPOOL re-checks every 10 minutes while open.`, true);
  const b = $('#watchBtn');
  if (b) { b.classList.toggle('on', i < 0); b.textContent = i < 0 ? '✓ Watching' : '+ Watch for alerts'; }
  document.querySelectorAll(`.watch[data-mint="${item.mint}"]`).forEach((el) => { el.classList.toggle('on', i < 0); el.textContent = i < 0 ? '✓ Watching' : 'Watch'; });
}

async function checkWatchlist() {
  const l = watchlist();
  if (!l.length) return;
  for (const w of l) {
    try {
      const r = await api(`/api/compare/${w.mint}`);
      if (r.risk >= 65 && (w.risk ?? 0) < 65) {
        const msg = `$${w.symbol} now resembles $${r.matches[0].symbol}'s final days (${r.risk}/100)`;
        toast('✝ ' + msg);
        if ('Notification' in window && Notification.permission === 'granted') new Notification('DEADPOOL alert', { body: msg });
      }
      w.risk = r.risk;
      w.checked = Date.now();
    } catch {}
  }
  saveWatch(l);
}
setInterval(checkWatchlist, 10 * 60 * 1000);

const pill = (risk) => (risk == null ? '<span class="pill">n/a</span>' : `<span class="pill ${risk >= 65 ? 'hi' : risk >= 45 ? 'mid' : 'lo'}">${risk}</span>`);

function openWallet() {
  world.hideCandle();
  const provider = window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null);
  openPanel(`
    <h2>Your plots</h2>
    <p class="sub">Connect a Solana wallet. DEADPOOL reads its SPL token holdings onchain and holds a séance for each one.</p>
    <div class="row">
      ${provider ? `<button class="ghost-btn ecto" id="connect">${owner ? 'Rescan ' + short(owner) : 'Connect Phantom'}</button>` : `<a class="ghost-btn" href="https://phantom.app" target="_blank" rel="noopener">Install Phantom</a>`}
      ${owner && provider ? '<button class="ghost-btn" id="disconnect">Disconnect</button>' : ''}
    </div>
    <form class="row" id="watchOnly" style="margin-top:10px">
      <input class="field" id="ownerIn" placeholder="…or paste any wallet address (read-only)" autocomplete="off" spellcheck="false" aria-label="Wallet address">
      <button class="ghost-btn">Scan</button>
    </form>
    <div id="walletOut"></div>
    <h3>Watchlist</h3>
    <div id="watchOut"></div>
    <p class="disclaimer">Holdings come from Solana JSON-RPC (getTokenAccountsByOwner, Token and Token-2022 programs). Prices, pools and holder data: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a>. DEADPOOL never asks you to sign a transaction.</p>
  `);
  renderWatch();
  if (provider) {
    $('#connect').onclick = async () => {
      try {
        const resp = await provider.connect();
        owner = resp.publicKey.toString();
        $('#btnWallet').textContent = short(owner);
        $('#btnWallet').classList.add('on');
        renderWatch();
        scanWallet(owner);
      } catch (e) {
        toast(e.message || 'Wallet connection was rejected');
      }
    };
    const d = $('#disconnect');
    if (d) d.onclick = async () => { await provider.disconnect?.(); owner = null; $('#btnWallet').textContent = 'Connect wallet'; $('#btnWallet').classList.remove('on'); openWallet(); };
  }
  $('#watchOnly').onsubmit = (e) => { e.preventDefault(); scanWallet($('#ownerIn').value.trim()); };
}

async function scanWallet(addr) {
  const out = $('#walletOut');
  out.innerHTML = '<p class="spin">Counting the living in this wallet…</p>';
  try {
    const r = await api(`/api/scan/${encodeURIComponent(addr)}`);
    const watched = new Set(watchlist().map((w) => w.mint));
    out.innerHTML = `<h3>${r.count} token${r.count === 1 ? '' : 's'} held${r.count > r.scanned ? ` (first ${r.scanned} checked)` : ''}</h3>` +
      (r.results.length ? r.results.map((h) => `<div class="holding">
        <div>${h.symbol ? '$' + esc(h.symbol) : short(h.mint)}<small>${h.error ? esc(h.error) : `${h.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} · ${usd(h.valueUsd)}${h.top ? ` · like $${esc(h.top.symbol)}` : ''}`}</small></div>
        ${pill(h.risk)}
        ${h.error ? '' : `<button class="watch ${watched.has(h.mint) ? 'on' : ''}" data-mint="${esc(h.mint)}" data-sym="${esc(h.symbol)}" data-risk="${h.risk}">${watched.has(h.mint) ? '✓ Watching' : 'Watch'}</button>`}
      </div>`).join('') : '<p class="note">No SPL tokens in this wallet.</p>');
    out.querySelectorAll('.watch').forEach((b) => (b.onclick = () => { toggleWatch({ mint: b.dataset.mint, symbol: b.dataset.sym, risk: +b.dataset.risk }); renderWatch(); }));
    out.querySelectorAll('.holding > div:first-child').forEach((d, i) => {
      const h = r.results[i];
      if (!h.error) { d.style.cursor = 'pointer'; d.onclick = () => openSeance(h.mint); }
    });
    const danger = r.results.filter((h) => h.risk >= 65);
    if (danger.length) toast(`✝ ${danger.length} holding${danger.length > 1 ? 's look' : ' looks'} like a token in its final days`);
  } catch (e) {
    out.innerHTML = `<p class="neg">${esc(e.message)}</p>`;
  }
}

function renderWatch() {
  const el = $('#watchOut');
  if (!el) return;
  const l = watchlist();
  el.innerHTML = l.length
    ? l.map((w) => `<div class="holding"><div>$${esc(w.symbol)}<small>${short(w.mint)}${w.checked ? ' · checked ' + new Date(w.checked).toLocaleTimeString() : ''}</small></div>${pill(w.risk)}<button class="watch on" data-mint="${esc(w.mint)}">✓ Watching</button></div>`).join('')
    : `<p class="note">Nothing watched${owner ? ' for this wallet' : ''} yet. Add tokens from a séance or a wallet scan.</p>`;
  el.querySelectorAll('.watch').forEach((b) => (b.onclick = () => { const w = l.find((x) => x.mint === b.dataset.mint); toggleWatch(w); renderWatch(); }));
}

// ---------- Registry (list view) ----------
const COLS = [
  ['symbol', 'Token', (g) => '$' + esc(g.symbol)],
  ['cause', 'Cause', (g) => `<span style="color:${hex(CAUSE_COLOR[g.cause])}">${esc(CAUSES[g.cause].name)}</span>`],
  ['bornT', 'Born', (g) => day(g.bornT)],
  ['deathT', 'Died', (g) => day(g.deathT)],
  ['life', 'Lifespan', (g) => days(g.deathT - g.bornT) + 'd', (g) => g.deathT - g.bornT],
  ['peakVol', 'Best day', (g) => usd(g.peakVol)],
  ['totalVol', 'Lifetime vol', (g) => usd(g.totalVol)],
  ['drawdown', 'Drawdown', (g) => '-' + pct(g.drawdown)],
  ['top10', 'Top 10', (g) => (g.top10 == null ? '–' : g.top10.toFixed(0) + '%')],
  ['reserveNow', 'Liquidity now', (g) => usd(g.reserveNow)],
];
let sortKey = 'peakVol', sortDir = -1;
function renderRegistry() {
  const q = $('#regSearch').value.toLowerCase();
  const val = (g, c) => (c[3] ? c[3](g) : g[c[0]]);
  const col = COLS.find((c) => c[0] === sortKey);
  const rows = DATA.graves
    .filter((g) => !q || (g.symbol + g.name + g.mint + CAUSES[g.cause].name).toLowerCase().includes(q))
    .sort((a, b) => { const x = val(a, col), y = val(b, col); return (x > y ? 1 : x < y ? -1 : 0) * sortDir; });
  $('#regTable').innerHTML = `<thead><tr>${COLS.map((c) => `<th data-k="${c[0]}" ${c[0] === sortKey ? `aria-sort="${sortDir > 0 ? 'ascending' : 'descending'}"` : ''}>${c[1]}${c[0] === sortKey ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((g) => `<tr tabindex="0" data-id="${esc(g.id)}">${COLS.map((c, i) => `<td class="${i > 3 ? 'num' : ''}">${c[2](g)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  $('#regTable').querySelectorAll('th').forEach((th) => (th.onclick = () => { sortDir = sortKey === th.dataset.k ? -sortDir : -1; sortKey = th.dataset.k; renderRegistry(); }));
  $('#regTable').querySelectorAll('tbody tr').forEach((tr) => {
    const go = () => { $('#registry').close(); openGrave(DATA.graves.find((g) => g.id === tr.dataset.id)); };
    tr.onclick = go;
    tr.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  });
}

// ---------- boot ----------
async function boot() {
  world = createWorld($('#world'), {
    onPick: openGrave,
    onHover: (g, x, y) => {
      const tip = $('#tooltip');
      if (!g) { tip.hidden = true; return; }
      tip.hidden = false;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
      tip.innerHTML = `<b>$${esc(g.symbol)}</b><span>${esc(CAUSES[g.cause].name)} · ${day(g.deathT)}<br>-${pct(g.drawdown)} · best day ${usd(g.peakVol)}</span>`;
    },
  });
  try {
    DATA = await api('/api/graveyard');
  } catch (e) {
    $('#loadmsg').textContent = 'The graveyard is empty: ' + e.message + '. Run npm run harvest.';
    return;
  }
  CAUSES = DATA.causes;
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]);
  world.setGraves(DATA.graves);

  const g = DATA.graves;
  const lifes = g.map((x) => (x.deathT - x.bornT) / 86400).sort((a, b) => a - b);
  $('#stats').innerHTML = `
    <div><b>${g.length}</b>buried</div>
    <div><b>${usd(g.reduce((s, x) => s + x.totalVol, 0))}</b>traded before death</div>
    <div><b>${Math.round(lifes[lifes.length >> 1])} days</b>median lifespan</div>
    <div><b>-${pct(g.reduce((s, x) => s + x.drawdown, 0) / g.length)}</b>avg drawdown</div>`;
  $('#harvested').textContent = `Snapshot ${DATA.harvestedAt.slice(0, 16).replace('T', ' ')} UTC${DATA.live ? ' · live séances on' : ' · no API key: séances off'}`;
  const counts = g.reduce((m, x) => ((m[x.cause] = (m[x.cause] || 0) + 1), m), {});
  $('#legend').innerHTML = Object.entries(CAUSES).map(([k, c]) => `<button data-c="${k}" title="${esc(c.blurb)}" aria-pressed="true"><span class="dot" style="color:${hex(CAUSE_COLOR[k])}"></span><span class="nm">${esc(c.name)}</span><span class="ct">${counts[k] || 0}</span></button>`).join('');
  $('#legend').querySelectorAll('button').forEach((b) => (b.onclick = () => {
    const c = b.dataset.c;
    hidden.has(c) ? hidden.delete(c) : hidden.add(c);
    b.classList.toggle('off', hidden.has(c));
    b.setAttribute('aria-pressed', String(!hidden.has(c)));
    applyFilter();
  }));
  $('#search').oninput = (e) => { query = e.target.value.trim(); applyFilter(); };
  $('#search').onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    const q = query.toLowerCase();
    const hit = DATA.graves.find((x) => x.symbol.toLowerCase() === q || x.mint.toLowerCase() === q) || DATA.graves.find((x) => x.symbol.toLowerCase().includes(q) || x.name.toLowerCase().includes(q));
    if (hit) openGrave(hit);
    else if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(query)) openSeance(query);
    else toast('No grave by that name. Paste a mint to hold a séance instead.');
  };
  $('#btnSeance').onclick = () => openSeance();
  $('#btnWallet').onclick = openWallet;
  $('#btnRegistry').onclick = () => { renderRegistry(); $('#registry').showModal(); };
  $('#regSearch').oninput = renderRegistry;
  $('#registry .close').onclick = () => $('#registry').close();
  setTimeout(() => $('#loading').classList.add('gone'), 300);
  checkWatchlist();
}
boot();
