/**
 * Settings section "taxItaly": the rates (they change with the law), the categories per asset, the open points
 * downloadRates (fetch the ECB exchange rates for foreign-currency trades) and earlierLosses (losses declared in
 * earlier returns, carried forward with the bot's own: [{ basket, year, amount }], the whole list at once).
 * Year-end duties: ivafeOnContracts (count CFDs and forex for IVAFE), dutyRates (in % of the value; accountFlat
 * in euro), platforms ({ venue: { country, italian, haven } }), holdings (holdings outside the bot, per year,
 * the whole list at once) and rwCodes (the quadro RW codes when corrected; null = the built-in ones).
 */
import { CATEGORIES, DEFAULT_RATES, FIRST_CRYPTO_YEAR, DEFAULT_DUTY_RATES, RW_CODES } from './rules.js';
import { CARRY_BASKETS } from './carry.js';
import { romeYear } from './currency.js';

const BOOLS = ['includePaper', 'cryptoLossesOffsetOthers', 'stablecoinSwapTaxable', 'downloadRates', 'ivafeOnContracts'];
const RATE_KEYS = ['diversi', 'etfGains', 'emt'];
const okRate = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 60;
const okYear = (y) => /^\d{4}$/.test(String(y)) && Number(y) >= FIRST_CRYPTO_YEAR && Number(y) <= 2100;

export function defaults() {
  return { includePaper: false, categories: {}, rates: structuredClone(DEFAULT_RATES), cryptoLossesOffsetOthers: false, stablecoinSwapTaxable: true, downloadRates: true, earlierLosses: [],
    ivafeOnContracts: false, dutyRates: { ...DEFAULT_DUTY_RATES }, platforms: {}, holdings: [], rwCodes: null };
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

// ---- Year-end duties (step 4): rates, platforms, holdings outside the bot, quadro RW codes ----

const DUTY_LIMITS = { ivafe: 5, ivafeHaven: 5, ivca: 5, accountFlat: 1000 }; // % of the value; euro for the flat one
const okNumber = (v, max) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const okText = (v) => typeof v === 'string' && v.length <= 60;
const MAX_HOLDINGS = 50;
const HOLDING_KINDS = ['account', 'product', 'crypto']; // what can be entered by hand
const CODE_KINDS = Object.keys(RW_CODES.kinds); // what the quadro RW codes are kept for

function checkDutyRates(patch, current) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('taxItaly.dutyRates must be an object');
  const out = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DUTY_LIMITS)) throw new Error(`taxItaly.dutyRates.${k} is not a rate (use ${Object.keys(DUTY_LIMITS).join(', ')})`);
    if (!okNumber(v, DUTY_LIMITS[k])) throw new Error(`taxItaly.dutyRates.${k} must be a number from 0 to ${DUTY_LIMITS[k]}`);
    out[k] = v;
  }
  return out;
}

/** One platform: { country, italian, haven }; null removes it (back to the known country). */
function checkPlatform(v, where) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${where} must be { country, italian, haven }`);
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'country') { if (!okText(x)) throw new Error(`${where}.country must be a name of at most 60 letters`); out.country = x.trim(); }
    else if (k === 'italian' || k === 'haven') { if (typeof x !== 'boolean') throw new Error(`${where}.${k} must be true or false`); out[k] = x; }
    else throw new Error(`${where}.${k} is not a platform setting`);
  }
  return out;
}

/** One holding outside the bot, for one year: values in euro at the start and the end, days held, share in %. */
function checkHolding(h, i) {
  const where = `taxItaly.holdings[${i}]`;
  if (!h || typeof h !== 'object' || Array.isArray(h)) throw new Error(`${where} must be an object`);
  if (!HOLDING_KINDS.includes(h.kind)) throw new Error(`${where}.kind must be one of ${HOLDING_KINDS.join(', ')}`);
  if (!Number.isInteger(h.year) || h.year < 2000 || h.year > 2100) throw new Error(`${where}.year must be a year`);
  if (!okText(h.label) || !h.label.trim()) throw new Error(`${where}.label must be a name of at most 60 letters`);
  if (h.country !== undefined && !okText(h.country)) throw new Error(`${where}.country must be a name of at most 60 letters`);
  for (const k of ['startValue', 'endValue']) if (!okNumber(h[k], 1e10)) throw new Error(`${where}.${k} must be a number of euro`);
  if (!Number.isInteger(h.days) || h.days < 1 || h.days > 366) throw new Error(`${where}.days must be from 1 to 366`);
  const sharePct = h.sharePct ?? 100;
  if (!okNumber(sharePct, 100) || sharePct === 0) throw new Error(`${where}.sharePct must be more than 0 and at most 100`);
  const out = { kind: h.kind, year: h.year, label: h.label.trim(), country: (h.country || '').trim(), startValue: h.startValue, endValue: h.endValue, days: h.days, sharePct };
  if (h.haven !== undefined) { if (typeof h.haven !== 'boolean') throw new Error(`${where}.haven must be true or false`); out.haven = h.haven; }
  if (h.kind === 'account') {
    for (const k of ['averageBalance', 'maxValue']) {
      if (h[k] === undefined) continue;
      if (!okNumber(h[k], 1e10)) throw new Error(`${where}.${k} must be a number of euro`);
      out[k] = h[k];
    }
    if (out.averageBalance === undefined) throw new Error(`${where}.averageBalance is needed for an account`);
  }
  return out;
}
const checkHoldings = (v) => {
  if (!Array.isArray(v)) throw new Error('taxItaly.holdings must be a list');
  if (v.length > MAX_HOLDINGS) throw new Error(`taxItaly.holdings: at most ${MAX_HOLDINGS}`);
  return v.map(checkHolding).sort((a, b) => a.year - b.year);
};

/** The quadro RW codes, corrected by the person: { account, stock, fund, contract, product, crypto } whole numbers; null = the built-in ones. */
function checkCodes(v) {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`taxItaly.rwCodes must be { ${CODE_KINDS.join(', ')} } or null`);
  const out = {};
  for (const [k, c] of Object.entries(v)) {
    if (!CODE_KINDS.includes(k)) throw new Error(`taxItaly.rwCodes.${k} is not a kind (use ${CODE_KINDS.join(', ')})`);
    if (!Number.isInteger(c) || c < 1 || c > 99) throw new Error(`taxItaly.rwCodes.${k} must be a code from 1 to 99`);
    out[k] = c;
  }
  return out;
}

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
    else if (k === 'dutyRates') out.dutyRates = checkDutyRates(v, out.dutyRates);
    else if (k === 'holdings') out.holdings = checkHoldings(v);
    else if (k === 'rwCodes') out.rwCodes = checkCodes(v);
    else if (k === 'platforms') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('taxItaly.platforms must be { platform: { country, italian, haven } }');
      for (const [venue, p] of Object.entries(v)) {
        if (!/^[a-z0-9_-]{1,40}$/.test(venue)) throw new Error(`taxItaly.platforms: ${venue} is not a platform name`);
        if (p === null) delete out.platforms[venue];
        else out.platforms[venue] = checkPlatform(p, `taxItaly.platforms.${venue}`);
      }
    }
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
  const keep = (fn) => { try { return fn(); } catch { return undefined; } };
  for (const [k, v] of Object.entries(saved?.dutyRates || {})) if (k in DUTY_LIMITS && okNumber(v, DUTY_LIMITS[k])) out.dutyRates[k] = v;
  for (const [venue, p] of Object.entries(saved?.platforms || {})) {
    const ok = /^[a-z0-9_-]{1,40}$/.test(venue) && keep(() => checkPlatform(p, venue));
    if (ok) out.platforms[venue] = ok;
  }
  if (Array.isArray(saved?.holdings)) out.holdings = saved.holdings.slice(0, MAX_HOLDINGS).flatMap((h, i) => keep(() => [checkHolding(h, i)]) || []);
  if (saved?.rwCodes) out.rwCodes = keep(() => checkCodes(saved.rwCodes)) || null;
  if (Array.isArray(saved?.earlierLosses)) out.earlierLosses = saved.earlierLosses.slice(0, MAX_LOSSES).flatMap((l, i) => { try { return [checkLoss(l, i)]; } catch { return []; } });
  return out;
}
