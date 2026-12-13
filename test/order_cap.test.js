// Paper buys are capped at the real-money maximum order (LIVE_MAX_ORDER), so paper and real buy the same amount.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RiskManager } from '../src/risk/riskManager.js';

const base = { equity: 10000, cash: 10000, price: 100, riskPerTradePct: 0.01, stopLossPct: 0.02, maxPositionPct: 1 };

test('sizeDetail: orderRoom caps the value of one buy', () => {
  const r = new RiskManager();
  const free = r.sizeDetail(base);
  assert.notEqual(free.limitedBy, 'order', 'no cap without orderRoom');
  const capped = r.sizeDetail({ ...base, orderRoom: 50 });
  assert.equal(capped.limitedBy, 'order');
  assert.ok(Math.abs(capped.notional - 50) < 1e-9);
  const loose = r.sizeDetail({ ...base, orderRoom: 1e9 });
  assert.equal(loose.qty, free.qty, 'a cap above the risk size changes nothing');
});
