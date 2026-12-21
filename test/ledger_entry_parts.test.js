// The place 'ledger-entry' (used by the entry-euro plugin): the dashboard passes its panels to every positions
// table, and the table draws each one under the entry price with the row. JSX is not loaded by node, so the
// wiring is checked in the source, like the other dashboard places.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('LedgerTable takes entryParts (none by default) and draws each under the entry price with the row', () => {
  const src = read('client/src/components/LedgerTable.jsx');
  assert.match(src, /entryParts = \[\]/);
  assert.match(src, /priceIn\(r\.entry, r\.symbol\)\}\{entryParts\.map\(\(P\) => <P\.Component [^>]*row=\{r\}/);
});

test('App gives the ledger-entry panels to the Portfolio view and to the asset-positions place', () => {
  const src = read('client/src/App.jsx');
  assert.match(src, /entryParts=\{\(panels \|\| \[\]\)\.filter\(\(p\) => p\.id === 'ledger-entry'\)\}/);
  assert.match(src, /entryParts=\{\(panels \|\| \[\]\)\.filter\(\(e\) => e\.id === 'ledger-entry'\)\}/);
});

test('Portfolio and the asset-positions plugin pass entryParts on to their LedgerTable', () => {
  for (const file of ['client/src/components/Portfolio.jsx', 'src/plugins/asset-positions/ui/AssetPositions.jsx']) {
    const src = read(file);
    assert.match(src, /entryParts = \[\]/, file);
    assert.match(src, /entryParts=\{entryParts\}/, file);
  }
});

test('the entry-euro plugin fills that place and reads the buy rate from the row', () => {
  assert.match(read('src/plugins/entry-euro/index.js'), /id: 'ledger-entry'/);
  assert.match(read('src/plugins/entry-euro/ui/EntryEuro.jsx'), /row\.trade\?\.entryFx/);
});
