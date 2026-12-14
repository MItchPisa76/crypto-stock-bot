import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentSignals, diffEvents, keepEvents } from '../ui/events.js';
import { favoritesOf, focusStatus, hasRatings } from '../ui/stage.js';
import { normalizeAnimation, animationRecap, DEFAULT_ANIMATION } from '../ui/prefs.js';

const sym = (symbol, lastSignal = 'hold') => ({ symbol, lastSignal, lastPrice: 10 });
const pos = (symbol, extra = {}) => ({ symbol, entry: 10, qty: 1, stop: 9, ...extra });

test('favorites: hearts only, most stars first, assets with a position leave the column', () => {
  const status = {
    symbols: [sym('a:A'), sym('b:B'), sym('c:C'), sym('d:D')],
    ratings: { 'a:A': { favorite: true, stars: 2 }, 'b:B': { favorite: true, stars: 5 }, 'c:C': { favorite: false, stars: 5 }, 'd:D': { favorite: true } },
    positions: [pos('d:D')],
  };
  assert.deepEqual(favoritesOf(status).map((s) => s.symbol), ['b:B', 'a:A']);
  assert.ok(hasRatings(status));
  assert.equal(hasRatings({ symbols: [] }), false);
  assert.deepEqual(favoritesOf({ symbols: [sym('a:A')] }), []);
});

test('focusStatus keeps only the open positions, or only the one asset', () => {
  const status = { symbols: [sym('a:A'), sym('b:B')], positions: [pos('b:B')], other: 1 };
  assert.deepEqual(focusStatus(status).symbols.map((s) => s.symbol), ['b:B']);
  assert.deepEqual(focusStatus(status, 'a:A').symbols.map((s) => s.symbol), ['a:A']);
  assert.deepEqual(focusStatus(status, 'a:A').positions, []);
  assert.equal(focusStatus(status).other, 1);
});

test('events: new signals, opened, trailing, stop moved by a signal and closed', () => {
  const before = { symbols: [sym('a:A'), sym('b:B', 'buy')], positions: [pos('c:C'), pos('d:D'), pos('e:E')] };
  const after = {
    symbols: [sym('a:A', 'buy'), sym('b:B', 'buy')],
    positions: [
      pos('c:C', { trailingSince: 5, trailingBy: 'Profit covers the fees' }),
      pos('d:D', { stop: 9.5, stopBy: { signal: 'Sell signal', note: 'x' } }),
      pos('f:F'),
    ],
  };
  const ev = diffEvents(before, after, 7);
  assert.deepEqual(ev.map((e) => [e.kind, e.id, e.animate]), [
    ['signal', 'a:A', false], ['trailing', 'c:C', true], ['stop', 'd:D', true], ['opened', 'f:F', true], ['closed', 'e:E', true],
  ]);
  assert.equal(ev[1].text, 'C: trailing stop on (Profit covers the fees)');
  assert.deepEqual(diffEvents(null, after), []);
  assert.deepEqual(currentSignals(after, 1).map((e) => e.text), ['A: buy signal', 'B: buy signal']);
});

test('the line keeps the newest first, no repeats, at most max', () => {
  const e = (k) => ({ key: k });
  assert.deepEqual(keepEvents([e('a')], [e('b'), e('c')]).map((x) => x.key), ['c', 'b', 'a']);
  assert.deepEqual(keepEvents([e('a')], [e('a')]).map((x) => x.key), ['a']);
  assert.equal(keepEvents([], Array.from({ length: 50 }, (_, i) => e(String(i))), 40).length, 40);
});

test('animation choice: unknown = the default; recap', () => {
  assert.equal(normalizeAnimation('funny'), 'funny');
  assert.equal(normalizeAnimation('nope'), DEFAULT_ANIMATION);
  assert.equal(animationRecap('palese'), 'Animations: clear (this browser)');
});
