// entry-euro: the entry value in euro (size x entry price) from the row's own currency, the paper account's rate
// or the ECB rate of the opening day, and the server's rate store (fake fetch, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import register, { PANEL } from '../index.js';
import { EuroRates, DEMO_RATE, LOOKBACK_DAYS, REFRESH_MS } from '../rates.js';
import { currencyOf, entryEuro, howText, rateOn } from '../ui/euro.js';

const day = (s) => Date.parse(`${s}T12:00:00Z`);

test('register: the ledger-entry panel and the rates route', () => {
  const panels = []; const routes = [];
  register({ panel: (p) => panels.push(p), route: (m, p) => routes.push(`${m} ${p}`), config: { demo: true } });
  assert.deepEqual(panels, [PANEL]);
  assert.deepEqual(routes, ['get /entry-euro']);
});

test('currencyOf: dollar stablecoins are dollars, a coin is not a currency', () => {
  assert.equal(currencyOf('USDT'), 'USD');
  assert.equal(currencyOf('usdc'), 'USD');
  assert.equal(currencyOf('EUR'), 'EUR');
  assert.equal(currencyOf('USD'), 'USD');
  assert.equal(currencyOf('BTC'), 'BTC'); // three letters: asked, the ECB has none, so no value
  assert.equal(currencyOf('DOGE'), null);
  assert.equal(currencyOf(''), null);
});

test('rateOn: the day, else the nearest earlier one within 10 days', () => {
  const rates = { '2026-12-18': 0.95 }; // a Friday
  assert.deepEqual(rateOn(rates, '2026-12-18'), { rate: 0.95, day: '2026-12-18' });
  assert.deepEqual(rateOn(rates, '2026-12-20'), { rate: 0.95, day: '2026-12-18' }); // Sunday
  assert.equal(rateOn(rates, '2026-12-17'), null); // never a later day
  assert.equal(rateOn(rates, '2026-12-29'), null); // 11 days on
  assert.equal(rateOn(null, '2026-12-18'), null);
});

test('entryEuro: in euro already = size x entry', () => {
  const a = entryEuro({ qty: 2, entry: 50, openedAt: day('2026-12-18') }, { ccy: 'EUR', account: 'USD' });
  assert.deepEqual(a, { value: 100, how: 'euro' });
  assert.equal(howText(a, 'EUR'), 'Size x entry price');
});

test('entryEuro: a euro paper account uses the rate of its own buy', () => {
  const a = entryEuro({ qty: 10, entry: 100, openedAt: day('2026-12-18') }, { ccy: 'USD', account: 'EUR', fx: 0.9, table: { rates: { '2026-12-18': 0.5 } } });
  assert.equal(a.how, 'account');
  assert.ok(Math.abs(a.value - 900) < 1e-9);
});

test('entryEuro: else the ECB rate of the opening day (a weekend = the Friday before)', () => {
  const table = { rates: { '2026-12-18': 0.95 } };
  const a = entryEuro({ qty: 10, entry: 100, openedAt: day('2026-12-20') }, { ccy: 'USD', account: 'USD', table });
  assert.equal(a.how, 'ecb');
  assert.equal(a.rateDay, '2026-12-18');
  assert.ok(Math.abs(a.value - 950) < 1e-9);
  assert.equal(howText(a, 'USD'), 'Size x entry price, at the ECB USD rate of 2026-12-18');
  // the account's own rate is used only for a euro account
  assert.equal(entryEuro({ qty: 10, entry: 100, openedAt: day('2026-12-18') }, { ccy: 'USD', account: 'USD', fx: 0.5, table }).how, 'ecb');
});

test('entryEuro: a fixed rate (demo), and no value when something is missing', () => {
  assert.ok(Math.abs(entryEuro({ qty: 1, entry: 100, openedAt: 1 }, { ccy: 'USD', table: { fixed: DEMO_RATE } }).value - 92) < 1e-9);
  assert.equal(entryEuro({ qty: 1, entry: 100, openedAt: 1 }, { ccy: 'USD' }).why, 'loading the euro rate');
  assert.equal(entryEuro({ qty: 0, entry: 100 }, { ccy: 'USD' }).value, null);
  assert.equal(entryEuro({ qty: 1, entry: 100 }, { ccy: null }).value, null);
  assert.equal(entryEuro({ qty: 1, entry: 100, openedAt: day('2026-12-18') }, { ccy: 'USD', table: { rates: {}, error: 'ECB rates: down' } }).why, 'ECB rates: down');
  assert.match(entryEuro({ qty: 1, entry: 100, openedAt: day('2026-12-18') }, { ccy: 'USD', table: { rates: {} } }).why, /no ECB USD rate/);
});

const CSV = 'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXRATE_TYPE,SERIES_VARIATION,TIME_PERIOD,OBS_VALUE\nEXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-18,1.25\n';
const fakeFetch = (calls) => async (url) => { calls.push(url); return { ok: true, status: 200, text: async () => CSV }; };

test('EuroRates: one download from a little before the day asked, then from memory', async () => {
  const calls = [];
  let now = day('2026-12-21');
  const r = new EuroRates({ fetch: fakeFetch(calls), now: () => now });
  const a = await r.get('USD', '2026-12-18');
  assert.deepEqual(a, { ccy: 'USD', rates: { '2026-12-18': 0.8 } });
  assert.equal(calls.length, 1);
  assert.match(calls[0], new RegExp(`startPeriod=2026-12-0${18 - LOOKBACK_DAYS}&endPeriod=2026-12-21`));
  await r.get('USD', '2026-12-19'); // covered
  assert.equal(calls.length, 1);
  await r.get('USD', '2026-11-01'); // earlier: asked again from there
  assert.equal(calls.length, 2);
  now += REFRESH_MS + 1; // new days
  await r.get('USD', '2026-12-18');
  assert.equal(calls.length, 3);
  assert.match(calls[2], /startPeriod=2026-10-22/); // keeps the earliest day it had
});

test('EuroRates: euro and demo need no download; a failed download says so', async () => {
  const calls = [];
  assert.deepEqual(await new EuroRates({ fetch: fakeFetch(calls) }).get('EUR', '2026-12-18'), { ccy: 'EUR', fixed: 1 });
  assert.equal((await new EuroRates({ fetch: fakeFetch(calls), demo: true }).get('USD', '2026-12-18')).fixed, DEMO_RATE);
  assert.equal(calls.length, 0);
  const down = new EuroRates({ fetch: async () => ({ ok: false, status: 503, statusText: 'Unavailable' }) });
  const a = await down.get('USD', '2026-12-18');
  assert.deepEqual(a.rates, {});
  assert.match(a.error, /ECB rates: the ECB answered 503/);
});
