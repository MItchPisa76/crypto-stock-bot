// What opened a trade, what closed it and what the position signals did while it was open (display only):
// src/strategy/tradeSignals.js, kept on the position and copied to the closing trade by the paper executor,
// the real-money desk (fake exchange) and the backtester. No network, no real keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-tradesignals-${process.pid}.json`);
process.env.LIVE_BINANCE_API_KEY = 'k';
process.env.LIVE_BINANCE_SECRET = 's';

const { openedBy, noteSignal, noteMoved, closingFields } = await import('../src/strategy/tradeSignals.js');
const { default: PaperExecutor } = await import('../src/executor/paper.js');
const { LiveDesk } = await import('../src/live/liveDesk.js');
const { parseAsset } = await import('../src/assets.js');
await import('../src/strategy/index.js');
const { runBacktest } = await import('../src/backtest/engine.js');
const { generateSynthetic } = await import('../src/backtest/data.js');

const quiet = { info() {}, warn() {}, error() {} };
const TRAIL = { signal: 'feesCovered', label: 'Profit covers the fees', action: 'stop', stop: 99, reason: 'profit covers the fees: trailing stop 1.00% from the price' };

test('answers are counted per signal: fired, stop moved, asked to sell, kept', () => {
  const pos = {};
  noteSignal(pos, TRAIL, 10);
  noteMoved(pos, TRAIL);
  noteSignal(pos, TRAIL, 20);
  noteSignal(pos, { signal: 'sell', label: 'Sell signal', action: 'hold', reason: 'fees not covered yet' }, 30);
  noteSignal(pos, { signal: 'drop', label: 'Sharp drop', action: 'sell', reason: 'sharp drop of 3%' }, 40);
  noteSignal(pos, null);
  noteSignal(pos, { action: 'sell' }); // the plain strategy sell has no signal: not counted here
  assert.deepEqual(pos.signalLog.feesCovered, { label: 'Profit covers the fees', fired: 2, moved: 1, sold: 0, kept: 0, last: 20, note: TRAIL.reason });
  assert.equal(pos.signalLog.sell.kept, 1);
  assert.equal(pos.signalLog.drop.sold, 1);
  assert.equal(Object.keys(pos.signalLog).length, 3);
});

test('the closing fields: none from an older position, copies otherwise', () => {
  assert.deepEqual(closingFields({}), {});
  const pos = { openedBy: openedBy('approved', { name: 'crossover', label: 'Follow the trend', extra: 1 }) };
  noteSignal(pos, TRAIL, 1);
  const f = closingFields(pos);
  assert.deepEqual(f.openedBy, { how: 'approved', strategy: { name: 'crossover', label: 'Follow the trend' } });
  pos.signalLog.feesCovered.fired = 99;
  assert.equal(f.signalStats.feesCovered.fired, 1, 'a copy, not the live object');
  assert.deepEqual(openedBy('manual', null), { how: 'manual', strategy: null });
});

test('paper: the sell trade carries openedBy and signalStats', () => {
  const ex = new PaperExecutor(10_000, { feePct: 0, slippagePct: 0, logger: quiet });
  const pos = ex.open('binance:BTC/USDT', 100, { qty: 1, stopLossPct: 0.05, time: 1, openedBy: openedBy('signal', { name: 'dip', label: 'Buy dips' }) });
  assert.equal(pos.openedBy.how, 'signal');
  noteSignal(pos, TRAIL, 2);
  const t = ex.close('binance:BTC/USDT', 110, 'signal', { time: 3 });
  assert.equal(t.openedBy.strategy.label, 'Buy dips');
  assert.equal(t.signalStats.feesCovered.fired, 1);
  const plain = new PaperExecutor(10_000, { feePct: 0, slippagePct: 0, logger: quiet });
  plain.open('x', 100, { qty: 1, time: 1 });
  const old = plain.close('x', 101, 'signal', { time: 2 });
  assert.equal('openedBy' in old || 'signalStats' in old, false, 'nothing added without them');
});

test('real money: the live desk keeps openedBy on the position and copies both to its sell trade', async () => {
  const asset = parseAsset('binance:BTC/USDT');
  let price = 100;
  let stop = null; // the exchange stop order's status
  const ex = {
    async check() {}, async freeCash() { return 1e9; }, async minCost() { return 1; }, async held() { return 1; },
    async buy(m, cost) { return { orderId: 'b1', qty: cost / price, price, fee: 0 }; },
    async sell(m, qty) { return { orderId: 's1', qty, price, fee: 0 }; },
    async placeStop() { stop = 'open'; return { orderId: 't1' }; }, async cancel() { stop = 'canceled'; }, async order() { return { status: stop, qty: 1 }; },
  };
  const desk = new LiveDesk({ opts: { enabled: true, sandbox: false, maxOrder: 1e9, maxDailyLoss: 1e9, maxPositions: 5 }, brokerFor: () => ex, now: () => 1000 });
  desk.setVenueLive('binance', true);
  desk.setLive(asset, true);
  await desk.buy(asset, 100, { wantCost: 100, stopLossPct: 0.05, openedBy: openedBy('signal', { name: 'crossover', label: 'Follow the trend' }) });
  const pos = desk.positions[asset.id];
  assert.equal(pos.openedBy.how, 'signal');
  noteSignal(pos, TRAIL, 5);
  noteMoved(pos, TRAIL);
  price = 105;
  const t = await desk.sell(asset.id, 105, 'signal');
  assert.equal(t.openedBy.strategy.name, 'crossover');
  assert.equal(t.signalStats.feesCovered.moved, 1);
  assert.equal(t.live, true);
});

test('backtest: each round trip says how it opened and what the signals did', () => {
  const candles = generateSynthetic({ n: 1500, timeframe: '1h', seed: 3 });
  const r = runBacktest(candles, { timeframe: '1h', strategy: { feesTrail: 'trail' }, risk: { takeProfitPct: 0.06 } });
  assert.ok(r.trades.length > 0);
  assert.ok(r.trades.every((t) => t.openedBy?.how === 'signal' && t.openedBy.strategy?.name));
  const withStats = r.trades.filter((t) => t.signalStats?.feesCovered);
  assert.ok(withStats.length > 0);
  assert.ok(withStats.every((t) => t.signalStats.feesCovered.fired >= t.signalStats.feesCovered.moved));
});
