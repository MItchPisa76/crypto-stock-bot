import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-ibkr-${process.pid}.json`);
for (const k of ['IBKR_PORT', 'IBKR_LIVE_PORT', 'IBKR_ACCOUNT', 'IBKR_LIVE_ACCOUNT', 'IBKR_CLIENT_ID', 'IBKR_PRICING']) delete process.env[k];

const ib = await import('../src/brokers/ibkr/index.js');
const { IbConnection, ibError } = await import('../src/brokers/ibkr/connection.js');
const { parseAsset } = await import('../src/assets.js');
const { LiveDesk } = await import('../src/live/liveDesk.js');
const { serviceById } = await import('../src/secrets/catalog.js');
const { assertBroker, assertVenue } = await import('../src/brokers/interface.js');

const SAP = { conId: 14204, symbol: 'SAP', primaryExch: 'IBIS', currency: 'EUR', timeZoneId: 'MET', minTick: 0.02, liquidHours: '20261207:0900-20261207:1730;20261208:0900-20261208:1730' };
const AAPL = { conId: 265598, symbol: 'AAPL', primaryExch: 'NASDAQ', currency: 'USD', timeZoneId: 'US/Eastern', minTick: 0.01, liquidHours: '20261207:0930-20261207:1600;20261208:0930-20261208:1600' };
const detailsOf = (d) => ({ contract: { conId: d.conId, symbol: d.symbol, primaryExch: d.primaryExch, currency: d.currency, secType: 'STK' }, longName: `${d.symbol} long name`, timeZoneId: d.timeZoneId, liquidHours: d.liquidHours, minTick: d.minTick });

/** In-memory IB Gateway: the small interface of IbConnection. */
class FakeConn {
  constructor() {
    this.calls = []; this.accounts = ['DU123456']; this.cash = { EUR: 5000, USD: 0 };
    this.orders = new Map(); this.execs = []; this.reports = []; this.pos = {}; this.nextId = 100; this.price = 100; this.autoFill = true;
    this.detailsList = { SAP: [detailsOf(SAP)], AAPL: [detailsOf(AAPL)] };
  }
  async managedAccounts() { this.calls.push(['accounts']); return this.accounts; }
  async details(q) { this.calls.push(['details', q]); return this.detailsList[q.symbol] || []; }
  async matching(p) { this.calls.push(['matching', p]); return this.matches || []; }
  async historical(c, dur, size, rth) { this.calls.push(['historical', c.conId, dur, size, rth]); return this.bars || []; }
  async watchPrice() { return () => ({ price: this.price, delayed: true }); }
  async snapshot(c) { this.calls.push(['snapshot', c]); return this.fx?.[`${c.symbol}.${c.currency}`] || { price: null, bid: null, ask: null }; }
  async accountSummary(tags, account) { this.calls.push(['summary', tags, account]); const ccy = tags.split(':')[1]; return { CashBalance: { [ccy]: String(this.cash[ccy] ?? 0) } }; }
  async positions() { return Object.entries(this.pos).map(([conId, n]) => ({ account: 'DU123456', contract: { conId: Number(conId), symbol: 'X' }, pos: n })); }
  async openOrders() { return [...this.orders.values()].filter(o => o.orderStatus.status !== 'Gone'); }
  async place(contract, order) {
    const id = this.nextId++;
    this.calls.push(['place', contract.conId, order]);
    const o = { orderId: id, contract, order, orderStatus: { status: 'Submitted', remaining: order.totalQuantity } };
    this.orders.set(id, o);
    if (order.orderType === 'MKT' && this.autoFill) {
      o.orderStatus = { status: 'Filled', remaining: 0, filled: order.totalQuantity, avgFillPrice: this.price };
      this.execs.push({ execution: { orderId: id, execId: `e${id}`, shares: order.totalQuantity, price: this.price } });
      this.reports.push({ execId: `e${id}`, commission: 3, currency: 'EUR' });
      this.pos[contract.conId] = (this.pos[contract.conId] || 0) + (order.action === 'BUY' ? 1 : -1) * order.totalQuantity;
    }
    return id;
  }
  async cancel(id) { this.calls.push(['cancel', id]); const o = this.orders.get(id); if (o) o.orderStatus = { status: 'Cancelled' }; }
  async executions() { return this.execs; }
  async commissions() { return this.reports; }
}

function venueWith(conn, opts = {}) {
  let now = Date.UTC(2026, 11, 7, 10, 0); // Monday 11:00 in Frankfurt, 05:00 in New York
  const waits = [];
  const v = new ib.IbkrVenue({ connect: () => conn, now: () => now, histGap: 10_500, ...opts });
  v.histGate.wait = async (ms) => { waits.push(ms); now += ms; };
  v.searchGate.wait = async (ms) => { now += ms; };
  return { v, waits, tick: (ms) => { now += ms; }, now: () => now };
}

test('ids: ticker, @exchange and /currency; plain ids are US dollars', () => {
  assert.deepEqual(ib.parseIbkr('aapl'), { symbol: 'AAPL', exchange: null, currency: 'USD', key: 'AAPL', wholeShares: true });
  assert.deepEqual(ib.parseIbkr('SAP@ibis/eur'), { symbol: 'SAP', exchange: 'IBIS', currency: 'EUR', key: 'SAP@IBIS/EUR', wholeShares: true });
  assert.equal(ib.parseIbkr('SAP@IBIS').currency, null); // read from IBKR when added
  for (const bad of ['', 'SAP@', 'SAP/EURO', 'A;B', 'SAP@IBIS/EUR/USD']) assert.throws(() => ib.parseIbkr(bad), /IBKR ids look like/, bad);
  const a = parseAsset('ibkr:SAP@IBIS/EUR');
  assert.equal(a.id, 'ibkr:SAP@IBIS/EUR');
  assert.equal(a.currency, 'EUR');
  assert.equal(a.wholeShares, true);
  assert.doesNotThrow(() => assertVenue(ib.ibkr));
});

test('trading hours: both documented formats, closed days and the next open', () => {
  const mon = Date.UTC(2026, 11, 7, 15, 0); // 10:00 New York
  assert.deepEqual(ib.parseHours('20261207:0930-20261207:1600;20261208:0930-20261208:1600', 'US/Eastern', mon), { isOpen: true, nextOpen: null });
  const night = Date.UTC(2026, 11, 7, 22, 0);
  assert.deepEqual(ib.parseHours('20261207:0930-20261207:1600;20261208:0930-20261208:1600', 'US/Eastern', night), { isOpen: false, nextOpen: Date.UTC(2026, 11, 8, 14, 30) });
  // the older format from the ContractDetails reference, with a closed day
  const old = '20090507:0700-1830,1830-2330;20090508:CLOSED';
  assert.equal(ib.parseHours(old, 'US/Eastern', Date.UTC(2009, 4, 7, 23, 0)).isOpen, true); // 19:00 New York
  assert.equal(ib.parseHours(old, 'US/Eastern', Date.UTC(2009, 4, 8, 15, 0)).isOpen, false);
  assert.equal(ib.parseHours('20261207:CLOSED', 'US/Eastern', mon).isOpen, false);
  assert.equal(ib.parseHours('garbage', 'US/Eastern', mon), null);
  assert.equal(ib.parseHours('20261207:0930-xx', 'US/Eastern', mon), null);
  assert.equal(ib.parseHours('', 'Nowhere/Zone', mon), null);
});

test('history: duration, bars from the library, cleaning', () => {
  assert.equal(ib.durationFor('5m', 150), '6 D');
  assert.equal(ib.durationFor('1d', 150), '232 D');
  assert.equal(ib.durationFor('1d', 400), '2 Y');
  const c = ib.toCandles([
    { time: '1765101600', open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
    { time: '20261207', open: 1, high: 2, low: 1, close: 2, volume: -3 },
    { time: 'bad', open: 1, high: 1, low: 1, close: 1 },
    { time: '1765101900', open: 'x', high: 1, low: 1, close: 1 },
  ]);
  assert.deepEqual(c.map(x => x.timestamp), [1765101600000, Date.UTC(2026, 11, 7)]);
  assert.equal(c[1].volume, 0);
});

test('fees: IBKR Ireland fixed and tiered defaults', () => {
  assert.deepEqual(ib.ibkrFees('USD', 'fixed'), { perShare: 0.005, min: 1, maxPct: 0.01 });
  assert.deepEqual(ib.ibkrFees('USD', 'tiered'), { perShare: 0.0035, min: 0.35, maxPct: 0.01 });
  assert.deepEqual(ib.ibkrFees('EUR', 'fixed'), { pct: 0.0005, min: 3 });
  assert.deepEqual(ib.ibkrFees('EUR', 'tiered'), { pct: 0.0005, min: 1.25, max: 29 });
  const f = ib.ibkr.fees(parseAsset('ibkr:SAP@IBIS/EUR'));
  assert.equal(f.fxPct, 0.00002);
});

test('instrument lookup: currency from IBKR, ambiguous currencies need the id to say which', async () => {
  const conn = new FakeConn();
  const { v } = venueWith(conn);
  assert.deepEqual(await v.instrument(parseAsset('ibkr:SAP@IBIS')), { currency: 'EUR', name: 'SAP long name', exchange: 'IBIS', conId: 14204 });
  assert.deepEqual(conn.calls.find(c => c[0] === 'details')[1], { symbol: 'SAP', secType: 'STK', exchange: 'SMART', primaryExch: 'IBIS' });
  conn.detailsList.DUAL = [detailsOf({ ...SAP, symbol: 'DUAL', conId: 1, currency: 'EUR' }), detailsOf({ ...SAP, symbol: 'DUAL', conId: 2, currency: 'USD' })];
  await assert.rejects(() => v.instrument(parseAsset('ibkr:DUAL@IBIS')), /add the currency, e.g. ibkr:DUAL@IBIS\/EUR/);
  await assert.rejects(() => v.instrument(parseAsset('ibkr:NOPE')), /IBKR does not know NOPE/);
  conn.detailsList.BAD = [{ contract: { conId: 'x', currency: 'EUR' } }, { contract: { conId: 5, currency: 'euro' } }];
  await assert.rejects(() => v.instrument(parseAsset('ibkr:BAD')), /does not know/); // untrusted data filtered out
});

test('pacing: one history request at a time, 10.5 s apart, cached for a minute', async () => {
  const conn = new FakeConn();
  const t0 = Date.UTC(2026, 11, 7, 8, 0); // the last bar closes before 'now' (10:00)
  conn.bars = Array.from({ length: 20 }, (_, i) => ({ time: String((t0 + i * 300_000) / 1000), open: 10, high: 11, low: 9, close: 10, volume: 1 }));
  const { v, waits, tick } = venueWith(conn);
  const sap = parseAsset('ibkr:SAP@IBIS/EUR');
  const aapl = parseAsset('ibkr:AAPL');
  const a = await v.candles(sap, '5m', { limit: 150 });
  assert.equal(a.at(-1).close, 100); // forming candle from the streaming price
  await v.candles(aapl, '5m', { limit: 150 });
  for (let i = 0; i < 10; i++) await v.candles(sap, '5m', { limit: 10 }); // the feed polls: served from the cache
  const hist = () => conn.calls.filter(c => c[0] === 'historical');
  assert.equal(hist().length, 2);
  assert.deepEqual(waits, [10_500]);
  assert.deepEqual(hist()[0].slice(2), ['6 D', '5 mins', 1]); // regular hours only
  tick(60_000);
  await v.candles(sap, '5m', { limit: 10 });
  await new Promise(r => setImmediate(r));
  assert.equal(hist().length, 3);
  await assert.rejects(() => v.candles(sap, '4h', {}), /IBKR candle sizes/);
});

test('clock and search: readable results only', async () => {
  const conn = new FakeConn();
  const { v } = venueWith(conn);
  assert.deepEqual(await v.clock(parseAsset('ibkr:SAP@IBIS/EUR')), { isOpen: true, nextOpen: null }); // 11:00 Frankfurt
  const us = await v.clock(parseAsset('ibkr:AAPL'));
  assert.equal(us.isOpen, false);
  assert.equal(us.nextOpen, Date.UTC(2026, 11, 7, 14, 30));
  conn.matches = [
    { contract: { symbol: 'SAP', secType: 'STK', primaryExch: 'IBIS', currency: 'EUR', description: 'SAP SE' } },
    { contract: { symbol: 'SAP', secType: 'OPT', primaryExch: 'IBIS', currency: 'EUR' } },
    { contract: { symbol: 'SAP<script>', secType: 'STK', primaryExch: 'IBIS', currency: 'EUR' } },
    { contract: { symbol: 'SAP', secType: 'STK', primaryExch: 'NYSE', currency: 'usd' } },
    null,
  ];
  assert.deepEqual(await v.search('sap'), [{ spec: 'ibkr:SAP@IBIS/EUR', symbol: 'SAP', exchange: 'IBIS', currency: 'EUR', name: 'SAP SE' }]);
});

test('currency rate from the IDEALPRO quote, inverted when needed', async () => {
  const conn = new FakeConn();
  const { v } = venueWith(conn);
  conn.fx = { 'EUR.USD': { bid: 1.08, ask: 1.0802 } };
  assert.ok(Math.abs(await v.fxRate('EUR', 'USD') - 1.0801) < 1e-9);
  assert.ok(Math.abs(await v.fxRate('USD', 'EUR') - 1 / 1.0801) < 1e-9);
  assert.deepEqual(conn.calls.find(c => c[0] === 'snapshot')[1], { symbol: 'EUR', secType: 'CASH', currency: 'USD', exchange: 'IDEALPRO' });
});

test('broker: account check, cash per currency, whole shares, stop GTC, fills with IBKR commissions', async () => {
  const conn = new FakeConn();
  const { v } = venueWith(conn);
  process.env.IBKR_LIVE_ACCOUNT = 'U999';
  const real = new ib.IbkrBroker({ venue: v, sandbox: false, connect: () => conn, wait: async () => {} });
  await assert.rejects(() => real.check(), /does not manage the configured account/);
  delete process.env.IBKR_LIVE_ACCOUNT;
  const noAcct = new ib.IbkrBroker({ venue: v, sandbox: false, connect: () => conn, wait: async () => {} });
  await assert.rejects(() => noAcct.check(), /IBKR_LIVE_ACCOUNT/);

  const b = new ib.IbkrBroker({ venue: v, sandbox: true, connect: () => conn, wait: async () => {} });
  assert.doesNotThrow(() => assertBroker(b));
  assert.equal(await b.freeCash('SAP@IBIS/EUR'), 5000);
  assert.deepEqual(conn.calls.find(c => c[0] === 'summary').slice(1), ['$LEDGER:EUR', 'DU123456']);
  await assert.rejects(() => b.freeCash('AAPL'), /No USD cash in the IBKR account: convert some to USD in IBKR first/);
  assert.equal(await b.minCost('SAP@IBIS/EUR', 180), 180);

  const fill = await b.buy('SAP@IBIS/EUR', 450, 100);
  assert.equal(fill.qty, 4); // 450 / (100 * 1.01) -> 4 whole shares
  assert.equal(fill.fee, 3);
  const placed = conn.calls.find(c => c[0] === 'place');
  assert.deepEqual(placed[2], { account: 'DU123456', transmit: true, action: 'BUY', orderType: 'MKT', totalQuantity: 4, tif: 'DAY' });
  await assert.rejects(() => b.buy('SAP@IBIS/EUR', 50, 100), /one share/);

  const stop = await b.placeStop('SAP@IBIS/EUR', 4, 95.03);
  const st = conn.orders.get(Number(stop.orderId)).order;
  assert.equal(st.orderType, 'STP');
  assert.equal(st.tif, 'GTC');
  assert.equal(st.auxPrice, 95.02); // rounded down to the 0.02 tick
  assert.equal((await b.order('SAP@IBIS/EUR', stop.orderId)).status, 'open');
  assert.equal(await b.held('SAP@IBIS/EUR'), 4);
  await b.cancel('SAP@IBIS/EUR', stop.orderId);
  assert.equal((await b.order('SAP@IBIS/EUR', stop.orderId)).status, 'canceled');
  assert.equal((await b.order('SAP@IBIS/EUR', 99999)).status, 'canceled'); // unknown: gone

  conn.autoFill = false;
  b.fillWaitMs = 0;
  await assert.rejects(() => b.sell('SAP@IBIS/EUR', 4), /did not fill in time and was cancelled/);
});

test('LiveDesk rules apply to IBKR: switch, cap, stop after the buy, reconcile', async () => {
  const conn = new FakeConn();
  const { v } = venueWith(conn);
  const b = new ib.IbkrBroker({ venue: v, sandbox: true, connect: () => conn, wait: async () => {} });
  const d = new LiveDesk({ opts: { enabled: true, sandbox: true, maxOrder: 300, maxDailyLoss: 25, maxPositions: 1 }, brokerFor: () => b });
  const sap = parseAsset('ibkr:SAP@IBIS/EUR');
  assert.equal(d.venueBlockedReason('ibkr'), null); // paper port: no extra key needed in test mode
  assert.throws(() => d.setLive(sap, true), /Interactive Brokers is set to paper/);
  d.setVenueLive('ibkr', true);
  d.setLive(sap, true);
  const pos = await d.buy(sap, 100, { wantCost: 10_000, stopLossPct: 0.05 });
  assert.equal(pos.qty, 2); // capped by LIVE_MAX_ORDER 300 -> 2 shares at ~101
  assert.ok(pos.stopOrderId);
  assert.equal(conn.orders.get(Number(pos.stopOrderId)).order.orderType, 'STP');
  await assert.rejects(() => d.buy(parseAsset('ibkr:AAPL'), 100, { wantCost: 100, stopLossPct: 0.05 }), /blocked/);
  const first = pos.stopOrderId;
  conn.orders.get(Number(first)).orderStatus = { status: 'Cancelled' }; // someone cancelled the stop at IBKR
  await d.reconcile();
  assert.ok(d.getPosition(sap.id).stopOrderId && d.getPosition(sap.id).stopOrderId !== first);
  assert.equal(conn.calls.filter(c => c[0] === 'place' && c[2].orderType === 'STP').length, 2); // placed again (market open)
});

test('real money needs IBKR_LIVE_ACCOUNT; the Configuration card has no LIVE_TRADING', () => {
  delete process.env.IBKR_LIVE_ACCOUNT;
  assert.deepEqual(ib.ibkr.liveKeys(false).missing, ['IBKR_LIVE_ACCOUNT']);
  const d = new LiveDesk({ opts: { enabled: true, sandbox: false, maxOrder: 50, maxDailyLoss: 25, maxPositions: 1 } });
  assert.match(d.venueBlockedReason('ibkr'), /Add IBKR_LIVE_ACCOUNT/);
  const card = serviceById('ibkr');
  assert.equal(card.platform, 'ibkr');
  assert.ok(card.fields.every(f => !/LIVE_TRADING/.test(f.env)));
  assert.ok(card.fields.find(f => f.env === 'IBKR_LIVE_ACCOUNT').secret);
});

test('connection errors are explained; the library wrapper connects and reads ticks', async () => {
  assert.match(ibError({ code: 502, error: new Error('x') }).message, /is IB Gateway or TWS running/);
  assert.match(ibError({ code: 10243, error: new Error('Fractional-sized order') }).message, /fractional/);
  assert.equal(ibError({ code: 162 }).code, 162);
  assert.match(ibError(new Error('plain')).message, /plain/);

  // a fake @stoqey/ib with just what the wrapper uses
  const subs = [];
  const obs = (value) => ({ subscribe: (o) => { const fn = typeof o === 'function' ? o : o.next; subs.push(fn); setTimeout(() => fn(value), 0); return { unsubscribe() {} }; } });
  const T = { LAST: 4, CLOSE: 9, BID: 1, ASK: 2, DELAYED_LAST: 68, DELAYED_CLOSE: 75, DELAYED_BID: 66, DELAYED_ASK: 67 };
  let mdType = null;
  class IBApiNext {
    constructor(o) { this.o = o; this.connectionState = obs(2); this.error = obs({ code: 2104 }); }
    connect() { return this; }
    setMarketDataType(t) { mdType = t; }
    getManagedAccounts() { return Promise.resolve(['DU1']); }
    getMarketDataSnapshot() { return Promise.resolve(new Map([[T.DELAYED_LAST, { value: 101.5 }], [T.DELAYED_BID, { value: 101.4 }]])); }
    getAccountSummary() { return obs({ all: new Map([['DU1', new Map([['CashBalance', new Map([['EUR', { value: '1234.5' }]])]])], ['OTHER', new Map([['CashBalance', new Map([['EUR', { value: '99' }]])]])]]) }); }
    getContractDetails() { return Promise.reject({ code: 200, error: new Error('No security definition') }); }
    disconnect() {}
  }
  const c = new IbConnection({ port: 4002, load: async () => ({ IBApiNext, ConnectionState: { Connected: 2, Connecting: 1 }, IBApiTickType: T }) });
  assert.deepEqual(await c.managedAccounts(), ['DU1']);
  assert.equal(c.connected, true);
  assert.equal(mdType, 3);
  assert.deepEqual(await c.snapshot({}), { price: 101.5, bid: 101.4, ask: null, close: null, delayed: true });
  assert.deepEqual(await c.accountSummary('$LEDGER:EUR', 'DU1'), { CashBalance: { EUR: 1234.5 } });
  await assert.rejects(() => c.details({}), /IBKR does not know this instrument/);
  c.disconnect();
});
