import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-venues-${process.pid}.json`);

const { parseAsset, parseAssets } = await import('../src/assets.js');
const { registerVenue, unregisterVenue } = await import('../src/brokers/registry.js');
const { startPlugins } = await import('../src/core/plugins/boot.js');
const { serviceById } = await import('../src/secrets/catalog.js');
const { default: Trader } = await import('../src/trader.js');

// a venue plugin added at start: its Configuration card joins the Configuration section of the Settings tab
const { registry } = await startPlugins();

test('venue plugins: the eToro card joins the Configuration section of the Settings tab when its plugin loads', () => {
  assert.ok(registry.configCards.some(c => c.plugin === 'venue-etoro'));
  assert.equal(serviceById('etoro')?.name, 'eToro');
});

test('a venue can mark an asset as crypto; anything else on a broker venue stays a stock', () => {
  const venue = { id: 'fakev', parse: (s) => (s.includes('/') ? { symbol: s, key: s, currency: 'USD', type: 'crypto' } : { symbol: s, key: s, currency: 'USD', type: 'bond' }) };
  registerVenue(venue);
  try {
    assert.equal(parseAsset('fakev:BTC/USD').type, 'crypto');
    assert.equal(parseAsset('fakev:AAPL').type, 'stock');
  } finally { unregisterVenue('fakev'); }
});

test('an asset whose platform is not loaded is kept aside, not loaded, and the bot still starts', () => {
  const assets = parseAssets(['binance:BTC/USDT', 'nowhere:ABC']);
  assert.deepEqual(assets[1], { id: 'nowhere:ABC', venue: 'nowhere', type: 'unknown' });
  assert.throws(() => parseAssets(['binance:BTC']), /BASE\/QUOTE/, 'other mistakes still fail');
  const t = new Trader({ assets, demo: true });
  assert.deepEqual(t.symbols, ['binance:BTC/USDT']);
  assert.deepEqual(t.parked.map(a => a.id), ['nowhere:ABC']);
});
