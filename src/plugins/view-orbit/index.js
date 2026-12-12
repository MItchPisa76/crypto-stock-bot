/**
 * view-orbit plugin: the Orbit tab of the dashboard. All of its work is in the dashboard (ui/);
 * the server side only says the tab and the preview panel exist, so the dashboard shows them while the plugin is on.
 */
export default function register(api) {
  api.tab({ id: 'orbit', label: 'Orbit', order: 100 });
  // the orbit preview of the chosen asset in the Open a position form
  api.panel({ id: 'open-position', label: 'Orbit preview' });
  // the same orbit for the shown asset only, in the chart switch under the asset (after line and candles)
  api.chart({ id: 'orbit', label: 'Orbit', order: 3 });
}
