// Builds test/fixtures/calendars/<mic>.json from the exchange_calendars answer files
// (https://github.com/gerrymanoim/exchange_calendars/tree/master/tests/resources, Apache-2.0):
// every weekday with no session (a holiday) and every session that closes early, from 2000 on.
// Usage: node scripts/calendar-fixtures.mjs <dir with xnys.csv xmil.csv xetr.csv>
import fs from 'fs';
import path from 'path';

const ZONES = { xnys: 'America/New_York', xmil: 'Europe/Rome', xetr: 'Europe/Berlin' };
const REGULAR_CLOSE = { xnys: '16:00', xmil: '17:30', xetr: '17:30' };
const local = (iso, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
const dir = process.argv[2];
for (const mic of Object.keys(ZONES)) {
  const rows = fs.readFileSync(path.join(dir, `${mic}.csv`), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
  const sessions = new Map(rows.map(([s, , close]) => [s.slice(0, 10), close]));
  const days = [...sessions.keys()].sort();
  const from = '2000-01-01';
  const to = days[days.length - 1];
  const holidays = [];
  const earlyCloses = {};
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10);
    const wd = new Date(t).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    if (!sessions.has(d)) { holidays.push(d); continue; }
    const c = local(sessions.get(d), ZONES[mic]);
    if (c !== REGULAR_CLOSE[mic]) earlyCloses[d] = c;
  }
  const out = { source: `exchange_calendars tests/resources/${mic}.csv (v4.13.4)`, from, to, holidays, earlyCloses };
  fs.writeFileSync(`test/fixtures/calendars/${mic}.json`, JSON.stringify(out, null, 1));
  console.log(mic, from, '->', to, holidays.length, 'holidays', Object.keys(earlyCloses).length, 'early closes');
}
