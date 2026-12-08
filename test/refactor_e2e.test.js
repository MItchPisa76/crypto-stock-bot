// Refactor check (core + plugins): a demo run fed with fixed candles must give exactly the same trades,
// account, status structure and saved state before and after each step of the refactor.
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-refactor-${process.pid}.json`);

const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');
const { updateSettings } = await import('../src/settings.js');
const { default: PaperExecutor } = await import('../src/executor/paper.js');
const { RiskManager } = await import('../src/risk/riskManager.js');
const { matchSnapshot, shapeOf, withoutOpenSessionFields } = await import('./refactor/snapshot.js');
// load the plugins as the server does, so features moved into plugins are part of the run
const { startPlugins } = await import('../src/core/plugins/boot.js');
const { registry: plugins } = await startPlugins();

const file = path.join(os.tmpdir(), `state-refactor-${process.pid}.json`);
const IDS = ['binance:BTC/USDT', 'alpaca:AAPL'];
const START = Date.UTC(2026, 0, 5, 0, 0); // a Monday
const STEP = 5 * 60_000;

test.after(() => {
  for (const f of [file, process.env.ASSET_STORE, file.replace(/\.json$/, '.news.json'), file.replace(/\.json$/, '.history.json')]) {
    try { fs.unlinkSync(f); } catch { /* none */ }
  }
  updateSettings({ behavior: 'approve' });
});

/** Fixed candles: a slow wave with a drift, different per asset. */
function candle(k, i) {
  const base = k === 0 ? 30_000 : 180;
  const close = base * (1 + 0.06 * Math.sin(i / 23 + k) + 0.03 * Math.sin(i / 7) + i * 0.0001);
  const open = base * (1 + 0.06 * Math.sin((i - 1) / 23 + k) + 0.03 * Math.sin((i - 1) / 7) + (i - 1) * 0.0001);
  return { timestamp: START + i * STEP, open, high: Math.max(open, close) * 1.002, low: Math.min(open, close) * 0.998, close, volume: 100 + (i % 10) };
}

const make = () => new Trader({
  assets: parseAssets(IDS), demo: true, persist: true, stateFile: file, plugins,
  executor: new PaperExecutor(10_000, { feePct: 0.001, slippagePct: 0 }), risk: new RiskManager({ startingEquity: 10_000 }),
});

const round = (n) => (typeof n === 'number' ? +n.toPrecision(10) : n);
const trades = (t) => t.executor.trades.map(x => ({ symbol: x.symbol, side: x.side, price: round(x.price), qty: round(x.qty), reason: x.reason, pnl: round(x.pnl), fee: round(x.fee) }));
const positions = (t) => Object.values(t.executor.positions).map(p => ({ symbol: p.symbol, entry: round(p.entry), qty: round(p.qty), stop: round(p.stop), takeProfit: round(p.takeProfit), highest: round(p.highest), lowest: round(p.lowest) }));

test('refactor baseline: fixed candles give the same trades, account, status and saved state', () => {
  updateSettings({ behavior: 'auto' });
  const a = make();
  for (let i = 1; i <= 700; i++) IDS.forEach((id, k) => a.handleCandle(id, candle(k, i)));
  const status = a.getStatus();
  matchSnapshot('e2e-run', {
    trades: trades(a),
    positions: positions(a),
    cash: round(a.executor.cash),
    equity: round(a.executor.getEquity()),
    signals: IDS.map(id => a.state[id].lastSignal),
    risk: { halted: a.risk.halted, reason: a.risk.haltReason ?? null },
  });
  matchSnapshot('e2e-status-shape', shapeOf(withoutOpenSessionFields(status))); // same shape in and out of trading hours

  a.save({ running: true });
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  matchSnapshot('e2e-state-shape', shapeOf(saved));
  matchSnapshot('e2e-state-executor', { cash: round(saved.executor.cash), trades: saved.executor.trades.length, positions: Object.keys(saved.executor.positions).sort() });

  // restart from the saved state, then a few more candles
  const b = make();
  matchSnapshot('e2e-restored', { cash: round(b.executor.cash), trades: trades(b), positions: positions(b), wasRunning: b.restored?.wasRunning ?? null });
  for (let i = 701; i <= 760; i++) IDS.forEach((id, k) => b.handleCandle(id, candle(k, i)));
  matchSnapshot('e2e-after-restart', { trades: trades(b).slice(-6), cash: round(b.executor.cash), equity: round(b.executor.getEquity()) });
  b.persist = false;
});
