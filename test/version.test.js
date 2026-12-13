import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSION } from '../src/version.js';

test('version comes from package.json and is semver', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, pkg.version);
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
});

test('dashboard package uses the same version', () => {
  const root = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const client = JSON.parse(readFileSync(new URL('../client/package.json', import.meta.url), 'utf8'));
  assert.equal(client.version, root.version);
});

test('dashboard: the name MitchMoneyMaker in the tab title, the top bar and the splash; the version under the name', () => {
  const read = (p) => readFileSync(new URL(`../client/${p}`, import.meta.url), 'utf8');
  assert.match(read('index.html'), /<title>MitchMoneyMaker<\/title>/);
  assert.match(read('src/App.jsx'), /<strong>MitchMoneyMaker<\/strong>/);
  const bar = read('src/components/TopBar.jsx');
  // under the name: one line with the version on the left and the up time on the right
  assert.match(bar, /<span className="brand-block">\s*<span className="brand">MitchMoneyMaker<\/span>\s*<span className="brand-line">\s*<span className="version"[^>]*>v\{version\}<\/span>[\s\S]*?className="version version__up"[\s\S]*?<\/span>\s*<\/span>/);
  assert.match(read('src/app.css'), /\.brand-block\s*\{[^}]*flex-direction:\s*column/, 'the version sits under the name');
});
