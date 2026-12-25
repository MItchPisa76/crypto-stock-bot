/**
 * currency-euro: the switch for euro in the whole bot. The core does the work: plugin.json says `"currency": "EUR"`,
 * and while this plugin is off nothing in that currency is loaded, shown or traded (src/currencies.js). While it is on,
 * it adds the euro's card to the Portfolio view's split by currency (place 'portfolio-currency', currency-portfolios).
 */
export const PANEL = { id: 'portfolio-currency', label: 'Euro', order: 20 };

export default function register(api) {
  api.panel(PANEL);
}
