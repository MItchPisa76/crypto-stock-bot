/**
 * What a trade's signals did, kept on the position and copied to its closing trade (display only):
 *   openedBy     { how, strategy: { name, label } }  how = 'signal' (the strategy's buy, automatic),
 *                'approved' (the strategy's buy, approved in the dashboard or Telegram), 'manual' (Open a position)
 *   signalLog    { [signal id]: { label, fired, moved, sold, kept, last, note } }  the position signals' answers
 *                while it was open (signals plugin): fired = times it answered, moved = times it moved the stop,
 *                sold = it sold the position, kept = it kept the position against a sell signal
 * The paper executor and the real-money desk copy them to the sell trade as `openedBy` and `signalStats`;
 * the trader and the backtester fill them in the same way.
 */

/** The `openedBy` record for a new position. */
export const openedBy = (how, strategy) => ({ how, strategy: strategy ? { name: strategy.name, label: strategy.label } : null });

/** Count one answer of the signals plugin on a position (paper, real money or backtest). Returns the entry. */
export function noteSignal(pos, answer, time = Date.now()) {
  if (!pos || !answer?.signal) return null;
  const log = (pos.signalLog ||= {});
  const e = (log[answer.signal] ||= { label: answer.label || answer.signal, fired: 0, moved: 0, sold: 0, kept: 0, last: null, note: null });
  e.fired += 1;
  if (answer.action === 'sell') e.sold += 1;
  if (answer.action === 'hold') e.kept += 1;
  e.last = time;
  e.note = answer.reason || null;
  return e;
}

/** The answer's stop really moved (a stop only moves closer, so not every answer moves it). */
export function noteMoved(pos, answer) {
  const e = pos?.signalLog?.[answer?.signal];
  if (e) e.moved += 1;
}

/** The two display fields a closing trade takes from its position (none when the position has neither). */
export const closingFields = (pos) => ({
  ...(pos?.openedBy ? { openedBy: pos.openedBy } : {}),
  ...(pos?.signalLog && Object.keys(pos.signalLog).length ? { signalStats: structuredClone(pos.signalLog) } : {}),
});
