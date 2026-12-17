// The bias window: in at the start slot, out at the end slot or after the longest hold; long and short;
// in market time (crypto UTC, US stocks New York with daylight saving).
import test from 'node:test';
import assert from 'node:assert/strict';
import { biasSignal, windowOf, BIAS_DEFAULTS } from '../bias.js';

const H = 3_600_000;
const crypto = { id: 'binance:BTC/USDT', type: 'crypto' };
const stock = { id: 'alpaca:SPY', type: 'stock' };
const at = (y, m, d, h) => Date.UTC(y, m - 1, d, h);
const ask = (p, time, more = {}) => biasSignal([1, 2], { ...BIAS_DEFAULTS, ...p }, { time, asset: crypto, side: 'long', ...more });

test('hour window: buy in the start hour only, hold inside, sell from the end hour', () => {
  const p = { biasStartHour: 10, biasEndHour: 15 };
  assert.equal(ask(p, at(2026, 1, 6, 10)), 'buy');
  assert.equal(ask(p, at(2026, 1, 6, 11)), 'hold', 'not in the start slot: no late entry');
  assert.equal(ask(p, at(2026, 1, 6, 12), { inPosition: true }), 'hold');
  assert.equal(ask(p, at(2026, 1, 6, 15), { inPosition: true }), 'sell');
  assert.equal(ask(p, at(2026, 1, 6, 3), { inPosition: true }), 'sell', 'held outside the window: out');
});

test('a window that wraps past midnight', () => {
  const p = { biasStartHour: 22, biasEndHour: 2 };
  assert.equal(ask(p, at(2026, 1, 6, 22)), 'buy');
  assert.equal(ask(p, at(2026, 1, 7, 1), { inPosition: true }), 'hold');
  assert.equal(ask(p, at(2026, 1, 7, 2), { inPosition: true }), 'sell');
});

test('weekday and hour, and trading day of the month', () => {
  const week = { biasMode: 'week', biasStartDay: 2, biasStartHour: 9, biasEndDay: 4, biasEndHour: 16 };
  assert.deepEqual(windowOf({ ...BIAS_DEFAULTS, ...week }), { kind: 'week', start: 33, end: 88 });
  assert.equal(ask(week, at(2026, 1, 6, 9)), 'buy', 'Tuesday 09:00');
  assert.equal(ask(week, at(2026, 1, 7, 9)), 'hold', 'Wednesday: inside, not the start');
  assert.equal(ask(week, at(2026, 1, 7, 9), { inPosition: true }), 'hold');
  assert.equal(ask(week, at(2026, 1, 8, 16), { inPosition: true }), 'sell', 'Thursday 16:00');
  const month = { biasMode: 'monthDay', biasStartTday: 1, biasEndTday: 3 };
  // US stocks, January 2026: Jan 2 = trading day 1, Jan 6 = trading day 3
  assert.equal(ask(month, at(2026, 1, 2, 16), { asset: stock }), 'buy');
  assert.equal(ask(month, at(2026, 1, 5, 16), { asset: stock, inPosition: true }), 'hold');
  assert.equal(ask(month, at(2026, 1, 6, 16), { asset: stock, inPosition: true }), 'sell');
});

test('stocks use exchange time: the same New York hour in winter and summer', () => {
  const p = { biasStartHour: 10, biasEndHour: 15 };
  assert.equal(ask(p, at(2026, 1, 6, 15), { asset: stock }), 'buy', '15:00 UTC = 10:00 New York in winter');
  assert.equal(ask(p, at(2026, 7, 7, 14), { asset: stock }), 'buy', '14:00 UTC = 10:00 New York in summer');
  assert.equal(ask(p, at(2026, 7, 7, 15), { asset: stock }), 'hold', 'summer 15:00 UTC = 11:00 there');
});

test('longest hold: out once the position is that old, even inside the window', () => {
  const p = { biasStartHour: 0, biasEndHour: 23, biasMaxHours: 4 };
  const open = at(2026, 1, 6, 1);
  assert.equal(ask(p, open + 3 * H, { inPosition: true, openedAt: open }), 'hold');
  assert.equal(ask(p, open + 4 * H, { inPosition: true, openedAt: open }), 'sell');
});

test('short: opened by a sell in the start slot, covered by a buy out of the window; never on the other side', () => {
  const p = { biasSide: 'short', biasStartHour: 10, biasEndHour: 15 };
  assert.equal(ask(p, at(2026, 1, 6, 10), { side: 'short', inPosition: true }), 'sell', 'the short entry question');
  assert.equal(ask(p, at(2026, 1, 6, 12), { side: 'short', inPosition: false }), 'hold');
  assert.equal(ask(p, at(2026, 1, 6, 15), { side: 'short', inPosition: false }), 'buy', 'cover');
  assert.equal(ask(p, at(2026, 1, 6, 10), { side: 'long' }), 'hold', 'a short window never buys a long');
  assert.equal(ask({ biasStartHour: 10 }, at(2026, 1, 6, 10), { side: 'short', inPosition: true }), 'hold', 'a long window never shorts');
});

test('no time given: hold', () => {
  assert.equal(biasSignal([1], BIAS_DEFAULTS, { inPosition: false }), 'hold');
});

test('backtest: every trade opens at the start hour and is out by the end hour', async () => {
  await import('../../../strategy/index.js');
  const { runBacktest } = await import('../../../backtest/engine.js');
  const t0 = Date.UTC(2026, 0, 5);
  let price = 100;
  const candles = Array.from({ length: 24 * 20 }, (_, i) => {
    price *= 1 + Math.sin(i) * 0.002;
    return { timestamp: t0 + i * H, open: price, high: price * 1.001, low: price * 0.999, close: price, volume: 1 };
  });
  const risk = { feePct: 0, slippagePct: 0, stopLossPct: 0.5, takeProfitPct: 0, trailingStopPct: 0, maxDailyLossPct: 0, maxDrawdownPct: 0 };
  const r = runBacktest(candles, { strategy: { name: 'bias', biasStartHour: 10, biasEndHour: 15 }, timeframe: '1h', symbol: 'binance:BTC/USDT', risk });
  assert.ok(r.trades.length >= 15, `about one a day, got ${r.trades.length}`);
  for (const t of r.trades.filter((x) => x.reason === 'signal')) {
    assert.equal(new Date(t.entryTime).getUTCHours(), 10, 'filled at the open of 10:00');
    assert.equal(new Date(t.exitTime).getUTCHours(), 15, 'out at 15:00');
  }
});

test('the window end sells even when "On a sell signal" is set to ignore (a final exit)', async () => {
  const { runBacktest } = await import('../../../backtest/engine.js');
  const t0 = Date.UTC(2026, 0, 5);
  const candles = Array.from({ length: 24 * 4 }, (_, i) => ({ timestamp: t0 + i * H, open: 100, high: 100, low: 100, close: 100, volume: 1 }));
  const risk = { feePct: 0, slippagePct: 0, stopLossPct: 0.5, takeProfitPct: 0, trailingStopPct: 0 };
  const r = runBacktest(candles, { strategy: { name: 'bias', biasStartHour: 10, biasEndHour: 15, signalExit: 'ignore' }, timeframe: '1h', risk });
  assert.ok(r.trades.length >= 2);
  assert.ok(r.trades.slice(0, -1).every((t) => new Date(t.exitTime).getUTCHours() === 15));
});
