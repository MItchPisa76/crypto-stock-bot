import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-webull-${process.pid}.json`);
const NAMES = ['WEBULL_APP_KEY', 'WEBULL_APP_SECRET', 'WEBULL_ACCOUNT_ID', 'WEBULL_ACCESS_TOKEN', 'WEBULL_LIVE_APP_KEY', 'WEBULL_LIVE_APP_SECRET', 'WEBULL_LIVE_ACCOUNT_ID', 'WEBULL_LIVE_ACCESS_TOKEN', 'WEBULL_HOST', 'WEBULL_COMMISSION_PER_ORDER'];
for (const k of NAMES) delete process.env[k];

const wb = await import('../src/brokers/webull/index.js');
const { parseAsset } = await import('../src/assets.js');
const { LiveDesk } = await import('../src/live/liveDesk.js');
const { serviceById } = await import('../src/secrets/catalog.js');
const { assertBroker, assertVenue } = await import('../src/brokers/interface.js');
const secrets = await import('../src/secrets/index.js');
const { Trader, VENUE_CONFIRM } = await import('../src/trader.js');

const T0 = Date.parse('2026-12-07T15:00:00Z'); // Monday 10:00 in New York
const json = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** In-memory Webull: checks every request's signature with the documented algorithm. */
class FakeWebull {
  constructor() {
    this.calls = [];
    this.orders = new Map();
    this.positions = [];
    this.cash = 1000;
    this.autoFill = true;
    this.fillPrice = 100;
    this.badSignatures = 0;
  }

  fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const h = opts.headers;
    const query = Object.fromEntries(u.searchParams);
    const secret = u.hostname === wb.HOSTS.test ? process.env.WEBULL_APP_SECRET : process.env.WEBULL_LIVE_APP_SECRET;
    const expect = wb.signRequest({ path: u.pathname, query, bodyString: opts.body || '', appKey: h['x-app-key'], appSecret: secret, host: u.hostname, timestamp: h['x-timestamp'], nonce: h['x-signature-nonce'] });
    this.calls.push({ method: opts.method, host: u.hostname, path: u.pathname, query, body: opts.body ? JSON.parse(opts.body) : null, headers: h });
    if (h['x-signature'] !== expect || h['x-version'] !== 'v3' || 'x-app-secret' in h) { this.badSignatures++; return json({ error_code: 'INVALID_SIGNATURE', message: 'bad signature' }, 401); }
    const body = opts.body ? JSON.parse(opts.body) : null;
    switch (u.pathname) {
      case '/trading/instruments/stocks/profiles/list':
        return json({ data: query.symbols.split(',').filter(s => ['AAPL', 'SPY', 'HALT'].includes(s)).map(s => ({ symbol: s, name: `${s} Inc`, exchange_code: 'NAS', category: 'US_STOCK', status: s === 'HALT' ? 'NT' : 'OC', sub_category: s === 'SPY' ? 'ETF' : 'COMMON_STOCK', currency: 'USD' })) });
      case '/market-data/stocks/bars/list':
        return json({ result: body.symbols.map(s => ({ symbol: s, instrument_id: '1', result: Array.from({ length: body.count }, (_, i) => ({ time: new Date(T0 - (i + 1) * 300_000).toISOString().replace('Z', '+0000'), open: String(100 + i), high: String(101 + i), low: String(99 + i), close: String(100.5 + i), volume: '10' })) })) });
      case '/trading/accounts/list':
        return json([{ account_id: 'EVT1', account_class: 'EVENTS_CASH' }, { account_id: 'ACC1', account_class: 'INDIVIDUAL_CASH', account_type: 'CASH' }]);
      case '/trading/assets/balances/get':
        return json({ total_asset_currency: 'USD', total_cash_balance: String(this.cash), total_net_liquidation_value: String(this.cash + 900), account_currency_assets: [{ currency: 'USD', cash_balance: String(this.cash), buying_power: String(this.cash * 4) }] });
      case '/trading/assets/positions/list':
        return json(this.positions);
      case '/trading/orders/place': {
        const o = body.new_orders[0];
        const rec = { ...o, account_id: body.account_id, status: 'SUBMITTED', filled_quantity: '0', total_quantity: o.quantity };
        if (this.autoFill && o.order_type === 'MARKET') Object.assign(rec, { status: 'FILLED', filled_quantity: o.quantity, filled_price: String(this.fillPrice), commission: { actual_commission: '0' }, fees: [{ type: 'SEC', actual_value: '0.03' }] });
        this.orders.set(o.client_order_id, rec);
        return json({ client_order_id: o.client_order_id, order_id: `W${this.orders.size}` });
      }
      case '/trading/orders/get': {
        const o = this.orders.get(query.client_order_id);
        return json(o ? { client_order_id: query.client_order_id, orders: [o] } : { orders: [] });
      }
      case '/trading/orders/cancel': {
        const o = this.orders.get(body.client_order_id);
        if (o) o.status = 'CANCELLED';
        return json({ client_order_id: body.client_order_id });
      }
      case '/trading/orders/open-orders/list':
        return json({ data: [{ orders: [...this.orders.values()].filter(o => o.status === 'SUBMITTED') }] });
      case '/auth/tokens/create':
        return json({ token: 'ccb071f764864b65a1fb48484e940a56', expires_at: T0 + 9e8, status: 'PENDING' });
      case '/auth/tokens/check':
        return json({ token: body.token, expires_at: T0 + 9e8, status: 'NORMAL' });
      default:
        return json({ error_code: 'NOT_FOUND', message: u.pathname }, 404);
    }
  };
}

function setup() {
  const fake = new FakeWebull();
  process.env.WEBULL_APP_KEY = 'test-app-key-1234';
  process.env.WEBULL_APP_SECRET = 'test-app-secret-5678';
  let now = T0;
  const v = new wb.WebullVenue({ fetchFn: fake.fetch, now: () => now, wait: async (ms) => { now += ms; } });
  return { fake, v, setNow: (t) => { now = t; } };
}

test('signature: Webull\'s worked example gives the documented result', () => {
  const sig = wb.signRequest({
    path: '/trade/place_order',
    query: { a1: 'webull', a2: '123', a3: 'xxx', q1: 'yyy' },
    bodyString: '{"k1":123,"k2":"this is the api request body","k3":true,"k4":{"foo":[1,2]}}',
    appKey: '776da210ab4a452795d74e726ebd74b6',
    appSecret: '0f50a2e853334a9aae1a783bee120c1f',
    host: 'api.webull.com',
    timestamp: '2022-01-04T03:55:31Z',
    nonce: '48ef5afed43d4d91ae514aaeafbc29ba',
  });
  assert.equal(sig, 'WmKFpDtQMSUhCYjmgA66EX5dQo+pS4qOwu3Kl0tb6KU=');
});

test('ids, hosts, US session hours', () => {
  assert.deepEqual(wb.parseWebull('aapl'), { symbol: 'AAPL', exchange: null, currency: 'USD', key: 'AAPL', wholeShares: true });
  assert.equal(wb.parseWebull('BRK.B').symbol, 'BRK.B');
  for (const bad of ['', '1ABC', 'AAPL:xnas', 'TOOLONGSYMBOL']) assert.throws(() => wb.parseWebull(bad), /webull:AAPL/);
  assert.equal(parseAsset('webull:AAPL').currency, 'USD');

  assert.equal(wb.hostFor('test'), 'api.sandbox.webull.com');
  assert.equal(wb.hostFor('live'), 'api.webull.com');
  process.env.WEBULL_HOST = 'evil.example.com';
  assert.throws(() => wb.hostFor('live'), /WEBULL_HOST/);
  delete process.env.WEBULL_HOST;

  assert.deepEqual(wb.usSession(T0), { isOpen: true, nextOpen: null });
  assert.deepEqual(wb.usSession(Date.parse('2026-12-07T14:29:00Z')), { isOpen: false, nextOpen: Date.parse('2026-12-07T14:30:00Z') });
  assert.deepEqual(wb.usSession(Date.parse('2026-12-11T21:00:00Z')), { isOpen: false, nextOpen: Date.parse('2026-12-14T14:30:00Z') }); // Friday evening -> Monday
  assert.equal(wb.usSession(Date.parse('2026-07-06T13:35:00Z')).isOpen, true); // summer time: 9:35 in New York
});

test('market data: signed requests, ETF category, candles cached, exact-ticker search', async () => {
  const { fake, v } = setup();
  const spy = parseAsset('webull:SPY');
  const c = await v.candles(spy, '5m', { limit: 30 });
  assert.equal(c.length, 30);
  assert.ok(c[0].timestamp < c[29].timestamp);
  const bars = fake.calls.find(x => x.path === '/market-data/stocks/bars/list');
  assert.deepEqual([bars.host, bars.body.category, bars.body.timespan, bars.body.count, bars.body.trading_sessions], ['api.sandbox.webull.com', 'US_ETF', 'M5', 30, 'RTH']);
  await v.candles(spy, '5m', { limit: 30 });
  assert.equal(fake.calls.filter(x => x.path === '/market-data/stocks/bars/list').length, 1);
  assert.equal(fake.badSignatures, 0);
  assert.ok(fake.calls.every(x => !JSON.stringify(x.headers).includes('test-app-secret')));

  const found = await v.search('aapl, halt nope');
  assert.deepEqual(found.map(r => r.spec), ['webull:AAPL']);
  await assert.rejects(() => v.instrument(parseAsset('webull:NOPE')), /does not know NOPE/);
  assert.deepEqual(await v.clock(), { isOpen: true, nextOpen: null });
});

test('broker: cash account only, whole shares, market and stop orders, fees from Webull', async () => {
  const { fake, v } = setup();
  const b = assertBroker(new wb.WebullBroker({ venue: v, sandbox: true, wait: async () => {} }));
  assertVenue(v);
  await b.check();
  assert.equal(b.account, 'ACC1'); // the events account is skipped
  assert.equal(await b.freeCash('AAPL'), 1000); // cash, not 4x buying power
  const fill = await b.buy('AAPL', 500, 100);
  assert.equal(fill.qty, 4);
  assert.equal(fill.fee, 0.03);
  const placed = fake.orders.get(fill.orderId);
  assert.equal(fill.orderId.length, 32);
  assert.deepEqual([placed.side, placed.order_type, placed.quantity, placed.time_in_force, placed.support_trading_session, placed.entrust_type, placed.combo_type, placed.market], ['BUY', 'MARKET', '4', 'DAY', 'CORE', 'QTY', 'NORMAL', 'US']);

  const stop = await b.placeStop('AAPL', 4, 94.987);
  const so = fake.orders.get(stop.orderId);
  assert.deepEqual([so.order_type, so.stop_price, so.time_in_force, so.side], ['STOP_LOSS', '94.98', 'GTC', 'SELL']);
  assert.deepEqual((await b.openOrders()).map(o => [o.type, o.stop]), [['STOP_LOSS', 94.98]]);
  await b.cancel('AAPL', stop.orderId);
  assert.equal((await b.order('AAPL', stop.orderId)).status, 'canceled');

  fake.positions = [{ symbol: 'AAPL', quantity: '4', instrument_type: 'EQUITY', cost_price: '100', currency: 'USD' }, { symbol: 'AAPL', quantity: '1', instrument_type: 'OPTION' }];
  assert.equal(await b.held('AAPL'), 4);
  assert.deepEqual(await b.cash(), { currency: 'USD', available: 1000, total: 1900 });
  await assert.rejects(() => b.buy('HALT', 500, 10), /does not allow buying HALT/);
  fake.autoFill = false;
  const slow = new wb.WebullBroker({ venue: v, sandbox: true, wait: async () => {}, fillWaitMs: -1 });
  await assert.rejects(() => slow.sell('AAPL', 4), /did not fill in time and was cancelled/);
  assert.equal(fake.badSignatures, 0);
});

test('LiveDesk rules apply to Webull; real money needs its own typed text', async () => {
  const { v } = setup();
  const b = new wb.WebullBroker({ venue: v, sandbox: true, wait: async () => {} });
  const d = new LiveDesk({ opts: { enabled: true, sandbox: true, maxOrder: 300, maxDailyLoss: 25, maxPositions: 1 }, brokerFor: () => b });
  const aapl = parseAsset('webull:AAPL');
  assert.throws(() => d.setLive(aapl, true), /Webull is set to paper/);
  d.setVenueLive('webull', true);
  d.setLive(aapl, true);
  const pos = await d.buy(aapl, 100, { wantCost: 10_000, stopLossPct: 0.05 });
  assert.equal(pos.qty, 2);
  assert.ok(pos.stopOrderId);

  assert.equal(VENUE_CONFIRM.webull, undefined);
  assert.equal(Trader.prototype.venueConfirmText.call({}, 'webull'), 'WEBULL REAL MONEY');
  assert.equal(Trader.prototype.venueConfirmText.call({}, 'saxo'), 'saxo');

  const real = new LiveDesk({ opts: { enabled: true, sandbox: false, maxOrder: 50, maxDailyLoss: 25, maxPositions: 1 } });
  assert.match(real.venueBlockedReason('webull'), /WEBULL_LIVE_APP_KEY/);
  const rb = new wb.WebullBroker({ venue: v, sandbox: false, wait: async () => {} });
  await assert.rejects(() => rb.check(), /WEBULL_LIVE_ACCOUNT_ID/);
});

test('2FA token: created, saved encrypted, sent as x-access-token, status in the test; card has the warning', async () => {
  const { fake, v } = setup();
  secrets.resetSecretsForTests();
  secrets.initSecrets({ demo: true });
  const r = await v.createToken('test');
  assert.match(r.detail, /Approve it in the Webull app within 5 minutes/);
  assert.equal(secrets.getStore().get('WEBULL_ACCESS_TOKEN'), 'ccb071f764864b65a1fb48484e940a56');
  assert.equal(secrets.sourceOf('WEBULL_ACCESS_TOKEN'), 'saved');
  const t = await v.test();
  assert.equal(t.ok, true);
  assert.match(t.detail, /Test \(sandbox\): 2 accounts\. 2FA token: normal\./);
  assert.equal(fake.calls.at(-1).headers['x-access-token'], 'ccb071f764864b65a1fb48484e940a56');
  secrets.resetSecretsForTests();

  const card = serviceById('webull');
  assert.match(card.warning, /European service was not verified/);
  assert.deepEqual(card.actions().map(a => a.id), ['token-test', 'token-live']);
  assert.ok(card.fields.every(f => !/LIVE_TRADING/.test(f.env)));
  assert.ok(card.fields.find(f => f.env === 'WEBULL_APP_SECRET').secret);
  assert.ok(card.fields.find(f => f.env === 'WEBULL_LIVE_ACCESS_TOKEN').secret);
  for (const k of NAMES) delete process.env[k];
});
