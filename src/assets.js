import ccxt from 'ccxt';
import config from './config.js';
import { getRiskOverrides } from './settings.js';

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

/**
 * Effective parameters for one asset.
 * Priority (low -> high): defaults/env/file  <  per-asset overrides  <  runtime settings (risk only).
 */
export function getAssetParams(asset) {
  const ov = config.overrides[asset.id] || config.overrides[asset.symbol] || {};
  const defaultTf = asset.type === 'stock' ? config.stocks.timeframe : config.crypto.timeframe;
  return {
    timeframe: ov.timeframe || defaultTf,
    strategy: { ...config.strategy, ...(ov.strategy || {}) },
    risk: {
      ...config.risk,
      ...(asset.type === 'stock' ? { feePct: config.risk.stockFeePct } : {}),
      ...(ov.risk || {}),
      ...getRiskOverrides(),
    },
  };
}
