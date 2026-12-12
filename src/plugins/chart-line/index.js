/**
 * chart-line plugin: the line chart of the shown asset. All of its work is in the dashboard (ui/);
 * the server side only says the chart tool exists, so the dashboard offers it while the plugin is on.
 */
export default function register(api) {
  api.chart({ id: 'line', label: 'Line chart', order: 1 });
}
