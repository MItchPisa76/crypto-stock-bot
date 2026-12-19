import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// ENV_FILE picks the .env file a bot reads (one per account); values already in the environment win.
const SHOW = "const m = await import('./src/loadEnv.js'); console.log(JSON.stringify({ file: m.ENV_FILE, a: process.env.LOAD_ENV_A ?? null, b: process.env.LOAD_ENV_B ?? null }))";
const run = (env) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', SHOW], { env: { PATH: process.env.PATH, ...env } }).toString());

test('ENV_FILE: the named file is read, the environment wins', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loadenv-'));
  const file = path.join(dir, 'account.env');
  fs.writeFileSync(file, 'LOAD_ENV_A=from-file\nLOAD_ENV_B=from-file\n');
  assert.deepEqual(run({ ENV_FILE: file, LOAD_ENV_B: 'from-env' }), { file, a: 'from-file', b: 'from-env' });
});

test('without ENV_FILE the file is .env, as before', () => {
  assert.equal(run({ LOAD_ENV_A: 'x' }).file, '.env');
});
