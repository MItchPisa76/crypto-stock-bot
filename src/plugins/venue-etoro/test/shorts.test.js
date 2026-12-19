// eToro shorts and CFD markets through the bot (real CFD step 4): sellShort with its stop above the price,
// long and short positions kept apart, eToro's limits checked before the order (nothing sent when it does not fit),
// a stop never set closer than eToro allows, overnight fees read back, and the demo checks that unlock real CFDs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EtoroVenue } from '../venue.js';
import { EtoroBroker } from '../broker.js';
import { DemoChecks } from '../demoChecks.js';
import { fakeAccount } from './fakeAccount.js';
import { DEMO_KEYS, withKeys } from './fakeEtoro.js';
import { registerVenue, unregisterVenue } from '../../../brokers/registry.js';
import { LiveDesk, canShortWith } from '../../../live/liveDesk.js';
import { parseAsset } from '../../../assets.js';

const cfg = (direction, min = 5, max = 50, extra = {}) => ({ settlementType: 'CFD', direction, leverageValues: [1, 2], minPositionAmount: 10, allowEditStopLoss: true, minStopLossPercentage: min, maxStopLossPercentage: max, ...extra });
const LIMITS = {
  1001: { allowOpenPosition: true, minPositionExposure: 10, leverageConfigs: [cfg('LONG'), cfg('SHORT')] }, // AAPL
  27: { allowOpenPosition: true, minPositionExposure: 10, leverageConfigs: [cfg('LONG', 2), cfg('SHORT', 2)] }, // SPX500
};

function setup(over = {}) {
  const acct = fakeAccount({ limits: structuredClone(LIMITS), ...over });
  let t = 0;
  const wait = async (ms) => { t += ms; };
  const checks = new DemoChecks({ file: null });
  const venue = new EtoroVenue({ fetchFn: acct.fetchFn, now: () => t, wait, checks, makeBroker: (o) => new EtoroBroker({ ...o, wait, now: () => t, fillWaitMs: 20_000 }) });
  return { acct, venue, checks, broker: venue.liveBroker({ sandbox: true }) };
}
const orders = (acct) => acct.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/orders'));

test('the eToro broker can short; the venue offers real CFDs behind the core lock', () => {
  const { venue, broker } = setup();
  assert.equal(canShortWith(broker), true);
  assert.equal(venue.liveCfd, true);
});

test('openShort: sellShort at 1x with the stop above the price; kept apart from a long on the same market', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { acct, broker } = setup();
    await broker.buy('AAPL', 50, 200, { stop: 180 });
    const fill = await broker.openShort('AAPL', 50, 200, { stop: 220 });
    assert.deepEqual(fill, { orderId: '501', qty: 0.25, price: 200, fee: 0 });
    assert.deepEqual(orders(acct)[1].body, { action: 'open', transaction: 'sellShort', instrumentId: 1001, orderType: 'mkt', amount: 50, leverage: 1, stopLossRate: 220, stopLossType: 'fixed' });
    assert.equal(acct.state.positions.find((p) => !p.isBuy).stopLossRate, 220);
    assert.equal(await broker.held('AAPL'), 0.25, 'the long');
    assert.equal(await broker.held('AAPL', { short: true }), 0.25, 'the short');
    // the stop of the short, set and read back; cover closes the short, the long stays
    const s = await broker.placeStop('AAPL', 0.25, 215, { short: true });
    assert.deepEqual(s, { orderId: 'sl:501', expires: false, stop: 215 });
    acct.state.rates[1001] = 190;
    const out = await broker.cover('AAPL', 0.25, 190);
    assert.equal(out.price, 190);
    assert.deepEqual(acct.state.positions.map((p) => p.isBuy), [true]);
  } finally { restore(); }
});

test('nothing is sent when the order does not fit: no stop above the price, a stop closer than eToro allows, no short offered', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { acct, broker } = setup();
    await assert.rejects(broker.openShort('AAPL', 50, 200, { stop: 190 }), /needs a stop-loss above the price: nothing was sent/);
    await assert.rejects(broker.openShort('AAPL', 50, 200, { stop: 204 }), /at least 5% from the price \(it is 2%\): set a wider stop-loss for this asset: nothing was sent/);
    acct.state.limits[1001].leverageConfigs = [cfg('LONG')];
    acct.state.eligibilityReads = 0;
    const fresh = setup({ limits: { 1001: acct.state.limits[1001] } });
    await assert.rejects(fresh.broker.openShort('AAPL', 50, 200, { stop: 220 }), /does not offer short positions on AAPL without leverage/);
    assert.equal(orders(acct).length + orders(fresh.acct).length, 0);
  } finally { restore(); }
});

test('the limits are read once per session; long stocks and coins read none, as before', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { acct, broker } = setup();
    await broker.buy('BTC/USD', 50, 50_000, { stop: 49_500 }); // a 1% stop on a coin: unchanged, no limits
    assert.equal(acct.state.eligibilityReads, 0);
    await broker.openShort('AAPL', 50, 200, { stop: 220 });
    await broker.placeStop('AAPL', 0.25, 215, { short: true });
    assert.equal(acct.state.eligibilityReads, 1);
  } finally { restore(); }
});

test('a short\'s stop moved closer than eToro allows stays at the closest allowed rate, never deeper', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { acct, broker } = setup();
    await broker.openShort('AAPL', 50, 200, { stop: 220 });
    acct.state.rates[1001] = 180;
    const s = await broker.placeStop('AAPL', 0.25, 181, { short: true }); // 0.6% above 180: eToro needs 5% = 189
    assert.equal(s.stop, 189);
    assert.equal(acct.state.positions[0].stopLossRate, 189);
    acct.state.rates[1001] = 200;
    const again = await broker.placeStop('AAPL', 0.25, 195, { short: true }); // the closest allowed is 210, above 189
    assert.equal(again.stop, 189, 'not moved deeper');
  } finally { restore(); }
});

test('a CFD market: a long or a short at 1x; overnight fees come back with the close', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { acct, broker } = setup();
    acct.state.fees = 1.5;
    await broker.openShort('cfd:SPX500', 100, 5000, { stop: 5150 });
    assert.equal(orders(acct)[0].body.transaction, 'sellShort');
    await broker.placeStop('cfd:SPX500', 0.02, 5150, { short: true });
    const out = await broker.cover('cfd:SPX500', 0.02, 5000);
    assert.equal(out.fee, 1.5, 'overnight fees as eToro reported them');
    acct.state.fees = 2;
    await broker.buy('AAPL', 50, 200, { stop: 180 });
    await broker.placeStop('AAPL', 0.25, 180);
    assert.equal((await broker.sell('AAPL', 0.25, 200)).fee, 0, 'a long stock: as before');
  } finally { restore(); }
});

test('an open CFD or short: its stop check carries the overnight fees so far; a long stock as before', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { acct, broker } = setup();
    acct.state.fees = 0.75;
    await broker.openShort('cfd:SPX500', 100, 5000, { stop: 5150 });
    const short = await broker.placeStop('cfd:SPX500', 0.02, 5150, { short: true });
    assert.equal((await broker.order('cfd:SPX500', short.orderId)).carryFee, 0.75);
    await broker.buy('AAPL', 50, 200, { stop: 180 });
    const long = await broker.placeStop('AAPL', 0.25, 180);
    const st = await broker.order('AAPL', long.orderId);
    assert.equal(st.status, 'open');
    assert.equal('carryFee' in st, false, 'a long stock: no overnight fees, as before');
    await broker.cancel('cfd:SPX500', short.orderId);
    assert.equal('carryFee' in (await broker.order('cfd:SPX500', short.orderId)), false, 'a released stop: none');
  } finally { restore(); }
});

test('a CFD short closed by eToro\'s own stop reports the overnight fees last read; a long stock none', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { broker, acct } = setup();
    acct.state.fees = 0.75;
    await broker.openShort('cfd:SPX500', 100, 5000, { stop: 5150 });
    const short = await broker.placeStop('cfd:SPX500', 0.02, 5150, { short: true });
    assert.equal((await broker.order('cfd:SPX500', short.orderId)).carryFee, 0.75);
    await broker.buy('AAPL', 50, 200, { stop: 180 });
    const long = await broker.placeStop('AAPL', 0.25, 180);
    await broker.order('AAPL', long.orderId);
    // eToro closes both by their stops, outside the bot
    for (const p of acct.state.positions) acct.state.closed.push({ positionId: p.positionID, closeRate: p.stopLossRate });
    acct.state.positions = [];
    const shortClosed = await broker.order('cfd:SPX500', short.orderId);
    assert.equal(shortClosed.status, 'filled');
    assert.equal(shortClosed.fee, 0.75, 'the fees eToro charged, not 0');
    assert.equal((await broker.order('AAPL', long.orderId)).fee, 0, 'a long stock: none, as before');
  } finally { restore(); }
});

test('demo checks: a demo short and a demo CFD trade through the bot unlock real CFDs (with the long checks)', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { venue, checks, broker } = setup();
    checks.markRead();
    checks.markRoundTrip();
    assert.equal(venue.liveVeto(false), null, 'real longs are unlocked');
    assert.match(venue.liveVeto(false, { cfd: true }), /real CFDs and short positions stay locked until these have worked: one short .*; one trade on an eToro CFD market/);
    assert.equal(venue.liveVeto(true, { cfd: true }), null, 'the demo account needs no checks');
    await broker.openShort('AAPL', 50, 200, { stop: 220 });
    await broker.placeStop('AAPL', 0.25, 220, { short: true });
    await broker.cover('AAPL', 0.25, 200);
    assert.ok(checks.read().shortRoundTripAt);
    assert.match(venue.liveVeto(false, { cfd: true }), /one trade on an eToro CFD market/);
    await broker.buy('cfd:SPX500', 100, 5000, { stop: 4850 });
    await broker.placeStop('cfd:SPX500', 0.02, 4850);
    await broker.sell('cfd:SPX500', 0.02, 5000);
    assert.equal(venue.liveVeto(false, { cfd: true }), null);
  } finally { restore(); }
});

test('a short closed without its stop read back unlocks nothing', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { checks, broker } = setup();
    await broker.openShort('AAPL', 50, 200, { stop: 220 });
    await broker.cover('AAPL', 0.25, 200);
    assert.equal(checks.read().shortRoundTripAt, undefined);
  } finally { restore(); }
});

test('live desk on the eToro demo with LIVE_CFD: a CFD short with its stop above the price, bought back at the take-profit', async () => {
  const restore = withKeys(DEMO_KEYS);
  const { acct, venue, broker } = setup();
  registerVenue(venue);
  try {
    const spx = parseAsset('etoro:cfd:SPX500');
    assert.equal(spx.type, 'cfd');
    const opts = { enabled: true, sandbox: true, maxOrder: 100, maxDailyLoss: 50, maxPositions: 2 };
    const locked = new LiveDesk({ opts, brokerFor: () => broker });
    locked.setVenueLive('etoro', true);
    assert.throws(() => locked.setLive(spx, true), /Add LIVE_CFD=true/);
    const desk = new LiveDesk({ opts: { ...opts, cfd: true }, brokerFor: () => broker });
    desk.setVenueLive('etoro', true);
    desk.setLive(spx, true);
    assert.equal(desk.allowsShort(spx), true);
    const pos = await desk.short(spx, 5000, { wantCost: 500, stopLossPct: 0.03, takeProfitPct: 0.04 });
    assert.equal(pos.qty, 100 / 5000, 'capped at maxOrder');
    assert.equal(acct.state.positions[0].isBuy, false);
    assert.equal(acct.state.positions[0].stopLossRate, 5150);
    acct.state.rates[27] = 4790;
    await desk.onPrice(spx.id, 4790, 4790, 4790);
    const t = desk.trades.at(-1);
    assert.equal(t.reason, 'take-profit');
    assert.equal(t.short, true);
    assert.ok(Math.abs(t.pnl - (5000 - 4790) * 0.02) < 1e-9);
    assert.equal(acct.state.positions.length, 0);
    // a stop tighter than eToro allows on that market: refused before anything is sent
    await assert.rejects(desk.short(spx, 5000, { wantCost: 100, stopLossPct: 0.01 }), /at least 2% from the price/);
    assert.equal(acct.state.positions.length, 0);
  } finally { unregisterVenue('etoro'); restore(); }
});
