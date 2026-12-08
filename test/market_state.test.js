// Chart panel: "Market closed" and the connection problem line for the selected asset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assetHealth, connectionProblem } from '../client/src/marketState.js';

const conns = {
  services: [
    { group: 'orders', name: 'Binance', assets: [{ id: 'binance:BTC/USDT', state: 'down' }] }, // not market data: ignored
    { group: 'market', name: 'Binance', error: null, nextOpen: null, assets: [{ id: 'binance:BTC/USDT', state: 'ok' }, { id: 'binance:ETH/USDT', state: 'slow' }] },
    { group: 'market', name: 'Alpaca', error: 'The server did not answer in time', nextOpen: 2000, assets: [{ id: 'alpaca:AAPL', state: 'closed', nextOpen: 1000 }, { id: 'alpaca:MSFT', state: 'down', error: 'ETIMEDOUT' }] },
  ],
};

test('asset state: market closed with its opening time, ok, unknown', () => {
  assert.deepEqual(assetHealth(conns, 'alpaca:AAPL'), { state: 'closed', nextOpen: 1000, error: null, server: 'Alpaca' });
  assert.deepEqual(assetHealth(conns, 'binance:BTC/USDT'), { state: 'ok', nextOpen: null, error: null, server: 'Binance' }, 'market data, not the orders line');
  assert.equal(assetHealth(conns, 'kraken:XRP/USD'), null);
  assert.equal(assetHealth(null, 'alpaca:AAPL'), null);
  assert.equal(assetHealth({ services: [{ group: 'market', name: 'A', nextOpen: 5, assets: [{ id: 'x', state: 'closed' }] }] }, 'x').nextOpen, 5, 'the server\'s opening time when the asset has none');
});

test('connection problem: plain sentence for down and slow, nothing otherwise', () => {
  const down = assetHealth(conns, 'alpaca:MSFT');
  assert.equal(down.error, 'The server did not answer in time', 'the plain-language reason, not the raw error');
  assert.equal(connectionProblem(down), 'Connection problem with Alpaca: The server did not answer in time. The price is not updating.');
  assert.equal(connectionProblem({ state: 'down', server: 'Kraken', error: null }), 'Connection problem with Kraken. The price is not updating.');
  assert.equal(connectionProblem(assetHealth(conns, 'binance:ETH/USDT')), 'No answer from Binance lately. The price may be out of date.');
  for (const id of ['alpaca:AAPL', 'binance:BTC/USDT']) assert.equal(connectionProblem(assetHealth(conns, id)), null, id);
  assert.equal(connectionProblem(null), null);
});
