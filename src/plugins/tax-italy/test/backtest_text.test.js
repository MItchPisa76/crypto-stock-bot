// Words of the After Italian tax panel (ui/backtestText.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pctText, yearsText, firstNote } from '../ui/backtestText.js';

const eur = (v) => `${v.toFixed(2)} €`;

test('percent and years', () => {
  assert.equal(pctText(7.44), '+7.4%');
  assert.equal(pctText(-3), '−3.0%');
  assert.equal(pctText(0), '0.0%');
  assert.equal(pctText(null), '–');
  assert.equal(yearsText([{ year: 2025, tax: 0, used: 0 }, { year: 2026, tax: 15.6, used: 40 }], eur), '2025: 0.00 € tax; 2026: 15.60 € tax (40.00 € of earlier losses used)');
});

test('the note only when the first changes', () => {
  const rows = [{ name: 'early', label: 'Early', tax: 260, profit: 1000 }, { name: 'late', label: 'Late', tax: 346.5, profit: 1050 }];
  assert.equal(firstNote({ rows, firstBefore: 'late', firstAfter: 'early' }, eur), 'Early comes first after tax, Late before it: Late pays 346.50 € in tax on 1050.00 €, Early 260.00 € on 1000.00 €.');
  assert.equal(firstNote({ rows, firstBefore: 'early', firstAfter: 'early' }, eur), null);
  assert.equal(firstNote(null, eur), null);
});
