/** Settings section "stopDisplay": which of the three places show the current (trailing) stop. */
export const PLACES = ['chart', 'table', 'telegram'];

export function defaults() {
  return { chart: true, table: true, telegram: true };
}

/** Merge a patch into the current settings; only true/false for the three places. */
export function validate(patch, current = defaults()) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('stopDisplay must be an object');
  const out = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (!PLACES.includes(k)) throw new Error(`stopDisplay.${k} is not a setting (use ${PLACES.join(', ')})`);
    if (typeof v !== 'boolean') throw new Error(`stopDisplay.${k} must be true or false`);
    out[k] = v;
  }
  return out;
}

/** Saved settings: unknown or broken values fall back to the defaults instead of failing. */
export function restore(saved) {
  const out = defaults();
  for (const k of PLACES) if (typeof saved?.[k] === 'boolean') out[k] = saved[k];
  return out;
}
