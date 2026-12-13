// The core side of position signals (src/strategy/signals.js): one signal set from a plugin, the behaviour
// without it (a sell signal sells), a rule that throws, a position's own reactions, and the options it adds to
// every strategy (registry.js optionsOf / defaultsOf, options.js checkOptions).
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerSignals, clearSignals, hasSignals, reactToSignal, checkOwnSignals, ownSignalsOf, signalOptions } from '../src/strategy/signals.js';
import { optionsOf, defaultsOf } from '../src/strategy/registry.js';
import { checkOptions } from '../src/strategy/options.js';
import { SIGNALS } from '../src/plugins/signals/signals.js';

const STRAT = { label: 'Test', defaults: { fast: 5 }, options: [{ key: 'fast', label: 'Fast', type: 'int', min: 1, max: 50 }] };

test('without a signal set: a sell signal sells, nothing else happens, no own reactions', () => {
  clearSignals();
  assert.equal(hasSignals(), false);
  assert.deepEqual(reactToSignal({ event: 'sell' }), { action: 'sell' });
  assert.equal(reactToSignal({ event: 'buy' }), null);
  assert.equal(reactToSignal({ event: 'candle' }), null);
  assert.deepEqual(checkOwnSignals({}), {});
  assert.throws(() => checkOwnSignals({ sharpDrop: 'sell' }), /Switch on the signals plugin/);
  assert.deepEqual(optionsOf(STRAT).map((o) => o.key), ['fast'], 'strategies keep only their own options');
  assert.deepEqual(defaultsOf(STRAT), { fast: 5 });
});

test('registerSignals: needs every part, one set only, the same set twice is fine', () => {
  clearSignals();
  assert.throws(() => registerSignals({ options: [], defaults: {}, decide() {} }, 'x'), /from x need checkOwn/);
  registerSignals(SIGNALS, 'signals');
  registerSignals(SIGNALS, 'signals'); // the bot loads plugins twice
  assert.throws(() => registerSignals({ ...SIGNALS }, 'other'), /already added by signals/);
  assert.ok(signalOptions().some((o) => o.key === 'sharpDrop'));
});

test('with the set: every strategy gets the signal options and defaults, its own win', () => {
  clearSignals();
  registerSignals(SIGNALS, 'signals');
  const keys = optionsOf(STRAT).map((o) => o.key);
  assert.equal(keys[0], 'fast');
  assert.ok(keys.includes('signalExit') && keys.includes('noProgress'));
  assert.equal(defaultsOf(STRAT).signalExit, 'sell');
  assert.equal(defaultsOf({ ...STRAT, defaults: { signalExit: 'ignore' } }).signalExit, 'ignore', 'a strategy may change a default');
  assert.deepEqual(checkOptions(STRAT, { sharpDrop: 'tighten', dropPct: 2 }), { sharpDrop: 'tighten', dropPct: 2 });
  assert.throws(() => checkOptions(STRAT, { sharpDrop: 'maybe' }), /must be one of/);
});

test('reactToSignal: the plugin answers; no answer to a sell = sell; a rule that throws = as without plugin + a note', () => {
  clearSignals();
  registerSignals(SIGNALS, 'signals');
  assert.equal(reactToSignal({ event: 'sell', position: {}, price: 100, params: { signalExit: 'ignore' } }).action, 'hold');
  clearSignals();
  const broken = { ...SIGNALS, decide() { throw new Error('boom'); } };
  registerSignals(broken, 'broken');
  assert.deepEqual(reactToSignal({ event: 'sell' }), { action: 'sell', note: 'signals failed (boom)' });
  assert.equal(reactToSignal({ event: 'candle' }), null);
  clearSignals();
  registerSignals({ ...SIGNALS, decide: () => null }, 'quiet');
  assert.deepEqual(reactToSignal({ event: 'sell' }), { action: 'sell' });
  clearSignals();
});

test('ownSignalsOf: the saved signals plus the older signalExit field', () => {
  assert.deepEqual(ownSignalsOf({ signalExit: 'fees' }), { signalExit: 'fees' });
  assert.deepEqual(ownSignalsOf({ signalExit: 'fees', signals: { signalExit: 'sell', sharpDrop: 'tighten' } }), { signalExit: 'sell', sharpDrop: 'tighten' });
  assert.deepEqual(ownSignalsOf(null), {});
});
