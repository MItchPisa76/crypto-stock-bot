/** The plugin's settings section "marketClose": { on, minutes }, defaults from .env. */
export const MINUTES = [1, 120];

const bool = (v, d) => (v === undefined || v === '' ? d : !/^(false|0|no|off)$/i.test(String(v)));

export function defaultsFromEnv(env = process.env) {
  const m = Number(env.MARKET_CLOSE_MINUTES);
  return {
    on: bool(env.MARKET_CLOSE_EXIT, true),
    minutes: Number.isInteger(m) && m >= MINUTES[0] && m <= MINUTES[1] ? m : 10,
  };
}

/** Check a change from the dashboard / API; returns the new value or throws a readable error. */
export function validate(patch, current) {
  const next = { ...current };
  if (patch.on !== undefined) {
    if (typeof patch.on !== 'boolean') throw new Error('marketClose.on must be true or false');
    next.on = patch.on;
  }
  if (patch.minutes !== undefined) {
    const n = Number(patch.minutes);
    if (!Number.isInteger(n) || n < MINUTES[0] || n > MINUTES[1]) throw new Error(`marketClose.minutes must be a whole number from ${MINUTES[0]} to ${MINUTES[1]}`);
    next.minutes = n;
  }
  return next;
}
