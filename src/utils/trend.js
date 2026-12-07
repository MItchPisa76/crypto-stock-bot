/**
 * Recent trend of a price, for the Orbit view: a straight line fitted (least squares) through the last
 * `n` closed candles and the latest price. Returns { pct, perMin, minutes, dir } or null without data:
 *   pct     change over the window, as a fraction (0.01 = +1%)
 *   perMin  the line's slope, in price per minute (used to estimate when a target is reached)
 *   minutes how long the window is
 *   dir     'up' | 'down' | 'flat' (flat when the window moved less than `flatPct`)
 */
export function recentTrend(closes, last, tfMs, { n = 12, flatPct = 0.0005 } = {}) {
  const ys = [...(closes || []).slice(-n), last].filter((v) => Number.isFinite(v) && v > 0);
  if (ys.length < 3 || !(tfMs > 0)) return null;
  const k = ys.length;
  const xs = ys.map((_, i) => i);
  const mx = (k - 1) / 2;
  const my = ys.reduce((a, b) => a + b, 0) / k;
  let sxy = 0; let sxx = 0;
  for (let i = 0; i < k; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const perStep = sxx ? sxy / sxx : 0;
  const stepMin = tfMs / 60_000;
  const pct = ys[k - 1] / ys[0] - 1;
  return {
    pct,
    perMin: perStep / stepMin,
    minutes: Math.round((k - 1) * stepMin),
    dir: Math.abs(pct) < flatPct ? 'flat' : pct > 0 ? 'up' : 'down',
  };
}
