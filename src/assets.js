import ccxt from 'ccxt';
import config from './config.js';
import { getRiskOverrides, getRefreshOverride } from './settings.js';
import { feeFor, feeSource } from './fees.js';

const STOCK_VENUE = 'alpaca';

/**
 * "binance:BTC/USDT" | "kraken:ETH/USD" | "BTC/USDT" (default exchange) | "alpaca:AAPL" | "AAPL"
 * -> { id, venue, symbol, type: 'crypto' | 'stock' }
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

export function parseAssets(specs = config.assets) {
  const seen = new Set();
  const out = [];
  for (const spec of specs) {
    const a = parseAsset(spec);
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    out.push(a);
  }
  return out;
}

function resolveFee(asset, ov) {
  if (ov.risk && ov.risk.feePct !== undefined) return { fee: ov.risk.feePct, source: 'override' };
  if (config.fees[asset.venue] !== undefined) return { fee: config.fees[asset.venue], source: 'config' };
  if (asset.type === 'stock') return { fee: config.risk.stockFeePct, source: 'config' };
  if (config.risk.feePctSet) return { fee: config.risk.feePct, source: 'config' };
  return { fee: feeFor(asset, config.risk.feePct), source: feeSource(asset) };
}

/**
 * Effective parameters for one asset.
 * Priority (low -> high): defaults/env/file  <  per-asset overrides  <  runtime settings (risk only).
 * The trading fee follows the order described in fees.js.
 */
export function getAssetParams(asset) {
  const ov = config.overrides[asset.id] || config.overrides[asset.symbol] || {};
  const defaultTf = asset.type === 'stock' ? config.stocks.timeframe : config.crypto.timeframe;
  const { fee, source } = resolveFee(asset, ov);
  return {
    timeframe: ov.timeframe || defaultTf,
    strategy: { ...config.strategy, ...(ov.strategy || {}) },
    risk: {
      ...config.risk,
      ...(ov.risk || {}),
      ...getRiskOverrides(),
      feePct: fee,
      // sell-only regulatory fees (stocks)
      sellFees: asset.type === 'stock' ? { ...config.risk.stockSellFees, ...(ov.risk?.sellFees || {}) } : null,
    },
    feeSource: source,
    // runtime setting > per-asset override > REFRESH_SECONDS
    refreshSeconds: getRefreshOverride() ?? ov.refreshSeconds ?? config.refreshSeconds,
  };
}
