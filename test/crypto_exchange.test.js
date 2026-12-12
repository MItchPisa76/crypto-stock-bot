// The market-data exchange only reads public candles and prices: ccxt must never call a private endpoint
// with the key while loading markets (a key Binance does not know made every download fail).
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-cx-${process.pid}.json`);
const { CryptoExchange } = await import('../src/exchange/crypto.js');

test('market data: spot only, no private currency or margin calls', () => {
  for (const venue of ['binance', 'kraken']) {
    const { options } = new CryptoExchange(venue).exchange;
    assert.equal(options.defaultType, 'spot', venue);
    assert.equal(options.fetchCurrencies, false, venue);
    assert.equal(options.fetchMargins, false, venue);
  }
});
