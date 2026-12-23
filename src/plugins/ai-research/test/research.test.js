import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runResearch, scoreOf, candidatesOf, catalogFor, MIN_TRADES } from '../research.js';
import { botClient } from '../botClient.js';

const row = (name, ret, recent, trades = 40, sharpe = 1) => ({
  name, metrics: { totalReturnPct: ret, maxDrawdownPct: 5, sharpe, profitFactor: 1.5, trades, winRatePct: 50, exitReasons: {} },
  recent: { totalReturnPct: recent, trades: 10, sharpe },
});

function fakeBot() {
  const asked = [];
  return {
    asked,
    account: async () => ({ assets: [{ id: 'x:A', type: 'crypto', timeframe: '1h', strategy: 'crossover', values: { fast: 9 }, risk: {} }] }),
    strategies: async () => ({ strategies: [{ name: 'crossover', options: [], assets: ['x:A'] }, { name: 'dip', options: [] }], signals: { options: [] } }),
    trades: async () => ({ trades: [] }),
    backtest: async (req) => {
      asked.push(req);
      if (req.values?.bad) throw new Error('"bad" is not an option');
      const fast = req.values?.fast ?? 9;
      return { timeframe: '1h', candles: 500, rows: [row(req.strategy === 'all' ? 'crossover' : req.strategy, fast, fast - 10, 40, fast / 10)], buyAndHold: { metrics: {}, recent: {} } };
    },
  };
}

test('the loop: baseline, rounds of candidates, errors sent back to the AI, the best ranked; nothing applied', async () => {
  const bot = fakeBot();
  const prompts = [];
  let round = 0;
  const llm = {
    provider: 'fake', model: 'm',
    async ask(system, prompt) {
      prompts.push(JSON.parse(prompt));
      round++;
      if (round === 1) return { candidates: [{ strategy: 'crossover', values: { fast: 20 }, why: 'slower' }, { strategy: 'crossover', values: { bad: 1 } }], note: 'first' };
      if (round === 2) return { candidates: [{ strategy: 'crossover', values: { fast: 30 } }, { strategy: 'crossover', values: { fast: 12 } }] };
      return { done: true, note: 'enough' };
    },
  };
  const report = await runResearch({ bot, llm, asset: 'x:A', strategy: 'crossover', rounds: 5, perRound: 3 });
  assert.equal(bot.asked[0].strategy, 'crossover'); // the baseline with the values in use
  assert.equal(prompts[0].catalog.strategies.length, 1); // only the chosen strategy
  assert.equal(prompts[1].tried[1].error, '"bad" is not an option');
  assert.deepEqual(report.best.map((b) => b.values.fast), [30, 20, 12]);
  assert.equal(report.note, 'enough');
  assert.equal(report.tried.length, 4);
  assert.equal(report.saved, null);
});

test('--save-profile puts the best values in the AI profile, nothing else', async () => {
  const bot = fakeBot();
  const saves = [];
  bot.saveProfile = async (body) => { saves.push(body); return {}; };
  let n = 0;
  const llm = { provider: 'f', model: 'm', ask: async () => (n++ ? { done: true } : { candidates: [{ strategy: 'crossover', values: { fast: 25 }, risk: { stopLossPct: 0.03 } }] }) };
  const report = await runResearch({ bot, llm, asset: 'x:A', saveProfile: true });
  assert.deepEqual(saves, [{ changes: { assets: { 'x:A': { strategy: 'crossover', values: { fast: 25 } } } } }]);
  assert.match(report.saved, /AI tests.*stop and target values are not part of a profile/);
});

test('an AI error after a round keeps what was found; before any round it is the answer', async () => {
  let n = 0;
  const llm = { provider: 'f', model: 'm', ask: async () => { if (n++) throw new Error('Gemini m: too many requests'); return { candidates: [{ strategy: 'crossover', values: { fast: 25 } }] }; } };
  const report = await runResearch({ bot: fakeBot(), llm, asset: 'x:A', rounds: 5, log: () => {} });
  assert.equal(report.tried.length, 1);
  assert.equal(report.best[0].values.fast, 25);
  assert.match(report.note, /Stopped at round 2: Gemini m: too many requests/);
  const failing = { provider: 'f', model: 'm', ask: async () => { throw new Error('Gemini m: too many requests'); } };
  await assert.rejects(runResearch({ bot: fakeBot(), llm: failing, asset: 'x:A', log: () => {} }), /too many requests/);
});

test('scoreOf: too few trades or a recent loss is not ranked', () => {
  const e = (trades, recent) => ({ full: { trades, returnPct: 5, sharpe: 1 }, recent: { returnPct: recent } });
  assert.equal(scoreOf(e(MIN_TRADES, 1)), 1);
  assert.equal(scoreOf(e(MIN_TRADES - 1, 1)), -Infinity);
  assert.equal(scoreOf(e(MIN_TRADES, -1)), -Infinity);
  assert.equal(scoreOf({ error: 'x' }), -Infinity);
});

test('candidatesOf and catalogFor clean what goes in and out', () => {
  assert.deepEqual(candidatesOf({ candidates: [{ strategy: 'a', values: 'x' }, null, {}] }, 2), [{ strategy: 'a', values: {}, risk: {}, why: '' }]);
  assert.deepEqual(candidatesOf({}, 3), []);
  assert.deepEqual(catalogFor({ strategies: [{ name: 'a', assets: ['x'] }], signals: {} }, null).strategies, [{ name: 'a' }]);
});

test('an unknown asset names the account\'s assets', async () => {
  await assert.rejects(runResearch({ bot: fakeBot(), llm: {}, asset: 'nope' }), /This account has: x:A/);
});

test('botClient: bearer key, waits for a slow backtest, plain errors', async () => {
  const calls = [];
  const answers = [{ status: 'running', id: 'j1' }, { status: 'running', id: 'j1' }, { status: 'done', result: { ok: 1 } }];
  const fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => answers.shift() }; };
  const bot = botClient({ url: 'https://bot.example.com/', key: 'k', fetch, sleep: async () => {} });
  assert.deepEqual(await bot.backtest({ asset: 'x' }), { ok: 1 });
  assert.equal(calls[0].url, 'https://bot.example.com/api/ai/backtest');
  assert.equal(calls[0].init.headers.authorization, 'Bearer k');
  assert.equal(calls[2].url, 'https://bot.example.com/api/ai/backtest/j1');
  const refused = botClient({ url: 'http://x', key: 'k', fetch: async () => ({ ok: false, status: 401, json: async () => ({ success: false, message: 'Wrong AI key' }) }) });
  await assert.rejects(refused.account(), /GET \/api\/ai\/account: Wrong AI key/);
  const page = botClient({ url: 'http://x', key: 'k', fetch: async () => ({ ok: true, status: 200, json: async () => { throw new Error('html'); } }) });
  await assert.rejects(page.account(), /check the address/);
  assert.throws(() => botClient({ url: 'http://x' }), /No AI key/);
});
