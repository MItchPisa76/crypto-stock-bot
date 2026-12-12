// Plugin colors (client/src/pluginColors.js): saved text checked, a change only for the plugin's own listed colors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { colorList, colorStyle, normalizeColors, setColor, toHex } from '../client/src/pluginColors.js';
import { hasSettings } from '../client/src/components/plugins/recaps.js';

const ORBIT = [{ var: '--gain', label: 'Gain' }, { var: '--loss', label: 'Loss' }];

test('plugin colors: broken or foreign saved values are dropped', () => {
  assert.deepEqual(normalizeColors('{bad'), {});
  assert.deepEqual(normalizeColors('[1]'), {});
  assert.deepEqual(normalizeColors(JSON.stringify({ a: { '--gain': '#AABBCC', '--x': 'red', 'gain': '#000000' }, b: 5, c: {} })), { a: { '--gain': '#aabbcc' } });
});

test('plugin colors: the style holds only the changed colors the plugin lists', () => {
  const saved = { 'view-orbit': { '--gain': '#112233', '--price': '#445566' }, other: { '--loss': '#000000' } };
  assert.deepEqual(colorStyle(saved, 'view-orbit', ORBIT), { '--gain': '#112233' });
  assert.deepEqual(colorStyle(saved, 'chart-line', ORBIT), {});
  assert.deepEqual(colorList({ colors: [...ORBIT, { var: 'bad', label: 'x' }, { var: '--x' }] }), ORBIT);
  assert.deepEqual(colorList(undefined), []);
});

test('plugin colors: set, back to the theme, and the last one removes the plugin', () => {
  let s = setColor({}, 'p', '--gain', '#ABCDEF');
  assert.deepEqual(s, { p: { '--gain': '#abcdef' } });
  s = setColor(s, 'p', '--gain', null);
  assert.deepEqual(s, {});
  assert.deepEqual(setColor({}, 'p', '--gain', 'red'), {}); // not #rrggbb = theme
});

test('plugin colors: theme values to #rrggbb for the picker', () => {
  assert.equal(toHex('#0d7a69'), '#0d7a69');
  assert.equal(toHex(' #abc '), '#aabbcc');
  assert.equal(toHex('rgb(13, 122, 105)'), '#0d7a69');
  assert.equal(toHex('color-mix(...)'), null);
});

test('plugin colors: a plugin with colors only still gets a Settings dialog', () => {
  assert.equal(hasSettings('trade-history', { 'trade-history': { colors: ORBIT } }), true);
  assert.equal(hasSettings('trade-history', { 'trade-history': {} }), false);
});
