// chart-candles: the analysis maths, the on/off choices and the registration (the chart itself is dashboard code).
import test from 'node:test';
import assert from 'node:assert/strict';
import register from '../index.js';
import { ema, bollinger, macd, trendChannel, trendWord } from '../ui/indicators.js';
import { TOOLS, normalizePrefs } from '../ui/prefs.js';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

test('registers one chart tool, the candles chart, after the line chart', () => {
  const calls = [];
  register({ chart: (c) => calls.push(c) });
  assert.deepEqual(calls, [{ id: 'candles', label: 'Candles chart', order: 2 }]);
});

test('EMA: starts at the simple average of the first n closes, then weighs the new close by 2/(n+1)', () => {
  const e = ema([1, 2, 3, 4], 3);
  assert.deepEqual(e.slice(0, 2), [null, null]);
  near(e[2], 2, 'first = average');
  near(e[3], 4 * 0.5 + 2 * 0.5, 'k = 2/4');
  assert.deepEqual(ema([1, 2], 3), [null, null]);
});

test('Bollinger: the average and 2 standard deviations around it; flat prices = no width', () => {
  const b = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
  assert.equal(b[6], null);
  near(b[7].mid, 5, 'mid');
  near(b[7].upper, 9, 'upper = 5 + 2 * 2');
  near(b[7].lower, 1, 'lower');
  const flat = bollinger([3, 3, 3], 3, 2)[2];
  assert.equal(flat.upper, flat.lower);
});

test('MACD: nothing before slow + signal - 1 closes; histogram = MACD - signal; rising prices = MACD above zero', () => {
  const up = Array.from({ length: 60 }, (_, i) => 100 + i);
  const m = macd(up);
  assert.equal(m[32], null);
  assert.ok(m[33], 'first value at (26 - 1) + (9 - 1)');
  near(m[59].hist, m[59].macd - m[59].signal, 'histogram');
  assert.ok(m[59].macd > 0);
  assert.ok(macd(up.slice().reverse())[59].macd < 0);
});

test('trend channel: the fitted line through the last closes, its width and slope per candle', () => {
  const line = Array.from({ length: 80 }, (_, i) => 100 + 2 * i);
  const c = trendChannel(line, 50);
  assert.equal(c.from, 30);
  assert.equal(c.to, 79);
  near(c.b, 2, 'slope');
  near(c.a + c.b * 79, 258, 'ends on the last close');
  near(c.width, 0, 'a straight line has no width');
  near(c.slopePct, (2 / 258) * 100, '% per candle');
  assert.equal(trendWord(c.slopePct), 'rising');
  assert.equal(trendWord(-0.5), 'falling');
  assert.equal(trendWord(0.01), 'flat');
  assert.equal(trendChannel([1, 2, 3, 4]), null);
  assert.ok(trendChannel([1, 3, 2, 4, 3, 5]).width > 0);
});

test('choices: defaults for every tool, saved true/false kept, junk ignored', () => {
  const defaults = normalizePrefs(null);
  assert.deepEqual(Object.keys(defaults), TOOLS.map(t => t.id));
  assert.equal(defaults.candles, true);
  assert.equal(defaults.bollinger, true);
  assert.equal(defaults.volume, false);
  assert.equal(defaults.trailing, true);
  assert.deepEqual(normalizePrefs('{"bollinger":false,"volume":true,"candles":"yes","x":1}'), { ...defaults, bollinger: false, volume: true });
  assert.deepEqual(normalizePrefs('not json'), defaults);
});

test('recap: the tools that are on, or the line only', async () => {
  const { toolsRecap } = await import('../ui/prefs.js');
  assert.equal(toolsRecap(normalizePrefs(null)), 'Draws Candles, Bollinger, MACD, Trailing stop (this browser)');
  const none = Object.fromEntries(TOOLS.map(t => [t.id, false]));
  assert.equal(toolsRecap(none), 'Draws a line through the closes only (this browser)');
});
