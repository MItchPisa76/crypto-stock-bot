/**
 * The European stocks eToro prices in euro. eToro writes the exchange as an ending on the symbol:
 *   ENEL.MI (Milan), SAP.DE (Germany), MC.PA (Paris)..., and AMZN.EUR for a US company quoted in euro on Xetra.
 * To add an exchange, add its ending here. Only endings whose prices are in euro belong in this list: London (.L)
 * is in pence, Zurich (.ZU) in francs. Sources: docs/brokers-plan.md section 10.
 */
export const EURO_MARKETS = {
  EUR: { exchange: 'XETR', name: 'Xetra (US company in euro)' },
  DE: { exchange: 'XETR', name: 'Germany (Xetra)' },
  MI: { exchange: 'XMIL', name: 'Borsa Italiana' },
  PA: { exchange: 'XPAR', name: 'Euronext Paris' },
  NV: { exchange: 'XAMS', name: 'Euronext Amsterdam' },
  BR: { exchange: 'XBRU', name: 'Euronext Brussels' },
  LSB: { exchange: 'XLIS', name: 'Euronext Lisbon' },
  MC: { exchange: 'XMAD', name: 'Bolsa de Madrid' },
  HE: { exchange: 'XHEL', name: 'Nasdaq Helsinki' },
};

const EURO_STOCK = /^[A-Z0-9][A-Z0-9-]{0,9}\.([A-Z]{2,3})$/; // German tickers can start with a digit (1COV.DE)

/** 'ENEL.MI' -> { exchange: 'XMIL', name: 'Borsa Italiana' }, or null when it is not a stock priced in euro. */
export function euroMarket(symbol) {
  const ending = EURO_STOCK.exec(String(symbol).toUpperCase())?.[1];
  return ending && Object.hasOwn(EURO_MARKETS, ending) ? EURO_MARKETS[ending] : null;
}

/**
 * The holiday calendar that says when the exchange is open. The bot has calendars for Milan and Xetra only; the other
 * exchanges trade the same hours (9:00 to 17:30 in Germany), so they follow Xetra. It is closed on 24 and 31 December,
 * when some of them trade half a day, and it does not know their own national holidays (Helsinki has a few).
 */
export const hoursCalendar = (exchange) => (exchange === 'XMIL' ? 'XMIL' : 'XETR');
