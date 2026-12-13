import test from 'node:test';
import assert from 'node:assert/strict';
import { KEYS, savedPrefs } from '../ui/usePrefs.js';

test('savedPrefs reads the browser choices for the Plugins-tab recap, with defaults for the rest', () => {
  const store = { [KEYS.averages]: JSON.stringify({ fast: true }), [KEYS.mode]: 'custom', [KEYS.trail]: JSON.stringify({ length: 0 }) };
  globalThis.localStorage = { getItem: (k) => store[k] ?? null };
  try {
    const p = savedPrefs();
    assert.deepEqual(p.averages, { fast: true, slow: false });
    assert.equal(p.mode, 'custom');
    assert.equal(p.trail.length, 0);
    assert.equal(p.speed.turnSeconds, 180, 'default speed');
    assert.equal(p.lightning.on, true, 'default lightning');
  } finally {
    delete globalThis.localStorage;
  }
});

test('savedPrefs without a browser store gives the defaults', () => {
  const p = savedPrefs();
  assert.deepEqual(p.averages, { fast: false, slow: false });
  assert.equal(p.mode, 'candles');
});
