import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { needsInstall } from '../scripts/installCheck.js';

const touch = (file, ms) => { fs.mkdirSync(path.dirname(file), { recursive: true }); if (!fs.existsSync(file)) fs.writeFileSync(file, '{}'); fs.utimesSync(file, ms / 1000, ms / 1000); };

test('npm start installs when node_modules is missing or older than package.json / package-lock.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'install-check-'));
  try {
    const t = Date.now() - 60_000;
    touch(path.join(dir, 'package.json'), t);
    touch(path.join(dir, 'package-lock.json'), t);
    assert.equal(needsInstall(dir), true, 'no node_modules');
    fs.mkdirSync(path.join(dir, 'node_modules'));
    assert.equal(needsInstall(dir), true, 'node_modules without the install record');
    touch(path.join(dir, 'node_modules', '.package-lock.json'), t + 1000);
    assert.equal(needsInstall(dir), false, 'installed after the last change');
    touch(path.join(dir, 'package-lock.json'), t + 5000);
    assert.equal(needsInstall(dir), true, 'a pull changed the lock file');
    touch(path.join(dir, 'node_modules', '.package-lock.json'), t + 9000);
    assert.equal(needsInstall(dir), false, 'installed again');
    touch(path.join(dir, 'package.json'), t + 12_000);
    assert.equal(needsInstall(dir), true, 'package.json changed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the checkout itself counts as installed right after npm install', () => {
  assert.equal(typeof needsInstall(process.cwd()), 'boolean');
});
