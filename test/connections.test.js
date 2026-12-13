import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-conn-${process.pid}.json`);

const { feedState, summarizeConnections, explainError } = await import('../src/connections.js');
const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');

const NOW = 1_800_000_000_000;
const h = (o) => ({ connected: true, lastMessageAt: NOW - 1000, kind: 'polling', intervalMs: 5000, lastError: null, marketClosed: false, ...o });

test('feed state: ok, slow, down, closed, stopped, demo', () => {
  const run = { running: true, demo: false, now: NOW };
  assert.equal(feedState({ ...run, health: h() }), 'ok');
  assert.equal(feedState({ ...run, health: h({ lastMessageAt: NOW - 120_000 }) }), 'slow'); // polling quiet for 2 min
  assert.equal(feedState({ ...run, health: h({ kind: 'stream', lastMessageAt: NOW - 120_000 }) }), 'ok'); // a stream may be quiet longer
  assert.equal(feedState({ ...run, health: h({ connected: false, lastError: { message: 'ECONNRESET' } }) }), 'down');
  assert.equal(feedState({ ...run, health: h({ connected: false, lastMessageAt: null }) }), 'slow'); // still connecting
  assert.equal(feedState({ ...run, health: h({ marketClosed: true }) }), 'closed');
  assert.equal(feedState({ ...run, health: h(), error: 'Unknown symbol' }), 'down');
  assert.equal(feedState({ running: false, demo: false, health: null }), 'stopped');
  assert.equal(feedState({ running: true, demo: true, health: h() }), 'demo');
});

test('errors in plain language', () => {
  assert.match(explainError('binance GET https://testnet.binance.vision/api/v3/exchangeInfo fetch failed: getaddrinfo ENOTFOUND testnet.binance.vision'), /Can't find the server/);
  assert.match(explainError('403 Forbidden: invalid API-key'), /refused the API keys/);
  assert.match(explainError('no answer within 10 seconds'), /did not answer in time/);
  assert.match(explainError('kraken does not have market symbol XYZ/USD'), /does not know this pair/);
  assert.equal(explainError(null), null);
  assert.equal(explainError('Something odd'), 'Something odd');
});

test('summary: one entry per server, worst asset wins, real-money and alert channels listed', () => {
  const c = summarizeConnections({
    running: true, demo: false, now: NOW, binanceTestnet: true,
    feeds: [
      { id: 'binance:BTC/USDT', venue: 'binance', type: 'crypto', health: h({ kind: 'stream' }) },
      { id: 'binance:ETH/USDT', venue: 'binance', type: 'crypto', health: h({ kind: 'stream', connected: false, lastError: { message: 'socket hang up' } }) },
      { id: 'alpaca:AAPL', venue: 'alpaca', type: 'stock', health: h({ marketClosed: true, nextOpen: NOW + 3_600_000 }) },
      { id: 'alpaca:MSFT', venue: 'alpaca', type: 'stock', health: h({ marketClosed: true, nextOpen: null }) },
      { id: 'kraken:SOL/USD', venue: 'kraken', type: 'crypto', health: h() },
    ],
    checks: { kraken: { ok: true, ms: 180, at: NOW - 5000 } },
    live: { kraken: { assets: ['kraken:SOL/USD'], errors: {}, error: null, sandbox: false } },
    alerts: {
      email: { configured: true, on: true, to: 'me@example.com', lastSentAt: NOW - 60_000, lastError: { message: 'old', time: NOW - 120_000 } },
      telegram: { configured: false, on: true },
    },
  });
  const by = Object.fromEntries(c.services.map(s => [s.id, s]));
  assert.equal(by['market:binance'].state, 'down');
  assert.equal(by['market:binance'].error, 'The connection was cut off');
  assert.equal(by['market:binance'].detail, 'socket hang up');
  assert.match(by['market:binance'].how, /Live stream from the Binance testnet/);
  assert.equal(by['market:alpaca'].state, 'closed');
  assert.equal(by['market:alpaca'].what, 'Stock prices');
  assert.equal(by['market:alpaca'].nextOpen, NOW + 3_600_000);
  assert.equal(by['market:kraken'].nextOpen, null);
  assert.equal(by['market:kraken'].state, 'ok');
  assert.equal(by['market:kraken'].check.ms, 180);
  assert.equal(by['live:kraken'].what, 'Real-money orders');
  assert.equal(by['alerts:email'].state, 'ok'); // the error is older than the last successful send
  assert.equal(by['alerts:email'].stateText, null);
  assert.equal(by['alerts:telegram'].state, 'off');
  assert.equal(c.problems, 1);
  assert.equal(c.overall, 'down');
  assert.equal(c.checkedAt, NOW - 5000);
});

test('trader: status lists connections; check now times every venue, also while stopped', async (ctx) => {
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT', 'binance:ETH/USDT', 'alpaca:AAPL']), demo: true });
  let c = t.getConnections();
  assert.deepEqual(c.services.filter(s => s.group === 'market').map(s => s.name), ['Binance', 'Alpaca']);
  assert.equal(c.services[0].assets.length, 2);
  c = await t.checkConnections();
  assert.ok(c.services.find(s => s.id === 'market:alpaca').check.ok);
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  try {
    c = t.getStatus('alpaca:AAPL').connections;
    assert.equal(c.overall, 'ok');
    assert.equal(c.services.find(s => s.id === 'market:binance').state, 'demo');
  } finally {
    t.stop();
  }
});

test('keys not in use yet are not called refused; platforms show their own name', () => {
  assert.equal(explainError('Add the eToro demo API key and user key in the Configuration section of the Settings tab first'), 'No API keys in use yet: add them with Settings on the Connections tab (real-money keys also need the unlock in the Configuration section of the Settings tab)');
  assert.equal(explainError('Add ETORO_API_KEY and ETORO_USER_KEY in the Configuration section of the Settings tab first'), 'No API keys in use yet: add them with Settings on the Connections tab (real-money keys also need the unlock in the Configuration section of the Settings tab)');
  assert.equal(explainError('eToro refused the keys (HTTP 401): check the API key and the user key'), 'The server refused the API keys', 'a real refusal stays a refusal');
  const feeds = [{ id: 'etoro:AAPL', venue: 'etoro', type: 'stock', health: null, error: 'x' }];
  assert.equal(summarizeConnections({ feeds, running: true, names: { etoro: 'eToro' }, now: NOW }).services[0].name, 'eToro');
  assert.equal(summarizeConnections({ feeds, running: true, now: NOW }).services[0].name, 'Etoro', 'without a name: as before');
});

test('trader: an asset that could not start is loaded again when the keys change (only while running)', async (ctx) => {
  const ids = ['binance:BTC/USDT', 'binance:ETH/USDT'];
  const t = new Trader({ assets: parseAssets(ids), demo: true });
  assert.deepEqual(await t.retryFailedAssets(), [], 'stopped: nothing to do (Start loads every asset)');
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  try {
    t.state[ids[1]].error = 'Add the keys in the Configuration section of the Settings tab first'; // as after a start with locked keys
    assert.deepEqual(await t.retryFailedAssets(), [ids[1]]);
    assert.equal(t.state[ids[1]].error, null);
    assert.ok(t.state[ids[1]].closes.length > 0, 'its candles are loaded');
    assert.deepEqual(await t.retryFailedAssets(), [], 'nothing left to retry');
  } finally {
    t.stop();
  }
});
