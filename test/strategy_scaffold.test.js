import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// the scaffold writes next to its own folder, so it runs from a copy in a temp folder (the repo is never touched)
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'strategy-new.mjs');

test('strategy:new makes a plugin folder with plugin.json, the rule, index.js and tests; bad ids and repeats are refused', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scaffold-'));
  try {
    fs.mkdirSync(path.join(root, 'scripts'));
    fs.copyFileSync(SCRIPT, path.join(root, 'scripts', 'strategy-new.mjs'));
    const run = (id) => spawnSync(process.execPath, [path.join(root, 'scripts', 'strategy-new.mjs'), id], { encoding: 'utf8' });
    assert.equal(run('My Idea').status, 1, 'spaces and capitals refused');
    assert.equal(run('strategy-x').status, 1, 'no strategy- prefix');
    const ok = run('slow-cross');
    assert.equal(ok.status, 0, ok.stderr);
    const dir = path.join(root, 'src', 'plugins', 'strategy-slow-cross');
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
    assert.equal(meta.name, 'strategy-slow-cross');
    assert.equal(meta.group, 'strategies');
    assert.ok(fs.existsSync(path.join(dir, 'index.js')));
    assert.match(fs.readFileSync(path.join(dir, 'slow-cross.js'), 'utf8'), /export function slowCrossSignal/);
    assert.ok(fs.readdirSync(path.join(dir, 'test')).some(f => f.endsWith('.test.js')));
    assert.equal(run('slow-cross').status, 1, 'an existing folder is never overwritten');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
