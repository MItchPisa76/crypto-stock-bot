/** Small helpers for strategy code (core, so every strategy plugin can import them). */
export const last = (a, n = 1) => a[a.length - n];
/** Latest value of a technicalindicators indicator over `values`, or null when there are too few. */
export const lastOf = (Ind, period, values) => (values.length >= period ? last(Ind.calculate({ period, values })) ?? null : null);
export const highest = (a) => Math.max(...a);
export const lowest = (a) => Math.min(...a);
