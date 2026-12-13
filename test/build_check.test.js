import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newest, needsBuild } from '../scripts/buildCheck.js';

function bot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'build-'));
  for (const d of ['client/src', 'client/dist', 'src/plugins/view-orbit/ui']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const at = (f, s) => { fs.writeFileSync(path.join(root, f), 'x'); fs.utimesSync(path.join(root, f), s, s); };
  return { root, at };
}

test('npm start builds the dashboard when there is no build yet', () => {
  const { root, at } = bot();
  at('client/src/App.jsx', 100);
  assert.equal(needsBuild(root), true);
  at('client/dist/index.html', 200);
  assert.equal(needsBuild(root), false, 'build newer than the sources');
});

test('a newer file in client/src or in a plugin\'s ui folder asks for a new build', () => {
  const { root, at } = bot();
  at('client/src/App.jsx', 100);
  at('client/dist/index.html', 200);
  at('src/plugins/view-orbit/ui/Orbit.jsx', 300);
  assert.equal(needsBuild(root), true, 'a plugin dashboard change (the Orbit zoom after git pull) counts');
  at('client/dist/index.html', 400);
  at('client/src/App.jsx', 500);
  assert.equal(needsBuild(root), true);
});

test('newest leaves out node_modules and dist, and a missing folder is 0', () => {
  const { root, at } = bot();
  fs.mkdirSync(path.join(root, 'client/src/node_modules'));
  at('client/src/a.js', 100);
  at('client/src/node_modules/b.js', 900);
  assert.equal(newest(path.join(root, 'client/src')), 100_000);
  assert.equal(newest(path.join(root, 'nothing')), 0);
});
