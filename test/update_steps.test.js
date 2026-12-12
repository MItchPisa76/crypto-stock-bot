import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { updateSteps, runUpdate, saveSteps } from '../scripts/updateSteps.js';

const quiet = () => {};

test('update steps: fixed commands in order, the dashboard build last', () => {
  const s = updateSteps({ root: '/bot', npm: 'npm' });
  assert.deepEqual(s.map(x => [x.cmd, x.args.join(' '), x.cwd]), [
    ['git', 'pull', '/bot'],
    ['npm', 'install', '/bot'],
    ['npm', 'install', path.join('/bot', 'client')],
    ['npm', 'run build --prefix client', '/bot'],
  ]);
});

test('runUpdate: all steps work -> lines for Telegram with what git pull said', () => {
  const calls = [];
  const run = (cmd, args, cwd, { capture }) => { calls.push(`${cmd} ${args.join(' ')}`); return { status: 0, output: capture ? 'Updating 1a2b..3c4d\nFast-forward\n' : '' }; };
  const r = runUpdate({ root: '/bot', npm: 'npm', run, log: quiet });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 4);
  assert.deepEqual(r.lines, ['- git pull', '  Updating 1a2b..3c4d', '- npm install', '- npm install in client', '- build the dashboard']);
});

test('runUpdate: stops at the first failed step and names it', () => {
  const calls = [];
  const run = (cmd, args) => { calls.push(args.join(' ')); return { status: calls.length === 2 ? 1 : 0, output: '' }; };
  const r = runUpdate({ root: '/bot', npm: 'npm', run, log: quiet });
  assert.equal(r.ok, false);
  assert.equal(r.failed, 'npm install');
  assert.equal(calls.length, 2, 'nothing after the failed step');
  const pull = runUpdate({ root: '/bot', npm: 'npm', run: () => ({ status: 1, output: 'fatal: no remote\n' }), log: quiet });
  assert.equal(pull.failed, 'git pull');
  assert.equal(pull.tail, 'fatal: no remote');
});

test('saveSteps adds the lines to the /reset marker only when there is one', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'steps-'));
  fs.mkdirSync(path.join(root, 'data'));
  const mark = path.join(root, 'data', 'reset.json');
  saveSteps(root, ['- git pull']);
  assert.ok(!fs.existsSync(mark), 'not from /reset: no marker made');
  fs.writeFileSync(mark, JSON.stringify({ at: 5 }));
  saveSteps(root, ['- git pull']);
  assert.deepEqual(JSON.parse(fs.readFileSync(mark, 'utf8')), { at: 5, steps: ['- git pull'] });
});
