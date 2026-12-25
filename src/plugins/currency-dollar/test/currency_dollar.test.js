// currency-dollar: only a card in the Portfolio view's split by currency, and only together with currency-portfolios.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import register, { PANEL } from '../index.js';

test('register: only its panel', () => {
  const panels = [];
  register({ panel: (p) => panels.push(p) }); // anything else it asked for would throw
  assert.deepEqual(panels, [PANEL]);
  assert.deepEqual([PANEL.id, PANEL.label], ['portfolio-currency', 'Dollars']);
});

test('it needs currency-portfolios, which draws the split', () => {
  assert.deepEqual(JSON.parse(fs.readFileSync(new URL('../plugin.json', import.meta.url))).needs, ['currency-portfolios']);
});
