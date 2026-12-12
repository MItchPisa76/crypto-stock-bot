// Analysis lines for the candle chart, from closing prices (no React here, so the tests can import it).
// Each returns one value per close (null while there are not enough closes yet), so it lines up with the chart.

/** Exponential moving average: the first value is the simple average of the first n closes. */
export function ema(values, n) {
  const out = new Array(values.length).fill(null)
  if (!(n > 0) || values.length < n) return out
  const k = 2 / (n + 1)
  let prev = values.slice(0, n).reduce((a, b) => a + b, 0) / n
  out[n - 1] = prev
  for (let i = n; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k)
    out[i] = prev
  }
  return out
}

/** Bollinger bands: the n-close average and `k` standard deviations above and below it -> { mid, upper, lower }. */
export function bollinger(closes, n = 20, k = 2) {
  return closes.map((_, i) => {
    if (i < n - 1) return null
    const w = closes.slice(i - n + 1, i + 1)
    const mid = w.reduce((a, b) => a + b, 0) / n
    const sd = Math.sqrt(w.reduce((a, b) => a + (b - mid) ** 2, 0) / n)
    return { mid, upper: mid + k * sd, lower: mid - k * sd }
  })
}

/**
 * MACD: EMA(fast) - EMA(slow), its EMA(signal) and the difference (histogram) -> { macd, signal, hist }.
 * The histogram above zero and growing = momentum turning up.
 */
export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const f = ema(closes, fast)
  const s = ema(closes, slow)
  const line = closes.map((_, i) => (f[i] !== null && s[i] !== null ? f[i] - s[i] : null))
  const start = line.findIndex((v) => v !== null)
  const sig = start < 0 ? [] : ema(line.slice(start), signal)
  return closes.map((_, i) => {
    const sv = start < 0 || i < start ? null : sig[i - start]
    return line[i] === null || sv === null ? null : { macd: line[i], signal: sv, hist: line[i] - sv }
  })
}

/**
 * Trend channel: a straight line fitted (least squares) through the last `n` closes, with a band of two standard
 * deviations of the closes around it. Returns { from, to, a, b, width, slopePct } where the line is a + b * i for
 * i in [from, to] (chart indexes) and slopePct = the change per candle in % of the line's last value; null with
 * fewer than 5 closes.
 */
export function trendChannel(closes, n = 50) {
  const m = Math.min(n, closes.length)
  if (m < 5) return null
  const from = closes.length - m
  const xs = Array.from({ length: m }, (_, j) => from + j)
  const ys = closes.slice(from)
  const mx = xs.reduce((a, b) => a + b, 0) / m
  const my = ys.reduce((a, b) => a + b, 0) / m
  let sxy = 0
  let sxx = 0
  for (let j = 0; j < m; j++) { sxy += (xs[j] - mx) * (ys[j] - my); sxx += (xs[j] - mx) ** 2 }
  const b = sxx ? sxy / sxx : 0
  const a = my - b * mx
  const sd = Math.sqrt(ys.reduce((acc, y, j) => acc + (y - (a + b * xs[j])) ** 2, 0) / m)
  const end = a + b * (closes.length - 1)
  return { from, to: closes.length - 1, a, b, width: 2 * sd, slopePct: end ? (b / end) * 100 : 0 }
}

/** The trend in words from the channel's slope: rising / falling above 0.02% a candle, else flat. */
export function trendWord(slopePct) {
  if (!Number.isFinite(slopePct)) return 'flat'
  return slopePct > 0.02 ? 'rising' : slopePct < -0.02 ? 'falling' : 'flat'
}
