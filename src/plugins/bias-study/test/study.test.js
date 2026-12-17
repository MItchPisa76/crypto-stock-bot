// The bias study: per-slot averages, counts and the cumulative curve, sub-periods with their correlation,
// stability flags, market time; the window picked from it and its strategy values; the walk-forward test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { biasStudy, observations, bySlot, correlation, splitByTime, MIN_OBS } from '../study.js';
import { bestWindow, strategyValues, windowFromValues } from '../windows.js';
import { summarize, verdictOf, biasWalkForward } from '../walk.js';
import { marketOf } from '../../../calendar/slots.js';

const H = 3_600_000;
const crypto = { id: 'binance:BTC/USDT', type: 'crypto' };
const t0 = Date.UTC(2024, 0, 1);

// hourly prices that rise 0.5 % every 10:00-12:00 UTC hour and fall a little the rest of the time, plus noise
function biased(days, { noise = 0.0005, seed = 1 } = {}) {
  let s = seed;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  let p = 100;
  const out = [{ timestamp: t0, open: p, high: p, low: p, close: p, volume: 1 }];
  for (let i = 1; i < days * 24; i++) {
    const h = i % 24;
    p *= 1 + (h === 10 || h === 11 ? 0.005 : -0.0004) + rand() * noise;
    out.push({ timestamp: t0 + i * H, open: p, high: p, low: p, close: p, volume: 1 });
  }
  return out;
}

test('hour slots: the up hours stand out, counts and the cumulative curve add up', () => {
  const s = biasStudy(biased(120), { asset: crypto, kind: 'hour' });
  assert.equal(s.slots.length, 24);
  assert.equal(s.tz, 'UTC');
  const top = [...s.slots].sort((a, b) => b.mean - a.mean).slice(0, 2).map((x) => x.slot).sort();
  assert.deepEqual(top, [10, 11]);
  assert.ok(s.slots.every((x) => x.n >= 119 && x.n <= 120));
  const sum = s.slots.reduce((a, x) => a + x.mean, 0);
  assert.ok(Math.abs(s.slots.at(-1).cumulative - sum) < 1e-9);
  assert.equal(s.parts.length, 2);
  assert.ok(s.correlation > 0.9, `same shape in both halves (${s.correlation})`);
  assert.ok(!s.slots.find((x) => x.slot === 10).unstable);
});

test('unstable: too few observations, or a different sign in the two halves', () => {
  const few = biasStudy(biased(20), { asset: crypto, kind: 'hour' });
  assert.ok(few.slots.every((x) => x.unstable && x.why === 'few'), `fewer than ${MIN_OBS} per slot`);
  // first half: 10:00 rises; second half: 10:00 falls
  const a = biased(60);
  let p = a.at(-1).close;
  const b = [];
  for (let i = 1; i <= 60 * 24; i++) { const t = a.at(-1).timestamp + i * H; const h = new Date(t).getUTCHours(); p *= 1 + (h === 10 ? -0.005 : 0.0001); b.push({ timestamp: t, open: p, high: p, low: p, close: p, volume: 1 }); }
  const s = biasStudy([...a, ...b], { asset: crypto, kind: 'hour' });
  const ten = s.slots.find((x) => x.slot === 10);
  assert.equal(ten.why, 'sign');
});

test('stocks: hours in New York time, trading days of the month, months; days need daily data only', () => {
  const stock = { id: 'alpaca:SPY', type: 'stock' };
  const m = marketOf(stock);
  const candles = [];
  for (let d = 0; d < 400; d++) for (const h of [15, 16, 17]) { const t = t0 + d * 24 * H + h * H; candles.push({ timestamp: t, open: 1, high: 1, low: 1, close: 100 + Math.sin(d + h), volume: 1 }); }
  const hourObs = observations(candles, 'hour', m);
  assert.ok(hourObs.every((o) => o.slot >= 10 && o.slot <= 13), 'New York hours');
  assert.ok(hourObs.some((o) => o.slot === 10) && hourObs.some((o) => o.slot === 13), 'winter 15:00 UTC = 10:00, summer 17:00 UTC = 13:00');
  const dayObs = observations(candles, 'monthDay', m);
  assert.ok(dayObs.every((o) => o.slot >= 1 && o.slot <= 23));
  assert.ok(observations(candles, 'month', m).length >= 12);
  assert.throws(() => biasStudy(candles, { asset: stock, kind: 'hour', timeframeMs: 86_400_000 }), /shorter than a day/);
});

test('correlation and splitting by time', () => {
  assert.ok(Math.abs(correlation([1, 2, 3], [2, 4, 6]) - 1) < 1e-12);
  assert.ok(Math.abs(correlation([1, 2, 3], [3, 2, 1]) + 1) < 1e-12);
  assert.equal(correlation([1, 2], [1, 2]), null);
  assert.equal(correlation([1, 1, 1], [1, 2, 3]), null);
  const parts = splitByTime([{ t: 0 }, { t: 1 }, { t: 2 }, { t: 3 }], 2);
  assert.deepEqual(parts.map((p) => p.length), [2, 2]);
  assert.equal(bySlot([{ slot: 3, r: 1 }, { slot: 3, r: 3 }], 'month')[2].mean, 2);
});

test('bestWindow: the strongest run of slots, as strategy values; hours wrap, days of the month do not', () => {
  const slots = Array.from({ length: 24 }, (_, h) => ({ slot: h, mean: h === 10 || h === 11 ? 0.5 : h === 23 || h === 0 ? -0.6 : -0.01 }));
  const long = bestWindow(slots, 'hour');
  assert.deepEqual([long.start, long.last, long.end, long.side], [10, 11, 12, 'long']);
  assert.deepEqual(strategyValues(long), { name: 'bias', biasSide: 'long', biasMode: 'hour', biasStartHour: 10, biasEndHour: 12 });
  const short = bestWindow(slots.map((x) => ({ ...x, mean: x.mean === -0.01 ? 0 : x.mean })), 'hour', { side: 'short' });
  assert.deepEqual([short.start, short.end, short.side], [23, 1, 'short'], 'wraps past midnight');
  assert.equal(bestWindow(slots, 'hour', { side: 'auto' }).side, 'short', 'auto: the larger move');
  assert.equal(bestWindow(slots.map((s) => ({ ...s, mean: -0.1 })), 'hour'), null, 'nothing goes up');
  assert.equal(bestWindow(slots, 'month'), null, 'months: study only');
  const days = Array.from({ length: 23 }, (_, i) => ({ slot: i + 1, mean: i + 1 >= 22 ? 1 : -0.1 }));
  const d = bestWindow(days, 'monthDay');
  assert.ok(d === null || d.end <= 23, 'ends inside the month');
  const wk = strategyValues({ kind: 'week', start: 24 + 9, end: 3 * 24 + 16, side: 'long' });
  assert.deepEqual([wk.biasStartDay, wk.biasStartHour, wk.biasEndDay, wk.biasEndHour], [2, 9, 4, 16]);
  assert.deepEqual(windowFromValues({ name: 'bias', biasMode: 'week', ...wk }), { kind: 'week', start: 33, end: 88, side: 'long', label: 'Tuesday 09:00 to Thursday 16:00' });
  assert.equal(windowFromValues({ name: 'crossover' }), null);
});

test('summary: warnings for few trades and an edge under twice the cost; the verdict in plain words', () => {
  const trades = Array.from({ length: 10 }, () => ({ pnlPct: 0.05, pnl: 0.03, entryPrice: 100, qty: 1 }));
  const s = summarize({ tests: [{}], trades, inside: [1, 1, 1], outside: [0, 0, 0], risk: { feePct: 0.001, slippagePct: 0.0005 }, iterations: 200 });
  assert.equal(s.costPct, 0.3);
  assert.ok(s.warnings.some((w) => /Only 10 trades/.test(w)));
  assert.ok(s.warnings.some((w) => /below twice the round-trip cost/.test(w)));
  assert.equal(s.verdict, 'no clear effect');
  assert.equal(verdictOf({ trades: 40, test: { p: 0.01, diff: 0.2 }, avgNet: 0.1 }).verdict, 'helps');
  assert.equal(verdictOf({ trades: 40, test: { p: 0.01, diff: 0.2 }, avgNet: -0.1 }).verdict, 'hurts');
  assert.equal(verdictOf({ trades: 40, test: { p: 0.5, diff: -0.1 }, avgNet: -0.1 }).verdict, 'hurts');
  assert.equal(verdictOf({ trades: 40, test: { p: 0.5, diff: 0.1 }, avgNet: 0.1 }).verdict, 'no clear effect');
});

test('walk-forward: a real bias is found on unseen data; plain noise is not', async () => {
  await import('../../../strategy/index.js');
  const risk = { feePct: 0.0005, slippagePct: 0.0002, stopLossPct: 0.2, takeProfitPct: 0, trailingStopPct: 0, maxDailyLossPct: 0, maxDrawdownPct: 0 };
  const base = { risk, timeframe: '1h', symbol: crypto.id, assetType: 'crypto' };
  const real = biasWalkForward(biased(240), { asset: crypto, kind: 'hour', baseOpts: base, iterations: 300 });
  assert.ok(real.tests.length >= 6);
  assert.ok(real.tests.every((t) => t.window === '10:00 to 12:00'), real.tests.map((t) => t.window).join(', '));
  assert.ok(real.trades >= 30);
  assert.equal(real.verdict, 'helps', real.text);
  let q = 100, r = 9;
  const rand = () => { r = (r * 16807) % 2147483647; return r / 2147483647 - 0.5; };
  const flat = Array.from({ length: 240 * 24 }, (_, i) => { q *= 1 + rand() * 0.004; return { timestamp: t0 + i * H, open: q, high: q, low: q, close: q, volume: 1 }; });
  const noise = biasWalkForward(flat, { asset: crypto, kind: 'hour', baseOpts: { ...base, risk: { ...risk, feePct: 0.002 } }, iterations: 300 });
  assert.notEqual(noise.verdict, 'helps', 'with big noise and fees it is not a clear help');
});
