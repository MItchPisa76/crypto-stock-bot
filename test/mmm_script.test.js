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
  // a pull request on the fake GitHub: refs/pull/<n>/head with a file that says which one it is
  const addPr = (n) => {
    fs.writeFileSync(path.join(work, 'pr.txt'), String(n));
    git(work, 'add', 'pr.txt');
    git(work, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', `pr ${n}`);
    git(work, 'push', '-q', 'origin', `HEAD:refs/pull/${n}/head`);
    git(work, 'reset', '-q', '--hard', 'HEAD~1');
  };
  const branch = () => git(work, 'rev-parse', '--abbrev-ref', 'HEAD').toString().trim();
  return { run, calls, addPr, branch, log };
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

test('MMM accounts <PR>: the same steps on that pull request', { skip: process.platform === 'win32' }, () => {
  const { run, calls, addPr, branch } = setup();
  addPr(7);
  run('accounts', '7');
  assert.equal(branch(), 'pr-7');
  assert.deepEqual(calls(), ['work: run stop', 'work: install', 'client: install', 'work: run build', 'work: run accounts']);
});

test('MMM accounts lastPR: the pull request with the highest number', { skip: process.platform === 'win32' }, () => {
  const { run, addPr, branch } = setup();
  addPr(9);
  addPr(12);
  addPr(10);
  run('accounts', 'lastPR');
  assert.equal(branch(), 'pr-12');
});

test('MMM accounts with a pull request GitHub does not have: refused, the bot is not stopped', { skip: process.platform === 'win32' }, () => {
  const { run, log } = setup();
  assert.throws(() => run('accounts', '404'), (err) => /Pull request 404 not found/.test(err.stderr.toString()));
  assert.equal(fs.existsSync(log), false);
});
