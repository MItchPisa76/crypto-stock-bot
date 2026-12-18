import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yearReport, yearsOf } from '../year.js';
import { defaults } from '../settings.js';

const at = (s) => Date.parse(s);
const lot = (category, gainEur, when = '2026-05-01T10:00:00Z', extra = {}) => ({ id: `x:${category}`, category, gainEur, closedAt: at(when), ...extra });
const basket = (r, id) => r.baskets.find((b) => b.id === id);

test('gains and losses netted per basket, crypto at 33% in 2026, the rest at 26%', () => {
  const r = yearReport([lot('stock', 100), lot('stock', -40), lot('cfd', 40), lot('crypto', 200), lot('crypto', -50)], 2026, defaults());
  assert.deepEqual({ ...basket(r, 'diversi'), forms: undefined }, { id: 'diversi', label: 'Financial gains (redditi diversi)', count: 3, forms: undefined, gains: 140, losses: 40, net: 100, rate: 26, tax: 26, lossToCarry: 0 });
  assert.equal(basket(r, 'crypto').net, 150);
  assert.equal(basket(r, 'crypto').tax, 49.5);
  assert.equal(r.tax, 75.5);
});

test('crypto in 2025 is taxed at 26%; lots of other years are left out', () => {
  const r = yearReport([lot('crypto', 100, '2025-06-01T10:00:00Z'), lot('crypto', 100, '2026-06-01T10:00:00Z')], 2025, defaults());
  assert.equal(basket(r, 'crypto').count, 1);
  assert.equal(basket(r, 'crypto').tax, 26);
});

test('a net loss gives no tax and is listed as a loss to carry forward', () => {
  const r = yearReport([lot('stock', 30), lot('stock', -100)], 2026, defaults());
  assert.equal(basket(r, 'diversi').tax, 0);
  assert.equal(basket(r, 'diversi').lossToCarry, 70);
});

test('ETF gains are taxed on their own; ETF losses join the other financial losses', () => {
  const r = yearReport([lot('etf', 100), lot('etf', -60), lot('stock', 50)], 2026, defaults());
  assert.equal(basket(r, 'capitale').tax, 26);
  assert.equal(basket(r, 'diversi').net, -10);
  assert.equal(basket(r, 'diversi').tax, 0);
  assert.equal(r.tax, 26);
});

test('crypto losses do not reduce stock gains unless the setting says so', () => {
  const lots = [lot('stock', 100), lot('crypto', -100)];
  assert.equal(yearReport(lots, 2026, defaults()).tax, 26);
  const on = yearReport(lots, 2026, { ...defaults(), cryptoLossesOffsetOthers: true });
  assert.equal(on.tax, 0);
  assert.equal(basket(on, 'diversi').lossToCarry, 0);
  assert.equal(on.notes.length, 1);
});

test('a joint gain is shared by the gains of each basket, each at its own rate', () => {
  const r = yearReport([lot('stock', 100), lot('crypto', 100), lot('crypto', -100)], 2026, { ...defaults(), cryptoLossesOffsetOthers: true });
  assert.equal(basket(r, 'diversi').net, 50);
  assert.equal(basket(r, 'crypto').net, 50);
  assert.equal(r.tax, 13 + 16.5);
});

test('trades without a figure and stablecoin sales (setting off) are listed with the reason', () => {
  const lots = [lot('crypto', null, undefined, { missing: 'no USD to euro rate for 2026-05-01' }), lot('crypto', 50, undefined, { stablecoin: true })];
  const on = yearReport(lots, 2026, defaults());
  assert.equal(on.excluded.length, 1);
  assert.equal(basket(on, 'crypto').net, 50);
  const off = yearReport(lots, 2026, { ...defaults(), stablecoinSwapTaxable: false });
  assert.equal(off.excluded.length, 2);
  assert.equal(off.tax, 0);
});

test('years with closed lots, newest first; no rate before 2023 is noted', () => {
  assert.deepEqual(yearsOf([lot('stock', 1, '2024-01-01T10:00:00Z'), lot('stock', 1, '2026-01-01T10:00:00Z'), lot('stock', 1, '2024-05-01T10:00:00Z')]), [2026, 2024]);
  const r = yearReport([lot('crypto', 100, '2022-06-01T10:00:00Z')], 2022, defaults());
  assert.equal(basket(r, 'crypto').tax, null);
  assert.match(r.notes[0], /before 2023/);
});
