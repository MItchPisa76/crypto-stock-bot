import ccxt from 'ccxt';
import config from './config.js';
import { getRiskOverrides, getRefreshOverride, getTimeframeOverride, getStrategyOverride } from './settings.js';
import { savedDefaults, savedAssetValues } from './strategy/userOptions.js';
import { feeFor, feeSource } from './fees.js';
import { spreadFor } from './quotes/store.js';
import { getVenue } from './brokers/index.js';
import { registerCurrency } from './utils/money.js';

const STOCK_VENUE = 'alpaca';
const FOREX_VENUE = 'oanda';
const FOREX_ALIASES = ['oanda', 'forex', 'fx'];
const VENUE_TYPES = ['stock', 'crypto', 'cfd']; // what a broker venue's parse may answer

/**
 * "binance:BTC/USDT" | "kraken:ETH/USD" | "BTC/USDT" (default exchange) | "alpaca:AAPL" | "AAPL"
 * | "oanda:EUR/USD" (also "forex:EURUSD", "fx:EUR_USD")
 * -> { id, venue, symbol, type: 'crypto' | 'stock' | 'forex' | 'cfd' } ('cfd' only from a venue, e.g. etoro:cfd:SPX500)
 */
export function parseAsset(spec) {
  let venue;
  let symbol;
  const s = String(spec).trim();
  if (s.includes(':')) {
    [venue, symbol] = [s.slice(0, s.indexOf(':')).toLowerCase(), s.slice(s.indexOf(':') + 1).trim()];
  } else if (s.includes('/')) {
    venue = config.crypto.exchange;
    symbol = s;
  } else {
    venue = STOCK_VENUE;
    symbol = s;
  }

  const broker = getVenue(venue);
  if (broker) {
    const p = broker.parse(symbol, spec);
    // a venue may mark an asset as crypto (eToro coins) or as a CFD market (eToro indices, commodities, currencies,
    // with `market` saying which); everything else on a broker venue is a stock
    const type = VENUE_TYPES.includes(p.type) ? p.type : 'stock';
    const asset = { id: `${broker.id}:${p.key}`, venue: broker.id, symbol: p.symbol, type, exchange: p.exchange || null, currency: p.currency || null, wholeShares: p.wholeShares !== false };
    if (type === 'cfd') asset.market = p.market || null;
    if (asset.currency) registerCurrency(asset.id, asset.currency);
    return asset;
  }

  if (FOREX_ALIASES.includes(venue)) {
    const m = /^([A-Za-z]{3})[/_]?([A-Za-z]{3})$/.exec(symbol);
    if (!m) throw new Error(`Forex pair "${spec}" must look like EUR/USD, e.g. oanda:EUR/USD`);
    symbol = `${m[1]}/${m[2]}`.toUpperCase();
    return { id: `${FOREX_VENUE}:${symbol}`, venue: FOREX_VENUE, symbol, type: 'forex' };
  }

  const type = venue === STOCK_VENUE ? 'stock' : 'crypto';
  if (type === 'crypto') {
    if (!ccxt.exchanges.includes(venue)) throw new Error(`Unknown exchange "${venue}" in asset "${spec}"`);
    if (!symbol.includes('/')) throw new Error(`Crypto asset "${spec}" must look like BASE/QUOTE, e.g. ${venue}:BTC/USDT`);
    symbol = symbol.toUpperCase();
  } else {
    symbol = symbol.toUpperCase();
  }
  return { id: `${venue}:${symbol}`, venue, symbol, type };
}

/**
 * Every asset of the list. An asset whose platform is not loaded (its plugin is off or removed) comes back as
 * { id: spec, venue, type: 'unknown' } so the trader can keep it in the saved list without loading it.
 */
export function parseAssets(specs = config.assets) {
  const seen = new Set();
  const out = [];
  for (const spec of specs) {
    let a;
    try {
      a = parseAsset(spec);
    } catch (err) {
      const s = String(spec).trim();
      if (!/^Unknown exchange/.test(err.message) || !s.includes(':')) throw err;
      a = { id: s, venue: s.slice(0, s.indexOf(':')).toLowerCase(), type: 'unknown' };
    }
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    out.push(a);
  }
  return out;
}

function resolveFee(asset, ov, ownCash) {
  if (ov.risk && ov.risk.feePct !== undefined) return { fee: ov.risk.feePct, source: 'override' };
  const broker = getVenue(asset.venue);
  if (broker) {
    // broker model: commission per order (pct / per share / minimum) plus the currency conversion cost
    const m = broker.fees(asset);
    const fxPct = !ownCash && asset.currency && asset.currency !== config.account.currency ? m.fxPct || 0 : 0;
    const pct = config.fees[asset.venue] !== undefined ? config.fees[asset.venue] : m.pct || 0;
    return { fee: pct + fxPct, source: config.fees[asset.venue] !== undefined ? 'config' : m.source || 'model', commission: m.commission || null, fxPct };
  }
  if (config.fees[asset.venue] !== undefined) return { fee: config.fees[asset.venue], source: 'config' };
  if (asset.type === 'stock') return { fee: config.risk.stockFeePct, source: 'config' };
  if (config.risk.feePctSet) return { fee: config.risk.feePct, source: 'config' };
  return { fee: feeFor(asset, config.risk.feePct), source: feeSource(asset) };
}

/**
 * One asset's strategy settings. The name: chosen in the dashboard > per-asset override > STRATEGY.
 * Each option, weakest first: code default (added later by resolveStrategy) < .env / bot.config.json
 * "strategy" < dashboard default for that strategy < per-asset "strategy" in bot.config.json < the asset's
 * own dashboard value (src/strategy/userOptions.js).
 */
function strategyParams(id, ov, name = getStrategyOverride(id) || ov.strategy?.name || config.strategy.name) {
  return { ...config.strategy, ...savedDefaults(name), ...(ov.strategy || {}), ...savedAssetValues(id, name), name };
}

/** The strategy settings this asset would use with strategy `name` (for comparing strategies on it). */
export function strategyParamsAs(asset, name) {
  return strategyParams(asset.id, config.overrides[asset.id] || config.overrides[asset.symbol] || {}, name);
}

/**
 * Effective parameters for one asset.
 * Priority (low -> high): defaults/env/file  <  per-asset overrides  <  runtime settings (risk only).
 * The trading fee follows the order described in fees.js.
 * @param ownCash  true = paid from a cash in the asset's own currency (paper): no currency conversion cost
 */
export function getAssetParams(asset, { ownCash = false } = {}) {
  const ov = config.overrides[asset.id] || config.overrides[asset.symbol] || {};
  const defaultTf = asset.type === 'stock' ? config.stocks.timeframe : asset.type === 'forex' ? config.forex.timeframe : config.crypto.timeframe;
  const { fee, source, commission = null, fxPct = 0 } = resolveFee(asset, ov, ownCash);
  const spread = spreadFor(asset.id);
  return {
    // runtime setting (dashboard) > per-asset override > default
    timeframe: getTimeframeOverride(asset.id) || ov.timeframe || defaultTf,
    strategy: strategyParams(asset.id, ov),
    risk: {
      ...config.risk,
      ...(ov.risk || {}),
      ...getRiskOverrides(),
      // forex pays the spread as its fee, so the generic crypto slippage would double count it
      ...(asset.type === 'forex' && ov.risk?.slippagePct === undefined ? { slippagePct: config.forex.slippagePct } : {}),
      feePct: fee,
      ...(spread !== null ? { spreadPct: spread } : {}), // the real bid/ask spread now (src/quotes), for backtests too
      // per-order commission (broker fee models), in the instrument currency
      commission: ov.risk?.commission ?? commission,
      // sell-only US regulatory fees (stocks in dollars)
      sellFees: asset.type === 'stock' && (!asset.currency || asset.currency === 'USD') ? { ...config.risk.stockSellFees, ...(ov.risk?.sellFees || {}) } : null,
    },
    feeSource: source,
    fxFeePct: fxPct,
    // runtime setting > per-asset override > REFRESH_SECONDS
    refreshSeconds: getRefreshOverride() ?? ov.refreshSeconds ?? config.refreshSeconds,
  };
}
