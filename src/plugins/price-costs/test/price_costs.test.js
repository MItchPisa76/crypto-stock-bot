import test from 'node:test';
import assert from 'node:assert/strict';
import { feeText, roundTrip } from '../ui/roundTrip.js';
import register from '../index.js';

const money = (v, d = 2) => `${v.toFixed(d)} $`;
const percent = (v) => `${v.toFixed(3)}%`;

test('round trip: fee and slippage twice, the spread once; a commission per order weighs on a small order', () => {
  const t = roundTrip({ value: 50, price: 100, spreadPct: 0.002, costs: { feePct: 0.001, slippagePct: 0.0005 } });
  assert.ok(Math.abs(t.fees - 0.1) < 1e-9 && Math.abs(t.spread - 0.1) < 1e-9 && Math.abs(t.slippage - 0.05) < 1e-9);
  assert.ok(Math.abs(t.pct - 0.5) < 1e-9);
  assert.equal(roundTrip({ value: 50, price: 100, costs: { commission: { min: 1 } } }).pct, 4);
  assert.equal(roundTrip({ value: 0, price: 100, costs: {} }), null);
});

test('fee in words', () => {
  assert.equal(feeText({ feePct: 0.001 }, money, percent), '0.100% per order');
  assert.equal(feeText({ feePct: 0, commission: { min: 1 } }, money, percent), '1.00 $ per order');
  assert.equal(feeText({ feePct: 0, commission: { perShare: 0.005, min: 1 } }, money, percent), '0.0050 $ a share, at least 1.00 $ per order');
  assert.equal(feeText({ feePct: 0 }, money, percent), 'no commission');
});

test('plugin: only a panel at the top of the asset view', () => {
  const added = [];
  register({ panel: (p) => added.push(p.id) });
  assert.deepEqual(added, ['asset-top']);
});
