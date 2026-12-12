// The add dialog keeps no copy of a market list in the browser: it asks the server each time, so a tab left
// open across a restart never shows an old list (client/src/marketList.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMarketList } from '../client/src/marketList.js';

function fakeFetch(answers) {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => answers.shift() };
  };
  return calls;
}

test('every open asks the server again; refresh is passed on', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const calls = fakeFetch([{ assets: [{ id: 'etoro:AAPL' }] }, { assets: [{ id: 'etoro:MSFT' }] }, { assets: [] }]);
  assert.deepEqual((await loadMarketList('etoro')).assets, [{ id: 'etoro:AAPL' }]);
  assert.deepEqual((await loadMarketList('etoro')).assets, [{ id: 'etoro:MSFT' }]);
  await loadMarketList('etoro', { refresh: true });
  assert.deepEqual(calls, ['/api/markets/etoro', '/api/markets/etoro', '/api/markets/etoro?refresh=1']);
});

test('an old saved list with nothing in it is an error with the server\'s reason', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  fakeFetch([{ stale: true, assets: [], message: 'Saved keys are locked.' }]);
  await assert.rejects(loadMarketList('etoro'), /Saved keys are locked/);
});
