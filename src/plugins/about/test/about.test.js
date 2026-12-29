// The about plugin: its place in the top bar and the words of its panel (ui/aboutText.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import register from '../index.js';
import { aboutRows, moneyText } from '../ui/aboutText.js';

test('register adds only the logo in place brand', () => {
  const panels = [];
  register({ panel: (p) => panels.push(p) });
  assert.deepEqual(panels, [{ id: 'brand', label: 'About' }]);
});

test('moneyText: demo, paper, real money, exchange test account', () => {
  assert.equal(moneyText(null), 'Paper money');
  assert.equal(moneyText({ demo: true }), 'Demo data, paper money');
  assert.equal(moneyText({ live: { assets: [] } }), 'Paper money');
  assert.equal(moneyText({ live: { assets: ['a'], sandbox: false } }), '1 asset with real money, the others on paper');
  assert.equal(moneyText({ live: { assets: ['a', 'b'], sandbox: true } }), '2 assets on the exchange test account, the others on paper');
});

test('aboutRows: the running time only once the bot says when it started', () => {
  const names = (rows) => rows.map(([name]) => name);
  assert.deepEqual(names(aboutRows({ version: '1.2.3', status: null })), ['Version', 'Trading', 'Made by', 'License']);
  const rows = aboutRows({ version: '1.2.3', status: { startedAt: 1000 }, now: 61_000 });
  assert.deepEqual(rows[0], ['Version', '1.2.3']);
  assert.ok(names(rows).includes('Running since'));
});
