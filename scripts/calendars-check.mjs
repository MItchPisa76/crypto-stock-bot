// npm run calendars:check [-- --csv xnys=path/to/xnys.csv --csv xmil=... --years 2]
//
// Keeps the holiday rules in src/calendar/exchanges.js honest:
//  1. compares them with the answer files in test/fixtures/calendars (from exchange_calendars 4.13.4);
//  2. compares them with newer exchange_calendars answer files you pass with --csv
//     (tests/resources/<mic>.csv in https://github.com/gerrymanoim/exchange_calendars);
//  3. with Alpaca keys, compares NYSE with Alpaca's market calendar (GET /v2/calendar through the
//     @alpacahq/alpaca-trade-api client's trading.calendar.legacyCalendar): every weekday missing there is a day without trading;
//  4. lists the coming holidays and half days of each exchange so you can compare them with the exchange's page.
// A difference means: add the date to ADHOC in exchanges.js (or fix a rule), regenerate the fixture
// (node scripts/calendar-fixtures.mjs) and move verifiedTo.
import fs from 'fs';
import { MIN_YEAR, EXCHANGES, yearCalendar, dayInfo, upcoming, weekday, addDays } from '../src/calendar/exchanges.js';

const args = process.argv.slice(2);
const csvs = {};
let years = 2;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--csv') { const [mic, p] = String(args[++i]).split('='); csvs[mic.toUpperCase()] = p; }
  if (args[i] === '--years') years = Number(args[++i]) || 2;
}
let problems = 0;

function compare(mic, label, expected) {
  // expected: { from, to, holidays: Set, earlyCloses: { date: 'HH:MM' } | null }
  const missing = []; const extra = []; const early = [];
  for (let y = Number(expected.from.slice(0, 4)); y <= Number(expected.to.slice(0, 4)); y++) {
    const c = yearCalendar(mic, y);
    for (const d of Object.keys(c.closed)) if (d >= expected.from && d <= expected.to && !expected.holidays.has(d)) extra.push(d);
    if (expected.earlyCloses) {
      for (const [d, v] of Object.entries(c.early)) if (d >= expected.from && d <= expected.to && expected.earlyCloses[d] !== v.close) early.push(`${d} rules ${v.close} / source ${expected.earlyCloses[d] || 'full day'}`);
    }
  }
  if (expected.earlyCloses) for (const [d, v] of Object.entries(expected.earlyCloses)) if (d >= expected.from && d <= expected.to && dayInfo(mic, d).status !== 'early') early.push(`${d} rules full day / source ${v}`);
  for (const d of expected.holidays) if (d >= expected.from && d <= expected.to && dayInfo(mic, d).status !== 'holiday') missing.push(d);
  const ok = !missing.length && !extra.length && !early.length;
  if (!ok) problems++;
  console.log(`${ok ? 'OK ' : 'DIFF'} ${mic} vs ${label} (${expected.from} -> ${expected.to})`);
  if (missing.length) console.log(`     closed there, open in the rules: ${missing.join(', ')}`);
  if (extra.length) console.log(`     closed in the rules, open there: ${extra.join(', ')}`);
  if (early.length) console.log(`     early closes: ${early.join('; ')}`);
}

// 1. fixtures
for (const mic of Object.keys(EXCHANGES)) {
  const f = JSON.parse(fs.readFileSync(new URL(`../test/fixtures/calendars/${mic.toLowerCase()}.json`, import.meta.url), 'utf8'));
  compare(mic, 'test fixture', { from: f.from, to: f.to, holidays: new Set(f.holidays), earlyCloses: f.earlyCloses });
}

// 2. newer exchange_calendars answer files: columns market_open, market_close (UTC) per session
for (const [mic, p] of Object.entries(csvs)) {
  if (!EXCHANGES[mic]) { console.log(`! unknown exchange ${mic}`); continue; }
  const sessions = new Set();
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/).slice(1)) { const m = /^(\d{4}-\d{2}-\d{2})/.exec(line); if (m) sessions.add(m[1]); }
  const list = [...sessions].filter(d => d >= `${MIN_YEAR}-01-01`).sort(); // the rules start in MIN_YEAR
  const holidays = new Set();
  for (let d = list[0]; d <= list[list.length - 1]; d = addDays(d, 1)) if (weekday(d) % 6 !== 0 && !sessions.has(d)) holidays.add(d);
  compare(mic, p, { from: list[0], to: list[list.length - 1], holidays, earlyCloses: null });
}

// 3. Alpaca (NYSE), only with keys
if (process.env.ALPACA_API_KEY && process.env.ALPACA_SECRET_KEY) {
  try {
    const { Alpaca } = await import('@alpacahq/alpaca-trade-api');
    const client = new Alpaca({ keyId: process.env.ALPACA_API_KEY, secret: process.env.ALPACA_SECRET_KEY, paper: true });
    const today = new Date().toISOString().slice(0, 10);
    const end = addDays(today, 365 * years);
    const days = await client.trading.calendar.legacyCalendar({ start: new Date(`${today}T12:00:00Z`), end: new Date(`${end}T12:00:00Z`) });
    // the library gives each day's date as a Date at midnight UTC
    const dayOf = (v) => (v instanceof Date ? v.toISOString() : String(v || '')).slice(0, 10);
    const sessions = new Set((Array.isArray(days) ? days : []).map(d => dayOf(d?.date)).filter(Boolean));
    if (!sessions.size) throw new Error('Alpaca sent no trading days');
    const holidays = new Set();
    for (let d = today; d <= end; d = addDays(d, 1)) if (weekday(d) % 6 !== 0 && !sessions.has(d)) holidays.add(d);
    compare('XNYS', 'Alpaca market calendar', { from: today, to: end, holidays, earlyCloses: null });
  } catch (err) {
    console.log(`! Alpaca calendar not checked: ${err.message}`);
  }
} else console.log('-   XNYS vs Alpaca: skipped (no ALPACA_API_KEY / ALPACA_SECRET_KEY)');

// 4. what is coming, to compare by eye with the exchanges' own pages
const today = new Date().toISOString().slice(0, 10);
for (const [mic, ex] of Object.entries(EXCHANGES)) {
  console.log(`\n${ex.name} (${mic}), checked against data up to ${ex.verifiedTo}; next ${years} year(s) from the rules:`);
  for (const d of upcoming(mic, today, { limit: 40, days: 365 * years })) console.log(`  ${d.date}  ${d.status === 'early' ? `closes ${d.close}` : 'closed     '}  ${d.name}`);
}
console.log(problems ? `\n${problems} difference(s) found.` : '\nNo differences found.');
process.exit(problems ? 1 : 0);
