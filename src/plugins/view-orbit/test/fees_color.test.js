// A planet in profit whose gain does not cover the fees yet is amber: the theme's --warn, the color of the
// Fees covered ring (so the Orbit's Colors setting for --warn changes both), and its % label too.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLORS } from '../ui/colors.js';

const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../ui/orbit.css'), 'utf8');
const rule = (sel) => (css.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`)) || [])[1] || '';

test('fees planet and its label are amber, like the Fees covered ring', () => {
  assert.match(rule('.orbit__planet--fees .orbit__body'), /fill:\s*var\(--warn\)/);
  assert.match(rule('.orbit__planet--fees .orbit__pct'), /fill:\s*var\(--warn\)/);
  assert.match(rule('.orbit__ring--fees'), /stroke:\s*var\(--warn\)/);
  assert.doesNotMatch(rule('.orbit__planet--fees .orbit__body'), /--gain/, 'no longer a shade of green');
  assert.match(COLORS.find((c) => c.var === '--warn').label, /before the fees are covered/);
});
