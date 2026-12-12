// Refresh rate per platform: each polls as fast as the top bar asks, never faster than its request limit allows.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-refresh-${process.pid}.json`);
const { PollingFeed, refreshFloorMs } = await import('../src/feeds/pollingFeed.js');
const { pollText } = await import('../src/connections.js');
const { registerVenue } = await import('../src/brokers/registry.js');

test('fastest poll: crypto exchanges and forex 1 s, Alpaca stocks 3 s, broker venues their own or 3 s', () => {
  assert.equal(refreshFloorMs({ venue: 'kraken', type: 'crypto' }), 1000);
  assert.equal(refreshFloorMs({ venue: 'oanda', type: 'forex' }), 1000);
  assert.equal(refreshFloorMs({ venue: 'alpaca', type: 'stock' }), 3000);
  const base = { parse() {}, candles() {}, clock() {}, search() {}, instrument() {}, fees() {}, liveKeys() {}, liveBroker() {} };
  registerVenue({ ...base, id: 'floorfast', name: 'Fast', refreshFloorMs: 1000 });
  registerVenue({ ...base, id: 'floorplain', name: 'Plain' });
  assert.equal(refreshFloorMs({ venue: 'floorfast', type: 'stock' }), 1000);
  assert.equal(refreshFloorMs({ venue: 'floorplain', type: 'stock' }), 3000);
});

test('a 1 s refresh is kept where the platform allows it and raised to its limit elsewhere', () => {
  const kraken = new PollingFeed({ id: 'kraken:BTC/USD', venue: 'kraken', type: 'crypto' }, '1m');
  kraken.setRefreshMs(1000);
  assert.equal(kraken.getHealth().intervalMs, 1000);
  const alpaca = new PollingFeed({ id: 'alpaca:AAPL', venue: 'alpaca', type: 'stock' }, '1m', { intervalMs: 1000 });
  assert.equal(alpaca.getHealth().intervalMs, 3000);
  alpaca.setRefreshMs(10_000);
  assert.equal(alpaca.getHealth().intervalMs, 10_000);
  assert.equal(alpaca.getHealth().actualMs, null, 'no real pace before a few answers');
});

test('Connections text: the asked pace, and the real one when the platform limit makes polls wait', () => {
  assert.equal(pollText([{ intervalMs: 1000 }]), 'Asks for new prices every 1 second');
  assert.equal(pollText([{ intervalMs: 1000, actualMs: 1100 }]), 'Asks for new prices every 1 second');
  assert.equal(pollText([{ intervalMs: 1000, actualMs: 1050 }, { intervalMs: 1000, actualMs: 3200 }]),
    'Asks for new prices every 1 second; in practice about every 3.2 seconds (the platform\'s request limit, shared by its assets)');
  assert.equal(pollText([{}]), 'Asks for new prices every few seconds');
});
