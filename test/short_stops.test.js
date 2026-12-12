// The stop of a short (trade-cfd plugin) is the mirror of a long's: above the price, the lowest of the
// fixed stop, the trailing stop and the run level. Core (src/risk/stops.js) and dashboard copy (client/src/stops.js)
// must agree, and both must match where the paper executor really buys back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeStop } from '../src/risk/stops.js';
import { activeStop as clientStop, stopSteps, stopMoves, stopKindName } from '../client/src/stops.js';

const short = { short: true, entry: 100, stop: 105, takeProfit: 90, trailingStopPct: 0.02, takeProfitRunPct: 0.01 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('short: the fixed stop while the trailing stop is still higher', () => {
  for (const f of [activeStop, clientStop]) {
    assert.deepEqual(f({ ...short, trailingStopPct: 0.06, lowest: 100 }), { price: 105, kind: 'stop-loss' }); // trailing at 106
  }
});

test('short: the trailing stop follows the lowest price down', () => {
  for (const f of [activeStop, clientStop]) {
    const s = f({ ...short, lowest: 95 });
    assert.equal(s.kind, 'trailing-stop');
    near(s.price, 95 * 1.02);
  }
});

test('short: past the take-profit, the run level (never above the take-profit) wins', () => {
  for (const f of [activeStop, clientStop]) {
    const s = f({ ...short, lowest: 85, runLow: 85 });
    assert.equal(s.kind, 'take-profit-run');
    near(s.price, 85 * 1.01);
    assert.deepEqual(f({ ...short, lowest: 89.5, runLow: 89.5, takeProfitRunPct: 0.05 }), { price: 90, kind: 'take-profit-run' });
  }
});

test('short: no stop at all = null; a long is unchanged', () => {
  assert.equal(activeStop({ short: true, entry: 100 }), null);
  assert.equal(clientStop({ short: true, entry: 100 }), null);
  assert.deepEqual(clientStop({ entry: 100, stop: 95 }), { price: 95, kind: 'stop-loss' });
});

test('chart steps of a short: start at the sale, only go down, end at the stop used now', () => {
  const p = { ...short, openedAt: 10, lowest: 94, runLow: null };
  const points = [{ time: 5, price: 101 }, { time: 10, price: 100 }, { time: 20, price: 96 }, { time: 30, price: 99 }, { time: 40, price: 94 }];
  const steps = stopSteps(points, p);
  assert.equal(steps[0], null);
  assert.equal(steps[1], 102); // trailing 2% above 100 is lower than the fixed 105
  for (let i = 2; i < steps.length; i++) assert.ok(steps[i] <= steps[i - 1], `step ${i} rose`);
  near(steps.at(-1), 94 * 1.02);
});

test('labels: a short buys back on a rise; its run level counts as a moving stop', () => {
  assert.equal(stopKindName('take-profit-run', true), 'Buys back on a rise at');
  assert.equal(stopKindName('take-profit-run', false), 'Sells on a drop at');
  assert.equal(stopKindName('stop-loss', true), 'Stop-loss');
  assert.equal(stopMoves({ runLow: 85 }), true);
  assert.equal(stopMoves({ stop: 105 }), false);
});
