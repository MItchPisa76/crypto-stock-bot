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
  assert.ok(firstSignal(down, { exitOnCross: true }, 'sell') > 0);
  assert.equal(firstSignal(down, { exitOnCross: false }, 'sell'), -1);
});

test('warmup accounts for the trend period', () => {
  assert.ok(warmupCandles({ trendPeriod: 200 }) >= 201);
});
