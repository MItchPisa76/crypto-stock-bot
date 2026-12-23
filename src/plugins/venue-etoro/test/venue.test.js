import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEtoro, INTERVALS } from '../ids.js';
import { EtoroVenue } from '../venue.js';
import { readCandles, readPortfolio, readRates, readSearch, readCash, readOrder, ShapeError } from '../replies.js';
import { testEtoro } from '../check.js';
import register from '../index.js';
import { DEMO_KEYS, fakeEtoro, noWait, withKeys } from './fakeEtoro.js';

const SEARCH = '/api/v1/market-data/search';
const venueWith = (routes, opts = {}) => {
  const fake = fakeEtoro(routes);
  return { fake, venue: new EtoroVenue({ fetchFn: fake.fetchFn, wait: noWait, requestId: () => 'req-1', ...opts }) };
};
const appleSearch = { results: [{ instrumentId: 1001, internalSymbolFull: 'AAPL', displayname: 'Apple' }] };

test('ids: US stocks, class shares and crypto against USD; other exchanges refused', () => {
  assert.deepEqual(parseEtoro('aapl'), { symbol: 'AAPL', exchange: null, currency: 'USD', key: 'AAPL', wholeShares: false, type: 'stock', etoroSymbol: 'AAPL' });
  assert.equal(parseEtoro('BRK.B').type, 'stock');
  const btc = parseEtoro('btc/usd');
  assert.equal(btc.type, 'crypto');
  assert.equal(btc.key, 'BTC/USD');
  assert.equal(btc.etoroSymbol, 'BTC');
  for (const bad of ['BARC.L', 'BMW.DE', 'BTC/EUR', '', 'A B']) assert.throws(() => parseEtoro(bad), /etoro:AAPL/);
  assert.equal(INTERVALS['1d'], 'OneDay');
});

test('every request carries the two keys and a request id; the keys never go in the URL', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { fake, venue } = venueWith({ [`GET ${SEARCH}`]: appleSearch });
    const d = await venue.resolve('AAPL');
    assert.equal(d.instrumentId, 1001);
    const c = fake.calls[0];
    assert.equal(c.headers['x-api-key'], 'demo-api-key');
    assert.equal(c.headers['x-user-key'], 'demo-user-key');
    assert.equal(c.headers['x-request-id'], 'req-1');
    assert.deepEqual(c.query, { internalSymbolFull: 'AAPL', fields: 'instrumentId,internalSymbolFull,displayname', pageSize: '5' });
    await venue.resolve('AAPL');
    assert.equal(fake.calls.length, 1, 'the instrument id is kept');
  } finally { restore(); }
});

test('no keys: a plain message naming the fields', async () => {
  const restore = withKeys({ ETORO_API_KEY: undefined, ETORO_USER_KEY: undefined, ETORO_LIVE_API_KEY: undefined, ETORO_LIVE_USER_KEY: undefined });
  try {
    const { venue } = venueWith({});
    await assert.rejects(venue.resolve('AAPL'), /demo API key and user key/);
    assert.deepEqual(venue.liveKeys(true).missing, ['ETORO_API_KEY', 'ETORO_USER_KEY']);
    assert.deepEqual(venue.liveKeys(false).missing, ['ETORO_LIVE_API_KEY', 'ETORO_LIVE_USER_KEY']);
  } finally { restore(); }
});

test('errors: 401 explains the keys; a 429 waits for Retry-After and asks once more', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { venue } = venueWith({ [`GET ${SEARCH}`]: { status: 401, body: { title: 'Unauthorized', detail: 'bad key' } } });
    await assert.rejects(venue.resolve('AAPL'), /refused the keys \(HTTP 401\).*bad key/);

    let n = 0;
    const waits = [];
    const fake = fakeEtoro({ [`GET ${SEARCH}`]: () => (++n === 1 ? { status: 429, body: {}, headers: { 'retry-after': '7' } } : appleSearch) });
    let t = 0;
    const v = new EtoroVenue({ fetchFn: fake.fetchFn, now: () => t, wait: async (ms) => { waits.push(ms); t += ms; } });
    assert.equal((await v.resolve('AAPL')).instrumentId, 1001);
    assert.equal(fake.calls.length, 2);
    assert.ok(waits.some(ms => ms >= 7000), `waited ${waits}`);
  } finally { restore(); }
});

test('candles: eToro\'s grouped answer and a flat list, oldest first, bad bars dropped; cached for a second (prices follow the refresh rate)', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const grouped = { interval: 'OneDay', candles: [{ instrumentId: 1001, candles: [
      { instrumentID: 1001, fromDate: '2026-12-02T00:00:00Z', open: 11, high: 12, low: 10, close: 11.5, volume: 100 },
      { instrumentID: 1001, fromDate: '2026-12-01T00:00:00', open: 10, high: 11, low: 9, close: 10.5, volume: 90 },
      { instrumentID: 1001, fromDate: '2026-12-03T00:00:00Z', open: 0, high: 1, low: 0, close: 0 },
    ] }] };
    let t = 1_000_000;
    const { fake, venue } = venueWith({ [`GET ${SEARCH}`]: appleSearch, 'GET /api/v1/market-data/instruments/1001/history/candles/desc/OneDay/150': grouped }, { now: () => t });
    const asset = { id: 'etoro:AAPL', venue: 'etoro', type: 'stock' };
    const bars = await venue.candles(asset, '1d');
    assert.deepEqual(bars.map(b => b.close), [10.5, 11.5]);
    assert.equal(bars[0].timestamp, Date.UTC(2026, 11, 1));
    await venue.candles(asset, '1d');
    assert.equal(fake.calls.length, 2, 'second call from the cache');
    t += 1_000;
    await venue.candles(asset, '1d');
    assert.equal(fake.calls.length, 3);

    assert.deepEqual(readCandles([{ date: 1764547200000, open: 1, high: 2, low: 1, close: 2 }], 5).map(b => b.close), [2]);
    assert.throws(() => readCandles({ something: 1 }, 1001), ShapeError);
    assert.throws(() => readCandles({ candles: [{ instrumentId: 9, candles: [] }, { instrumentId: 8, candles: [] }] }, 1001), ShapeError);
    await assert.rejects(venue.candles(asset, '2h'), /candle sizes/);
  } finally { restore(); }
});

test('candles: a refused intraday size says to use daily candles', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { venue } = venueWith({ [`GET ${SEARCH}`]: appleSearch, 'GET /api/v1/market-data/instruments/1001/history/candles/desc/OneHour/150': { status: 400, body: { title: 'Bad interval' } } });
    await assert.rejects(venue.candles({ id: 'etoro:AAPL', venue: 'etoro', type: 'stock' }, '1h'), /use 1d/);
  } finally { restore(); }
});

test('clock: crypto never closes, stocks follow the NYSE calendar (Christmas closed)', async () => {
  const xmas = Date.UTC(2026, 11, 25, 16, 0);
  const { venue } = venueWith({}, { now: () => xmas });
  assert.deepEqual(await venue.clock({ type: 'crypto' }), { isOpen: true, nextOpen: null });
  const c = await venue.clock({ type: 'stock' });
  assert.equal(c.isOpen, false);
  assert.equal(c.nextOpen, Date.UTC(2026, 11, 28, 14, 30)); // Monday 9:30 New York
  const tuesday = Date.UTC(2026, 11, 8, 16, 0);
  const v2 = venueWith({}, { now: () => tuesday }).venue;
  assert.equal((await v2.clock({ type: 'stock' })).isOpen, true);
});

test('search: names give stock ids (other exchanges left out), X/USD gives the crypto id', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { fake, venue } = venueWith({ [`GET ${SEARCH}`]: (c) => (c.query.searchText
      ? { results: [{ instrumentId: 1001, internalSymbolFull: 'AAPL', displayname: 'Apple' }, { instrumentId: 5, internalSymbolFull: 'BARC.L', displayname: 'Barclays' }] }
      : { results: [{ instrumentId: 100000, internalSymbolFull: 'BTC', displayname: 'Bitcoin' }] }) });
    assert.deepEqual(await venue.search('apple'), [{ spec: 'etoro:AAPL', symbol: 'AAPL', exchange: '', currency: 'USD', name: 'Apple' }]);
    assert.deepEqual((await venue.search('btc / usd')).map(r => r.spec), ['etoro:BTC/USD']);
    assert.equal(fake.calls[1].query.internalSymbolFull, 'BTC');
  } finally { restore(); }
});

test('fees: an estimate (1 $ per stock order, 1% on crypto, none on CFDs) unless ETORO_FEE_PCT is set', () => {
  const restore = withKeys({ ETORO_FEE_PCT: undefined, ETORO_STOCK_COMMISSION: undefined });
  try {
    const { venue } = venueWith({});
    assert.deepEqual(venue.fees({ type: 'stock' }), { pct: 0, commission: { min: 1 }, fxPct: 0, source: 'estimate' });
    assert.equal(venue.fees({ type: 'cfd' }).commission, null);
    process.env.ETORO_STOCK_COMMISSION = '0';
    assert.equal(venue.fees({ type: 'stock' }).commission, null);
    assert.equal(venue.fees({ type: 'crypto' }).pct, 0.01);
    process.env.ETORO_FEE_PCT = '0.002';
    assert.deepEqual(venue.fees({ type: 'crypto' }), { pct: 0.002, commission: null, fxPct: 0, source: 'config' });
    process.env.ETORO_FEE_PCT = '5';
    assert.equal(venue.fees({ type: 'crypto' }).source, 'estimate', 'nonsense ignored');
  } finally { restore(); }
});

test('quotes: bid and ask of several assets in one read, matched by instrument id', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const { fake, venue } = venueWith({
      [`GET ${SEARCH}`]: appleSearch,
      'GET /api/v1/market-data/instruments/rates': { rates: [{ instrumentID: 1001, bid: 230, ask: 230.4, lastExecution: 230.2 }, { instrumentID: 5, bid: 1, ask: 2 }] },
    });
    const q = await venue.quotes([{ id: 'etoro:AAPL', venue: 'etoro' }]);
    assert.deepEqual([...q], [['etoro:AAPL', { bid: 230, ask: 230.4 }]]);
    assert.equal(fake.calls.at(-1).query.instrumentIds, '1001');
  } finally { restore(); }
});

test('replies: other spellings accepted, anything missing refused (never guessed)', () => {
  assert.deepEqual(readSearch({ data: { results: [{ InstrumentID: '7', SymbolFull: 'tsla', instrumentDisplayName: 'Tesla' }, { internalSymbolFull: 'X' }] } }), [{ instrumentId: 7, symbol: 'TSLA', name: 'Tesla', typeId: null }]);
  assert.throws(() => readSearch({ nothing: true }), ShapeError);

  const rates = readRates({ rates: [{ instrumentID: 1001, ask: 101, bid: 99 }, { instrumentId: 2, lastExecution: '5.5' }] });
  assert.equal(rates.get(1001).price, 100);
  assert.equal(rates.get(2).price, 5.5);
  assert.throws(() => readRates({ rates: [{ instrumentId: 1 }] }), ShapeError);

  const p = readPortfolio({ clientPortfolio: { credit: 950, positions: [{ positionID: 11, instrumentID: 1001, isBuy: true, units: 0.5, openRate: 200, stopLossRate: 180, openDateTime: '2026-12-01T10:00:00Z' }] } });
  assert.equal(p.credit, 950);
  assert.deepEqual(p.positions[0], { positionId: 11, instrumentId: 1001, isBuy: true, units: 0.5, openRate: 200, stopLossRate: 180, openedAt: Date.UTC(2026, 11, 1, 10), fees: 0 });
  assert.throws(() => readPortfolio({ positions: [{ positionId: 1, instrumentId: 1, units: 1, openRate: 1 }] }), ShapeError, 'no direction');
  assert.throws(() => readPortfolio({ positions: [{ positionId: 1, instrumentId: 1, isBuy: 'yes', units: 1, openRate: 1 }] }), ShapeError);
  assert.throws(() => readPortfolio('nope'), ShapeError);

  assert.deepEqual(readCash({ availableBalance: 100, totalBalance: 150 }), { available: 100, total: 150 });
  assert.throws(() => readCash({ equity: 3 }), ShapeError);
  assert.deepEqual(readOrder({ orderForOpen: { orderID: 55 } }), { orderId: '55', referenceId: null, positionId: null });
  assert.throws(() => readOrder({ ok: true }), ShapeError);
});

test('Test connection: profile, portfolio, a price and daily candles; reports what failed', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const routes = {
      'GET /api/v1/me': { demoCid: 1, realCid: 2, scopes: ['etoro-public:demo:read'] },
      'GET /api/v1/trading/info/demo/portfolio': { clientPortfolio: { positions: [] } },
      [`GET ${SEARCH}`]: appleSearch,
      'GET /api/v1/market-data/instruments/rates': { rates: [{ instrumentID: 1001, ask: 2, bid: 1 }] },
      'GET /api/v1/market-data/instruments/1001/history/candles/desc/OneDay/5': { candles: [{ fromDate: '2026-12-01T00:00:00Z', open: 1, high: 2, low: 1, close: 1.5 }] },
    };
    const { fake, venue } = venueWith(routes);
    const r = await testEtoro(venue);
    assert.equal(r.ok, true, r.detail);
    assert.match(r.detail, /Demo: keys accepted, 0 open positions/);
    assert.match(r.detail, /AAPL 1\.5, 1 daily candles/);
    assert.match(r.detail, /Candle sizes eToro accepts: 1d \(not: 1m, 5m, 15m, 30m, 1h, 4h; use an accepted size/);
    assert.ok(fake.calls.every(c => c.method === 'GET'), 'read-only');

    routes['GET /api/v1/market-data/instruments/1001/history/candles/desc/OneHour/5'] = routes['GET /api/v1/market-data/instruments/1001/history/candles/desc/OneDay/5'];
    assert.match((await testEtoro(venueWith(routes).venue)).detail, /accepts: 1d, 1h \(not: 1m, 5m, 15m, 30m, 4h/);

    routes['GET /api/v1/trading/info/demo/portfolio'] = { positions: [{ id: 1 }] };
    const bad = await testEtoro(venueWith(routes).venue);
    assert.equal(bad.ok, false);
    assert.match(bad.detail, /portfolio answer the bot does not recognise/);

    // a user key without access to the account: prices still work, the answer names the missing permission
    routes['GET /api/v1/me'] = { status: 403, body: { title: 'Forbidden' } };
    const denied = await testEtoro(venueWith(routes).venue);
    assert.equal(denied.ok, false);
    assert.match(denied.detail, /Demo: eToro refused to show this account \(HTTP 403\): the user key has no permission for the demo account/);
    assert.match(denied.detail, /etoro-public:demo:read and etoro-public:demo:write/);
    assert.match(denied.detail, /AAPL 1\.5, 1 daily candles/, 'the prices part still runs');
  } finally { restore(); }
});

test('plugin: registers the eToro venue and its Configuration card', () => {
  const added = { venues: [], cards: [] };
  register({ addVenue: (v) => added.venues.push(v), configCard: (c) => added.cards.push(c) });
  assert.equal(added.venues[0].id, 'etoro');
  assert.equal(typeof added.venues[0].test, 'function');
  assert.deepEqual(added.cards[0].fields.map(f => f.env), ['ETORO_API_KEY', 'ETORO_USER_KEY', 'ETORO_FEE_PCT', 'ETORO_STOCK_COMMISSION', 'ETORO_MIN_ORDER', 'ETORO_LIVE_API_KEY', 'ETORO_LIVE_USER_KEY']);
  assert.ok(added.cards[0].fields.filter(f => /KEY$/.test(f.env)).every(f => f.secret));
});

test('card: the key fields say which key is public and which is private; .env names unchanged', async () => {
  const { etoroCard } = await import('../card.js');
  const f = Object.fromEntries(etoroCard({ warning: '' }).fields.map(x => [x.env, x]));
  assert.equal(f.ETORO_API_KEY.label, 'Demo API key (public key)');
  assert.equal(f.ETORO_USER_KEY.label, 'Demo user key (private key)');
  assert.equal(f.ETORO_LIVE_API_KEY.label, 'Real-money API key (public key)');
  assert.equal(f.ETORO_LIVE_USER_KEY.label, 'Real-money user key (private key)');
  for (const k of ['ETORO_API_KEY', 'ETORO_USER_KEY', 'ETORO_LIVE_API_KEY', 'ETORO_LIVE_USER_KEY']) assert.equal(f[k].secret, true, `${k} is kept secret`);
});
