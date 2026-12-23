import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-saxo-${process.pid}.json`);
for (const k of ['SAXO_APP_KEY', 'SAXO_APP_SECRET', 'SAXO_LIVE_APP_KEY', 'SAXO_LIVE_APP_SECRET', 'SAXO_ACCOUNT_ID', 'SAXO_LIVE_ACCOUNT_ID', 'SAXO_COMMISSION_PCT', 'SAXO_COMMISSION_MIN', 'SAXO_FX_FEE_PCT']) delete process.env[k];

const sx = await import('../src/brokers/saxo/index.js');
const { SaxoAuth, TOKEN_NAME } = await import('../src/brokers/saxo/auth.js');
const { SecretStore } = await import('../src/secrets/store.js');
const { redact } = await import('../src/secrets/redact.js');
const { parseAsset } = await import('../src/assets.js');
const { LiveDesk } = await import('../src/live/liveDesk.js');
const { serviceById } = await import('../src/secrets/catalog.js');
const { assertBroker, assertVenue } = await import('../src/brokers/interface.js');
const { validateValue } = await import('../src/secrets/index.js');

const T0 = Date.parse('2026-12-07T10:00:00Z');
const json = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

/** In-memory Saxo: the endpoints the adapter uses, answers shaped like the reference docs' examples. */
class FakeSaxo {
  constructor() {
    this.calls = [];
    this.tokenN = 0;
    this.orders = new Map(); // id -> { ...body, Status }
    this.log = new Map(); // id -> last activity
    this.positions = [];
    this.cash = 10_000;
    this.nextId = 5000;
    this.autoFill = true;
    this.fillPrice = 100;
    this.limitOnce = null;
    this.instruments = [
      { AssetType: 'Stock', Identifier: 211, Symbol: 'AAPL:xnas', CurrencyCode: 'USD', Description: 'Apple Inc.', ExchangeId: 'NASDAQ' },
      { AssetType: 'Stock', Identifier: 2047, Symbol: 'SAP:xetr', CurrencyCode: 'EUR', Description: 'SAP SE', ExchangeId: 'FSE' },
      { AssetType: 'Stock', Identifier: 9999, Symbol: 'SAP:xnys', CurrencyCode: 'USD', Description: 'SAP SE ADR', ExchangeId: 'NYSE' },
      { AssetType: 'FxSpot', Identifier: 21, Symbol: 'EURUSD', CurrencyCode: 'USD', Description: 'Euro/US Dollar' },
    ];
  }

  fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const method = opts.method || 'GET';
    this.calls.push({ method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: opts.body, headers: opts.headers });
    if (u.hostname.endsWith('logonvalidation.net')) {
      const form = new URLSearchParams(opts.body);
      if (form.get('grant_type') === 'refresh_token' && form.get('refresh_token') === 'dead') return json({ error: 'invalid_grant' }, 400);
      this.tokenN++;
      return json({ access_token: `access-token-${this.tokenN}-xyz`, expires_in: 1200, token_type: 'Bearer', refresh_token: `refresh-token-${this.tokenN}-xyz`, refresh_token_expires_in: 2400 });
    }
    if (this.limitOnce) { const h = this.limitOnce; this.limitOnce = null; return json({ Message: 'slow down' }, 429, h); }
    const p = u.pathname.replace(/^\/(sim\/)?openapi/, '');
    const q = u.searchParams;
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (p === '/ref/v1/instruments') {
      const kw = q.get('Keywords').toUpperCase();
      return json({ Data: this.instruments.filter(i => i.AssetType === q.get('AssetTypes') && i.Symbol.toUpperCase().includes(kw)) });
    }
    if (p.startsWith('/ref/v1/instruments/details/')) return json({ TickSize: 0.05, AmountDecimals: 0 });
    if (p.startsWith('/ref/v1/instruments/tradingschedule/')) {
      return json({ Sessions: [
        { StartTime: '2026-12-07T08:00:00Z', EndTime: '2026-12-07T16:30:00Z', State: 'AutomatedTrading' },
        { StartTime: '2026-12-07T16:30:00Z', EndTime: '2026-12-08T08:00:00Z', State: 'Closed' },
        { StartTime: '2026-12-08T08:00:00Z', EndTime: '2026-12-08T16:30:00Z', State: 'AutomatedTrading' },
      ], TimeZone: 3 });
    }
    if (p === '/chart/v3/charts') {
      const n = Number(q.get('Count'));
      const step = Number(q.get('Horizon')) * 60_000;
      return json({ ChartInfo: { DelayedByMinutes: 15, Horizon: Number(q.get('Horizon')) }, Data: Array.from({ length: n }, (_, i) => ({ Time: new Date(T0 - (n - i) * step).toISOString(), Open: 100 + i, High: 101 + i, Low: 99 + i, Close: 100.5 + i, Volume: 1000 })) });
    }
    if (p === '/trade/v1/infoprices/list') return json({ Data: [{ Uic: Number(q.get('Uics')), Quote: { Bid: 100, Ask: 100.2, DelayedByMinutes: 15 } }] });
    if (p === '/trade/v1/infoprices') return json({ Uic: Number(q.get('Uic')), Quote: { Bid: 1.0848, Ask: 1.0852, Mid: 1.085, DelayedByMinutes: 0 } });
    if (p === '/port/v1/accounts/me') return json({ Data: [{ AccountKey: 'LZTc7DdejXODf-WSl2aCyQ==', AccountId: '1234567INET', ClientKey: '7m4I|vtYLUnEGg77o9uQhw==', Currency: 'EUR' }] });
    if (p === '/port/v1/balances/me') return json({ CashAvailableForTrading: this.cash, CashBalance: this.cash, Currency: 'EUR', TotalValue: this.cash + 500 });
    if (p === '/port/v1/positions/me') return json({ Data: this.positions });
    if (p === '/port/v1/orders/me') return json({ Data: [...this.orders.values()].filter(o => o.Status === 'Working').map(o => ({ OrderId: o.id, AccountKey: o.AccountKey, Amount: o.Amount, BuySell: o.BuySell, Uic: o.Uic, OpenOrderType: o.OrderType, Price: o.OrderPrice, Status: 'Working' })) });
    if (p === '/cs/v1/audit/orderactivities') { const e = this.log.get(q.get('OrderId')); return json({ Data: e ? [e] : [] }); }
    if (p === '/trade/v2/orders/precheck') {
      const ccy = body.Uic === 211 ? 'USD' : 'EUR';
      return json({ PreCheckResult: 'Ok', Cost: { Commission: 3, ExchangeFee: 0 }, EstimatedCashRequired: body.Amount * this.fillPrice, EstimatedCashRequiredCurrency: ccy, InstrumentToAccountConversionRate: ccy === 'USD' ? 0.92 : 1 });
    }
    if (p === '/trade/v2/orders' && method === 'POST') {
      const id = String(this.nextId++);
      const o = { ...body, id, Status: 'Working' };
      this.orders.set(id, o);
      if (this.autoFill && body.OrderType === 'Market') {
        o.Status = 'Done';
        this.log.set(id, { OrderId: id, Status: 'FinalFill', Amount: body.Amount, FilledAmount: body.Amount, AveragePrice: this.fillPrice, Uic: body.Uic });
      }
      return json({ OrderId: id });
    }
    const del = /^\/trade\/v2\/orders\/(\d+)$/.exec(p);
    if (del && method === 'DELETE') {
      const o = this.orders.get(del[1]);
      if (o) { o.Status = 'Cancelled'; this.log.set(del[1], { OrderId: del[1], Status: 'Cancelled', Amount: o.Amount, FilledAmount: 0 }); }
      return json({ Orders: [{ OrderId: del[1] }] });
    }
    return json({ Message: `no route ${method} ${p}` }, 404);
  };
}

function setup({ loggedIn = ['sim'] } = {}) {
  const fake = new FakeSaxo();
  const store = new SecretStore({ file: null });
  store.create('test-password-123');
  let now = T0;
  const clock = { get: () => now, set: (t) => { now = t; } };
  process.env.SAXO_APP_KEY = 'sim-app-key-123456';
  process.env.SAXO_APP_SECRET = 'sim-app-secret-123456';
  const auth = new SaxoAuth({ store: () => store, fetchFn: fake.fetch, now: clock.get, redirectUri: () => 'http://localhost:3000/api/oauth/saxo/callback' });
  for (const e of loggedIn) store.set(TOKEN_NAME[e], JSON.stringify({ access_token: `${e}-access-0123456789`, refresh_token: `${e}-refresh-0123456789`, expires_at: T0 + 1_200_000, refresh_expires_at: T0 + 2_400_000 }));
  sx.saxo.auth = auth; // the registered venue (LiveDesk looks it up) sees the same logins
  const v = new sx.SaxoVenue({ auth, fetchFn: fake.fetch, now: clock.get, wait: async (ms) => { now += ms; } });
  return { fake, store, auth, v, clock };
}

test('quotes: bid and ask for the spread, with how late they are', async () => {
  const { v } = setup();
  const sap = parseAsset('saxo:SAP:xetr');
  assert.deepEqual([...await v.quotes([sap])], [[sap.id, { bid: 100, ask: 100.2, delayed: 15 }]]);
});

test('ids: symbol:exchange as Saxo writes it', () => {
  assert.deepEqual(sx.parseSaxo('aapl:XNAS'), { symbol: 'AAPL', exchange: 'xnas', currency: null, key: 'AAPL:xnas', wholeShares: true });
  assert.equal(sx.parseSaxo('NOVO_B:xcse').key, 'NOVO_B:xcse');
  for (const bad of ['AAPL', 'AAPL:', ':xnas', 'AA PL:xnas', 'AAPL:x', 'AAPL:xnas:extra']) assert.throws(() => sx.parseSaxo(bad), /Saxo ids look like/);
  const a = parseAsset('saxo:SAP:xetr');
  assert.equal(a.venue, 'saxo');
  assert.equal(a.wholeShares, true);
  assert.ok('currency' in a);
});

test('login: authorize address with a random state, code exchange, tokens only in the encrypted store', async () => {
  const { fake, store, auth } = setup({ loggedIn: [] });
  const url = new URL(auth.loginUrl('sim'));
  assert.equal(url.origin + url.pathname, 'https://sim.logonvalidation.net/authorize');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('client_id'), 'sim-app-key-123456');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost:3000/api/oauth/saxo/callback');
  const state = url.searchParams.get('state');
  assert.ok(state.length >= 32);
  assert.notEqual(new URL(auth.loginUrl('sim')).searchParams.get('state'), state);

  await assert.rejects(() => auth.callback({ code: 'abcd1234', state: 'made-up' }), /unknown or expired/);
  assert.equal(await auth.callback({ code: 'abcd1234', state }), 'sim');
  await assert.rejects(() => auth.callback({ code: 'abcd1234', state }), /unknown or expired/); // one use only
  const call = fake.calls.find(c => c.path === '/token');
  assert.equal(call.headers.Authorization, `Basic ${Buffer.from('sim-app-key-123456:sim-app-secret-123456').toString('base64')}`);
  assert.match(call.body, /grant_type=authorization_code&code=abcd1234&redirect_uri=/);
  const saved = JSON.parse(store.get(TOKEN_NAME.sim));
  assert.equal(saved.access_token, 'access-token-1-xyz');
  assert.equal(redact('token access-token-1-xyz and refresh-token-1-xyz'), 'token [hidden] and [hidden]');
  const st = auth.status();
  assert.equal(st.sim.loggedIn, true);
  assert.equal(st.live.loggedIn, false);
  assert.ok(!JSON.stringify(st).includes('token-1'));
});

test('login refused without app keys or with locked secrets', () => {
  const { auth } = setup({ loggedIn: [] });
  assert.throws(() => auth.loginUrl('live'), /Add SAXO_LIVE_APP_KEY and SAXO_LIVE_APP_SECRET/);
  // real-money (live) tokens stay behind the master password; simulation tokens no longer need it
  process.env.SAXO_LIVE_APP_KEY = 'live-app-key-123456';
  process.env.SAXO_LIVE_APP_SECRET = 'live-app-secret-123456';
  const locked = new SaxoAuth({ store: () => ({ unlocked: false }) });
  try {
    assert.throws(() => locked.loginUrl('live'), /master password/);
  } finally { delete process.env.SAXO_LIVE_APP_KEY; delete process.env.SAXO_LIVE_APP_SECRET; }
  assert.throws(() => auth.loginUrl('paper'), /Unknown Saxo environment/);
});

test('tokens: refreshed 60 s before expiry, one refresh at a time; a refused refresh asks for a new login', async () => {
  const { fake, auth, clock, store } = setup();
  assert.equal(await auth.accessToken('sim'), 'sim-access-0123456789');
  clock.set(T0 + 1_150_000); // 50 s left
  const [a, b] = await Promise.all([auth.accessToken('sim'), auth.accessToken('sim')]);
  assert.equal(a, 'access-token-1-xyz');
  assert.equal(b, a);
  assert.equal(fake.calls.filter(c => c.path === '/token').length, 1);
  assert.match(fake.calls.find(c => c.path === '/token').body, /grant_type=refresh_token&refresh_token=sim-refresh-0123456789/);

  store.set(TOKEN_NAME.sim, JSON.stringify({ access_token: 'old-access-0123', refresh_token: 'dead', expires_at: 0, refresh_expires_at: T0 + 9e9 }));
  auth.cache = {};
  await assert.rejects(() => auth.accessToken('sim'), /log in to Saxo SIM again/);
  assert.equal(store.get(TOKEN_NAME.sim), undefined);
  await assert.rejects(() => auth.accessToken('sim'), /Not logged in to Saxo SIM/);
});

test('market data: instrument lookup, chart v3 candles (cached), trading schedule, search', async () => {
  const { fake, v, clock } = setup();
  const sap = parseAsset('saxo:SAP:xetr');
  await v.auth.accessToken('sim');
  assert.deepEqual(await v.instrument(sap), { currency: 'EUR', name: 'SAP SE', exchange: 'FSE', uic: 2047 });
  await assert.rejects(() => v.instrument(parseAsset('saxo:SAP:xams')), /does not know SAP:xams/);

  const c = await v.candles(sap, '5m', { limit: 50 });
  assert.equal(c.length, 50);
  assert.equal(c.at(-1).close, 149.5);
  const chart = fake.calls.find(x => x.path.endsWith('/chart/v3/charts'));
  assert.deepEqual([chart.query.Uic, chart.query.Horizon, chart.query.Count, chart.query.AssetType], ['2047', '5', '50', 'Stock']);
  assert.match(chart.headers.Authorization, /^Bearer sim-access/);
  await v.candles(sap, '5m', { limit: 50 });
  assert.equal(fake.calls.filter(x => x.path.endsWith('/chart/v3/charts')).length, 1); // cached
  await assert.rejects(() => v.candles(sap, '2m'), /candle sizes/);

  assert.deepEqual(await v.clock(sap), { isOpen: true, nextOpen: null });
  v.auth.cache.sim.refresh_expires_at = T0 + 86_400_000; // a login that is still valid in the evening
  clock.set(Date.parse('2026-12-07T18:00:00Z')); // the schedule is cached for 30 minutes: this is a new read
  assert.deepEqual(await v.clock(sap), { isOpen: false, nextOpen: Date.parse('2026-12-08T08:00:00Z') });

  const found = await v.search('sap');
  assert.deepEqual(found.map(r => [r.spec, r.currency]), [['saxo:SAP:xetr', 'EUR'], ['saxo:SAP:xnys', 'USD']]);
});

test('rate limits: a 429 pauses the service group and the GET is tried once more; 401 refreshes the token', async () => {
  const { fake, v, clock } = setup();
  fake.limitOnce = { 'X-RateLimit-RefDataMinute-Remaining': '0', 'X-RateLimit-RefDataMinute-Reset': '20' };
  const t = clock.get();
  await v.instrument(parseAsset('saxo:AAPL:xnas'));
  assert.ok(clock.get() - t >= 20_000); // waited for the reset
  const client = v.client('sim');
  let n = 0;
  const orig = fake.fetch;
  client.fetchFn = async (url, opts) => (n++ === 0 ? json({ ErrorCode: 'Unauthorized' }, 401) : orig(url, opts));
  const body = await client.get('/port/v1/accounts/me');
  assert.equal(body.Data.length, 1);
  assert.equal(fake.calls.filter(c => c.path === '/token').length, 1); // refreshed after the 401
});

test('fees and FX: estimates as settings, rate from the FX spot quote', async () => {
  const { v } = setup();
  assert.deepEqual(v.fees(), { pct: 0, commission: { pct: 0.0008, min: 2 }, fxPct: 0.0025, source: 'estimate' });
  process.env.SAXO_COMMISSION_PCT = '0.001';
  assert.equal(v.fees().commission.pct, 0.001);
  assert.equal(v.fees().source, 'config');
  delete process.env.SAXO_COMMISSION_PCT;
  assert.equal(await v.fxRate('EUR', 'USD'), 1.085);
  assert.equal(await v.fxRate('USD', 'EUR'), 1 / 1.085);
  assert.doesNotThrow(() => validateValue({ kind: 'decimal' }, '0.0025'));
  assert.throws(() => validateValue({ kind: 'decimal' }, '1e5'), /number such as/);
});

test('broker: account, cash in the instrument currency, precheck commission, market orders, stop GTC', async () => {
  const { fake, v } = setup();
  const b = assertBroker(new sx.SaxoBroker({ venue: v, sandbox: true, wait: async () => {} }));
  assertVenue(v);
  assert.equal(await b.check(), true);
  assert.equal(Math.round(await b.freeCash('AAPL:xnas')), Math.round(10_000 / 0.92)); // EUR cash, USD stock
  const fill = await b.buy('AAPL:xnas', 1000, 100);
  assert.deepEqual(fill, { orderId: '5000', qty: 9, price: 100, fee: 3 }); // 9 whole shares with 1% room
  const placed = fake.orders.get('5000');
  assert.deepEqual([placed.BuySell, placed.Amount, placed.OrderType, placed.OrderDuration.DurationType, placed.ManualOrder, placed.Uic], ['Buy', 9, 'Market', 'DayOrder', false, 211]);
  const post = fake.calls.find(c => c.method === 'POST' && c.path.endsWith('/trade/v2/orders'));
  assert.equal(post.headers['x-request-id'], placed.ExternalReference);
  assert.ok(placed.ExternalReference.length <= 50);

  const stop = await b.placeStop('AAPL:xnas', 9, 95.123);
  const so = fake.orders.get(stop.orderId);
  assert.deepEqual([so.OrderType, so.OrderPrice, so.OrderDuration.DurationType, so.BuySell], ['StopIfTraded', 95.1, 'GoodTillCancel', 'Sell']);
  assert.equal((await b.order('AAPL:xnas', stop.orderId)).status, 'open');
  assert.deepEqual((await b.openOrders()).map(o => [o.type, o.stop]), [['StopIfTraded', 95.1]]);
  await b.cancel('AAPL:xnas', stop.orderId);
  assert.equal((await b.order('AAPL:xnas', stop.orderId)).status, 'canceled');

  fake.positions = [{ NetPositionId: 'AAPL', PositionBase: { AccountKey: 'LZTc7DdejXODf-WSl2aCyQ==', Amount: 9, AssetType: 'Stock', OpenPrice: 100, Uic: 211, Status: 'Open' } }];
  assert.equal(await b.held('AAPL:xnas'), 9);
  assert.equal(await b.held('SAP:xetr'), 0);
  assert.deepEqual(await b.cash(), { currency: 'EUR', available: 10_000, total: 10_500 });
  await assert.rejects(() => b.buy('AAPL:xnas', 50, 100), /one share/);

  fake.autoFill = false;
  const slow = new sx.SaxoBroker({ venue: v, sandbox: true, wait: async () => {}, fillWaitMs: -1 });
  await assert.rejects(() => slow.sell('AAPL:xnas', 9), /did not fill in time and was cancelled/);
});

test('LiveDesk rules apply to Saxo: platform switch, cap, stop after the buy', async () => {
  const { v } = setup();
  const b = new sx.SaxoBroker({ venue: v, sandbox: true, wait: async () => {} });
  const d = new LiveDesk({ opts: { enabled: true, sandbox: true, maxOrder: 300, maxDailyLoss: 25, maxPositions: 1 }, brokerFor: () => b });
  const sap = parseAsset('saxo:SAP:xetr');
  assert.throws(() => d.setLive(sap, true), /Saxo is set to paper/);
  d.setVenueLive('saxo', true);
  d.setLive(sap, true);
  const pos = await d.buy(sap, 100, { wantCost: 10_000, stopLossPct: 0.05 });
  assert.equal(pos.qty, 2);
  assert.ok(pos.stopOrderId);
});

test('real money needs the live app, a live login and SAXO_LIVE_ACCOUNT_ID; the card has no LIVE_TRADING', async () => {
  const { v } = setup({ loggedIn: ['sim', 'live'] });
  assert.deepEqual(v.liveKeys(false).missing, ['SAXO_LIVE_APP_KEY', 'SAXO_LIVE_APP_SECRET']);
  assert.equal(v.liveKeys(true).ok, true);
  process.env.SAXO_LIVE_APP_KEY = 'live-app-key-123456';
  process.env.SAXO_LIVE_APP_SECRET = 'live-app-secret-123456';
  assert.equal(v.liveKeys(false).ok, true);
  const b = new sx.SaxoBroker({ venue: v, sandbox: false, wait: async () => {} });
  await assert.rejects(() => b.check(), /SAXO_LIVE_ACCOUNT_ID/);
  process.env.SAXO_LIVE_ACCOUNT_ID = '1234567INET';
  assert.equal(await b.check(), true);
  delete process.env.SAXO_LIVE_APP_KEY; delete process.env.SAXO_LIVE_APP_SECRET; delete process.env.SAXO_LIVE_ACCOUNT_ID;

  const card = serviceById('saxo');
  assert.equal(card.platform, 'saxo');
  assert.ok(card.fields.every(f => !/LIVE_TRADING|TOKENS/.test(f.env)));
  assert.ok(card.fields.find(f => f.env === 'SAXO_APP_SECRET').secret);
  assert.equal(typeof card.oauth, 'function');
});

test('login routes: token and origin on login, a one-time state on the callback, no token in the page or the API', async (t) => {
  const express = (await import('express')).default;
  const config = (await import('../src/config.js')).default;
  const secrets = await import('../src/secrets/index.js');
  const { secretsRouter } = await import('../src/secrets/routes.js');
  const { fake, auth } = setup({ loggedIn: [] });
  secrets.resetSecretsForTests();
  secrets.initSecrets({ demo: true }); // memory only
  auth.store = () => secrets.getStore();
  config.server.token = 'dash-token-123456';
  const app = express();
  app.use(express.json());
  const trader = { live: new LiveDesk({ opts: { enabled: false, sandbox: false, maxOrder: 50, maxDailyLoss: 25, maxPositions: 2 } }), setVenueLive() {} };
  app.use('/api', secretsRouter({ trader, testers: {}, host: '127.0.0.1', demo: false, allowedOrigins: ['http://localhost:3000'] }).router);
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(() => { srv.close(); secrets.resetSecretsForTests(); config.server.token = ''; });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

  assert.equal((await post('/api/oauth/saxo/login', { env: 'sim' })).status, 401);
  assert.equal((await post('/api/oauth/saxo/login', { env: 'sim' }, { 'X-Auth-Token': 'dash-token-123456', Origin: 'https://evil.example' })).status, 403);
  let r = await post('/api/oauth/saxo/login', { env: 'paper' }, { 'X-Auth-Token': 'dash-token-123456' });
  assert.match((await r.json()).message, /Unknown login/);
  r = await post('/api/oauth/saxo/login', { env: 'sim' }, { 'X-Auth-Token': 'dash-token-123456' });
  const { url } = await r.json();
  const state = new URL(url).searchParams.get('state');

  r = await fetch(`${base}/api/oauth/saxo/callback?code=abcd1234&state=wrong`);
  assert.equal(r.status, 400);
  assert.match(await r.text(), /unknown or expired/);
  r = await fetch(`${base}/api/oauth/saxo/callback?code=abcd1234&state=${state}`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Saxo SIM login is saved/);
  assert.ok(!html.includes('access-token'));
  assert.equal(fake.calls.filter(c => c.path === '/token').length, 1);

  r = await fetch(`${base}/api/secrets`, { headers: { 'X-Auth-Token': 'dash-token-123456' } });
  const text = await r.text();
  const card = JSON.parse(text).services.find(s => s.id === 'saxo');
  assert.equal(card.oauth.logins.sim.loggedIn, true);
  assert.ok(!text.includes('access-token') && !text.includes('refresh-token'));
  r = await post('/api/oauth/saxo/logout', { env: 'sim' }, { 'X-Auth-Token': 'dash-token-123456' });
  assert.equal(r.status, 200);
  assert.equal(auth.status().sim.loggedIn, false);
});
