import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EtoroVenue } from '../venue.js';
import { EtoroBroker } from '../broker.js';
import { fakeAccount } from './fakeAccount.js';
import { DEMO_KEYS, withKeys } from './fakeEtoro.js';
import { assertBroker } from '../../../brokers/interface.js';
import { registerVenue, unregisterVenue } from '../../../brokers/registry.js';
import { LiveDesk } from '../../../live/liveDesk.js';
import { parseAsset } from '../../../assets.js';

/** A demo broker on a fake account; time moves only when the broker waits. */
function setup(accountOpts) {
  const acct = fakeAccount(accountOpts);
  let t = 0;
  const wait = async (ms) => { t += ms; };
  const venue = new EtoroVenue({ fetchFn: acct.fetchFn, now: () => t, wait, makeBroker: (o) => new EtoroBroker({ ...o, wait, now: () => t, fillWaitMs: 20_000 }) });
  return { acct, venue, broker: venue.liveBroker({ sandbox: true }) };
}
const keys = () => withKeys(DEMO_KEYS);

test('the broker has every method the live desk uses; real money is locked', async () => {
  const restore = keys();
  try {
    const { venue, broker } = setup();
    assertBroker(broker);
    await assert.rejects(venue.liveBroker({ sandbox: false }).check(), /real money stays locked/);
    await assert.rejects(venue.liveBroker({ sandbox: false }).buy('AAPL', 50, 200), /real money stays locked/);
    assert.equal(await broker.check(), true);
  } finally { restore(); }
});

test('buy: a dollar amount at leverage 1, waits until the position shows, returns its units and rate', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup({ lagPolls: 2 });
    const fill = await broker.buy('AAPL', 50.129, 200);
    assert.deepEqual(fill, { orderId: '500', qty: 50.12 / 200, price: 200, fee: 0 });
    const order = acct.calls.find(c => c.method === 'POST');
    assert.deepEqual(order.body, { action: 'open', transaction: 'buy', instrumentId: 1001, orderType: 'mkt', amount: 50.12, leverage: 1 });
    assert.equal(await broker.held('AAPL'), 50.12 / 200);
    assert.equal(await broker.freeCash(), 1000 - 50.12);
    assert.equal(await broker.minCost(), 10);
  } finally { restore(); }
});

test('buy: the planned stop rides on the order, so the position is protected from the start', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup();
    await broker.buy('AAPL', 50, 200, { stop: 190.000000001 });
    const order = acct.calls.find(c => c.method === 'POST');
    assert.equal(order.body.stopLossRate, 190);
    assert.equal(order.body.stopLossType, 'fixed');
    assert.equal(acct.state.positions[0].stopLossRate, 190);
    await broker.buy('AAPL', 50, 200, { stop: 250 });
    assert.equal(acct.calls.filter(c => c.method === 'POST')[1].body.stopLossRate, undefined, 'a stop above the price is not sent');
  } finally { restore(); }
});

test('buy: a position that never shows is reported, not assumed; the order is cancelled and keeps its stop', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup({ lagPolls: 1000 });
    await assert.rejects(broker.buy('AAPL', 50, 200, { stop: 190 }), /did not confirm the AAPL buy.*asked eToro to cancel.*stop-loss at 190/);
    assert.ok(acct.calls.some(c => c.method === 'DELETE' && c.path === '/api/v2/trading/execution/demo/orders/o500'));
  } finally { restore(); }
});

test('stop: set on the position and read back; a stop eToro does not show is an error', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup();
    const fill = await broker.buy('AAPL', 50, 200);
    const s = await broker.placeStop('AAPL', fill.qty, 190.123456789);
    assert.deepEqual(s, { orderId: 'sl:500', expires: false });
    assert.equal(acct.state.positions[0].stopLossRate, 190.12346);
    assert.deepEqual(await broker.order('AAPL', 'sl:500'), { status: 'open', price: null, qty: 0.25, fee: 0 });
    assert.deepEqual(await broker.openOrders(), [{ orderId: 'sl:500', symbol: '#1001', side: 'sell', qty: 0.25, type: 'stop', stop: 190.12346 }]);

    acct.state.ignoreStops = true;
    await assert.rejects(broker.placeStop('AAPL', fill.qty, 195), /did not confirm the AAPL stop-loss/);
  } finally { restore(); }
});

test('cancel lets go of the stop but leaves it at eToro until a new rate or the close replaces it', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup();
    const fill = await broker.buy('AAPL', 50, 200);
    await broker.placeStop('AAPL', fill.qty, 190);
    await broker.cancel('AAPL', 'sl:500');
    assert.equal((await broker.order('AAPL', 'sl:500')).status, 'canceled');
    assert.equal(acct.state.positions[0].stopLossRate, 190, 'still protected at eToro');
    await broker.placeStop('AAPL', fill.qty, 195);
    assert.equal((await broker.order('AAPL', 'sl:500')).status, 'open');
    await assert.rejects(broker.cancel('AAPL', '500'), /bad eToro stop id/);
  } finally { restore(); }
});

test('sell closes only the bot\'s own position; when it cannot tell, it sells nothing', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup();
    // a position the user opened by hand, same size as the bot's
    acct.state.positions.push({ positionID: 7, instrumentID: 1001, isBuy: true, units: 0.25, openRate: 180, stopLossRate: 0 });
    const fill = await broker.buy('AAPL', 50, 200);
    acct.state.rates[1001] = 210;
    const sold = await broker.sell('AAPL', fill.qty, 210);
    assert.deepEqual(sold, { orderId: 'close:500', qty: 0.25, price: 210, fee: 0 });
    assert.deepEqual(acct.state.positions.map(p => p.positionID), [7], 'the hand-made one stays');

    // a new broker (after a restart) does not know which of two equal positions is its own
    acct.state.positions.push({ positionID: 8, instrumentID: 1001, isBuy: true, units: 0.25, openRate: 190, stopLossRate: 0 });
    const fresh = new EtoroBroker({ venue: broker.venue, sandbox: true, wait: broker.wait, now: broker.now });
    await assert.rejects(fresh.sell('AAPL', 0.25, 210), /several positions/);
    // ... until the desk names its stop id (it saves it), as reconcile and every sell do first
    acct.state.positions.find(p => p.positionID === 8).stopLossRate = 180;
    assert.equal((await fresh.order('AAPL', 'sl:8')).status, 'open');
    await fresh.cancel('AAPL', 'sl:8');
    const own = await fresh.sell('AAPL', 0.25, 210);
    assert.equal(own.orderId, 'close:8');
    assert.deepEqual(acct.state.positions.map(p => p.positionID), [7], 'only the bot\'s own closed');
    acct.state.positions.push({ positionID: 9, instrumentID: 1001, isBuy: true, units: 0.25, openRate: 190, stopLossRate: 0 });
    await assert.rejects(fresh.sell('AAPL', 3, 210), /no position of 3 AAPL/);
    assert.equal(acct.state.positions.length, 2, 'nothing closed');
  } finally { restore(); }
});

test('a stop that eToro executed: the stop reads as filled at the close rate', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup();
    const fill = await broker.buy('AAPL', 50, 200);
    await broker.placeStop('AAPL', fill.qty, 190);
    acct.state.positions = [];
    acct.state.closed.push({ positionId: 500, closeRate: 189.5 });
    assert.deepEqual(await broker.order('AAPL', 'sl:500'), { status: 'filled', price: 189.5, qty: null, fee: 0 });
  } finally { restore(); }
});

test('live desk on the eToro demo: buy, stop on the position, sell; an unconfirmed stop sells again', async () => {
  const restore = keys();
  const { acct, venue, broker } = setup();
  registerVenue(venue);
  try {
    const btc = parseAsset('etoro:BTC/USD');
    assert.equal(btc.type, 'crypto');
    const desk = new LiveDesk({ opts: { enabled: true, sandbox: true, maxOrder: 100, maxDailyLoss: 50, maxPositions: 2 }, brokerFor: () => broker });
    desk.setVenueLive('etoro', true);
    desk.setLive(btc, true);
    const pos = await desk.buy(btc, 50_000, { wantCost: 500, stopLossPct: 0.05 });
    assert.equal(pos.qty, 100 / 50_000, 'capped at maxOrder');
    assert.equal(pos.stopOrderId, 'sl:500');
    assert.equal(acct.state.positions[0].stopLossRate, 47_500);
    acct.state.rates[100000] = 51_000;
    const trade = await desk.sell(btc.id, 51_000);
    assert.equal(trade.price, 51_000);
    assert.equal(acct.state.positions.length, 0);

    acct.state.ignoreStops = true;
    await assert.rejects(desk.buy(btc, 51_000, { wantCost: 100, stopLossPct: 0.05 }), /sold again/);
    assert.equal(acct.state.positions.length, 0, 'never left without a stop');
  } finally { unregisterVenue('etoro'); restore(); }
});

test('review fixes: a sell without a listed close rate uses the market price, never the stop', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup();
    acct.routes['GET /api/v1/trading/info/trade/history'] = { trades: [] };
    const fill = await broker.buy('AAPL', 50, 200);
    await broker.placeStop('AAPL', fill.qty, 190);
    acct.state.rates[1001] = 230;
    const sold = await broker.sell('AAPL', fill.qty, 230);
    assert.equal(sold.price, 230);
  } finally { restore(); }
});

test('review fixes: when eToro names the new position, the bot waits for that one (not one opened by hand meanwhile)', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup({ lagPolls: 2 });
    const open = acct.routes['POST /api/v2/trading/execution/demo/orders'];
    acct.routes['POST /api/v2/trading/execution/demo/orders'] = (c) => {
      const r = open(c);
      // a position opened by hand on eToro shows up first, with a higher id
      acct.state.positions.push({ positionID: 900, instrumentID: 1001, isBuy: true, units: 1, openRate: 199, stopLossRate: 0 });
      return { ...r, positionId: 500 };
    };
    const fill = await broker.buy('AAPL', 50, 200);
    assert.equal(fill.orderId, '500');
    assert.equal(fill.qty, 0.25);
  } finally { restore(); }
});

test('review fixes: a stop eToro rounds to the coin\'s precision still counts as set', async () => {
  const restore = keys();
  try {
    const { acct, broker } = setup({ instruments: { AAPL: 1001, DOGE: 7 }, rates: { 1001: 200, 7: 0.05 } });
    acct.state.stopDecimals = 4;
    const fill = await broker.buy('DOGE/USD', 50, 0.05);
    const s = await broker.placeStop('DOGE/USD', fill.qty, 0.04751234);
    assert.equal(s.orderId, 'sl:500');
    assert.equal(acct.state.positions[0].stopLossRate, 0.0475);
  } finally { restore(); }
});
