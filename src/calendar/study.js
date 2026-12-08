import { runBacktest } from '../backtest/engine.js';
import { computeMetrics } from '../backtest/metrics.js';
import { strategyOf } from '../backtest/compare.js';
import { warmupFor, describeStrategy } from '../strategy/index.js';
import { zonedParts } from '../utils/tz.js';
import { EXCHANGES, addDays, calendarFor, dayInfo, isTradingDay, ymd } from './exchanges.js';
import { checkEntry, normalizeRules, anyRuleOn } from './rules.js';

/**
 * Does a calendar / event filter help? Three tools:
 *  - filterStudy: each strategy with and without each filter on the same candles (fees, slippage, same risk),
 *    plus a significance check, per asset and pooled over assets
 *  - filterWalkForward: the filter is chosen on a training window and measured on the next unseen window;
 *    only the out-of-sample numbers are reported
 *  - seasonality: average return and volatility by weekday, hour, month end, holidays and events
 *
 * Significance: the filter changes only some entries. The trades the filter would have blocked or reduced
 * are compared with the trades it keeps (difference of the mean return per trade), and a permutation test
 * (labels shuffled at random, seeded) gives the chance of a difference at least that large from luck alone.
 * Fewer than MIN_AFFECTED affected trades or MIN_TRADES trades in total: too few to tell.
 */

export const MIN_TRADES = 30;
export const MIN_AFFECTED = 10;
export const P_LIMIT = 0.05;

/** Single-rule filters worth testing for an asset type (each one blocks entries). */
export function filterPresets(assetType, { events = null } = {}) {
  const f = (id, label, rules) => ({ id, label, rules: normalizeRules(rules) });
  const out = [
    f('no-weekend', 'No entries on Saturday and Sunday (your time)', { weekdays: { mode: 'block', days: [6, 0], zone: 'local' } }),
    f('no-monday', 'No entries on Monday (market time)', { weekdays: { mode: 'block', days: [1], zone: 'market' } }),
    f('no-friday', 'No entries on Friday (market time)', { weekdays: { mode: 'block', days: [5], zone: 'market' } }),
    f('no-night', 'No entries from 22:00 to 07:00 (your time)', { hours: { mode: 'block', from: '22:00', to: '07:00', act: 'inside', zone: 'local' } }),
    f('tom-only', 'Entries only around the turn of the month (last day + first 3)', { turnOfMonth: { mode: 'block', before: 1, after: 3, act: 'outside' } }),
    f('no-tom', 'No entries around the turn of the month', { turnOfMonth: { mode: 'block', before: 1, after: 3, act: 'inside' } }),
  ];
  if (assetType === 'stock') {
    out.push(
      f('first-2h', 'Entries only in the first 2 hours after the open', { firstMinutes: { mode: 'block', minutes: 120 } }),
      f('no-pre-holiday', 'No entries the day before a market holiday', { preHoliday: { mode: 'block', days: 1 } }),
      f('no-half-day', 'No entries on half days', { halfDays: { mode: 'block' } }),
    );
  }
  if (events) {
    out.push(f('no-macro', 'No entries from 60 minutes before to 60 minutes after FOMC, ECB, CPI and jobs reports', { macro: { mode: 'block', before: 60, after: 60 } }));
    if (assetType === 'stock') out.push(f('no-earnings', 'No entries in the 2 trading days before earnings', { earnings: { mode: 'block', daysBefore: 2 } }));
  }
  return out;
}

// ---------- statistics ----------

/** Small seeded random generator (mulberry32), so results repeat. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const sd = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

/**
 * Two-sided permutation test on the difference of means (affected - kept).
 * @returns { diff, p, nAffected, nKept }
 */
export function permutationTest(affected, kept, { iterations = 2000, seed = 7 } = {}) {
  const nA = affected.length;
  const all = [...affected, ...kept];
  const diff = mean(affected) - mean(kept);
  if (!nA || !kept.length) return { diff: null, p: 1, nAffected: nA, nKept: kept.length };
  const r = rng(seed);
  const total = all.reduce((s, x) => s + x, 0);
  let extreme = 0;
  const idx = all.map((_, i) => i);
  for (let k = 0; k < iterations; k++) {
    // partial Fisher-Yates: the first nA shuffled values are the "affected" group
    let sumA = 0;
    for (let i = 0; i < nA; i++) {
      const j = i + Math.floor(r() * (all.length - i));
      [idx[i], idx[j]] = [idx[j], idx[i]];
      sumA += all[idx[i]];
    }
    const d = sumA / nA - (total - sumA) / (all.length - nA);
    if (Math.abs(d) >= Math.abs(diff) - 1e-12) extreme++;
  }
  return { diff, p: (extreme + 1) / (iterations + 1), nAffected: nA, nKept: kept.length };
}

/**
 * helps / no clear effect / hurts, in plain words.
 * `test` compares affected and kept trades (a filter that blocks bad trades has a negative diff);
 * `delta` is the filtered run minus the plain run (Sharpe), which must agree.
 */
export function verdict({ test, trades, deltaSharpe }) {
  if (trades < MIN_TRADES || test.nAffected < MIN_AFFECTED) {
    return { verdict: 'no clear effect', noise: true, text: `Too few trades to tell (${trades} trades, ${test.nAffected} changed by the filter; need ${MIN_TRADES}+ and ${MIN_AFFECTED}+): treat any difference as noise.` };
  }
  const pTxt = `p = ${test.p.toFixed(3)}`;
  if (test.p < P_LIMIT && test.diff < 0 && deltaSharpe > 0) return { verdict: 'helps', noise: false, text: `Helps: the trades it removes or shrinks averaged ${test.diff.toFixed(2)} points worse than the others (${pTxt}).` };
  if (test.p < P_LIMIT && test.diff > 0 && deltaSharpe < 0) return { verdict: 'hurts', noise: false, text: `Hurts: the trades it removes or shrinks were the better ones (+${test.diff.toFixed(2)} points per trade, ${pTxt}).` };
  return { verdict: 'no clear effect', noise: false, text: `No clear effect: the difference could be luck (${pTxt}).` };
}

const pick = (m) => ({
  totalReturnPct: m.totalReturnPct, maxDrawdownPct: m.maxDrawdownPct, trades: m.trades, winRatePct: m.winRatePct, sharpe: m.sharpe,
  profitFactor: Number.isFinite(m.profitFactor) ? m.profitFactor : null, years: m.years,
});

// ---------- with and without ----------

/**
 * One asset: every strategy, plain and with each filter.
 * @param candles  oldest first (2 years or more recommended)
 * @param asset    { id, type, symbol, currency?, exchange? }
 * @param baseOpts runBacktest options (risk with fees and slippage, timeframe, ...)
 * @param filters  [{ id, label, rules }] (filterPresets, or your own rules)
 * @param events   EventStore or null
 */
export function filterStudy({ candles, asset, baseOpts, strategies, filters, events = null, tz = 'UTC', iterations = 2000 }) {
  const rows = [];
  const runs = {}; // strategy -> filter id ('none' = plain) -> run, for the walk-forward
  const coverage = eventCoverage(candles, asset, events, filters);
  for (const name of strategies) {
    const strategy = strategyOf(baseOpts, name);
    const opts = { ...baseOpts, strategy, tradeFrom: Math.min(candles.length - 1, warmupFor(strategy)) };
    const plain = runBacktest(candles, opts);
    runs[name] = { none: plain };
    const variants = [];
    for (const f of filters) {
      const gate = (t) => checkEntry({ asset, t, rules: f.rules, events, tz, strategy: name });
      const res = runBacktest(candles, { ...opts, entryGate: gate });
      runs[name][f.id] = res;
      // the plain run's trades, split by what the filter would have done at their entry
      const affected = [];
      const kept = [];
      for (const tr of plain.trades) {
        const g = gate(tr.entryTime);
        (g.allow && g.scale >= 1 ? kept : affected).push(tr.pnlPct);
      }
      const test = permutationTest(affected, kept, { iterations, seed: hash(`${asset.id}|${name}|${f.id}`) });
      const v = verdict({ test, trades: plain.trades.length, deltaSharpe: res.metrics.sharpe - plain.metrics.sharpe });
      variants.push({
        id: f.id, label: f.label, metrics: pick(res.metrics), blocked: res.calendarBlocks.length, scaled: res.calendarScaled.length,
        test: { diff: test.diff, p: test.p, affected: test.nAffected, kept: test.nKept }, affectedReturns: affected, keptReturns: kept,
        ...v, missing: coverage[f.id] || null,
      });
    }
    rows.push({ strategy: name, label: describeStrategy(strategy).label, plain: pick(plain.metrics), halted: plain.halted || null, variants });
  }
  const out = { asset: asset.id, from: candles[0]?.timestamp, to: candles[candles.length - 1]?.timestamp, candles: candles.length, rows, coverage };
  Object.defineProperty(out, 'runs', { value: runs, enumerable: false }); // not sent anywhere: big
  return out;
}

/** Pool several assets: per strategy and filter, all affected / kept trades together. */
export function poolStudies(studies, { iterations = 2000 } = {}) {
  const out = {};
  for (const s of studies) {
    for (const row of s.rows) {
      for (const v of row.variants) {
        const k = `${row.strategy}|${v.id}`;
        const o = (out[k] ||= { strategy: row.strategy, id: v.id, label: v.label, affected: [], kept: [], dSharpe: [], dReturn: [], assets: 0, trades: 0 });
        o.affected.push(...v.affectedReturns);
        o.kept.push(...v.keptReturns);
        o.dSharpe.push(v.metrics.sharpe - row.plain.sharpe);
        o.dReturn.push(v.metrics.totalReturnPct - row.plain.totalReturnPct);
        o.trades += row.plain.trades;
        o.assets++;
      }
    }
  }
  return Object.values(out).map(o => {
    const test = permutationTest(o.affected, o.kept, { iterations, seed: hash(`pool|${o.strategy}|${o.id}`) });
    const dS = mean(o.dSharpe);
    return { strategy: o.strategy, id: o.id, label: o.label, assets: o.assets, trades: o.trades, avgSharpeChange: dS, avgReturnChange: mean(o.dReturn), test: { diff: test.diff, p: test.p, affected: test.nAffected, kept: test.nKept }, ...verdict({ test, trades: o.trades, deltaSharpe: dS }) };
  });
}

/** Share of the period without event data, per filter that needs it (said clearly instead of skipped). */
function eventCoverage(candles, asset, events, filters) {
  const out = {};
  if (!candles.length) return out;
  const sample = [];
  const step = Math.max(1, Math.floor(candles.length / 400));
  for (let i = 0; i < candles.length; i += step) sample.push(candles[i].timestamp);
  for (const f of filters) {
    const needsMacro = f.rules.macro.mode !== 'off' || f.rules.afterEvent.breakoutOnly;
    const needsEarn = f.rules.earnings.mode !== 'off';
    if (!needsMacro && !needsEarn) continue;
    let missing = 0;
    for (const t of sample) {
      const c = checkEntry({ asset, t, rules: f.rules, events, tz: 'UTC', strategy: 'crossover' });
      if (c.notes.some(n => /No economic calendar|No earnings dates/.test(n))) missing++;
    }
    if (missing) out[f.id] = { pct: (missing / sample.length) * 100, text: `Historical event data is missing for ${((missing / sample.length) * 100).toFixed(0)}% of the period: there the filter could not act, so its result understates or misstates the effect. Load past events with --events <file>.` };
  }
  return out;
}

function hash(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

// ---------- walk-forward ----------

/**
 * Pick the filter (or none) with the best Sharpe on each training window, then judge it on the next unseen
 * window. Reports out-of-sample numbers only: the chosen filter vs no filter on the same windows.
 *
 * Each candidate is run once over the whole period (same fees, slippage and risk); a window's numbers are
 * that run's equity curve and the trades closed inside the window. The choice for a test window uses only
 * the training window before it, so no number from the test window feeds the choice.
 * `runs` (optional): { [candidate id]: runBacktest result } already computed with the same options.
 */
export function filterWalkForward({ candles, asset, baseOpts, filters, events = null, tz = 'UTC', trainBars, testBars, minTrades = 5, runs = {} }) {
  const strategy = baseOpts.strategy || {};
  const warm = Math.min(candles.length - 1, warmupFor(strategy));
  const candidates = [{ id: 'none', label: 'No filter', rules: null }, ...filters];
  const gateOf = (c) => (c.rules && anyRuleOn(c.rules) ? (t) => checkEntry({ asset, t, rules: c.rules, events, tz, strategy: strategy.name }) : null);
  const full = {};
  for (const c of candidates) full[c.id] = runs[c.id] || runBacktest(candles, { ...baseOpts, tradeFrom: warm, entryGate: gateOf(c) });
  // the equity curve starts at tradeFrom: index by time
  const window = (run, from, to) => {
    const curve = run.equityCurve.filter(p => p.t >= from && p.t <= to);
    const trades = run.trades.filter(tr => tr.exitTime >= from && tr.exitTime <= to);
    return { curve, trades };
  };
  const metricsOf = ({ curve, trades }) => (curve.length > 1 ? pick(computeMetrics({ equityCurve: curve, roundTrips: trades, candles: [], timeframe: baseOpts.timeframe, assetType: asset.type, startingEquity: curve[0].equity })) : null);
  const folds = [];
  for (let s = warm; s + trainBars + testBars <= candles.length; s += testBars) {
    const trainFrom = candles[s].timestamp; const trainTo = candles[s + trainBars - 1].timestamp;
    const testFrom = candles[s + trainBars].timestamp; const testTo = candles[s + trainBars + testBars - 1].timestamp;
    let best = null;
    for (const c of candidates) {
      const m = metricsOf(window(full[c.id], trainFrom, trainTo));
      if (!m) continue;
      const ok = c.id === 'none' || m.trades >= minTrades;
      if (ok && (!best || m.sharpe > best.sharpe + 1e-9)) best = { c, sharpe: m.sharpe };
    }
    if (!best) best = { c: candidates[0], sharpe: 0 };
    const chosen = window(full[best.c.id], testFrom, testTo);
    const plain = window(full.none, testFrom, testTo);
    folds.push({ from: testFrom, to: testTo, chosen: best.c.id, chosenLabel: best.c.label, trainSharpe: best.sharpe, oos: metricsOf(chosen), oosPlain: metricsOf(plain), curve: chosen.curve, curvePlain: plain.curve, trades: chosen.trades, tradesPlain: plain.trades });
  }
  const stitch = (key, tradesKey) => {
    const curve = [];
    let scale = 1;
    for (const f of folds) {
      const c = f[key];
      if (!c.length) continue;
      const base = c[0].equity;
      for (const p of c) curve.push({ t: p.t, equity: (p.equity / base) * scale * 10_000 });
      scale = curve[curve.length - 1].equity / 10_000;
    }
    const trades = folds.flatMap(f => f[tradesKey]);
    return curve.length > 1 ? pick(computeMetrics({ equityCurve: curve, roundTrips: trades, candles: [], timeframe: baseOpts.timeframe, assetType: asset.type, startingEquity: 10_000 })) : null;
  };
  const choices = {};
  for (const f of folds) choices[f.chosen] = (choices[f.chosen] || 0) + 1;
  return {
    asset: asset.id, strategy: strategy.name, folds: folds.map(({ curve, curvePlain, trades, tradesPlain, ...f }) => f),
    oos: stitch('curve', 'trades'), oosPlain: stitch('curvePlain', 'tradesPlain'), choices,
  };
}

// ---------- descriptive ----------

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FEW = 30;
function group(map, key, value) { (map[key] ||= []).push(value); }
function summarize(map, order) {
  const keys = order || Object.keys(map);
  return keys.filter(k => map[k]).map(k => {
    const a = map[k];
    return { key: k, n: a.length, meanPct: mean(a) * 100, volPct: sd(a) * 100, few: a.length < FEW };
  });
}

/**
 * Average return and volatility by weekday (your time and market time), hour (your time), around month ends,
 * around holidays and around events. Returns per day are close to close in the market's time zone.
 */
export function seasonality(candles, { asset, tz = 'UTC', events = null, timeframeMs = 3_600_000 }) {
  const mic = calendarFor(asset);
  const marketTz = EXCHANGES[mic]?.tz || (mic === 'FX' ? 'America/New_York' : 'UTC');
  const dateIn = (t, z) => { const p = zonedParts(t, z); return ymd(p.y, p.m, p.d); };
  // daily closes in market time
  const days = [];
  for (const c of candles) {
    const d = dateIn(c.timestamp, marketTz);
    if (days.length && days[days.length - 1].date === d) days[days.length - 1].close = c.close;
    else days.push({ date: d, close: c.close, t: c.timestamp });
  }
  const dayRets = [];
  for (let i = 1; i < days.length; i++) dayRets.push({ date: days[i].date, t: days[i].t, r: days[i].close / days[i - 1].close - 1 });

  const byWdMarket = {}; const byWdLocal = {}; const byTom = {}; const byHoliday = {}; const byEvent = {}; const byHour = {};
  const isDay = EXCHANGES[mic] ? (s) => isTradingDay(mic, s) : () => true;
  for (const x of dayRets) {
    const wd = new Date(`${x.date}T00:00:00Z`).getUTCDay();
    group(byWdMarket, DAYS[wd], x.r);
    group(byWdLocal, DAYS[new Date(`${dateIn(x.t, tz)}T00:00:00Z`).getUTCDay()], x.r);
    // turn of month: trading-day position from the end (-1 = last) or start (+1 = first)
    const [y, m] = x.date.split('-').map(Number);
    const list = [];
    for (let d = 1; d <= 31; d++) { const s = ymd(y, m, d); if (s.slice(5, 7) !== x.date.slice(5, 7)) break; if (isDay(s)) list.push(s); }
    const i = list.indexOf(x.date);
    const key = i < 0 ? 'other' : list.length - i <= 3 ? `last ${list.length - i}` : i < 3 ? `first ${i + 1}` : 'rest of month';
    group(byTom, key, x.r);
    if (EXCHANGES[mic]) {
      let k = 'normal day';
      const next = (() => { for (let d = addDays(x.date, 1), g = 0; g < 7; d = addDays(d, 1), g++) { const s = dayInfo(mic, d).status; if (s === 'holiday') return 'holiday'; if (s === 'open' || s === 'early') return 'open'; } return 'open'; })();
      const prev = (() => { for (let d = addDays(x.date, -1), g = 0; g < 7; d = addDays(d, -1), g++) { const s = dayInfo(mic, d).status; if (s === 'holiday') return 'holiday'; if (s === 'open' || s === 'early') return 'open'; } return 'open'; })();
      if (dayInfo(mic, x.date).status === 'early') k = 'half day';
      else if (next === 'holiday') k = 'day before a holiday';
      else if (prev === 'holiday') k = 'day after a holiday';
      group(byHoliday, k, x.r);
    }
    if (events) {
      const dayStart = x.t; const dayEnd = x.t + 86_400_000;
      let k = 'no event';
      if (events.covers(dayStart)) { if (events.macro(dayStart, dayEnd).some(e => [...['USD', 'EUR']].includes(e.currency))) k = 'economic event day'; } else k = 'no calendar loaded';
      const e = asset.type === 'stock' ? events.earnings(asset.symbol) : null;
      if (e && e.dates.some(d => Math.abs(Date.parse(d.date) - Date.parse(x.date)) <= 2 * 86_400_000)) k = 'within 2 days of earnings';
      group(byEvent, k, x.r);
    }
  }
  if (timeframeMs < 86_400_000) {
    for (let i = 1; i < candles.length; i++) {
      const h = zonedParts(candles[i].timestamp, tz).hh;
      group(byHour, `${String(h).padStart(2, '0')}:00`, candles[i].close / candles[i - 1].close - 1);
    }
  }
  const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);
  return {
    asset: asset.id, days: dayRets.length, marketTz, tz,
    weekdayMarket: summarize(byWdMarket, DAYS), weekdayLocal: summarize(byWdLocal, DAYS),
    hour: summarize(byHour, hours),
    monthEnd: summarize(byTom, ['last 3', 'last 2', 'last 1', 'first 1', 'first 2', 'first 3', 'rest of month']),
    holidays: EXCHANGES[mic] ? summarize(byHoliday, ['day before a holiday', 'day after a holiday', 'half day', 'normal day']) : null,
    events: events ? summarize(byEvent, ['economic event day', 'within 2 days of earnings', 'no event', 'no calendar loaded']) : null,
    note: `Groups with fewer than ${FEW} observations are marked: their averages are mostly noise.`,
  };
}

// ---------- one asset, everything (dashboard / server worker) ----------

/** Walk-forward windows: train on a third of the period, test on the next twelfth (8 tests). */
export const walkWindows = (n) => ({ trainBars: Math.floor(n / 3), testBars: Math.max(20, Math.floor(n / 12)) });

/**
 * Every strategy with and without each preset filter, walk-forward for the asset's own strategy and the
 * descriptive report. Walk-forward windows: train on a third of the period, test on the next twelfth.
 */
export function filterReport({ candles, asset, baseOpts, strategies, events = null, tz = 'UTC', timeframeMs, iterations = 1000 }) {
  const filters = filterPresets(asset.type, { events });
  const study = filterStudy({ candles, asset, baseOpts, strategies, filters, events, tz, iterations });
  const { trainBars, testBars } = walkWindows(candles.length);
  const walk = {};
  for (const name of strategies) {
    walk[name] = filterWalkForward({ candles, asset, baseOpts: { ...baseOpts, strategy: strategyOf(baseOpts, name) }, filters, events, tz, trainBars, testBars, runs: study.runs[name] });
  }
  // the big per-trade arrays only serve the pooled test
  for (const row of study.rows) for (const v of row.variants) { delete v.affectedReturns; delete v.keptReturns; }
  return { study, walk, seasonality: seasonality(candles, { asset, tz, events, timeframeMs }), filters: filters.map(f => ({ id: f.id, label: f.label })) };
}

/** filterReport in a worker thread (used by the server). `events` is EventStore.toJSON() or null. */
export function filterReportInWorker(data) {
  return import('worker_threads').then(({ Worker }) => new Promise((resolve, reject) => {
    const w = new Worker(new URL('./studyWorker.js', import.meta.url), { workerData: data });
    w.once('message', (m) => (m.ok ? resolve(m.result) : reject(new Error(m.message))));
    w.once('error', reject);
    w.once('exit', (code) => code !== 0 && reject(new Error(`Filter test stopped (code ${code})`)));
  }));
}
