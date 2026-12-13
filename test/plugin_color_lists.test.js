// Each plugin's list of colors you can change (ui/colors.js): valid theme variables, each one really used by
// that plugin's own drawing, so changing it in the Settings dialog changes something.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const PLUGINS = path.resolve('src/plugins');
const withColors = fs.readdirSync(PLUGINS).filter((p) => fs.existsSync(path.join(PLUGINS, p, 'ui', 'colors.js')));

const uiText = (dir) => fs.readdirSync(dir, { withFileTypes: true }).map((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return uiText(p);
  return /\.(jsx?|css)$/.test(e.name) && e.name !== 'colors.js' ? fs.readFileSync(p, 'utf8') : '';
}).join('\n');

test('the chart plugins bring their colors', () => {
  for (const p of ['view-orbit', 'chart-line', 'chart-candles', 'trade-history']) assert.ok(withColors.includes(p), p);
});

for (const plugin of withColors) {
  test(`${plugin}: colors are theme variables with a label, each used in its ui`, async () => {
    const { COLORS } = await import(path.join(PLUGINS, plugin, 'ui', 'colors.js'));
    assert.ok(Array.isArray(COLORS) && COLORS.length > 0);
    const text = uiText(path.join(PLUGINS, plugin, 'ui'));
    const seen = new Set();
    for (const c of COLORS) {
      assert.match(c.var, /^--[a-z0-9-]+$/, `${plugin}: ${c.var}`);
      assert.ok(String(c.label || '').trim(), `${plugin}: ${c.var} has a label`);
      assert.ok(!seen.has(c.var), `${plugin}: ${c.var} listed once`);
      seen.add(c.var);
      assert.ok(text.includes(`var(${c.var})`), `${plugin}: ${c.var} is used in its ui`);
    }
  });
}
