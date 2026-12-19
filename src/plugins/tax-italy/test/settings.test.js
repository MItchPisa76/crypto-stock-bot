import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, validate, restore } from '../settings.js';

test('defaults: paper off, careful readings, the rates of the law', () => {
  const d = defaults();
  assert.equal(d.includePaper, false);
  assert.equal(d.cryptoLossesOffsetOthers, false);
  assert.equal(d.stablecoinSwapTaxable, true);
  assert.equal(d.rates.crypto[2026], 33);
  assert.equal(d.downloadRates, true, 'the ECB rates are downloaded unless switched off');
  assert.equal(restore({ downloadRates: false }).downloadRates, false);
  assert.equal(restore({ downloadRates: 'no' }).downloadRates, true);
});

test('validate merges a patch and refuses what is not a setting', () => {
  const v = validate({ includePaper: true, categories: { 'alpaca:SPY': 'etf' }, rates: { diversi: 27.5, crypto: { 2027: 30 } } });
  assert.equal(v.includePaper, true);
  assert.equal(v.categories['alpaca:SPY'], 'etf');
  assert.equal(v.rates.diversi, 27.5);
  assert.equal(v.rates.crypto[2026], 33);
  assert.equal(v.rates.crypto[2027], 30);
  assert.equal(validate({ categories: { 'alpaca:SPY': null } }, v).categories['alpaca:SPY'], undefined);
  assert.throws(() => validate({ includePaper: 'yes' }), /true or false/);
  assert.throws(() => validate({ categories: { a: 'bond' } }), /must be one of/);
  assert.throws(() => validate({ rates: { diversi: 80 } }), /0 to 60/);
  assert.throws(() => validate({ rates: { crypto: { 2020: 26 } } }), /not a year/);
  assert.throws(() => validate({ other: 1 }), /not a setting/);
});

test('restore keeps good saved values and drops broken ones', () => {
  const r = restore({ includePaper: true, categories: { a: 'etf', b: 'bond' }, rates: { diversi: 'x', emt: 20, crypto: { 2026: 33, 2027: 99 } } });
  assert.equal(r.includePaper, true);
  assert.deepEqual(r.categories, { a: 'etf' });
  assert.equal(r.rates.diversi, 26);
  assert.equal(r.rates.emt, 20);
  assert.deepEqual(r.rates.crypto, { 2026: 33 });
  assert.deepEqual(restore(null), defaults());
});

test('earlierLosses: losses declared before, checked, rounded to the cent, sorted by year', () => {
  assert.deepEqual(defaults().earlierLosses, []);
  const v = validate({ earlierLosses: [{ basket: 'crypto', year: 2025, amount: 120.456 }, { basket: 'diversi', year: 2023, amount: 50 }] });
  assert.deepEqual(v.earlierLosses, [{ basket: 'diversi', year: 2023, amount: 50 }, { basket: 'crypto', year: 2025, amount: 120.46 }]);
  assert.deepEqual(validate({ earlierLosses: [] }, v).earlierLosses, [], 'the whole list is replaced');
  assert.throws(() => validate({ earlierLosses: [{ basket: 'capitale', year: 2025, amount: 1 }] }), /basket must be one of diversi, crypto, emt/);
  assert.throws(() => validate({ earlierLosses: [{ basket: 'crypto', year: 2025, amount: -5 }] }), /positive number/);
  assert.throws(() => validate({ earlierLosses: [{ basket: 'crypto', year: 25, amount: 5 }] }), /must be a year/);
  assert.throws(() => validate({ earlierLosses: {} }), /must be a list/);
  const next = new Date().getUTCFullYear() + 2; // surely after the current year in Rome
  assert.throws(() => validate({ earlierLosses: [{ basket: 'crypto', year: next, amount: 5 }] }), /after the current year/);
  assert.deepEqual(restore({ earlierLosses: [{ basket: 'crypto', year: next, amount: 5 }] }).earlierLosses, [{ basket: 'crypto', year: next, amount: 5 }], 'a saved list is kept as it is');
  assert.deepEqual(restore({ earlierLosses: [{ basket: 'x' }, { basket: 'emt', year: 2024, amount: 3 }] }).earlierLosses, [{ basket: 'emt', year: 2024, amount: 3 }]);
});

test('year-end duties: rates, platforms, holdings by hand and corrected codes, checked', () => {
  const d = defaults();
  assert.deepEqual(d.dutyRates, { ivafe: 0.2, ivafeHaven: 0.4, ivca: 0.2, accountFlat: 34.2 });
  assert.equal(d.ivafeOnContracts, false);
  assert.deepEqual(d.platforms, {});
  assert.deepEqual(d.holdings, []);
  assert.equal(d.rwCodes, null);
  const v = validate({ dutyRates: { ivca: 0.3 }, platforms: { binance: { country: ' Malta ', haven: false } }, rwCodes: { crypto: 22 } });
  assert.equal(v.dutyRates.ivca, 0.3);
  assert.equal(v.dutyRates.ivafe, 0.2);
  assert.deepEqual(v.platforms.binance, { country: 'Malta', haven: false });
  assert.deepEqual(validate({ platforms: { binance: null } }, v).platforms, {});
  assert.deepEqual(validate({ rwCodes: null }, v).rwCodes, null);
  assert.throws(() => validate({ dutyRates: { ivafe: 9 } }), /from 0 to 5/);
  assert.throws(() => validate({ dutyRates: { stamp: 1 } }), /not a rate/);
  assert.throws(() => validate({ platforms: { 'Bad Name': {} } }), /not a platform name/);
  assert.throws(() => validate({ platforms: { binance: { italian: 'yes' } } }), /true or false/);
  assert.throws(() => validate({ rwCodes: { crypto: 0 } }), /from 1 to 99/);
  const h = { kind: 'product', year: 2025, label: 'Shares', startValue: 1, endValue: 2, days: 10 };
  assert.deepEqual(validate({ holdings: [h] }).holdings, [{ ...h, country: '', sharePct: 100 }]);
  assert.throws(() => validate({ holdings: [{ ...h, kind: 'house' }] }), /kind must be one of account, product, crypto/);
  assert.throws(() => validate({ holdings: [{ ...h, days: 400 }] }), /days must be from 1 to 366/);
  assert.throws(() => validate({ holdings: [{ ...h, sharePct: 0 }] }), /sharePct/);
  assert.throws(() => validate({ holdings: [{ ...h, kind: 'account' }] }), /averageBalance is needed/);
  const saved = restore({ dutyRates: { ivafe: 'x', ivca: 0.3 }, platforms: { kraken: { country: 'Ireland' }, bad: 5 }, holdings: [h, { kind: 'x' }], rwCodes: { crypto: 'x' } });
  assert.deepEqual(saved.dutyRates, { ivafe: 0.2, ivafeHaven: 0.4, ivca: 0.3, accountFlat: 34.2 });
  assert.deepEqual(saved.platforms, { kraken: { country: 'Ireland' } });
  assert.equal(saved.holdings.length, 1);
  assert.equal(saved.rwCodes, null);
});
