// Words and joins of the After tax part of the Taxes tab (ui/afterTaxText.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saleKey, sharesByKey, taxPctText, savedText } from '../ui/afterTaxText.js';

test('a sale is found by asset and time', () => {
  const map = sharesByKey([{ id: 'a', closedAt: 5, taxShare: 1 }]);
  assert.equal(map[saleKey({ id: 'a', closedAt: 5 })].taxShare, 1);
  assert.equal(map[saleKey({ id: 'a', closedAt: 6 })], undefined);
  assert.deepEqual(sharesByKey(undefined), {});
});

test('texts: share of the profit, tax taken off by a loss', () => {
  assert.equal(taxPctText(40.25), '40.25% of the profit');
  assert.equal(taxPctText(null), null);
  assert.equal(savedText(15.6, (v) => `${v} €`), 'lowered the tax by 15.6 €');
  assert.equal(savedText(0, String), null);
});
