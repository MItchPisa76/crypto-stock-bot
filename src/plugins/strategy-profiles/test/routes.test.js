// The plugin's routes with a demo trader: a switch puts the other profile's strategies and options in place
// through the core (trader.applyStrategySetup) and keeps the old ones; the account is not touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-strategy-profiles-${process.pid}.json`);

const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');
const { traderHandle } = await import('../../../core/traderHandle.js');
const { getStrategyOverride } = await import('../../../settings.js');
const { savedDefaults } = await import('../../../strategy/userOptions.js');
const { default: register } = await import('../index.js');

const BTC = 'binance:BTC/USDT';
const SOL = 'kraken:SOL/USD';

// a small stand-in for the plugin api: keeps what the plugin registers
function load() {
  const got = { routes: {}, status: {}, saved: null, onTrader: null, listeners: {} };
  register({
    on: (event, f) => { got.listeners[event] = f; },
    logger: { info() {} },
    onTrader: (f) => { got.onTrader = f; },
    saved: (key, v) => { got.saved = v; },
    status: (key, f) => { got.status[key] = f; },
    panel() {},
    route: (method, p, handler) => { got.routes[`${method} ${p}`] = handler; },
  });
  got.call = async (p, body) => {
    let out; let code = 200;
    const res = { json: (v) => { out = v; }, status: (c) => { code = c; return { json: (v) => { out = v; } }; } };
    await got.routes[p]({ body: body ?? {} }, res);
    return { code, out };
  };
  got.ask = (req) => { let out = null; got.listeners['strategy-profile']({ ...req, reply: (a) => { out = a; } }); return out; };
  return got;
}

test('before the trader is ready: 503', async () => {
  const p = load();
  assert.equal((await p.call('get /strategy-profiles')).code, 503);
});

test('create, switch and back: each profile keeps its strategies and options', async (ctx) => {
  const t = new Trader({ assets: parseAssets([BTC, SOL]), demo: true });
  await t.start();
  ctx.after(async () => { await t.applyStrategySetup({}); t.stop(); });
  const p = load();
  p.onTrader(traderHandle(t));
  const cash = t.executor.cash;

  await t.setStrategy(BTC, 'dip');
  await t.setStrategyOptions({ strategy: 'dip', values: { ...savedDefaults('dip'), signalExit: 'ignore' } });
  const mainSetup = t.strategySetup();

  let r = await p.call('post /strategy-profiles/create', { name: 'Plain', from: 'defaults' });
  assert.equal(r.code, 200);
  assert.deepEqual(r.out.profiles.map((x) => [x.name, x.active]), [['Main', true], ['Plain', false]]);
  assert.equal(r.out.profiles[0].summary.assets, 1);
  assert.equal(getStrategyOverride(BTC), 'dip', 'creating does not switch');

  r = await p.call('post /strategy-profiles/switch', { name: 'plain' });
  assert.equal(r.code, 200, r.out.message);
  assert.equal(r.out.active, 'Plain');
  assert.equal(getStrategyOverride(BTC), null, 'Plain = every asset on its configured strategy');
  assert.deepEqual(t.strategySetup(), { strategies: {}, strategyOptions: { defaults: {}, assets: {} } });
  assert.equal(t.getStatus(BTC).symbols.find((s) => s.symbol === BTC).strategy.name, 'crossover');
  assert.equal(t.executor.cash, cash, 'the account stays the same');
  assert.deepEqual(p.status.strategyProfiles(), { active: 'Plain', names: ['Main', 'Plain'] });

  await t.setStrategy(SOL, 'breakout'); // a change goes to the profile in use

  r = await p.call('post /strategy-profiles/switch', { name: 'Main' });
  assert.equal(r.code, 200, r.out.message);
  assert.deepEqual(t.strategySetup(), mainSetup);
  assert.deepEqual(p.saved.get().profiles.Plain.strategies, { [SOL]: 'breakout' });

  // the saved value comes back in a new start
  const again = load();
  again.saved.set(JSON.parse(JSON.stringify(p.saved.get())));
  again.onTrader(traderHandle(t));
  assert.equal((await again.call('get /strategy-profiles')).out.active, 'Main');
});

test('refusals: unknown profile, delete the one in use, bad names', async (ctx) => {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true });
  ctx.after(() => t.stop());
  const p = load();
  p.onTrader(traderHandle(t));
  assert.equal((await p.call('post /strategy-profiles/switch', { name: 'Nope' })).code, 400);
  assert.match((await p.call('post /strategy-profiles/delete', { name: 'Main' })).out.message, /in use/);
  assert.equal((await p.call('post /strategy-profiles/create', { name: '  ' })).code, 400);
  assert.equal((await p.call('post /strategy-profiles/switch', { name: 'Main' })).code, 200, 'the one in use: nothing to do');
  const r = await p.call('post /strategy-profiles/rename', { name: 'Main', to: 'Home' });
  assert.equal(r.out.active, 'Home');
});

test('bus requests (ai-research): read and fill one named profile, never the one in use, never a switch', async (ctx) => {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true });
  ctx.after(() => t.stop());
  const p = load();
  assert.match(p.ask({ action: 'get', name: 'AI tests' }).error, /starting/);
  p.onTrader(traderHandle(t));
  assert.deepEqual(p.ask({ action: 'get', name: 'AI tests' }), { name: 'AI tests', exists: false, inUse: false, setup: null });
  const setup = { strategies: { [BTC]: 'dip' }, strategyOptions: { defaults: {}, assets: {} } };
  const put = p.ask({ action: 'put', name: 'AI tests', setup });
  assert.deepEqual(put, { name: 'AI tests', exists: true, inUse: false, setup });
  assert.equal(getStrategyOverride(BTC), null, 'the running setup is not touched');
  assert.equal(p.status.strategyProfiles().active, 'Main');
  assert.equal(p.ask({ action: 'put', name: 'ai tests', setup: { strategies: {} } }).setup.strategies[BTC], undefined, 'replaced, found by name');
  const inUse = p.ask({ action: 'put', name: 'Main', setup });
  assert.match(inUse.error, /in use/);
  assert.equal(p.ask({ action: 'get', name: 'Main' }).inUse, true);
  assert.match(p.ask({ action: 'switch', name: 'AI tests' }).error, /Unknown profile action/);
});
