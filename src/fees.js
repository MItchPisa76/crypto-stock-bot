/**
 * Trading commissions.
 *
 * Paper trades pay the taker fee on both the buy and the sell (market-style orders).
 * Resolution order for an asset (see getAssetParams in assets.js):
 *   per-asset override  >  FEES / "fees" by venue  >  FEE_PCT  >  fee reported by the exchange
 *   >  built-in table below  >  0.1 %
 * Forex (OANDA) charges no commission: each fill pays half the live bid/ask spread instead.
 * Stocks use STOCK_FEE_PCT (Alpaca charges no commission) plus the US regulatory fees on sells below.
 */

// Approximate public base-tier TAKER fees (fraction of the trade value). Your real fee depends on your
// volume tier and on paying fees in the exchange token, so override them with FEES if yours differ.
export const VENUE_TAKER_FEES = {
  binance: 0.001,
  bybit: 0.001,
  okx: 0.001,
  kraken: 0.008, // Kraken Pro, first tier (30-day volume under 2.5K): 0.80% taker, 0.40% maker (December 2026)
  coinbase: 0.012, // Advanced Trade, first tier (under USD 1K a month): 1.2% taker, 0.6% maker
  kucoin: 0.001,
  bitget: 0.001,
  gate: 0.002,
  alpaca: 0,
  oanda: 0.00007, // no commission; half a typical EUR/USD spread (about 1.4 pips) per fill until the live spread is known
};

const learned = new Map();

/** Remember the taker fee an exchange reports for a market (ccxt loads it with the market list). */
export function learnFee(assetId, taker) {
  if (typeof taker === 'number' && Number.isFinite(taker) && taker >= 0 && taker < 0.05) learned.set(assetId, taker);
}

export function feeFor(asset, fallback = 0.001) {
  if (learned.has(asset.id)) return learned.get(asset.id);
  return VENUE_TAKER_FEES[asset.venue] ?? fallback;
}

/** Where the fee comes from, for display: 'exchange' | 'spread' | 'table' | 'default'. */
export function feeSource(asset) {
  if (learned.has(asset.id)) return asset.type === 'forex' ? 'spread' : 'exchange';
  return VENUE_TAKER_FEES[asset.venue] !== undefined ? 'table' : 'default';
}

export function clearLearnedFees() {
  learned.clear();
}

/**
 * Broker commission per order (buy or sell), in the instrument currency:
 *   pct of the trade value + perShare * shares, at least `min`, at most `max` and at most `maxPct` of the value.
 * Example, IBKR fixed US stocks: { perShare: 0.005, min: 1, maxPct: 0.01 }.
 */
export function commissionFee(qty, price, model) {
  if (!model || !(qty > 0) || !(price > 0)) return 0;
  const value = qty * price;
  let fee = value * (model.pct || 0) + qty * (model.perShare || 0);
  if (model.min) fee = Math.max(fee, model.min);
  if (model.max) fee = Math.min(fee, model.max);
  if (model.maxPct) fee = Math.min(fee, value * model.maxPct);
  return fee;
}

/**
 * US regulatory fees Alpaca passes on for stock SELLS (buys pay none):
 *  - SEC Section 31 fee: a fraction of the sale value (USD 20.60 per million since April 2026)
 *  - FINRA trading activity fee (TAF): per share sold, capped per trade (2026: USD 0.000195, max USD 9.79)
 * Each is rounded up to the next cent, with a one-cent minimum. Override with STOCK_SEC_FEE_PCT,
 * STOCK_TAF_PER_SHARE and STOCK_TAF_MAX when the rates change.
 */
export function regulatorySellFee(qty, price, { secPct = 0, tafPerShare = 0, tafMax = Infinity } = {}) {
  if (!(qty > 0) || !(price > 0)) return 0;
  const cents = (v) => (v > 0 ? Math.max(0.01, Math.ceil(v * 100 - 1e-9) / 100) : 0);
  return cents(qty * price * secPct) + cents(Math.min(qty * tafPerShare, tafMax));
}
