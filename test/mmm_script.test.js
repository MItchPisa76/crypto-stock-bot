import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// MMM.sh itself, run in a throw-away git folder with a fake npm that only writes down what it was asked.
const SCRIPT = path.resolve('MMM.sh');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmm-script-'));
  const origin = path.join(root, 'origin.git');
  const work = path.join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, work);
  git(work, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'first');
  git(work, 'push', '-q', 'origin', 'HEAD:main');
  fs.mkdirSync(path.join(work, 'client'));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  const log = path.join(root, 'npm.log');
  fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh\necho "$(basename "$PWD"): $*" >> "${log}"\n`, { mode: 0o755 });
  const run = (...args) => execFileSync('sh', [SCRIPT, ...args], { cwd: work, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, stdio: 'pipe' });
  const calls = () => fs.readFileSync(log, 'utf8').trim().split('\n');
  return { run, calls };
}

test('MMM accounts: stops the bot, pulls main, installs (also the dashboard), builds, starts the gateway', { skip: process.platform === 'win32' }, () => {
  const { run, calls } = setup();
  run('accounts');
  assert.deepEqual(calls(), ['work: run stop', 'work: install', 'client: install', 'work: run build', 'work: run accounts']);
});

test('MMM start is unchanged: stop, pull, npm start', { skip: process.platform === 'win32' }, () => {
  const { run, calls } = setup();
  run('start');
  assert.deepEqual(calls(), ['work: run stop', 'work: start']);
});

test('MMM with an unknown command prints the usage, accounts included', { skip: process.platform === 'win32' }, () => {
  const { run } = setup();
  assert.throws(() => run('nope'), (err) => /MMM accounts \[main\|<PR number>\]/.test(err.stdout.toString()));
});
