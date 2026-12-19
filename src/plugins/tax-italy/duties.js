/**
 * The year-end duties on what is held abroad, and the quadro RW lines (rules.js: SOURCES ivafe, ivafeHaven,
 * ivca, rw). One line per holding of the bot (holdings.js) and per holding entered by hand (setting holdings):
 *   value at the start (the buy, or the last 31 December), value at the end (the sale, or 31 December),
 *   days held that year, and the duty = rate x end value x days / days in the year x share.
 * A line without a price or an exchange rate is listed as not counted, with the reason: never guessed.
 */
import {
  DUTY_OF, RW_CODES, PLATFORM_COUNTRIES, DEFAULT_DUTY_RATES, ACCOUNT_MIN_AVERAGE, RW_MONITOR_MIN,
  FIRST_HAVEN_YEAR, FIRST_IVCA_YEAR, rwKindOf,
} from './rules.js';
import { partInYear, daysInYear } from './holdings.js';
import { eurRate } from './currency.js';
import { shiftDay } from './rateBook.js';

const round2 = (v) => Math.round(v * 100) / 100;
const euroText = (v) => `${String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} euro`; // 15000 -> "15,000 euro"

/** The platform's settings: { country, italian, haven } (the setting for it, else the known country). */
export function platformOf(venue, platforms = {}) {
  const set = platforms[venue] || {};
  return { country: set.country || PLATFORM_COUNTRIES[venue] || '', italian: !!set.italian, haven: !!set.haven }; // blank = the known one
}

/** The rate in % of a duty in a year. */
function dutyRate(duty, year, haven, rates) {
  if (duty === 'ivca') return rates.ivca;
  return haven && year >= FIRST_HAVEN_YEAR ? rates.ivafeHaven : rates.ivafe;
}

const codes = (settings) => ({ ...RW_CODES.kinds, ...(settings.rwCodes || {}) });

/**
 * The bot's lines for one year. ctx: { today ('YYYY-MM-DD'), prices(id, day) -> { price, day } | { price: null,
 * why }, rates(ccy, day), livePrice(id) -> number | null, settings }. Returns { lines, excluded }; an excluded
 * line may carry `needs` = { prices: [{ id, day }], rates: [{ ccy, day }] } (what to download).
 */
export function botLines(holdings, year, { today, prices, rates, livePrice = () => null, settings }) {
  const dutyRates = { ...DEFAULT_DUTY_RATES, ...(settings.dutyRates || {}) };
  const lines = [];
  const excluded = [];
  for (const h of holdings) {
    const part = partInYear(h, year, today);
    if (!part) continue;
    const platform = platformOf(h.venue, settings.platforms);
    let duty = DUTY_OF[h.category] || 'ivafe';
    const base = { source: 'bot', id: h.id, label: h.id, venue: h.venue, category: h.category, country: platform.country, ...part };
    if (platform.italian) { excluded.push({ ...base, why: 'held at an Italian intermediary (setting): it pays the stamp duty instead' }); continue; }
    if (duty === 'contract') {
      if (!settings.ivafeOnContracts) { excluded.push({ ...base, why: 'a CFD or forex position: not counted for IVAFE (setting, not settled)' }); continue; }
      duty = 'ivafe';
    }
    if (duty === 'ivca' && year < FIRST_IVCA_YEAR) { excluded.push({ ...base, why: `no crypto tax before ${FIRST_IVCA_YEAR}` }); continue; }

    const needs = { prices: [], rates: [] };
    const why = [];
    /** qty x price at a day's euro rate, or null (the reason and the need are noted). */
    const euro = (price, day) => {
      const r = eurRate(h.ccy, day, rates);
      if (!r.rate) { why.push(`no ${h.ccy} to euro rate for ${day}${r.why ? ` (${r.why})` : ''}`); needs.rates.push({ ccy: h.ccy, day }); return null; }
      return h.qty * price * r.rate;
    };
    /** The closing price of a 31 December, or null. */
    const yearEnd = (day) => {
      const p = prices(h.id, day);
      if (p?.price > 0) return p.price;
      why.push(`no price for ${day}${p?.why ? ` (${p.why})` : ''}`);
      needs.prices.push({ id: h.id, day });
      return null;
    };

    let startValue = null;
    if (part.boughtInYear) startValue = euro(h.buyPrice, part.startDay);
    else { const p = yearEnd(`${year - 1}-12-31`); if (p) startValue = euro(p, `${year - 1}-12-31`); }

    let endValue = null;
    if (part.soldInYear) endValue = euro(h.sellPrice, part.endDay);
    else if (part.estimate) {
      const p = livePrice(h.id);
      // Today's ECB rate comes out in the afternoon: the estimate uses the day before (or the nearest earlier).
      if (p > 0) endValue = euro(p, shiftDay(today, -1)); else why.push('no price now');
    } else { const p = yearEnd(`${year}-12-31`); if (p) endValue = euro(p, `${year}-12-31`); }

    if (startValue === null || endValue === null) { excluded.push({ ...base, why: why.join('; '), needs }); continue; }
    const ratePct = dutyRate(duty, year, platform.haven, dutyRates);
    lines.push({
      ...base, duty, kind: rwKindOf(duty), code: codes(settings)[rwKindOf(duty)], sharePct: 100, haven: platform.haven,
      startValue: round2(startValue), endValue: round2(endValue), ratePct,
      amount: round2(endValue * ratePct / 100 * part.days / daysInYear(year)), monitored: true,
    });
  }
  return { lines, excluded };
}

/** The holdings entered by hand for one year (setting holdings): accounts, products and crypto outside the bot. */
export function manualLines(list, year, settings) {
  const dutyRates = { ...DEFAULT_DUTY_RATES, ...(settings.dutyRates || {}) };
  const yearDays = daysInYear(year);
  return (list || []).filter((m) => m.year === year).map((m) => {
    const days = Math.min(m.days, yearDays);
    const share = m.sharePct / 100;
    const base = { source: 'manual', label: m.label, kind: m.kind, code: codes(settings)[m.kind], country: m.country, sharePct: m.sharePct, haven: !!m.haven, days, startValue: m.startValue, endValue: m.endValue, notes: [] };
    if (m.kind === 'account') {
      // A current account: a flat amount when the average balance is over the limit (all accounts at that bank
      // together); left out of the monitoring when its highest value never passed RW_MONITOR_MIN.
      const due = m.averageBalance > ACCOUNT_MIN_AVERAGE;
      if (!due) base.notes.push(`average balance not over ${euroText(ACCOUNT_MIN_AVERAGE)}: no IVAFE (count all your accounts at that bank together)`);
      const monitored = !(m.maxValue >= 0 && m.maxValue <= RW_MONITOR_MIN);
      if (!monitored) base.notes.push(`highest value not over ${euroText(RW_MONITOR_MIN)}: not in quadro RW for the monitoring${due ? ', but its IVAFE is still declared there' : ''}`);
      return { ...base, duty: 'ivafe', ratePct: null, flat: dutyRates.accountFlat, monitored: monitored || due, amount: due ? round2(dutyRates.accountFlat * days / yearDays * share) : 0 };
    }
    const duty = m.kind === 'crypto' ? 'ivca' : 'ivafe';
    if (duty === 'ivca' && year < FIRST_IVCA_YEAR) return { ...base, duty, ratePct: 0, monitored: true, amount: 0, notes: [`no crypto tax before ${FIRST_IVCA_YEAR}`] };
    const ratePct = dutyRate(duty, year, m.haven, dutyRates);
    return { ...base, duty, ratePct, monitored: true, amount: round2(m.endValue * ratePct / 100 * days / yearDays * share) };
  });
}

/**
 * The year's duties: { year, lines, excluded, ivafe, ivca, total, rw (the lines that go in quadro RW), estimate }.
 */
export function dutiesReport(holdings, year, ctx) {
  const bot = botLines(holdings, year, ctx);
  const lines = [...bot.lines, ...manualLines(ctx.settings.holdings, year, ctx.settings)];
  const sum = (duty) => round2(lines.filter((l) => l.duty === duty).reduce((s, l) => s + l.amount, 0));
  const ivafe = sum('ivafe');
  const ivca = sum('ivca');
  return {
    year, lines, excluded: bot.excluded, ivafe, ivca, total: round2(ivafe + ivca),
    rw: lines.filter((l) => l.monitored), estimate: lines.some((l) => l.estimate), codesChecked: RW_CODES.checked || !!ctx.settings.rwCodes, // corrected in Settings = checked by the person
    possession: RW_CODES.possession,
  };
}
