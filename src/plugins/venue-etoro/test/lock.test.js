import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EtoroVenue } from '../venue.js';
import { EtoroBroker } from '../broker.js';
import { DemoChecks } from '../demoChecks.js';
import { testEtoro } from '../check.js';
import { fakeAccount } from './fakeAccount.js';
import { DEMO_KEYS, withKeys } from './fakeEtoro.js';
import { registerVenue, unregisterVenue } from '../../../brokers/registry.js';
import { LiveDesk } from '../../../live/liveDesk.js';

const REAL = { ETORO_LIVE_API_KEY: 'real-api', ETORO_LIVE_USER_KEY: 'real-user' };

/** A venue on the fake demo account with the reads the Test connection needs. */
function setup(checks = new DemoChecks({ file: null })) {
  const acct = fakeAccount();
  acct.routes['GET /api/v1/me'] = { demoCid: 1, realCid: 2, scopes: [] };
  acct.routes['GET /api/v1/trading/info/portfolio'] = { positions: [] };
  acct.routes['GET /api/v1/market-data/instruments/1001/history/candles/desc/OneDay/5'] = { candles: [{ fromDate: '2026-12-01T00:00:00Z', open: 1, high: 2, low: 1, close: 1.5 }] };
  let t = 0;
  const wait = async (ms) => { t += ms; };
  const venue = new EtoroVenue({ fetchFn: acct.fetchFn, now: () => t, wait, checks, makeBroker: (o) => new EtoroBroker({ ...o, wait, now: () => t }) });
  return { acct, venue, checks };
}

test('real money: locked until a demo Test connection and one full demo trade have worked', async () => {
  const restore = withKeys({ ...DEMO_KEYS, ...REAL });
  try {
    const { venue, checks } = setup();
    assert.match(venue.liveVeto(false), /Test connection.*one full trade/);
    assert.equal(venue.liveVeto(true), null, 'the demo account needs no extra check');

    const r = await testEtoro(venue);
    assert.equal(r.ok, true, r.detail);
    assert.match(r.detail, /stays locked until.*one full trade/, 'the Test connection says what is still missing');
    assert.ok(checks.read().readAt);
    assert.doesNotMatch(venue.liveVeto(false), /Test connection/);
    await assert.rejects(venue.liveBroker({ sandbox: false }).check(), /one full trade/);

    // the demo round trip: a buy alone, or a buy and a sell without a stop, does not count
    const demo = venue.liveBroker({ sandbox: true });
    const fill = await demo.buy('AAPL', 50, 200);
    await demo.placeStop('AAPL', fill.qty, 190);
    assert.ok(venue.liveVeto(false));
    await demo.sell('AAPL', fill.qty, 200);
    assert.equal(venue.liveVeto(false), null);
    assert.equal(await venue.liveBroker({ sandbox: false }).check(), true);
  } finally { restore(); }
});

test('a demo trade without a stop read back, or a Test connection with failures, unlocks nothing', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { acct, venue, checks } = setup();
    const demo = venue.liveBroker({ sandbox: true });
    const fill = await demo.buy('AAPL', 50, 200);
    await demo.sell('AAPL', fill.qty, 200);
    assert.equal(checks.read().roundTripAt, undefined);

    acct.routes['GET /api/v1/trading/info/demo/portfolio'] = { positions: [{ odd: true }] };
    const r = await testEtoro(venue);
    assert.equal(r.ok, false);
    assert.equal(checks.read().readAt, undefined);
  } finally { restore(); }
});

test('real keys alone (no demo keys) never pass the demo check', async () => {
  const restore = withKeys({ ETORO_API_KEY: undefined, ETORO_USER_KEY: undefined, ...REAL });
  try {
    const { venue, checks } = setup();
    const r = await testEtoro(venue);
    assert.equal(r.ok, true, r.detail);
    assert.equal(checks.read().readAt, undefined);
    assert.match(r.detail, /stays locked/);
  } finally { restore(); }
});

test('the record is a file; a damaged or deleted file locks real money again', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'etoro-')), 'data', 'etoro.checks.json');
  const c = new DemoChecks({ file, now: () => 123 });
  c.markRead();
  c.markRoundTrip();
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { readAt: 123, roundTripAt: 123 });
  assert.equal(new DemoChecks({ file }).missing(), null, 'kept across restarts');
  fs.writeFileSync(file, '{ broken');
  assert.match(new DemoChecks({ file }).missing(), /locked/);
  fs.unlinkSync(file);
  assert.match(new DemoChecks({ file }).missing(), /locked/);
});

test('the live desk shows the lock on the platform switch and refuses it; the demo account switches as before', () => {
  const restore = withKeys({ ...DEMO_KEYS, ...REAL });
  const { venue } = setup();
  registerVenue(venue);
  try {
    const real = new LiveDesk({ opts: { enabled: true, sandbox: false, maxOrder: 50, maxDailyLoss: 25, maxPositions: 2 } });
    assert.match(real.venueBlockedReason('etoro'), /real money stays locked/);
    assert.throws(() => real.setVenueLive('etoro', true), /stays locked/);
    const demo = new LiveDesk({ opts: { enabled: true, sandbox: true, maxOrder: 50, maxDailyLoss: 25, maxPositions: 2 } });
    assert.equal(demo.venueBlockedReason('etoro'), null);
    const off = new LiveDesk({ opts: { enabled: false, sandbox: false } });
    assert.match(off.venueBlockedReason('etoro'), /LIVE_TRADING/, 'the core reasons come first');
  } finally { unregisterVenue('etoro'); restore(); }
});
