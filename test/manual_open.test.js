import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-manual-${process.pid}.json`);

const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');
const { updateSettings } = await import('../src/settings.js');

const BTC = 'binance:BTC/USDT';
const AAPL = 'alpaca:AAPL';

function trader() {
  updateSettings({ leverage: 1 });
  const t = new Trader({ assets: parseAssets([BTC, AAPL]), demo: true });
  t.state[BTC].lastPrice = 100;
  return t;
}

test('manual open: defaults come from the bot, the order opens a paper position marked as yours', () => {
  const t = trader();
  const p = t.manualPreview(BTC);
  assert.equal(p.ok, true);
  assert.equal(p.price, 100);
  assert.ok(p.suggestedValue > 0 && p.suggestedValue <= p.equity * 0.25 + 1, 'the size the bot would pick');
  assert.ok(p.maxValue > 9000 && p.maxValue < 10_000, 'cash after fees and slippage');
  assert.equal(p.stopLossPct, 0.02);

  const pos = t.openPosition(BTC, { value: 1000, stopLossPct: 0.05, takeProfitPct: 0.1, trailingStopPct: 0 });
  assert.equal(pos.manual, true);
  assert.ok(Math.abs(pos.qty * pos.entry - 1000) < 0.01, 'the amount is the position value');
  assert.ok(Math.abs(pos.stop - pos.entry * 0.95) < 1e-9);
  assert.ok(Math.abs(pos.takeProfit - pos.entry * 1.1) < 1e-9);
  assert.equal(t.executor.trades.at(-1).manual, true);
  assert.ok(t.executor.cash < 9000);

  // it is then managed like any other position
  t.handleTick?.(BTC, 94);
  assert.match(t.manualPreview(BTC).reason, /already an open position/);
  assert.throws(() => t.openPosition(BTC, { value: 100 }), /already an open position/);
});

test('manual open: refuses without a price, while halted, over the cash, with bad numbers, or on real money', () => {
  const t = trader();
  assert.match(t.manualPreview(AAPL).reason, /No price yet/);
  assert.throws(() => t.openPosition(AAPL, { value: 100 }), /No price yet/);
  assert.throws(() => t.openPosition(BTC, { value: 0 }), /above \$0/);
  assert.throws(() => t.openPosition(BTC, { value: 50_000 }), /Not enough cash: at most [\d.,]+ \$/);
  assert.throws(() => t.openPosition(BTC, { value: 100, stopLossPct: 0.9 }), /Stop-loss must be between 0 and 50%/);
  assert.throws(() => t.openPosition('kraken:XYZ/USD', { value: 100 }), /Unknown asset/);
  t.risk.halt('manual', 'test');
  assert.throws(() => t.openPosition(BTC, { value: 100 }), /halted\. Press Resume/);
  t.resumeTrading();
  t.live.isLive = (id) => id === BTC;
  assert.throws(() => t.openPosition(BTC, { value: 100 }), /paper positions only/);
});

test('manual open: respects the most open positions and clears a waiting buy for that asset', () => {
  const t = trader();
  t.pending.set('1', { id: '1', symbol: BTC, side: 'buy', price: 100 });
  t.openPosition(BTC, { value: 500 });
  assert.equal(t.pending.size, 0);
  updateSettings({ risk: { maxOpenPositions: 1 } });
  try {
    t.state[AAPL].lastPrice = 200;
    assert.throws(() => t.openPosition(AAPL, { value: 100 }), /most open positions allowed \(1\)/);
  } finally {
    updateSettings({ risk: { maxOpenPositions: null } });
  }
});

test('manual open: leverage per position, up to the ceiling; stocks 1x only', () => {
  const t = trader();
  const p1 = t.manualPreview(BTC);
  assert.equal(p1.leverage, 1); // the dashboard's leverage by default
  assert.equal(p1.canLeverage, true);
  assert.equal(p1.leverageCeiling, 5);
  assert.equal(p1.liquidationPrice, null);

  const p3 = t.manualPreview(BTC, { leverage: 3 });
  assert.equal(p3.leverage, 3);
  assert.ok(p3.maxValue > p1.maxValue * 2.5, 'more buying power with leverage');
  assert.ok(Math.abs(p3.liquidationPrice - 100 * (1 - 1 / 3 + 0.005)) < 1e-9);
  assert.throws(() => t.manualPreview(BTC, { leverage: 6 }), /between 1x and 5x/);
  assert.throws(() => t.openPosition(BTC, { value: 100, leverage: 0.5 }), /between 1x and 5x/);
  assert.throws(() => t.openPosition(BTC, { value: 100, leverage: 'lots' }), /between 1x and 5x/);

  const pos = t.openPosition(BTC, { value: 3000, stopLossPct: 0.05, leverage: 3 });
  assert.equal(pos.leverage, 3);
  assert.ok(Math.abs(pos.qty * pos.entry - 3000) < 0.01, 'the amount is the position value');
  assert.ok(pos.liquidation > 0 && pos.liquidation < pos.entry);
  assert.ok(t.executor.cash > 8900, 'only the margin (about a third) leaves the cash');

  t.state[AAPL].lastPrice = 200;
  const s = t.manualPreview(AAPL, { leverage: 3 });
  assert.equal(s.leverage, 1);
  assert.equal(s.canLeverage, false);
  assert.throws(() => t.openPosition(AAPL, { value: 400, leverage: 2 }), /Stocks trade without leverage/);
  assert.equal(t.openPosition(AAPL, { value: 400, leverage: 1 }).leverage, 1);

  updateSettings({ leverage: 2 });
  assert.equal(t.manualPreview(BTC).leverage, 2); // no choice made: the dashboard's leverage
  updateSettings({ leverage: 1 });
});
