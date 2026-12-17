/**
 * The whole bias answer for one asset and slot kind, from its candles: the study, the window it suggests and,
 * when the strategy-bias plugin is loaded, the walk-forward test of that window on unseen data.
 * Pure: the route (index.js, through worker.js) and the CLI (cli.js) both call it.
 */
import { biasStudy } from './study.js';
import { bestWindow, STRATEGY_KINDS } from './windows.js';
import { biasWalkForward } from './walk.js';

export const KINDS = ['hour', 'week', 'monthDay', 'month'];
export const KIND_LABELS = { hour: 'Hour of the day', week: 'Hour of the week', monthDay: 'Trading day of the month', month: 'Month of the year' };

/** 'long' | 'short' | 'both' (the trader's direction) -> the side a window may take. */
export const sideFor = (direction) => (direction === 'both' ? 'auto' : direction === 'short' ? 'short' : 'long');

/**
 * @param canTrade true when the strategy-bias plugin is loaded (the walk-forward needs it)
 * @returns { study, suggested, walk, notes }
 */
export function biasReport(candles, { asset, kind = 'hour', parts = 2, timeframeMs, baseOpts = {}, side = 'long', canTrade = true, iterations = 2000 } = {}) {
  const study = biasStudy(candles, { asset, kind, parts, timeframeMs });
  const suggested = bestWindow(study.slots, kind, { side });
  const notes = [];
  let walk = null;
  if (!STRATEGY_KINDS.includes(kind)) notes.push('Months of the year are shown for study only: the bias strategy trades hours, weekdays and trading days.');
  else if (!canTrade) notes.push('Switch on the strategy-bias plugin (Plugins tab) to test the window on unseen data.');
  else walk = biasWalkForward(candles, { asset, kind, baseOpts, side, timeframeMs, iterations });
  return { study, suggested, walk, notes };
}
