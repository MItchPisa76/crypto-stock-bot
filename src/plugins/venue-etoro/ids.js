/**
 * eToro asset ids. Only what the bot can price and size safely for now:
 *   etoro:AAPL      a US stock or ETF, in dollars (class shares like BRK.B allowed)
 *   etoro:BTC/USD   a crypto, in dollars (eToro's own symbol is BTC)
 * Other exchanges (symbols like BARC.L or BMW.DE) are refused: their currency and calendar are not known here.
 */
const STOCK = /^[A-Z][A-Z0-9]{0,9}(\.[ABC])?$/;
const COIN = /^([A-Z0-9]{2,10})\/USD$/;

export function parseEtoro(rest) {
  const s = String(rest).trim().toUpperCase();
  const coin = COIN.exec(s);
  if (coin) return { symbol: s, exchange: null, currency: 'USD', key: s, wholeShares: false, type: 'crypto', etoroSymbol: coin[1] };
  if (STOCK.test(s)) return { symbol: s, exchange: null, currency: 'USD', key: s, wholeShares: false, type: 'stock', etoroSymbol: s };
  throw new Error('eToro ids look like etoro:AAPL (US stocks and ETFs) or etoro:BTC/USD (crypto)');
}

/** The bot's candle sizes -> eToro's interval names. Only OneDay is shown in eToro's docs; the others are unverified. */
export const INTERVALS = { '1m': 'OneMinute', '5m': 'FiveMinutes', '15m': 'FifteenMinutes', '30m': 'ThirtyMinutes', '1h': 'OneHour', '4h': 'FourHours', '1d': 'OneDay' };
