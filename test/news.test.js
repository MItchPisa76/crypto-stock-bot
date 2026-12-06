process.env.DEMO = 'true';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import config from '../src/config.js';
import { NewsDesk, newsKey, assessNews } from '../src/news/index.js';
import { normalizeHeadline, storyId, mergeItems } from '../src/news/dedupe.js';
import { fetchAlpacaNews } from '../src/news/sources.js';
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
const OPTS = { ...config.news, enabled: true, filter: true, alpacaKey: 'k', alpacaSecret: 's', alpacaNewsApi: 'http://alpaca.test/news', minScore: -0.3, highRiskHours: 24 };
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

test('sources: Alpaca answers (stocks and crypto) become items for the asked keys only', async () => {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push({ url, init });
    if (url.startsWith('http://alpaca.test')) {
      return url.includes('page_token')
        ? json({ news: [{ id: 2, headline: 'Second page', created_at: '2026-03-02T11:00:00Z', symbols: ['AAPL'] }], next_page_token: null })
        : json({ news: [{ id: 1, headline: 'Apple and Tesla news', summary: 'S', created_at: '2026-03-02T10:00:00Z', symbols: ['AAPL', 'TSLA'], source: 'benzinga', url: 'u' }, { id: 9, headline: 'Not ours', created_at: '2026-03-02T10:00:00Z', symbols: ['IBM'] }], next_page_token: 'p2' });
    }
    return json({});
  };
  const a = await fetchAlpacaNews({ keys: ['AAPL'], start: T0 - 10 * H, end: T0, opts: OPTS, fetchFn });
  assert.deepEqual(a.map(x => [x.headline, x.keys]), [['Apple and Tesla news', ['AAPL']], ['Second page', ['AAPL']]]);
  assert.equal(seen[0].init.headers['APCA-API-KEY-ID'], 'k');
  assert.match(seen[0].url, /symbols=AAPL/);
  const crypto = async (url, init) => { seen.push({ url, init }); return json({ news: [{ id: 7, headline: 'Bitcoin rallies', created_at: '2026-03-02T09:00:00Z', symbols: ['BTCUSD', 'DOGEUSD'], source: 'coindesk' }], next_page_token: null }); };
  const c = await fetchAlpacaNews({ keys: ['BTC', 'ETH'], type: 'crypto', opts: OPTS, fetchFn: crypto });
  assert.deepEqual(c.map(x => [x.headline, x.keys, x.publisher]), [['Bitcoin rallies', ['BTC'], 'coindesk']]);
  assert.match(seen[2].url, /symbols=BTCUSD%2CETHUSD/);
  await assert.rejects(fetchAlpacaNews({ keys: ['AAPL'], opts: { ...OPTS, alpacaKey: '' }, fetchFn }), /ALPACA_API_KEY/);
  await assert.rejects(fetchAlpacaNews({ keys: ['BTC'], type: 'crypto', opts: OPTS, fetchFn: async () => json({}, 401) }), /check ALPACA_API_KEY/);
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
  assert.deepEqual(res.get('a|AAPL'), { sentiment: 1, relevance: 0.8, event: 'earnings', eventAt: Date.parse('2026-03-05T21:00:00Z'), by: 'claude' });
  assert.deepEqual(res.get('b|AAPL'), { sentiment: -0.4, relevance: 0.8, event: 'other', eventAt: null, by: 'claude' });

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
  const fetchFn = async (url) => (url.includes('symbols=AAPL')
    ? json({ news: [{ id: 1, headline: 'Apple warns on sales', created_at: new Date(now - H).toISOString(), symbols: ['AAPL'] }] })
    : json({ news: [{ id: 5, headline: 'Exchange hacked, bitcoin withdrawals paused', created_at: new Date(now - 2 * H).toISOString(), symbols: ['BTCUSD'] }] }));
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
    updateSettings({ news: { filter: true, minScore: -0.5, highRiskHours: 12, scorer: 'keywords' } });
    assert.deepEqual(getSettings().news, { filter: true, minScore: -0.5, highRiskHours: 12, scorer: 'keywords' });
    assert.throws(() => updateSettings({ news: { scorer: 'gpt' } }), /auto, claude or keywords/);
    assert.throws(() => updateSettings({ news: { minScore: 2 } }), /between -1 and 1/);
    assert.throws(() => updateSettings({ news: { highRiskHours: 500 } }), /between 0 and 168/);
  } finally {
    updateSettings({ news: { filter: config.news.filter, minScore: null, highRiskHours: null, scorer: null } });
  }
  assert.deepEqual(getSettings().news, { filter: config.news.filter, minScore: config.news.minScore, highRiskHours: config.news.highRiskHours, scorer: config.news.scorer });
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

test('keyword scorer: sentiment, event, relevance and event dates without any API', async () => {
  const { keywordScore, eventDate, KeywordScorer } = await import('../src/news/keywords.js');
  const jan20 = Date.parse('2026-01-20T14:00:00Z');
  const beat = keywordScore({ key: 'AAPL', headline: 'AAPL Q1 earnings beat estimates, shares jump', publishedAt: jan20 });
  assert.ok(beat.sentiment > 0.5, JSON.stringify(beat));
  assert.equal(beat.event, 'earnings');
  assert.equal(beat.relevance, 0.9, 'the headline names the ticker');
  const hack = keywordScore({ key: 'BTC', assetType: 'crypto', headline: 'Exchange hacked, bitcoin withdrawals paused', publishedAt: jan20 });
  assert.ok(hack.sentiment < -0.5);
  assert.equal(hack.event, 'security_breach');
  assert.equal(hack.relevance, 0.9, 'the coin name counts');
  assert.equal(hack.eventAt, null, 'not a scheduled event');
  const preview = keywordScore({ key: 'AAPL', headline: 'Apple to report earnings on Jan 30', publishedAt: jan20, keyCount: 1 });
  assert.equal(preview.event, 'earnings');
  assert.equal(preview.eventAt, Date.parse('2026-01-30T12:00:00Z'));
  assert.equal(preview.relevance, 0.5, 'tagged for this stock but the ticker is not named');
  assert.equal(keywordScore({ key: 'AAPL', headline: 'Ten stocks to watch', publishedAt: jan20, keyCount: 8 }).relevance, 0.2);
  assert.equal(keywordScore({ key: 'AAPL', headline: 'Shares of a rival slip lower', publishedAt: jan20 }).relevance, 0.5);
  assert.equal(keywordScore({ key: 'AAPL', headline: 'Ten stocks to watch', publishedAt: jan20 }).sentiment, 0);
  assert.equal(keywordScore({ key: 'X', headline: 'Fed rate decision on Thursday', publishedAt: jan20 }).event, 'central_bank');
  assert.equal(eventDate('fed rate decision on thursday', jan20), Date.parse('2026-01-22T12:00:00Z'), 'Jan 20, 2026 is a Tuesday');
  assert.equal(eventDate('earnings tomorrow', jan20), Date.parse('2026-01-21T12:00:00Z'));
  assert.equal(eventDate('earnings on jan 5', Date.parse('2026-12-20T00:00:00Z')), Date.parse('2027-01-05T12:00:00Z'), 'a January date written in December is next year');
  const ks = new KeywordScorer();
  assert.equal(ks.configured, true);
  const out = await ks.score([{ ref: 'r', key: 'AAPL', headline: 'Apple sued over patents', publishedAt: jan20 }]);
  assert.equal(out.get('r').by, 'keywords');
  assert.equal(out.get('r').event, 'lawsuit');
});

test('desk: without a Claude key it scores with the keyword rules; Claude is an option and re-scores', async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const now = T0;
    const fetchFn = async () => json({ news: [{ id: 1, headline: 'AAPL plunges after guidance cut', created_at: new Date(now - H).toISOString(), symbols: ['AAPL'] }] });
    let choice = 'auto';
    const desk = new NewsDesk({ opts: { ...OPTS, maxScoredPerHour: 100 }, fetchFn, now: () => now, limits: () => ({ scorer: choice }) });
    const assets = parseAssets(['alpaca:AAPL']);
    assert.equal(desk.scorer.name, 'keywords', 'auto without a key');
    assert.deepEqual(await desk.refresh(assets), { added: 1, scored: 1 });
    const story = [...desk.items.values()][0];
    assert.equal(story.scores.AAPL.by, 'keywords');
    assert.ok(story.scores.AAPL.sentiment < 0);
    assert.match(desk.blockReason(assets[0]), /news score/);
    assert.equal(desk.status(assets).scorer.name, 'keywords');
    assert.equal(desk.status(assets).scorer.claudeConfigured, false);

    choice = 'claude';
    assert.equal(desk.pending().length, 1, 'switching scorer re-scores recent headlines');
    await desk.refresh(assets);
    assert.match(desk.status(assets).scorer.error.message, /ANTHROPIC_API_KEY/);
    assert.equal(story.scores.AAPL.by, 'keywords', 'kept until Claude can score it');

    desk.scorers.claude.client = fakeClaude(() => ({ sentiment: -0.7, relevance: 1, event: 'guidance', eventAt: '' }));
    const r = await desk.refresh(assets);
    assert.equal(r.scored, 1);
    assert.deepEqual([story.scores.AAPL.by, story.scores.AAPL.sentiment], ['claude', -0.7]);
    assert.equal(desk.status(assets).scorer.error, null);
    choice = 'auto';
    assert.equal(desk.scorer.name, 'claude', 'auto picks Claude once it is set up');
  } finally {
    if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
  }
});
