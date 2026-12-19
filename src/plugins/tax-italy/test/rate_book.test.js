// The ECB rate book: the law's "rate of the day, or else of the nearest earlier day" (TUIR art. 9 c. 2),
// no rate before the ECB has published, downloads only for what trades wait for. Fake fetch, no network.
// Fixture: rates up to Thursday 2 April 2026, then Tuesday 7 April (TARGET closed Good Friday to Easter Monday).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RateBook, shiftDay } from '../rateBook.js';
import { realLots } from '../lots.js';

const CSV = fs.readFileSync(new URL('./fixtures/ecb-usd-gbp.csv', import.meta.url), 'utf8');
const NOW = Date.parse('2026-04-08T12:00:00Z'); // 14:00 in Rome: today's rate not out yet

function fakeFetch(body = CSV) {
  const calls = [];
  const fetch = async (url) => { calls.push(url); return { status: 200, ok: true, text: async () => body }; };
  return { calls, fetch };
}
const book = (opts = {}) => new RateBook({ file: null, now: () => NOW, ...opts });

test('shiftDay moves calendar days across months', () => {
  assert.equal(shiftDay('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
});

test('before a download: no rate, and the reason', () => {
  const b = book();
  assert.deepEqual(b.lookup('EUR', '2026-04-01'), { rate: 1, day: '2026-04-01' });
  assert.equal(b.lookup('USD', '2026-04-01').why, 'not downloaded yet');
  assert.equal(b.lookup('USD', '2026-04-08').why, 'the ECB has not published it yet');
});

test('a download covers the days the trades wait for, from 10 days before the first to today', async () => {
  const { calls, fetch } = fakeFetch();
  const b = book({ fetch });
  const res = await b.update([{ ccy: 'USD', day: '2026-04-04' }, { ccy: 'EUR', day: '2026-01-01' }, { ccy: 'USD', day: '2026-05-01' }]);
  assert.deepEqual(res, { updated: true, error: null });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /D\.USD\.EUR\.SP00\.A\?format=csvdata&startPeriod=2026-03-25&endPeriod=2026-04-08$/);
  assert.deepEqual(b.covered.USD, { from: '2026-03-25', to: '2026-04-07' }, 'today counts only once its rate is out');
});

test('the rate of the day, else of the nearest earlier day (weekend, Easter closure)', async () => {
  const b = book(fakeFetch());
  await b.update([{ ccy: 'USD', day: '2026-04-04' }], { force: true });
  assert.deepEqual(b.lookup('USD', '2026-04-07'), { rate: 0.625, day: '2026-04-07' });
  assert.deepEqual(b.lookup('USD', '2026-03-28'), { rate: 0.8, day: '2026-03-27' }); // Saturday
  for (const d of ['2026-04-03', '2026-04-04', '2026-04-05', '2026-04-06']) assert.deepEqual(b.lookup('USD', d), { rate: 1, day: '2026-04-02' }, d);
  assert.equal(b.lookup('USD', '2026-04-08').why, 'the ECB has not published it yet');
  assert.equal(b.lookup('USD', '2026-03-26').why, 'no ECB rate on or in the 10 days before it'); // before the first rate downloaded
});

test('a currency the ECB does not publish: settled, never asked again', async () => {
  const { calls, fetch } = fakeFetch();
  const b = book({ fetch });
  await b.update([{ ccy: 'BTC', day: '2026-04-01' }]);
  assert.equal(b.lookup('BTC', '2026-04-01').why, 'the ECB publishes no BTC rate');
  assert.equal(b.plan([{ ccy: 'BTC', day: '2026-04-01' }]), null);
  await b.update([{ ccy: 'BTC', day: '2026-04-01' }], { force: true });
  assert.equal(calls.length, 1);
});

test('automatic tries at most every 10 minutes; a failure keeps the rates already there', async () => {
  let now = NOW;
  let fail = false;
  const calls = [];
  const fetch = async (url) => { calls.push(url); if (fail) throw new Error('offline'); return { status: 200, ok: true, text: async () => CSV }; };
  const b = new RateBook({ file: null, now: () => now, fetch });
  await b.update([{ ccy: 'USD', day: '2026-04-02' }]);
  const later = [{ ccy: 'USD', day: '2026-04-08' }]; // today: not out yet, so still open
  fail = true;
  now += 60_000;
  assert.deepEqual(await b.update(later), { updated: false, error: null }); // too soon
  assert.equal(calls.length, 1);
  const res = await b.update(later, { force: true });
  assert.match(res.error, /could not be downloaded: offline/);
  assert.equal(b.lookup('USD', '2026-04-02').rate, 1);
  assert.equal(b.view().error, res.error);
});

test('saved and read back from its file', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tax-rates-')), 'rates.json');
  const b = book({ file, ...fakeFetch() });
  await b.update([{ ccy: 'USD', day: '2026-04-04' }]);
  const again = new RateBook({ file, now: () => NOW, fetch: () => { throw new Error('no download expected'); } });
  assert.deepEqual(again.lookup('USD', '2026-04-04'), { rate: 1, day: '2026-04-02' });
  assert.equal(again.plan([{ ccy: 'USD', day: '2026-04-04' }]), null);
  fs.writeFileSync(file, '{ broken');
  assert.equal(new RateBook({ file, now: () => NOW }).lookup('USD', '2026-04-04').why, 'not downloaded yet');
});

test('lots use the book: the day of the rate used, and what a lot waits for', async () => {
  const b = book(fakeFetch());
  const assets = { 'alpaca:AAPL': { id: 'alpaca:AAPL', symbol: 'AAPL', type: 'stock' } };
  const trades = [
    { side: 'buy', symbol: 'alpaca:AAPL', price: 100, qty: 1, fee: 0, time: Date.parse('2026-03-27T15:00:00Z') },
    { side: 'sell', symbol: 'alpaca:AAPL', price: 100, qty: 1, fee: 0, time: Date.parse('2026-04-04T15:00:00Z') },
  ];
  const rates = (ccy, day) => b.lookup(ccy, day);
  const [waiting] = realLots(trades, { assets, rates });
  assert.match(waiting.missing, /no USD to euro rate for 2026-03-27 and 2026-04-04 \(not downloaded yet\)/);
  assert.deepEqual(waiting.rateNeeds, [{ ccy: 'USD', day: '2026-03-27' }, { ccy: 'USD', day: '2026-04-04' }]);
  await b.update(waiting.rateNeeds);
  const [lot] = realLots(trades, { assets, rates });
  assert.deepEqual(lot.sellRate, { rate: 1, day: '2026-04-02', asked: '2026-04-04' });
  assert.deepEqual(lot.buyRate, { rate: 0.8, day: '2026-03-27', asked: '2026-03-27' });
  assert.ok(Math.abs(lot.gainEur - 20) < 1e-9); // 100 $ at 1 € less 100 $ at 0.8 €
});

test('the monthly average for quadro RW: the mean of the ECB quotes of the month, only once the month is over', () => {
  const book = new RateBook({ file: null, fetch: async () => { throw new Error('no download'); }, now: () => Date.parse('2026-04-08T12:00:00Z') });
  book.rates = { USD: { '2026-03-27': 0.8, '2026-03-30': 1, '2026-04-02': 1, '2026-04-07': 0.625 } }; // quotes 1.25, 1, 1, 1.6
  book.covered = { USD: { from: '2026-03-01', to: '2026-04-07' } };
  const m = book.monthAverage('USD', '2026-03-31');
  assert.equal(m.day, '2026-03');
  assert.ok(Math.abs(m.rate - 1 / 1.125) < 1e-12, 'the mean of 1.25 and 1, as euro per dollar');
  assert.match(book.monthAverage('USD', '2026-04-15').why, /2026-04 is not over yet/);
  const partial = book.monthAverage('USD', '2026-04-15', { partial: true });
  assert.ok(Math.abs(partial.rate - 1 / 1.3) < 1e-12);
  assert.equal(partial.partial, true);
  assert.match(book.monthAverage('USD', '2026-02-10').why, /not downloaded yet/);
  assert.deepEqual(book.monthAverage('EUR', '2026-02-10'), { rate: 1, day: '2026-02' });
});
