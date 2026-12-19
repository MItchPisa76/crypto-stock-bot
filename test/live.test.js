import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-live-${process.pid}.json`);
process.env.LIVE_BINANCE_API_KEY = 'k';
process.env.LIVE_BINANCE_SECRET = 's';
delete process.env.LIVE_KRAKEN_API_KEY;

const { LiveDesk } = await import('../src/live/liveDesk.js');
const { default: Trader } = await import('../src/trader.js');
const { parseAsset, parseAssets } = await import('../src/assets.js');

/** In-memory exchange: market orders fill at `price`, stops rest until told otherwise. */
class FakeBroker {
  constructor() {
    this.price = 100; this.cash = 1000; this.base = 0; this.min = 5;
    this.calls = []; this.orders = {}; this.seq = 0; this.failStop = false;
  }
  async check() { return true; }
  async freeCash() { return this.cash; }
  async minCost() { return this.min; }
  async held() { return this.base; }
  async buy(symbol, cost) {
    this.calls.push(['buy', cost]);
    const qty = cost / this.price;
    this.cash -= cost; this.base += qty;
    return { orderId: `b${++this.seq}`, qty, price: this.price, fee: cost * 0.001 };
  }
  async sell(symbol, qty) {
    this.calls.push(['sell', qty]);
    this.base -= qty; this.cash += qty * this.price;
    return { orderId: `s${++this.seq}`, qty, price: this.price, fee: qty * this.price * 0.001 };
  }
  async placeStop(symbol, qty, stop) {
    this.calls.push(['stop', stop]);
    if (this.failStop) throw new Error('stop orders not allowed');
    const id = `t${++this.seq}`;
    this.orders[id] = { status: 'open', stop, qty };
    return { orderId: id, expires: false };
  }
  async cancel(symbol, id) { this.calls.push(['cancel', id]); if (this.orders[id]?.status === 'open') this.orders[id].status = 'canceled'; }
  async order(symbol, id) { const o = this.orders[id]; return { status: o.status, price: o.fill ?? null, qty: o.qty, fee: 0 }; }
  fillStop(id, price) { const o = this.orders[id]; o.status = 'filled'; o.fill = price; this.base -= o.qty; }
}

const OPTS = { enabled: true, sandbox: false, maxOrder: 50, maxDailyLoss: 25, maxPositions: 2 };
const BTC = parseAsset('binance:BTC/USDT');
function desk(over = {}) {
  const broker = new FakeBroker();
  let t = 1_000_000;
  const d = new LiveDesk({ opts: { ...OPTS, ...over }, brokerFor: () => broker, now: () => t });
  d.setVenueLive('binance', true);
  d.setLive(BTC, true);
  return { d, broker, tick: (ms) => { t += ms; } };
}
const BUY = { wantCost: 1000, stopLossPct: 0.05, takeProfitPct: 0.1, trailingStopPct: 0 };

test('switching on needs LIVE_TRADING and live keys', () => {
  const off = new LiveDesk({ opts: { ...OPTS, enabled: false } });
  assert.match(off.blockedReason(BTC), /LIVE_TRADING=true/);
  assert.throws(() => off.setLive(BTC, true), /LIVE_TRADING/);
  const on = new LiveDesk({ opts: OPTS });
  assert.match(on.blockedReason(BTC), /Binance is set to paper/);
  assert.throws(() => on.setLive(BTC, true), /set to paper/);
  on.setVenueLive('binance', true);
  assert.equal(on.blockedReason(BTC), null);
  assert.throws(() => on.setVenueLive('kraken', true), /LIVE_KRAKEN_API_KEY/);
  assert.match(on.blockedReason(parseAsset('kraken:ETH/USD')), /LIVE_KRAKEN_API_KEY/);
  assert.match(on.blockedReason(parseAsset('oanda:EUR/USD')), /not available for forex/);
});

test('a real buy is capped, then protected by a stop on the exchange', async () => {
  const { d, broker } = desk();
  const pos = await d.buy(BTC, 100, BUY);
  assert.deepEqual(broker.calls[0], ['buy', 50]); // cap, not the 1000 asked for
  assert.equal(pos.qty, 0.5);
  assert.ok(Math.abs(pos.stop - 95) < 1e-9);
  assert.deepEqual(broker.calls[1], ['stop', pos.stop]);
  assert.ok(pos.stopOrderId);
  assert.equal(d.trades.length, 1);
  await assert.rejects(() => d.buy(BTC, 100, BUY), /position already open/);
});

test('cash and exchange minimum limit the order', async () => {
  const { d, broker } = desk();
  broker.cash = 20;
  await d.buy(BTC, 100, BUY);
  assert.ok(Math.abs(broker.calls[0][1] - 19.6) < 1e-9); // 98% of the free cash
  const small = desk();
  small.broker.cash = 3;
  await assert.rejects(() => small.d.buy(BTC, 100, BUY), /below the exchange minimum/);
  assert.equal(small.d.openCount(), 0);
  assert.match(small.d.errors[BTC.id].message, /minimum/);
});

test('if the stop cannot be placed, the position is sold again', async () => {
  const { d, broker } = desk();
  broker.failStop = true;
  await assert.rejects(() => d.buy(BTC, 100, BUY), /sold again/);
  assert.equal(d.getPosition(BTC.id), null);
  assert.equal(broker.calls.at(-1)[0], 'sell');
  assert.equal(d.trades.at(-1).reason, 'no-stop');
});

test('take-profit sells at market and cancels the stop first', async () => {
  const { d, broker } = desk();
  const pos = await d.buy(BTC, 100, BUY);
  const stopId = pos.stopOrderId;
  broker.price = 111;
  const trade = await d.onPrice(BTC.id, 111);
  assert.equal(trade.reason, 'take-profit');
  assert.deepEqual(broker.calls.slice(-2).map(c => c[0]), ['cancel', 'sell']);
  assert.equal(broker.orders[stopId].status, 'canceled');
  assert.ok(trade.pnl > 0);
  assert.ok(d.todayRealized() > 0);
});

test('let it run: past the take-profit the real position is held, the exchange stop follows, the first drop sells', async () => {
  const { d, broker, tick } = desk();
  const pos = await d.buy(BTC, 100, { ...BUY, takeProfitPct: 0.1, takeProfitRunPct: 0.02 });
  broker.price = 111;
  await d.onPrice(BTC.id, 111, 111);
  assert.ok(d.positions[BTC.id], 'not sold at the take-profit');
  assert.equal(pos.runHigh, 111);
  assert.ok(Math.abs(pos.stop - 110) < 1e-9, 'exchange stop raised to the take-profit');
  assert.deepEqual(broker.calls.at(-1), ['stop', pos.stop]);
  tick(31_000);
  broker.price = 120;
  await d.onPrice(BTC.id, 120, 120);
  assert.ok(Math.abs(pos.stop - 120 * 0.98) < 1e-9, 'exchange stop follows the run level');
  broker.price = 119;
  assert.equal(d.onPrice(BTC.id, 119, 119), null, 'a drop smaller than 2% keeps it');
  broker.price = 117.5;
  const trade = await d.onPrice(BTC.id, 117.5, 117.5);
  assert.equal(trade.reason, 'take-profit-run');
  assert.deepEqual(broker.calls.slice(-2).map(c => c[0]), ['cancel', 'sell']);
  assert.equal(d.positions[BTC.id], undefined);
});

test('let it run: if the raised exchange stop fills while the bot is away, it counts as the take-profit run', async () => {
  const { d, broker } = desk();
  const pos = await d.buy(BTC, 100, { ...BUY, takeProfitPct: 0.1, takeProfitRunPct: 0.02 });
  broker.price = 112;
  await d.onPrice(BTC.id, 112, 112);
  assert.ok(pos.stop >= 110);
  broker.fillStop(pos.stopOrderId, 109.8);
  await d.reconcile();
  assert.equal(d.trades.at(-1).reason, 'take-profit-run');
});

test('let it run is off without a take-profit; plain take-profit unchanged', async () => {
  const { d } = desk();
  const pos = await d.buy(BTC, 100, { ...BUY, takeProfitPct: 0, takeProfitRunPct: 0.02 });
  assert.equal(pos.takeProfitRunPct, 0);
});

test('the trailing stop is raised on the exchange, at most every 30 s', async () => {
  const { d, broker, tick } = desk();
  const pos = await d.buy(BTC, 100, { ...BUY, takeProfitPct: 0, trailingStopPct: 0.03 });
  const firstStop = pos.stop;
  await d.onPrice(BTC.id, 110, 110);
  assert.ok(Math.abs(pos.stop - 110 * 0.97) < 1e-9);
  assert.notEqual(pos.stop, firstStop);
  assert.equal(d.onPrice(BTC.id, 120, 120), null); // too soon
  tick(31_000);
  await d.onPrice(BTC.id, 120, 120);
  assert.ok(Math.abs(pos.stop - 120 * 0.97) < 1e-9);
  // a fill of the raised stop counts as a trailing stop
  broker.fillStop(pos.stopOrderId, 116.4);
  await d.reconcile();
  assert.equal(d.trades.at(-1).reason, 'trailing-stop');
});

test('reconcile: filled stop, missing stop, sold elsewhere, and a gap below a stop-limit', async () => {
  let { d, broker } = desk();
  let pos = await d.buy(BTC, 100, BUY);
  broker.fillStop(pos.stopOrderId, 95);
  await d.reconcile();
  assert.equal(d.getPosition(BTC.id), null);
  assert.equal(d.trades.at(-1).reason, 'stop-loss');
  assert.ok(d.todayRealized() < 0);

  ({ d, broker } = desk());
  pos = await d.buy(BTC, 100, BUY);
  broker.orders[pos.stopOrderId].status = 'canceled'; // e.g. cancelled by hand on the exchange
  await d.reconcile();
  assert.equal(broker.calls.filter(c => c[0] === 'stop').length, 2);
  assert.equal(broker.orders[d.getPosition(BTC.id).stopOrderId].status, 'open');

  ({ d, broker } = desk());
  pos = await d.buy(BTC, 100, BUY);
  broker.orders[pos.stopOrderId].status = 'canceled';
  broker.base = 0; // sold in the exchange app
  await d.reconcile();
  assert.equal(d.trades.at(-1).reason, 'outside');

  ({ d, broker } = desk());
  pos = await d.buy(BTC, 100, BUY);
  broker.price = 90;
  d.onPrice(BTC.id, 90); // far below the 95 stop, stop-limit still open
  await d.reconcile();
  assert.equal(d.getPosition(BTC.id), null);
  assert.equal(broker.calls.at(-1)[0], 'sell');
});

test('reconcile: fees charged so far (eToro overnight fees) go on the open position, display only', async () => {
  const { d, broker } = desk();
  const pos = await d.buy(BTC, 100, BUY);
  let changes = 0;
  d.onChange = () => { changes += 1; };
  await d.reconcile();
  const plainCheck = changes;
  assert.equal(pos.carryFee, undefined, 'a broker that sends none: nothing added');
  const plain = broker.order.bind(broker);
  broker.order = async (...a) => ({ ...(await plain(...a)), carryFee: 1.25 });
  let before = changes;
  await d.reconcile();
  assert.equal(d.getPosition(BTC.id).carryFee, 1.25);
  assert.equal(changes - before, plainCheck + 1, 'saved and shown once more');
  const perCheck = plainCheck; // other saves a check makes anyway
  before = changes;
  await d.reconcile();
  assert.equal(changes - before, perCheck, 'unchanged: no extra save');
  broker.fillStop(pos.stopOrderId, 95);
  broker.order = plain;
  await d.reconcile();
  assert.equal(d.trades.at(-1).fee, 0, 'the sale counts the fee the broker reports then, as before');
});

test('daily loss limit and position limit block new real buys', async () => {
  const { d, broker } = desk({ maxDailyLoss: 2 });
  const pos = await d.buy(BTC, 100, BUY);
  broker.fillStop(pos.stopOrderId, 95); // about -2.6 on 50
  await d.reconcile();
  assert.match(d.canBuy(BTC.id).reason, /today's real losses/);

  const two = desk({ maxPositions: 1 });
  await two.d.buy(BTC, 100, BUY);
  const eth = parseAsset('binance:ETH/USDT');
  two.d.setLive(eth, true);
  assert.match(two.d.canBuy(eth.id).reason, /at most 1 real position/);
});

test('switching back to paper needs a flat position; state survives a snapshot', async () => {
  const { d } = desk();
  await d.buy(BTC, 100, BUY);
  assert.throws(() => d.setLive(BTC, false), /Close the real position/);
  const copy = new LiveDesk({ opts: OPTS });
  copy.restore(JSON.parse(JSON.stringify(d.snapshot())));
  assert.ok(copy.isLive(BTC.id));
  assert.equal(copy.getPosition(BTC.id).qty, 0.5);
  assert.equal(copy.trades.length, 1);
});

test('trader: confirmation, paper position check, routing of closes and the panic button', async (ctx) => {
  const broker = new FakeBroker();
  const live = new LiveDesk({ opts: OPTS, brokerFor: () => broker });
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT', 'kraken:SOL/USD']), demo: true, live });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const id = 'binance:BTC/USDT';
  assert.throws(() => t.setVenueLive('binance', true, 'yes'), /Type binance/);
  assert.equal(t.setVenueLive('binance', true, 'binance'), true);
  assert.throws(() => t.setLive(id, true, 'nope'), /Type the asset name/);
  t.executor.open(id, t.state[id].lastPrice, { qty: 0.001 });
  assert.throws(() => t.setLive(id, true, id), /Close the paper position/);
  t.executor.close(id, t.state[id].lastPrice);
  assert.equal(t.setLive(id, true, id), true);
  assert.throws(() => t.removeAsset(id), /back to paper/);

  const s = t.getStatus(id);
  assert.equal(s.live.on, true);
  assert.ok(s.symbols.find(x => x.symbol === id).live);

  broker.price = t.state[id].lastPrice;
  await live.buy(t.state[id].asset, broker.price, BUY);
  assert.ok(t.getStatus(id).positions.some(p => p.live && p.symbol === id));
  await t.closePosition(id);
  assert.equal(live.getPosition(id), null);
  assert.equal(live.trades.at(-1).reason, 'manual');
  assert.equal(t.getTrades().filter(x => x.live).length, 2);

  await live.buy(t.state[id].asset, broker.price, BUY);
  t.panic();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(live.getPosition(id), null);
  assert.equal(t.risk.halted, true);
  t.stop();
});

test('crypto broker: fee taken in the coin shrinks the amount, stop-limit sits 1% under the trigger', async () => {
  const { CryptoBroker } = await import('../src/live/brokers.js');
  const b = new CryptoBroker('binance', { sandbox: false });
  const calls = [];
  b.ex = {
    markets: { 'BTC/USDT': { base: 'BTC', quote: 'USDT', taker: 0.001, limits: { cost: { min: 5 }, amount: { min: 0.00001 } } } },
    costToPrecision: (s, v) => v.toFixed(2),
    amountToPrecision: (s, v) => (Math.floor(v * 1e5) / 1e5).toFixed(5),
    priceToPrecision: (s, v) => v.toFixed(2),
    createMarketBuyOrderWithCost: async (s, cost) => { calls.push(['buy', cost]); return { id: '1', status: 'closed', filled: 0.0005, average: 100000, cost: 50, fee: { cost: 0.0000005, currency: 'BTC' } }; },
    fetchBalance: async () => ({ free: { BTC: 0.0004995, USDT: 100 }, total: { BTC: 0.0004995 } }),
    createStopLimitOrder: async (...a) => { calls.push(['stop', ...a]); return { id: 'st' }; },
  };
  b.ready = Promise.resolve(true);
  const fill = await b.buy('BTC/USDT', 50);
  assert.deepEqual(calls[0], ['buy', 50]);
  assert.equal(fill.qty, 0.00049); // 0.0005 - fee, rounded down to the exchange precision
  assert.ok(Math.abs(fill.fee - 0.05) < 1e-9); // the coin fee, valued in USDT
  const s = await b.placeStop('BTC/USDT', fill.qty, 95000);
  assert.deepEqual(calls[1], ['stop', 'BTC/USDT', 'sell', 0.00049, 94050, 95000]);
  assert.equal(s.orderId, 'st');
  assert.equal(await b.minCost('BTC/USDT', 100000), 5);
});

test('a real stock sell while the market is closed keeps the stop-loss on the exchange', async () => {
  const { d, broker } = desk();
  await d.buy(BTC, 100, BUY);
  const stopId = d.getPosition(BTC.id).stopOrderId;
  broker.marketOpen = async () => false;
  await assert.rejects(d.sell(BTC.id, 100, 'manual'), /market is closed: nothing was sold and the stop-loss stays/);
  assert.equal(broker.orders[stopId].status, 'open', 'the stop was not cancelled');
  assert.ok(!broker.calls.some(c => c[0] === 'cancel'));
  assert.ok(d.getPosition(BTC.id));
  broker.marketOpen = async () => true;
  await d.sell(BTC.id, 100, 'manual');
  assert.equal(d.getPosition(BTC.id), null);
});

test('if the stop cannot be cancelled, nothing is sold and the stop stays', async () => {
  const { d, broker, tick } = desk();
  await d.buy(BTC, 100, { ...BUY, takeProfitPct: 0, trailingStopPct: 0.05 });
  const stopId = d.getPosition(BTC.id).stopOrderId;
  broker.cancel = async (s, id) => { broker.calls.push(['cancel', id]); }; // the exchange ignores the cancel
  await assert.rejects(d.sell(BTC.id, 100, 'manual'), /could not be cancelled, so nothing was sold/);
  assert.ok(!broker.calls.some(c => c[0] === 'sell'));
  assert.equal(d.getPosition(BTC.id).stopOrderId, stopId);
  tick(60_000);
  await d.onPrice(BTC.id, 120, 120);
  assert.equal(d.getPosition(BTC.id).stopOrderId, stopId, 'the trailing stop keeps the old order');
  assert.ok(!broker.calls.some(c => c[0] === 'sell'), 'and does not sell');
});

test('trader: a real buy uses the ATR stop when it is chosen', async (ctx) => {
  const { updateSettings } = await import('../src/settings.js');
  const broker = new FakeBroker();
  const live = new LiveDesk({ opts: OPTS, brokerFor: () => broker });
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, live });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const id = 'binance:BTC/USDT';
  live.setVenueLive('binance', true);
  t.setLive(id, true, id);
  const seen = [];
  live.buy = async (asset, price, opts) => { seen.push(opts); };
  updateSettings({ risk: { stopAtrMult: 2 } });
  try {
    t.pending.set('9', { id: '9', symbol: id, side: 'buy', price: t.state[id].lastPrice });
    t.approve('9');
    const want = t.sizing(id, t.state[id].lastPrice).stop;
    assert.equal(want.source, 'atr');
    assert.equal(seen[0].stopLossPct, want.pct);
    assert.notEqual(seen[0].stopLossPct, 0.02);
  } finally {
    updateSettings({ risk: { stopAtrMult: null } });
    t.stop();
  }
});

test('alpaca broker: a cancel waits until the order is really cancelled', async () => {
  const { AlpacaBroker } = await import('../src/live/brokers.js');
  const b = new AlpacaBroker({ sandbox: true });
  const states = ['pending_cancel', 'pending_cancel', 'canceled'];
  let gets = 0;
  b.client = { trading: { orders: { deleteOrderByOrderID: async () => {}, getOrderByOrderID: async () => ({ status: states[Math.min(gets++, states.length - 1)] }) } } };
  await b.cancel('AAPL', 'o1');
  assert.equal(gets, 3);
});

test('platform switch: paper blocks new real buys, open positions keep their stop and can still be sold', async () => {
  const { d, broker } = desk();
  const pos = await d.buy(BTC, 100, BUY);
  d.setVenueLive('binance', false);
  assert.match(d.canBuy(BTC.id).reason, /Binance is set to paper/);
  assert.equal(broker.orders[pos.stopOrderId].status, 'open'); // the exchange stop stays
  const t = await d.sell(BTC.id, 100, 'manual');
  assert.equal(t.reason, 'manual');
  await assert.rejects(() => d.buy(BTC, 100, BUY), /set to paper/);
  assert.deepEqual(d.snapshot().venues, []);
});

test('platform switch: state saved before it existed keeps the platforms of live assets', () => {
  const d = new LiveDesk({ opts: OPTS });
  d.restore({ assets: [BTC.id], positions: {}, trades: [] });
  assert.equal(d.isVenueLive('binance'), true);
  const fresh = new LiveDesk({ opts: OPTS });
  fresh.restore({ assets: [], venues: [], positions: {}, trades: [] });
  assert.equal(fresh.isVenueLive('binance'), false);
});

test('tightenStop: the exchange stop moves up by cancel + replace, only closer to the price; a hit reads stop-loss', async () => {
  const { d, broker } = desk();
  await d.buy(BTC, 100, BUY); // stop 95
  d.onPrice(BTC.id, 104);
  assert.equal(d.tightenStop(BTC.id, 94), false, 'below the current stop: nothing');
  assert.equal(d.tightenStop(BTC.id, 104), false, 'at the price: nothing');
  const first = d.getPosition(BTC.id).stopOrderId;
  assert.equal(await d.tightenStop(BTC.id, 103), true);
  const pos = d.getPosition(BTC.id);
  assert.equal(pos.stop, 103);
  assert.equal(pos.fixedStop, 103, 'counts as the fixed stop');
  assert.equal(broker.orders[first].status, 'canceled', 'the old stop was cancelled');
  assert.equal(broker.orders[pos.stopOrderId].stop, 103, 'a new stop at 103 on the exchange');
  broker.fillStop(pos.stopOrderId, 103);
  await d.reconcile();
  assert.equal(d.trades.at(-1).reason, 'stop-loss');
});

test('trader: the strategy\'s "On a sell signal" applies to real money too (hold, tighten)', async () => {
  const { restoreStrategyOptions } = await import('../src/strategy/userOptions.js');
  const { updateSettings, setStrategyOverride } = await import('../src/settings.js');
  const { PluginRegistry } = await import('../src/core/plugins/registry.js');
  const broker = new FakeBroker();
  const t = new Trader({ assets: parseAssets([BTC.id]), demo: true, plugins: new PluginRegistry() });
  t.live = new LiveDesk({ opts: OPTS, brokerFor: () => broker });
  t.live.setVenueLive('binance', true);
  t.live.setLive(BTC, true);
  setStrategyOverride(BTC.id, 'breakout');
  restoreStrategyOptions({ assets: { [BTC.id]: { breakout: { signalExit: 'tighten', tightenPct: 0.5 } } } });
  const ts0 = Date.now() - 200 * 300_000;
  let k = 0;
  const candle = (close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low: close, close });
  try {
    for (let i = 0; i < 30; i++) t.handleCandle(BTC.id, candle(100), { quiet: true });
    updateSettings({ behavior: 'auto' });
    broker.price = 101;
    t.handleCandle(BTC.id, candle(101)); // real buy
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(t.live.getPosition(BTC.id), 'real position open');
    broker.price = 99.8;
    t.live.onPrice(BTC.id, 99.8);
    t.handleCandle(BTC.id, candle(99.8)); // sell signal: tighten instead
    await new Promise((r) => setTimeout(r, 20));
    const pos = t.live.getPosition(BTC.id);
    assert.ok(pos, 'still open: not sold on the signal');
    assert.ok(Math.abs(pos.stop - 99.8 * 0.995) < 1e-9, `exchange stop moved to ${pos.stop}`);
    assert.ok(!broker.calls.some(([c]) => c === 'sell'), 'no market sell');
  } finally {
    updateSettings({ behavior: 'approve' });
    setStrategyOverride(BTC.id, null);
    restoreStrategyOptions({});
  }
});

test('liveBreakEven: the buy fee paid plus a sell fee at the fee rate', async () => {
  const { liveBreakEven } = await import('../src/trader.js');
  const be = liveBreakEven({ qty: 1, entry: 100, entryFee: 0.1 }, 0.001);
  assert.ok(Math.abs(be - 100.1 / 0.999) < 1e-9);
  assert.ok(be * 1 * (1 - 0.001) - 100 - 0.1 >= -1e-9, 'selling there covers both fees');
  assert.equal(liveBreakEven({ qty: 0, entry: 100 }, 0.001), null);
});

test('trader: a real buy spends the same risk-based size as a paper buy, never more than the maximum order', async (ctx) => {
  const { updateSettings } = await import('../src/settings.js');
  const broker = new FakeBroker();
  const live = new LiveDesk({ opts: { ...OPTS, maxOrder: 1e9 }, brokerFor: () => broker });
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, live });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const id = 'binance:BTC/USDT';
  live.setVenueLive('binance', true);
  t.setLive(id, true, id);
  const seen = [];
  live.buy = async (asset, price, opts) => { seen.push(opts); };
  updateSettings({ risk: { riskPerTradePct: 0.001 } }); // a small risk size, under every cap
  try {
    const price = t.state[id].lastPrice;
    t.pending.set('7', { id: '7', symbol: id, side: 'buy', price });
    t.approve('7');
    const paper = t.sizing(id, price);
    assert.equal(paper.limitedBy, 'risk');
    assert.ok(Math.abs(seen[0].wantCost - paper.notional) < 1e-6, 'same size as paper');
    live.opts.maxOrder = 5;
    t.pending.set('8', { id: '8', symbol: id, side: 'buy', price });
    t.approve('8');
    assert.equal(seen[1].wantCost, 5, 'capped by the maximum order');
  } finally {
    updateSettings({ risk: { riskPerTradePct: null } });
    t.stop();
  }
});

// ---------- shorts (only with a broker that can short; the trader does not ask for them yet) ----------

/** The fake exchange that can also sell short: shorted units are kept apart from held ones. */
class FakeShortBroker extends FakeBroker {
  constructor() { super(); this.canShort = true; this.shorted = 0; }
  async held(symbol, opt) { return opt?.short ? this.shorted : this.base; }
  async openShort(symbol, cost, price, planned) {
    this.calls.push(['short', cost, planned.stop]);
    const qty = cost / this.price;
    this.shorted += qty;
    return { orderId: `x${++this.seq}`, qty, price: this.price, fee: cost * 0.001 };
  }
  async cover(symbol, qty) {
    this.calls.push(['cover', qty]);
    this.shorted -= qty;
    return { orderId: `c${++this.seq}`, qty, price: this.price, fee: qty * this.price * 0.001 };
  }
  async placeStop(symbol, qty, stop, opt) {
    const out = await super.placeStop(symbol, qty, stop);
    this.calls.at(-1).push(opt?.short ? 'short' : 'long');
    return out;
  }
  fillStop(id, price) { const o = this.orders[id]; o.status = 'filled'; o.fill = price; this.shorted -= o.qty; }
}
// every lock for real shorts open: LIVE_CFD and a platform that offers them
const CFD_VENUE = () => ({ liveCfd: true });
function shortDesk(over = {}, broker = new FakeShortBroker()) {
  let t = 1_000_000;
  const d = new LiveDesk({ opts: { ...OPTS, cfd: true, ...over }, brokerFor: () => broker, now: () => t, venueFor: CFD_VENUE });
  d.setVenueLive('binance', true);
  d.setLive(BTC, true);
  return { d, broker, tick: (ms) => { t += ms; } };
}
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('short: refused with a broker that cannot short, nothing is ordered', async () => {
  const { d, broker } = shortDesk({}, new FakeBroker());
  await assert.rejects(() => d.short(BTC, 100, BUY), /cannot open short positions with real money/);
  assert.deepEqual(broker.calls, []);
  assert.equal(d.getPosition(BTC.id), null);
  const { d: d2 } = shortDesk();
  await assert.rejects(() => d2.short(BTC, 100, { ...BUY, stopLossPct: 0 }), /real shorts need a stop-loss/);
});

test('short: capped like a buy, the stop above the price on the exchange, the take-profit below', async () => {
  const { d, broker } = shortDesk();
  const pos = await d.short(BTC, 100, BUY);
  assert.deepEqual(broker.calls[0], ['short', 50, 105]); // the cap, and the planned stop sent with the order
  assert.equal(pos.short, true);
  assert.ok(near(pos.stop, 105) && near(pos.fixedStop, 105));
  assert.ok(near(pos.takeProfit, 90));
  assert.deepEqual(broker.calls[1], ['stop', pos.stop, 'short']);
  assert.deepEqual(d.trades[0], { side: 'buy', symbol: BTC.id, price: 100, qty: 0.5, fee: 0.05, time: 1_000_000, live: true, orderId: 'x1', short: true });
  await assert.rejects(() => d.short(BTC, 100, BUY), /position already open/);
  await assert.rejects(() => d.buy(BTC, 100, BUY), /position already open/);
});

test('short: the take-profit buys back at market, a gain when the price fell', async () => {
  const { d, broker } = shortDesk();
  const pos = await d.short(BTC, 100, BUY);
  broker.price = 89;
  assert.equal(d.onPrice(BTC.id, 95), null);
  await d.onPrice(BTC.id, 89);
  const t = d.trades.at(-1);
  assert.equal(t.reason, 'take-profit');
  assert.equal(t.short, true);
  assert.equal(t.side, 'sell');
  assert.ok(near(t.pnl, (100 - 89) * 0.5 - 0.5 * 89 * 0.001 - 0.05));
  assert.deepEqual(broker.calls.filter(c => c[0] === 'cancel').length, 1);
  assert.equal(broker.calls.at(-1)[0], 'cover');
  assert.ok(pos && d.getPosition(BTC.id) === null);
});

test('short: if the stop cannot be placed, the short is bought back again', async () => {
  const { d, broker } = shortDesk();
  broker.failStop = true;
  await assert.rejects(() => d.short(BTC, 100, BUY), /position was bought back/);
  assert.equal(broker.calls.at(-1)[0], 'cover');
  assert.equal(d.getPosition(BTC.id), null);
});

test('short: the trailing stop comes down on the exchange at most every 30 s; after a fast drop and rise the bot buys back itself', async () => {
  const { d, broker, tick } = shortDesk();
  const pos = await d.short(BTC, 100, { ...BUY, takeProfitPct: 0, trailingStopPct: 0.03 });
  await d.onPrice(BTC.id, 90, 90, 90);
  assert.ok(near(pos.stop, 90 * 1.03));
  assert.equal(broker.calls.at(-1).at(-1), 'short');
  assert.equal(d.onPrice(BTC.id, 84, 84, 84), null); // too soon to move the exchange stop again: it stays at 92.7
  assert.ok(near(pos.stop, 90 * 1.03));
  broker.price = 87;
  await d.onPrice(BTC.id, 87, 87, 87); // above the trailing level from the low of 84 (86.52), under the exchange stop
  const t = d.trades.at(-1);
  assert.equal(t.reason, 'trailing-stop');
  assert.equal(t.price, 87);
  assert.ok(t.pnl > 0);
  tick(31_000); // nothing left to move
  assert.equal(d.onPrice(BTC.id, 80, 80, 80), null);
});

test('short: let it run below the take-profit, the first rise buys back, never above the take-profit', async () => {
  const { d, broker } = shortDesk();
  await d.short(BTC, 100, { ...BUY, takeProfitRunPct: 0.02 });
  await d.onPrice(BTC.id, 89, 89, 89); // past the take-profit: held, the exchange stop comes down to 90
  assert.equal(d.trades.length, 1);
  assert.ok(near(d.getPosition(BTC.id).stop, 90));
  await d.onPrice(BTC.id, 85, 85, 85);
  broker.price = 86.8;
  await d.onPrice(BTC.id, 86.8, 86.8, 86.8); // 85 x 1.02 = 86.7
  assert.equal(d.trades.at(-1).reason, 'take-profit-run');
});

test('short: reconcile reads a filled stop as a loss, buys back after a gap above the stop, re-places a missing stop', async () => {
  let { d, broker } = shortDesk();
  let pos = await d.short(BTC, 100, BUY);
  broker.fillStop(pos.stopOrderId, 105);
  await d.reconcile();
  assert.equal(d.trades.at(-1).reason, 'stop-loss');
  assert.ok(d.todayRealized() < 0);

  ({ d, broker } = shortDesk());
  pos = await d.short(BTC, 100, BUY);
  broker.price = 110;
  d.onPrice(BTC.id, 110, 110, 110); // far above the 105 stop, stop still open
  await d.reconcile();
  assert.equal(d.getPosition(BTC.id), null);
  assert.equal(broker.calls.at(-1)[0], 'cover');

  ({ d, broker } = shortDesk());
  pos = await d.short(BTC, 100, BUY);
  broker.orders[pos.stopOrderId].status = 'canceled';
  await d.reconcile();
  assert.deepEqual(broker.calls.filter(c => c[0] === 'stop').map(c => c.at(-1)), ['short', 'short']);

  ({ d, broker } = shortDesk());
  pos = await d.short(BTC, 100, BUY);
  broker.orders[pos.stopOrderId].status = 'canceled';
  broker.shorted = 0; // bought back in the exchange app
  await d.reconcile();
  assert.equal(d.trades.at(-1).reason, 'outside');
});

test('short: tightenStop only moves the stop down, and never under the price', async () => {
  const { d } = shortDesk();
  const pos = await d.short(BTC, 100, BUY);
  d.onPrice(BTC.id, 98, 98, 98);
  assert.equal(d.tightenStop(BTC.id, 106), false); // deeper
  assert.equal(d.tightenStop(BTC.id, 97), false); // under the price
  assert.equal(await d.tightenStop(BTC.id, 101), true);
  assert.ok(near(pos.stop, 101) && near(pos.fixedStop, 101));
});

test('long positions do not send the short option to the broker', async () => {
  const { d, broker } = shortDesk();
  await d.buy(BTC, 100, BUY);
  assert.deepEqual(broker.calls.map(c => c[0]), ['buy', 'stop']);
  assert.equal(broker.calls[1].at(-1), 'long');
});

// ---------- LIVE_CFD: the lock for real shorts and CFDs ----------

test('short: refused with LIVE_CFD off or on a platform without CFDs, even with a broker that can short', async () => {
  const off = shortDesk({ cfd: false });
  await assert.rejects(() => off.d.short(BTC, 100, BUY), /real short blocked: Real CFDs and short positions are off\. Add LIVE_CFD=true/);
  assert.deepEqual(off.broker.calls, []);
  const broker = new FakeShortBroker();
  const plain = new LiveDesk({ opts: { ...OPTS, cfd: true }, brokerFor: () => broker, venueFor: () => ({}) });
  plain.setVenueLive('binance', true);
  plain.setLive(BTC, true);
  await assert.rejects(() => plain.short(BTC, 100, BUY), /Binance does not offer real CFDs or short positions/);
  assert.equal(plain.allowsShort(BTC), false);
  assert.deepEqual(broker.calls, []);
  const { d } = shortDesk();
  assert.equal(d.allowsShort(BTC), true);
});

test('a CFD switched to real money earlier is refused at the order once LIVE_CFD is off', async () => {
  const cfd = { id: 'etoro:cfd:SPX500', venue: 'etoro', type: 'cfd', market: 'index', symbol: 'SPX500' };
  const broker = new FakeShortBroker();
  const d = new LiveDesk({ opts: { ...OPTS, cfd: false }, brokerFor: () => broker, venueFor: CFD_VENUE });
  d.restore({ assets: [cfd.id], venues: ['etoro'] }); // saved while LIVE_CFD was on
  await assert.rejects(() => d.buy(cfd, 100, BUY), /real buy blocked: Real CFDs and short positions are off/);
  assert.deepEqual(broker.calls, []);
});

test('liveBreakEven of a real short: buying back there covers both fees', async () => {
  const { liveBreakEven } = await import('../src/trader.js');
  const be = liveBreakEven({ qty: 1, entry: 100, entryFee: 0.1, short: true }, 0.001);
  assert.ok(Math.abs(be - 99.9 / 1.001) < 1e-9);
  assert.ok(Math.abs((100 - be) * 1 - 0.1 - be * 0.001) < 1e-9, 'the gain pays the fee paid and the buy-back fee');
});

test('trader: a sell signal opens a real short only with every lock open, and the buy signal buys it back', async () => {
  const { updateSettings, setStrategyOverride } = await import('../src/settings.js');
  const { PluginRegistry } = await import('../src/core/plugins/registry.js');
  const { restoreStrategyOptions } = await import('../src/strategy/userOptions.js');
  const run = async (cfd) => {
    const broker = new FakeShortBroker();
    const plugins = new PluginRegistry();
    plugins.directions.push({ plugin: 'test', fn: () => 'short' });
    const t = new Trader({ assets: parseAssets([BTC.id]), demo: true, plugins });
    t.live = new LiveDesk({ opts: { ...OPTS, cfd }, brokerFor: () => broker, venueFor: CFD_VENUE });
    t.live.setVenueLive('binance', true);
    t.live.setLive(BTC, true);
    setStrategyOverride(BTC.id, 'breakout');
    restoreStrategyOptions({ assets: { [BTC.id]: { breakout: { breakoutEntry: 20, breakoutExit: 10, breakoutTrend: 0 } } } });
    const ts0 = Date.now() - 200 * 300_000;
    let k = 0;
    const candle = (close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low: close, close });
    try {
      for (let i = 0; i < 30; i++) t.handleCandle(BTC.id, candle(100), { quiet: true });
      updateSettings({ behavior: 'auto' });
      assert.equal(t.directionOf(BTC.id), cfd ? 'short' : 'long');
      broker.price = 99;
      t.handleCandle(BTC.id, candle(99)); // a new 10-candle low: the strategy sells
      await new Promise((r) => setTimeout(r, 20));
      const opened = t.live.getPosition(BTC.id);
      if (!cfd) {
        assert.equal(opened, null, 'no real short without LIVE_CFD');
        assert.equal(t.executor.getPosition(BTC.id), null, 'and no paper one in its place');
        assert.ok(!broker.calls.some(([c]) => c === 'short'));
        return;
      }
      assert.ok(opened?.short, 'a real short is open');
      assert.ok(opened.stop > 99, 'its stop is above the price');
      broker.price = 101;
      for (let i = 0; i < 3; i++) t.handleCandle(BTC.id, candle(101)); // a new 20-candle high: the strategy buys = cover
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(t.live.getPosition(BTC.id), null, 'bought back');
      assert.equal(broker.calls.filter(([c]) => c === 'cover').length, 1);
      const last = t.live.trades.at(-1);
      assert.equal(last.short, true);
      assert.equal(last.reason, 'signal');
    } finally {
      updateSettings({ behavior: 'approve' });
      setStrategyOverride(BTC.id, null);
      restoreStrategyOptions({});
      t.stop();
    }
  };
  await run(false);
  await run(true);
});
