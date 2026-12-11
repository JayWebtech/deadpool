import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLife, causeOfDeath, fingerprint, resemblance, resample, warningSigns } from '../lib/death.js';

const DAY = 86400;
// 40 days: pump to day 10, then volume and price collapse; dead from day 20.
const life = Array.from({ length: 40 }, (_, i) => {
  const p = i <= 10 ? 0.001 * (1 + i) : 0.011 * Math.pow(0.6, i - 10);
  const v = i <= 10 ? 50000 * (1 + i) : i < 20 ? 300000 * Math.pow(0.5, i - 10) : 50;
  return [i * DAY, p, p * 1.1, p * 0.9, p, v];
});
const now = 60 * DAY;

test('analyzeLife finds peak, death and drawdown', () => {
  const l = analyzeLife(life, { now });
  assert.equal(l.peakVolT, 10 * DAY);
  assert.equal(l.peakVol, 550000);
  // 1% of 550k = 5500. Day 17: 300000*0.5^7 = 2343 < 5500; day 16: 4687 < 5500; day 15: 9375 >= 5500 -> death = day 16
  assert.equal(l.deathT, 16 * DAY);
  assert.ok(l.dead);
  assert.ok(l.drawdown > 0.99);
});

test('a token still trading is not dead', () => {
  const alive = life.map((r, i) => (i > 30 ? [r[0], r[1], r[2], r[3], r[4], 100000] : r));
  assert.equal(analyzeLife(alive, { now: 40 * DAY }).dead, false);
});

test('a token with no candles for weeks dies the day after its last trade', () => {
  const l = analyzeLife(life.slice(0, 15), { now });
  assert.equal(l.deathT, 15 * DAY);
});

test('cause of death priorities', () => {
  const base = { maxDrop: 0.3, lastActiveT: now - DAY };
  assert.equal(causeOfDeath({ ...base, maxDrop: 0.8 }, 90, now), 'rug');
  assert.equal(causeOfDeath(base, 60, now), 'whale');
  assert.equal(causeOfDeath({ ...base, lastActiveT: now - 40 * DAY }, 10, now), 'ghost');
  assert.equal(causeOfDeath(base, 10, now, 100), 'ghost');
  assert.equal(causeOfDeath(base, 10, now), 'bleed');
});

test('resample keeps endpoints and length', () => {
  const r = resample([0, 10], 5);
  assert.deepEqual(r, [0, 2.5, 5, 7.5, 10]);
});

test('resemblance is 100 for identical fingerprints and lower for different ones', () => {
  const a = fingerprint(life.slice(0, 20), { top10: 40 });
  const flat = fingerprint(Array.from({ length: 30 }, (_, i) => [i * DAY, 1, 1, 1, 1, 1000]), { top10: 10 });
  assert.equal(resemblance(a, a), 100);
  assert.ok(resemblance(a, flat) < 60);
  assert.ok(warningSigns(a).length >= 2);
  assert.equal(warningSigns(flat).length, 0);
});
