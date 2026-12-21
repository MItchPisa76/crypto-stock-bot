import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest, summarize, BacktestJobs, ownOptions } from '../backtest.js';
import { STRATEGY_NAMES } from '../../../strategy/index.js';

const ASSETS = [{ id: 'binance:BTC/USDT', symbol: 'BTC/USDT', type: 'crypto' }];

test('checkRequest: a known asset, days and candle size in range, values checked against the strategy\'s options', () => {
  const all = checkRequest({ asset: 'binance:BTC/USDT' }, ASSETS);
  assert.equal(all.days, 365);
  assert.deepEqual(all.names, STRATEGY_NAMES);
  const one = checkRequest({ asset: 'binance:BTC/USDT', days: 90, timeframe: '1h', strategy: 'crossover', values: { fastPeriod: 12 }, risk: { stopLossPct: 0.03 } }, ASSETS);
  assert.deepEqual(one.names, ['crossover']);
  assert.deepEqual(one.values, { fastPeriod: 12 });
  assert.deepEqual(one.risk, { stopLossPct: 0.03 });
  assert.throws(() => checkRequest({ asset: 'x' }, ASSETS), /Unknown asset/);
  assert.throws(() => checkRequest({ asset: 'binance:BTC/USDT', days: 5 }, ASSETS), /days must be/);
  assert.throws(() => checkRequest({ asset: 'binance:BTC/USDT', timeframe: '2h' }, ASSETS), /timeframe/);
  assert.throws(() => checkRequest({ asset: 'binance:BTC/USDT', strategy: 'nope' }, ASSETS), /strategy must be/);
  assert.throws(() => checkRequest({ asset: 'binance:BTC/USDT', values: { fastPeriod: 3 } }, ASSETS), /need a strategy/);
  assert.throws(() => checkRequest({ asset: 'binance:BTC/USDT', strategy: 'crossover', values: { nope: 1 } }, ASSETS), /not an option/);
  assert.throws(() => checkRequest({ asset: 'binance:BTC/USDT', risk: { stopLossPct: 2 } }, ASSETS), /stopLossPct must be/);
  assert.throws(() => checkRequest({ asset: 'binance:BTC/USDT', risk: { leverage: 5 } }, ASSETS), /cannot be tried/);
});

test('summarize keeps the numbers, drops curves and sales, and only the strategy\'s own options', () => {
  const req = checkRequest({ asset: 'binance:BTC/USDT', strategy: 'crossover' }, ASSETS);
  const out = summarize({
    timeframe: '1h', from: 1, to: 2, candles: 300, recentFrom: 2, risk: { stopLossPct: 0.02 }, notes: ['n'],
    rows: [{ name: 'crossover', label: 'Follow the trend', metrics: { totalReturnPct: 1.234567, profitFactor: Infinity, trades: 3, exitReasons: { signal: 3 } }, recent: {}, signals: {}, options: { fastPeriod: 9, dipTrend: 200, name: 'crossover' }, equityCurve: [1], closed: [1] }],
    benchmark: { metrics: { totalReturnPct: 2 }, recent: { totalReturnPct: 1 }, equityCurve: [1] },
  }, req);
  const row = out.rows[0];
  assert.equal(row.metrics.totalReturnPct, 1.2346);
  assert.equal(row.metrics.profitFactor, null); // JSON has no Infinity
  assert.equal(row.equityCurve, undefined);
  assert.deepEqual(row.options, { fastPeriod: 9 });
  assert.equal(out.buyAndHold.metrics.totalReturnPct, 2);
  assert.deepEqual(ownOptions('nope', { a: 1 }), { a: 1 });
});

test('BacktestJobs: one at a time; a slow one answers "running" and is found later', async () => {
  let finish;
  const jobs = new BacktestJobs({ run: () => new Promise((r) => { finish = r; }), waitMs: 10 });
  const { job } = jobs.start({});
  assert.match(jobs.start({}).refused, /already running/);
  const first = await jobs.settle(job);
  assert.equal(first.status, 'running');
  assert.match(first.next, new RegExp(job.id));
  finish({ ok: 1 });
  await job.done;
  assert.deepEqual(jobs.view(jobs.find(job.id)).result, { ok: 1 });
  const failing = new BacktestJobs({ run: async () => { throw new Error('no history'); } });
  const f = failing.start({}).job;
  assert.deepEqual((await failing.settle(f)).error, 'no history');
});

test('BacktestJobs keeps the latest ones only', async () => {
  const jobs = new BacktestJobs({ run: async () => 1, keep: 2 });
  const ids = [];
  for (let i = 0; i < 3; i++) { const { job } = jobs.start({}); ids.push(job.id); await job.done; }
  assert.equal(jobs.find(ids[0]), null);
  assert.ok(jobs.find(ids[2]));
});
