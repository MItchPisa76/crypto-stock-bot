import test from 'node:test';
import assert from 'node:assert/strict';
import { assetNews, normalizePrefs, agoText, headText, summaryOf, DEFAULT_PREFS } from '../ui/pick.js';
import register from '../index.js';

const news = {
  assets: [
    { id: 'binance:BTC/USDT', key: 'BTC', score: -0.42, count: 2, block: true },
    { id: 'alpaca:AAPL', key: 'AAPL', score: 0, count: 0, block: false },
    { id: 'oanda:EUR/USD', key: null },
  ],
  headlines: [
    { id: 'a', headline: 'Old BTC story', publishedAt: 100, scores: { BTC: { sentiment: 0.5, relevance: 1, event: 'other' } } },
    { id: 'b', headline: 'BTC and ETH fall', publishedAt: 300, url: 'https://x', publisher: 'Wire', scores: { BTC: null, ETH: { sentiment: -0.6 } } },
    { id: 'c', headline: 'Apple news', publishedAt: 200, scores: { AAPL: { sentiment: 0.1 } } },
  ],
};

test('the asset\'s headlines, newest first, with its own score; the limit applies', () => {
  const n = assetNews(news, 'binance:BTC/USDT', 5);
  assert.equal(n.key, 'BTC');
  assert.equal(n.block, true);
  assert.deepEqual(n.items.map((h) => h.id), ['b', 'a']);
  assert.equal(n.items[0].score, null, 'not scored yet for BTC');
  assert.equal(n.items[1].score.sentiment, 0.5);
  assert.equal(n.items[0].url, 'https://x');
  assert.deepEqual(assetNews(news, 'binance:BTC/USDT', 1).items.map((h) => h.id), ['b']);
  assert.equal(assetNews(news, 'binance:BTC/USDT', 1).total, 2);
});

test('no news key (forex), unknown asset or no answer: empty', () => {
  for (const id of ['oanda:EUR/USD', 'nope:X']) assert.deepEqual(assetNews(news, id), { key: null, score: null, count: 0, block: false, total: 0, items: [] });
  assert.equal(assetNews(null, 'alpaca:AAPL').key, null);
});

test('head text', () => {
  assert.equal(headText(assetNews(news, 'binance:BTC/USDT')), '2 headlines, news score −0.42');
  assert.equal(headText(assetNews(news, 'oanda:EUR/USD')), 'No news for this kind of asset');
  assert.equal(headText({ key: 'X', total: 0 }), 'No recent headlines');
});

test('summary from the status alone, while hidden', () => {
  const scores = { 'binance:BTC/USDT': { score: 0.25, count: 3, block: false }, 'oanda:EUR/USD': null };
  assert.equal(headText(summaryOf(scores, 'binance:BTC/USDT')), 'News score +0.25 from 3 headlines');
  assert.equal(headText(summaryOf(scores, 'oanda:EUR/USD')), 'No news for this kind of asset');
  assert.equal(headText(summaryOf({ x: { score: 0, count: 0 } }, 'x')), 'No recent headlines');
  assert.equal(summaryOf(undefined, 'x').key, null);
});

test('prefs: shown by default, 5 headlines; bad text falls back', () => {
  assert.deepEqual(normalizePrefs('{}'), DEFAULT_PREFS);
  assert.deepEqual(normalizePrefs('not json'), DEFAULT_PREFS);
  assert.deepEqual(normalizePrefs('{"shown":false,"limit":10}'), { shown: false, limit: 10 });
  assert.deepEqual(normalizePrefs({ shown: 'yes', limit: 7 }), DEFAULT_PREFS);
});

test('time ago', () => {
  const now = 10 * 3600_000;
  assert.equal(agoText(now, now - 10_000), 'just now');
  assert.equal(agoText(now, now - 5 * 60_000), '5 min ago');
  assert.equal(agoText(now, now - 3 * 3600_000), '3 h ago');
  assert.equal(agoText(now, now - 3 * 86400_000), null);
});

test('registers the place asset-top only', () => {
  const panels = [];
  register({ panel: (p) => panels.push(p) });
  assert.deepEqual(panels, [{ id: 'asset-top', label: 'News' }]);
});
