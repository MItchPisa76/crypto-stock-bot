import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setAside } from '../setAside.js';

test('setAside: the account folder moves to cancelled/<id>-<time>, files kept; no folder = null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aside-'));
  fs.mkdirSync(path.join(dir, 'a-x-com', 'data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a-x-com', 'data', 'state.json'), '{}');
  const to = setAside(dir, { id: 'a-x-com' }, new Date('2026-12-19T10:20:30.000Z'));
  assert.equal(to, path.join(dir, 'cancelled', 'a-x-com-2026-12-19T10-20-30-000Z'));
  assert.ok(fs.existsSync(path.join(to, 'data', 'state.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'a-x-com')));
  assert.equal(setAside(dir, { id: 'a-x-com' }), null);
});
