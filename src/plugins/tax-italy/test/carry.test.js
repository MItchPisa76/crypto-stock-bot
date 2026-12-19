// Losses carried forward (TUIR art. 68 c. 5 and c. 9-bis): the same basket only, the next 4 years only, the
// oldest first; ETF gains never reduced; losses declared before the bot (setting earlierLosses) count too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCarry } from '../carry.js';
import { yearReport } from '../year.js';
import { defaults } from '../settings.js';

const lot = (category, gainEur, year) => ({ id: `x:${category}`, category, gainEur, closedAt: Date.parse(`${year}-05-01T10:00:00Z`) });
/** The report of `to` with every year from `from` before it, as the plugin builds it. */
function carried(lots, from, to, earlier = [], settings = defaults()) {
  const reports = [];
  for (let y = from; y <= to; y++) reports.push(yearReport(lots, y, settings));
  return applyCarry(reports, earlier);
}
const basket = (r, id) => r.baskets.find((b) => b.id === id);

test('a loss reduces the next years\' gains of the same basket, the tax on what is left', () => {
  const r = carried([lot('stock', -100, 2024), lot('stock', 160, 2025)], 2024, 2025);
  const b = basket(r, 'diversi');
  assert.deepEqual(b.used, [{ from: 2024, amount: 100 }]);
  assert.equal(b.taxable, 60);
  assert.equal(b.tax, 15.6);
  assert.equal(r.tax, 15.6);
  assert.deepEqual(r.lossesLeft, []);
});

test('what is not used is carried on, with the last year it can be used', () => {
  const r = carried([lot('stock', -100, 2024), lot('stock', 30, 2025)], 2024, 2025);
  assert.equal(basket(r, 'diversi').tax, 0);
  assert.deepEqual(r.lossesLeft, [{ basket: 'diversi', from: 2024, left: 70, until: 2028 }]);
});

test('4 years and no more: a 2021 loss works in 2025, is gone in 2026', () => {
  const lots = [lot('stock', -100, 2021), lot('stock', 50, 2025), lot('stock', 100, 2026)];
  const in2025 = carried(lots, 2021, 2025);
  assert.deepEqual(basket(in2025, 'diversi').used, [{ from: 2021, amount: 50 }]);
  assert.deepEqual(in2025.lossesLeft, [{ basket: 'diversi', from: 2021, left: 50, until: 2025 }]);
  const in2026 = carried(lots, 2021, 2026);
  assert.deepEqual(basket(in2026, 'diversi').used, []);
  assert.equal(basket(in2026, 'diversi').tax, 26);
  assert.deepEqual(in2026.expired, [{ basket: 'diversi', from: 2021, left: 50 }]);
});

test('the oldest loss is used first', () => {
  const r = carried([lot('stock', -100, 2023), lot('stock', -100, 2024), lot('stock', 150, 2025)], 2023, 2025);
  assert.deepEqual(basket(r, 'diversi').used, [{ from: 2023, amount: 100 }, { from: 2024, amount: 50 }]);
  assert.deepEqual(r.lossesLeft, [{ basket: 'diversi', from: 2024, left: 50, until: 2028 }]);
});

test('crypto losses only against crypto gains, at the crypto rate of the year', () => {
  const r = carried([lot('crypto', -100, 2025), lot('stock', 100, 2026), lot('crypto', 300, 2026)], 2025, 2026);
  assert.equal(basket(r, 'diversi').tax, 26);
  assert.deepEqual(basket(r, 'crypto').used, [{ from: 2025, amount: 100 }]);
  assert.equal(basket(r, 'crypto').tax, 66); // 200 at 33%
});

test('ETF gains are never reduced; ETF losses carry with the other financial losses', () => {
  const r = carried([lot('etf', -100, 2025), lot('etf', 100, 2026), lot('stock', 100, 2026)], 2025, 2026);
  assert.equal(basket(r, 'capitale').tax, 26);
  assert.deepEqual(basket(r, 'capitale').used, []);
  assert.deepEqual(basket(r, 'diversi').used, [{ from: 2025, amount: 100 }]);
  assert.equal(r.tax, 26);
});

test('a loss of the year itself is already in its net, never used twice', () => {
  const r = carried([lot('stock', 100, 2026), lot('stock', -40, 2026)], 2026, 2026, [{ basket: 'diversi', year: 2026, amount: 500 }]);
  assert.deepEqual(basket(r, 'diversi').used, []);
  assert.equal(basket(r, 'diversi').tax, 15.6);
  assert.deepEqual(r.lossesLeft, [{ basket: 'diversi', from: 2026, left: 500, until: 2030 }]);
});

test('losses declared before the bot: used like its own, and they expire the same way', () => {
  const earlier = [{ basket: 'crypto', year: 2024, amount: 80 }, { basket: 'diversi', year: 2020, amount: 999 }];
  const r = carried([lot('crypto', 100, 2026)], 2025, 2026, earlier);
  assert.deepEqual(basket(r, 'crypto').used, [{ from: 2024, amount: 80 }]);
  assert.equal(basket(r, 'crypto').taxable, 20);
  assert.deepEqual(r.expired, [], 'the 2020 loss had expired before 2025 already');
  assert.deepEqual(r.lossesLeft, []);
});

test('a year with no trades still carries the losses on; no reports = null', () => {
  const r = carried([lot('stock', -100, 2023), lot('stock', 100, 2026)], 2023, 2026);
  assert.deepEqual(basket(r, 'diversi').used, [{ from: 2023, amount: 100 }]);
  assert.equal(applyCarry([]), null);
});

test('a loss of a year with no rate (crypto before 2023, old regime) is not carried, and a note says so', () => {
  const r = carried([lot('crypto', -100, 2022), lot('crypto', 100, 2023)], 2022, 2023);
  const b = basket(r, 'crypto');
  assert.deepEqual(b.used, []);
  assert.equal(b.taxable, 100);
  assert.deepEqual(r.lossesLeft, []);
  assert.ok(r.notes.some((n) => /loss of 2022 is not carried forward/.test(n)), r.notes.join(' | '));
});
