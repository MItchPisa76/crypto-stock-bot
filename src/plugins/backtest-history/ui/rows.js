/**
 * Pure helpers for the history table: one row per strategy of each saved run, filters and sorting.
 */

/** One row per strategy of every run: the run's fields (date, asset, candles, stops and costs) with the strategy's. */
export function flatRows(runs = []) {
  const out = [];
  for (const run of runs) {
    for (const r of run.rows || []) {
      out.push({
        key: `${run.id}:${r.name}`, runId: run.id, at: run.at, asset: run.asset, timeframe: run.timeframe, days: run.days,
        risk: run.risk, best: run.best === r.name, inUse: run.current === r.name, ...r,
      });
    }
  }
  return out;
}

/** The rows of one asset and / or one strategy ('' = all). */
export const filterRows = (rows, { asset = '', strategy = '' } = {}) =>
  rows.filter((r) => (!asset || r.asset === asset) && (!strategy || r.name === strategy));

export const SORTS = [
  { id: 'newest', label: 'Newest first' },
  { id: 'return', label: 'Highest return' },
  { id: 'recent', label: 'Highest recent third' },
  { id: 'sharpe', label: 'Highest Sharpe' },
  { id: 'drawdown', label: 'Smallest worst drop' },
];

const high = (k) => (a, b) => (b[k] ?? -Infinity) - (a[k] ?? -Infinity) || b.at - a.at;

/** The rows in the chosen order (a copy; an unknown choice = newest first). */
export function sortRows(rows, by = 'newest') {
  const list = rows.slice();
  if (by === 'return') return list.sort(high('returnPct'));
  if (by === 'recent') return list.sort(high('recentPct'));
  if (by === 'sharpe') return list.sort(high('sharpe'));
  if (by === 'drawdown') return list.sort((a, b) => (a.drawdownPct ?? Infinity) - (b.drawdownPct ?? Infinity) || b.at - a.at);
  return list.sort((a, b) => b.at - a.at);
}

/** "Sharp drop 4, Sell signal 12", or '' when no signal ended a trade. */
export const signalsText = (signals = {}) => Object.entries(signals).map(([name, n]) => `${name} ${n}`).join(', ');

/** The distinct values of one field, in first-seen order (for the filter lists). */
export function choicesOf(rows, field, labelField = field) {
  const seen = new Map();
  for (const r of rows) if (!seen.has(r[field])) seen.set(r[field], r[labelField]);
  return [...seen].map(([value, label]) => ({ value, label }));
}
