import test from 'node:test';
import assert from 'node:assert/strict';
import PaperExecutor from '../src/executor/paper.js';
import { RiskManager } from '../src/risk/riskManager.js';
import { updateSettings, getSettings } from '../src/settings.js';

const ex = (eq = 10000) => new PaperExecutor(eq, { feePct: 0, slippagePct: 0 });
const candle = (o, h, l, c, t = 1) => ({ timestamp: t, open: o, high: h, low: l, close: c });

test('fractional sizing works for expensive assets (old bug: floor() gave 0)', () => {
  const e = ex();
  const pos = e.open('BTC/USDT', 90000, { qty: 0.05 });
  assert.ok(pos);
  assert.ok(Math.abs(e.cash - (10000 - 4500)) < 1e-9);
});

test('equity is marked to market', () => {
  const e = ex();
  e.open('BTC/USDT', 100, { qty: 10 });
  e.markToMarket('BTC/USDT', candle(100, 111, 100, 110));
  assert.ok(Math.abs(e.getEquity() - 10100) < 1e-9);
});

test('stop-loss triggers on the candle low', () => {
  const e = ex();
  e.open('BTC/USDT', 100, { qty: 10, stopLossPct: 0.02 });
  const t = e.markToMarket('BTC/USDT', candle(100, 100, 97, 99));
  assert.equal(t.reason, 'stop-loss');
  assert.ok(Math.abs(t.pnl - (-20)) < 1e-9);
  assert.equal(e.openCount(), 0);
});

test('fees and slippage reduce pnl', () => {
  const e = new PaperExecutor(10000, { feePct: 0.001, slippagePct: 0.0005 });
  e.open('X', 100, { qty: 10 });
  const t = e.close('X', 100, 'signal');
  assert.ok(t.pnl < 0);
});

test('leverage: liquidation loses the margin only', () => {
  const e = ex();
  e.open('X', 100, { qty: 10, leverage: 5 }); // notional 1000, margin 200
  assert.ok(Math.abs(e.cash - 9800) < 1e-9);
  const t = e.markToMarket('X', candle(100, 100, 70, 75));
  assert.equal(t.reason, 'liquidation');
  assert.ok(Math.abs(e.getEquity() - 9800) < 1e-9);
});

test('risk: size by risk, capped by position limit', () => {
  const r = new RiskManager({ riskPerTradePct: 0.01, stopLossPct: 0.02, maxPositionPct: 0.25 });
  // risk 100 / (price 100 * 2%) = 50 units ($5000) but cap is 25% = $2500 -> 25 units
  assert.ok(Math.abs(r.sizeFor({ equity: 10000, cash: 10000, price: 100, leverage: 1 }) - 25) < 1e-9);
});

test('risk: daily loss halts trading', () => {
  const r = new RiskManager({ maxDailyLossPct: 0.03, startingEquity: 10000 });
  r.update(10000, Date.UTC(2026, 0, 1, 10));
  r.update(9600, Date.UTC(2026, 0, 1, 12));
  assert.equal(r.halted, true);
  assert.equal(r.canOpen(0).ok, false);
  r.update(9600, Date.UTC(2026, 0, 2, 1)); // next UTC day clears a daily-loss halt
  assert.equal(r.halted, false);
});

test('risk: drawdown halt survives a new day', () => {
  const r = new RiskManager({ maxDrawdownPct: 0.1, maxDailyLossPct: 0, startingEquity: 10000 });
  r.update(8900, Date.UTC(2026, 0, 1));
  assert.equal(r.halted, true);
  r.update(8900, Date.UTC(2026, 0, 2));
  assert.equal(r.halted, true);
});

test('settings: leverage clamps to ceiling, behavior validated', () => {
  assert.equal(updateSettings({ leverage: 50 }).leverage, getSettings().leverageCeiling);
  assert.equal(updateSettings({ leverage: 0 }).leverage, 1);
  assert.throws(() => updateSettings({ behavior: 'yolo' }));
  updateSettings({ leverage: 1, behavior: 'approve' });
});

test('trailing stop follows the highest price', () => {
  const e = ex();
  e.open('X', 100, { qty: 10, trailingStopPct: 0.05 });
  assert.equal(e.markToMarket('X', candle(100, 120, 100, 118)), null); // high 120 recorded
  const t = e.markToMarket('X', candle(118, 118, 113, 114)); // trail = 120*0.95 = 114 -> low 113 hits it
  assert.equal(t.reason, 'trailing-stop');
  assert.ok(Math.abs(t.price - 114) < 1e-9);
});

test('gap below the stop fills at the open, not at the stop price', () => {
  const e = ex();
  e.open('X', 100, { qty: 10, stopLossPct: 0.02 }); // stop 98
  const t = e.markToMarket('X', candle(90, 91, 89, 90));
  assert.equal(t.reason, 'stop-loss');
  assert.ok(Math.abs(t.price - 90) < 1e-9);
});

test('per-position fee (stocks are commission free)', () => {
  const e = new PaperExecutor(10000, { feePct: 0.001, slippagePct: 0 });
  e.open('AAPL', 100, { qty: 10, feePct: 0 });
  const t = e.close('AAPL', 100, 'signal');
  assert.equal(t.fee, 0);
  assert.ok(Math.abs(e.cash - 10000) < 1e-9);
});

test('let it run past the take-profit: holds while rising, sells on the first drop, never below the take-profit', () => {
  const c = (o, h, l, cl, t) => ({ open: o, high: h, low: l, close: cl, timestamp: t });
  const ex = new PaperExecutor(10_000, { feePct: 0, slippagePct: 0 });
  ex.open('X', 100, { qty: 10, stopLossPct: 0.05, takeProfitPct: 0.04, takeProfitRunPct: 0.01 });
  assert.equal(ex.markToMarket('X', c(100, 104.5, 100, 104.2, 1)), null, 'reached 104: no sale');
  assert.equal(ex.positions.X.runHigh, 104.5);
  assert.equal(ex.markToMarket('X', c(104.2, 108, 104.3, 107.9, 2)), null, 'still rising');
  const t = ex.markToMarket('X', c(107.9, 108, 106.5, 106.8, 3));
  assert.equal(t.reason, 'take-profit-run');
  assert.ok(Math.abs(t.price - 108 * 0.99) < 1e-9, 'sold 1% below the high of 108');

  // a fall straight back through the take-profit sells at the take-profit (or the gap open)
  const ex2 = new PaperExecutor(10_000, { feePct: 0, slippagePct: 0 });
  ex2.open('X', 100, { qty: 10, stopLossPct: 0.05, takeProfitPct: 0.04, takeProfitRunPct: 0.05 });
  ex2.markToMarket('X', c(100, 104.1, 100, 104, 1));
  const t2 = ex2.markToMarket('X', c(104, 104.05, 103, 103.2, 2));
  assert.equal(t2.reason, 'take-profit-run');
  assert.equal(t2.price, 104);

  // off (0): sells at the take-profit as before
  const ex3 = new PaperExecutor(10_000, { feePct: 0, slippagePct: 0 });
  ex3.open('X', 100, { qty: 10, stopLossPct: 0.05, takeProfitPct: 0.04 });
  assert.equal(ex3.markToMarket('X', c(100, 104.5, 100, 104.2, 1)).reason, 'take-profit');
  // without a take-profit the setting does nothing
  ex3.open('Y', 100, { qty: 1, takeProfitPct: 0, takeProfitRunPct: 0.01 });
  assert.equal(ex3.positions.Y.takeProfitRunPct, 0);
});
