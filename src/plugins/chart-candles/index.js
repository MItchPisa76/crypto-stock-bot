/**
 * chart-candles plugin: a candle chart with analysis tools. All of its work is in the dashboard (ui/);
 * the server side only says the chart tool exists, so the dashboard offers it in the picker while the plugin is on.
 */
export default function register(api) {
  api.chart({ id: 'candles', label: 'Candles chart', order: 2 });
}
