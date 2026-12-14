import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RatingsStore, cleanRating, isEmpty, MAX_NOTE } from '../ratings.js';
import { starsAfterClick, ratingText } from '../ui/stars.js';

test('cleanRating keeps what is not changed and checks each field', () => {
  assert.deepEqual(cleanRating({ stars: 3 }, { favorite: true, note: 'x' }), { favorite: true, stars: 3, note: 'x' });
  assert.throws(() => cleanRating({ stars: 6 }), /0 to 5/);
  assert.throws(() => cleanRating({ stars: 2.5 }), /whole number/);
  assert.throws(() => cleanRating({ favorite: 'yes' }), /true or false/);
  assert.equal(cleanRating({ note: `  a   b ${'x'.repeat(300)}` }).note.length, MAX_NOTE);
  assert.ok(isEmpty(cleanRating({})));
});

test('the store saves, merges and removes an empty rating', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ratings-'));
  const file = path.join(dir, 'r.json');
  const s = new RatingsStore({ file });
  assert.deepEqual(s.set('binance:BTC/USDT', { favorite: true }, 5), { favorite: true, stars: 0, note: '', at: 5 });
  s.set('binance:BTC/USDT', { stars: 4, note: 'steady' }, 6);
  assert.deepEqual(new RatingsStore({ file }).all(), { 'binance:BTC/USDT': { favorite: true, stars: 4, note: 'steady', at: 6 } });
  assert.equal(s.set('binance:BTC/USDT', { favorite: false, stars: 0, note: '' }), null);
  assert.deepEqual(new RatingsStore({ file }).all(), {});
  assert.throws(() => s.set('BTC', { stars: 1 }), /asset id/);
});

test('memory only without a file; a bad saved entry is dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ratings-'));
  const file = path.join(dir, 'r.json');
  fs.writeFileSync(file, JSON.stringify({ ratings: { 'a:B': { stars: 9 }, 'c:D': { stars: 2 } } }));
  assert.deepEqual(Object.keys(new RatingsStore({ file }).all()), ['c:D']);
  const m = new RatingsStore({ file: null });
  m.set('a:B', { stars: 1 });
  assert.equal(new RatingsStore({ file: null }).all()['a:B'], undefined);
});

test('a click on the same star clears them; the text says it all', () => {
  assert.equal(starsAfterClick(3, 3), 0);
  assert.equal(starsAfterClick(3, 5), 5);
  assert.equal(ratingText(null), 'Not rated');
  assert.equal(ratingText({ favorite: true, stars: 4, note: 'steady' }), 'Favorite, 4 of 5 stars, why: steady');
});
