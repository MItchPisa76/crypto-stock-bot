import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  MarketCatalog, cryptoRows, cryptoLoader, alpacaLoader, forexLoader, filterRows, sortRows, quotesOf, markAdded, isLeveragedToken, plainError,
} from '../src/markets/index.js';
import { demoCryptoList, demoStockList } from '../src/markets/demo.js';

const mk = (symbol, extra = {}) => { const [base, quote] = symbol.split('/'); return { symbol, base, quote, spot: true, type: 'spot', active: true, ...extra }; };
const MARKETS = {
  'BTC/USDT': mk('BTC/USDT', { taker: 0.001, maker: 0.0008, limits: { cost: { min: 5 }, amount: { min: 0.00001 } } }),
  'ETH/USDT': mk('ETH/USDT', { taker: 'free', limits: { cost: { min: -1 } } }),
  'ETH/EUR': mk('ETH/EUR'),
  'SOL/USDC': mk('SOL/USDC'),
  'LUNA/USDT': mk('LUNA/USDT', { active: false }),
  'BTCUP/USDT': mk('BTCUP/USDT'),
  'JUP/USDT': mk('JUP/USDT'), // ends in UP, but "J" is not a coin: a normal token
  'BTC/USDT:USDT': { symbol: 'BTC/USDT:USDT', base: 'BTC', quote: 'USDT', spot: false, swap: true, contract: true, type: 'swap', active: true },
  'ETH/USDT:USDT-261225': { symbol: 'ETH/USDT:USDT-261225', base: 'ETH', quote: 'USDT', spot: false, future: true, contract: true, type: 'future', active: true },
  'BTC/USD:BTC-261225-100000-C': { symbol: 'BTC/USD:BTC-261225-100000-C', base: 'BTC', quote: 'USD', spot: false, option: true, type: 'option', active: true },
  '<img src=x>/USDT': mk('<img src=x>/USDT'),
  'btc/usdt': mk('btc/usdt'),
};
const TICKERS = {
  'BTC/USDT': { last: 90000, quoteVolume: 2e9, percentage: 2.5, high: 91000, low: 88000 },
  'ETH/USDT': { last: 3000, quoteVolume: 9e8, percentage: 'NaN', high: -5 },
  'ETH/EUR': { last: 2800, baseVolume: 1000, last2: 0 }, // no quoteVolume: base volume x price
  'SOL/USDC': { last: 190, quoteVolume: 'lots' },          // junk: unknown
  'EUR/USDT': { last: 1.1 },
  'BTCUP/USDT': { last: 5, quoteVolume: 1e6 },
  'JUP/USDT': { last: 1, quoteVolume: 5e6 },
};

test('markets: only spot pairs, never futures, swaps or options; junk symbols dropped', () => {
  const rows = cryptoRows('binance', MARKETS, TICKERS, { BTC: { name: 'Bitcoin' }, ETH: { name: 'ETH' } });
  const syms = rows.map(r => r.symbol).sort();
  assert.deepEqual(syms, ['BTC/USDT', 'BTCUP/USDT', 'ETH/EUR', 'ETH/USDT', 'JUP/USDT', 'LUNA/USDT', 'SOL/USDC']);
  const by = Object.fromEntries(rows.map(r => [r.symbol, r]));
  assert.equal(by['BTC/USDT'].id, 'binance:BTC/USDT');
  assert.equal(by['BTC/USDT'].name, 'Bitcoin');
  assert.equal(by['ETH/USDT'].name, null, 'a name equal to the ticker adds nothing');
  assert.equal(by['BTCUP/USDT'].type, 'leveraged');
  assert.equal(by['JUP/USDT'].type, 'spot');
  assert.equal(by['LUNA/USDT'].active, false);
  assert.equal(by['ETH/EUR'].volume24h, 2.8e6);
  assert.ok(Math.abs(by['ETH/EUR'].volumeUsd - 3.08e6) < 1, 'EUR volume converted with EUR/USDT');
  assert.equal(by['SOL/USDC'].volume24h, null);
  assert.equal(by['BTC/USDT'].volumeUsd, 2e9);
});

test('markets: price, 24h change and range, fees and minimum order; junk becomes unknown', () => {
  const by = Object.fromEntries(cryptoRows('binance', MARKETS, TICKERS).map(r => [r.symbol, r]));
  const b = by['BTC/USDT'];
  assert.deepEqual([b.last, b.change24h, b.high24h, b.low24h, b.takerFee, b.makerFee, b.minCost, b.minAmount], [90000, 2.5, 91000, 88000, 0.001, 0.0008, 5, 0.00001]);
  const e = by['ETH/USDT'];
  assert.deepEqual([e.last, e.change24h, e.high24h, e.takerFee, e.minCost], [3000, null, null, null, null]);
  const n = cryptoRows('binance', MARKETS, null)[0];
  assert.equal(n.last, null, 'no tickers: no price');
});

test('markets: leveraged tokens need the rest of the name to be a coin', () => {
  const bases = new Set(['BTC', 'ETH', 'SYR']);
  assert.equal(isLeveragedToken('BTCUP', bases), true);
  assert.equal(isLeveragedToken('ETH3L', bases), true);
  assert.equal(isLeveragedToken('ETHBEAR', bases), true);
  assert.equal(isLeveragedToken('JUP', bases), false);
  assert.equal(isLeveragedToken('SUSHIUP', bases), false);
});

test('markets: spot-only filter, quote filter, text search', () => {
  const rows = cryptoRows('binance', MARKETS, TICKERS);
  assert.deepEqual(filterRows(rows).map(r => r.symbol).sort(), ['BTC/USDT', 'ETH/EUR', 'ETH/USDT', 'JUP/USDT', 'SOL/USDC']);
  assert.equal(filterRows(rows, { spotOnly: false }).length, 7);
  assert.deepEqual(filterRows(rows, { quote: 'EUR' }).map(r => r.symbol), ['ETH/EUR']);
  assert.deepEqual(filterRows(rows, { q: 'eth', quote: 'USDT' }).map(r => r.symbol), ['ETH/USDT']);
  assert.deepEqual(quotesOf(rows).map(q => q.quote), ['USDT', 'EUR', 'USDC']);
});

test('markets: most traded first (unknown volumes last), or A to Z', () => {
  const rows = filterRows(cryptoRows('binance', MARKETS, TICKERS));
  assert.deepEqual(sortRows(rows).map(r => r.symbol), ['BTC/USDT', 'ETH/USDT', 'JUP/USDT', 'ETH/EUR', 'SOL/USDC']);
  assert.deepEqual(sortRows(rows, 'az').map(r => r.symbol), ['BTC/USDT', 'ETH/EUR', 'ETH/USDT', 'JUP/USDT', 'SOL/USDC']);
});

test('markets: rows already in the list are flagged', () => {
  const rows = markAdded(cryptoRows('binance', MARKETS), ['binance:ETH/USDT', 'kraken:BTC/USDT']);
  assert.deepEqual(rows.filter(r => r.added).map(r => r.id), ['binance:ETH/USDT']);
});

/** Fake ccxt exchange: counts calls, optional tickers. */
function fakeExchange({ tickers = TICKERS, hasTickers = true, failMarkets = null, failTickers = null } = {}) {
  const calls = { markets: 0, tickers: 0 };
  const ex = {
    has: { fetchTickers: hasTickers },
    currencies: {},
    async loadMarkets() { calls.markets++; if (failMarkets) throw failMarkets; return MARKETS; },
    async fetchTickers() { calls.tickers++; if (failTickers) throw failTickers; return tickers; },
  };
  return { ex, calls };
}

test('markets: crypto loader adds volumes when the exchange has cheap tickers, otherwise none', async () => {
  const a = fakeExchange();
  const withVol = await cryptoLoader('binance', { make: () => a.ex })();
  assert.equal(withVol.volume, true);
  assert.equal(a.calls.tickers, 1);

  const b = fakeExchange({ hasTickers: false });
  const noVol = await cryptoLoader('binance', { make: () => b.ex })();
  assert.equal(noVol.volume, false);
  assert.equal(b.calls.tickers, 0);
  assert.ok(noVol.assets.every(r => r.volume24h === null));

  const c = fakeExchange({ failTickers: new Error('429 Too Many Requests') });
  const failed = await cryptoLoader('binance', { make: () => c.ex })();
  assert.equal(failed.volume, false, 'prices failing still gives the list');
  assert.equal(failed.assets.length, 7);

  const d = fakeExchange();
  await cryptoLoader('someexchange', { make: () => d.ex })();
  assert.equal(d.calls.tickers, 0, 'unknown exchanges: no ticker call, the list is A to Z');
});

test('markets: cache for an hour, one download for concurrent requests', async () => {
  let t = 0;
  let n = 0;
  let release;
  const gate = new Promise(r => { release = r; });
  const cat = new MarketCatalog({ now: () => t, loaders: { binance: async () => { n++; await gate; return { assets: [{ id: 'binance:BTC/USDT', symbol: 'BTC/USDT' }], volume: false }; } } });
  const p1 = cat.list('binance');
  const p2 = cat.list('binance');
  release();
  const [a, b] = await Promise.all([p1, p2]);
  assert.equal(n, 1);
  assert.equal(a, b);
  t = 30 * 60_000;
  await cat.list('binance');
  assert.equal(n, 1, 'still fresh after 30 minutes');
  await cat.list('binance', { refresh: true });
  assert.equal(n, 2, 'refresh after 5 minutes asks again');
  await cat.list('binance', { refresh: true });
  assert.equal(n, 2, 'but not twice in a row');
  t += 61 * 60_000;
  await cat.list('binance');
  assert.equal(n, 3, 'expired after an hour');
  await assert.rejects(cat.list('nope'), /No list/);
});

test('markets: an unreachable exchange gives a plain reason, is not asked again for a minute, and an older list is kept', async () => {
  let t = 0;
  let n = 0;
  let fail = true;
  const cat = new MarketCatalog({
    now: () => t,
    loaders: { binance: async () => { n++; if (fail) throw new Error('binance GET https://api.binance.com/api/v3/exchangeInfo 451 Service unavailable from a restricted location'); return { assets: [], volume: false }; } },
  });
  await assert.rejects(cat.list('binance'), /Could not load the list from Binance: it refuses connections from where you are \(blocked in your country or region\)\./);
  await assert.rejects(cat.list('binance'), /blocked/);
  assert.equal(n, 1, 'the failure is remembered for a minute');
  t = 61_000;
  fail = false;
  const ok = await cat.list('binance');
  assert.equal(n, 2);
  assert.equal(ok.stale, undefined);
  t += 2 * 60 * 60_000;
  fail = true;
  const old = await cat.list('binance');
  assert.equal(old.stale, true, 'the older list is still shown');
  assert.match(old.message, /blocked/);

  assert.match(plainError('kraken', new Error('getaddrinfo ENOTFOUND api.kraken.com')), /^Could not load the list from Kraken: can't find the server/);
  assert.match(plainError('okx', new Error('no answer within 45 s (market list)')), /did not answer in time/);
});

test('markets: disk copy is used after a restart and checked like exchange data', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markets-'));
  try {
    const a = new MarketCatalog({ dir, now: () => 1000, loaders: { kraken: async () => ({ assets: [{ id: 'kraken:BTC/USD', symbol: 'BTC/USD' }], volume: false }) } });
    await a.list('kraken');
    const file = path.join(dir, 'kraken.json');
    assert.ok(fs.existsSync(file));
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.v, 2);
    saved.assets.push({ id: 'kraken:<b>x</b>', symbol: '<b>x</b>' });
    fs.writeFileSync(file, JSON.stringify(saved));
    let n = 0;
    const b = new MarketCatalog({ dir, now: () => 2000, loaders: { kraken: async () => { n++; return { assets: [], volume: false }; } } });
    const got = await b.list('kraken');
    assert.equal(n, 0, 'no download: the saved list is fresh');
    assert.deepEqual(got.assets.map(r => r.symbol), ['BTC/USD']);
    fs.writeFileSync(file, JSON.stringify({ ...saved, v: 1 }));
    const c = new MarketCatalog({ dir, now: () => 2000, loaders: { kraken: async () => { n++; return { assets: [], volume: false }; } } });
    await c.list('kraken');
    assert.equal(n, 1, 'a list saved by an older version is downloaded again');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('markets: Alpaca list = active, tradable US stocks; missing keys say so', async () => {
  let seen;
  const fetchFn = async (url, opts) => {
    seen = { url, headers: opts.headers };
    return {
      ok: true,
      json: async () => [
        { symbol: 'AAPL', name: 'Apple Inc. Common Stock', exchange: 'NASDAQ', status: 'active', tradable: true, fractionable: true },
        { symbol: 'BRK.B', name: 'Berkshire Hathaway', exchange: 'NYSE', status: 'active', tradable: true },
        { symbol: 'OLD', name: 'Not tradable', exchange: 'NYSE', status: 'active', tradable: false },
        { symbol: 'PINK', name: 'Over the counter', exchange: 'OTC', status: 'active', tradable: true },
        { symbol: 'x; rm -rf /', name: 'bad', exchange: 'NYSE', status: 'active', tradable: true },
        { symbol: 'AAPL', name: 'duplicate', exchange: 'NASDAQ', status: 'active', tradable: true },
      ],
    };
  };
  const out = await alpacaLoader({ fetchFn, keys: () => ({ apiKey: 'k', secret: 's', paper: true }) })();
  assert.deepEqual(out.assets.map(r => r.id), ['alpaca:AAPL', 'alpaca:BRK.B']);
  assert.equal(out.assets[0].quote, 'USD');
  assert.deepEqual(out.assets.map(r => [r.exchange, r.fractionable]), [['NASDAQ', true], ['NYSE', false]]);
  assert.match(seen.url, /^https:\/\/paper-api\.alpaca\.markets\/v2\/assets\?status=active&asset_class=us_equity$/);
  assert.equal(seen.headers['APCA-API-KEY-ID'], 'k');

  const cat = new MarketCatalog({ loaders: { alpaca: alpacaLoader({ fetchFn, keys: () => ({ apiKey: '', secret: '' }) }) } });
  await assert.rejects(cat.list('alpaca'), /needs ALPACA_API_KEY and ALPACA_SECRET_KEY .* type a ticker yourself/);

  const down = new MarketCatalog({ loaders: { alpaca: alpacaLoader({ fetchFn: async () => ({ ok: false, status: 503 }), keys: () => ({ apiKey: 'k', secret: 's' }) }) } });
  await assert.rejects(down.list('alpaca'), /Could not load the list from Alpaca: the server has a problem on its side/);
});

test('markets: forex is a short curated list; demo lists need no network', async () => {
  const fx = await forexLoader()();
  assert.ok(fx.curated && fx.note);
  assert.equal(fx.assets.find(r => r.id === 'oanda:EUR/USD').name, 'Euro / US dollar');
  const demo = demoCryptoList('binance');
  assert.ok(demo.assets.length > 50);
  assert.ok(demo.assets.some(r => r.type === 'leveraged') && demo.assets.some(r => !r.active));
  assert.equal(sortRows(filterRows(demo.assets))[0].symbol, 'BTC/USDT');
  assert.ok(demoCryptoList('coinbase').assets.some(r => r.symbol === 'BTC/USD'));
  assert.ok(demoStockList().assets.some(r => r.id === 'alpaca:AAPL'));
});

test('market hours: US stocks, forex weekend, crypto always, Alpaca clock with holidays', async () => {
  const { stockHours, forexHours, alpacaHours, CRYPTO_HOURS } = await import('../src/markets/hours.js');
  const at = (s) => Date.parse(s);
  // Monday 2026-12-07 15:00 UTC = 10:00 New York: open, closes 16:00 NY = 21:00 UTC
  let h = stockHours(at('2026-12-07T15:00:00Z'));
  assert.equal(h.open, true);
  assert.equal(h.nextClose, at('2026-12-07T21:00:00Z'));
  // Saturday: closed, opens Monday 9:30 NY = 14:30 UTC
  h = stockHours(at('2026-12-12T12:00:00Z'));
  assert.equal(h.open, false);
  assert.equal(h.nextOpen, at('2026-12-14T14:30:00Z'));
  // before the open on a weekday, and summer time (EDT: 9:30 NY = 13:30 UTC)
  assert.equal(stockHours(at('2026-07-06T12:00:00Z')).nextOpen, at('2026-07-06T13:30:00Z'));

  // forex: Wednesday open until Friday 17:00 NY (22:00 UTC in winter)
  h = forexHours(at('2026-12-09T12:00:00Z'));
  assert.equal(h.open, true);
  assert.equal(h.nextClose, at('2026-12-11T22:00:00Z'));
  // Saturday: closed until Sunday 17:00 NY
  h = forexHours(at('2026-12-12T12:00:00Z'));
  assert.equal(h.open, false);
  assert.equal(h.nextOpen, at('2026-12-13T22:00:00Z'));
  // Friday after the close, and Sunday after the open
  assert.equal(forexHours(at('2026-12-11T23:00:00Z')).open, false);
  assert.equal(forexHours(at('2026-12-13T23:00:00Z')).open, true);

  assert.equal(CRYPTO_HOURS.always, true);

  // a holiday: Alpaca says closed on a weekday
  const holiday = await alpacaHours(async () => ({ isOpen: false, nextOpen: '2026-12-28T09:30:00-05:00', nextClose: '2026-12-28T16:00:00-05:00' }), at('2026-12-25T15:00:00Z'));
  assert.deepEqual([holiday.open, holiday.nextOpen, holiday.holidays], [false, at('2026-12-28T14:30:00Z'), true]);
  const fallback = await alpacaHours(async () => { throw new Error('keys'); }, at('2026-12-07T15:00:00Z'));
  assert.deepEqual([fallback.open, fallback.holidays], [true, false]);
});

test('markets: a list saved before the start (staleBefore) is downloaded again, and kept only if that fails', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markets-'));
  try {
    const a = new MarketCatalog({ dir, now: () => 1000, loaders: { kraken: async () => ({ assets: [{ id: 'kraken:BTC/USD', symbol: 'BTC/USD' }], volume: false }) } });
    await a.list('kraken');
    let n = 0;
    let fail = false;
    const loaders = { kraken: async () => { n++; if (fail) throw new Error('getaddrinfo ENOTFOUND api.kraken.com'); return { assets: [{ id: 'kraken:ETH/USD', symbol: 'ETH/USD' }], volume: false }; } };
    const b = new MarketCatalog({ dir, now: () => 2000, staleBefore: 1500, loaders });
    const got = await b.list('kraken');
    assert.equal(n, 1, 'downloaded again although the saved list is less than an hour old');
    assert.deepEqual(got.assets.map(r => r.symbol), ['ETH/USD']);
    fs.writeFileSync(path.join(dir, 'kraken.json'), JSON.stringify({ v: 2, exchange: 'kraken', updatedAt: 1000, assets: [{ id: 'kraken:BTC/USD', symbol: 'BTC/USD' }], volume: false }));
    fail = true;
    const c = new MarketCatalog({ dir, now: () => 2000, staleBefore: 1500, loaders });
    const old = await c.list('kraken');
    assert.equal(old.stale, true, 'the saved list is shown when the download fails');
    assert.deepEqual(old.assets.map(r => r.symbol), ['BTC/USD']);
    const d = new MarketCatalog({ dir, now: () => 2000, loaders });
    n = 0;
    await d.list('kraken');
    assert.equal(n, 0, 'without staleBefore a fresh saved list is used as before');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('markets: forget() drops a remembered failure, so new keys are used at once; the old list stays the fallback', async () => {
  let keys = false;
  let n = 0;
  const cat = new MarketCatalog({ now: () => 1000, loaders: { etoro: async () => { n++; if (!keys) throw Object.assign(new Error('Add the keys first'), { plain: true }); return { assets: [{ id: 'etoro:AAPL', symbol: 'AAPL' }], volume: false }; } } });
  await assert.rejects(cat.list('etoro'), /Add the keys first/);
  keys = true;
  await assert.rejects(cat.list('etoro'), /Add the keys first/, 'the failure is remembered for a minute');
  assert.equal(n, 1);
  cat.forget('etoro');
  const got = await cat.list('etoro');
  assert.equal(n, 2);
  assert.deepEqual(got.assets.map(r => r.symbol), ['AAPL']);
  cat.forget('etoro');
  keys = false;
  const old = await cat.list('etoro');
  assert.equal(n, 3, 'downloaded again after forget()');
  assert.equal(old.stale, true, 'the list in memory is shown when that fails');
  cat.forget('nothing-here'); // no list, no error
});
