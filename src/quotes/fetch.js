import { getCryptoExchange } from '../exchange/crypto.js';
import stocksExchange from '../exchange/stocks.js';
import { getVenue } from '../brokers/index.js';

/**
 * The latest bid and ask of assets of ONE platform: Map(asset id -> { bid, ask, delayed? }). Read only.
 * An asset the platform gives no quote for is simply missing.
 */
export async function fetchQuotes(venue, assets) {
  const broker = getVenue(venue);
  if (broker) return broker.quotes ? broker.quotes(assets) : new Map();
  if (assets[0].type === 'forex') return new Map(); // OANDA's spread comes with its candles (exchange/forex.js)
  if (assets[0].type === 'stock') {
    const bySymbol = await stocksExchange.fetchQuotes(assets.map((a) => a.symbol));
    return new Map(assets.filter((a) => bySymbol[a.symbol]).map((a) => [a.id, bySymbol[a.symbol]]));
  }
  return cryptoQuotes(getCryptoExchange(venue).exchange, assets);
}

/** One call for every pair where the exchange can, else (or for a pair without bid and ask) its order book. */
export async function cryptoQuotes(ex, assets) {
  const out = new Map();
  const keep = (a, bid, ask) => { if (bid > 0 && ask > 0) out.set(a.id, { bid, ask }); };
  if (assets.length > 1 && ex.has?.fetchTickers) {
    const tickers = await ex.fetchTickers(assets.map((a) => a.symbol)).catch(() => ({})); // one unknown pair fails them all
    for (const a of assets) keep(a, tickers[a.symbol]?.bid, tickers[a.symbol]?.ask);
  }
  let failed = null;
  for (const a of assets.filter((x) => !out.has(x.id))) {
    try {
      const book = await ex.fetchOrderBook(a.symbol);
      keep(a, book?.bids?.[0]?.[0], book?.asks?.[0]?.[0]);
    } catch (err) { failed = err; }
  }
  if (!out.size && failed) throw failed;
  return out;
}
