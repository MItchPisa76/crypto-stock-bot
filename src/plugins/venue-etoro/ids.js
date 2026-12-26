import { euroMarket } from './euroMarkets.js';

/**
 * eToro asset ids. Only what the bot can price and size safely for now:
 *   etoro:AAPL         a US stock or ETF, in dollars (class shares like BRK.B allowed)
 *   etoro:ENEL.MI      a European stock in euro, or a US one quoted in euro (etoro:AMZN.EUR); paper only (euroMarkets.js)
 *   etoro:BTC/USD      a crypto, in dollars (eToro's own symbol is BTC)
 *   etoro:cfd:SPX500   a CFD market priced in dollars: a US index or a commodity from CFD_MARKETS,
 *                      or a currency pair ending in USD (etoro:cfd:EURUSD). Paper and backtests only.
 * Other exchanges (symbols like BARC.L, in pence) and CFDs priced in another currency (GER40, USDJPY) are
 * refused: their currency is not known here.
 */
const STOCK = /^[A-Z][A-Z0-9]{0,9}(\.[ABC])?$/;
const COIN = /^([A-Z0-9]{2,10})\/USD$/;
const CFD = /^CFD:([A-Z0-9.]{2,12})$/;
const USD_PAIR = /^[A-Z]{3}USD$/;

/** eToro's symbols for the CFD markets priced in dollars (from eToro's site; unverified in the API, docs/brokers-plan.md §10). */
export const CFD_MARKETS = {
  SPX500: 'index', NSDQ100: 'index', DJ30: 'index',
  GOLD: 'commodity', SILVER: 'commodity', OIL: 'commodity', EUROOIL: 'commodity', NATGAS: 'commodity', COPPER: 'commodity', PLATINUM: 'commodity', PALLADIUM: 'commodity',
};

/** eToro's own spelling where it is not all capitals (sent when looking a symbol up). */
const SPELLING = { EUROOIL: 'EuroOIL' };

/** Plain words for the add dialog's search, where eToro's own name does not say them (eToro calls OIL just "Oil"). */
export const CFD_WORDS = {
  OIL: 'Crude oil, WTI', EUROOIL: 'Brent crude oil', NATGAS: 'Natural gas',
  SPX500: 'S&P 500', NSDQ100: 'Nasdaq 100', DJ30: 'Dow Jones 30',
};

/** An eToro CFD symbol -> 'index' | 'commodity' | 'forex', or null when its currency is not known to be dollars. */
export function cfdMarket(etoroSymbol) {
  const s = String(etoroSymbol).toUpperCase();
  if (CFD_MARKETS[s]) return CFD_MARKETS[s];
  if (USD_PAIR.test(s) && s !== 'USDUSD') return 'forex';
  return null;
}

export function parseEtoro(rest) {
  const s = String(rest).trim().toUpperCase();
  const cfd = CFD.exec(s);
  if (cfd) {
    const market = cfdMarket(cfd[1]);
    if (!market) throw new Error(`eToro CFDs the bot can price in dollars: ${Object.keys(CFD_MARKETS).join(', ')} and currency pairs ending in USD (etoro:cfd:EURUSD)`);
    const symbol = `cfd:${cfd[1]}`;
    return { symbol, exchange: null, currency: 'USD', key: symbol, wholeShares: false, type: 'cfd', market, etoroSymbol: SPELLING[cfd[1]] || cfd[1] };
  }
  const coin = COIN.exec(s);
  if (coin) return { symbol: s, exchange: null, currency: 'USD', key: s, wholeShares: false, type: 'crypto', etoroSymbol: coin[1] };
  if (STOCK.test(s)) return { symbol: s, exchange: null, currency: 'USD', key: s, wholeShares: false, type: 'stock', etoroSymbol: s };
  const euro = euroMarket(s);
  if (euro) return { symbol: s, exchange: euro.exchange, currency: 'EUR', key: s, wholeShares: false, type: 'stock', etoroSymbol: s };
  throw new Error('eToro ids look like etoro:AAPL (US stocks and ETFs), etoro:ENEL.MI or etoro:AMZN.EUR (stocks in euro), etoro:BTC/USD (crypto) or etoro:cfd:SPX500 (CFDs in dollars)');
}

/** The bot's candle sizes -> eToro's interval names. Only OneDay is shown in eToro's docs; the others are unverified. */
export const INTERVALS = { '1m': 'OneMinute', '5m': 'FiveMinutes', '15m': 'FifteenMinutes', '30m': 'ThirtyMinutes', '1h': 'OneHour', '4h': 'FourHours', '1d': 'OneDay' };
