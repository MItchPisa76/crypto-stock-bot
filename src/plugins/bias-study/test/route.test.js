// GET /api/bias: the query is checked, the answer has the study, the window and the walk-forward, demo prices only
// (no network), a repeat is served from memory, and nothing is computed before it is asked.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DEMO = 'true';
const { default: register } = await import('../index.js');
const { parseQuery } = await import('../query.js');
const { biasReport, sideFor } = await import('../report.js');
const { reportLines } = await import('../print.js');

function fakeApi() {
  const routes = {}; const charts = []; let onTrader = null;
  register({ chart: (c) => charts.push(c), onTrader: (fn) => { onTrader = fn; }, route: (m, p, h) => { routes[`${m} ${p}`] = h; } });
  return { routes, charts, give: (t) => onTrader(t) };
}
const call = (handler, query) => new Promise((resolve) => {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(body) { resolve({ code: this.code, body }); } };
  handler({ query }, res);
});
const BTC = { id: 'binance:BTC/USDT', venue: 'binance', symbol: 'BTC/USDT', type: 'crypto' };

test('the query: defaults per kind, limits, plain errors', () => {
  assert.deepEqual(parseQuery({ id: 'a' }), { id: 'a', kind: 'hour', days: 730, parts: 2, timeframe: '1h' });
  assert.deepEqual(parseQuery({ id: 'a', kind: 'month' }), { id: 'a', kind: 'month', days: 1825, parts: 2, timeframe: '1d' });
  assert.equal(parseQuery({ id: 'a', days: 5, parts: 9 }).days, 90);
  assert.equal(parseQuery({ id: 'a', days: 5, parts: 9 }).parts, 4);
  assert.match(parseQuery({}).error, /asset id/);
  assert.match(parseQuery({ id: 'a', kind: 'year' }).error, /kind must be/);
  assert.match(parseQuery({ id: 'a', kind: 'hour', timeframe: '1d' }).error, /shorter than a day/);
  assert.match(parseQuery({ id: 'a', timeframe: '2m' }).error, /timeframe must be/);
});

test('the side a window may take follows the asset direction', () => {
  assert.equal(sideFor('long'), 'long');
  assert.equal(sideFor('short'), 'short');
  assert.equal(sideFor('both'), 'auto');
  assert.equal(sideFor(undefined), 'long');
});

test('months are study only; without strategy-bias there is no walk-forward, with a note', () => {
  const t0 = Date.UTC(2020, 0, 1);
  const candles = Array.from({ length: 1500 }, (_, i) => ({ timestamp: t0 + i * 86_400_000, close: 100 + Math.sin(i / 9) * 5 }));
  const m = biasReport(candles, { asset: BTC, kind: 'month', timeframeMs: 86_400_000 });
  assert.equal(m.walk, null);
  assert.match(m.notes[0], /study only/);
  const d = biasReport(candles, { asset: BTC, kind: 'monthDay', timeframeMs: 86_400_000, canTrade: false });
  assert.equal(d.walk, null);
  assert.match(d.notes[0], /strategy-bias/);
  const lines = reportLines({ asset: BTC.id, timeframe: '1d', ...m });
  assert.match(lines[0], /Month of the year/);
  assert.ok(lines.some((l) => l.startsWith('January')));
});

test('the route: registers the Bias chart, answers with study + window + walk-forward, then from memory', async () => {
  const api = fakeApi();
  assert.deepEqual(api.charts, [{ id: 'bias', label: 'Bias', order: 4 }]);
  const handler = api.routes['get /bias'];
  let asked = 0;
  api.give({ assets: () => { asked++; return [BTC]; }, directionOf: () => 'long' });
  assert.equal(asked, 0, 'nothing is computed before the view asks');
  const bad = await call(handler, { id: 'binance:NOPE/USDT' });
  assert.equal(bad.code, 400);
  const first = await call(handler, { id: BTC.id, kind: 'hour', days: 120 });
  assert.equal(first.code, 200, first.body.message);
  const a = first.body;
  assert.equal(a.success, true);
  assert.equal(a.timeframe, '1h');
  assert.equal(a.study.slots.length, 24);
  assert.equal(a.study.parts.length, 2);
  assert.ok(a.walk && Array.isArray(a.walk.tests) && typeof a.walk.verdict === 'string');
  assert.deepEqual(a.strategy.window, { kind: 'hour', start: 10, end: 15, side: 'long', label: '10:00 to 15:00' });
  assert.equal(a.direction, 'long');
  assert.ok(a.warnings.some((w) => /Demo mode/.test(w)));
  const again = await call(handler, { id: BTC.id, kind: 'hour', days: 120 });
  assert.equal(again.body, a, 'the same answer, kept in memory');
});
