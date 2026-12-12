// The past prices behind the Orbit tails (server side): the query is checked, only watched assets answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuery, tailsFor } from '../tails.js';

test('tails: query of { asset: since }, broken input ignored, unknown assets left out', () => {
  assert.deepEqual(parseQuery('{"a:X":5,"b:Y":"x"}'), { 'a:X': 5 });
  assert.deepEqual(parseQuery('[1]'), {});
  assert.deepEqual(parseQuery('{bad'), {});
  assert.equal(Object.keys(parseQuery(JSON.stringify(Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`v:${i}`, 1]))))).length, 40);
  const asked = [];
  const trader = {
    assetState: (id) => (id === 'a:X' ? { lastPrice: 1 } : null),
    priceHistory: (id, since, max) => { asked.push([id, since, max]); return [{ t: since, price: 1 }]; },
  };
  assert.deepEqual(tailsFor(trader, { 'a:X': 5, 'b:Y': 7 }), { 'a:X': [{ t: 5, price: 1 }] });
  assert.deepEqual(asked, [['a:X', 5, 400]]);
});
