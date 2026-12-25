/**
 * currency-dollar: the switch for dollars (and dollar stablecoins) in the whole bot. The core does the work: plugin.json says `"currency": "USD"`,
 * and while this plugin is off nothing in that currency is loaded, shown or traded (src/currencies.js). While it is on,
 * it adds the dollar's card to the Portfolio view's split by currency (place 'portfolio-currency', currency-portfolios).
 */
export const PANEL = { id: 'portfolio-currency', label: 'Dollars', order: 10 };

export default function register(api) {
  api.panel(PANEL);
}
