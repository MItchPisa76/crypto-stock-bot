// The CSV files for an adviser: ";" between fields, decimal commas, quoted text when needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { field, csv, tradesCsv, holdingsCsv } from '../export.js';

test('fields: decimal comma, quotes only when needed, empty for nothing', () => {
  assert.equal(field(1234.5), '1234,5');
  assert.equal(field(null), '');
  assert.equal(field('a;b'), '"a;b"');
  assert.equal(field('say "hi"'), '"say ""hi"""');
  assert.equal(field('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`, 'a formula is shown, never run');
  assert.equal(field('@bank'), "'@bank");
  assert.equal(field(-12.5), '-12,5', 'negative numbers stay numbers');
  assert.equal(csv([['a', 1], ['b', 2.25]]), 'a;1\r\nb;2,25\r\n');
});

test('the sales: counted ones, then the ones not counted with the reason', () => {
  const t = Date.parse('2025-05-01T10:00:00Z');
  const lot = { id: 'alpaca:AAPL', category: 'stock', ccy: 'USD', openedAt: t, closedAt: t, qty: 1, buyPrice: 10, sellPrice: 12, buyFee: 0, sellFee: 0, buyRate: { rate: 0.9 }, sellRate: { rate: 0.9 }, costEur: 9, proceedsEur: 10.8, gainEur: 1.8, notes: [] };
  const lines = tradesCsv({ lots: [lot], excluded: [{ ...lot, why: 'no rate' }] }).trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^alpaca:AAPL;Stocks;diversi;2025-05-01;2025-05-01;1;USD;10;12;0;0;0,9;0,9;9;10,8;1,8;yes;;;$/, 'no tax share given: the new columns stay empty');
  assert.match(lines[2], /;no;no rate;;$/);
  assert.match(lines[0], /;counted;notes;tax share in euro;after tax in euro$/, 'the new columns come last');
  const shared = tradesCsv({ lots: [{ ...lot, taxShare: 0.47, afterTax: 1.33 }], excluded: [] }).trim().split('\r\n');
  assert.match(shared[1], /;1,8;yes;;0,47;1,33$/);
});

test('the holdings: one quadro RW line each, then the ones not counted', () => {
  const duties = {
    possession: 1, ivafe: 0, ivca: 60, pay: { ivafe: 0, ivca: 60 }, minPayment: 12,
    lines: [{ source: 'bot', label: 'kraken:BTC/EUR', code: 21, country: 'Ireland', sharePct: 100, startValue: 20000, endValue: 30000, startDay: '2025-01-01', endDay: '2025-12-31', days: 365, duty: 'ivca', ratePct: 0.2, amount: 60, monitored: true }],
    excluded: [{ label: 'alpaca:AAPL', country: 'United States', startDay: '2025-01-01', endDay: '2025-12-31', days: 365, why: 'no price for 2025-12-31' }],
  };
  const lines = holdingsCsv(duties).trim().split('\r\n');
  assert.equal(lines[1], 'bot;kraken:BTC/EUR;1;21;Ireland;100;20000;30000;2025-01-01;2025-12-31;365;IVCA;0,2;;60;;yes;');
  assert.match(lines[2], /not counted;no price for 2025-12-31$/);
  assert.equal(lines[4], 'total IVAFE;0;to pay;0');
  assert.equal(lines[5], 'total crypto tax;60;to pay;60');
});
