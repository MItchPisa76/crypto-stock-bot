import { test } from 'node:test';
import assert from 'node:assert/strict';
import register from '../index.js';

// register() with a fake api: the routes it adds, called with fake requests
let profiles = null; // a stand-in for the strategy-profiles plugin's bus listener, or null = that plugin is off
function load() {
  const routes = {};
  const status = {};
  let onTrader;
  const emitted = [];
  const api = {
    emit: (event, data) => { emitted.push(event); if (event === 'strategy-profile' && profiles) profiles(data); },
    config: { demo: true }, logger: { info() {} },
    route: (method, path, handler, opts = {}) => { routes[`${method.toUpperCase()} ${path}`] = { handler, opts }; },
    status: (k, f) => { status[k] = f; },
    onTrader: (f) => { onTrader = f; },
  };
  register(api);
  return { routes, status, ready: (handle) => onTrader(handle) };
}

const call = (route, { headers = {}, query = {}, body, params = {} } = {}) => new Promise((resolve) => {
  const res = { code: 200, status(c) { this.code = c; return this; }, set() {}, json(b) { resolve({ code: this.code, body: b }); return this; }, headersSent: false };
  route.handler({ headers, query, body, params, ip: '1.1.1.1' }, res);
});

test('the AI routes need the key; the backtest POST takes no dashboard token (it has its own key)', async () => {
  const { routes, status, ready } = load();
  assert.deepEqual(Object.keys(routes).sort(), ['GET /ai-key', 'GET /ai/account', 'GET /ai/backtest/:id', 'GET /ai/openapi', 'GET /ai/profile', 'GET /ai/strategies', 'GET /ai/trades', 'POST /ai-key/create', 'POST /ai-key/delete', 'POST /ai/backtest', 'POST /ai/profile']);
  assert.equal(routes['POST /ai/backtest'].opts.token, false);
  assert.equal(routes['POST /ai-key/create'].opts.token, undefined); // the dashboard token, as every plugin write
  assert.equal((await call(routes['GET /ai/account'])).code, 401);
  const made = await call(routes['POST /ai-key/create']);
  assert.match(made.body.key, /^bot\./);
  assert.equal(made.body.memoryOnly, true); // demo: memory only
  assert.equal(status.aiResearch().hasKey, true);
  const auth = { authorization: `Bearer ${made.body.key}` };
  assert.equal((await call(routes['GET /ai/account'], { headers: auth })).code, 503); // the trader is not ready yet
  ready({ paperAccount: () => ({ trades: [] }) });
  const trades = await call(routes['GET /ai/trades'], { headers: auth });
  assert.deepEqual(trades.body, { total: 0, trades: [] });
  const missing = await call(routes['GET /ai/backtest/:id'], { headers: auth, params: { id: 'nope' } });
  assert.equal(missing.code, 404);
  const spec = await call(routes['GET /ai/openapi'], { query: { server: 'https://b.com' } });
  assert.equal(spec.body.servers[0].url, 'https://b.com'); // no key needed: no data in it
  await call(routes['POST /ai-key/delete']);
  assert.equal((await call(routes['GET /ai/trades'], { headers: auth })).code, 401);
});

test('the AI profile: needs strategy-profiles, starts from the running setup, never the profile in use', async () => {
  const { routes, ready } = load();
  const key = (await call(routes['POST /ai-key/create'])).body.key;
  const auth = { authorization: `Bearer ${key}` };
  const BTC = 'binance:BTC/USDT';
  ready({
    assets: () => [{ id: BTC, type: 'crypto', symbol: 'BTC/USDT' }],
    strategySetup: () => ({ strategies: { [BTC]: 'crossover' }, strategyOptions: { defaults: {}, assets: {} } }),
  });
  profiles = null;
  const off = await call(routes['GET /ai/profile'], { headers: auth });
  assert.equal(off.code, 409);
  assert.match(off.body.message, /strategy-profiles/);

  let stored = null;
  let inUse = false;
  profiles = (req) => {
    if (req.action === 'put') stored = req.setup;
    req.reply({ name: req.name, exists: !!stored, inUse, setup: stored });
  };
  const saved = await call(routes['POST /ai/profile'], { headers: auth, body: { changes: { assets: { [BTC]: { values: { fastPeriod: 12 } } } } } });
  assert.equal(saved.code, 200, saved.body.message);
  assert.deepEqual(stored, { strategies: { [BTC]: 'crossover' }, strategyOptions: { defaults: {}, assets: { [BTC]: { crossover: { fastPeriod: 12 } } } } });
  assert.deepEqual(saved.body.assets[0], { id: BTC, strategy: 'crossover', ownValues: { fastPeriod: 12 } });
  const bad = await call(routes['POST /ai/profile'], { headers: auth, body: { changes: { assets: { [BTC]: { values: { nope: 1 } } } } } });
  assert.equal(bad.code, 400);
  inUse = true;
  const busy = await call(routes['POST /ai/profile'], { headers: auth, body: { changes: {} } });
  assert.match(busy.body.message, /in use/);
  assert.equal((await call(routes['POST /ai/profile'], { body: {} })).code, 401); // the key is needed here too
  profiles = null;
});
