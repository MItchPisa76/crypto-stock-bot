process.env.DEMO = 'true';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import config from '../src/config.js';
import { NewsDesk, newsKey, assessNews } from '../src/news/index.js';
import { normalizeHeadline, storyId, mergeItems } from '../src/news/dedupe.js';
import { fetchAlpacaNews, fetchCryptoPanicNews } from '../src/news/sources.js';
import { ClaudeScorer } from '../src/news/scorer.js';
import { loadNewsFile, downloadNewsHistory } from '../src/news/history.js';
import { runBacktest } from '../src/backtest/engine.js';
import { walkForward } from '../src/backtest/optimize.js';
import { generateSynthetic } from '../src/backtest/data.js';
import { Trader } from '../src/trader.js';
import { parseAssets } from '../src/assets.js';
import { updateSettings, setStrategyOverride, getSettings } from '../src/settings.js';

const H = 3_600_000;
const T0 = Date.parse('2026-03-02T15:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'news-'));
const OPTS = { ...config.news, enabled: true, filter: true, alpacaKey: 'k', alpacaSecret: 's', cryptopanicToken: 'tok', alpacaNewsApi: 'http://alpaca.test/news', cryptopanicApi: 'http://cp.test/posts/', minScore: -0.3, highRiskHours: 24 };
const TH = { lookbackHours: 72, halfLifeHours: 12, minRelevance: 0.3, minWeight: 0.5, minScore: -0.3, highRiskHours: 24, highRiskEvents: ['earnings', 'security_breach'] };

const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });

/** A fake Anthropic client: answers with a fixed score per headline word, records the requests. */
function fakeClaude(rule = () => ({ sentiment: 0, relevance: 1, event: 'other', eventAt: '' }), stop = 'end_turn') {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        create: async (req) => {
          calls.push(req);
          const items = JSON.parse(req.messages[0].content.slice(req.messages[0].content.indexOf('\n') + 1));
          const scores = items.map(i => ({ ref: i.ref, ...rule(i) }));
          return { stop_reason: stop, stop_details: stop === 'refusal' ? { category: 'cyber' } : null, usage: { input_tokens: 100, output_tokens: 50 }, content: [{ type: 'text', text: JSON.stringify({ scores }) }] };
        },
      },
    },
  };
}

test('dedupe: the same story from two sources is one item, with both assets and the earliest time', () => {
  assert.equal(normalizeHeadline('BREAKING: Apple beats estimates - Reuters'), 'apple beats estimates');
  assert.equal(storyId('Apple beats estimates!'), storyId('apple   beats estimates - CNBC'));
  const items = new Map();
  const n = mergeItems(items, [
    { source: 'alpaca', sourceId: '1', keys: ['AAPL'], headline: 'Apple beats estimates', publishedAt: T0 + H },
    { source: 'other', sourceId: 'x', keys: ['MSFT'], headline: 'BREAKING: Apple beats estimates', publishedAt: T0 },
    { source: 'alpaca', sourceId: '1', keys: ['AAPL'], headline: 'Apple beats estimates', publishedAt: T0 + H },
  ]);
  assert.equal(n, 1);
  const it = [...items.values()][0];
  assert.deepEqual(it.keys, ['AAPL', 'MSFT']);
  assert.equal(it.publishedAt, T0);
  assert.equal(it.sourceIds.length, 2);
});

test('score decays with age, weighs relevance, never sees headlines published after now', () => {
  const s = (sentiment, relevance = 1, event = 'other', eventAt = null) => ({ BTC: { sentiment, relevance, event, eventAt } });
  const items = [
    { id: 'a', headline: 'old good', publishedAt: T0 - 24 * H, keys: ['BTC'], scores: s(1) },
    { id: 'b', headline: 'new bad', publishedAt: T0 - 1 * H, keys: ['BTC'], scores: s(-1) },
    { id: 'c', headline: 'barely relevant', publishedAt: T0 - 1 * H, keys: ['BTC'], scores: s(1, 0.1) },
    { id: 'd', headline: 'future', publishedAt: T0 + H, keys: ['BTC'], scores: s(1) },
  ];
  const r = assessNews(items, 'BTC', T0, TH);
  // weights: old 0.25 (two half-lives), new ~0.944; the irrelevant one and the future one are ignored
  const wOld = 0.25;
  const wNew = 0.5 ** (1 / 12);
  assert.ok(Math.abs(r.score - (wOld - wNew) / (wOld + wNew)) < 1e-9);
  assert.equal(r.count, 2);
  assert.match(r.block, /news score -0\.\d+ is below -0\.3/);
  assert.equal(assessNews(items, 'BTC', T0 + 2 * H, TH).count, 3, 'the future story counts once published');
  assert.equal(assessNews(items, 'BTC', T0 - 30 * H, TH).score, null);
  // too little recent news: no block on the score alone
  assert.equal(assessNews(items.slice(0, 1).map(i => ({ ...i, scores: s(-1) })), 'BTC', T0, TH).block, null);
});

test('high-risk events block within N hours: dated events before and after, undated from publication', () => {
  const mk = (publishedAt, event, eventAt = null) => [{ id: 'x', headline: `${event} story`, publishedAt, keys: ['AAPL'], scores: { AAPL: { sentiment: 0.5, relevance: 1, event, eventAt } } }];
  const at = (items, now) => assessNews(items, 'AAPL', now, TH).block;
  const dated = mk(T0 - 100 * H, 'earnings', T0 + 10 * H); // "earnings on Tuesday", published four days before (older than the lookback)
  assert.equal(at(dated, T0 - 20 * H), null, '30h before the event');
  assert.equal(assessNews(dated, 'AAPL', T0, TH).count, 0, 'too old to count in the score');
  assert.match(at(dated, T0), /earnings/, '10h before');
  assert.match(at(dated, T0 + 30 * H), /earnings/, '20h after');
  assert.equal(at(dated, T0 + 40 * H), null, '30h after');
  const undated = mk(T0 - 2 * H, 'security_breach');
  assert.match(at(undated, T0), /security breach/);
  assert.match(at(undated, T0 + 21 * H), /security breach/, '23h after publication');
  assert.equal(at(undated, T0 + 30 * H), null);
  assert.equal(assessNews(undated, 'AAPL', T0, { ...TH, highRiskHours: 0 }).highRisk, null, '0 turns it off');
  assert.equal(at(mk(T0 - 2 * H, 'product'), T0), null, 'not a high-risk type');
});

test('sources: Alpaca and CryptoPanic answers become items for the asked keys only', async () => {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push({ url, init });
    if (url.startsWith('http://alpaca.test')) {
      return url.includes('page_token')
        ? json({ news: [{ id: 2, headline: 'Second page', created_at: '2026-03-02T11:00:00Z', symbols: ['AAPL'] }], next_page_token: null })
        : json({ news: [{ id: 1, headline: 'Apple and Tesla news', summary: 'S', created_at: '2026-03-02T10:00:00Z', symbols: ['AAPL', 'TSLA'], source: 'benzinga', url: 'u' }, { id: 9, headline: 'Not ours', created_at: '2026-03-02T10:00:00Z', symbols: ['IBM'] }], next_page_token: 'p2' });
    }
    return json({ results: [{ id: 7, title: 'Bitcoin rallies', published_at: '2026-03-02T09:00:00Z', instruments: [{ code: 'BTC' }, { code: 'DOGE' }], source: { title: 'CoinDesk' } }] });
  };
  const a = await fetchAlpacaNews({ keys: ['AAPL'], start: T0 - 10 * H, end: T0, opts: OPTS, fetchFn });
  assert.deepEqual(a.map(x => [x.headline, x.keys]), [['Apple and Tesla news', ['AAPL']], ['Second page', ['AAPL']]]);
  assert.equal(seen[0].init.headers['APCA-API-KEY-ID'], 'k');
  assert.match(seen[0].url, /symbols=AAPL/);
  const c = await fetchCryptoPanicNews({ keys: ['BTC', 'ETH'], opts: OPTS, fetchFn });
  assert.deepEqual(c.map(x => [x.headline, x.keys, x.publisher]), [['Bitcoin rallies', ['BTC'], 'CoinDesk']]);
  assert.match(seen[2].url, /auth_token=tok&currencies=BTC%2CETH/);
  await assert.rejects(fetchAlpacaNews({ keys: ['AAPL'], opts: { ...OPTS, alpacaKey: '' }, fetchFn }), /ALPACA_API_KEY/);
  await assert.rejects(fetchCryptoPanicNews({ keys: ['BTC'], opts: OPTS, fetchFn: async () => json({}, 401) }), /CRYPTOPANIC_TOKEN/);
});

test('scorer: one structured-output request per batch, clamps values, handles a refusal', async () => {
  const client = fakeClaude((i) => ({ sentiment: i.headline.includes('beats') ? 3 : -0.4, relevance: 0.8, event: i.headline.includes('beats') ? 'earnings' : 'bogus', eventAt: i.headline.includes('beats') ? '2026-03-05T21:00:00Z' : '' }));
  const sc = new ClaudeScorer({ model: 'claude-opus-5-5', effort: 'low', client });
  const res = await sc.score([
    { ref: 'a|AAPL', key: 'AAPL', assetType: 'stock', headline: 'Apple beats', publishedAt: T0 },
    { ref: 'b|AAPL', key: 'AAPL', assetType: 'stock', headline: 'Apple sued', publishedAt: T0 },
  ]);
  const req = client.calls[0];
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.output_config.effort, 'low');
  assert.equal(req.fallbacks, 'default');
  assert.deepEqual(req.betas, ['server-side-fallback-2026-07-01']);
  assert.ok(!('thinking' in req) && !('temperature' in req));
  assert.deepEqual(res.get('a|AAPL'), { sentiment: 1, relevance: 0.8, event: 'earnings', eventAt: Date.parse('2026-03-05T21:00:00Z') });
  assert.deepEqual(res.get('b|AAPL'), { sentiment: -0.4, relevance: 0.8, event: 'other', eventAt: null });

  const refusing = new ClaudeScorer({ model: 'm', client: fakeClaude(undefined, 'refusal') });
  assert.equal((await refusing.score([{ ref: 'x', key: 'BTC', headline: 'h', publishedAt: T0 }])).size, 0);
  assert.match(refusing.status().lastError.message, /declined.*cyber/);

  const failing = new ClaudeScorer({ model: 'm', client: { beta: { messages: { create: async () => { const e = new Error('nope'); e.status = 401; throw e; } } } } });
  await assert.rejects(failing.score([{ ref: 'x', key: 'BTC', headline: 'h', publishedAt: T0 }]), /ANTHROPIC_API_KEY/);
});

test('desk: fetches, de-duplicates, scores each pair once, caches to disk, respects the hourly cap', async () => {
  const dir = tmp();
  const file = path.join(dir, 'news.json');
  let now = T0;
  const fetchFn = async (url) => (url.startsWith('http://alpaca.test')
    ? json({ news: [{ id: 1, headline: 'Apple warns on sales', created_at: new Date(now - H).toISOString(), symbols: ['AAPL'] }] })
    : json({ results: [{ id: 5, title: 'Exchange hacked, bitcoin withdrawals paused', published_at: new Date(now - 2 * H).toISOString(), currencies: [{ code: 'BTC' }] }] }));
  const client = fakeClaude((i) => (i.headline.includes('hacked') ? { sentiment: -0.9, relevance: 0.9, event: 'security_breach', eventAt: '' } : { sentiment: -0.6, relevance: 1, event: 'guidance', eventAt: '' }));
  const assets = parseAssets(['alpaca:AAPL', 'binance:BTC/USDT', 'oanda:EUR/USD']);
  const desk = new NewsDesk({ opts: { ...OPTS, maxScoredPerHour: 1 }, file, fetchFn, scorer: new ClaudeScorer({ model: 'm', client }), now: () => now, limits: () => ({}) });
  const r1 = await desk.refresh(assets);
  assert.deepEqual(r1, { added: 2, scored: 1 }, 'the hourly cap leaves one for later');
  now += 2 * H;
  const r2 = await desk.refresh(assets);
  assert.equal(r2.scored, 1);
  assert.equal(client.calls.length, 2);
  assert.equal(desk.items.size, 2, 'the same Alpaca story fetched again is still one story');
  assert.equal(newsKey(assets[2]), null);
  assert.match(desk.blockReason(assets[1]), /security breach/);
  assert.match(desk.blockReason(assets[0]), /news score -0\.60/);
  assert.equal(desk.assess(assets[2]).block, null, 'forex has no news');

  const again = new NewsDesk({ opts: OPTS, file, scorer: new ClaudeScorer({ model: 'm', client }), now: () => now });
  assert.equal(again.items.size, desk.items.size, 'read back from the cache file');
  assert.equal(again.pending().length, 0, 'nothing is scored twice');
  assert.equal(new NewsDesk({ opts: { ...OPTS, filter: false }, file, now: () => now }).blockReason(assets[1]), null, 'filter off: never blocks');
  assert.equal(new NewsDesk({ opts: { ...OPTS, enabled: false }, file, now: () => now }).blockReason(assets[1]), null, 'news off: never blocks');
});

test('trader: a buy signal is blocked by the news filter (once per reason), sells are not; approval re-checks', () => {
  const id = 'binance:BTC/USDT';
  let blockReason = 'news score -0.80 is below -0.3';
  const recorded = [];
  const news = { enabled: true, blockReason: () => blockReason, recordBlocked: (e) => recorded.push(e), save() {}, start() {}, stop() {}, summary: () => ({ enabled: true }), status: () => ({}) };
  const t = new Trader({ assets: parseAssets([id]), demo: true, news });
  setStrategyOverride(id, 'breakout');
  const ts0 = Date.now() - 100 * 300_000;
  let k = 0;
  const candle = (close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low: close, close });
  try {
    for (let i = 0; i < 30; i++) t.handleCandle(id, candle(100), { quiet: true });
    updateSettings({ behavior: 'auto' });
    t.handleCandle(id, candle(101));
    t.handleCandle(id, candle(102));
    assert.equal(t.executor.getPosition(id), null);
    assert.equal(recorded.length, 1, 'listed once while the reason stays the same');
    assert.match(recorded[0].reason, /news score/);
    blockReason = null;
    t.handleCandle(id, candle(103));
    assert.ok(t.executor.getPosition(id), 'bought once the news is fine');

    t.executor.close(id, 103, 'manual');
    t.handleCandle(id, candle(100));
    updateSettings({ behavior: 'approve' });
    t.handleCandle(id, candle(104));
    assert.equal(t.pending.size, 1);
    blockReason = 'high-risk news: earnings (x)';
    assert.throws(() => t.approve([...t.pending.keys()][0]), /news filter/);
  } finally {
    updateSettings({ behavior: 'approve' });
    setStrategyOverride(id, null);
  }
});

test('settings: news filter switch and limits are validated and saved', () => {
  try {
    updateSettings({ news: { filter: true, minScore: -0.5, highRiskHours: 12 } });
    assert.deepEqual(getSettings().news, { filter: true, minScore: -0.5, highRiskHours: 12 });
    assert.throws(() => updateSettings({ news: { minScore: 2 } }), /between -1 and 1/);
    assert.throws(() => updateSettings({ news: { highRiskHours: 500 } }), /between 0 and 168/);
  } finally {
    updateSettings({ news: { filter: config.news.filter, minScore: null, highRiskHours: null } });
  }
  assert.deepEqual(getSettings().news, { filter: config.news.filter, minScore: config.news.minScore, highRiskHours: config.news.highRiskHours });
});

test('backtest: the filter only sees news published by the decision candle close; walk-forward reports both', () => {
  const candles = generateSynthetic({ n: 2500, timeframe: '1h', seed: 5 });
  const base = { strategy: { name: 'crossover' }, timeframe: '1h', tradeFrom: 100 };
  const plain = runBacktest(candles, base);
  const firstBuy = plain.trades[0].entryTime ?? plain.trades[0].openTime ?? plain.trades[0].time;
  assert.ok(Number.isFinite(firstBuy), 'round trips carry the entry time');
  const story = (publishedAt) => [{ id: 's', headline: 'Exchange hacked', publishedAt, keys: ['BTC'], scores: { BTC: { sentiment: -1, relevance: 1, event: 'security_breach', eventAt: null } } }];
  const opts = (items) => ({ ...base, news: { items, key: 'BTC', ...TH } });
  // the buy was decided at the close before the fill candle (fill at its open = decision close)
  const decided = firstBuy;
  const before = runBacktest(candles, opts(story(decided - H)));
  assert.ok(before.newsBlocks.some(b => b.t === decided), 'a story an hour before the decision blocks it');
  const after = runBacktest(candles, opts(story(decided + 1)));
  assert.ok(!after.newsBlocks.some(b => b.t === decided), 'a story one millisecond after the close is not seen');
  assert.equal(after.trades[0].entryTime ?? after.trades[0].openTime ?? after.trades[0].time, firstBuy);

  const wf = walkForward(candles, { grid: { fastPeriod: [9] }, trainBars: 1000, testBars: 500, minTrades: 0, baseOpts: base, news: { items: story(candles[1600].timestamp), key: 'BTC', ...TH } });
  assert.ok(wf.summaryNews && wf.folds.every(f => f.outOfSampleNews && Number.isInteger(f.newsBlocks)));
  assert.ok(wf.folds.some(f => f.newsBlocks > 0) || wf.folds.every(f => f.outOfSample.trades === f.outOfSampleNews.trades));
});

test('history: news files in simple or cache format; download scores once and resumes from the cache', async () => {
  const dir = tmp();
  const f = path.join(dir, 'n.jsonl');
  fs.writeFileSync(f, [
    JSON.stringify({ publishedAt: '2026-03-02T10:00:00Z', headline: 'B', symbol: 'BTC/USDT', sentiment: -0.5 }),
    JSON.stringify({ publishedAt: '2026-03-01T10:00:00Z', headline: 'A', symbols: ['BTC', 'ETH'], sentiment: 0.4, relevance: 0.7, event: 'earnings', eventAt: '2026-03-03T00:00:00Z' }),
  ].join('\n'));
  const items = loadNewsFile(f);
  assert.deepEqual(items.map(i => i.headline), ['A', 'B']);
  assert.deepEqual(items[0].scores.ETH, { sentiment: 0.4, relevance: 0.7, event: 'earnings', eventAt: Date.parse('2026-03-03T00:00:00Z') });
  assert.equal(items[1].scores.BTC.relevance, 1);
  fs.writeFileSync(f, JSON.stringify([{ publishedAt: 1, headline: 'no score', symbol: 'BTC' }]));
  assert.throws(() => loadNewsFile(f), /no sentiment/);

  const asset = parseAssets(['alpaca:AAPL'])[0];
  let fetches = 0;
  const fetchFn = async () => { fetches++; return json({ news: [{ id: fetches, headline: `Story ${fetches}`, created_at: new Date(T0 - fetches * H).toISOString(), symbols: ['AAPL'] }] }); };
  const client = fakeClaude(() => ({ sentiment: 0.2, relevance: 1, event: 'other', eventAt: '' }));
  const cacheFile = path.join(dir, 'AAPL.json');
  const args = { asset, from: T0 - 10 * 86_400_000, to: T0, opts: { ...OPTS, batchSize: 20 }, scorer: new ClaudeScorer({ model: 'm', client }), cacheFile, fetchFn, log: () => {} };
  const got = await downloadNewsHistory(args);
  assert.equal(got.length, 1);
  assert.equal(client.calls.length, 1);
  await downloadNewsHistory(args);
  assert.equal(fetches, 1, 'the covered period is not downloaded again');
  assert.equal(client.calls.length, 1, 'nothing is scored twice');
  await assert.rejects(downloadNewsHistory({ ...args, to: T0 + 40 * 86_400_000, opts: { ...args.opts, maxBacktestScore: 0 } }), /NEWS_MAX_BACKTEST_SCORE/);
});
