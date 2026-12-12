/** Settings section "liveTwin": how far a real trade may be from its paper twin before it is flagged. */
const LIMITS = { pricePct: [0.01, 10], feePts: [0.001, 5], pnlPts: [0.01, 50] };

export function defaults() {
  return { pricePct: 0.2, feePts: 0.05, pnlPts: 0.5, alert: false };
}

/** Merge a patch into the current settings: the three limits as numbers in their range, alert true/false. */
export function validate(patch, current = defaults()) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('liveTwin must be an object');
  const out = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'alert') {
      if (typeof v !== 'boolean') throw new Error('liveTwin.alert must be true or false');
      out.alert = v;
    } else if (LIMITS[k]) {
      const [lo, hi] = LIMITS[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`liveTwin.${k} must be a number from ${lo} to ${hi}`);
      out[k] = v;
    } else throw new Error(`liveTwin.${k} is not a setting (use pricePct, feePts, pnlPts, alert)`);
  }
  return out;
}

/** Saved settings: unknown or broken values fall back to the defaults instead of failing. */
export function restore(saved) {
  const out = defaults();
  for (const k of Object.keys(LIMITS)) {
    const v = saved?.[k];
    if (typeof v === 'number' && v >= LIMITS[k][0] && v <= LIMITS[k][1]) out[k] = v;
  }
  if (typeof saved?.alert === 'boolean') out.alert = saved.alert;
  return out;
}
