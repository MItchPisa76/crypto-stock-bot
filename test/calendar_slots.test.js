// Slots in market time (src/calendar/slots.js): crypto in UTC, US stocks in New York time with daylight saving,
// trading days of the month from the exchange calendar, and windows that wrap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { marketOf, slotOf, slotsOf, slotLabel, inWindow, tradingDayOfMonth } from '../src/calendar/slots.js';

const crypto = marketOf({ type: 'crypto' });
const stock = marketOf({ type: 'stock', symbol: 'SPY' });

test('markets: crypto UTC, US stocks New York, forex New York weekdays', () => {
  assert.deepEqual([crypto.tz, crypto.mic], ['UTC', null]);
  assert.deepEqual([stock.tz, stock.mic], ['America/New_York', 'XNYS']);
  assert.deepEqual([marketOf({ type: 'forex' }).tz, marketOf({ type: 'forex' }).mic], ['America/New_York', 'FX']);
});

test('hour of day follows daylight saving for stocks, not for crypto', () => {
  const winter = Date.UTC(2026, 0, 6, 15, 0); // 15:00 UTC = 10:00 New York (EST)
  const summer = Date.UTC(2026, 6, 7, 14, 0); // 14:00 UTC = 10:00 New York (EDT)
  assert.equal(slotOf(winter, 'hour', stock), 10);
  assert.equal(slotOf(summer, 'hour', stock), 10);
  assert.equal(slotOf(winter, 'hour', crypto), 15);
  assert.equal(slotOf(summer, 'hour', crypto), 14);
});

test('hour of week: Monday 00:00 = 0, Sunday 23:00 = 167', () => {
  assert.equal(slotOf(Date.UTC(2026, 0, 5, 0), 'week', crypto), 0); // a Monday
  assert.equal(slotOf(Date.UTC(2026, 0, 6, 14), 'week', crypto), 24 + 14);
  assert.equal(slotOf(Date.UTC(2026, 0, 11, 23), 'week', crypto), 167);
  assert.equal(slotLabel('week', 38), 'Tuesday 14:00');
});

test('trading day of month: holidays and weekends skipped for stocks, every day for crypto', () => {
  // January 2026: Thu 1 = New Year (closed), Fri 2 = first trading day, Mon 5 = second
  assert.equal(tradingDayOfMonth(stock, '2026-01-01'), null);
  assert.equal(tradingDayOfMonth(stock, '2026-01-02'), 1);
  assert.equal(tradingDayOfMonth(stock, '2026-01-03'), null, 'Saturday');
  assert.equal(tradingDayOfMonth(stock, '2026-01-05'), 2);
  assert.equal(tradingDayOfMonth(crypto, '2026-01-05'), 5);
  assert.equal(slotOf(Date.UTC(2026, 0, 2, 15), 'monthDay', stock), 1);
  assert.equal(slotOf(Date.UTC(2026, 2, 15, 12), 'month', crypto), 3);
});

test('slot lists and windows', () => {
  assert.equal(slotsOf('hour').length, 24);
  assert.equal(slotsOf('week').length, 168);
  assert.deepEqual([slotsOf('monthDay')[0], slotsOf('month').at(-1)], [1, 12]);
  assert.equal(inWindow(10, 10, 15), true);
  assert.equal(inWindow(15, 10, 15), false, 'the end slot is out');
  assert.equal(inWindow(23, 22, 2), true, 'wraps past midnight');
  assert.equal(inWindow(1, 22, 2), true);
  assert.equal(inWindow(12, 22, 2), false);
  assert.equal(inWindow(null, 1, 5), false);
});
