/**
 * Dashboard part of the currency-portfolios plugin, found by client/src/pluginUi.js: the cards by currency at the
 * top of the Portfolio view (place 'portfolio-top' in Portfolio.jsx).
 */
import CurrencyPortfolios from './CurrencyPortfolios.jsx'

export default {
  panels: { 'portfolio-top': CurrencyPortfolios },
}
