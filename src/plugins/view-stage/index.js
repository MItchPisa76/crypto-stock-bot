/**
 * view-stage plugin: the Stage, a board view (dashboard place 'board-view', a button under Portfolio in the assets
 * list). Everything is in ui/: favorites (from the status field `ratings` of the asset-ratings plugin, when it is on),
 * a live line of signals, a chart of the open positions or of the picked asset, and animations. No server side.
 */
export default function register(api) {
  api.panel({ id: 'board-view', label: 'Stage' });
}
