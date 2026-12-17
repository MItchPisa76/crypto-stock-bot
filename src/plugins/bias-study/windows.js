/**
 * The window a bias strategy would trade, picked from a study: the run of neighbouring slots with the biggest
 * total average change (up for long, down for short), and the strategy-bias option values for it.
 */
import { slotsOf, slotLabel } from '../../calendar/slots.js';

/** The longest window tried, in slots, per kind. */
export const MAX_LEN = { hour: 12, week: 48, monthDay: 10 };
export const STRATEGY_KINDS = Object.keys(MAX_LEN); // month of the year: study only

/**
 * { kind, start, end, last, side, total, label } or null. `start` = the first slot in, `end` = the first slot out
 * (what strategy-bias calls start and end), `last` = the last slot in. Hours and weeks may wrap; days of the
 * month do not (a window ends inside its month). side 'long' | 'short' | 'auto' (the larger of the two).
 */
export function bestWindow(slots, kind, { side = 'long', maxLen = MAX_LEN[kind] } = {}) {
  if (!STRATEGY_KINDS.includes(kind)) return null;
  const order = slotsOf(kind);
  const val = new Map(slots.map((s) => [s.slot, s.mean ?? 0]));
  const wrap = kind !== 'monthDay';
  const n = order.length;
  let best = null;
  for (const dir of side === 'auto' ? ['long', 'short'] : [side]) {
    const sign = dir === 'short' ? -1 : 1;
    for (let i = 0; i < n; i++) {
      let total = 0;
      for (let len = 1; len <= maxLen; len++) {
        const j = i + len - 1;
        if (!wrap && j >= n - 1) break; // keep the exit day inside the month
        total += sign * val.get(order[j % n]);
        // a bigger total wins; on a tie the shorter window (less time in the market for the same move)
        if (!best || total > best.total + 1e-12 || (Math.abs(total - best.total) <= 1e-12 && len < best.len)) best = { side: dir, i, len, total };
      }
    }
  }
  if (!best || !(best.total > 0)) return null; // nothing moves the chosen way
  const start = order[best.i];
  const last = order[(best.i + best.len - 1) % n];
  const end = order[(best.i + best.len) % n];
  return {
    kind, start, end, last, side: best.side, total: best.side === 'short' ? -best.total : best.total,
    label: `${slotLabel(kind, start)} to ${slotLabel(kind, end)}`,
  };
}

/** The strategy-bias option values for a window. */
export function strategyValues(w) {
  const base = { name: 'bias', biasSide: w.side };
  if (w.kind === 'hour') return { ...base, biasMode: 'hour', biasStartHour: w.start, biasEndHour: w.end };
  if (w.kind === 'week') return { ...base, biasMode: 'week', biasStartDay: Math.floor(w.start / 24) + 1, biasStartHour: w.start % 24, biasEndDay: Math.floor(w.end / 24) + 1, biasEndHour: w.end % 24 };
  return { ...base, biasMode: 'monthDay', biasStartTday: w.start, biasEndTday: w.end };
}

/** The window the strategy's current option values describe (for the chart), with its label; null for another strategy. */
export function windowFromValues(p) {
  if (!p || p.name !== 'bias') return null;
  const kind = ['week', 'monthDay'].includes(p.biasMode) ? p.biasMode : 'hour';
  const w = kind === 'week' ? { kind, start: (p.biasStartDay - 1) * 24 + p.biasStartHour, end: (p.biasEndDay - 1) * 24 + p.biasEndHour, side: p.biasSide }
    : kind === 'monthDay' ? { kind, start: p.biasStartTday, end: p.biasEndTday, side: p.biasSide }
      : { kind, start: p.biasStartHour, end: p.biasEndHour, side: p.biasSide };
  return { ...w, label: `${slotLabel(kind, w.start)} to ${slotLabel(kind, w.end)}` };
}
