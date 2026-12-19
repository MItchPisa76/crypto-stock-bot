/**
 * The broker contract for real orders, shared by every broker (ccxt, Alpaca, IBKR, Saxo, Webull) so
 * LiveDesk can apply the same rules to all of them. Every method is async and throws a readable Error.
 *
 * Trading (used by LiveDesk)
 *   check()                          keys present, connection ready
 *   buy(symbol, cost, refPrice, { stop }) -> { orderId, qty, price, fee }   market buy of at most `cost` (instrument currency);
 *                                    `stop` = the planned stop, for brokers that can attach it to the order (others ignore it)
 *   sell(symbol, qty, refPrice)      -> { orderId, qty, price, fee }
 *   placeStop(symbol, qty, stop)     -> { orderId, expires, stop? }    protective stop kept at the broker; `stop` = the rate
 *                                    really set when the broker could not set it as close as asked (eToro's limits)
 *   cancel(symbol, orderId)
 *   order(symbol, orderId)           -> { status: 'open'|'filled'|'canceled', price, qty, fee, carryFee? }
 *                                    `carryFee` (optional, an open stop only) = fees charged so far on the position, such
 *                                    as eToro's overnight fees; the live desk shows it on the open position (display only)
 *   held(symbol)                     -> shares held
 *   freeCash(symbol)                 -> cash usable for this instrument, in its currency
 *   minCost(symbol, price)           -> smallest order value (one share for whole-share brokers)
 *   quoteOf(symbol)                  -> the instrument currency
 *   marketOpen(symbol)               -> is the regular session open
 *   openOrders()                     -> [{ orderId, symbol, side, qty, type, stop }]
 *   positions()                      -> [{ symbol, qty, avgPrice, currency }]
 *   cash()                           -> { currency, available, total }
 *
 *
 * Shorts (optional; LiveDesk asks only a broker with canShort === true and both methods, `canShortWith` in src/live/liveDesk.js)
 *   canShort                         true
 *   openShort(symbol, cost, refPrice, { stop }) -> { orderId, qty, price, fee }   sell first, `stop` above the price
 *   cover(symbol, qty, refPrice)     -> { orderId, qty, price, fee }   buy back
 *   placeStop / held get a last argument { short: true } for a short position (stop above the price, units sold short)
 *
 * Market data: see the venue object in registry.js (candles, clock, search, instrument).
 * Everything a broker returns is untrusted: parse numbers with toNum and reject what does not fit.
 */
export const TRADING_METHODS = ['check', 'buy', 'sell', 'placeStop', 'cancel', 'order', 'held', 'freeCash', 'minCost', 'quoteOf', 'marketOpen', 'openOrders', 'positions', 'cash'];
export const VENUE_METHODS = ['parse', 'candles', 'clock', 'search', 'instrument', 'fees', 'liveKeys', 'liveBroker'];

export function missingMethods(obj, names) {
  return names.filter(n => typeof obj?.[n] !== 'function');
}

export function assertBroker(obj) {
  const m = missingMethods(obj, TRADING_METHODS);
  if (m.length) throw new Error(`Broker is missing: ${m.join(', ')}`);
  return obj;
}

export function assertVenue(obj) {
  const m = missingMethods(obj, VENUE_METHODS);
  if (m.length) throw new Error(`Venue ${obj?.id} is missing: ${m.join(', ')}`);
  return obj;
}
