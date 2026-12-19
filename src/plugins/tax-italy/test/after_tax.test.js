// Profit after tax (afterTax.js): each sale's part of its basket's tax, the year after income tax and duties,
// and the open positions as if sold now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taxShares, yearAfterTax, openEstimate, realSalesNow, paperSalesNow } from '../afterTax.js';
import { yearReport } from '../year.js';
import { applyCarry } from '../carry.js';
import { defaults } from '../settings.js';

const at = (s) => Date.parse(s);
const lot = (category, gainEur, when = '2026-05-01T10:00:00Z', extra = {}) => ({ id: `x:${category}:${gainEur}`, category, gainEur, closedAt: at(when), ...extra });
const year = (lots, earlier = []) => applyCarry([yearReport(lots, 2026, defaults())], earlier);
const byId = (list) => Object.fromEntries(list.map((l) => [l.id, l]));

test('the basket tax is shared among its winning sales by their gains, to the cent', () => {
  const r = year([lot('stock', 100), lot('stock', 200), lot('stock', -60), lot('crypto', 300)]);
  const s = byId(taxShares(r));
  // financial gains: 300 - 60 = 240 at 26% = 62.40, split 1 : 2
  assert.equal(s['x:stock:100'].taxShare, 20.8);
  assert.equal(s['x:stock:200'].taxShare, 41.6);
  assert.equal(s['x:stock:200'].afterTax, 158.4);
  // crypto 33% in 2026
  assert.equal(s['x:crypto:300'].taxShare, 99);
  const total = Object.values(s).reduce((sum, l) => sum + (l.taxShare || 0), 0);
  assert.equal(Math.round(total * 100) / 100, r.tax, 'the parts add up to the year');
});

test('a losing sale pays no tax and shows what it took off its basket', () => {
  const s = byId(taxShares(year([lot('stock', 100), lot('stock', -60)])));
  assert.equal(s['x:stock:-60'].taxShare, 0);
  assert.equal(s['x:stock:-60'].taxSaved, 15.6); // 60 x 26%
  assert.equal(s['x:stock:-60'].afterTax, -60);
  // losses larger than the gains: they save the tax of the gains only
  const big = byId(taxShares(year([lot('stock', 50), lot('stock', -100)])));
  assert.equal(big['x:stock:-100'].taxSaved, 13); // 50 x 26%
});

test('rounding: three equal gains still add up to the basket tax', () => {
  const r = year([lot('stock', 10, '2026-01-02T10:00:00Z', { id: 'a' }), lot('stock', 10, '2026-01-03T10:00:00Z', { id: 'b' }), lot('stock', 10.01, '2026-01-04T10:00:00Z', { id: 'c' })]);
  const total = taxShares(r).reduce((s, l) => s + l.taxShare, 0);
  assert.equal(Math.round(total * 100) / 100, r.tax);
});

test('losses carried in lower the shares too', () => {
  const r = year([lot('crypto', 100)], [{ basket: 'crypto', year: 2025, amount: 40 }]);
  assert.equal(taxShares(r)[0].taxShare, 19.8); // (100 - 40) x 33%
});

test('a basket without a rate (crypto before 2023): no share', () => {
  const r = applyCarry([yearReport([lot('crypto', 100, '2022-05-01T10:00:00Z')], 2022, defaults())]);
  assert.equal(taxShares(r)[0].taxShare, null);
});

test('the year after tax: profit - income tax - duties', () => {
  const r = year([lot('stock', 100), lot('stock', 200), lot('stock', -60)]);
  assert.deepEqual(yearAfterTax(r, { duties: 34.2 }), { profit: 240, incomeTax: 62.4, duties: 34.2, taxes: 96.6, afterTax: 143.4, taxPct: 40.25, counted: 3, notCounted: 0 });
  const loss = yearAfterTax(year([lot('stock', -50)]));
  assert.equal(loss.afterTax, -50);
  assert.equal(loss.taxPct, null);
  assert.equal(yearAfterTax(null).profit, 0);
});

test('open positions if sold now: the extra tax uses this year\'s losses first', () => {
  const closed = [lot('stock', -80)];
  const before = year(closed);
  const after = year([...closed, lot('stock', 200, '2026-12-19T10:00:00Z', { estimate: true, id: 'open' })]);
  const est = openEstimate(before, after);
  assert.equal(est.gain, 200);
  assert.equal(est.extraTax, 31.2); // (200 - 80) x 26%
  assert.equal(est.afterTax, 168.8);
  assert.deepEqual(est.notCounted, []);
  const missing = openEstimate(before, { ...before, excluded: [{ id: 'x', estimate: true, why: 'no rate' }] });
  assert.deepEqual(missing.notCounted, [{ id: 'x', why: 'no rate' }]);
});

test('real sales now: last price, the sell fee at the buy fee\'s rate; no price = not counted', () => {
  const holdings = [
    { id: 'a', qty: 2, sellAt: null },
    { id: 'b', qty: 1, sellAt: null },
    { id: 'c', qty: 1, sellAt: 5 },
  ];
  const buys = { a: { price: 100, qty: 2, fee: 2 } }; // 1% fee
  const { trades, missing } = realSalesNow(holdings, buys, (id) => (id === 'a' ? 150 : null), 1000);
  assert.deepEqual(trades, [{ side: 'sell', symbol: 'a', qty: 2, price: 150, fee: 3, time: 1000, estimate: true }]);
  assert.deepEqual(missing, [{ id: 'b', why: 'no price now' }]);
});

test('real sales now: an open real short is bought back now (short: true), and its holding says short', async () => {
  const { realHoldings } = await import('../holdings.js');
  const held = realHoldings([{ side: 'buy', short: true, symbol: 'etoro:cfd:SPX500', price: 5000, qty: 1, fee: 5, time: 10 }]);
  assert.equal(held[0].short, true);
  const { trades } = realSalesNow(held, { 'etoro:cfd:SPX500': { price: 5000, qty: 1, fee: 5 } }, () => 4900, 1000);
  assert.deepEqual(trades, [{ side: 'sell', symbol: 'etoro:cfd:SPX500', qty: 1, price: 4900, fee: 4.9, short: true, time: 1000, estimate: true }]);
});

test('paper sales now: profit after both fees, shorts mirrored', () => {
  const account = {
    positions: [
      { symbol: 'l', qty: 2, entry: 100, entryFee: 1, feePct: 0.01, fx: 1 },
      { symbol: 's', qty: 1, entry: 100, entryFee: 1, feePct: 0, short: true },
      { symbol: 'n', qty: 1, entry: 100, entryFee: 0 },
    ],
    lastPrices: { l: 110, s: 90 },
  };
  const { trades, missing } = paperSalesNow(account, 7);
  assert.equal(trades[0].pnl, 20 - 2.2 - 1);
  assert.equal(trades[1].pnl, 10 - 0 - 1);
  assert.equal(trades[1].short, true);
  assert.ok(trades.every((t) => t.estimate && t.time === 7));
  assert.deepEqual(missing, [{ id: 'n', why: 'no price now' }]);
});
