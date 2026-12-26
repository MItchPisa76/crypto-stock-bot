import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EtoroVenue } from '../venue.js';
import { listRows, readTypes } from '../list.js';
import { fakeEtoro, withKeys, DEMO_KEYS, noWait } from './fakeEtoro.js';

// instrument types as eToro's docs describe them: { instrumentTypes: [{ instrumentTypeID, instrumentTypeDescription }] }
const TYPES = { instrumentTypes: [
  { instrumentTypeID: 1, instrumentTypeDescription: 'Currencies' },
  { instrumentTypeID: 5, instrumentTypeDescription: 'Stocks' },
  { instrumentTypeID: 6, instrumentTypeDescription: 'ETF' },
  { instrumentTypeID: 10, instrumentTypeDescription: 'Crypto Currencies' },
] };
const item = (instrumentId, internalSymbolFull, instrumentTypeID, extra = {}) => ({ instrumentId, internalSymbolFull, displayname: `${internalSymbolFull} name`, instrumentTypeID, ...extra });

test('readTypes: stocks and ETFs are stocks, crypto by its name, currencies are CFDs; an unknown answer is refused', () => {
  const t = readTypes(TYPES);
  assert.deepEqual([...t.stock].sort(), [5, 6]);
  assert.deepEqual([...t.crypto], [10]);
  assert.deepEqual([...t.cfd], [1]);
  assert.throws(() => readTypes({ nothing: true }), /instrument types/);
  assert.throws(() => readTypes({ instrumentTypes: [{ instrumentTypeID: 2, instrumentTypeDescription: 'Bonds' }] }), /instrument types/);
});

test('listRows: keeps US and euro stocks, ETFs, coins and dollar CFDs the bot can add; leaves out the rest', () => {
  const { rows, total } = listRows({ totalItems: 10, items: [
    item(1001, 'AAPL', 5, { internalExchangeName: 'NASDAQ', currentRate: 190.5 }),
    item(3000, 'SPY', 6),
    item(100000, 'BTC', 10, { currentRate: 65000 }),
    item(2, 'EURUSD', 1),                                  // a currency CFD in dollars: addable
    item(3, 'USDJPY', 1),                                  // priced in yen: not addable
    item(4000, 'BARC.L', 5),                               // London: not addable
    item(4010, 'ENEL.MI', 5, { currentRate: 9.7 }),          // Milan, in euro: addable
    item(4011, 'AMZN.EUR', 5),                             // Amazon in euro: addable
    item(4001, 'OLD', 5, { isDelisted: true }),
    item(4002, 'HIDE', 5, { isHiddenFromClient: true }),
    item(4003, 'NOBUY', 5, { isBuyEnabled: false }),
    { instrumentTypeID: 5, displayname: 'no symbol' },
  ] }, readTypes(TYPES));
  assert.equal(total, 10);
  assert.deepEqual(rows.map(r => r.id), ['etoro:AAPL', 'etoro:SPY', 'etoro:BTC/USD', 'etoro:cfd:EURUSD', 'etoro:ENEL.MI', 'etoro:AMZN.EUR', 'etoro:NOBUY']);
  const [aapl, , btc, eurusd, enel, amzn, nobuy] = rows;
  assert.deepEqual([enel.quote, enel.exchange, enel.last], ['EUR', 'Borsa Italiana', 9.7]);
  assert.equal(amzn.quote, 'EUR');
  assert.equal(eurusd.type, 'cfd');
  assert.equal(eurusd.market, 'forex');
  assert.equal(aapl.type, 'stock');
  assert.equal(aapl.exchange, 'NASDAQ');
  assert.equal(aapl.last, 190.5);
  assert.equal(aapl.quote, 'USD');
  assert.equal(btc.type, 'crypto');
  assert.equal(btc.base, 'BTC');
  assert.equal(btc.exchange, null);
  assert.equal(nobuy.active, false, 'shown as not trading');
  assert.throws(() => listRows({ what: 1 }, readTypes(TYPES)), /instrument list/);
});

test('marketList: reads every page with the required fields, most viewed first', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const page1 = Array.from({ length: 1000 }, (_, i) => item(10_000 + i, `S${i}`, 5));
    const page2 = [item(1001, 'AAPL', 5), item(100000, 'BTC', 10)];
    const fake = fakeEtoro({
      'GET /api/v1/market-data/instrument-types': TYPES,
      'GET /api/v1/market-data/search': (c) => ({ totalItems: 1002, items: c.query.pageNumber === '1' ? page1 : page2 }),
    });
    const venue = new EtoroVenue({ fetchFn: fake.fetchFn, wait: noWait });
    const out = await venue.marketList();
    assert.equal(out.assets.length, 1002);
    assert.equal(out.volume, false);
    assert.ok(out.assets.some(r => r.id === 'etoro:BTC/USD'));
    const searches = fake.calls.filter(c => c.path === '/api/v1/market-data/search');
    assert.deepEqual(searches.map(c => c.query.pageNumber), ['1', '2'], 'stops after the last page');
    assert.match(searches[0].query.fields, /internalSymbolFull/);
    assert.equal(searches[0].query.sort, '-popularityUniques7Day');
    assert.equal(searches[0].headers['x-api-key'], 'demo-api-key');
    assert.ok(fake.calls.every(c => c.method === 'GET'), 'reads only');
  } finally { restore(); }
});

test('marketList: without keys a plain message, and no call is made', async () => {
  const restore = withKeys({ ETORO_API_KEY: undefined, ETORO_USER_KEY: undefined, ETORO_LIVE_API_KEY: undefined, ETORO_LIVE_USER_KEY: undefined });
  try {
    const fake = fakeEtoro({});
    const venue = new EtoroVenue({ fetchFn: fake.fetchFn, wait: noWait });
    await assert.rejects(venue.marketList(), (err) => err.plain === true && /Configuration section/.test(err.message));
    assert.equal(fake.calls.length, 0);
  } finally { restore(); }
});

test('demo list: made-up rows in the market list format', () => {
  const venue = new EtoroVenue({ wait: noWait });
  assert.ok(venue.demo.list.length >= 4);
  for (const r of venue.demo.list) {
    assert.equal(r.id, `etoro:${r.symbol}`);
    assert.doesNotThrow(() => venue.parse(r.symbol));
  }
});

test('marketList: the instruments route first (one read, filtered by type), no search needed', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    // the shape in eToro's route spec: { instrumentDisplayDatas: [{ instrumentID, instrumentDisplayName, instrumentTypeID, symbolFull, ... }] }
    const fake = fakeEtoro({
      'GET /api/v1/market-data/instrument-types': TYPES,
      'GET /api/v1/market-data/instruments': { instrumentDisplayDatas: [
        { instrumentID: 1001, instrumentDisplayName: 'Apple', instrumentTypeID: 5, exchangeID: 4, symbolFull: 'AAPL' },
        { instrumentID: 100000, instrumentDisplayName: 'Bitcoin', instrumentTypeID: 10, symbolFull: 'BTC' },
        { instrumentID: 9, instrumentDisplayName: 'Secret', instrumentTypeID: 5, symbolFull: 'INT', isInternalInstrument: true },
      ] },
    });
    const venue = new EtoroVenue({ fetchFn: fake.fetchFn, wait: noWait });
    const out = await venue.marketList();
    assert.deepEqual(out.assets.map(r => `${r.id} ${r.name}`), ['etoro:AAPL Apple', 'etoro:BTC/USD Bitcoin']);
    const call = fake.calls.find(c => c.path === '/api/v1/market-data/instruments');
    assert.equal(call.query.instrumentTypeIds, '5,6,10,1');
    assert.ok(!fake.calls.some(c => c.path === '/api/v1/market-data/search'));
  } finally { restore(); }
});

test('marketList: nothing usable from either route = a plain error that says what eToro sent', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const fake = fakeEtoro({
      'GET /api/v1/market-data/instrument-types': TYPES,
      'GET /api/v1/market-data/instruments': { instrumentDisplayDatas: [{ instrumentID: 3, instrumentTypeID: 1, symbolFull: 'USDJPY' }] },
      'GET /api/v1/market-data/search': { totalItems: 0, items: [] },
    });
    const venue = new EtoroVenue({ fetchFn: fake.fetchFn, wait: noWait });
    await assert.rejects(venue.marketList(), (err) => err.plain === true
      && /sent 1 instruments, but none/.test(err.message) && /5 stocks/.test(err.message) && /symbolFull/.test(err.message));
  } finally { restore(); }
});

test('adding an asset from the list uses its eToro id: no lookup, even if the search does not find it', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const fake = fakeEtoro({
      'GET /api/v1/market-data/instrument-types': TYPES,
      'GET /api/v1/market-data/instruments': { instrumentDisplayDatas: [{ instrumentID: 7777, instrumentDisplayName: 'Battalion Oil', instrumentTypeID: 5, symbolFull: 'BATL' }] },
      'GET /api/v1/market-data/search': { items: [] }, // the search index misses it
    });
    const venue = new EtoroVenue({ fetchFn: fake.fetchFn, wait: noWait });
    await venue.marketList();
    const d = await venue.resolve('BATL');
    assert.equal(d.instrumentId, 7777);
    assert.equal(d.name, 'Battalion Oil');
    assert.ok(!fake.calls.some(c => c.path === '/api/v1/market-data/search'), 'no search needed');
  } finally { restore(); }
});

test('resolve without the list: the search first, then the v2 instruments route by symbol, else "does not know"', async () => {
  const restore = withKeys(DEMO_KEYS);
  try {
    const fake = fakeEtoro({
      'GET /api/v1/market-data/search': { items: [] },
      // the shape in eToro's route spec: { results: [{ instrumentId, displayName, type, symbol, exchangeId }], pagination }
      'GET /api/v2/market-data/instruments': (c) => ({ results: c.query.symbols === 'COOT' ? [{ instrumentId: 8888, displayName: 'Australian Oilseeds', type: 'Stocks', symbol: 'COOT', exchangeId: 4 }] : [], pagination: { hasNext: false } }),
    });
    const venue = new EtoroVenue({ fetchFn: fake.fetchFn, wait: noWait });
    const d = await venue.resolve('COOT');
    assert.equal(d.instrumentId, 8888);
    assert.deepEqual(fake.calls.map(c => c.path), ['/api/v1/market-data/search', '/api/v2/market-data/instruments']);
    await assert.rejects(venue.resolve('ZZZZ'), /eToro does not know ZZZZ/);
  } finally { restore(); }
});
