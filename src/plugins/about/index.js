/**
 * about plugin: MItch's logo before the dashboard's name (place 'brand') and in the browser tab; a click opens
 * the About panel. Dashboard only (ui/): nothing on the server, everything shown comes from the core status.
 */
export default function register(api) {
  api.panel({ id: 'brand', label: 'About' });
}
