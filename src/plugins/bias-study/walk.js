/**
 * Honest test of a bias window: walk-forward. On each training slice the study picks the window; the strategy
 * (strategy-bias) then trades only the unseen slice that follows, with fees and slippage. Only those unseen
 * results are reported, with warnings and a plain verdict (helps / no clear effect / hurts).
 */
import { runBacktest } from '../../backtest/engine.js';
import { permutationTest, walkWindows, P_LIMIT, MIN_TRADES } from '../../calendar/study.js';
import { marketOf, inWindow } from '../../calendar/slots.js';
import { biasStudy, observations } from './study.js';
import { bestWindow, strategyValues } from './windows.js';

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

/**
 * @param candles oldest first   @param asset   @param kind 'hour' | 'week' | 'monthDay'
 * @param baseOpts runBacktest options: risk (feePct, slippagePct, stops), timeframe, symbol, assetType
 * @param side 'long' | 'short' | 'auto' (both: the larger move): what the short plugin allows on this asset (paper)
 */
export function biasWalkForward(candles, { asset, kind = 'hour', baseOpts = {}, side = 'long', timeframeMs = 3_600_000, iterations = 2000 } = {}) {
  const { trainBars, testBars } = walkWindows(candles.length);
  const market = marketOf(asset);
  const tests = [];
  const trades = [];
  const inside = []; const outside = []; // unseen slot changes, in the window's favour
  for (let from = 0; from + trainBars + testBars <= candles.length; from += testBars) {
    const train = candles.slice(from, from + trainBars);
    const study = biasStudy(train, { asset, kind, timeframeMs });
    const w = bestWindow(study.slots, kind, { side });
    const test = candles.slice(from + trainBars, from + trainBars + testBars);
    const entry = { from: test[0].timestamp, to: test.at(-1).timestamp, window: w ? w.label : null, side: w?.side ?? null, trades: 0, returnPct: 0 };
    if (w) {
      const res = runBacktest(candles.slice(from, from + trainBars + testBars), {
        ...baseOpts, asset, tradeFrom: trainBars, strategy: { ...(baseOpts.strategy || {}), ...strategyValues(w) },
        direction: w.side === 'short' ? 'short' : 'long',
      });
      entry.trades = res.trades.length;
      entry.returnPct = res.metrics.totalReturnPct;
      trades.push(...res.trades);
      const sign = w.side === 'short' ? -1 : 1;
      for (const o of observations(test, kind, market)) (inWindow(o.slot, w.start, w.end) ? inside : outside).push(sign * o.r);
    }
    tests.push(entry);
  }
  return summarize({ tests, trades, inside, outside, risk: baseOpts.risk || {}, iterations });
}

/** Totals, the cost warnings and the verdict for the unseen slices. */
export function summarize({ tests, trades, inside, outside, risk, iterations = 2000 }) {
  const costPct = 2 * ((risk.feePct || 0) + (risk.slippagePct || 0)) * 100; // one round trip: buy and sell
  // a trade's pnlPct is between its fill prices (slippage already paid): add the slippage back for the raw move
  const gross = trades.map((t) => t.pnlPct + 2 * (risk.slippagePct || 0) * 100);
  const net = trades.map((t) => (t.entryPrice * t.qty > 0 ? (t.pnl / (t.entryPrice * t.qty)) * 100 : 0));
  const avgGross = mean(gross);
  const avgNet = mean(net);
  const test = permutationTest(inside, outside, { iterations });
  const warnings = [];
  if (!tests.length) warnings.push('Not enough history for a walk-forward test: pick a longer period.');
  if (trades.length < MIN_TRADES) warnings.push(`Only ${trades.length} trades in the unseen periods (need ${MIN_TRADES} or more): any result may be luck.`);
  if (trades.length && avgGross < 2 * costPct) warnings.push(`The average trade (${avgGross.toFixed(3)} %) is below twice the round-trip cost (${(2 * costPct).toFixed(3)} %): fees and slippage eat most of the edge.`);
  return {
    tests, trades: trades.length, avgTradePct: avgGross, avgNetTradePct: avgNet, totalNetPct: net.reduce((s, x) => s + x, 0),
    costPct, test, warnings, ...verdictOf({ trades: trades.length, test, avgNet }),
  };
}

/** helps / no clear effect / hurts, in plain words. */
export function verdictOf({ trades, test, avgNet }) {
  const pTxt = `p = ${test.p.toFixed(3)}`;
  if (trades < MIN_TRADES) return { verdict: 'no clear effect', text: `Too few trades to tell (${trades}; need ${MIN_TRADES}+): treat any result as noise.` };
  if (test.p < P_LIMIT && test.diff > 0 && avgNet > 0) return { verdict: 'helps', text: `Helps: on unseen data the chosen windows moved the expected way more than the rest of the time (${pTxt}) and the trades gained ${avgNet.toFixed(3)} % each after costs.` };
  if (avgNet < 0 && (test.p < P_LIMIT || !(test.diff > 0))) return { verdict: 'hurts', text: `Hurts: on unseen data the trades lost ${Math.abs(avgNet).toFixed(3)} % each after costs (${pTxt}).` };
  return { verdict: 'no clear effect', text: `No clear effect: on unseen data the difference could be luck (${pTxt}, ${avgNet.toFixed(3)} % a trade after costs).` };
}
