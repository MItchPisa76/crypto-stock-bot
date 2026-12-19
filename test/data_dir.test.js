import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { dataDir, dataPath } from '../src/dataDir.js';
import { pidPath } from '../src/pidFile.js';

// DATA_DIR moves every saved file (one folder per account); without it nothing changes.
function withDataDir(value, fn) {
  const before = process.env.DATA_DIR;
  if (value === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = value;
  try { fn(); } finally { if (before === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = before; }
}

test('without DATA_DIR the folder is data, as before', () => {
  withDataDir(undefined, () => {
    assert.equal(dataDir(), 'data');
    assert.equal(dataPath('state.json'), path.join('data', 'state.json'));
    assert.equal(pidPath('/bot'), path.join('/bot', 'data', 'bot.pid'));
  });
});

test('DATA_DIR moves the folder', () => {
  withDataDir('accounts/a1/data', () => {
    assert.equal(dataDir(), 'accounts/a1/data');
    assert.equal(dataPath('candles', 'x.json'), path.join('accounts/a1/data', 'candles', 'x.json'));
    assert.equal(pidPath('/bot'), path.join('/bot', 'accounts/a1/data', 'bot.pid'));
  });
  withDataDir('/srv/one', () => assert.equal(pidPath('/bot'), '/srv/one/bot.pid'));
});
