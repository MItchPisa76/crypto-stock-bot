/**
 * The past prices behind the Orbit tails (GET /api/orbit/tails?q=<JSON { assetId: sinceMs }>): each asset's
 * candle closes from `since` on, read through the trader handle. At most 40 assets and 400 points each.
 */
const MAX_ASSETS = 40;

/** Read the request: { id: since } with numbers only; anything else is dropped. */
export function parseQuery(q) {
  let o = null;
  try { o = JSON.parse(q || '{}'); } catch { return {}; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  return Object.fromEntries(Object.entries(o).filter(([id, t]) => typeof id === 'string' && Number.isFinite(t)).slice(0, MAX_ASSETS));
}

/** { id: [{ t, price }] } for the asked assets that the bot watches. */
export function tailsFor(trader, want) {
  const out = {};
  for (const [id, since] of Object.entries(want)) {
    if (!trader.assetState(id)) continue;
    out[id] = trader.priceHistory(id, since, 400);
  }
  return out;
}
