import test from 'node:test';
import assert from 'node:assert/strict';
import { crossoverSignal, warmupCandles } from '../src/strategy/crossover.js';

// 40 falling then rising closes -> bullish cross somewhere in the rise
const series = () => {
  const a = []; let p = 100;
  for (let i = 0; i < 40; i++) a.push(p -= 0.5);
  for (let i = 0; i < 30; i++) a.push(p += 0.8);
  return a;
};
const firstSignal = (closes, params, want, ctx) => {
  for (let i = 25; i <= closes.length; i++) {
    if (crossoverSignal(closes.slice(0, i), params, ctx) === want) return i;
  }
  return -1;
};

test('sma and ema both produce a buy on the up-move', () => {
  assert.ok(firstSignal(series(), { type: 'sma' }, 'buy') > 0);
  assert.ok(firstSignal(series(), { type: 'ema' }, 'buy') > 0);
});

test('trend filter blocks buys while price is below the long EMA', () => {
  // price recovers but stays far below the 60-period EMA of the earlier higher prices
  assert.equal(firstSignal(series(), { type: 'sma', trendPeriod: 60 }, 'buy'), -1);
});

test('rsiBuyMax blocks buys when RSI is too high', () => {
  assert.equal(firstSignal(series(), { rsiBuyMax: 20 }, 'buy'), -1);
});

test('rsiExit sells an open position when RSI is high, and not without a position', () => {
  const closes = series();
  assert.ok(firstSignal(closes, { rsiExit: 70 }, 'sell', { inPosition: true }) > 0);
  assert.equal(firstSignal(closes, { rsiExit: 70, exitOnCross: false }, 'sell', { inPosition: false }), -1);
});

test('exitOnCross=false never sells on the bearish cross', () => {
  const down = [...series()]; let p = down[down.length - 1];
  for (let i = 0; i < 40; i++) down.push(p -= 1);
  assert.ok(firstSignal(down, { exitOnCross: true }, 'sell', { inPosition: true }) > 0);
  assert.equal(firstSignal(down, { exitOnCross: false }, 'sell', { inPosition: true }), -1);
  assert.equal(firstSignal(down, { exitOnCross: true }, 'sell'), -1, 'no sell signal without a position');
});

// flat, then a steady rise: fast stays above slow for many candles after the cross
const rise = () => [...Array(30).fill(100), ...Array.from({ length: 20 }, (_, i) => 101 + i)];
const signals = (closes, params, from = 30) => {
  const out = [];
  for (let n = from; n <= closes.length; n++) out.push(crossoverSignal(closes.slice(0, n), { fastPeriod: 3, slowPeriod: 8, ...params }));
  return out;
};

test('a buy stays possible for entryWindow candles after the cross, not later', () => {
  const s = signals(rise(), { minGap: 0, entryWindow: 4 });
  const first = s.indexOf('buy');
  assert.ok(first >= 0);
  assert.deepEqual(s.slice(first, first + 5), ['buy', 'buy', 'buy', 'buy', 'hold']);
  assert.ok(s.slice(first + 4).every(x => x === 'hold'), 'a trend that started long ago is not bought late');
  const once = signals(rise(), { minGap: 0, entryWindow: 1 });
  assert.equal(once.filter(x => x === 'buy').length, 1, 'entryWindow 1 = the cross candle only');
});

test('the trend filter is checked on every candle of the window, not only the cross', () => {
  // the price crosses up while still below EMA(20) of the earlier higher prices, then climbs above it within the window
  const closes = [...Array.from({ length: 30 }, (_, i) => 120 - i), ...Array.from({ length: 20 }, (_, i) => 91 + i * 3)];
  const s = signals(closes, { minGap: 0, entryWindow: 10, trendPeriod: 20 });
  const plain = signals(closes, { minGap: 0, entryWindow: 10 });
  assert.ok(s.indexOf('buy') > plain.indexOf('buy'), 'bought later, once above the trend line');
});

test('minGap skips a cross where the averages barely separate (whipsaw)', () => {
  // noisy sideways prices with a tiny drift: averages cross by a hair
  const noisy = Array.from({ length: 80 }, (_, i) => 100 + (i % 2 ? 1 : -1) + i * 0.01);
  const buys = (gap) => signals(noisy, { minGap: gap, entryWindow: 1 }, 10).filter(x => x === 'buy').length;
  assert.ok(buys(0) > 0, 'without the filter the noise gives buys');
  assert.equal(buys(1), 0);
  assert.ok(signals(rise(), { minGap: 0.25 }).includes('buy'), 'a clean move still buys');
});

test('sells while fast stays below slow (not only on the cross candle)', () => {
  const fall = [...Array(30).fill(100), ...Array.from({ length: 10 }, (_, i) => 99 - i)];
  const s = [];
  for (let n = 32; n <= fall.length; n++) s.push(crossoverSignal(fall.slice(0, n), { fastPeriod: 3, slowPeriod: 8 }, { inPosition: true }));
  assert.ok(s.filter(x => x === 'sell').length > 1);
});

test('warmup accounts for the trend period', () => {
  assert.ok(warmupCandles({ trendPeriod: 200 }) >= 201);
});
