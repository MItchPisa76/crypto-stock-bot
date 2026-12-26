/**
 * Headline sources. Each returns raw items:
 *   { source, sourceId, keys: ['AAPL'] | ['BTC'], headline, summary, url, publisher, publishedAt (ms) }
 * `keys` are news keys: the stock symbol, or the base coin of a crypto pair. Alpaca's news API covers both
 * (crypto as BTCUSD), with the same keys as Alpaca prices. Forex has no news source.
 */

/**
 * A ticker with its exchange as the ending: AMZN.EUR is Amazon quoted in euro (same news as AMZN); ENEL.MI has no news,
 * because Alpaca knows US tickers only.
 */
function stockKey(symbol) {
  if (symbol.endsWith('.EUR')) return symbol.slice(0, -4);
  return /\.[A-Z]{2,3}$/.test(symbol) ? null : symbol;
}

/** News key of an asset: AAPL for alpaca:AAPL, BTC for binance:BTC/USDT, null for forex. */
export function newsKey(asset) {
  if (!asset) return null;
  if (asset.type === 'stock') return stockKey(asset.symbol.toUpperCase());
  if (asset.type === 'crypto') return asset.symbol.split('/')[0].toUpperCase();
  return null;
}

/** Symbol Alpaca's news API uses for a news key: AAPL, or BTCUSD for crypto. */
export const alpacaSymbol = (key, type) => (type === 'crypto' ? `${key}USD` : key);

const toMs = (v) => {
  const t = typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/**
 * Alpaca news (stocks, and crypto as BTCUSD). Works for history too: `start`/`end` in ms.
 * Pages through next_page_token up to `maxPages`.
 */
export async function fetchAlpacaNews({ keys, type = 'stock', start, end, limit = 50, maxPages = 20, opts, fetchFn = fetch }) {
  if (!opts.alpacaKey || !opts.alpacaSecret) throw new Error('Alpaca news needs ALPACA_API_KEY and ALPACA_SECRET_KEY');
  const bySymbol = new Map(keys.map(k => [alpacaSymbol(k, type), k]));
  const out = [];
  let token = null;
  for (let page = 0; page < maxPages; page++) {
    const q = new URLSearchParams({ symbols: [...bySymbol.keys()].join(','), limit: String(limit), sort: 'asc', include_content: 'false' });
    if (start) q.set('start', new Date(start).toISOString());
    if (end) q.set('end', new Date(end).toISOString());
    if (token) q.set('page_token', token);
    const res = await fetchFn(`${opts.alpacaNewsApi}?${q}`, {
      headers: { 'APCA-API-KEY-ID': opts.alpacaKey, 'APCA-API-SECRET-KEY': opts.alpacaSecret, accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Alpaca news answered ${res.status}${res.status === 401 || res.status === 403 ? ' (check ALPACA_API_KEY / ALPACA_SECRET_KEY)' : ''}`);
    const body = await res.json();
    for (const n of body.news || []) {
      const itemKeys = (n.symbols || []).map(s => bySymbol.get(String(s).toUpperCase())).filter(Boolean);
      const publishedAt = toMs(n.created_at ?? n.updated_at);
      if (!itemKeys.length || publishedAt === null || !n.headline) continue;
      out.push({ source: 'alpaca', sourceId: String(n.id), keys: [...new Set(itemKeys)], headline: String(n.headline), summary: String(n.summary || ''), url: n.url || '', publisher: n.source || n.author || '', publishedAt });
    }
    token = body.next_page_token;
    if (!token) break;
  }
  return out;
}
