import config from '../config.js';
import { setAccountCurrency } from '../utils/money.js';

/**
 * Currency rates for the paper account. A rate is "how much account currency one unit of the
 * instrument's currency is worth", taken from the broker (IBKR account values, Saxo's conversion rate).
 * Without a known rate a cross-currency buy is refused instead of assuming 1:1.
 */
const rates = new Map(); // "USD>EUR" -> { rate, at, source }

const key = (from, to) => `${String(from).toUpperCase()}>${String(to).toUpperCase()}`;
export const accountCurrency = () => config.account.currency;

/**
 * Use another account currency until the bot stops: ACCOUNT_CURRENCY's own currency is switched off, so the paper
 * account is the other cash (src/executor/currencyShelf.js). Called once, by the trader at start.
 */
export function useAccountCurrency(code) {
  config.account.currency = code;
  setAccountCurrency(code);
}

export function setFxRate(from, to, rate, source = 'broker', at = Date.now()) {
  const r = Number(rate);
  if (!(r > 0) || !Number.isFinite(r) || r > 1e6 || r < 1e-6) return false; // broker data is untrusted
  rates.set(key(from, to), { rate: r, at, source });
  return true;
}

/** Rate from -> to, or null when unknown. Same currency: 1. */
export function fxRate(from, to = accountCurrency()) {
  if (!from || !to) return null;
  const f = String(from).toUpperCase(); const t = String(to).toUpperCase();
  if (f === t) return 1;
  const direct = rates.get(key(f, t));
  if (direct) return direct.rate;
  const inverse = rates.get(key(t, f));
  return inverse ? 1 / inverse.rate : null;
}

/**
 * Rate for an asset's prices into the account currency. Assets without a `currency` field (crypto,
 * Alpaca, OANDA) keep the old behavior: amounts count as account money (1).
 */
export function fxForAsset(asset) {
  if (!asset || !('currency' in asset)) return 1;
  return asset.currency ? fxRate(asset.currency) : null;
}

export function fxStatus() {
  return [...rates.entries()].map(([k, v]) => ({ pair: k.replace('>', '/'), ...v }));
}

export function clearFxRates() { rates.clear(); }
