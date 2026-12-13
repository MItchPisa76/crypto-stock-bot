// The signals plugin's rules beyond the sell signal: buy while holding, the four watches at a candle close
// (in order, shorts mirrored), which values are in force, a position's own reactions, and its registration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, moveOver, valuesFor, checkOwn, react } from '../signals.js';
import { DEFAULTS, OPTIONS, REACTIONS, REACTION_KEYS, SIGNAL_LIST } from '../options.js';
import register from '../index.js';

const MIN = 60000;
const flat = (n, v = 100) => Array.from({ length: n }, () => v);
// one candle a minute: the last close is the price now
const candle = (closes, params, extra = {}) => decide({ event: 'candle', position: { entry: 100, openedAt: 1, ...extra.position }, price: closes.at(-1), closes, tfMs: MIN, breakEven: 100.4, params, now: extra.now ?? 0, own: extra.own });

test('the new watches start off: nothing happens at a candle close by default', () => {
  assert.equal(candle([...flat(30), 50], {}), null, 'even a 50% drop');
  for (const k of ['trendDown', 'sharpDrop', 'overbought', 'noProgress']) assert.equal(DEFAULTS[k], 'off', k);
  assert.equal(DEFAULTS.signalExit, 'sell', 'the sell signal still sells');
  assert.equal(DEFAULTS.buyAgain, 'ignore');
});

test('moveOver: % move over the last minutes in the position\'s favour, null without enough candles', () => {
  assert.equal(moveOver([100, 100, 95], 95, 2, MIN), -5);
  assert.equal(moveOver([100, 100, 95], 95, 2, MIN, true), 5, 'a short gains on a fall');
  assert.equal(moveOver([95], 95, 2, MIN), null);
  assert.equal(moveOver([100, 95], 95, 1, 0), null, 'no candle size');
});

test('sharp drop: fires past its % within its minutes, with each reaction', () => {
  const closes = [...flat(20), 100, 99, 96]; // -4% in 2 minutes
  const p = (sharpDrop) => ({ sharpDrop, dropPct: 3, dropMinutes: 2 });
  assert.equal(candle(closes, p('sell')).action, 'sell');
  assert.equal(candle(closes, p('sell')).signal, 'drop');
  assert.equal(candle(closes, p('tighten')).action, 'stop');
  assert.equal(candle(closes, p('tighten')).stop, 96 * 0.99);
  assert.equal(candle(closes, p('fees')), null, 'below the break-even: keep, nothing to report');
  assert.equal(candle(closes, { ...p('sell'), dropPct: 5 }), null, 'a smaller drop than asked');
});

test('trend turns down: a slower fall over a longer window', () => {
  const closes = [...flat(10), ...Array.from({ length: 60 }, (_, i) => 100 - i * 0.05)]; // about -3% over an hour
  assert.equal(candle(closes, { trendDown: 'sell', trendPct: 2, trendMinutes: 60 }).signal, 'trend');
  assert.equal(candle(closes, { trendDown: 'sell', trendPct: 4, trendMinutes: 60 }), null);
});

test('overbought: RSI above the level; a short looks for oversold', () => {
  const up = Array.from({ length: 40 }, (_, i) => 100 + i);
  const down = Array.from({ length: 40 }, (_, i) => 140 - i);
  assert.equal(candle(up, { overbought: 'tighten', obRsi: 75, obPeriod: 14 }).signal, 'overbought');
  assert.equal(candle(down, { overbought: 'tighten', obRsi: 75, obPeriod: 14 }), null);
  assert.equal(candle(down, { overbought: 'tighten', obRsi: 75, obPeriod: 14 }, { position: { short: true } }).stop > 101, true, 'a short: stop above the price');
  assert.equal(candle(flat(5), { overbought: 'tighten' }), null, 'not enough candles for the RSI');
});

test('no progress: open long enough and still near the buy price', () => {
  const p = { noProgress: 'sell', stallHours: 24, stallPct: 1 };
  assert.equal(candle([...flat(10), 100.5], p, { now: 25 * 3600000 }).signal, 'stall');
  assert.equal(candle([...flat(10), 100.5], p, { now: 23 * 3600000 }), null, 'not open long enough');
  assert.equal(candle([...flat(10), 103], p, { now: 25 * 3600000 }), null, 'it moved');
});

test('watches are asked in order drop, trend, overbought, stall: the first that acts wins', () => {
  const closes = [...flat(70), 100, 99, 96];
  const both = { sharpDrop: 'tighten', dropPct: 3, dropMinutes: 2, trendDown: 'sell', trendPct: 2, trendMinutes: 60 };
  assert.equal(candle(closes, both).signal, 'drop');
  // a watch whose reaction does nothing now (fees not covered) lets the next one act
  assert.equal(candle(closes, { ...both, sharpDrop: 'fees' }).signal, 'trend');
});

test('buy signal while holding: ignored, or the stop moves to where the fees are covered', () => {
  const buy = (buyAgain, breakEven = 100.4) => decide({ event: 'buy', position: {}, price: 101, breakEven, params: { buyAgain } });
  assert.equal(buy('ignore'), null);
  assert.deepEqual([buy('breakEven').action, buy('breakEven').stop], ['stop', 100.4]);
  assert.equal(buy('breakEven', null), null, 'no break-even known');
});

test('react: off and ignore do nothing outside a sell signal', () => {
  assert.equal(react('off', { price: 100, reason: 'x' }), null);
  assert.equal(react('ignore', { price: 100, reason: 'x', event: 'sell' }).action, 'hold');
});

test('valuesFor: a position\'s own reaction > the strategy\'s > the default; thresholds only from the strategy', () => {
  const v = valuesFor({ sharpDrop: 'tighten', dropPct: 5 }, { sharpDrop: 'sell', dropPct: 9 });
  assert.equal(v.sharpDrop, 'sell');
  assert.equal(v.dropPct, 5, 'a position sets reactions, not thresholds');
  assert.equal(v.trendPct, DEFAULTS.trendPct);
  assert.equal(valuesFor({ signalExit: null }).signalExit, 'sell', 'empty = default');
});

test('checkOwn: only reaction keys, known choices, empty = as the strategy says', () => {
  assert.deepEqual(checkOwn({ sharpDrop: 'sell', trendDown: '' }), { sharpDrop: 'sell' });
  assert.throws(() => checkOwn({ dropPct: 2 }), /not a reaction/);
  assert.throws(() => checkOwn({ sharpDrop: 'maybe' }), /must be one of/);
  assert.throws(() => checkOwn({ overbought: 'sell' }), /must be one of/, 'overbought never sells');
});

test('option lists: every signal names real options, every default has an option, every reaction is explained', () => {
  const keys = new Set(OPTIONS.map((o) => o.key));
  for (const s of SIGNAL_LIST) for (const k of s.keys) assert.ok(keys.has(k), `${s.id}: ${k}`);
  assert.deepEqual([...keys].sort(), Object.keys(DEFAULTS).sort());
  for (const k of REACTION_KEYS) assert.equal(OPTIONS.find((o) => o.key === k).type, 'choice', k);
  const explained = new Set(REACTIONS.map((r) => r.value));
  for (const k of REACTION_KEYS) for (const c of OPTIONS.find((o) => o.key === k).choices) {
    assert.ok(explained.has(c.value) || c.value === 'off', `${k}: ${c.value} has no explanation on the Signals tab`);
  }
});

test('register: the signal set always, the Signals tab only where the api has tab (not in the backtester)', () => {
  const calls = [];
  register({ addSignals: (d) => calls.push(['signals', d]) });
  assert.deepEqual(calls.map((c) => c[0]), ['signals']);
  register({ addSignals: (d) => calls.push(['signals', d]), tab: (t) => calls.push(['tab', t]) });
  assert.deepEqual(calls.at(-1), ['tab', { id: 'signals', label: 'Signals', order: 50 }]);
});
