/**
 * Stock brokers added on top of Alpaca (IBKR, Saxo, Webull). Each registers one venue object:
 *
 *   id, name, type: 'stock'
 *   parse(rest, spec)            -> { symbol, exchange, currency|null, wholeShares, key }  (validates, throws a readable Error)
 *   candles(asset, tf, opts)     -> [{ timestamp, open, high, low, close, volume }] oldest first ({ limit, since })
 *   clock(asset)                 -> { isOpen, nextOpen|null }
 *   search(text)                 -> [{ spec, symbol, exchange, currency, name }]
 *   instrument(asset)            -> { currency, ... }    looked up once; fills asset.currency when the id has none
 *   fees(asset)                  -> { pct, commission: { pct, perShare, min, max, maxPct }|null, fxPct, source }
 *   liveKeys(sandbox)            -> { ok, missing: [env names] }
 *   liveBroker({ sandbox })      -> a broker with the LiveDesk methods (see interface.js)
 *   demo: { price, currency }    -> made-up values for demo mode (no network)
 *   presets: ['AAPL', ...]       -> quick picks in the add dialog
 *   confirmText                  -> optional: text to type before real money (default: the venue id)
 *   marketList()                 -> optional: { assets, volume, note? } every asset for the add dialog (rows as in src/markets/index.js); demo.list in demo mode
 *   assetVeto(asset)             -> optional: why this one asset cannot use real money (a text), else null
 *   liveVeto(sandbox)            -> optional: why the platform cannot use real orders now (a text), else null
 *   quotes(assets)               -> optional: Map(id -> { bid, ask, delayed? }) for the spread (src/quotes); none = spread not known
 *   priceSource(asset)           -> optional: { kind, text, note }, where the prices come from (kinds in src/quotes/source.js)
 *   refreshFloorMs               -> optional: fastest price poll per asset this platform allows (default 3000 ms)
 */
const venues = new Map();

export function registerVenue(v) {
  if (!/^[a-z][a-z0-9]{1,15}$/.test(v.id)) throw new Error(`Bad venue id "${v.id}"`);
  venues.set(v.id, v);
  return v;
}

export const getVenue = (id) => venues.get(String(id || '').toLowerCase()) || null;
export const brokerVenues = () => [...venues.values()];
export const unregisterVenue = (id) => venues.delete(id); // tests
