import { test } from 'node:test';
import assert from 'node:assert/strict';
import PaperExecutor from '../src/executor/paper.js';

const candle = (t, o, h, l, c) => ({ timestamp: t, open: o, high: h, low: l, close: c });
const ex0 = () => new PaperExecutor(10_000, { feePct: 0.001, slippagePct: 0 });

test('short: levels mirror a long (stop and liquidation above, take-profit below), trades keep buy/sell + short', () => {
  const ex = ex0();
  const pos = ex.open('x', 100, { qty: 10, stopLossPct: 0.05, takeProfitPct: 0.1, short: true });
  assert.equal(pos.short, true);
  assert.equal(pos.stop, 105);
  assert.ok(Math.abs(pos.takeProfit - 90) < 1e-9);
  assert.ok(pos.liquidation > 199 && pos.liquidation < 200, 'at 1x a short is liquidated when the price about doubles');
  assert.deepEqual([ex.trades[0].side, ex.trades[0].short], ['buy', true]);
  ex.lastPrices.x = 90;
  assert.ok(Math.abs(ex.getEquity() - (10_000 - 1 + 100)) < 1e-6, 'equity rises when the price falls');
  const t = ex.close('x', 90, 'signal');
  assert.deepEqual([t.side, t.short], ['sell', true]);
  assert.ok(Math.abs(t.pnl - (100 - 0.9 - 1)) < 1e-9, 'gain 10 x 10 minus both fees');
  assert.ok(Math.abs(ex.cash - (10_000 + t.pnl)) < 1e-9);
  assert.equal(ex.getStats().closedTrades, 1);
});

test('short: stop on the high (gap fills at the open), take-profit on the low, liquidation with leverage', () => {
  let ex = ex0();
  ex.open('x', 100, { qty: 1, stopLossPct: 0.05, takeProfitPct: 0.1, short: true });
  assert.equal(ex.markToMarket('x', candle(1, 100, 104, 99, 103)), null);
  const stop = ex.markToMarket('x', candle(2, 108, 110, 107, 109));
  assert.deepEqual([stop.reason, stop.price], ['stop-loss', 108]);
  ex = ex0();
  ex.open('x', 100, { qty: 1, stopLossPct: 0.05, takeProfitPct: 0.1, short: true });
  const tp = ex.markToMarket('x', candle(1, 95, 96, 85, 86));
  assert.deepEqual([tp.reason, tp.price], ['take-profit', 90]);
  assert.ok(tp.pnl > 0);
  ex = ex0();
  ex.open('x', 100, { qty: 1, leverage: 5, short: true });
  const liq = ex.markToMarket('x', candle(1, 100, 125, 99, 120));
  assert.equal(liq.reason, 'liquidation');
  assert.ok(Math.abs(liq.pnl + 20 + 0.1) < 1e-9, 'the margin (20) and the entry fee are lost, no more');
});

test('short: the trailing stop follows lows of earlier candles; letting a profit run sells on the first rise', () => {
  let ex = ex0();
  ex.open('x', 100, { qty: 1, trailingStopPct: 0.05, short: true });
  assert.equal(ex.markToMarket('x', candle(1, 100, 100, 80, 81)), null); // low 80 -> trail at 84 from now on
  const t = ex.markToMarket('x', candle(2, 82, 85, 81, 84));
  assert.equal(t.reason, 'trailing-stop');
  assert.ok(Math.abs(t.price - 84) < 1e-9);
  ex = ex0();
  ex.open('x', 100, { qty: 1, takeProfitPct: 0.1, takeProfitRunPct: 0.02, short: true });
  assert.equal(ex.markToMarket('x', candle(1, 95, 95, 85, 86)), null, 'past the take-profit it keeps riding');
  assert.equal(ex.getPosition('x').runLow, 85);
  const run = ex.markToMarket('x', candle(2, 86, 88, 84, 87));
  assert.equal(run.reason, 'take-profit-run');
  assert.ok(Math.abs(run.price - 86.7) < 1e-9, 'a 2% rise from the low of 85');
});

test('short: break-even is below the entry, sell fee now is the cost of buying back', () => {
  const ex = ex0();
  ex.open('x', 100, { qty: 10, short: true });
  const be = ex.breakEven('x');
  assert.ok(be < 100 && be > 99.7);
  const t = ex.close('x', be, 'signal', { exact: true });
  assert.ok(Math.abs(t.pnl) < 1e-6);
  const ex2 = ex0();
  ex2.open('x', 100, { qty: 10, short: true, sellFees: { secPerMillion: 1000, tafPerShare: 0, tafMax: 0 } });
  assert.ok(Math.abs(ex2.sellFeeAt('x', 100) - 1) < 1e-9, 'no regulatory fee on the buy-back');
});

test('long positions are unchanged by the short support', () => {
  const ex = ex0();
  const pos = ex.open('x', 100, { qty: 1, stopLossPct: 0.05, takeProfitPct: 0.1 });
  assert.equal(pos.short, undefined);
  assert.equal(pos.stop, 95);
  assert.equal(pos.liquidation, null);
  assert.equal(ex.trades[0].short, undefined);
});
