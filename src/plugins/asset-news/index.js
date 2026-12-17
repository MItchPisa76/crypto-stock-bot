/**
 * asset-news plugin: the shown asset's news at the top of the asset view (dashboard place 'asset-top', ui/).
 * Dashboard only: it reads the core GET /api/news (src/news/*), so with the news feed off it only says so.
 */
export default function register(api) {
  api.panel({ id: 'asset-top', label: 'News' });
}
