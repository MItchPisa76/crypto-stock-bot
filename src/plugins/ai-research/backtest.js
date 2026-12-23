/**
 * Backtests an AI asks for (POST /api/ai/backtest): one asset's history, the asset's own strategy settings with
 * the values to try on top, never saved. The same engine and comparison as the Backtest tab (core
 * backtest/compare.js in a worker), so a result here matches what the dashboard would show for those values.
 *
 * A comparison can take longer than an AI waits for an answer (MCP clients often give up after a minute or less), so each one is a job: the POST
 * waits up to `waitMs` and then answers with the job id; GET /api/ai/backtest/<id> gives the result later.
 */
import crypto from 'node:crypto';
import { STRATEGIES, STRATEGY_NAMES, checkOptions, optionsOf } from '../../strategy/index.js';

// Stops and targets an AI may try in a backtest, with their allowed range (fractions: 0.02 = 2%)
export const RISK_TRY = {
  stopLossPct: [0.002, 0.5],
  stopAtrMult: [0, 10],
  takeProfitPct: [0, 2],
  trailingStopPct: [0, 0.5],
  takeProfitRunPct: [0, 0.2],
};
export const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];
const METRICS = ['totalReturnPct', 'cagrPct', 'maxDrawdownPct', 'sharpe', 'sortino', 'calmar', 'trades', 'winRatePct', 'profitFactor', 'avgTradePct', 'exposurePct', 'exitReasons', 'buyHoldReturnPct'];

const round = (v) => (typeof v === 'number' ? (Number.isFinite(v) ? Number(v.toFixed(4)) : null) : v ?? null);
const metricsOf = (m = {}) => Object.fromEntries(METRICS.filter((k) => m[k] !== undefined).map((k) => [k, k === 'exitReasons' ? m[k] : round(m[k])]));

/** The values a strategy ran with, only its own options and the signals (the shared settings carry the others' too). */
export function ownOptions(name, values = {}) {
  const def = STRATEGIES[name];
  if (!def) return values;
  const keys = optionsOf(def).map((o) => o.key);
  return Object.fromEntries(keys.filter((k) => values[k] !== undefined).map((k) => [k, values[k]]));
}

/**
 * The request checked and cleaned: { asset, days, timeframe, names, strategy, values, risk }. Throws a readable
 * error. `assets` = the watched assets.
 */
export function checkRequest(body = {}, assets = []) {
  const asset = assets.find((a) => a.id === String(body.asset || ''));
  if (!asset) throw new Error(`Unknown asset "${body.asset ?? ''}". Use an id from GET /api/ai/account (assets[].id).`);
  const days = Math.round(Number(body.days ?? 365));
  if (!(days >= 30 && days <= 1825)) throw new Error('days must be 30 to 1825.');
  const timeframe = body.timeframe == null || body.timeframe === '' ? null : String(body.timeframe);
  if (timeframe && !TIMEFRAMES.includes(timeframe)) throw new Error(`timeframe must be one of ${TIMEFRAMES.join(', ')}.`);
  const strategy = body.strategy == null || body.strategy === '' || body.strategy === 'all' ? null : String(body.strategy);
  if (strategy && !STRATEGY_NAMES.includes(strategy)) throw new Error(`strategy must be all or one of ${STRATEGY_NAMES.join(', ')}.`);
  const rawValues = body.values ?? {};
  if (typeof rawValues !== 'object' || Array.isArray(rawValues)) throw new Error('values must be an object of option keys and values.');
  if (Object.keys(rawValues).length && !strategy) throw new Error('values need a strategy: name the strategy they belong to.');
  const values = strategy ? checkOptions(STRATEGIES[strategy], rawValues) : {};
  const risk = {};
  for (const [k, v] of Object.entries(body.risk ?? {})) {
    const range = RISK_TRY[k];
    if (!range) throw new Error(`risk.${k} cannot be tried: use ${Object.keys(RISK_TRY).join(', ')}.`);
    const n = Number(v);
    if (!Number.isFinite(n) || n < range[0] || n > range[1]) throw new Error(`risk.${k} must be ${range[0]} to ${range[1]} (a fraction: 0.02 = 2%).`);
    risk[k] = n;
  }
  return { asset, days, timeframe, names: strategy ? [strategy] : STRATEGY_NAMES, strategy, values, risk };
}

/** The comparison's answer made small for an AI (no curves, no single sales). */
export function summarize(result, req) {
  return {
    asset: req.asset.id,
    timeframe: result.timeframe,
    days: req.days,
    from: result.from,
    to: result.to,
    candles: result.candles,
    recentFrom: result.recentFrom, // 'recent' = this date to the end, a check on the latest third
    tried: { strategy: req.strategy, values: req.values, risk: req.risk },
    risk: result.risk,
    rows: result.rows.map((r) => ({
      name: r.name,
      label: r.label,
      metrics: metricsOf(r.metrics),
      recent: metricsOf(r.recent),
      halted: r.halted || null,
      signals: r.signals,
      options: ownOptions(r.name, r.options),
    })),
    buyAndHold: result.benchmark ? { metrics: metricsOf(result.benchmark.metrics), recent: metricsOf(result.benchmark.recent) } : null,
    notes: result.notes,
  };
}

/**
 * The backtests in memory, one running at a time, the latest `keep` kept.
 * @param run  async (request) -> summary (the comparison itself; replaced in tests)
 */
export class BacktestJobs {
  constructor({ run, keep = 20, waitMs = 25_000, now = () => Date.now() }) {
    Object.assign(this, { run, keep, waitMs, now });
    this.jobs = new Map();
  }

  get busy() {
    return [...this.jobs.values()].some((j) => j.status === 'running');
  }

  /** Start a job: { job } or { refused } when one is already running. */
  start(request) {
    if (this.busy) return { refused: 'A backtest is already running: wait for it (GET /api/ai/backtest/<id>) and try again.' };
    const job = { id: crypto.randomBytes(6).toString('hex'), status: 'running', startedAt: this.now(), result: null, error: null };
    job.done = Promise.resolve()
      .then(() => this.run(request))
      .then((result) => Object.assign(job, { status: 'done', result }))
      .catch((err) => Object.assign(job, { status: 'failed', error: err.message }))
      .finally(() => { job.endedAt = this.now(); });
    this.jobs.set(job.id, job);
    while (this.jobs.size > this.keep) this.jobs.delete(this.jobs.keys().next().value); // the oldest goes
    return { job };
  }

  /** Wait up to waitMs for the job to end. */
  async settle(job) {
    let timer;
    await Promise.race([job.done, new Promise((r) => { timer = setTimeout(r, this.waitMs); })]);
    clearTimeout(timer);
    return this.view(job);
  }

  view(job) {
    if (!job) return null;
    const out = { id: job.id, status: job.status, startedAt: job.startedAt };
    if (job.status === 'running') out.next = `Not finished yet: ask GET /api/ai/backtest/${job.id} in about 20 seconds.`;
    if (job.result) out.result = job.result;
    if (job.error) out.error = job.error;
    return out;
  }

  find(id) {
    return this.jobs.get(String(id)) || null;
  }
}
