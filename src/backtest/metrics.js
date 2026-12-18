import { timeframeToMs } from '../utils/time.js';

export function periodsPerYear(timeframe, assetType = 'crypto') {
  const tfMs = timeframeToMs(timeframe);
  if (assetType === 'stock') {
    return tfMs >= 86_400_000 ? 252 / (tfMs / 86_400_000) : (252 * 6.5 * 3_600_000) / tfMs;
  }
  if (assetType === 'forex') return (260 * 86_400_000) / tfMs; // 24 hours, 5 days a week
  return (365 * 86_400_000) / tfMs;
}

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const std = (a) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};

export function maxDrawdown(values) {
  let peak = -Infinity;
  let dd = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    const d = peak > 0 ? (peak - v) / peak : 0;
    if (d > dd) dd = d;
  }
  return dd;
}

/** Pair buy/sell records from the executor into round trips. */
export function toRoundTrips(trades) {
  const out = [];
  let entry = null;
  for (const t of trades) {
    if (t.side === 'buy') entry = t;
    else if (t.side === 'sell' && entry) {
      out.push({
        symbol: t.symbol,
        entryTime: entry.time,
        exitTime: t.time,
        entryPrice: entry.price,
        exitPrice: t.price,
        qty: t.qty,
        leverage: entry.leverage,
        pnl: t.pnl,
        // a short gains when the price falls
        pnlPct: ((t.price - entry.price) / entry.price) * 100 * (t.short ? -1 : 1),
        reason: t.reason,
        ...(t.signal ? { signal: t.signal, signalNote: t.signalNote } : {}), // signals plugin: what sold it or moved its stop
        ...(t.openedBy ? { openedBy: t.openedBy } : {}), // how it was opened (src/strategy/tradeSignals.js)
        ...(t.signalStats ? { signalStats: t.signalStats } : {}), // the position signals' answers while it was open
        ...(t.short ? { short: true } : {}),
      });
      entry = null;
    }
  }
  return out;
}

/**
 * @param equityCurve  [{t, equity}] one point per evaluated candle
 * @param roundTrips   output of toRoundTrips
 * @param candles      evaluated candles (for buy & hold)
 */
export function computeMetrics({ equityCurve, roundTrips, candles, timeframe, assetType = 'crypto', startingEquity, exposureCandles = 0, feePct = 0 }) {
  const eq = equityCurve.map(p => p.equity);
  const finalEquity = eq.length ? eq[eq.length - 1] : startingEquity;
  const totalReturn = finalEquity / startingEquity - 1;

  const spanMs = equityCurve.length > 1 ? equityCurve[equityCurve.length - 1].t - equityCurve[0].t : 0;
  const years = spanMs / (365.25 * 86_400_000);
  const cagr = years > 0 && finalEquity > 0 ? Math.pow(finalEquity / startingEquity, 1 / years) - 1 : null;

  const rets = [];
  for (let i = 1; i < eq.length; i++) rets.push(eq[i] / eq[i - 1] - 1);
  const ppy = periodsPerYear(timeframe, assetType);
  const sd = std(rets);
  const downside = Math.sqrt(mean(rets.map(r => (r < 0 ? r * r : 0))));
  const sharpe = sd > 0 ? (mean(rets) / sd) * Math.sqrt(ppy) : 0;
  const sortino = downside > 0 ? (mean(rets) / downside) * Math.sqrt(ppy) : 0;

  const maxDD = maxDrawdown(eq);
  const wins = roundTrips.filter(t => t.pnl > 0);
  const losses = roundTrips.filter(t => t.pnl <= 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));

  // buy & hold over the same period (one round trip of fees)
  let buyHold = null;
  let buyHoldMaxDD = null;
  if (candles.length > 1) {
    buyHold = (candles[candles.length - 1].close / candles[0].open) * Math.pow(1 - feePct, 2) - 1;
    buyHoldMaxDD = maxDrawdown(candles.map(c => c.close));
  }

  const reasons = {};
  for (const t of roundTrips) reasons[t.reason] = (reasons[t.reason] || 0) + 1;

  const warnings = [];
  if (roundTrips.length < 30) warnings.push(`only ${roundTrips.length} trades: results are statistically weak (aim for 30+)`);
  if (years > 0 && years < 1) warnings.push(`only ${(years * 12).toFixed(1)} months of data: one market regime can fake an edge`);
  if (buyHold !== null && totalReturn < buyHold) warnings.push('did not beat buy & hold over this period');

  return {
    startingEquity,
    finalEquity,
    totalReturnPct: totalReturn * 100,
    cagrPct: cagr === null ? null : cagr * 100,
    maxDrawdownPct: maxDD * 100,
    sharpe,
    sortino,
    calmar: cagr !== null && maxDD > 0 ? cagr / maxDD : null,
    trades: roundTrips.length,
    winRatePct: roundTrips.length ? (wins.length / roundTrips.length) * 100 : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : null),
    avgTrade: roundTrips.length ? mean(roundTrips.map(t => t.pnl)) : 0,
    avgWin: wins.length ? mean(wins.map(t => t.pnl)) : 0,
    avgLoss: losses.length ? mean(losses.map(t => t.pnl)) : 0,
    avgTradePct: roundTrips.length ? mean(roundTrips.map(t => t.pnlPct)) : 0,
    exposurePct: eq.length ? (exposureCandles / eq.length) * 100 : 0,
    exitReasons: reasons,
    buyHoldReturnPct: buyHold === null ? null : buyHold * 100,
    buyHoldMaxDrawdownPct: buyHoldMaxDD === null ? null : buyHoldMaxDD * 100,
    candles: eq.length,
    years,
    warnings,
  };
}
