/** The checked query of GET /api/bias and the candle size it uses. */
import { KINDS } from './report.js';
import { INTRADAY } from './study.js';

export const TIMEFRAMES = ['15m', '30m', '1h', '4h', '1d'];

/** { id, kind, days, parts, timeframe } or { error } in plain words. */
export function parseQuery(q = {}) {
  const id = String(q.id || '');
  if (!id) return { error: 'Give the asset id.' };
  const kind = String(q.kind || 'hour');
  if (!KINDS.includes(kind)) return { error: `kind must be one of ${KINDS.join(', ')}.` };
  const intraday = INTRADAY.includes(kind);
  const timeframe = q.timeframe ? String(q.timeframe) : (intraday ? '1h' : '1d');
  if (!TIMEFRAMES.includes(timeframe)) return { error: `timeframe must be one of ${TIMEFRAMES.join(', ')}.` };
  if (intraday && timeframe === '1d') return { error: 'Hours need candles shorter than a day: pick 1h or smaller candles.' };
  const days = Math.round(Math.min(1825, Math.max(90, Number(q.days) || (intraday ? 730 : 1825))));
  const parts = Math.round(Math.min(4, Math.max(2, Number(q.parts) || 2)));
  return { id, kind, days, parts, timeframe };
}
