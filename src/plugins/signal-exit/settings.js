/**
 * The plugin's settings section "signalExit": { mode, tightenPct }, and the one decision it makes.
 * Pure: no imports, so the dashboard form reads the same CHOICES.
 */
export const CHOICES = [
  { id: 'sell', label: 'Sell on the signal', hint: 'as without this plugin' },
  { id: 'fees', label: 'Sell only once the fees are covered', hint: 'below that, the stop-loss, take-profit and trailing stop decide' },
  { id: 'tighten', label: 'Tighten the stop instead', hint: 'the stop moves up to just under the price; a further drop sells' },
  { id: 'ignore', label: 'Ignore the signal', hint: 'only the stop-loss, take-profit and trailing stop close it' },
];
const IDS = CHOICES.map((c) => c.id);
export const DEFAULTS = { mode: 'sell', tightenPct: 0.01 };
export const MAX_TIGHTEN = 0.2; // a stop 20% under the price is no longer "tight"

/** Check a change from the dashboard / API; returns the new value or throws a readable error. */
export function validate(patch, current) {
  const next = { ...DEFAULTS, ...current };
  if (patch.mode !== undefined) {
    if (!IDS.includes(patch.mode)) throw new Error(`signalExit.mode must be one of ${IDS.join(', ')}`);
    next.mode = patch.mode;
  }
  if (patch.tightenPct !== undefined) {
    const n = Number(patch.tightenPct);
    if (!Number.isFinite(n) || n <= 0 || n > MAX_TIGHTEN) throw new Error(`signalExit.tightenPct must be above 0 and at most ${MAX_TIGHTEN * 100}%`);
    next.tightenPct = n;
  }
  return next;
}

/** The choice for one position: its own (from the Open a position form), else the setting. */
export const choiceOf = (ctx, s) => (IDS.includes(ctx.choice) ? ctx.choice : s.mode);

/**
 * The answer to the core's exitSignal hook (see docs/plugins.md): undefined = sell, { hold } or { stop }.
 * A short is mirrored: its fees are covered below the break-even, and its stop tightens down to above the price.
 */
export function decide(ctx, s) {
  const choice = choiceOf(ctx, s);
  if (choice === 'ignore') return { hold: true, reason: 'sell signals are ignored for this position' };
  if (choice === 'tighten') {
    const pct = s.tightenPct || DEFAULTS.tightenPct;
    return { stop: ctx.price * (ctx.short ? 1 + pct : 1 - pct), reason: `stop tightened to ${(pct * 100).toFixed(2)}% from the price` };
  }
  if (choice === 'fees') {
    const be = ctx.breakEven;
    if (!(be > 0)) return undefined; // no fee price known: sell, as without the plugin
    const covered = ctx.short ? ctx.price <= be : ctx.price >= be;
    return covered ? undefined : { hold: true, reason: `fees not covered yet (at ${be.toPrecision(6)})` };
  }
  return undefined; // sell
}
