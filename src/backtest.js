import fs from 'fs';
import config from './config.js';
import logger from './logger.js';
import { parseAsset, getAssetParams, strategyParamsAs } from './assets.js';
import { setStrategyOverride } from './settings.js';
import { loadState, STATE_FILE } from './stateStore.js';
import { restoreStrategyOptions } from './strategy/userOptions.js';
import { timeframeToMs } from './utils/time.js';
import { runBacktest } from './backtest/engine.js';
import { DEFAULT_GRIDS, applyParams, optimize, parseGrid, walkForward } from './backtest/optimize.js';
import { compareStrategies, strategyOf } from './backtest/compare.js';
import { signalSettings } from './strategy/signals.js';
import { resolveStrategy } from './strategy/index.js';
import {
  DAY, cachePath, countGaps, downloadHistory, generateSynthetic, loadCandles, loadCsv, saveCandles,
} from './backtest/data.js';
import { printCompare, printMetrics, printNewsComparison, printRanking, printWalkForward } from './backtest/report.js';
import { loadNewsFile, downloadNewsHistory } from './news/history.js';
import { newsKey } from './news/sources.js';
import { makeScorers, pickScorer, SCORER_CHOICES } from './news/scorer.js';
import { filterPresets, filterStudy, filterWalkForward, poolStudies, seasonality, walkWindows } from './calendar/study.js';
import { printFilterStudy, printFilterWalkForward, printPooled, printSeasonality } from './calendar/report.js';
import { loadEventFile, loadEventFolder } from './events/index.js';
import { STRATEGY_NAMES } from './strategy/index.js';
import { startPlugins } from './core/plugins/boot.js';
import { DIRECTIONS, directionFor } from './strategy/direction.js';
import path from 'path';
import { dataPath } from './dataDir.js';

const HELP = `
Usage: npm run backtest -- [options]

Data
  --asset <venue:SYMBOL>   e.g. binance:BTC/USDT, bybit:ETH/USDT, alpaca:AAPL, oanda:EUR/USD   (default: first asset in config)
  --tf <timeframe>         5m, 15m, 1h, 4h, 1d ...                               (default: asset timeframe)
  --days <n>               how much history to use                              (default: 730)
  --download               (re)download history even if a cached copy exists
  --download-only          just download and cache, then exit
  --csv <file>             use your own CSV (timestamp,open,high,low,close[,volume])
  --synthetic              generated random data - ONLY to test the tooling, not real performance

Modes (default = single backtest with the configured parameters)
  --compare                run every strategy (crossover, breakout, dip) on the same data, side by side
  --optimize               grid search on all data (in-sample: expect optimistic results)
  --walkforward            grid search on train windows, measured on unseen test windows (recommended)
  --grid "fastPeriod=5,9;slowPeriod=21,34;type=sma,ema;stopLossPct=0.02,0.04"
  --objective <name>       sharpe | sortino | return | calmar | profitFactor        (default: sharpe)
  --min-trades <n>         ignore parameter sets with fewer trades in training       (default: 10)
  --train <days> --test <days>   walk-forward window sizes                          (default: 180 / 60)

Overrides (also set per asset in bot.config.json)
  --strategy <name>        crossover | breakout | dip
  --fast --slow --strategy-type --entry-window --min-gap --trend --rsi-buy-max --rsi-exit --cooldown (crossover)
  --breakout-entry --breakout-exit --breakout-trend                               (breakout)
  --dip-trend --dip-buy-below --dip-sell-above --dip-exit                         (dip)
  --stop --stop-atr --take-profit --trailing --risk-per-trade --max-position --leverage --fee --slippage --equity
  --direction <d>          long | short | both   (default: long, or what the trade-cfd plugin sets for the asset)
  --saved                  use the strategies and strategy options chosen in the dashboard (saved state file)
  --json <file>            save full results (metrics, trades, equity curve)

News filter (runs with and without it, side by side; with --walkforward per test window):
  --news <file>            timestamped, scored headlines (JSON, JSON lines, or the bot's data/state.news.json)
  --news-download          download Alpaca news history for the asset and score it (cached in data/news/)
  --news-scorer <s>        auto (Claude if ANTHROPIC_API_KEY is set), claude or keywords (built-in rules, free); default NEWS_SCORER
  --news-min-score <x>     block buys below this score (default NEWS_MIN_SCORE)
  --news-high-risk-hours <n>  block buys this close to a high-risk event (default NEWS_HIGH_RISK_HOURS)

Calendar and event filters (each strategy with and without each filter, fees and slippage included):
  --filters                side by side per asset, a significance check (helps / no clear effect / hurts),
                           the overall verdict over all assets, and walk-forward out-of-sample numbers
  --filter-walkforward     only the walk-forward part (filter chosen on a training window, measured on the next)
  --calendar-report        average return and volatility by weekday, hour, month end, holidays and events
  --assets <a,b,c>         several assets (default: --asset); history is at least 1h candles, --days 730 or more
  --strategies <a,b|all>   strategies to test (default: each asset's own)
  --only <id,id>           only these filters (ids: no-weekend, no-monday, no-friday, no-night, tom-only, no-tom,
                           first-2h, no-pre-holiday, no-half-day, no-macro, no-earnings)
  --events <file|folder>   past economic and earnings events (CSV / ICS); default data/events when it exists.
                           Periods the files do not cover are reported as missing, never skipped silently.
  --tz <zone>              your time zone for the weekday / hour rules (default TIMEZONE)
`;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}
const numArg = (v) => (v === undefined ? undefined : Number(v));

async function loadData(args, asset, timeframe, days) {
  if (args.synthetic) {
    console.log('! SYNTHETIC random data: this only tests the tooling and says nothing about real markets.');
    const n = Math.floor((days * DAY) / timeframeToMs(timeframe));
    return generateSynthetic({ n, timeframe, seed: numArg(args.seed) || 1 });
  }
  if (args.csv) return loadCsv(args.csv);

  const file = cachePath(asset, timeframe);
  const since = Date.now() - days * DAY;
  let candles = [];
  if (!args.download && fs.existsSync(file)) {
    candles = loadCandles(file);
    const covers = candles.length && candles[0].timestamp <= since + 7 * DAY;
    if (!covers) { console.log(`Cached data (${file}) does not cover ${days} days: downloading...`); candles = []; }
  }
  if (!candles.length) {
    console.log(`Downloading ${asset.id} ${timeframe}, ${days} days...`);
    try {
      let last = 0;
      candles = await downloadHistory(asset, timeframe, since, {
        onProgress: (n) => { if (n - last >= 5000) { last = n; console.log(`  ${n} candles...`); } },
      });
    } catch (err) {
      throw new Error(`Could not download data (${err.message}).\n  Run where the exchange is reachable, or use --csv <file>. (--synthetic only tests the tooling.)`);
    }
    if (!candles.length) throw new Error('The exchange returned no candles - check the symbol and timeframe.');
    saveCandles(file, candles);
    console.log(`Saved ${candles.length} candles to ${file}`);
  }
  return candles;
}

/** The strategy settings given on the command line (--fast, --dip-trend, ...). */
function strategyFlags(args) {
  const out = {};
  if (args['strategy-type']) out.type = args['strategy-type'];
  if (args.fast) out.fastPeriod = numArg(args.fast);
  if (args.slow) out.slowPeriod = numArg(args.slow);
  if (args.trend !== undefined) out.trendPeriod = numArg(args.trend);
  if (args['rsi-buy-max']) out.rsiBuyMax = numArg(args['rsi-buy-max']);
  if (args['rsi-exit']) out.rsiExit = numArg(args['rsi-exit']);
  if (args.cooldown !== undefined) out.cooldownCandles = numArg(args.cooldown);
  for (const [flag, key] of [['entry-window', 'entryWindow'], ['min-gap', 'minGap'], ['breakout-entry', 'breakoutEntry'], ['breakout-exit', 'breakoutExit'], ['breakout-trend', 'breakoutTrend'],
    ['dip-trend', 'dipTrend'], ['dip-buy-below', 'dipBuyBelow'], ['dip-sell-above', 'dipSellAbove'], ['dip-exit', 'dipExitPeriod']]) {
    if (args[flag] !== undefined) out[key] = numArg(args[flag]);
  }
  return out;
}

/** --saved: each strategy's settings on this asset as chosen in the dashboard, with the command-line values on top. */
function savedStrategyParams(args, asset) {
  if (!args.saved) return undefined;
  const flags = strategyFlags(args);
  return Object.fromEntries(STRATEGY_NAMES.map((n) => [n, { ...strategyParamsAs(asset, n), ...flags }]));
}

/** --saved: use the strategy choices and strategy options saved by the dashboard (in the state file). */
function useSavedStrategies() {
  const s = loadState()?.settings;
  if (!s) return console.log(`No dashboard settings saved in ${STATE_FILE}: using .env and bot.config.json.`);
  for (const [id, name] of Object.entries(s.strategies || {})) { try { setStrategyOverride(id, name); } catch { /* strategy off */ } }
  restoreStrategyOptions(s.strategyOptions);
  console.log(`Using the strategies and options saved in the dashboard (${STATE_FILE}).`);
}

/** --direction long | short | both, or undefined when not given. */
function directionArg(v) {
  if (v === undefined) return undefined;
  if (!DIRECTIONS.includes(v)) throw new Error(`--direction must be one of ${DIRECTIONS.join(', ')}`);
  return v;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) return console.log(HELP);
  logger.silent = true; // we print our own output
  config.crypto.testnet = false; // history must come from the real market, not the Binance testnet
  const plugins = await startPlugins(); // platforms added by plugins (etoro:...) and their settings, as in the bot
  if (args.saved) useSavedStrategies();
  if (args.filters || args['filter-walkforward'] || args['calendar-report']) return calendarModes(args);

  const asset = parseAsset(args.asset || config.assets[0]);
  const params = getAssetParams(asset);
  const timeframe = args.tf || params.timeframe;
  const days = numArg(args.days) || 730;

  let candles = await loadData(args, asset, timeframe, days);
  if (!args.csv && !args.synthetic) candles = candles.filter(c => c.timestamp >= Date.now() - days * DAY);
  if (args['download-only']) return console.log('Done.');
  if (candles.length < 200) throw new Error(`Only ${candles.length} candles: need at least 200 for a meaningful test.`);

  const gaps = asset.type === 'crypto' ? countGaps(candles, timeframe) : 0;
  console.log(`\n${asset.id} ${timeframe} | ${candles.length} candles | ${new Date(candles[0].timestamp).toISOString().slice(0, 10)} -> ${new Date(candles[candles.length - 1].timestamp).toISOString().slice(0, 10)}${gaps > 0 ? ` | ${gaps} missing candles` : ''}`);

  // parameters: asset defaults (with --saved: the dashboard's choices) < CLI overrides
  const flags = strategyFlags(args);
  const base = args.saved && args.strategy ? strategyParamsAs(asset, args.strategy) : params.strategy;
  const strategy = { ...base, ...flags, ...(args.strategy ? { name: args.strategy } : {}) };
  const risk = { ...params.risk };
  if (args.stop) risk.stopLossPct = numArg(args.stop);
  if (args['stop-atr'] !== undefined) risk.stopAtrMult = numArg(args['stop-atr']);
  if (args['max-position'] !== undefined) risk.maxPositionPct = numArg(args['max-position']);
  if (args['take-profit'] !== undefined) risk.takeProfitPct = numArg(args['take-profit']);
  if (args.trailing !== undefined) risk.trailingStopPct = numArg(args.trailing);
  if (args['take-profit-run'] !== undefined) risk.takeProfitRunPct = numArg(args['take-profit-run']);
  if (args['risk-per-trade']) risk.riskPerTradePct = numArg(args['risk-per-trade']);
  if (args.fee !== undefined) risk.feePct = numArg(args.fee);
  if (args.slippage !== undefined) risk.slippagePct = numArg(args.slippage);

  const baseOpts = {
    strategy, strategyParams: savedStrategyParams(args, asset), risk, timeframe, symbol: asset.symbol, assetType: asset.type,
    leverage: numArg(args.leverage) || 1,
    startingEquity: numArg(args.equity) || 10_000,
    direction: directionArg(args.direction) || directionFor(plugins.registry.directions, asset),
  };
  if (baseOpts.direction !== 'long') console.log(`Direction: ${baseOpts.direction} (short = sold first, bought back later)`);
  const reg = asset.type === 'stock' && risk.sellFees ? ` (sells also pay SEC ${(risk.sellFees.secPct * 100).toFixed(5)}% + FINRA $${risk.sellFees.tafPerShare}/share, max $${risk.sellFees.tafMax})` : '';
  console.log(`Fees ${(risk.feePct * 100).toFixed(3)}%${reg} + slippage ${(risk.slippagePct * 100).toFixed(3)}% per fill | orders fill at the NEXT candle open | leverage ${asset.type === 'stock' ? 1 : baseOpts.leverage}x`);

  const grid = args.grid ? parseGrid(args.grid) : DEFAULT_GRIDS[resolveStrategy(strategy).name];
  const objective = args.objective || 'sharpe';
  const minTrades = numArg(args['min-trades']) || 10;
  let saved;

  // historical news for the filter (only headlines published by each decision's candle close are used)
  let news = null;
  if (args.news || args['news-download']) {
    const key = newsKey(asset);
    if (!key) throw new Error(`No news for ${asset.type} assets`);
    let items;
    if (args['news-download']) {
      const opts = { ...config.news, alpacaKey: config.stocks.apiKey, alpacaSecret: config.stocks.secret };
      const choice = args['news-scorer'] || opts.scorer;
      if (!SCORER_CHOICES.includes(choice)) throw new Error('--news-scorer must be auto, claude or keywords');
      const scorer = pickScorer(choice, makeScorers(opts));
      console.log(`Downloading Alpaca news for ${key} (scored with ${scorer.model})...`);
      items = await downloadNewsHistory({
        asset, from: candles[0].timestamp - Math.max(opts.lookbackHours * 3_600_000, 14 * DAY), to: candles[candles.length - 1].timestamp, opts,
        scorer,
      });
    } else {
      items = loadNewsFile(args.news).filter(it => it.scores?.[key]);
    }
    if (!items.length) throw new Error(`No scored headlines for ${key}`);
    news = {
      items, key,
      lookbackHours: config.news.lookbackHours, halfLifeHours: config.news.halfLifeHours,
      minRelevance: config.news.minRelevance, minWeight: config.news.minWeight,
      minScore: numArg(args['news-min-score']) ?? config.news.minScore,
      highRiskHours: numArg(args['news-high-risk-hours']) ?? config.news.highRiskHours,
      highRiskEvents: config.news.highRiskEvents,
    };
    const first = items[0].publishedAt;
    const last = items[items.length - 1].publishedAt;
    console.log(`News: ${items.length} scored headlines for ${key}, ${new Date(first).toISOString().slice(0, 10)} -> ${new Date(last).toISOString().slice(0, 10)}; block below ${news.minScore}, ${news.highRiskHours}h around high-risk events`);
    if (first > candles[0].timestamp + 7 * DAY || last < candles[candles.length - 1].timestamp - 7 * DAY) {
      console.log('! the news does not cover the whole test period: where it has no headlines, the filter blocks nothing');
    }
  }

  if (args.compare) {
    if (news) console.log('! --compare ignores the news filter: use a single backtest or --walkforward for it');
    const cmp = compareStrategies(candles, baseOpts);
    printCompare(cmp);
    saved = cmp;
  } else if (args.walkforward) {
    const tfMs = timeframeToMs(timeframe);
    const trainBars = Math.round(((numArg(args.train) || 180) * DAY) / tfMs);
    const testBars = Math.round(((numArg(args.test) || 60) * DAY) / tfMs);
    if (candles.length < trainBars + testBars) throw new Error('Not enough data for one train+test window: use more --days or smaller --train/--test.');
    console.log(`Walk-forward: train ${args.train || 180}d / test ${args.test || 60}d, objective=${objective}, min trades ${minTrades}...`);
    const wf = walkForward(candles, { grid, trainBars, testBars, objective, minTrades, baseOpts, news });
    printWalkForward(wf);
    printNewsComparison(wf);
    saved = { mode: 'walkforward', summary: wf.summary, summaryNews: wf.summaryNews, folds: wf.folds.map(({ oosEquity, oosEquityNews, ...f }) => f) };
  } else if (args.optimize) {
    const ranked = optimize(candles, grid, baseOpts, { objective, minTrades });
    printRanking(ranked);
    saved = { mode: 'optimize', ranked: ranked.slice(0, 50) };
  } else {
    const res = runBacktest(candles, baseOpts);
    console.log(`Parameters: ${JSON.stringify(res.params.strategy)}\n            stop ${res.params.risk.stopAtrMult > 0 ? `${res.params.risk.stopAtrMult} x ATR(${res.params.risk.atrPeriod})` : res.params.risk.stopLossPct} tp ${res.params.risk.takeProfitPct} trail ${res.params.risk.trailingStopPct} risk/trade ${res.params.risk.riskPerTradePct}`);
    const used = signalSettings(res.params.strategy);
    console.log(`Position signals: ${used.length ? used.map((u) => u.text).join(' | ') : 'none switched on'}`);
    printMetrics(res.metrics, 'BACKTEST');
    if (res.halted) console.log(`! trading was halted by the risk manager (${res.halted})`);
    saved = { mode: 'single', ...res };
    if (news) {
      const withNews = runBacktest(candles, { ...baseOpts, news });
      printMetrics(withNews.metrics, 'WITH NEWS FILTER');
      console.log(`News filter blocked ${withNews.newsBlocks.length} buy decision(s); return ${withNews.metrics.totalReturnPct.toFixed(2)}% vs ${res.metrics.totalReturnPct.toFixed(2)}% without.`);
      saved.withNews = { metrics: withNews.metrics, trades: withNews.trades, newsBlocks: withNews.newsBlocks };
    }
  }

  if (args.json) {
    fs.writeFileSync(args.json, JSON.stringify(saved, null, 2));
    console.log(`Saved ${args.json}`);
  }
}

/** --filters / --filter-walkforward / --calendar-report over one or more assets. */
async function calendarModes(args) {
  const ids = String(args.assets || args.asset || config.assets[0]).split(',').map(x => x.trim()).filter(Boolean);
  const days = numArg(args.days) || 730;
  const tz = args.tz || config.timezone;
  const evPath = typeof args.events === 'string' ? args.events : (fs.existsSync(path.resolve(dataPath('events'))) ? path.resolve(dataPath('events')) : null);
  const events = evPath ? (fs.statSync(evPath).isDirectory() ? loadEventFolder(evPath) : loadEventFile(evPath)) : null;
  if (events) {
    const s = events.summary();
    console.log(`Events: ${s.macro} economic events (${s.macroCovers.map(c => `${c.from} -> ${c.to}`).join(', ') || 'no period covered'}); earnings for ${Object.keys(s.earnings).join(', ') || 'no stock'}`);
    s.problems.forEach(p => console.log(`! ${p}`));
  } else console.log('Events: none loaded (--events <file>): the economic and earnings filters are left out');
  console.log(`Your time zone: ${tz}`);
  const studies = [];
  for (const id of ids) {
    const asset = parseAsset(id);
    const params = getAssetParams(asset);
    let timeframe = args.tf || params.timeframe;
    if (!args.tf && timeframeToMs(timeframe) < timeframeToMs('1h')) timeframe = '1h'; // years of history fit in the cache
    let candles = await loadData(args, asset, timeframe, days);
    if (!args.csv && !args.synthetic) candles = candles.filter(c => c.timestamp >= Date.now() - days * DAY);
    if (candles.length < 200) { console.log(`\n! ${asset.id}: only ${candles.length} candles, skipped`); continue; }
    const years = (candles[candles.length - 1].timestamp - candles[0].timestamp) / (365.25 * DAY);
    console.log(`\n${asset.id} ${timeframe} | ${candles.length} candles | ${years.toFixed(1)} years${years < 1.9 ? ' | ! less than 2 years: calendar effects are hard to judge' : ''}`);
    if (args['calendar-report']) { printSeasonality(seasonality(candles, { asset, tz, events, timeframeMs: timeframeToMs(timeframe) })); continue; }
    const risk = { ...params.risk };
    if (args.fee !== undefined) risk.feePct = numArg(args.fee);
    if (args.slippage !== undefined) risk.slippagePct = numArg(args.slippage);
    console.log(`Fees ${(risk.feePct * 100).toFixed(3)}% + slippage ${(risk.slippagePct * 100).toFixed(3)}% per fill`);
    const baseOpts = { strategy: params.strategy, strategyParams: savedStrategyParams(args, asset), risk, timeframe, symbol: asset.symbol, assetType: asset.type, leverage: 1, startingEquity: numArg(args.equity) || 10_000 };
    const strategies = !args.strategies ? [params.strategy.name] : args.strategies === 'all' ? STRATEGY_NAMES : String(args.strategies).split(',').map(x => x.trim());
    for (const n of strategies) if (!STRATEGY_NAMES.includes(n)) throw new Error(`Unknown strategy ${n}: use ${STRATEGY_NAMES.join(', ')} or all`);
    let filters = filterPresets(asset.type, { events });
    if (args.only) { const want = String(args.only).split(','); filters = filters.filter(f => want.includes(f.id)); }
    if (!filters.length) throw new Error('No filter left to test (check --only)');
    const study = filterStudy({ candles, asset, baseOpts, strategies, filters, events, tz });
    if (!args['filter-walkforward']) printFilterStudy(study);
    const { trainBars, testBars } = walkWindows(candles.length);
    for (const name of strategies) {
      printFilterWalkForward(filterWalkForward({ candles, asset, baseOpts: { ...baseOpts, strategy: strategyOf(baseOpts, name) }, filters, events, tz, trainBars, testBars, runs: study.runs[name] }));
    }
    studies.push(study);
  }
  if (studies.length && !args['filter-walkforward']) printPooled(poolStudies(studies));
}

main().catch((err) => {
  console.error(`\nError: ${err.message}`);
  process.exit(1);
});
