/**
 * The year-end duties on what is held abroad, and the quadro RW lines, as the Agenzia delle Entrate's
 * instructions describe them (rules.js SOURCES rwInstructions, ivafe, ivafeHaven, ivca, rw). One line per holding
 * of the bot (holdings.js) and per holding entered by hand (setting holdings):
 *   column 7 = value at the start (the buy, or the last 31 December), column 8 = value at the end (the sale, or
 *   31 December; for a current account its average balance), column 10 = days held that year, and the duty =
 *   rate x column 8 x share x days / days in the year.
 * Foreign-currency values are in euro at the monthly average rate of their month (quadro RW wants the
 * Agenzia's monthly averages: monthRates(ccy, day), rateBook.js monthAverage).
 * A line without a price or an exchange rate is listed as not counted, with the reason: never guessed.
 */
import {
  DUTY_OF, RW_CODES, PLATFORM_COUNTRIES, DEFAULT_DUTY_RATES, ACCOUNT_MIN_AVERAGE, RW_MONITOR_MIN,
  FIRST_HAVEN_YEAR, FIRST_IVCA_YEAR, MIN_PAYMENT, rwKindOf,
} from './rules.js';
import { partInYear, daysInYear } from './holdings.js';
import { eurRate } from './currency.js';

const round2 = (v) => Math.round(v * 100) / 100;
const euroText = (v) => `${String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} euro`; // 15000 -> "15,000 euro"

/** The platform's settings: { country, italian, haven } (the setting for it, else the known country). */
export function platformOf(venue, platforms = {}) {
  const set = platforms[venue] || {};
  return { country: set.country || PLATFORM_COUNTRIES[venue] || '', italian: !!set.italian, haven: !!set.haven }; // blank = the known one
}

/**
 * What to download for a month's average rate: its first day and its last (or today, while it runs), so a
 * download that stopped in the middle of the month is not taken as enough.
 */
export function monthNeeds(ccy, day, today) {
  const month = day.slice(0, 7);
  const next = new Date(`${month}-01T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const last = new Date(next.getTime() - 86_400_000).toISOString().slice(0, 10);
  return [{ ccy, day: `${month}-01` }, { ccy, day: last < today ? last : today }];
}

/** The rate in % of a duty in a year. */
function dutyRate(duty, year, haven, rates) {
  if (duty === 'ivca') return rates.ivca;
  return haven && year >= FIRST_HAVEN_YEAR ? rates.ivafeHaven : rates.ivafe;
}

const codesOf = (settings) => ({ ...RW_CODES.kinds, ...(settings.rwCodes || {}) });
const dutyRatesOf = (settings) => ({ ...DEFAULT_DUTY_RATES, ...(settings.dutyRates || {}) });

/**
 * The bot's lines for one year. ctx: { today ('YYYY-MM-DD'), prices(id, day) -> { price, day } | { price: null,
 * why }, monthRates(ccy, day, { partial }) -> { rate, day: 'YYYY-MM' } | { rate: null, why }, livePrice(id),
 * settings }. Returns { lines, excluded }; an excluded line may carry `needs` = { prices: [{ id, day }], rates:
 * [{ ccy, day }] } (what to download: a month's rates by its first and last day, monthNeeds).
 */
export function botLines(holdings, year, { today, prices, monthRates, livePrice = () => null, settings }) {
  const rates = dutyRatesOf(settings);
  const codes = codesOf(settings);
  const lines = [];
  const excluded = [];
  for (const h of holdings) {
    const part = partInYear(h, year, today);
    if (!part) continue;
    const platform = platformOf(h.venue, settings.platforms);
    const kind = rwKindOf(h.category);
    const base = { source: 'bot', id: h.id, label: h.id, venue: h.venue, category: h.category, kind, code: codes[kind], country: platform.country, ...part };
    if (platform.italian) { excluded.push({ ...base, why: 'held at an Italian intermediary (setting): not in quadro RW, it charges the stamp duty itself' }); continue; }
    let duty = DUTY_OF[h.category] || 'ivafe';
    const notes = [];
    if (duty === 'contract') {
      duty = settings.ivafeOnContracts ? 'ivafe' : null;
      if (!duty) notes.push('a CFD or forex position: in quadro RW for the monitoring, no IVAFE counted (setting, not settled)');
    }
    if (duty === 'ivca' && year < FIRST_IVCA_YEAR) { duty = null; notes.push(`no crypto tax before ${FIRST_IVCA_YEAR}`); }

    const needs = { prices: [], rates: [] };
    const why = [];
    /** qty x price at the monthly average rate of the day's month, or null (the reason and the need are noted). */
    const euro = (price, day, partial = false) => {
      const r = eurRate(h.ccy, day, (c, d) => monthRates(c, d, { partial }));
      if (!r.rate) { why.push(`no ${h.ccy} to euro average rate for ${day.slice(0, 7)}${r.why ? ` (${r.why})` : ''}`); needs.rates.push(...monthNeeds(h.ccy, day, today)); return null; }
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
      // the year still running: today's price at this month's average so far
      const p = livePrice(h.id);
      if (p > 0) endValue = euro(p, today, true); else why.push('no price now');
    } else { const p = yearEnd(`${year}-12-31`); if (p) endValue = euro(p, `${year}-12-31`); }

    if (startValue === null || endValue === null) { excluded.push({ ...base, why: why.join('; '), needs }); continue; }
    const ratePct = duty ? dutyRate(duty, year, platform.haven, rates) : null;
    lines.push({
      ...base, duty, sharePct: 100, haven: platform.haven, startValue: round2(startValue), endValue: round2(endValue), ratePct,
      amount: duty ? round2(endValue * ratePct / 100 * part.days / daysInYear(year)) : 0, monitored: true, notes,
    });
  }
  return { lines, excluded };
}

/**
 * The holdings entered by hand for one year (setting holdings): accounts, products and crypto outside the bot.
 * Current accounts with the same name are taken as accounts at one bank: their average balances, each times its
 * share, are added up; over ACCOUNT_MIN_AVERAGE each pays the flat amount x share x days, and column 8 of each is
 * that total (the instructions' example). Accounts never above RW_MONITOR_MIN together and owing no IVAFE stay out.
 */
export function manualLines(list, year, settings) {
  const rates = dutyRatesOf(settings);
  const codes = codesOf(settings);
  const yearDays = daysInYear(year);
  const mine = (list || []).filter((m) => m.year === year);
  const accounts = mine.filter((m) => m.kind === 'account');
  const bankKey = (m) => m.label.trim().toLowerCase();
  const bankAverage = {};
  for (const m of accounts) bankAverage[bankKey(m)] = (bankAverage[bankKey(m)] || 0) + m.averageBalance * m.sharePct / 100;
  // the 15,000 euro limit is on the highest value of all accounts abroad together; one without it counts as over
  const allMax = accounts.reduce((s, m) => s + (m.maxValue ?? Infinity), 0);

  return mine.map((m) => {
    const days = Math.min(m.days, yearDays);
    const share = m.sharePct / 100;
    const base = { source: 'manual', label: m.label, kind: m.kind, code: codes[m.kind], country: m.country, sharePct: m.sharePct, haven: !!m.haven, days, startValue: m.startValue, endValue: m.endValue, notes: [] };
    if (m.kind === 'account') {
      const average = round2(bankAverage[bankKey(m)]);
      const due = average > ACCOUNT_MIN_AVERAGE;
      if (!due) base.notes.push(`average balance at this bank ${euroText(average)}, not over ${euroText(ACCOUNT_MIN_AVERAGE)}: no IVAFE`);
      const monitored = due || allMax > RW_MONITOR_MIN;
      if (!monitored) base.notes.push(`your accounts abroad never went over ${euroText(RW_MONITOR_MIN)} together: not in quadro RW`);
      return { ...base, endValue: average, duty: 'ivafe', ratePct: null, flat: rates.accountFlat, monitored, amount: due ? round2(rates.accountFlat * share * days / yearDays) : 0 };
    }
    const duty = m.kind === 'crypto' ? 'ivca' : 'ivafe';
    if (duty === 'ivca' && year < FIRST_IVCA_YEAR) return { ...base, duty: null, ratePct: null, monitored: true, amount: 0, notes: [`no crypto tax before ${FIRST_IVCA_YEAR}`] };
    const ratePct = dutyRate(duty, year, m.haven, rates);
    return { ...base, duty, ratePct, monitored: true, amount: round2(m.endValue * ratePct / 100 * share * days / yearDays) };
  });
}

/** What is paid for one duty: nothing when the year's total is 12 euro or less (rows RW6 and RW8). */
const payable = (total) => (total > MIN_PAYMENT ? total : 0);

/**
 * The year's duties: { year, lines, excluded, ivafe, ivca, total, pay: { ivafe, ivca, total }, minPayment, rw
 * (the lines that go in quadro RW), estimate, codesChecked, possession }. ivafe / ivca = worked out; pay = after
 * the 12 euro rule (advances already paid are not known here).
 */
export function dutiesReport(holdings, year, ctx) {
  const bot = botLines(holdings, year, ctx);
  const lines = [...bot.lines, ...manualLines(ctx.settings.holdings, year, ctx.settings)];
  const sum = (duty) => round2(lines.filter((l) => l.duty === duty).reduce((s, l) => s + l.amount, 0));
  const ivafe = sum('ivafe');
  const ivca = sum('ivca');
  const pay = { ivafe: payable(ivafe), ivca: payable(ivca) };
  return {
    year, lines, excluded: bot.excluded, ivafe, ivca, total: round2(ivafe + ivca),
    pay: { ...pay, total: round2(pay.ivafe + pay.ivca) }, minPayment: MIN_PAYMENT,
    rw: lines.filter((l) => l.monitored), estimate: lines.some((l) => l.estimate),
    codesChecked: RW_CODES.checked || !!ctx.settings.rwCodes, possession: RW_CODES.possession,
  };
}
