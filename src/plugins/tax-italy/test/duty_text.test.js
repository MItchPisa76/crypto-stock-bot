// The Taxes tab's words for the year-end duties.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eur, dutyName, heldText, fileNameOf } from '../ui/dutyText.js';

test('money in euro, a dash for nothing', () => {
  assert.equal(eur(null), '–');
  assert.match(eur(-5), /^−5[.,]00 €$/);
});

test('the duty\'s name', () => {
  assert.equal(dutyName({ duty: 'ivca' }), 'Crypto tax (IVCA)');
  assert.equal(dutyName({ duty: 'ivafe', kind: 'account' }), 'IVAFE (current account)');
  assert.equal(dutyName({ duty: 'ivafe', kind: 'product' }), 'IVAFE');
  assert.equal(dutyName({ duty: null, kind: 'contract' }), 'None: monitoring only');
});

test('how long it was held', () => {
  assert.equal(heldText({ startDay: '2025-03-01', endDay: '2025-09-01', days: 185 }), '2025-03-01 to 2025-09-01, 185 days');
  assert.equal(heldText({ days: 1 }), '1 day');
});

test('the download\'s file name', () => {
  assert.equal(fileNameOf('attachment; filename="taxes-2025-holdings.csv"'), 'taxes-2025-holdings.csv');
  assert.equal(fileNameOf(null), 'taxes.csv');
});

test('a holding typed in the form: kept only when the needed boxes are filled in', async () => {
  const { holdingFrom } = await import('../ui/dutyText.js');
  const d = { kind: 'product', year: '2025', label: ' Shares ', country: '', startValue: '100', endValue: '200', days: '365', sharePct: '', averageBalance: '', maxValue: '' };
  assert.deepEqual(holdingFrom(d), { kind: 'product', year: 2025, label: 'Shares', country: '', startValue: 100, endValue: 200, days: 365, sharePct: 100 });
  assert.equal(holdingFrom({ ...d, label: ' ' }), null);
  assert.equal(holdingFrom({ ...d, kind: 'account' }), null, 'an account needs its average balance');
  assert.deepEqual(holdingFrom({ ...d, kind: 'account', averageBalance: '6000', maxValue: '9000' }).maxValue, 9000);
});
