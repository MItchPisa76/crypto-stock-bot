// signalSettings (src/strategy/signals.js): the position signals a run used, in words, and the comparison's
// rows that carry them as `signalsUsed` (shown under each result on the Backtest tab, printed by npm run backtest).
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerSignals, clearSignals, signalSettings } from '../src/strategy/signals.js';
import { SIGNALS } from '../src/plugins/signals/signals.js';

test('signalSettings: nothing without a signal set', () => {
  clearSignals();
  assert.deepEqual(signalSettings({ sharpDrop: 'sell' }), []);
});

test('signalSettings: only the signals switched on, with their values in words', () => {
  registerSignals(SIGNALS, 'signals');
  // the defaults: only the sell signal is on
  assert.deepEqual(signalSettings().map((s) => s.signal), ['Sell signal']);
  assert.match(signalSettings()[0].text, /^On a sell signal: Sell, Tightened stop 1$/);
  // 'ignore' and 'off' switch a signal off
  assert.deepEqual(signalSettings({ signalExit: 'ignore' }), []);
  const on = signalSettings({ sharpDrop: 'sell', dropPct: 0.5, dropMinutes: 60, feesTrail: 'trail', feesTrailNarrow: true });
  assert.deepEqual(on.map((s) => s.signal), ['Sell signal', 'Sharp drop', 'Profit covers the fees']);
  assert.equal(on[1].text, 'On a sharp drop: Sell, Drop of 0.5, Drop: within 60');
  assert.match(on[2].text, /: on/); // a bool in words
  clearSignals();
});

test('compare: each row has signalsUsed for its own values', async () => {
  process.env.DEMO = 'true';
  registerSignals(SIGNALS, 'signals');
  const { compareStrategies } = await import('../src/backtest/compare.js');
  const { generateSynthetic } = await import('../src/backtest/data.js');
  const candles = generateSynthetic({ n: 600, timeframe: '1h', seed: 3 });
  const c = compareStrategies(candles, {
    timeframe: '1h', symbol: 'X/USD', assetType: 'crypto', startingEquity: 10_000, risk: {},
    strategyParams: { crossover: { sharpDrop: 'tighten' } },
  }, { names: ['crossover', 'breakout'] });
  const byName = Object.fromEntries(c.rows.map((r) => [r.name, r.signalsUsed.map((s) => s.signal)]));
  assert.deepEqual(byName.crossover, ['Sell signal', 'Sharp drop']);
  assert.deepEqual(byName.breakout, ['Sell signal']); // crossover's values never reach the others
  clearSignals();
});
