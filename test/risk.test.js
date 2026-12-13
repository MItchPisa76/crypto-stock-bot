process.env.DEMO = 'true';
import test from 'node:test';
import assert from 'node:assert/strict';
import { RiskManager } from '../src/risk/riskManager.js';
import { stopDistance, atrOf } from '../src/risk/stops.js';
import PaperExecutor from '../src/executor/paper.js';
import { Trader } from '../src/trader.js';
import { parseAssets } from '../src/assets.js';
import { updateSettings, setStrategyOverride } from '../src/settings.js';
import { runBacktest } from '../src/backtest/engine.js';
import { generateSynthetic } from '../src/backtest/data.js';

test('resume after a drawdown halt measures again from the current value (no instant re-halt)', () => {
  const rm = new RiskManager({ startingEquity: 10_000, maxDrawdownPct: 0.1, maxDailyLossPct: 0 });
  rm.update(10_000, 0);
  rm.update(8_900, 1);
  assert.equal(rm.haltReason, 'max-drawdown');
  rm.resume({ equity: 8_900 });
  rm.update(8_905, 2);
  assert.equal(rm.halted, false);
  assert.equal(rm.peakEquity, 8_905);
  rm.update(8_000, 3); // a new 10% fall from the new peak halts again
  assert.equal(rm.haltReason, 'max-drawdown');
});

test('the daily loss limit starts a new day at local midnight, not UTC', () => {
  const rm = new RiskManager({ startingEquity: 10_000, maxDailyLossPct: 0.03, maxDrawdownPct: 0, timezone: 'Europe/Rome' });
  const t = (iso) => Date.parse(iso);
  rm.update(10_000, t('2026-07-01T10:00:00Z'));
  rm.update(9_650, t('2026-07-01T21:00:00Z')); // 23:00 in Rome: -3.5% today
  assert.equal(rm.haltReason, 'daily-loss');
  rm.update(9_650, t('2026-07-01T22:30:00Z')); // 00:30 in Rome (still July 1st in UTC): a new day
  assert.equal(rm.halted, false, 'cleared at Rome midnight');
  assert.equal(rm.dayKey, '2026-07-02');
  assert.equal(rm.dayStartEquity, 9_650);
  assert.equal(rm.getState().timezone, 'Europe/Rome');
});

test('sizing includes fees and slippage: a stop-out loses the risk per trade, not more', () => {
  const rm = new RiskManager({ startingEquity: 10_000 });
  for (const [fee, slip] of [[0.001, 0.0005], [0.004, 0.002], [0, 0]]) {
    const ex = new PaperExecutor(10_000, { feePct: fee, slippagePct: slip });
    const d = rm.sizeDetail({ equity: 10_000, cash: 10_000, price: 100, riskPerTradePct: 0.01, stopLossPct: 0.02, maxPositionPct: 1, feePct: fee, slippagePct: slip });
    assert.equal(d.limitedBy, 'risk');
    const pos = ex.open('X', 100, { qty: d.qty, stopLossPct: 0.02, feePct: fee });
    const sold = ex.markToMarket('X', { timestamp: 1, open: pos.stop, high: pos.stop, low: pos.stop, close: pos.stop });
    assert.ok(Math.abs(-sold.pnl - 100) < 0.01, `fee ${fee}: lost ${-sold.pnl}`);
    assert.ok(Math.abs(d.riskPct - 0.01) < 1e-9);
  }
});

test('sizing says which limit decided the size and the real risk', () => {
  const rm = new RiskManager({ startingEquity: 10_000 });
  const base = { equity: 10_000, cash: 10_000, price: 100, riskPerTradePct: 0.01, stopLossPct: 0.02, feePct: 0.001, slippagePct: 0.0005 };
  const cap = rm.sizeDetail({ ...base, maxPositionPct: 0.25 });
  assert.equal(cap.limitedBy, 'cap');
  assert.ok(cap.riskPct > 0.005 && cap.riskPct < 0.006, `${cap.riskPct}`); // about 0.56%, not 1%
  assert.ok(Math.abs(cap.notional - 2500) < 1e-6);
  assert.equal(rm.sizeDetail({ ...base, maxPositionPct: 1, cash: 1_000 }).limitedBy, 'cash');
  const g = rm.sizeDetail({ ...base, maxPositionPct: 1, groupRoom: 1_500 });
  assert.equal(g.limitedBy, 'group');
  assert.ok(Math.abs(g.notional - 1_500) < 1e-6);
  assert.equal(rm.sizeFor({ ...base, maxPositionPct: 0.25 }), cap.qty);
});

test('ATR stop: distance follows volatility, falls back to the fixed stop without data or when off', () => {
  const calm = { highs: [], lows: [], closes: [] };
  const wild = { highs: [], lows: [], closes: [] };
  for (let i = 0; i < 40; i++) {
    calm.highs.push(100.5); calm.lows.push(99.5); calm.closes.push(100);
    wild.highs.push(105); wild.lows.push(95); wild.closes.push(100);
  }
  assert.ok(Math.abs(atrOf(calm, 14) - 1) < 1e-9);
  const risk = { stopLossPct: 0.02, stopAtrMult: 2, atrPeriod: 14 };
  assert.deepEqual(stopDistance(risk, calm, 100), { pct: 0.02, source: 'atr', atr: 1 });
  assert.ok(Math.abs(stopDistance(risk, wild, 100).pct - 0.2) < 1e-9);
  assert.equal(stopDistance(risk, { highs: [1], lows: [1], closes: [1] }, 100).source, 'fixed');
  assert.equal(stopDistance({ ...risk, stopAtrMult: 0 }, wild, 100).pct, 0.02);
  assert.equal(stopDistance({ ...risk, stopAtrMult: 10 }, wild, 100).pct, 0.5, 'kept within 50%');
});

test('backtest uses the ATR stop and the honest size', () => {
  const candles = generateSynthetic({ n: 1500, timeframe: '1h', seed: 3 });
  const fixed = runBacktest(candles, { strategy: { name: 'crossover' }, timeframe: '1h', tradeFrom: 100 });
  const atr = runBacktest(candles, { strategy: { name: 'crossover' }, risk: { stopAtrMult: 3 }, timeframe: '1h', tradeFrom: 100 });
  assert.ok(fixed.trades.length > 0 && atr.trades.length > 0);
  assert.notDeepEqual(atr.trades.map(t => t.pnl), fixed.trades.map(t => t.pnl));
});

test('trader: group limit blocks a buy when crypto already fills it; resume resets the peak', () => {
  const ids = ['binance:BTC/USDT', 'bybit:ETH/USDT', 'alpaca:AAPL'];
  const t = new Trader({ assets: parseAssets(ids), demo: true });
  t.live.opts.maxOrder = 1e6; // this test is about the group limit, not the most-per-buy cap (test/order_cap.test.js)
  updateSettings({ behavior: 'auto', risk: { maxGroupExposurePct: 0.3, maxPositionPct: 0.25 } });
  try {
    t.state[ids[0]].lastPrice = 100;
    t.executor.lastPrices[ids[0]] = 100;
    t.executor.open(ids[0], 100, { qty: 28, stopLossPct: 0.02 }); // about 28% of the account in crypto
    const g = t.groupExposure('crypto');
    assert.ok(g.pct > 0.27 && g.pct < 0.29);
    t.state[ids[1]].lastPrice = 50;
    const s = t.sizing(ids[1], 50);
    assert.equal(s.limitedBy, 'group');
    assert.ok(s.notional < 0.03 * 10_000);
    t.executor.positions[ids[0]].qty = 30; // now 30%: full
    assert.equal(t.sizing(ids[1], 50).qty, 0);
    t.state[ids[2]].lastPrice = 200;
    assert.notEqual(t.sizing(ids[2], 200).limitedBy, 'group', 'stocks are another group');

    t.risk.update(10_000, 0);
    t.risk.halt('max-drawdown', 'test');
    t.executor.positions[ids[0]].qty = 28;
    t.executor.lastPrices[ids[0]] = 50; // account down 14%
    t.resumeTrading();
    assert.equal(t.risk.halted, false);
    assert.ok(Math.abs(t.risk.peakEquity - t.executor.getEquity()) < 1e-9);
  } finally {
    updateSettings({ behavior: 'approve', risk: { maxGroupExposurePct: null, maxPositionPct: null } });
  }
});

test('trader: after a stop-out the same lasting buy signal does not buy again; alerts are not repeated', () => {
  const id = 'binance:BTC/USDT';
  const t = new Trader({ assets: parseAssets([id]), demo: true });
  setStrategyOverride(id, 'breakout'); // buy while the close is above the 20-candle high
  const ts0 = Date.now() - 200 * 300_000;
  let k = 0;
  const candle = (close, low = close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low, close });
  try {
    for (let i = 0; i < 30; i++) t.handleCandle(id, candle(100), { quiet: true });
    updateSettings({ behavior: 'auto' });
    t.handleCandle(id, candle(101));
    assert.ok(t.executor.getPosition(id), 'bought the breakout');
    t.handleCandle(id, candle(102, 90)); // stopped out inside the candle, still a new high
    assert.equal(t.executor.getPosition(id), null);
    t.handleCandle(id, candle(103));
    assert.equal(t.executor.getPosition(id), null, 'no re-entry while the same signal lasts');
    t.handleCandle(id, candle(103)); // not above the high: the signal goes away
    t.handleCandle(id, candle(104));
    assert.ok(t.executor.getPosition(id), 'a new signal buys again');

    t.executor.close(id, 104, 'manual');
    t.handleCandle(id, candle(100)); // signal away
    updateSettings({ behavior: 'approve' });
    t.handleCandle(id, candle(105));
    t.handleCandle(id, candle(106));
    assert.equal(t.pending.size, 1, 'one approval for a signal lasting two candles');
    t.reject([...t.pending.keys()][0]);
    t.handleCandle(id, candle(107));
    assert.equal(t.pending.size, 0, 'not asked again after you said no');
  } finally {
    updateSettings({ behavior: 'approve' });
    setStrategyOverride(id, null);
  }
});
