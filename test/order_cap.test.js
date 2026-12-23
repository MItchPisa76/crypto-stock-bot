// Paper buys are capped at the real-money maximum order (LIVE_MAX_ORDER), so paper and real buy the same amount,
// unless another amount per paper buy is chosen in Settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RiskManager } from '../src/risk/riskManager.js';
import PaperExecutor from '../src/executor/paper.js';
import { Trader } from '../src/trader.js';
import { parseAsset } from '../src/assets.js';
import { getSettings, restoreSettings, snapshotSettings, updateSettings } from '../src/settings.js';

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

// ---------- the amount chosen in Settings (paperBuyAmount): paper only ----------

const ID = 'binance:BTC/USDT';
const make = () => {
  const executor = new PaperExecutor(10000, { feePct: 0.001, slippagePct: 0 });
  const t = new Trader({ assets: [parseAsset(ID)], executor, risk: new RiskManager({ startingEquity: 10000 }), demo: true, persist: false });
  t.live.opts.maxOrder = 50;
  t.state[ID].lastPrice = 100;
  return t;
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('paperBuyAmount: nothing chosen = LIVE_MAX_ORDER, an amount = that amount, 0 = the risk limits', (ctx) => {
  ctx.after(() => updateSettings({ paperBuyAmount: null }));
  const t = make();
  near(t.sizing(ID, 100).notional, 50);
  updateSettings({ paperBuyAmount: 300 });
  near(t.sizing(ID, 100).notional, 300);
  near(t.manualPreview(ID).suggestedValue, 300); // the Open a position form starts from it too
  near(t.getStatus(ID).sizing.amount, 300);
  assert.equal(t.getStatus(ID).paperBuyAmount, 300);
  updateSettings({ paperBuyAmount: 0 });
  const free = t.sizing(ID, 100);
  assert.notEqual(free.limitedBy, 'order');
  assert.ok(free.notional > 300);
  updateSettings({ paperBuyAmount: 1_000_000 });
  near(t.sizing(ID, 100).notional, free.notional); // an amount never goes past the risk limits
});

test('paperBuyAmount: real money keeps LIVE_MAX_ORDER whatever is chosen', (ctx) => {
  ctx.after(() => updateSettings({ paperBuyAmount: null }));
  const t = make();
  t.live.isLive = () => true;
  for (const v of [300, 0, 10]) {
    updateSettings({ paperBuyAmount: v });
    near(t.sizing(ID, 100).notional, 50);
  }
});

test('paperBuyAmount: with a euro cash the amount is in euro', (ctx) => {
  ctx.after(() => updateSettings({ paperBuyAmount: null }));
  const EUR = 'kraken:BTC/EUR';
  const t = new Trader({ assets: [parseAsset(EUR)], executor: new PaperExecutor(10000, { slippagePct: 0 }), risk: new RiskManager({ startingEquity: 10000 }), demo: true, persist: false });
  t.state[EUR].lastPrice = 100;
  t.movePaperCash({ into: true, amount: 5000, rate: 1.25 });
  updateSettings({ paperBuyAmount: 200 });
  near(t.sizing(EUR, 100).notional, 200);
  const { amount, value } = t.getStatus(EUR).sizing;
  near(amount, 200); // €
  near(value, 250); // account dollars
});

test('paperBuyAmount: checked, saved and restored', (ctx) => {
  ctx.after(() => updateSettings({ paperBuyAmount: null }));
  for (const bad of [-1, 0.5, 1_000_001, NaN, '100', {}]) assert.throws(() => updateSettings({ paperBuyAmount: bad }), /paperBuyAmount/);
  assert.equal(getSettings().paperBuyAmount, null);
  updateSettings({ paperBuyAmount: 120 });
  const saved = snapshotSettings();
  updateSettings({ paperBuyAmount: null });
  restoreSettings(saved);
  assert.equal(getSettings().paperBuyAmount, 120);
  restoreSettings({ paperBuyAmount: 'broken' });
  assert.equal(getSettings().paperBuyAmount, 120, 'a damaged value is ignored');
});
