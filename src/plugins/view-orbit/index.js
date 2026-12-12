/**
 * view-orbit plugin: the Orbit tab of the dashboard. All of its work is in the dashboard (ui/);
 * the server side only says the tab exists, so the dashboard shows it while the plugin is on.
 */
export default function register(api) {
  api.tab({ id: 'orbit', label: 'Orbit', order: 100 });
}
