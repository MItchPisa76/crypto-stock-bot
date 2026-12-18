/**
 * display plugin: how the dashboard looks in this browser (text size, compact rows, number format, clock).
 * Dashboard only: its part in place 'app' (ui/ApplyDisplay.jsx) applies the choices to the whole page.
 * Nothing on the server: the choices are kept in the browser (localStorage `bot-display`).
 */
export default function register(api) {
  api.panel({ id: 'app', label: 'Display' });
}
