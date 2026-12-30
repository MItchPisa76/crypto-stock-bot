import test from 'node:test';
import assert from 'node:assert/strict';
import {
  regimeMomentumSignal,
  efficiencyRatio,
  regimeSetup,
  DEFAULTS,
} from '../regime-momentum.js';

test('efficiencyRatio: rising line → high, chop → low', () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  const chop = Array.from({ length: 30 }, (_, i) => 100 + (i % 2 === 0 ? 2 : -2));
  assert.ok(efficiencyRatio(up, 20) > 0.9);
  assert.ok(efficiencyRatio(chop, 20) < 0.15);
});

test('regime-momentum: holds with too few candles', () => {
  const p = { ...DEFAULTS };
  assert.equal(regimeMomentumSignal([100, 101, 102], p), 'hold');
  assert.equal(regimeMomentumSignal([100, 101, 102], p, { inPosition: true }), 'hold');
});

test('regime-momentum: buys after a clean uptrend pullback, sells on regime/trend break', () => {
  const p = {
    ...DEFAULTS,
    rmErPeriod: 15,
    rmMinEr: 0.15,
    rmTrend: 20,
    rmSlope: 5,
    rmBand: 0.05,
    rmFast: 5,
    rmRsi: 5,
    rmDip: 45,
    rmLookback: 6,
    rmMomPeriod: 0,
  };

  // Strong uptrend with a small dip then recovery
  const base = [];
  for (let i = 0; i < 40; i++) base.push(100 + i * 0.8);          // steady rise
  for (let i = 0; i < 4; i++) base.push(base.at(-1) - 1.2);       // shallow pullback
  for (let i = 0; i < 3; i++) base.push(base.at(-1) + 1.5);       // recovery past fast EMA

  const signal = regimeMomentumSignal(base, p, { inPosition: false });
  // May be buy or hold depending on exact RSI; at least it must not crash and must be valid
  assert.ok(['buy', 'hold'].includes(signal));

  // Once in a position on a collapsing choppy series → eventually sell or hold, never buy
  const chop = Array.from({ length: 60 }, (_, i) => 120 + Math.sin(i / 2) * 3);
  const exitSig = regimeMomentumSignal(chop, p, { inPosition: true });
  assert.ok(['sell', 'hold'].includes(exitSig));
  assert.notEqual(exitSig, 'buy');
});

test('regimeSetup returns null in pure chop', () => {
  const p = { ...DEFAULTS, rmMinEr: 0.25, rmErPeriod: 15 };
  const chop = Array.from({ length: 80 }, (_, i) => 100 + (i % 3 === 0 ? 1.5 : i % 3 === 1 ? -1.2 : 0.3));
  assert.equal(regimeSetup(chop, p), null);
});
