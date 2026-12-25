// currency-portfolios: the rows split into dollars, euro and the others, each one's share, and the server's latest
// euro rates (fake fetch, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import register, { PANEL } from '../index.js';
import { DEMO_RATE, LatestRates, REFRESH_MS, RETRY_MS } from '../../../brokers/latestRates.js';
import { cashByGroup, currencyOf, groupsFor, keepFor, netOf, pickCard, ratesNeeded, selectionOf, splitByCurrency } from '../ui/split.js';

const quoteOf = (id) => (id.includes('/') ? id.split('/').pop() : 'USD');
const DOLLARS = { id: 'USD', label: 'Dollars' };
const EURO = { id: 'EUR', label: 'Euro' };
const BOTH = groupsFor([DOLLARS, EURO]); // both currency plugins on
const split = (rows, quote, rates) => splitByCurrency(rows, BOTH, quote, rates);
const open = (symbol, o = {}) => ({ kind: 'open', symbol, live: false, qty: 1, exit: 100, gross: 10, buyFee: 1, sellFee: 1, carryFee: null, position: {}, ...o });
const closed = (symbol, net, o = {}) => ({ kind: 'closed', symbol, live: false, net, trade: {}, ...o });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('register: the portfolio-top panel and the rates route, which refuses anything but currency codes', async () => {
  const panels = []; const routes = {};
  register({ panel: (p) => panels.push(p), route: (m, p, fn) => { routes[`${m} ${p}`] = fn; }, config: { demo: true } });
  assert.deepEqual(panels, [PANEL]);
  const ask = async (ccys) => {
    const out = { code: 200 };
    await routes['get /currency-portfolios/rates']({ query: { ccys } }, { status(c) { out.code = c; return this; }, json(b) { out.body = b; } });
    return out;
  };
  assert.equal((await ask('USD')).body.rates.USD.rate, DEMO_RATE);
  for (const bad of ['', 'usd', 'USD,../x', undefined]) assert.equal((await ask(bad)).code, 400, String(bad));
});

test('currencyOf: stablecoins count as the currency they follow', () => {
  assert.deepEqual(['USDT', 'usdc', 'EURC', 'GBP', 'BTC'].map(currencyOf), ['USD', 'USD', 'EUR', 'GBP', 'BTC']);
});

test('netOf: after fees; broker stocks have account money turned back into their own currency', () => {
  assert.equal(netOf(open('kraken:BTC/EUR')), 8);
  assert.equal(netOf(open('kraken:BTC/EUR', { exit: null, gross: null })), null);
  near(netOf(open('ibkr:SAP/EUR', { position: { ccy: 'USD', fx: 2 } })), 9); // fees 2 $ = 1 €
  assert.equal(netOf(closed('kraken:BTC/EUR', 5)), 5);
  near(netOf(closed('ibkr:SAP/EUR', 5, { trade: { ccy: 'USD', exitFx: 1.25 } })), 4);
  assert.equal(netOf(closed('ibkr:SAP/EUR', 5, { trade: { ccy: 'USD' } })), null); // never guessed
});

test('splitByCurrency: dollars, euro, the others together; shares compared in euro', () => {
  const rows = [open('binance:BTC/USDT'), open('alpaca:AAPL'), open('kraken:ETH/EUR'), open('x:A/GBP', { exit: 50 }), closed('kraken:BTC/EUR', -3)];
  const [usd, eur, other] = split(rows, quoteOf, { USD: { rate: 0.5 }, GBP: { rate: 2 } });
  assert.deepEqual([usd.id, eur.id, other.id], ['USD', 'EUR', 'other']);
  assert.equal(usd.lines.length, 1); // USDT and USD together
  assert.deepEqual([usd.lines[0].open, usd.lines[0].value, usd.lines[0].openNet], [2, 200, 16]);
  assert.deepEqual([eur.lines[0].closed, eur.lines[0].closedNet], [1, -3]);
  assert.equal(other.lines[0].ccy, 'GBP');
  [usd, eur, other].forEach((g) => near(g.share, 1 / 3)); // 100 € each
});

test('splitByCurrency: no share without the rates or without open positions; no rate needed for euro only', () => {
  assert.ok(split([open('alpaca:AAPL'), open('k:A/EUR')], quoteOf).every((g) => g.share === null));
  // another currency without a rate does not hide the dollars and the euro
  const [usd, eur, other] = split([open('alpaca:AAPL'), open('k:A/EUR'), open('k:A/BTC')], quoteOf, { USD: { rate: 1 } });
  assert.deepEqual([usd.share, eur.share, other.share], [0.5, 0.5, null]);
  assert.ok(split([closed('alpaca:AAPL', 1)], quoteOf).every((g) => g.share === null));
  assert.equal(split([open('k:A/EUR'), closed('alpaca:AAPL', 1)], quoteOf)[1].share, 1);
});

test('splitByCurrency: a position without a price is counted as unknown', () => {
  const [usd] = split([open('alpaca:AAPL', { exit: null, gross: null })], quoteOf);
  assert.deepEqual([usd.lines[0].open, usd.lines[0].unknown, usd.lines[0].value], [1, 1, 0]);
});

test('ratesNeeded and keepFor', () => {
  assert.deepEqual(ratesNeeded([open('a:X/USDT'), open('a:Y/EUR'), closed('a:Z/GBP', 1), open('a:W/DOGE')], quoteOf), ['USD']);
  const keep = keepFor('USD', false, BOTH, quoteOf);
  assert.deepEqual([keep({ symbol: 'a:X/USDT' }), keep({ symbol: 'a:X/USDT', live: true }), keep({ symbol: 'a:X/EUR' })], [true, false, false]);
});

const csv = (rows) => `CURRENCY,CURRENCY_DENOM,TIME_PERIOD,OBS_VALUE\n${rows.join('\n')}`;

test('LatestRates: the newest day, kept until it is old; a currency the ECB lacks is left out', async () => {
  let now = Date.parse('2026-12-20T12:00:00Z'); let calls = 0;
  const fetch = async () => { calls += 1; return { ok: true, status: 200, text: async () => csv(['USD,EUR,2026-12-17,2', 'USD,EUR,2026-12-18,1.25']) }; };
  const r = new LatestRates({ fetch, now: () => now });
  assert.deepEqual(await r.get(['USD', 'EUR', 'BTC']), { rates: { USD: { rate: 0.8, day: '2026-12-18' } } });
  await r.get(['USD', 'BTC']);
  assert.equal(calls, 1);
  now += REFRESH_MS + 1;
  await r.get(['USD']);
  assert.equal(calls, 2);
});

test('LatestRates: a failed download keeps the last rate, says so and tries again soon', async () => {
  let now = Date.parse('2026-12-20T12:00:00Z'); let fail = false;
  const fetch = async () => { if (fail) throw new Error('offline'); return { ok: true, status: 200, text: async () => csv(['USD,EUR,2026-12-18,1.25']) }; };
  const r = new LatestRates({ fetch, now: () => now });
  await r.get(['USD']);
  fail = true; now += REFRESH_MS + 1;
  assert.deepEqual(await r.get(['USD']), { rates: { USD: { rate: 0.8, day: '2026-12-18' } }, error: 'ECB rates: offline' });
  fail = false; now += RETRY_MS + 1;
  assert.equal((await r.get(['USD'])).error, undefined);
});

test('pickCard: from all a click keeps one; then each click adds or removes; every card = all again', () => {
  const all = ['a', 'b', 'c'];
  assert.deepEqual(pickCard(null, 'b', all), ['b']);
  assert.deepEqual(pickCard(['b'], 'a', all), ['b', 'a']);
  assert.equal(pickCard(['b', 'a'], 'c', all), null);
  assert.deepEqual(pickCard(['b'], 'b', all), [], 'the last one off = none');
  assert.deepEqual(pickCard([], 'c', all), ['c']);
  assert.equal(pickCard(null, 'a', ['a']), null, 'a single card is always all');
});

test('selectionOf: rows by currency and paper / real money, assets by currency; none keeps nothing', () => {
  const quote = (id) => id.split('/')[1];
  const cards = [
    { id: 'paper-USD', group: 'USD', live: false, label: 'Dollars (paper)' },
    { id: 'paper-EUR', group: 'EUR', live: false, label: 'Euro (paper)' },
    { id: 'real-USD', group: 'USD', live: true, label: 'Dollars (real money)' },
  ];
  assert.equal(selectionOf(null, cards, BOTH, quote), null);
  const two = selectionOf(['paper-USD', 'paper-EUR'], cards, BOTH, quote);
  assert.equal(two.label, 'Dollars (paper), Euro (paper)');
  assert.deepEqual([two.keep({ symbol: 'x:BTC/USDT' }), two.keep({ symbol: 'x:BTC/USDT', live: true }), two.keep({ symbol: 'x:BTC/EUR' }), two.keep({ symbol: 'x:BTC/GBP' })], [true, false, true, false]);
  assert.deepEqual(['x:BTC/USDT', 'x:BTC/EUR', 'x:BTC/GBP'].map(two.keepAsset), [true, true, false]);
  const none = selectionOf([], cards, BOTH, quote);
  assert.deepEqual([none.keep({ symbol: 'x:BTC/EUR' }), none.keepAsset('x:BTC/EUR'), none.label], [false, false, 'no currency selected']);
});

test('a currency whose plugin is off is counted with the others; nothing is lost', () => {
  const rows = [open('alpaca:AAPL'), open('k:A/EUR'), closed('x:A/GBP', 2)];
  const rates = { USD: { rate: 1 } };
  const noEuro = groupsFor([DOLLARS]);
  const [usd, other] = splitByCurrency(rows, noEuro, quoteOf, rates);
  assert.deepEqual([usd.share, other.share, other.label], [0.5, 0.5, 'Other currencies']);
  assert.deepEqual(other.lines.map((l) => l.ccy), ['EUR', 'GBP']);
  const kept = selectionOf(['paper-other'], [{ id: 'paper-other', group: 'other', live: false, label: 'Other currencies' }], noEuro, quoteOf);
  assert.deepEqual([kept.keepAsset('k:A/EUR'), kept.keepAsset('alpaca:AAPL')], [true, false]);
  const [all, ...none] = splitByCurrency(rows, groupsFor([]), quoteOf, rates);
  assert.deepEqual([all.label, all.share, all.lines.length, none.length], ['All currencies', 1, 3, 0]);
});

test('cashByGroup: each paper cash on its card, together when they share one', () => {
  const wallets = [{ ccy: 'USD', cash: 5 }, { ccy: 'EUR', cash: 4 }];
  const text = (w) => `${w.cash} ${w.ccy}`;
  assert.deepEqual(cashByGroup(wallets, BOTH, text), { USD: '5 USD', EUR: '4 EUR' });
  assert.deepEqual(cashByGroup(wallets, groupsFor([DOLLARS]), text), { USD: '5 USD', other: '4 EUR' });
  assert.deepEqual(cashByGroup(wallets, groupsFor([]), text), { other: '5 USD + 4 EUR' });
});
