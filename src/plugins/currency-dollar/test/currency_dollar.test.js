// currency-dollar: its card, and the currency it switches (the switch itself is core: test/currency_off.test.js).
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

test('plugin.json: it is the switch of its currency and needs no other plugin', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../plugin.json', import.meta.url)));
  assert.deepEqual([m.currency, m.needs], ['USD', []]);
});
