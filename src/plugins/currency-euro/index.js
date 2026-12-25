/**
 * currency-euro: the euro card of the Portfolio view's split by currency (dashboard place 'portfolio-currency', ui/).
 * The split itself is the currency-portfolios plugin. Display only: paper cash, positions and trades are not touched.
 */
export const PANEL = { id: 'portfolio-currency', label: 'Euro', order: 20 };

export default function register(api) {
  api.panel(PANEL);
}
