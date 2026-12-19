// IVAFE and IVCA (DL 201/2011 art. 19; L. 197/2022) and the quadro RW lines: rate x end value x days / days in the
// year x share; values in euro at the ECB rate of their day; never guessed when a price or a rate is missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botLines, manualLines, dutiesReport, platformOf } from '../duties.js';
import { realHoldings } from '../holdings.js';
import { defaults, validate } from '../settings.js';

const t = (s) => Date.parse(s);
const usd = (ccy) => (ccy === 'USD' ? 0.9 : null); // a flat rate: euro per dollar
const assets = {
  'alpaca:AAPL': { id: 'alpaca:AAPL', venue: 'alpaca', symbol: 'AAPL', type: 'stock' },
  'kraken:BTC/EUR': { id: 'kraken:BTC/EUR', venue: 'kraken', symbol: 'BTC/EUR', type: 'crypto' },
  'etoro:cfd:SPX500': { id: 'etoro:cfd:SPX500', venue: 'etoro', symbol: 'cfd:SPX500', type: 'cfd' },
};
const yearEnd = { '2024-12-31': 40000, '2025-12-31': 60000 };
const ctx = (settings = defaults(), extra = {}) => ({
  today: '2026-12-19', rates: usd, settings,
  prices: (id, day) => (yearEnd[day] ? { price: yearEnd[day], day } : { price: null, why: 'not downloaded yet' }),
  livePrice: () => 70000, ...extra,
});
const hold = (list) => realHoldings(list, { assets });

const aapl = hold([
  { side: 'buy', symbol: 'alpaca:AAPL', price: 100, qty: 10, time: t('2025-03-01T15:00:00Z') },
  { side: 'sell', symbol: 'alpaca:AAPL', price: 120, qty: 10, time: t('2025-09-01T15:00:00Z') },
]);
const btc = hold([{ side: 'buy', symbol: 'kraken:BTC/EUR', price: 30000, qty: 0.5, time: t('2024-06-01T10:00:00Z') }]);

test('a stock bought and sold in the year: IVAFE on the sale value, for the days held', () => {
  const { lines, excluded } = botLines(aapl, 2025, ctx());
  assert.deepEqual(excluded, []);
  const [l] = lines;
  assert.equal(l.startValue, 900);
  assert.equal(l.endValue, 1080);
  assert.equal(l.days, 185);
  assert.equal(l.duty, 'ivafe');
  assert.equal(l.ratePct, 0.2);
  assert.equal(l.amount, 1.09); // 1080 x 0.2% x 185 / 365
  assert.equal(l.country, 'United States');
  assert.equal(l.kind, 'product');
});

test('crypto held over the year: IVCA on the 31 December value, the start at the last 31 December', () => {
  const [l] = botLines(btc, 2025, ctx()).lines;
  assert.equal(l.duty, 'ivca');
  assert.equal(l.startValue, 20000);
  assert.equal(l.endValue, 30000);
  assert.equal(l.days, 365);
  assert.equal(l.amount, 60);
  assert.equal(l.code, 21);
});

test('the year still running: held to 31 December at today\'s price, marked as an estimate', () => {
  const [l] = botLines(btc, 2026, ctx()).lines;
  assert.equal(l.estimate, true);
  assert.equal(l.endValue, 35000);
  assert.equal(l.days, 365);
});

test('a missing 31 December price: not counted, with what to download', () => {
  const r = botLines(btc, 2025, ctx(defaults(), { prices: () => ({ price: null, why: 'not downloaded yet' }) }));
  assert.deepEqual(r.lines, []);
  assert.match(r.excluded[0].why, /no price for 2024-12-31 \(not downloaded yet\)/);
  assert.deepEqual(r.excluded[0].needs.prices, [{ id: 'kraken:BTC/EUR', day: '2024-12-31' }, { id: 'kraken:BTC/EUR', day: '2025-12-31' }]);
});

test('a missing exchange rate: not counted, the rate asked for', () => {
  const r = botLines(aapl, 2025, ctx(defaults(), { rates: () => ({ rate: null, why: 'not downloaded yet' }) }));
  assert.deepEqual(r.excluded[0].needs.rates, [{ ccy: 'USD', day: '2025-03-01' }, { ccy: 'USD', day: '2025-09-01' }]);
});

test('CFDs count for IVAFE only with the setting', () => {
  const cfd = hold([
    { side: 'buy', symbol: 'etoro:cfd:SPX500', price: 5000, qty: 1, time: t('2025-05-01T15:00:00Z') },
    { side: 'sell', symbol: 'etoro:cfd:SPX500', price: 5100, qty: 1, time: t('2025-05-02T15:00:00Z') },
  ]);
  assert.match(botLines(cfd, 2025, ctx()).excluded[0].why, /CFD or forex position/);
  const [l] = botLines(cfd, 2025, ctx(validate({ ivafeOnContracts: true }))).lines;
  assert.equal(l.duty, 'ivafe');
  assert.equal(l.country, 'Cyprus');
});

test('a platform marked Italian is left out; a tax haven pays 4 per mille from 2024', () => {
  assert.match(botLines(aapl, 2025, ctx(validate({ platforms: { alpaca: { italian: true } } }))).excluded[0].why, /Italian intermediary/);
  const haven = validate({ platforms: { alpaca: { haven: true, country: 'Somewhere' } } });
  const [l] = botLines(aapl, 2025, ctx(haven)).lines;
  assert.equal(l.ratePct, 0.4);
  assert.equal(l.country, 'Somewhere');
  const early = hold([
    { side: 'buy', symbol: 'alpaca:AAPL', price: 100, qty: 10, time: t('2023-03-01T15:00:00Z') },
    { side: 'sell', symbol: 'alpaca:AAPL', price: 100, qty: 10, time: t('2023-04-01T15:00:00Z') },
  ]);
  assert.equal(botLines(early, 2023, ctx(haven)).lines[0].ratePct, 0.2);
  assert.deepEqual(platformOf('binance'), { country: '', italian: false, haven: false });
});

test('no crypto tax before 2023', () => {
  const old = hold([{ side: 'buy', symbol: 'kraken:BTC/EUR', price: 1, qty: 1, time: t('2022-06-01T10:00:00Z') }]);
  assert.match(botLines(old, 2022, ctx()).excluded[0].why, /no crypto tax before 2023/);
});

test('holdings entered by hand: accounts pay the flat amount over 5,000 euro, with the monitoring limit', () => {
  const s = validate({ holdings: [
    { kind: 'account', year: 2025, label: 'Bank A', startValue: 3000, endValue: 7000, days: 365, averageBalance: 6000, maxValue: 9000 },
    { kind: 'account', year: 2025, label: 'Bank B', startValue: 3000, endValue: 4000, days: 365, averageBalance: 4000, maxValue: 9000 },
    { kind: 'account', year: 2025, label: 'Bank C', startValue: 3000, endValue: 4000, days: 365, averageBalance: 4000, maxValue: 20000, sharePct: 50 },
    { kind: 'product', year: 2025, label: 'Shares elsewhere', startValue: 1000, endValue: 2000, days: 73, sharePct: 50 },
    { kind: 'crypto', year: 2024, label: 'Cold wallet', startValue: 1, endValue: 1, days: 1 },
  ] });
  const [a, b, c, p] = manualLines(s.holdings, 2025, s);
  assert.equal(a.amount, 34.2);
  assert.equal(a.monitored, true, 'IVAFE due: declared in quadro RW even under 15,000 euro');
  assert.equal(b.amount, 0);
  assert.equal(b.monitored, false);
  assert.match(b.notes.join(' '), /not over 5,000 euro/);
  assert.equal(c.monitored, true);
  assert.equal(p.amount, 0.4); // 2000 x 0.2% x 73 / 365 x 50%
  assert.equal(manualLines(s.holdings, 2024, s).length, 1, 'only the lines of that year');
});

test('the year\'s report: totals, the quadro RW lines, the codes not yet checked', () => {
  const s = validate({ holdings: [{ kind: 'account', year: 2025, label: 'Bank B', startValue: 1, endValue: 1, days: 365, averageBalance: 1, maxValue: 1 }] });
  const r = dutiesReport([...aapl, ...btc], 2025, ctx(s));
  assert.equal(r.ivafe, 1.09);
  assert.equal(r.ivca, 60);
  assert.equal(r.total, 61.09);
  assert.equal(r.rw.length, 2, 'the account under both limits is left out');
  assert.equal(r.codesChecked, false);
  assert.equal(dutiesReport([], 2025, ctx(validate({ rwCodes: { product: 20 } }))).codesChecked, true);
});

test('a blank country falls back to the known one', () => {
  assert.equal(platformOf('alpaca', { alpaca: { country: '' } }).country, 'United States');
});
