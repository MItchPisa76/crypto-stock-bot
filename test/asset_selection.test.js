import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toggleId, keepKnown, applyStrategy, applyEach, applyText, selectionStrategy, sharedValues, mergedOwn } from '../client/src/assetSelection.js';

const order = ['binance:BTC/USDT', 'binance:ETH/USDT', 'etoro:cfd:OIL'];

test('picking assets: toggle in list order, and assets removed meanwhile drop out', () => {
  let chosen = toggleId([], 'etoro:cfd:OIL', order);
  chosen = toggleId(chosen, 'binance:BTC/USDT', order);
  assert.deepEqual(chosen, ['binance:BTC/USDT', 'etoro:cfd:OIL']);
  assert.deepEqual(toggleId(chosen, 'binance:BTC/USDT', order), ['etoro:cfd:OIL']);
  assert.deepEqual(keepKnown(['gone:X', 'etoro:cfd:OIL'], order), ['etoro:cfd:OIL']);
});

test('one strategy for every picked asset: one at a time, a failure does not stop the others', async () => {
  const sent = [];
  let busy = false;
  const send = async (id, name) => {
    assert.equal(busy, false, 'never two at once');
    busy = true;
    await new Promise((r) => setTimeout(r, 1));
    busy = false;
    if (id === 'binance:ETH/USDT') throw new Error('Unknown asset');
    sent.push([id, name]);
  };
  const result = await applyStrategy(order, 'squeeze', send);
  assert.deepEqual(sent, [['binance:BTC/USDT', 'squeeze'], ['etoro:cfd:OIL', 'squeeze']]);
  assert.deepEqual(result.failed, [{ id: 'binance:ETH/USDT', message: 'Unknown asset' }]);
  assert.equal(applyText(result, 'Squeeze breakout'), '2 assets now use squeeze breakout. Not changed: binance:ETH/USDT (Unknown asset)');
  assert.equal(applyText({ done: ['a'], failed: [] }, 'Buy dips'), '1 asset now uses buy dips');
});

test('options for every picked asset: applyEach one at a time, applyText with its own words', async () => {
  const seen = [];
  const result = await applyEach(['a', 'b', 'c'], async (id) => { seen.push(id); if (id === 'b') throw new Error('Busy'); });
  assert.deepEqual(seen, ['a', 'b', 'c'], 'in order, the failure does not stop the rest');
  assert.deepEqual(result, { done: ['a', 'c'], failed: [{ id: 'b', message: 'Busy' }] });
  assert.equal(applyText(result, 'Crossover', 'saved'), '2 assets saved. Not changed: b (Busy)');
  assert.equal(applyText({ done: ['a'], failed: [] }, 'Crossover', 'saved'), '1 asset saved');
  assert.equal(applyText({ done: [], failed: [] }, 'Crossover', 'saved'), '', 'nothing done, nothing to say');
});

test('the strategy of the selection: one when all share it, else the list most used first', () => {
  const assets = [
    { id: 'a', strategy: 'dip' }, { id: 'b', strategy: 'crossover' }, { id: 'c', strategy: 'crossover' }, { id: 'd', strategy: 'squeeze' },
  ];
  assert.deepEqual(selectionStrategy(assets, ['b', 'c']), { strategy: 'crossover', uses: [{ name: 'crossover', ids: ['b', 'c'] }] });
  const mixed = selectionStrategy(assets, ['a', 'b', 'c']);
  assert.equal(mixed.strategy, null);
  assert.deepEqual(mixed.uses, [{ name: 'crossover', ids: ['b', 'c'] }, { name: 'dip', ids: ['a'] }]);
  assert.deepEqual(selectionStrategy(assets, ['gone']), { strategy: null, uses: [] }, 'an unknown id is left out');
});

test('the form for the selection starts from the own values all of them share', () => {
  assert.deepEqual(sharedValues([]), {});
  assert.deepEqual(sharedValues([{ fast: 9, slow: 21 }]), { fast: 9, slow: 21 });
  assert.deepEqual(sharedValues([{ fast: 9, slow: 21, x: 1 }, { fast: 9, slow: 30 }, { fast: 9, slow: 21 }]), { fast: 9 },
    'a value one of them lacks or has differently is not shared');
});

test('a save for the selection touches only the changed options and keeps each asset\'s other own values', () => {
  const base = { fast: 9, slow: 21, tp: 0.05 };
  const start = { fast: 12, slow: 21, tp: 0.05 };
  // the form changed tp, and set fast back to the default; slow untouched
  const end = { fast: 9, slow: 21, tp: 0.08 };
  assert.deepEqual(mergedOwn({ fast: 12, slow: 30 }, start, end, base), { slow: 30, tp: 0.08 },
    'slow (own, not changed in the form) stays; fast back to default = follows the default again');
  assert.deepEqual(mergedOwn({}, start, start, base), {}, 'nothing changed: nothing written');
});
