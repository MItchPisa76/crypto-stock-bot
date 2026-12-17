/**
 * asset-positions: the shown asset's open position and closed trades at the bottom of the asset view.
 * Dashboard only: the rows come from the status and the trades the dashboard already has (ui/).
 */
export const PANEL = { id: 'asset-positions', label: 'Positions of this asset' };

export default function register(api) {
  api.panel(PANEL);
}
