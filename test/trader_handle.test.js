// What a plugin gets from api.onTrader: read-only copies, paper actions, and for real money only
// closePosition / panic / setMode. And the trader still runs with no plugins at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-trader-handle-${process.pid}.json`);

const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');
const { traderHandle } = await import('../src/core/traderHandle.js');
const { getSettings, updateSettings } = await import('../src/settings.js');

const BTC = 'binance:BTC/USDT';
const make = () => new Trader({ assets: parseAssets([BTC]), demo: true });

test('the handle is frozen and offers only its listed functions (no live desk, risk manager or secrets)', () => {
  const h = traderHandle(make());
  assert.equal(Object.isFrozen(h), true);
  assert.deepEqual(Object.keys(h).sort(), [
    'accountLine', 'alertChannels', 'applyStrategySetup', 'assetState', 'assets', 'closePaper', 'closePaperWallet', 'closePosition', 'demo', 'directionOf', 'equity', 'equityPoints',
    'freshPaperAccount', 'haltState', 'isHidden', 'isLive', 'movePaperCash', 'newsEnabled', 'newsFor', 'onUpdate', 'openPositions', 'panic', 'paperAccount',
    'paperPositions', 'paperWallets', 'pendingApprovals', 'portfolioLimits', 'priceHistory', 'realMoneySummary', 'realTrades', 'resetPaperCash', 'resetPaperStats', 'riskState', 'running',
    'saveSoon', 'setMode', 'setPaperWalletRate', 'strategySetup',
  ]);
  for (const k of Object.keys(h)) assert.equal(typeof h[k], 'function', k);
  for (const k of ['live', 'risk', 'executor', 'secrets', 'state', 'updateSettings']) assert.equal(h[k], undefined, k);
});

test('directionOf: long with no direction plugin, long for an unknown asset', () => {
  const h = traderHandle(make());
  assert.equal(h.directionOf(BTC), 'long');
  assert.equal(h.directionOf('binance:NOPE/USDT'), 'long');
});

test('views are copies: changing them does not change the trader', () => {
  const t = make();
  t.executor.open(BTC, 100, { qty: 2 });
  const entry = t.executor.positions[BTC].entry; // the fill includes slippage
  const h = traderHandle(t);
  const acc = h.paperAccount();
  acc.positions[0].qty = 999;
  acc.startingEquity = 1;
  h.openPositions()[0].entry = 1;
  h.riskState().halted = true;
  h.assets()[0].symbol = 'X';
  assert.equal(t.executor.positions[BTC].qty, 2);
  assert.equal(t.executor.positions[BTC].entry, entry);
  assert.notEqual(t.executor.startingEquity, 1);
  assert.equal(t.risk.getState().halted, false);
  assert.notEqual(t.assets[0].symbol, 'X');
  assert.deepEqual(h.paperPositions().map(p => [p.id, p.qty, p.entry]), [[BTC, 2, entry]]);
  assert.deepEqual(h.openPositions().map(p => [p.symbol, p.live]), [[BTC, false]]);
  assert.deepEqual(h.realMoneySummary().open, 0);
  t.live.trades.push({ side: 'sell', symbol: BTC, price: 100, qty: 1, fee: 0.1, pnl: 1, reason: 'signal', time: 1, live: true });
  h.realTrades()[0].price = 1;
  assert.equal(t.live.trades[0].price, 100); // real trades are copies too
  t.state[BTC].priceHistory = [100, 200, 300, 400, 500].map((time, i) => ({ time, price: 10 + i, open: 1 }));
  assert.deepEqual(h.priceHistory(BTC, 250), [{ t: 300, price: 12 }, { t: 400, price: 13 }, { t: 500, price: 14 }]);
  assert.deepEqual(h.priceHistory(BTC, 0, 2).map((p) => p.t), [100, 400, 500]); // thinned, the newest kept
  h.priceHistory(BTC)[0].price = 0;
  assert.equal(t.state[BTC].priceHistory[0].price, 10);
  assert.deepEqual(h.priceHistory('nope:X'), []);
  t.state[BTC].priceHistory = [{ time: 1, price: 10, smaFast: 9, smaSlow: 8 }, { time: 2, price: 11, smaFast: null }];
  assert.deepEqual(h.priceHistory(BTC), [{ t: 1, price: 10, fast: 9, slow: 8 }, { t: 2, price: 11 }]); // the strategy's lines when known
});

test('actions: setMode is checked by the settings, panic closes and halts, closePosition closes one', () => {
  const t = make();
  const h = traderHandle(t);
  const before = getSettings().behavior;
  try {
    h.setMode('signals');
    assert.equal(getSettings().behavior, 'signals');
    assert.throws(() => h.setMode('yolo'), /behavior must be one of/);
    assert.equal(getSettings().behavior, 'signals');
  } finally {
    updateSettings({ behavior: before });
  }
  t.executor.open(BTC, 100, { qty: 1 });
  h.closePosition(BTC);
  assert.equal(t.executor.positions[BTC], undefined);
  t.executor.open(BTC, 100, { qty: 1 });
  h.panic();
  assert.equal(t.executor.positions[BTC], undefined);
  assert.equal(h.haltState().halted, true);
});

test('no plugins: the trader runs without alert channels and plugin values', () => {
  const t = make();
  assert.deepEqual(t.alertChannels(), []);
  assert.deepEqual(traderHandle(t).alertChannels(), []);
  t.executor.open(BTC, 100, { qty: 1 });
  t.closePaper(BTC, 'signal');
  assert.equal(t.executor.trades.length, 2);
});
