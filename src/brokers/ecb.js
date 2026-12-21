/**
 * ECB euro reference rates from the ECB Data Portal (series EXR, daily, "D.<CCY>.EUR.SP00.A"): the address
 * and the reader of its CSV answer. The ECB quotes units of a currency for 1 euro (USD 1.08 = 1 € buys
 * 1.08 $); the tax figures need euro for 1 unit, so the table keeps 1 / rate.
 * Published on TARGET working days around 16:00 Central European Time; none on weekends and TARGET holidays.
 */
export const ECB_HOST = 'https://data-api.ecb.europa.eu';

/** The address of the daily rates of these currencies (ISO codes) from one day to another ('YYYY-MM-DD'). */
export function ecbUrl(ccys, from, to) {
  const keys = [...new Set(ccys)].filter((c) => /^[A-Z]{3}$/.test(c) && c !== 'EUR').sort();
  if (!keys.length) throw new Error('no currency to ask the ECB for');
  return `${ECB_HOST}/service/data/EXR/D.${keys.join('+')}.EUR.SP00.A?format=csvdata&startPeriod=${from}&endPeriod=${to}`;
}

/** One CSV line into fields (quoted fields may hold commas and "" for a quote). */
function fields(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

/**
 * The ECB's CSV answer as { CCY: { 'YYYY-MM-DD': euro per unit } }. Columns are found by name (CURRENCY,
 * CURRENCY_DENOM, TIME_PERIOD, OBS_VALUE), so their order does not matter; a row that is not a daily rate
 * against the euro, or has no number, is skipped. A text without those columns is an error, never a guess.
 */
export function parseEcbCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return {};
  const head = fields(lines[0]).map((h) => h.trim());
  const col = (name) => head.indexOf(name);
  const [cCcy, cDenom, cDay, cValue] = ['CURRENCY', 'CURRENCY_DENOM', 'TIME_PERIOD', 'OBS_VALUE'].map(col);
  if (cCcy < 0 || cDay < 0 || cValue < 0) throw new Error(`the ECB answer has no CURRENCY, TIME_PERIOD and OBS_VALUE columns (it starts: ${lines[0].slice(0, 80)})`);
  const out = {};
  for (const line of lines.slice(1)) {
    const f = fields(line);
    const ccy = f[cCcy]?.trim();
    const day = f[cDay]?.trim();
    const value = Number(f[cValue]);
    if (cDenom >= 0 && f[cDenom]?.trim() !== 'EUR') continue;
    if (!/^[A-Z]{3}$/.test(ccy) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !(value > 0)) continue;
    (out[ccy] ||= {})[day] = 1 / value;
  }
  return out;
}

/**
 * Download the rates: { rates, url }. `fetch` is passed in (tests use a fake). The ECB answers 404 when
 * there is no rate in the range (a weekend, a currency it does not publish): that is an empty table.
 */
export async function fetchEcbRates({ ccys, from, to, fetch = globalThis.fetch, timeoutMs = 20_000 }) {
  const url = ecbUrl(ccys, from, to);
  const res = await fetch(url, { headers: { Accept: 'text/csv' }, signal: AbortSignal.timeout(timeoutMs) });
  if (res.status === 404) return { rates: {}, url };
  if (!res.ok) throw new Error(`the ECB answered ${res.status} ${res.statusText || ''}`.trim());
  return { rates: parseEcbCsv(await res.text()), url };
}
