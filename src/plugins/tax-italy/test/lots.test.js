import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realLots, paperLots } from '../lots.js';
import { tradeCurrency, romeDay, romeYear } from '../currency.js';

const day = (s) => Date.parse(s);
const assets = {
  'kraken:BTC/EUR': { id: 'kraken:BTC/EUR', symbol: 'BTC/EUR', type: 'crypto' },
  'binance:ETH/USDT': { id: 'binance:ETH/USDT', symbol: 'ETH/USDT', type: 'crypto' },
  'alpaca:AAPL': { id: 'alpaca:AAPL', symbol: 'AAPL', type: 'stock' },
  'saxo:ENI': { id: 'saxo:ENI', symbol: 'ENI', type: 'stock', currency: 'EUR' },
};

test('the currency of a trade, stablecoins counted as dollars with a note', () => {
  assert.deepEqual(tradeCurrency(assets['kraken:BTC/EUR']), { ccy: 'EUR', note: null });
  assert.equal(tradeCurrency(assets['binance:ETH/USDT']).ccy, 'USD');
  assert.match(tradeCurrency(assets['binance:ETH/USDT']).note, /USDT/);
  assert.equal(tradeCurrency(assets['alpaca:AAPL']).ccy, 'USD');
  assert.equal(tradeCurrency(assets['saxo:ENI']).ccy, 'EUR');
});

test('the tax day is the Italian day: 23:30 UTC on 31 December is already the next year', () => {
  assert.equal(romeDay(day('2025-12-31T23:30:00Z')), '2026-01-01');
  assert.equal(romeYear(day('2025-12-31T22:30:00Z')), 2025);
});

test('a real sale is paired with its buy; the gain in euro has both fees as costs', () => {
  const trades = [
    { side: 'buy', symbol: 'kraken:BTC/EUR', price: 100, qty: 2, fee: 0.4, time: day('2026-03-01T10:00:00Z') },
    { side: 'sell', symbol: 'kraken:BTC/EUR', price: 110, qty: 2, fee: 0.44, time: day('2026-03-05T10:00:00Z') },
  ];
  const [lot] = realLots(trades, { assets });
  assert.equal(lot.category, 'crypto');
  assert.equal(lot.costEur, 200.4);
  assert.equal(lot.proceedsEur, 219.56);
  assert.ok(Math.abs(lot.gainEur - 19.16) < 1e-9);
});

test('foreign currency: cost at the buy day rate, proceeds at the sell day rate', () => {
  const rates = (ccy, d) => (ccy === 'USD' ? { '2026-02-02': 0.9, '2026-02-10': 0.8 }[d] : null);
  const trades = [
    { side: 'buy', symbol: 'alpaca:AAPL', price: 100, qty: 1, fee: 0, time: day('2026-02-02T15:00:00Z') },
    { side: 'sell', symbol: 'alpaca:AAPL', price: 110, qty: 1, fee: 0, time: day('2026-02-10T15:00:00Z') },
  ];
  const [lot] = realLots(trades, { assets, rates });
  // 110 $ * 0.8 - 100 $ * 0.9 = 88 - 90: a loss in euro although the dollar price rose
  assert.ok(Math.abs(lot.gainEur - -2) < 1e-9);
});

test('no rate or no buy: the sale is listed with the reason, never guessed', () => {
  const trades = [
    { side: 'sell', symbol: 'kraken:BTC/EUR', price: 110, qty: 1, fee: 0, time: day('2026-03-05T10:00:00Z') },
    { side: 'buy', symbol: 'alpaca:AAPL', price: 100, qty: 1, fee: 0, time: day('2026-02-02T15:00:00Z') },
    { side: 'sell', symbol: 'alpaca:AAPL', price: 110, qty: 1, fee: 0, time: day('2026-02-10T15:00:00Z') },
  ];
  const lots = realLots(trades, { assets });
  assert.match(lots[0].missing, /no buy/);
  assert.match(lots[1].missing, /no USD to euro rate for 2026-02-02 and 2026-02-10/);
  assert.equal(lots[1].gainEur, undefined);
});

test('paper lots: the sale profit (after fees), at the rate of the sale day', () => {
  const trades = [
    { side: 'buy', symbol: 'kraken:BTC/EUR', price: 100, qty: 1, time: day('2026-01-02T10:00:00Z') },
    { side: 'sell', symbol: 'kraken:BTC/EUR', price: 110, qty: 1, pnl: 9.5, time: day('2026-01-03T09:00:00Z'), at: day('2026-01-03T10:00:00Z') },
  ];
  const [eur] = paperLots(trades, { assets, accountCcy: 'EUR' });
  assert.equal(eur.gainEur, 9.5);
  assert.equal(eur.closedAt, day('2026-01-03T10:00:00Z'));
  assert.equal(eur.openedAt, day('2026-01-02T10:00:00Z'));
  const [usd] = paperLots(trades, { assets, accountCcy: 'USD' });
  assert.match(usd.missing, /no USD to euro rate/);
  const [conv] = paperLots(trades, { assets, accountCcy: 'USD', rates: () => 0.9 });
  assert.ok(Math.abs(conv.gainEur - 8.55) < 1e-9);
});

test('a real short is one lot: sold at the open (that day\'s rate), bought back at the close (that day\'s rate)', () => {
  const cfd = { 'etoro:cfd:SPX500': { id: 'etoro:cfd:SPX500', symbol: 'cfd:SPX500', type: 'cfd', market: 'index' } };
  const rates = (ccy, d) => (ccy === 'USD' ? { '2026-02-02': 0.9, '2026-02-10': 0.8 }[d] : null);
  const trades = [
    { side: 'buy', short: true, symbol: 'etoro:cfd:SPX500', price: 5000, qty: 1, fee: 5, time: day('2026-02-02T15:00:00Z') },
    { side: 'sell', short: true, symbol: 'etoro:cfd:SPX500', price: 4900, qty: 1, fee: 7, time: day('2026-02-10T15:00:00Z') },
  ];
  const [lot] = realLots(trades, { assets: cfd, rates });
  assert.equal(lot.short, true);
  assert.equal(lot.category, 'cfd');
  assert.deepEqual([lot.sellPrice, lot.sellFee, lot.buyPrice, lot.buyFee], [5000, 5, 4900, 7]);
  assert.equal(lot.sellRate.asked, '2026-02-02');
  assert.equal(lot.buyRate.asked, '2026-02-10');
  // proceeds (5000 - 5) * 0.9 = 4495.5; cost (4900 + 7) * 0.8 = 3925.6
  assert.ok(Math.abs(lot.gainEur - 569.9) < 1e-9);
  assert.match(lot.notes.join(' '), /taxed in the year it was closed/);
  assert.match(realLots(trades.slice(1), { assets: cfd, rates })[0].missing, /no opening sale found for this buy-back/);
});
