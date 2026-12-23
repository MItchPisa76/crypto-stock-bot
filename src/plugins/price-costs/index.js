/**
 * price-costs plugin: the spread, the fee and the origin of the prices at the top of the asset view (dashboard
 * place 'asset-top', ui/). Display only: the numbers come from the core status (`symbols[]`: quote, costs,
 * priceSource); the paper account pays them with or without this plugin.
 */
export default function register(api) {
  api.panel({ id: 'asset-top', label: 'Prices and costs' });
}
