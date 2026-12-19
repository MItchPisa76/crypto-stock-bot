// The bot's real holdings and the part of each in a tax year: Italian days, the buy and the sale day counted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realHoldings, partInYear, daysBetween, daysInYear } from '../holdings.js';

const t = (s) => Date.parse(s);
const trades = [
  { side: 'buy', symbol: 'alpaca:AAPL', price: 100, qty: 2, time: t('2025-03-01T15:00:00Z') },
  { side: 'buy', symbol: 'kraken:BTC/EUR', price: 50, qty: 1, time: t('2024-06-01T10:00:00Z') },
  { side: 'sell', symbol: 'alpaca:AAPL', price: 120, qty: 2, time: t('2025-09-01T15:00:00Z') },
];

test('one holding per buy, ended by its sale or still open', () => {
  const h = realHoldings(trades, { assets: { 'alpaca:AAPL': { id: 'alpaca:AAPL', venue: 'alpaca', symbol: 'AAPL', type: 'stock' } } });
  assert.equal(h.length, 2);
  assert.deepEqual({ ...h[0] }, { id: 'alpaca:AAPL', venue: 'alpaca', category: 'stock', ccy: 'USD', qty: 2, buyAt: t('2025-03-01T15:00:00Z'), buyPrice: 100, sellAt: t('2025-09-01T15:00:00Z'), sellPrice: 120 });
  assert.equal(h[1].sellAt, null);
  assert.equal(h[1].venue, 'kraken', 'the venue from the id when the asset is gone');
  assert.equal(h[1].category, 'stock', 'an asset no longer listed: its type is unknown');
});

test('days count both ends; a year has 365 or 366', () => {
  assert.equal(daysBetween('2025-03-01', '2025-03-01'), 1);
  assert.equal(daysBetween('2025-03-01', '2025-09-01'), 185);
  assert.equal(daysInYear(2025), 365);
  assert.equal(daysInYear(2024), 366);
});

test('the part of a holding in a year', () => {
  const [aapl, btc] = realHoldings(trades);
  assert.deepEqual(partInYear(aapl, 2025, '2026-12-19'), { startDay: '2025-03-01', endDay: '2025-09-01', days: 185, boughtInYear: true, soldInYear: true, estimate: false });
  assert.equal(partInYear(aapl, 2024, '2026-12-19'), null, 'not held yet');
  assert.equal(partInYear(aapl, 2026, '2026-12-19'), null, 'sold before');
  assert.deepEqual(partInYear(btc, 2025, '2026-12-19'), { startDay: '2025-01-01', endDay: '2025-12-31', days: 365, boughtInYear: false, soldInYear: false, estimate: false });
  assert.equal(partInYear(btc, 2026, '2026-12-19').estimate, true, 'the year still running: to 31 December, as if kept');
  assert.equal(partInYear(btc, 2027, '2026-12-19'), null, 'a year not started');
});

test('a sale late on 31 December in UTC falls on 1 January in Italy', () => {
  const [h] = realHoldings([
    { side: 'buy', symbol: 'x:A', price: 1, qty: 1, time: t('2025-06-01T10:00:00Z') },
    { side: 'sell', symbol: 'x:A', price: 1, qty: 1, time: t('2025-12-31T23:30:00Z') },
  ]);
  assert.equal(partInYear(h, 2025, '2026-12-19').soldInYear, false);
  assert.equal(partInYear(h, 2026, '2026-12-19').endDay, '2026-01-01');
});
