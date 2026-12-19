/**
 * One tax year from the lots: gains and losses per basket, netted, and the tax at that year's rate.
 * Only this year's lots: earlier losses carried forward come in step 3. A basket's net loss is listed as
 * a loss to declare (it can be used in the next 4 years, TUIR art. 68 c. 5) and gives no tax.
 */
import { CATEGORIES, BASKETS, rateFor } from './rules.js';
import { romeYear } from './currency.js';

const round2 = (v) => Math.round(v * 100) / 100;

/** The basket a counted lot goes in: an ETF gain in its own basket (capitale), else its category's basket. */
export function lotBasket(l) {
  const cat = CATEGORIES[l.category];
  return l.gainEur >= 0 && cat?.gainBasket ? cat.gainBasket : cat?.basket;
}

/** The years that have at least one closed lot, newest first. */
export const yearsOf = (lots) => [...new Set(lots.map((l) => romeYear(l.closedAt)))].sort((a, b) => b - a);

/**
 * settings: { rates, cryptoLossesOffsetOthers, stablecoinSwapTaxable }.
 * Returns { year, baskets: [{ id, label, gains, losses, net, rate, tax, forms, count }], tax, lots, excluded, notes }.
 */
export function yearReport(lots, year, settings) {
  const sums = {};
  const add = (basket, v, category) => {
    const b = (sums[basket] ||= { id: basket, gains: 0, losses: 0, count: 0, forms: new Set() });
    if (v >= 0) b.gains += v; else b.losses -= v;
    b.count += 1;
    b.forms.add(CATEGORIES[category].form);
  };
  const counted = [];
  const excluded = [];
  for (const l of lots) {
    if (romeYear(l.closedAt) !== year) continue;
    if (l.missing) { excluded.push({ ...l, why: l.missing }); continue; }
    if (l.stablecoin && !settings.stablecoinSwapTaxable && CATEGORIES[l.category].basket === 'crypto') {
      excluded.push({ ...l, why: 'sold for a dollar stablecoin: not counted as a sale (setting)' });
      continue;
    }
    add(lotBasket(l), l.gainEur, l.category);
    counted.push(l);
  }

  // Crypto and the other financial gains are netted together only when the setting says so.
  const notes = [];
  if (settings.cryptoLossesOffsetOthers && sums.crypto && sums.diversi) {
    notes.push('Crypto and the other financial gains offset each other (setting): the net is split back in proportion to each basket\'s gains.');
    offsetTogether(sums.crypto, sums.diversi);
  }

  const baskets = Object.values(sums).map((b) => {
    const net = b.offsetNet ?? (b.gains - b.losses);
    const rate = rateFor(b.id, year, settings.rates);
    const taxable = b.id === 'capitale' ? b.gains : Math.max(0, net); // ETF gains: no loss reduces them
    return {
      id: b.id, label: BASKETS[b.id].label, count: b.count, forms: [...b.forms],
      gains: round2(b.gains), losses: round2(b.losses), net: round2(net), rate,
      tax: rate === null ? null : round2(taxable * rate / 100),
      lossToCarry: net < 0 && b.id !== 'capitale' ? round2(-net) : 0,
    };
  }).sort((a, b) => Object.keys(BASKETS).indexOf(a.id) - Object.keys(BASKETS).indexOf(b.id));

  if (baskets.some((b) => b.rate === null)) notes.push(`No rate for ${year} in a basket: crypto before 2023 had a different regime, not handled here.`);
  return { year, baskets, tax: round2(baskets.reduce((s, b) => s + (b.tax || 0), 0)), lots: counted, excluded, notes };
}

/**
 * Net crypto (a) and the other financial gains (b) together. A joint gain is shared between them by their gains
 * (each part taxed at its own rate); a joint loss is listed once, under b.
 */
function offsetTogether(a, b) {
  const net = a.gains + b.gains - a.losses - b.losses;
  if (net <= 0) { a.offsetNet = 0; b.offsetNet = net; return; }
  const totalGains = a.gains + b.gains;
  a.offsetNet = net * (a.gains / totalGains);
  b.offsetNet = net * (b.gains / totalGains);
}
