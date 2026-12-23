import config from '../config.js';
import { getVenue } from '../brokers/index.js';
import { venueLabel } from '../connections.js';

/**
 * Where an asset's prices come from, in plain words, so nobody mistakes delayed or partial prices for the
 * official ones: { kind, text, note }.
 *   kind  'official'  real time, from the exchange itself (or every exchange of the country)
 *         'partial'   real time and real trades, but of one exchange only
 *         'broker'    the platform's own prices (a market maker, or a market without an official exchange)
 *         'delayed'   real, but some minutes late
 *         'unknown'   the platform does not say
 *         'demo'      made up
 * A broker venue says its own with `priceSource(asset)`.
 */
export function priceSource(asset, { demo = config.demo } = {}) {
  if (demo) return { kind: 'demo', text: 'Made-up prices (demo)', note: 'No real market behind them.' };
  const venue = getVenue(asset.venue);
  if (venue) return venue.priceSource?.(asset) || { kind: 'unknown', text: `Prices from ${venue.name}`, note: 'The platform does not say if they are late.' };
  if (asset.type === 'forex') return { kind: 'broker', text: 'OANDA prices, real time', note: 'Currencies have no official exchange: these are the prices OANDA trades at.' };
  if (asset.type === 'stock') {
    return config.stocks.feed === 'iex'
      ? { kind: 'partial', text: 'Real time, IEX exchange only', note: 'Real trades, but only those made on IEX, a small part of the US market. All US exchanges in real time need Alpaca\'s paid data plan and ALPACA_FEED=sip.' }
      : config.stocks.feed === 'delayed_sip'
        ? { kind: 'delayed', text: 'All US exchanges, 15 minutes late', note: 'The official consolidated prices, late.' }
        : { kind: 'official', text: 'Real time, all US exchanges', note: 'The official consolidated prices (SIP).' };
  }
  return { kind: 'official', text: `Real time from ${venueLabel(asset.venue)}`, note: 'The exchange\'s own public prices, the same its customers trade at.' };
}
