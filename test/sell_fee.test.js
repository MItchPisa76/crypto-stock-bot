import { test } from 'node:test';
import assert from 'node:assert/strict';
import PaperExecutor from '../src/executor/paper.js';

test('sell fee now: the fee selling at a price would cost, the same rules as a real close', () => {
  const ex = new PaperExecutor(10_000, { feePct: 0.001, slippagePct: 0 });
  assert.equal(ex.sellFeeAt('x', 100), null, 'no position');
  ex.open('x', 100, { qty: 10 });
  assert.ok(Math.abs(ex.sellFeeAt('x', 120) - 10 * 120 * 0.001) < 1e-9);
  assert.equal(ex.sellFeeAt('x', 0), null, 'no price');
  const fee = ex.sellFeeAt('x', 110);
  const t = ex.close('x', 110, 'signal', { exact: true });
  assert.ok(Math.abs(t.fee - fee) < 1e-9, 'the sale charges what was shown');
});
