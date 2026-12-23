// The profile book (profiles.js): names, create / rename / delete, a switch keeps the old setup, saved state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProfileBook, FIRST_NAME, MAX_PROFILES, cleanName, summaryOf } from '../profiles.js';

const SETUP = { strategies: { 'binance:BTC/USDT': 'dip' }, strategyOptions: { defaults: { dip: { dipPct: 4 } }, assets: {} } };

test('names: trimmed, not empty, not too long', () => {
  assert.equal(cleanName('  Calm   days '), 'Calm days');
  assert.throws(() => cleanName(''), /Give the profile a name/);
  assert.throws(() => cleanName('x'.repeat(41)), /40 characters/);
  assert.throws(() => cleanName('a\u0007b'), /not allowed/);
  assert.throws(() => cleanName('__proto__'), /another name/);
});

test('starts with one profile in use, empty', () => {
  const b = new ProfileBook();
  assert.deepEqual(b.names(), [FIRST_NAME]);
  assert.equal(b.active, FIRST_NAME);
});

test('create copies the given setup, or starts empty; names are unique, case ignored', () => {
  const b = new ProfileBook();
  b.create('Fast', SETUP, 5);
  b.create('Plain');
  assert.deepEqual(b.setupOf('fast'), SETUP);
  assert.deepEqual(b.setupOf('Plain'), { strategies: {}, strategyOptions: {} });
  assert.throws(() => b.create('FAST'), /already a profile called "Fast"/);
  SETUP.strategies.x = 'crossover'; // a copy was kept
  assert.equal(b.setupOf('Fast').strategies.x, undefined);
  delete SETUP.strategies.x;
});

test('a switch stores the setup that was in use in the old profile', () => {
  const b = new ProfileBook();
  b.create('Fast', SETUP);
  const current = { strategies: { a: 'breakout' }, strategyOptions: {} };
  b.switched('Fast', current, 10);
  assert.equal(b.active, 'Fast');
  assert.deepEqual(b.setupOf(FIRST_NAME), current);
  assert.equal(b.profiles[FIRST_NAME].savedAt, 10);
});

test('rename keeps the order and the profile in use; delete refuses the one in use', () => {
  const b = new ProfileBook();
  b.create('B');
  b.create('C');
  b.rename('B', 'Bee');
  assert.deepEqual(b.names(), [FIRST_NAME, 'Bee', 'C']);
  b.rename(FIRST_NAME, 'Home');
  assert.equal(b.active, 'Home');
  assert.throws(() => b.rename('C', 'bee'), /already a profile/);
  b.rename('C', 'c'); // only the case changes
  assert.ok(b.find('c'));
  assert.throws(() => b.remove('Home'), /in use/);
  b.remove('Bee');
  assert.deepEqual(b.names(), ['Home', 'c']);
  assert.throws(() => b.remove('nope'), /no profile called/);
});

test('at most MAX_PROFILES', () => {
  const b = new ProfileBook();
  for (let i = 1; i < MAX_PROFILES; i++) b.create(`P${i}`);
  assert.throws(() => b.create('One more'), /Keep to/);
});

test('list: the profile in use is described from the setup in use', () => {
  const b = new ProfileBook();
  b.create('Fast', SETUP, 7);
  const rows = b.list({ strategies: { a: 'x', b: 'x', c: 'y' }, strategyOptions: { assets: { a: {} } } });
  assert.deepEqual(rows[0], { name: FIRST_NAME, active: true, savedAt: null, summary: { assets: 3, strategies: ['x', 'y'], defaults: 0, ownValues: 1 } });
  assert.deepEqual(rows[1], { name: 'Fast', active: false, savedAt: 7, summary: summaryOf(SETUP) });
  assert.deepEqual(summaryOf(SETUP), { assets: 1, strategies: ['dip'], defaults: 1, ownValues: 0 });
});

test('saved state: round trip; bad parts left out; always one profile', () => {
  const b = new ProfileBook();
  b.create('Fast', SETUP, 3);
  b.switched('Fast', { strategies: {}, strategyOptions: {} }, 4);
  const c = new ProfileBook();
  c.restore(JSON.parse(JSON.stringify(b.snapshot())));
  assert.deepEqual(c.snapshot(), b.snapshot());

  c.restore({ active: 'Gone', profiles: { '': {}, ok: { strategies: 'no', savedAt: 'x' }, OK: {} } });
  assert.deepEqual(c.names(), ['ok']);
  assert.equal(c.active, 'ok');
  assert.deepEqual(c.profiles.ok, { strategies: {}, strategyOptions: {}, savedAt: null });
  c.restore(null);
  assert.deepEqual(c.names(), [FIRST_NAME]);
});

test('put: makes the profile or replaces it, never the one in use', () => {
  const book = new ProfileBook();
  assert.equal(book.put('AI tests', { strategies: { a: 'dip' } }, 1), 'AI tests');
  assert.equal(book.put('ai tests', { strategies: { a: 'breakout' } }, 2), 'AI tests');
  assert.deepEqual(book.setupOf('AI tests').strategies, { a: 'breakout' });
  assert.throws(() => book.put('Main', {}), /in use/);
});
