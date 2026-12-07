import config from '../config.js';
import logger from '../logger.js';
import PaperExecutor from '../executor/paper.js';
import { RiskManager } from '../risk/riskManager.js';
import { stopDistance } from '../risk/stops.js';
import { strategySignal, warmupFor } from '../strategy/index.js';
import { computeMetrics, toRoundTrips } from './metrics.js';
import { assessNews } from '../news/assess.js';
import { timeframeToMs } from '../utils/time.js';

/**
 * Event-driven backtest that reuses the LIVE code path (strategy, risk manager, paper executor),
 * so what you test is what the bot runs.
 *
 * Realism rules:
 *  - a signal is computed from candle i's CLOSE and filled at candle i+1's OPEN (no look-ahead)
 *  - fees + slippage on every fill, stop-loss / take-profit / trailing / liquidation inside candles
 *    (stop first when both are touched), gap-aware stop fills
 *  - same sizing (fees and slippage included, fixed or ATR stop), daily-loss and drawdown halts as live
 *  - an open position at the end is closed at the last close
 *  - optional news filter (`news`): a buy decided at a candle's close only sees headlines published
 *    by that close (candle open time + candle length), scored per asset as the live bot does
 *  - optional calendar and event rules (`entryGate(closeTime)` -> { allow, scale, reasons }): checked when a buy
 *    is decided; a blocked buy is skipped, a scaled one buys `scale` x the normal size. Exits are never touched.
 *
 * @param candles   [{timestamp, open, high, low, close, volume}] oldest first
 * @param tradeFrom index of the first candle that may trade/be measured (earlier ones are warm-up only)
 */
function run(candles, opts = {}) {
  const {
    strategy = {},
    risk = {},
    timeframe = config.crypto.timeframe,
    leverage = 1,
    startingEquity = 10_000,
    tradeFrom = 0,
    symbol = 'ASSET',
    assetType = 'crypto',
    news = null, // { items (sorted by publishedAt), key, ...thresholds } - see src/news/assess.js
    entryGate = null, // (closeTime) => { allow, scale, reasons } - see src/calendar/rules.js
  } = opts;
  const tfMs = timeframeToMs(timeframe);
  const newsBlocks = [];
  const calendarBlocks = []; // { t, reason }
  const calendarScaled = []; // { t, scale, reason }
  let pendingScale = 1;

  const s = { ...config.strategy, ...strategy };
  const r = { ...config.risk, ...risk };
  const lev = assetType === 'stock' ? 1 : Math.min(Math.max(1, leverage), r.leverageCeiling);

  const executor = new PaperExecutor(startingEquity, { feePct: r.feePct, slippagePct: r.slippagePct });
  const riskMgr = new RiskManager({ ...r, startingEquity });

  const win = Math.min(1500, Math.max(120, warmupFor(s) * 3));
  const closes = [];
  const highs = [];
  const lows = [];
  const equityCurve = [];
  let pending = null;
  let cooldownUntil = 0;
  let reentryBlocked = false; // after an exit, the buy signal must go away once before buying again
  let seenTrades = 0;
  let exposureCandles = 0;
  const n = candles.length;

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const trading = i >= tradeFrom;

    if (trading) {
      // 1) fill the order decided on the previous close, at this candle's open
      if (pending === 'buy' && !executor.getPosition(symbol) && riskMgr.canOpen(executor.openCount(), r.maxOpenPositions).ok) {
        const equity = executor.getEquity();
        const stop = stopDistance(r, { highs, lows, closes }, c.open); // candles up to the previous close
        const qty = riskMgr.sizeFor({
          equity, cash: executor.cash, price: c.open, leverage: lev,
          feePct: r.feePct, slippagePct: r.slippagePct,
          groupRoom: r.maxGroupExposurePct >= 1 ? Infinity : r.maxGroupExposurePct * equity, // one asset: its group is only itself
          riskPerTradePct: r.riskPerTradePct, stopLossPct: stop.pct, maxPositionPct: r.maxPositionPct,
        });
        const q = qty * pendingScale; // calendar rules can only make it smaller
        if (q > 0) {
          executor.open(symbol, c.open, {
            qty: q, leverage: lev, stopLossPct: stop.pct, takeProfitPct: r.takeProfitPct,
            trailingStopPct: r.trailingStopPct, takeProfitRunPct: r.takeProfitRunPct, feePct: r.feePct, sellFees: assetType === 'stock' ? r.sellFees : null, time: c.timestamp,
          });
        }
      } else if (pending === 'sell' && executor.getPosition(symbol)) {
        executor.close(symbol, c.open, 'signal', { time: c.timestamp });
        cooldownUntil = i + s.cooldownCandles;
      }
      pending = null;
      pendingScale = 1;

      // 2) intra-candle exits (stop / target / trailing / liquidation)
      if (executor.markToMarket(symbol, c)) cooldownUntil = i + s.cooldownCandles;
      riskMgr.update(executor.getEquity(), c.timestamp);
    }

    closes.push(c.close);
    highs.push(c.high ?? c.close);
    lows.push(c.low ?? c.close);
    if (closes.length > win) { closes.shift(); highs.shift(); lows.shift(); }

    // 3) decide on this candle's close; the order is filled on the next candle
    if (trading && i < n - 1) {
      const inPos = !!executor.getPosition(symbol);
      for (; seenTrades < executor.trades.length; seenTrades++) if (executor.trades[seenTrades].side === 'sell') reentryBlocked = true;
      const sig = strategySignal(closes, s, { inPosition: inPos });
      if (sig !== 'buy') reentryBlocked = false;
      if (sig === 'buy' && !inPos && !reentryBlocked && i >= cooldownUntil && riskMgr.canOpen(executor.openCount(), r.maxOpenPositions).ok) {
        const closeTime = c.timestamp + tfMs; // the decision is made when this candle closes
        const block = news ? assessNews(news.items, news.key, closeTime, news).block : null;
        const gate = !block && entryGate ? entryGate(closeTime) : null;
        if (block) newsBlocks.push({ t: closeTime, reason: block });
        else if (gate && !gate.allow) calendarBlocks.push({ t: closeTime, reason: gate.reasons.map(r => r.text).join('; ') });
        else {
          pending = 'buy';
          if (gate && gate.scale < 1) { pendingScale = Math.max(0, Math.min(1, gate.scale)); calendarScaled.push({ t: closeTime, scale: pendingScale, reason: gate.reasons.map(r => r.text).join('; ') }); }
        }
      }
      else if (sig === 'sell' && inPos) pending = 'sell';
    }

    if (trading) {
      if (executor.getPosition(symbol)) exposureCandles++;
      equityCurve.push({ t: c.timestamp, equity: executor.getEquity() });
    }
  }

  if (executor.getPosition(symbol) && n > 0) {
    const last = candles[n - 1];
    executor.close(symbol, last.close, 'end-of-test', { time: last.timestamp });
    equityCurve[equityCurve.length - 1].equity = executor.getEquity();
  }

  const roundTrips = toRoundTrips(executor.trades);
  const metrics = computeMetrics({
    equityCurve, roundTrips, candles: candles.slice(tradeFrom), timeframe, assetType,
    startingEquity, exposureCandles, feePct: r.feePct,
  });

  return { metrics, trades: roundTrips, equityCurve, newsBlocks, calendarBlocks, calendarScaled, halted: riskMgr.halted ? riskMgr.haltReason : null, params: { strategy: s, risk: r, leverage: lev, timeframe } };
}

/** Runs quietly: the executor logs every fill, which would flood the console in optimisation runs. */
export function runBacktest(candles, opts = {}) {
  const prev = logger.silent;
  logger.silent = true;
  try {
    return run(candles, opts);
  } finally {
    logger.silent = prev;
  }
}

export default runBacktest;
