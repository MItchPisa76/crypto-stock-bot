import config from '../config.js';
import logger from '../logger.js';
import PaperExecutor from '../executor/paper.js';
import { RiskManager } from '../risk/riskManager.js';
import { stopDistance } from '../risk/stops.js';
import { warmupFor, strategySignal, hasFinalExit, describeStrategy } from '../strategy/index.js';
import { entrySignal, positionSignal } from '../strategy/direction.js';
import { reactToSignal } from '../strategy/signals.js';
import { openedBy, noteSignal, noteMoved } from '../strategy/tradeSignals.js';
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
 *  - `direction` 'long' (default, as always) | 'short' | 'both' (set by a plugin such as trade-cfd): a short
 *    opens when the strategy would sell a long and closes when it would buy (see src/strategy/direction.js);
 *    news, calendar and the re-entry rule apply to short entries as to buys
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
    direction = 'long',
    asset = { id: symbol, type: assetType }, // for strategies that trade by the clock (market time zone and calendar)
  } = opts;
  const tfMs = timeframeToMs(timeframe);
  const newsBlocks = [];
  const calendarBlocks = []; // { t, reason }
  const calendarScaled = []; // { t, scale, reason }
  let pendingScale = 1;

  const s = { ...config.strategy, ...strategy };
  const finalExit = hasFinalExit(s);
  const r = { ...config.risk, ...risk };
  const lev = assetType === 'stock' ? 1 : Math.min(Math.max(1, leverage), r.leverageCeiling);

  const executor = new PaperExecutor(startingEquity, { feePct: r.feePct, slippagePct: r.slippagePct });
  executor.spreadOf = () => r.spreadPct ?? null; // past spreads are not known: the one of now, when the bot has it
  const riskMgr = new RiskManager({ ...r, startingEquity });

  const win = Math.min(1500, Math.max(120, warmupFor(s) * 3));
  const closes = [];
  const highs = [];
  const lows = [];
  const equityCurve = [];
  let pending = null;
  // which signal (signals plugin) closed the trade or moved its stop, kept on the trade so the results show it
  let exitBy = null; // { signal (its plain name), note } of a sale decided at the last close
  let stopBy = null; // { signal, note } of the last stop a signal moved on the open position
  let cooldownUntil = 0;
  let reentryBlocked = false; // after an exit, the buy signal must go away once before buying again
  let shortReentryBlocked = false; // the same for a short entry and the sell signal
  let seenTrades = 0;
  let exposureCandles = 0;
  const n = candles.length;

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const trading = i >= tradeFrom;

    if (trading) {
      // 1) fill the order decided on the previous close, at this candle's open
      const openShort = pending === 'short';
      if ((pending === 'buy' || openShort) && !executor.getPosition(symbol) && riskMgr.canOpen(executor.openCount(), r.maxOpenPositions).ok) {
        const equity = executor.getEquity();
        const stop = stopDistance(r, { highs, lows, closes }, c.open); // candles up to the previous close
        const qty = riskMgr.sizeFor({
          equity, cash: executor.cash, price: c.open, leverage: lev,
          feePct: r.feePct, slippagePct: executor.fillGap(symbol),
          groupRoom: r.maxGroupExposurePct >= 1 ? Infinity : r.maxGroupExposurePct * equity, // one asset: its group is only itself
          riskPerTradePct: r.riskPerTradePct, stopLossPct: stop.pct, maxPositionPct: r.maxPositionPct,
        });
        const q = qty * pendingScale; // calendar rules can only make it smaller
        if (q > 0) {
          executor.open(symbol, c.open, {
            qty: q, leverage: lev, stopLossPct: stop.pct, takeProfitPct: r.takeProfitPct,
            trailingStopPct: r.trailingStopPct, takeProfitRunPct: r.takeProfitRunPct, feePct: r.feePct, sellFees: assetType === 'stock' ? r.sellFees : null, commission: r.commission ?? null, time: c.timestamp,
            ...(openShort ? { short: true } : {}),
            openedBy: openedBy('signal', strategyName(s)),
          });
        }
      } else if (pending === 'close' && executor.getPosition(symbol)) {
        const t = executor.close(symbol, c.open, 'signal', { time: c.timestamp });
        if (t && exitBy) markSignal(t, exitBy);
        cooldownUntil = i + s.cooldownCandles;
      }
      if (!executor.getPosition(symbol)) stopBy = null;
      pending = null;
      exitBy = null;
      pendingScale = 1;

      // 2) intra-candle exits (stop / target / trailing / liquidation)
      const hit = executor.markToMarket(symbol, c);
      if (hit) {
        if (stopBy && hit.reason === 'stop-loss') markSignal(hit, stopBy); // the stop a signal moved
        stopBy = null;
        cooldownUntil = i + s.cooldownCandles;
      }
      riskMgr.update(executor.getEquity(), c.timestamp);
    }

    closes.push(c.close);
    highs.push(c.high ?? c.close);
    lows.push(c.low ?? c.close);
    if (closes.length > win) { closes.shift(); highs.shift(); lows.shift(); }

    // 3) decide on this candle's close; the order is filled on the next candle
    if (trading && i < n - 1) {
      const pos = executor.getPosition(symbol);
      // the re-entry rule holds back the direction just left: after a short, a buy signal may open a long at once
      for (; seenTrades < executor.trades.length; seenTrades++) {
        const t = executor.trades[seenTrades];
        if (t.side === 'sell' && t.short) shortReentryBlocked = true;
        else if (t.side === 'sell') reentryBlocked = true;
      }
      const when = { time: c.timestamp + tfMs, asset, openedAt: pos?.openedAt ?? null }; // as the bot (trader #when)
      const { entry, exit } = decide(closes, s, pos, direction, when);
      if (entry !== 'buy') reentryBlocked = false;
      if (entry !== 'short') shortReentryBlocked = false;
      const blocked = entry === 'short' ? shortReentryBlocked : reentryBlocked;
      if (entry && !blocked && i >= cooldownUntil && riskMgr.canOpen(executor.openCount(), r.maxOpenPositions).ok) {
        const closeTime = c.timestamp + tfMs; // the decision is made when this candle closes
        const block = news ? assessNews(news.items, news.key, closeTime, news).block : null;
        const gate = !block && entryGate ? entryGate(closeTime) : null;
        if (block) newsBlocks.push({ t: closeTime, reason: block });
        else if (gate && !gate.allow) calendarBlocks.push({ t: closeTime, reason: gate.reasons.map(r => r.text).join('; ') });
        else {
          pending = entry;
          if (gate && gate.scale < 1) { pendingScale = Math.max(0, Math.min(1, gate.scale)); calendarScaled.push({ t: closeTime, scale: pendingScale, reason: gate.reasons.map(r => r.text).join('; ') }); }
        }
      }
      else if (pos) {
        // the signals (signals plugin), decided at this close as the live bot does: the strategy's sell, a buy
        // while holding, then the watches (trend, sharp drop, overbought, no progress)
        const p = executor.getPosition(symbol);
        const ctx = { position: p, price: c.close, closes, tfMs, params: s, now: c.timestamp + tfMs };
        const ask = (event) => { const a = reactToSignal({ ...ctx, event, breakEven: executor.breakEven(symbol) }); noteSignal(p, a, c.timestamp + tfMs); return a; };
        // a buy while holding: a long-only strategy that would buy now if flat, as in the bot (src/trader.js #buyWhileHolding)
        const buyAgain = !exit && direction === 'long' && !p.short && strategySignal(closes, s, { time: c.timestamp + tfMs, asset, openedAt: p.openedAt ?? null, inPosition: false, side: 'long' }) === 'buy';
        // a strategy whose sell is final (strategy-bias) sells without asking the "On a sell signal" reaction
        const first = exit ? (finalExit ? { action: 'sell' } : ask('sell')) : buyAgain ? ask('buy') : null;
        const sell = (a) => { pending = 'close'; exitBy = whyOf(a); };
        const stop = (a) => { if (executor.tightenStop(symbol, a.stop)) { stopBy = whyOf(a); noteMoved(p, a); } };
        if (first?.action === 'sell') sell(first);
        else {
          if (first?.action === 'stop') stop(first);
          const watch = ask('candle');
          if (watch?.action === 'sell') sell(watch);
          else if (watch?.action === 'stop') stop(watch);
        }
      }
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

/** What the strategy asks for now: { entry: 'buy' | 'short' | null, exit: boolean }. */
function decide(closes, s, pos, direction, when) {
  if (pos) return { entry: null, exit: positionSignal(closes, s, pos, when) === 'exit' };
  return { entry: entrySignal(closes, s, direction, when), exit: false };
}

/** { name, label } of the strategy run, for the trades' `openedBy`; null when it can't be described. */
function strategyName(s) {
  try { const { name, label } = describeStrategy(s); return { name, label }; } catch { return null; }
}

/** The signal behind an answer of the signals plugin (null without one: the plain strategy sell). */
function whyOf(answer) {
  return answer?.signal ? { signal: answer.label || answer.signal, note: answer.reason || answer.signal } : null;
}

/** Notes on a closed trade which signal sold it or moved the stop it hit. */
function markSignal(trade, why) {
  trade.signal = why.signal;
  trade.signalNote = why.note;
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
