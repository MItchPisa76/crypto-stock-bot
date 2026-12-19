/**
 * Settings section "taxItaly": the rates (they change with the law), the categories per asset, the open points
 * downloadRates (fetch the ECB exchange rates for foreign-currency trades) and earlierLosses (losses declared in
 * earlier returns, carried forward with the bot's own: [{ basket, year, amount }], the whole list at once).
 */
import { CATEGORIES, DEFAULT_RATES, FIRST_CRYPTO_YEAR } from './rules.js';
import { CARRY_BASKETS } from './carry.js';
import { romeYear } from './currency.js';

const BOOLS = ['includePaper', 'cryptoLossesOffsetOthers', 'stablecoinSwapTaxable', 'downloadRates'];
const RATE_KEYS = ['diversi', 'etfGains', 'emt'];
const okRate = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 60;
const okYear = (y) => /^\d{4}$/.test(String(y)) && Number(y) >= FIRST_CRYPTO_YEAR && Number(y) <= 2100;

export function defaults() {
  return { includePaper: false, categories: {}, rates: structuredClone(DEFAULT_RATES), cryptoLossesOffsetOthers: false, stablecoinSwapTaxable: true, downloadRates: true, earlierLosses: [] };
}

function checkRates(patch, current) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('taxItaly.rates must be an object');
  const out = structuredClone(current);
  for (const [k, v] of Object.entries(patch)) {
    if (RATE_KEYS.includes(k)) {
      if (!okRate(v)) throw new Error(`taxItaly.rates.${k} must be a number from 0 to 60`);
      out[k] = v;
    } else if (k === 'crypto') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('taxItaly.rates.crypto must be { year: rate }');
      for (const [y, r] of Object.entries(v)) {
        if (!okYear(y)) throw new Error(`taxItaly.rates.crypto: ${y} is not a year from ${FIRST_CRYPTO_YEAR}`);
        if (r === null) { delete out.crypto[y]; continue; }
        if (!okRate(r)) throw new Error(`taxItaly.rates.crypto.${y} must be a number from 0 to 60`);
        out.crypto[y] = r;
      }
      if (!Object.keys(out.crypto).length) throw new Error('taxItaly.rates.crypto needs at least one year');
    } else throw new Error(`taxItaly.rates.${k} is not a rate (use diversi, etfGains, emt, crypto)`);
  }
  return out;
}

const MAX_LOSSES = 50;

/** One loss declared before: { basket, year, amount } with amount in euro, or an error. */
function checkLoss(l, i) {
  const where = `taxItaly.earlierLosses[${i}]`;
  if (!l || typeof l !== 'object' || Array.isArray(l)) throw new Error(`${where} must be { basket, year, amount }`);
  if (!CARRY_BASKETS.includes(l.basket)) throw new Error(`${where}.basket must be one of ${CARRY_BASKETS.join(', ')}`);
  if (!Number.isInteger(l.year) || l.year < 2000 || l.year > 2100) throw new Error(`${where}.year must be a year`);
  if (typeof l.amount !== 'number' || !Number.isFinite(l.amount) || l.amount <= 0 || l.amount > 1e9) throw new Error(`${where}.amount must be a positive number of euro`);
  return { basket: l.basket, year: l.year, amount: Math.round(l.amount * 100) / 100 };
}

/** Saving refuses a loss of a year that has not started; a saved list is kept as it is (restore). */
const checkLosses = (v, maxYear = Infinity) => {
  if (!Array.isArray(v)) throw new Error('taxItaly.earlierLosses must be a list');
  if (v.length > MAX_LOSSES) throw new Error(`taxItaly.earlierLosses: at most ${MAX_LOSSES}`);
  const list = v.map(checkLoss);
  const late = list.find((l) => l.year > maxYear);
  if (late) throw new Error(`taxItaly.earlierLosses: ${late.year} is after the current year`);
  return list.sort((a, b) => a.year - b.year);
};

/** Merge a patch: categories { assetId: category or null to remove }, rates, booleans. */
export function validate(patch, current = defaults()) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('taxItaly must be an object');
  const out = structuredClone(current);
  for (const [k, v] of Object.entries(patch)) {
    if (BOOLS.includes(k)) {
      if (typeof v !== 'boolean') throw new Error(`taxItaly.${k} must be true or false`);
      out[k] = v;
    } else if (k === 'categories') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('taxItaly.categories must be { assetId: category }');
      for (const [id, c] of Object.entries(v)) {
        if (c === null) { delete out.categories[id]; continue; }
        if (!CATEGORIES[c]) throw new Error(`taxItaly.categories.${id} must be one of ${Object.keys(CATEGORIES).join(', ')}`);
        out.categories[id] = c;
      }
    } else if (k === 'rates') out.rates = checkRates(v, out.rates);
    else if (k === 'earlierLosses') out.earlierLosses = checkLosses(v, romeYear(Date.now()));
    else throw new Error(`taxItaly.${k} is not a setting`);
  }
  return out;
}

/** Saved settings: a broken value falls back to its default instead of failing. */
export function restore(saved) {
  const out = defaults();
  for (const k of BOOLS) if (typeof saved?.[k] === 'boolean') out[k] = saved[k];
  for (const [id, c] of Object.entries(saved?.categories || {})) if (CATEGORIES[c]) out.categories[id] = c;
  for (const k of RATE_KEYS) if (okRate(saved?.rates?.[k])) out.rates[k] = saved.rates[k];
  const crypto = Object.entries(saved?.rates?.crypto || {}).filter(([y, r]) => okYear(y) && okRate(r));
  if (crypto.length) out.rates.crypto = Object.fromEntries(crypto);
  if (Array.isArray(saved?.earlierLosses)) out.earlierLosses = saved.earlierLosses.slice(0, MAX_LOSSES).flatMap((l, i) => { try { return [checkLoss(l, i)]; } catch { return []; } });
  return out;
}
