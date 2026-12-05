/** '5m' | '1h' | '1d' -> milliseconds (defaults to 5 minutes on bad input). */
export function timeframeToMs(tf) {
  const m = /^(\d+)([mhd])$/.exec(String(tf));
  if (!m) return 5 * 60_000;
  return parseInt(m[1], 10) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2]];
}
