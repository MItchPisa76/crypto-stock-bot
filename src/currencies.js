/**
 * Which currency an asset belongs to, and what a switched-off currency means. A plugin with `"currency": "EUR"` in its
 * plugin.json stands for that currency (currency-dollar, currency-euro): while it is off, assets priced in it are not
 * loaded and nothing of that currency is shown or traded. Its paper money waits on the shelf
 * (src/executor/currencyShelf.js) and comes back when the plugin is on again.
 */
import { followedCurrency, knownCurrency, quoteOf } from './utils/money.js';

const NAMES = { USD: 'dollars', EUR: 'euro' };
export const currencyName = (ccy) => NAMES[ccy] || ccy;

/**
 * The currency an asset is priced in, stablecoins as the currency they follow: 'USD', 'EUR', 'GBP'...
 * null = not known yet: some broker stocks (saxo:SAP:xetr) learn it from the broker when they load.
 */
export function currencyOfAsset(asset) {
  if ('currency' in asset) return asset.currency || knownCurrency(asset.id);
  return followedCurrency(quoteOf(asset.id));
}

/** Rows of an asset list { id, quote } or a broker search { spec, currency } without the currency that is off. */
export const withoutCurrency = (rows, off, currencyOf) => (off ? rows.filter((r) => followedCurrency(currencyOf(r)) !== off) : rows);
