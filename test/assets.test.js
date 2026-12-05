import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAsset, getAssetParams } from '../src/assets.js';
import { updateSettings } from '../src/settings.js';

test('asset specs: venues, defaults and stocks', () => {
  assert.deepEqual(parseAsset('bybit:eth/usdt'), { id: 'bybit:ETH/USDT', venue: 'bybit', symbol: 'ETH/USDT', type: 'crypto' });
  assert.equal(parseAsset('BTC/USDT').venue, 'binance');
  assert.deepEqual(parseAsset('aapl'), { id: 'alpaca:AAPL', venue: 'alpaca', symbol: 'AAPL', type: 'stock' });
  assert.equal(parseAsset('alpaca:TSLA').type, 'stock');
});

test('asset specs: bad input is rejected', () => {
  assert.throws(() => parseAsset('nosuchexchange:BTC/USDT'), /Unknown exchange/);
  assert.throws(() => parseAsset('kraken:BTC'), /BASE\/QUOTE/);
});

test('stocks get their own fee and timeframe defaults', () => {
  const p = getAssetParams(parseAsset('alpaca:AAPL'));
  assert.equal(p.risk.feePct, 0);
  const c = getAssetParams(parseAsset('kraken:ETH/USD'));
  assert.ok(c.risk.feePct > 0);
});

test('runtime risk settings validate, apply, and reset with null', () => {
  const a = parseAsset('kraken:ETH/USD');
  const base = getAssetParams(a).risk.stopLossPct;
  updateSettings({ risk: { stopLossPct: 0.05 } });
  assert.equal(getAssetParams(a).risk.stopLossPct, 0.05);
  assert.throws(() => updateSettings({ risk: { stopLossPct: 5 } }), /between/);
  assert.throws(() => updateSettings({ risk: { nonsense: 1 } }), /Unknown risk setting/);
  updateSettings({ risk: { stopLossPct: null } });
  assert.equal(getAssetParams(a).risk.stopLossPct, base);
});

test('coinbase pairs parse and use the first-tier taker fee until the exchange reports one', () => {
  const a = parseAsset('coinbase:btc/usd');
  assert.deepEqual(a, { id: 'coinbase:BTC/USD', venue: 'coinbase', symbol: 'BTC/USD', type: 'crypto' });
  const p = getAssetParams(a);
  assert.equal(p.risk.feePct, 0.012);
  assert.equal(p.feeSource, 'table');
});
