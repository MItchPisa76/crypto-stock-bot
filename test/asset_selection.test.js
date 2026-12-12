import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toggleId, keepKnown, applyStrategy, applyText } from '../client/src/assetSelection.js';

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
