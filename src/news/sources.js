/**
 * Headline sources. Each returns raw items:
 *   { source, sourceId, keys: ['AAPL'] | ['BTC'], headline, summary, url, publisher, publishedAt (ms) }
 * `keys` are news keys: the stock symbol, or the base coin of a crypto pair. Forex has no news source.
 */

const CRYPTO_QUOTES = /(USDT|USDC|USD|EUR|BUSD)$/;

/** News key of an asset: AAPL for alpaca:AAPL, BTC for binance:BTC/USDT, null for forex. */
export function newsKey(asset) {
  if (!asset) return null;
  if (asset.type === 'stock') return asset.symbol.toUpperCase();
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

/**
 * CryptoPanic posts for coins (BTC, ETH...). The free developer API returns recent posts only.
 * Parsed defensively: v2 developer API fields, with v1 names as fallbacks.
 */
export async function fetchCryptoPanicNews({ keys, opts, fetchFn = fetch }) {
  if (!opts.cryptopanicToken) throw new Error('CryptoPanic needs CRYPTOPANIC_TOKEN');
  const wanted = new Set(keys);
  const q = new URLSearchParams({ auth_token: opts.cryptopanicToken, currencies: keys.join(','), kind: 'news', public: 'true' });
  const res = await fetchFn(`${opts.cryptopanicApi}?${q}`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`CryptoPanic answered ${res.status}${res.status === 401 || res.status === 403 ? ' (check CRYPTOPANIC_TOKEN)' : ''}`);
  const body = await res.json();
  const out = [];
  for (const p of body.results || []) {
    const coins = (p.instruments || p.currencies || []).map(c => String(c.code || c.symbol || '').toUpperCase().replace(CRYPTO_QUOTES, ''));
    const itemKeys = coins.filter(c => wanted.has(c));
    const publishedAt = toMs(p.published_at ?? p.created_at);
    const headline = p.title || p.headline;
    if (!itemKeys.length || publishedAt === null || !headline) continue;
    out.push({
      source: 'cryptopanic',
      sourceId: String(p.id ?? p.slug ?? headline),
      keys: [...new Set(itemKeys)],
      headline: String(headline),
      summary: String(p.description || ''),
      url: p.original_url || p.url || '',
      publisher: p.source?.title || p.source?.domain || '',
      publishedAt,
    });
  }
  return out;
}
