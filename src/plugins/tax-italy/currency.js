/**
 * Which currency a trade's money is in, and its tax day and year. Italian tax years and exchange-rate days are
 * Italian calendar days, so a sale at 23:30 UTC on 31 December falls in the next year.
 */
const DOLLAR_COINS = new Set(['USDT', 'USDC', 'BUSD', 'FDUSD', 'TUSD', 'USDP', 'DAI']);
const EURO_COINS = new Set(['EURC', 'EURI', 'EURCV', 'EURE', 'EUROC']);

const ROME_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' });

/** 'YYYY-MM-DD' in Italy for a time in ms. */
export const romeDay = (ms) => ROME_DAY.format(new Date(ms));
export const romeYear = (ms) => Number(romeDay(ms).slice(0, 4));

/**
 * The currency of a real-money trade on this asset: { ccy, note }. ccy = an ISO code the exchange rates know
 * (a dollar stablecoin counts as USD, a euro one as EUR, with a note), or the coin itself when an asset is
 * priced in another crypto (no rate: converted by hand).
 */
export function tradeCurrency(asset) {
  if (asset?.currency) return { ccy: String(asset.currency).toUpperCase(), note: null };
  const quote = String(asset?.symbol || '').split('/')[1]?.toUpperCase();
  if (asset?.type === 'crypto' || asset?.type === 'forex') {
    if (!quote) return { ccy: 'USD', note: null };
    if (DOLLAR_COINS.has(quote)) return { ccy: 'USD', note: `${quote} counted as US dollars` };
    if (EURO_COINS.has(quote)) return { ccy: 'EUR', note: `${quote} counted as euro` };
    return { ccy: quote, note: null };
  }
  return { ccy: 'USD', note: null }; // Alpaca, eToro stocks and CFDs: US dollars
}

/** True when an asset is priced in a dollar stablecoin (a sale into it is the open point "stablecoin"). */
export const pricedInStablecoin = (asset) => DOLLAR_COINS.has(String(asset?.symbol || '').split('/')[1]?.toUpperCase());

/**
 * The euro value of one unit on a day: { rate, day } (day = the day whose rate is used, an earlier one when
 * none was published that day) or { rate: null, why } (why may be null). EUR is 1. `rates(ccy, day)` may answer
 * a number or { rate, day } / { rate: null, why } (the ECB rate book, rateBook.js).
 */
export function eurRate(ccy, day, rates) {
  if (ccy === 'EUR') return { rate: 1, day };
  const r = rates?.(ccy, day);
  if (typeof r === 'number') return r > 0 ? { rate: r, day } : { rate: null, why: null };
  if (r?.rate > 0) return { rate: r.rate, day: r.day ?? day };
  return { rate: null, why: r?.why ?? null };
}
