/**
 * Money text for alerts and messages: the currency sign goes after the amount (1,234.50 $, 99.00 €).
 * Account totals use the account currency (ACCOUNT_CURRENCY, dollars by default); prices are in the asset's own currency.
 */
const SIGNS = { USD: '$', USDT: '$', USDC: '$', FDUSD: '$', BUSD: '$', DAI: '$', EUR: '€', EURC: '€', GBP: '£', JPY: '¥' };

export const currencySign = (code = 'USD') => SIGNS[String(code).toUpperCase()] || String(code).toUpperCase();

// Broker stocks know their currency from the instrument (saxo:SAP:xetr -> EUR)
const known = new Map();
export function registerCurrency(id, code) { if (id && /^[A-Z]{3}$/.test(String(code))) known.set(String(id), String(code)); }

export const knownCurrency = (id) => known.get(String(id)) ?? null;

// stablecoins count as the currency they follow, as in the dashboard
const FOLLOWS = { USDT: 'USD', USDC: 'USD', FDUSD: 'USD', BUSD: 'USD', DAI: 'USD', TUSD: 'USD', USDP: 'USD', EURC: 'EUR' };
/** The real currency behind a quote: 'USDT' -> 'USD', 'EUR' -> 'EUR', 'BTC' -> 'BTC'. */
export const followedCurrency = (quote) => { const q = String(quote ?? '').toUpperCase(); return FOLLOWS[q] || q; };

/** The currency an asset id is priced in: "kraken:BTC/EUR" -> EUR, "alpaca:AAPL" -> USD, "ibkr:SAP@IBIS/EUR" -> EUR. */
export function quoteOf(id = '') {
  if (known.has(String(id))) return known.get(String(id));
  const sym = String(id).includes(':') ? String(id).slice(String(id).indexOf(':') + 1) : String(id);
  return sym.includes('/') ? sym.split('/').pop() : 'USD';
}

// The paper account's currency (ACCOUNT_CURRENCY): account totals use its sign
let account = 'USD';
export function setAccountCurrency(code) { if (/^[A-Z]{3}$/.test(String(code))) account = String(code); }
export const accountSign = () => currencySign(account);

export const signOf = (id) => currencySign(quoteOf(id));

const two = (v) => Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 1,234.50 $ in the account currency (always positive: callers add the + or -). */
export const usdAbs = (v) => `${two(v)} ${accountSign()}`;
/** -12.30 $ */
export const usd = (v) => `${v < 0 ? '-' : ''}${usdAbs(v)}`;
/** +12.30 $ / -12.30 $ */
export const signedUsd = (v) => `${v >= 0 ? '+' : '-'}${usdAbs(v)}`;

/** A price: 2 decimals from 100, 4 from 1, 4 significant digits below 1. */
export const num = (p) => (p >= 1000 ? p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : p >= 1 ? p.toFixed(p >= 100 ? 2 : 4) : p.toPrecision(4));
/** A price in the asset's currency: 187.25 $, 61,234.00 € */
export const priceIn = (p, id) => `${num(p)} ${signOf(id)}`;
/** +12.30 € for a profit on a euro pair */
export const signedIn = (v, id) => `${v >= 0 ? '+' : '-'}${two(v)} ${signOf(id)}`;
/** 1,234.50 € for an amount in the asset's currency */
export const moneyIn = (v, id) => `${v < 0 ? '-' : ''}${two(v)} ${signOf(id)}`;
