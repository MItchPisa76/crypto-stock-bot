// Taxes in a strategy comparison (backtestTax.js): sales per tax year, losses carried within the test, the
// ranking after tax.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTax, comparisonAfterTax } from '../backtestTax.js';
import { defaults } from '../settings.js';

const at = (s) => Date.parse(s);
const sale = (when, pnl) => ({ time: at(when), pnl });

test('one year of stock sales: netted, 26%', () => {
  const r = runTax([sale('2025-03-01T10:00:00Z', 300), sale('2025-06-01T10:00:00Z', -100)], 'stock', defaults());
  assert.equal(r.profit, 200);
  assert.equal(r.tax, 52);
  assert.equal(r.afterTax, 148);
  assert.deepEqual(r.years, [{ year: 2025, net: 200, tax: 52, used: 0, noRate: false }]);
});

test('a loss is carried into the next years of the test', () => {
  const r = runTax([sale('2024-05-01T10:00:00Z', -100), sale('2025-05-01T10:00:00Z', 60), sale('2026-05-01T10:00:00Z', 100)], 'stock', defaults());
  assert.deepEqual(r.years.map((y) => [y.year, y.tax, y.used]), [[2024, 0, 0], [2025, 0, 60], [2026, 15.6, 40]]);
  assert.equal(r.tax, 15.6); // (100 - 40) x 26%
  assert.equal(r.lossLeft, 0);
});

test('crypto: 26% in 2025, 33% from 2026; a year without sales in between is still counted for the carry', () => {
  const r = runTax([sale('2025-01-10T10:00:00Z', 100), sale('2026-01-10T10:00:00Z', 100)], 'crypto', defaults());
  assert.deepEqual(r.years.map((y) => y.tax), [26, 33]);
  const gap = runTax([sale('2020-05-01T10:00:00Z', -50), sale('2026-05-01T10:00:00Z', 100)], 'stock', defaults());
  assert.equal(gap.years.length, 7);
  assert.equal(gap.tax, 26, 'the 2020 loss expired after 4 years');
});

test('crypto before 2023 has no rate: listed, not taxed', () => {
  const r = runTax([sale('2022-05-01T10:00:00Z', 100)], 'crypto', defaults());
  assert.deepEqual(r.noRate, [2022]);
  assert.equal(r.tax, 0);
});

test('the Italian tax year: a sale at 23:30 UTC on 31 December is in the next year', () => {
  const r = runTax([sale('2025-12-31T23:30:00Z', 100)], 'stock', defaults());
  assert.equal(r.years[0].year, 2026);
});

test('nothing sold: zeros; bad entries are skipped', () => {
  assert.deepEqual(runTax([], 'stock', defaults()), { profit: 0, tax: 0, afterTax: 0, years: [], lossLeft: 0, noRate: [] });
  assert.equal(runTax([{ time: null, pnl: 5 }, sale('2025-01-02T10:00:00Z', 10)], 'stock', defaults()).profit, 10);
});

test('the comparison: sorted by profit after tax, the first before and after tax, buy and hold taxed once', () => {
  // A trades a lot and wins in one year; B wins less but its loss lowers the tax
  const latest = {
    rows: [
      { name: 'a', label: 'A', metrics: { startingEquity: 10_000 }, closed: [sale('2025-03-01T10:00:00Z', 1000)] },
      { name: 'b', label: 'B', metrics: { startingEquity: 10_000 }, closed: [sale('2025-03-01T10:00:00Z', 1500), sale('2025-04-01T10:00:00Z', -560)] },
    ],
    benchmark: { name: 'buyhold', label: 'Buy and hold', metrics: { startingEquity: 10_000 }, closed: [sale('2025-12-30T10:00:00Z', 2000)] },
  };
  const t = comparisonAfterTax(latest, 'stock', defaults());
  assert.equal(t.firstBefore, 'a');
  assert.equal(t.firstAfter, 'a');
  assert.deepEqual(t.rows.map((r) => [r.name, r.afterTax, r.afterTaxPct]), [['a', 740, 7.4], ['b', 695.6, 6.96]]);
  assert.equal(t.benchmark.tax, 520);
  // a gain in a year with no rate (crypto before 2023) pays nothing here
  latest.rows[1].closed = [sale('2022-03-01T10:00:00Z', 1100)];
  const c = comparisonAfterTax(latest, 'crypto', defaults());
  assert.equal(c.firstBefore, 'b');
  assert.equal(c.firstAfter, 'b');
});

test('a ranking that changes once the tax is counted: crypto gains of 2026 pay 33%, those of 2025 26%', () => {
  const latest = {
    rows: [
      { name: 'late', label: 'Late', metrics: { startingEquity: 10_000 }, closed: [sale('2026-03-01T10:00:00Z', 1050)] },
      { name: 'early', label: 'Early', metrics: { startingEquity: 10_000 }, closed: [sale('2025-03-01T10:00:00Z', 1000)] },
    ],
  };
  const t = comparisonAfterTax(latest, 'crypto', defaults());
  assert.equal(t.firstBefore, 'late'); // 1050 vs 1000
  assert.equal(t.firstAfter, 'early'); // 1050 - 346.50 = 703.50 vs 1000 - 260 = 740
  assert.deepEqual(t.rows.map((r) => r.afterTax), [740, 703.5]);
});

test('a comparison without sales lists (an older file): null', () => {
  assert.equal(comparisonAfterTax({ rows: [{ name: 'a', metrics: {} }] }, 'stock', defaults()), null);
  assert.equal(comparisonAfterTax(null, 'stock', defaults()), null);
});
