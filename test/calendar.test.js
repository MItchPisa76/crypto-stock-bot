import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { yearCalendar, dayInfo, marketState, calendarFor, upcoming, easter } from '../src/calendar/exchanges.js';
import { checkEntry, normalizeRules, describeCheck, rulesFor, anyRuleOn } from '../src/calendar/rules.js';
import { EventStore, parseEventsCsv, parseIcs, fetchFinnhubEarnings, classify } from '../src/events/index.js';
import { permutationTest, verdict, filterStudy, filterPresets, filterWalkForward, seasonality, poolStudies, rng, MIN_TRADES } from '../src/calendar/study.js';
import { runBacktest } from '../src/backtest/engine.js';
import { generateSynthetic } from '../src/backtest/data.js';

const T = (s) => Date.parse(s);
const US = { id: 'alpaca:AAPL', type: 'stock', symbol: 'AAPL' };
const MIL = { id: 'saxo:ENI:xmil', type: 'stock', symbol: 'ENI', currency: 'EUR', exchange: 'XMIL' };
const BTC = { id: 'binance:BTC/USDT', type: 'crypto', symbol: 'BTC/USDT' };
const rules = (r) => normalizeRules(r);

// ---------- holiday calendars ----------

for (const mic of ['XNYS', 'XMIL', 'XETR']) {
  test(`calendar ${mic}: every holiday and early close matches the exchange_calendars answer file`, () => {
    const f = JSON.parse(fs.readFileSync(new URL(`./fixtures/calendars/${mic.toLowerCase()}.json`, import.meta.url), 'utf8'));
    const got = new Set();
    const early = {};
    for (let y = 2000; y <= Number(f.to.slice(0, 4)); y++) {
      const c = yearCalendar(mic, y);
      for (const d of Object.keys(c.closed)) if (d >= f.from && d <= f.to) got.add(d);
      for (const [d, v] of Object.entries(c.early)) if (d >= f.from && d <= f.to) early[d] = v.close;
    }
    assert.deepEqual([...got].sort(), [...f.holidays].sort());
    assert.deepEqual(early, f.earlyCloses);
  });
}

test('calendar: Easter, verified flag, unknown years, which calendar an asset follows', () => {
  assert.equal(easter(2024), '2024-03-31');
  assert.equal(easter(2027), '2027-03-28');
  assert.equal(dayInfo('XNYS', '2022-07-04').verified, true);
  assert.equal(dayInfo('XNYS', '2027-07-05').verified, false, 'after the answer file: from the rules, flagged');
  assert.equal(dayInfo('XNYS', '2040-01-02').status, 'unknown');
  assert.equal(calendarFor(BTC), null);
  assert.equal(calendarFor(US), 'XNYS');
  assert.equal(calendarFor(MIL), 'XMIL');
  assert.equal(calendarFor({ type: 'stock', symbol: 'SAP', currency: 'EUR', exchange: 'IBIS' }), 'XETR');
  assert.equal(calendarFor({ type: 'forex', symbol: 'EUR/USD' }), 'FX');
});

test('calendar: half days, weekend holidays and market state across time zones', () => {
  // the Thanksgiving rule: fourth Thursday; the next day closes at 13:00 New York time
  assert.equal(dayInfo('XNYS', '2021-11-25').status, 'holiday');
  assert.deepEqual([dayInfo('XNYS', '2021-11-26').status, dayInfo('XNYS', '2021-11-26').close], ['early', '13:00']);
  // Ferragosto on a Saturday is no weekday holiday
  assert.equal(dayInfo('XMIL', '2020-08-14').status, 'open');
  // 13:00 New York on a half day = 18:00 UTC in winter
  const half = marketState('XNYS', T('2021-11-26T17:59:00Z'));
  assert.equal(half.open, true);
  assert.equal(half.closesAt, T('2021-11-26T18:00:00Z'));
  assert.equal(marketState('XNYS', T('2021-11-26T18:01:00Z')).open, false);
  // US daylight saving starts 2021-03-14, Europe's on 2021-03-28: in between New York opens at 14:30 Rome time
  assert.equal(marketState('XNYS', T('2021-03-15T13:30:00Z')).open, true);
  assert.equal(marketState('XNYS', T('2021-03-15T13:29:00Z')).opensAt, T('2021-03-15T13:30:00Z'));
  // Borsa Italiana in summer time opens 09:00 Rome = 07:00 UTC
  assert.equal(marketState('XMIL', T('2021-07-01T07:00:00Z')).open, true);
  assert.deepEqual(upcoming('XNYS', '2021-11-20', { limit: 2 }).map(d => [d.date, d.status]), [['2021-11-25', 'holiday'], ['2021-11-26', 'early']]);
});

// ---------- rules ----------

test('rules: off by default and checked; nothing happens without a rule', () => {
  const r = rules({});
  assert.equal(anyRuleOn(r), false);
  assert.deepEqual(checkEntry({ asset: BTC, t: T('2021-01-02T12:00:00Z'), rules: r }), { allow: true, scale: 1, reasons: [], notes: [] });
  assert.throws(() => rules({ weekdays: { mode: 'maybe' } }), /off, block or scale/);
  assert.throws(() => rules({ hours: { mode: 'block', from: '25:00' } }), /HH:MM/);
  assert.throws(() => rules({ macro: { mode: 'block', types: ['GDP'] } }), /types/);
  assert.throws(() => rules({ weekdays: { mode: 'scale', scale: 2 } }), /1% and 99%/);
  const per = rulesFor({ global: { weekdays: { mode: 'block', days: [0] } }, assets: { 'binance:BTC/USDT': { weekdays: { mode: 'off' } } } }, 'binance:BTC/USDT');
  assert.equal(per.weekdays.mode, 'off', 'an asset rule replaces the global one');
});

test('rules: weekdays in your time zone or the market time zone, across midnight', () => {
  // Saturday 23:30 UTC = Sunday 00:30 in Rome, Saturday 18:30 in New York
  const t = T('2021-12-11T23:30:00Z');
  const sundayRome = rules({ weekdays: { mode: 'block', days: [0], zone: 'local' } });
  assert.equal(checkEntry({ asset: US, t, rules: sundayRome, tz: 'Europe/Rome' }).allow, false);
  const sundayMarket = rules({ weekdays: { mode: 'block', days: [0], zone: 'market' } });
  assert.equal(checkEntry({ asset: US, t, rules: sundayMarket, tz: 'Europe/Rome' }).allow, true);
  const c = checkEntry({ asset: BTC, t, rules: sundayRome, tz: 'Europe/Rome' });
  assert.equal(describeCheck(c), 'blocked: Sunday');
});

test('rules: hour windows follow daylight saving changes', () => {
  const night = rules({ hours: { mode: 'block', from: '22:00', to: '07:00', act: 'inside', zone: 'local' } });
  // 21:30 UTC is 22:30 in Rome in winter (blocked) but 23:30 in summer (blocked); 20:30 UTC is 21:30 winter (allowed), 22:30 summer (blocked)
  assert.equal(checkEntry({ asset: BTC, t: T('2021-01-15T20:30:00Z'), rules: night, tz: 'Europe/Rome' }).allow, true);
  assert.equal(checkEntry({ asset: BTC, t: T('2021-07-15T20:30:00Z'), rules: night, tz: 'Europe/Rome' }).allow, false);
  // the night of the change (2021-03-28, 02:00 -> 03:00 in Rome): 05:30 UTC = 07:30 Rome, outside the window
  assert.equal(checkEntry({ asset: BTC, t: T('2021-03-28T05:30:00Z'), rules: night, tz: 'Europe/Rome' }).allow, true);
  assert.equal(checkEntry({ asset: BTC, t: T('2021-03-27T05:30:00Z'), rules: night, tz: 'Europe/Rome' }).allow, false, 'one day earlier 05:30 UTC was 06:30 Rome');
  // only the first 2 hours after the US open, in the weeks when US and Europe are on different clocks
  const first2h = rules({ firstMinutes: { mode: 'block', minutes: 120 } });
  assert.equal(checkEntry({ asset: US, t: T('2021-03-15T15:00:00Z'), rules: first2h }).allow, true, '11:00 New York (EDT)');
  assert.equal(checkEntry({ asset: US, t: T('2021-03-15T15:31:00Z'), rules: first2h }).allow, false, '11:31 New York');
  const c = checkEntry({ asset: BTC, t: T('2021-03-15T15:31:00Z'), rules: first2h });
  assert.equal(c.allow, true);
  assert.match(c.notes[0], /no exchange session/);
});

test('rules: turn of the month counts trading days, skipping holidays', () => {
  const tomOnly = rules({ turnOfMonth: { mode: 'block', before: 1, after: 3, act: 'outside' } });
  const at = (d) => checkEntry({ asset: US, t: T(`${d}T15:00:00Z`), rules: tomOnly }).allow;
  // 2021-12-31 is the last trading day; 2022-01-03, 04, 05 are the first three (Jan 1 was a Saturday)
  assert.equal(at('2021-12-31'), true);
  assert.equal(at('2022-01-05'), true);
  assert.equal(at('2022-01-06'), false);
  assert.equal(at('2021-12-30'), false);
  // crypto counts calendar days
  const c = (d) => checkEntry({ asset: BTC, t: T(`${d}T12:00:00Z`), rules: tomOnly }).allow;
  assert.equal(c('2022-01-03'), true);
  assert.equal(c('2022-01-04'), false);
});

test('rules: pre-holiday and half days; crypto has no holidays', () => {
  const pre = rules({ preHoliday: { mode: 'block', days: 1 }, halfDays: { mode: 'scale', scale: 0.5 } });
  const wed = checkEntry({ asset: US, t: T('2021-11-24T15:00:00Z'), rules: pre });
  assert.equal(wed.allow, false);
  assert.match(describeCheck(wed), /Thanksgiving Day is the next trading day off/);
  const fri = checkEntry({ asset: US, t: T('2021-11-26T15:00:00Z'), rules: pre });
  assert.deepEqual([fri.allow, fri.scale], [true, 0.5]);
  assert.match(describeCheck(fri), /^size 50%: Day after Thanksgiving: NYSE \/ Nasdaq closes at 13:00/);
  // Borsa Italiana: the day before Santo Stefano / Christmas
  assert.equal(checkEntry({ asset: MIL, t: T('2021-12-23T10:00:00Z'), rules: pre }).allow, false);
  const btc = checkEntry({ asset: BTC, t: T('2021-11-24T15:00:00Z'), rules: pre });
  assert.equal(btc.allow, true);
  assert.match(btc.notes[0], /Crypto has no holidays/);
});

test('rules: block beats scale, and the smallest size wins', () => {
  const r = rules({ weekdays: { mode: 'scale', scale: 0.5, days: [3], zone: 'market' }, hours: { mode: 'scale', scale: 0.25, from: '00:00', to: '23:59', act: 'inside', zone: 'market' } });
  const c = checkEntry({ asset: BTC, t: T('2021-12-15T12:00:00Z'), rules: r });
  assert.deepEqual([c.allow, c.scale], [true, 0.25]);
  const b = rules({ ...r, turnOfMonth: { mode: 'block', before: 1, after: 1, act: 'outside' } });
  assert.equal(checkEntry({ asset: BTC, t: T('2021-12-15T12:00:00Z'), rules: b }).allow, false);
});

// ---------- events ----------

const CSV = `# covers 2021-01-01 2021-12-31 macro
# covers 2021-01-01 2021-12-31 earnings AAPL
time,type,name,currency,impact,symbol,hour
2021-12-15T14:00:00-05:00,FOMC,FOMC statement,USD,high,,
2021-12-16T13:45:00+01:00,ECB,ECB decision,EUR,high,,
2021-10-28,EARNINGS,,,,AAPL,amc
2021-12-15T14:00:00,CPI,no zone,,,,
`;

test('events: CSV with stated coverage; a time without a zone is refused', () => {
  const p = parseEventsCsv(CSV, 'test.csv');
  assert.equal(p.macro.length, 2);
  assert.equal(p.macro[0].time, T('2021-12-15T19:00:00Z'));
  assert.deepEqual(p.earnings.AAPL, [{ date: '2021-10-28', hour: 'amc', source: 'test.csv' }]);
  assert.match(p.problems[0], /needs a date and a time zone/);
  const s = new EventStore().add(p);
  assert.equal(s.covers(T('2021-06-01T00:00:00Z')), true);
  assert.equal(s.covers(T('2022-06-01T00:00:00Z')), false);
});

test('events: no entries from X minutes before to Y after; only the currencies an event moves', () => {
  const s = new EventStore().add(parseEventsCsv(CSV));
  const r = rules({ macro: { mode: 'block', before: 60, after: 30 } });
  const c = checkEntry({ asset: US, t: T('2021-12-15T18:20:00Z'), rules: r, events: s });
  assert.equal(describeCheck(c), 'blocked: FOMC statement in 40 minutes');
  assert.equal(checkEntry({ asset: US, t: T('2021-12-15T19:31:00Z'), rules: r, events: s }).allow, true);
  assert.equal(checkEntry({ asset: BTC, t: T('2021-12-15T19:10:00Z'), rules: r, events: s }).allow, false, 'crypto follows US macro');
  assert.equal(checkEntry({ asset: US, t: T('2021-12-16T12:30:00Z'), rules: r, events: s }).allow, true, 'the ECB does not move a US stock here');
  assert.equal(checkEntry({ asset: MIL, t: T('2021-12-16T12:30:00Z'), rules: r, events: s }).allow, false);
});

test('events: earnings window in trading days; only breakout after an event', () => {
  const s = new EventStore().add(parseEventsCsv(CSV));
  const r = rules({ earnings: { mode: 'block', daysBefore: 2 } });
  const at = (d) => checkEntry({ asset: US, t: T(`${d}T15:00:00Z`), rules: r, events: s }).allow;
  assert.deepEqual(['2021-10-25', '2021-10-26', '2021-10-27', '2021-10-28', '2021-10-29'].map(at), [true, false, false, false, true]);
  const after = rules({ afterEvent: { breakoutOnly: true, hours: 24 } });
  const t = T('2021-12-15T21:00:00Z');
  assert.equal(checkEntry({ asset: US, t, rules: after, events: s, strategy: 'crossover' }).allow, false);
  assert.equal(checkEntry({ asset: US, t, rules: after, events: s, strategy: 'breakout' }).allow, true);
});

test('events: fail safe - no calendar, no earnings dates or an unknown year change nothing and say so', () => {
  const r = rules({ macro: { mode: 'block' }, earnings: { mode: 'block' }, preHoliday: { mode: 'block' } });
  const none = checkEntry({ asset: US, t: T('2021-12-15T19:00:00Z'), rules: r, events: null });
  assert.equal(none.allow, true);
  assert.ok(none.notes.some(n => /No economic calendar loaded/.test(n)));
  assert.ok(none.notes.some(n => /No earnings dates loaded for AAPL/.test(n)));
  const s = new EventStore().add(parseEventsCsv(CSV));
  assert.equal(checkEntry({ asset: US, t: T('2022-03-01T15:00:00Z'), rules: r, events: s }).allow, true, 'outside the covered period');
  const far = checkEntry({ asset: US, t: T('2040-12-24T15:00:00Z'), rules: r });
  assert.equal(far.allow, true);
  assert.ok(far.notes.some(n => /outside the holiday calendar/.test(n)));
});

test('events: iCalendar files and titles', () => {
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;TZID=America/New_York:20211210T083000\r\nSUMMARY:Consumer Price Index for\r\n  November 2021\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20211203T133000Z\r\nSUMMARY:The Employment Situation\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20211224\r\nSUMMARY:FOMC no time\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  const p = parseIcs(ics);
  assert.deepEqual(p.macro.map(e => [e.type, e.time]), [['CPI', T('2021-12-10T13:30:00Z')], ['NFP', T('2021-12-03T13:30:00Z')]]);
  assert.equal(classify('ECB Governing Council monetary policy meeting'), 'ECB');
  assert.equal(classify('Bank holiday'), null);
});

test('events: Finnhub earnings with a fake fetch; refusals are reported, never thrown', async () => {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.includes('symbol=MSFT')) return { ok: false, status: 403, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ earningsCalendar: [{ symbol: 'AAPL', date: '2022-01-27', hour: 'amc' }, { symbol: 'X', date: 'bad' }] }) };
  };
  const s = await fetchFinnhubEarnings(new EventStore(), ['AAPL', 'MSFT'], { apiKey: 'k', from: '2022-01-01', to: '2022-03-31', fetchFn, wait: async () => {} });
  assert.match(calls[0], /^https:\/\/finnhub\.io\/api\/v1\/calendar\/earnings\?from=2022-01-01&to=2022-03-31&symbol=AAPL&token=k$/);
  assert.deepEqual(s.earnings('AAPL').dates.map(d => d.date), ['2022-01-27']);
  assert.equal(s.earnings('MSFT'), null);
  assert.match(s.problems[0], /MSFT: Finnhub refused the request \(HTTP 403\)/);
  const nokey = await fetchFinnhubEarnings(new EventStore(), ['AAPL'], {});
  assert.match(nokey.problems[0], /FINNHUB_API_KEY is not set/);
});

// ---------- backtest engine ----------

test('engine: a gate can block or shrink entries, and never stops exits', () => {
  const candles = generateSynthetic({ n: 3000, timeframe: '1h', seed: 3 });
  const opts = { timeframe: '1h', strategy: { name: 'breakout' }, risk: { feePct: 0.001, slippagePct: 0.0005, stopLossPct: 0.03, maxDailyLossPct: 1, maxDrawdownPct: 1 } };
  const plain = runBacktest(candles, opts);
  assert.ok(plain.trades.length > 10);
  const half = runBacktest(candles, { ...opts, entryGate: () => ({ allow: true, scale: 0.5, reasons: [{ text: 'test' }] }) });
  assert.equal(half.trades.length, plain.trades.length);
  assert.ok(Math.abs(half.trades[0].qty - plain.trades[0].qty / 2) < 1e-9);
  const none = runBacktest(candles, { ...opts, entryGate: () => ({ allow: false, scale: 1, reasons: [{ text: 'no' }] }) });
  assert.equal(none.trades.length, 0);
  assert.ok(none.calendarBlocks.length > 0);
  // block every entry after the first: the first position is still closed by its exit
  let first = true;
  const once = runBacktest(candles, { ...opts, entryGate: () => { const ok = first; first = false; return { allow: ok, scale: 1, reasons: [{ text: 'x' }] }; } });
  assert.equal(once.trades.length, 1);
  assert.notEqual(once.trades[0].reason, 'end-of-test');
});

// ---------- significance ----------

test('significance: random data shows no effect; a planted effect is found; few trades are noise', () => {
  const r = rng(11);
  const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
  let falsePositives = 0;
  for (let k = 0; k < 60; k++) {
    const a = Array.from({ length: 40 }, gauss);
    const b = Array.from({ length: 120 }, gauss);
    if (permutationTest(a, b, { iterations: 500, seed: k + 1 }).p < 0.05) falsePositives++;
  }
  assert.ok(falsePositives <= 8, `about 5% expected by chance, got ${falsePositives}/60`);
  const bad = Array.from({ length: 40 }, () => gauss() - 1);
  const good = Array.from({ length: 120 }, () => gauss() + 0.5);
  const t = permutationTest(bad, good, { iterations: 2000 });
  assert.ok(t.p < 0.01);
  assert.equal(verdict({ test: t, trades: 160, deltaSharpe: 0.3 }).verdict, 'helps');
  assert.equal(verdict({ test: permutationTest(good.slice(0, 40), bad, { iterations: 500 }), trades: 160, deltaSharpe: -0.2 }).verdict, 'hurts');
  const few = verdict({ test: permutationTest(bad.slice(0, 8), good.slice(0, 20)), trades: 28, deltaSharpe: 1 });
  assert.equal(few.verdict, 'no clear effect');
  assert.match(few.text, /Too few trades .* treat any difference as noise/);
});

test('study: filters on random synthetic data give no clear effect; walk-forward reports out-of-sample only', () => {
  const candles = generateSynthetic({ n: 24 * 365 * 2, timeframe: '1h', seed: 21, start: T('2021-01-01T00:00:00Z') });
  const asset = BTC;
  const baseOpts = { timeframe: '1h', assetType: 'crypto', symbol: 'BTC/USDT', risk: { feePct: 0.001, slippagePct: 0.0005, maxDailyLossPct: 1, maxDrawdownPct: 1 } };
  const filters = filterPresets('crypto').filter(f => ['no-weekend', 'no-night'].includes(f.id));
  const s = filterStudy({ candles, asset, baseOpts, strategies: ['breakout'], filters, tz: 'Europe/Rome', iterations: 500 });
  const row = s.rows[0];
  assert.ok(row.plain.trades >= MIN_TRADES, `${row.plain.trades} trades`);
  for (const v of row.variants) {
    assert.ok(['no clear effect'].includes(v.verdict), `${v.id}: ${v.verdict} (${v.text})`);
    assert.ok(v.blocked > 0);
    assert.equal(v.test.affected + v.test.kept, row.plain.trades);
  }
  const pooled = poolStudies([s, s], { iterations: 200 });
  assert.equal(pooled.length, 2);
  const wf = filterWalkForward({ candles: candles.slice(0, 24 * 300), asset, baseOpts: { ...baseOpts, strategy: { name: 'breakout' } }, filters, tz: 'Europe/Rome', trainBars: 24 * 90, testBars: 24 * 30 });
  assert.ok(wf.folds.length >= 5);
  assert.ok(wf.oos && wf.oosPlain);
  assert.ok(wf.folds.every(f => f.from > candles[24 * 90].timestamp - 1));
});

test('seasonality: groups with their counts, few observations flagged', () => {
  const candles = generateSynthetic({ n: 24 * 120, timeframe: '1h', seed: 5, start: T('2021-01-04T00:00:00Z') });
  const s = seasonality(candles, { asset: BTC, tz: 'Europe/Rome', timeframeMs: 3_600_000 });
  assert.equal(s.weekdayMarket.length, 7);
  assert.ok(s.weekdayMarket.every(g => g.n >= 15 && g.few === true), 'about 17 of each weekday in 120 days: too few');
  assert.equal(s.hour.length, 24);
  assert.ok(s.hour.every(g => !g.few));
  assert.equal(s.holidays, null, 'crypto has no holidays');
  const us = seasonality(generateSynthetic({ n: 400, timeframe: '1d', seed: 2, start: T('2021-01-04T14:30:00Z') }), { asset: US, timeframeMs: 86_400_000 });
  assert.ok(us.holidays.some(g => g.key === 'day before a holiday'));
});

// ---------- trader ----------

import { Trader } from '../src/trader.js';
import { parseAssets } from '../src/assets.js';
import { updateSettings, setStrategyOverride, getSettings } from '../src/settings.js';
import { todayStrip } from '../src/calendar/today.js';
import { EventsDesk, demoEvents } from '../src/events/desk.js';

test('trader: calendar rules block (once per reason) or shrink paper buys; sells untouched; approval re-checks', () => {
  const id = 'binance:BTC/USDT';
  const allDay = { days: [0, 1, 2, 3, 4, 5, 6], zone: 'local' }; // every day
  const t = new Trader({ assets: parseAssets([id]), demo: true });
  setStrategyOverride(id, 'breakout');
  const ts0 = Date.now() - 100 * 300_000;
  let k = 0;
  const candle = (close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low: close, close });
  try {
    for (let i = 0; i < 30; i++) t.handleCandle(id, candle(100), { quiet: true });
    updateSettings({ behavior: 'auto', calendar: { assets: { [id]: { weekdays: { mode: 'block', ...allDay } } } } });
    t.handleCandle(id, candle(101));
    t.handleCandle(id, candle(102));
    assert.equal(t.executor.getPosition(id), null);
    assert.equal(t.calendarLog.length, 1, 'listed once while the reason stays the same');
    assert.match(t.calendarLog[0].text, /^blocked: (Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day$/);
    assert.equal(t.getStatus().symbols[0].calendar.allow, false);

    const full = t.sizing(id, 103).qty;
    updateSettings({ calendar: { assets: { [id]: { weekdays: { mode: 'scale', scale: 0.5, ...allDay } } } } });
    t.handleCandle(id, candle(103));
    const pos = t.executor.getPosition(id);
    assert.ok(pos, 'bought at a smaller size');
    assert.ok(Math.abs(pos.qty - full / 2) / full < 0.02, `${pos.qty} vs ${full}`);
    assert.equal(t.calendarLog[0].kind, 'reduced');

    updateSettings({ calendar: { assets: { [id]: { weekdays: { mode: 'block', ...allDay } } } } });
    t.executor.close(id, 103, 'manual');
    assert.equal(t.executor.getPosition(id), null, 'closing is never blocked');
    t.handleCandle(id, candle(100));
    updateSettings({ behavior: 'approve', calendar: { assets: { [id]: null } } });
    t.handleCandle(id, candle(104));
    assert.equal(t.pending.size, 1);
    updateSettings({ calendar: { assets: { [id]: { weekdays: { mode: 'block', ...allDay } } } } });
    assert.throws(() => t.approve([...t.pending.keys()][0]), /calendar rule/);
    const st = t.calendarStatus();
    assert.ok(st.today.markets.some(m => m.mic === 'XMIL'), 'Borsa Italiana always listed');
    assert.ok(st.events.demo);
  } finally {
    updateSettings({ behavior: 'approve', calendar: { assets: { [id]: null } } });
    setStrategyOverride(id, null);
  }
});

test('settings: calendar rules are validated; a bad rule changes nothing', () => {
  const before = getSettings().calendar;
  assert.throws(() => updateSettings({ calendar: { global: { weekdays: { mode: 'block' } }, assets: { 'x:Y': { hours: { mode: 'sometimes' } } } } }), /off, block or scale/);
  assert.deepEqual(getSettings().calendar, before);
  assert.throws(() => updateSettings({ calendar: { assets: { 'not an id': {} } } }), /not an asset id/);
});

test('today strip: open markets, next holiday and the events for your assets', () => {
  const now = T('2021-11-24T15:00:00Z'); // Wednesday before Thanksgiving, 16:00 in Rome
  const store = new EventStore().add(parseEventsCsv(CSV));
  const s = todayStrip({ assets: [US, MIL, BTC], store, now, days: 30 });
  assert.deepEqual(s.markets.map(m => [m.mic, m.open]), [['XMIL', true], ['XETR', true], ['XNYS', true]]);
  assert.equal(s.markets[2].nextHoliday.date, '2021-11-25');
  assert.equal(s.markets[0].nextHoliday.date, '2021-12-24');
  assert.deepEqual(s.events.map(e => e.type), ['FOMC', 'ECB'], 'ECB shown: an Italian stock is watched');
  const usOnly = todayStrip({ assets: [US], store, now, days: 30 });
  assert.deepEqual(usOnly.events.map(e => e.type), ['FOMC']);
  assert.equal(s.crypto, true);
  const demo = demoEvents(now);
  assert.ok(demo.macroList.every(e => /made up/.test(e.name)));
});

test('events desk: earnings from Finnhub only for US stocks, refused keys reported', async () => {
  const seen = [];
  const desk = new EventsDesk({ dir: '/nonexistent', apiKey: () => 'k', now: () => T('2022-01-10T00:00:00Z'), fetchFn: async (url) => { seen.push(url); return { ok: true, status: 200, json: async () => ({ earningsCalendar: [{ symbol: 'AAPL', date: '2022-01-27', hour: 'amc' }] }) }; } });
  await desk.refreshEarnings([US, MIL, BTC]);
  assert.equal(seen.length, 1);
  assert.deepEqual(desk.store.earnings('AAPL').dates.map(d => d.date), ['2022-01-27']);
  assert.ok(desk.status([US]).problems.some(p => /No event files/.test(p)));
  desk.reload();
  assert.ok(desk.store.earnings('AAPL'), 'earnings kept when the folder is read again');
  const none = new EventsDesk({ dir: '/nonexistent', apiKey: () => '' });
  await none.refreshEarnings([US]);
  assert.deepEqual(none.status([US]).earningsMissing, ['AAPL']);
});
