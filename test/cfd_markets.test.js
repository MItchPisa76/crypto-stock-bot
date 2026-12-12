// eToro CFD markets since 2.4.0: which ids are accepted, that they stay paper only, which calendar they use,
// and that the add dialog's saved list keeps their rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-cfd-${process.pid}.json`);

const { parseEtoro, cfdMarket, CFD_MARKETS, CFD_WORDS } = await import('../src/plugins/venue-etoro/ids.js');
const { LiveDesk } = await import('../src/live/liveDesk.js');
const { calendarFor } = await import('../src/calendar/exchanges.js');
const { MarketCatalog } = await import('../src/markets/index.js');

test('eToro CFD ids: indices, commodities and dollar pairs; eToro\'s own spelling kept for Brent', () => {
  assert.deepEqual(
    (({ type, market, symbol, etoroSymbol, currency }) => ({ type, market, symbol, etoroSymbol, currency }))(parseEtoro('cfd:eurooil')),
    { type: 'cfd', market: 'commodity', symbol: 'cfd:EUROOIL', etoroSymbol: 'EuroOIL', currency: 'USD' },
  );
  assert.equal(parseEtoro('cfd:OIL').etoroSymbol, 'OIL');
  assert.equal(parseEtoro('cfd:SPX500').market, 'index');
  assert.equal(parseEtoro('cfd:EURUSD').market, 'forex');
  assert.equal(cfdMarket('USDUSD'), null);
});

test('eToro CFD ids: markets not priced in dollars are refused (their currency is not known here)', () => {
  for (const id of ['cfd:EURGBP', 'cfd:USDJPY', 'cfd:GER40']) assert.throws(() => parseEtoro(id), /in dollars/, id);
});

test('eToro CFD search words exist only for listed markets', () => {
  for (const s of Object.keys(CFD_WORDS)) assert.ok(CFD_MARKETS[s], s);
  assert.match(CFD_WORDS.EUROOIL, /Brent/);
});

test('CFDs stay paper only: the live desk refuses them even with real money on', () => {
  const desk = new LiveDesk({ opts: { enabled: true, sandbox: false, maxOrder: 50, maxDailyLoss: 25, maxPositions: 2 } });
  assert.equal(desk.blockedReason({ venue: 'etoro', type: 'cfd', market: 'index' }), 'Real money is not available for CFDs yet: paper only.');
});

test('calendar: CFD pairs follow forex hours, CFD indices and commodities have no holiday rules', () => {
  assert.equal(calendarFor({ type: 'cfd', market: 'forex' }), 'FX');
  assert.equal(calendarFor({ type: 'cfd', market: 'index' }), null);
  assert.equal(calendarFor({ type: 'cfd', market: 'commodity' }), null);
});

test('add dialog list: CFD rows are kept in the saved copy after a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markets-cfd-'));
  try {
    const rows = [{ id: 'etoro:AAPL', symbol: 'AAPL' }, { id: 'etoro:cfd:EUROOIL', symbol: 'cfd:EUROOIL' }, { id: 'etoro:cfd:<x>', symbol: 'cfd:<x>' }];
    const a = new MarketCatalog({ dir, now: () => 1000, loaders: { etoro: async () => ({ assets: rows, volume: false }) } });
    await a.list('etoro');
    let n = 0;
    const b = new MarketCatalog({ dir, now: () => 2000, loaders: { etoro: async () => { n++; return { assets: [], volume: false }; } } });
    const got = await b.list('etoro');
    assert.equal(n, 0);
    assert.deepEqual(got.assets.map(r => r.symbol), ['AAPL', 'cfd:EUROOIL']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
