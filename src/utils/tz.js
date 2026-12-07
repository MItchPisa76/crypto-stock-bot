/** Time-zone helpers (Intl only, no dependency), shared by the daily summary and the daily loss limit. */

export function validTimeZone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

/** Calendar parts of `t` in `tz`. */
export function zonedParts(t, tz) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day, hh: p.hour, mm: p.minute, ss: p.second };
}

/** Day key "2026-12-06" of `t` in `tz`. */
export function dayKey(t, tz) {
  const p = zonedParts(t, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** Timestamp of midnight at the start of `t`'s day in `tz` (DST-safe). */
export function startOfDay(t, tz) {
  const p = zonedParts(t, tz);
  const wall = Date.UTC(p.y, p.m - 1, p.d);
  const offsetAt = (ts) => { const q = zonedParts(ts, tz); return Date.UTC(q.y, q.m - 1, q.d, q.hh, q.mm, q.ss) - Math.floor(ts / 1000) * 1000; };
  let guess = wall - offsetAt(wall);
  guess = wall - offsetAt(guess);
  return guess;
}

/** Wall-clock time in a zone -> timestamp (DST-safe, two passes). */
export function zonedToUtc(y, mo, d, hh, mm, tz) {
  const wall = Date.UTC(y, mo - 1, d, hh, mm);
  const offsetAt = (ts) => { const q = zonedParts(ts, tz); return Date.UTC(q.y, q.m - 1, q.d, q.hh, q.mm, q.ss) - Math.floor(ts / 1000) * 1000; };
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t);
  return t;
}
