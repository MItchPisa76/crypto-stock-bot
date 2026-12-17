// Which signal sold a trade or moved the stop it hit, and when a trailing stop started (2.7.0): the paper
// executor (tightenStop / close / markTrailing), the backtest trades and comparison counts, and the dashboard copy.
import test from 'node:test';
import assert from 'node:assert/strict';

await import('../src/strategy/index.js'); // the strategy plugins and the signals plugin, as in the bot
const { default: PaperExecutor } = await import('../src/executor/paper.js');
const { runBacktest } = await import('../src/backtest/engine.js');
const { signalCounts, strategyOf } = await import('../src/backtest/compare.js');
const { pairTrades, noteText } = await import('../client/src/format.js');

const ex = () => new PaperExecutor(10000, { feePct: 0, slippagePct: 0 });
const candle = (o, h, l, c, t = 1) => ({ timestamp: t, open: o, high: h, low: l, close: c });

test('paper: a signal that moves the stop is kept on the position, and named on the stop-loss trade', () => {
  const e = ex();
  e.open('X', 100, { qty: 1, stopLossPct: 0.1 });
  e.markToMarket('X', candle(100, 110, 100, 110, 2));
  assert.equal(e.tightenStop('X', 105, { signal: 'Overbought', note: 'overbought: stop tightened to 1.00% from the price' }), true);
  assert.deepEqual(e.positions.X.stopBy, { signal: 'Overbought', note: 'overbought: stop tightened to 1.00% from the price' });
  assert.equal(e.tightenStop('X', 104, { signal: 'Other' }), false, 'a stop only moves closer');
  assert.equal(e.positions.X.stopBy.signal, 'Overbought');
  const t = e.markToMarket('X', candle(106, 106, 104, 104, 3));
  assert.equal(t.reason, 'stop-loss');
  assert.equal(t.signal, 'Overbought');
  assert.equal(t.signalNote, 'overbought: stop tightened to 1.00% from the price');
});

test('paper: a sale names its signal (why); other closes carry no signal fields', () => {
  const e = ex();
  e.open('X', 100, { qty: 1 });
  const sold = e.close('X', 101, 'signal', { why: { signal: 'Sharp drop', note: 'sharp drop of 3.00% in 60 min' } });
  assert.deepEqual([sold.signal, sold.signalNote], ['Sharp drop', 'sharp drop of 3.00% in 60 min']);
  e.open('Y', 100, { qty: 1 });
  e.tightenStop('Y', 99, { signal: 'Overbought', note: 'x' }); // no last price yet: refused
  const plain = e.close('Y', 100, 'manual');
  assert.equal('signal' in plain, false);
  assert.equal('signalNote' in plain, false, 'the saved trade keeps its old shape');
});

test('paper: markTrailing keeps the first start only', () => {
  const e = ex();
  e.open('X', 100, { qty: 1 });
  assert.equal(e.markTrailing('X', 1000, 'Profit covers the fees'), true);
  assert.equal(e.markTrailing('X', 2000, 'Trailing stop'), false);
  assert.deepEqual([e.positions.X.trailingSince, e.positions.X.trailingBy], [1000, 'Profit covers the fees']);
  assert.equal(e.markTrailing('none', 1), false);
});

test('backtest: the trade sold by a signal names it, and the comparison counts trades per signal', () => {
  const RISK = { feePct: 0, slippagePct: 0, takeProfitPct: 0, stopLossPct: 0.2, trailingStopPct: 0, maxDailyLossPct: 0, maxDrawdownPct: 0, maxPositionPct: 1, riskPerTradePct: 0.05 };
  const closes = [...Array(30).fill(100), 101, 102, 103, 97, 96, 95, 94, 93, 92, 91];
  const data = closes.map((c, i) => ({ timestamp: 1_700_000_000_000 + i * 3_600_000, open: c, high: c, low: c, close: c, volume: 1 }));
  const strategy = { name: 'breakout', breakoutEntry: 20, breakoutExit: 10, breakoutTrend: 0, cooldownCandles: 0, signalExit: 'ignore', sharpDrop: 'sell', dropPct: 3, dropMinutes: 60 };
  const r = runBacktest(data, { strategy, risk: RISK, timeframe: '1h' });
  const sold = r.trades.find((t) => t.signal);
  assert.ok(sold, 'a trade names its signal');
  assert.match(sold.signalNote, /drop/);
  assert.deepEqual(signalCounts(r.trades.filter((t) => t.signal)), { [sold.signal]: r.trades.filter((t) => t.signal).length });
  assert.deepEqual(signalCounts([{}, { signal: 'A' }, { signal: 'A' }, { signal: 'B' }]), { A: 2, B: 1 });
});

test('compare: each strategy gets its own values when given, else the shared ones, never both', () => {
  const base = { strategy: { name: 'crossover', smaFast: 5, sharpDrop: 'sell' }, strategyParams: { dip: { dipPct: 3 } } };
  assert.deepEqual(strategyOf(base, 'dip'), { dipPct: 3, name: 'dip' });
  assert.deepEqual(strategyOf(base, 'breakout'), { smaFast: 5, sharpDrop: 'sell', name: 'breakout' });
  assert.deepEqual(strategyOf({}, 'dip'), { name: 'dip' });
});

test('dashboard: closed trades keep the signal, and its note is shown without the signal name in front', () => {
  const rows = pairTrades([
    { side: 'buy', symbol: 'X', price: 100, time: 1, fee: 0 },
    { side: 'sell', symbol: 'X', price: 99, time: 2, fee: 0, pnl: -1, reason: 'stop-loss', signal: 'Profit covers the fees', signalNote: 'profit covers the fees: trailing stop 0.50% from the price' },
    { side: 'buy', symbol: 'Y', price: 100, time: 1, fee: 0 },
    { side: 'sell', symbol: 'Y', price: 99, time: 3, fee: 0, pnl: -1, reason: 'manual' },
  ]);
  const x = rows.find((r) => r.symbol === 'X');
  assert.equal(x.signal, 'Profit covers the fees');
  assert.equal('signal' in rows.find((r) => r.symbol === 'Y'), false);
  assert.equal(noteText(x.signal, x.signalNote), 'Trailing stop 0.50% from the price');
  assert.equal(noteText('Sharp drop', 'sharp drop of 3% in 60 min'), 'Sharp drop of 3% in 60 min', 'kept when it does not start with the name');
  assert.equal(noteText('Overbought', 'Overbought'), null);
  assert.equal(noteText('Overbought', ''), null);
});
