// The real bid/ask spread: the quote store, the desk that fills it, the paper fills and backtests that pay it,
// and the words for where prices come from.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DEMO = 'true';
const { learnQuote, quoteFor, spreadFor, clearQuotes } = await import('../src/quotes/store.js');
const { QuoteDesk } = await import('../src/quotes/desk.js');
const { cryptoQuotes } = await import('../src/quotes/fetch.js');
const { priceSource } = await import('../src/quotes/source.js');
const { default: PaperExecutor } = await import('../src/executor/paper.js');
const { getAssetParams, parseAsset } = await import('../src/assets.js');
const { runBacktest } = await import('../src/backtest/engine.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test('quote store: keeps a sensible quote, forgets an old one, refuses a broken one', () => {
  clearQuotes();
  assert.equal(learnQuote('x:A', { bid: 99, ask: 101 }, 1000), true);
  near(spreadFor('x:A', 2000), 0.02);
  assert.equal(quoteFor('x:A', 1000 + 61 * 60_000), null);
  for (const bad of [{ bid: 0, ask: 1 }, { bid: 2, ask: 1 }, { bid: 50, ask: 100 }, {}]) assert.equal(learnQuote('x:B', bad), false);
  assert.equal(spreadFor('x:B'), null);
});

test('paper: a buy fills at the ask and a sale at the bid, and each keeps what the spread cost', () => {
  const ex = new PaperExecutor(1000, { feePct: 0.001, slippagePct: 0 });
  ex.spreadOf = () => 0.01;
  const pos = ex.open('x:A', 100, { qty: 1 });
  near(pos.entry, 100.5);
  near(pos.costs.spread, 0.5);
  near(ex.exitCostsAt('x:A', 100).spread, 0.5);
  const t = ex.close('x:A', 100);
  near(t.price, 99.5);
  near(t.costs.spread, 0.5);
  near(t.pnl, -1 - 0.1005 - 0.0995); // the whole spread once, plus both fees: nothing counted twice
  near(ex.cash, 1000 + t.pnl);
});

test('paper: a short pays the spread the other way round; with no quote only the slippage counts', () => {
  const ex = new PaperExecutor(1000, { feePct: 0, slippagePct: 0.001 });
  ex.spreadOf = () => 0.01;
  near(ex.open('x:S', 100, { qty: 1, short: true }).entry, 99.4);
  near(ex.close('x:S', 100).price, 100.6);
  ex.spreadOf = () => null;
  const pos = ex.open('x:A', 100, { qty: 1 });
  near(pos.entry, 100.1);
  assert.deepEqual([pos.costs.spreadPct, pos.costs.spread], [null, null]);
});

test('desk: one failing platform does not stop the others', async () => {
  clearQuotes();
  const desk = new QuoteDesk({
    assets: () => [{ id: 'bad:A', venue: 'bad' }, { id: 'ok:A', venue: 'ok' }],
    fetch: async (venue) => { if (venue === 'bad') throw new Error('down'); return new Map([['ok:A', { bid: 10, ask: 10.01 }]]); },
  });
  await desk.refresh();
  assert.equal(quoteFor('bad:A'), null);
  assert.equal(quoteFor('ok:A').ask, 10.01);
});

test('crypto quotes: every pair in one call, the order book for a pair without bid and ask', async () => {
  const books = [];
  const ex = {
    has: { fetchTickers: true },
    fetchTickers: async () => ({ 'A/USD': { bid: 1, ask: 1.1 }, 'B/USD': { bid: undefined, ask: undefined } }),
    fetchOrderBook: async (s) => { books.push(s); return { bids: [[2, 5]], asks: [[2.1, 5]] }; },
  };
  const q = await cryptoQuotes(ex, [{ id: 'x:A/USD', symbol: 'A/USD' }, { id: 'x:B/USD', symbol: 'B/USD' }]);
  assert.deepEqual([...q], [['x:A/USD', { bid: 1, ask: 1.1 }], ['x:B/USD', { bid: 2, ask: 2.1 }]]);
  assert.deepEqual(books, ['B/USD']);
});

test('backtest: the known spread and a broker commission per order make the result worse', () => {
  clearQuotes();
  const asset = parseAsset('kraken:BTC/USD');
  assert.equal('spreadPct' in getAssetParams(asset).risk, false);
  learnQuote(asset.id, { bid: 99.9, ask: 100.1 });
  near(getAssetParams(asset).risk.spreadPct, 0.002);
  const candles = Array.from({ length: 600 }, (_, i) => { const p = 100 + 8 * Math.sin(i / 12); return { timestamp: i * 300_000, open: p, high: p + 0.2, low: p - 0.2, close: p, volume: 1 }; });
  const run = (risk) => runBacktest(candles, { strategy: { name: 'crossover' }, risk: { feePct: 0, slippagePct: 0, maxDrawdownPct: 1, maxDailyLossPct: 1, stopLossPct: 0.5, takeProfitPct: 0, ...risk }, timeframe: '5m', symbol: 'x:A', startingEquity: 1000 });
  const profit = (r) => r.trades.filter((t) => t.pnl !== undefined).reduce((s, t) => s + t.pnl, 0);
  const free = profit(run({}));
  assert.ok(run({}).trades.length > 0, 'the test needs trades');
  assert.ok(profit(run({ spreadPct: 0.002 })) < free);
  assert.ok(profit(run({ commission: { min: 1 } })) < free);
  clearQuotes();
});

test('price source: real exchange prices, one exchange only, a broker\'s own prices and demo are told apart', () => {
  const kind = (id) => priceSource(parseAsset(id), { demo: false }).kind;
  assert.equal(kind('binance:BTC/USDT'), 'official');
  assert.equal(kind('alpaca:AAPL'), 'partial');
  assert.equal(kind('oanda:EUR/USD'), 'broker');
  assert.equal(kind('ibkr:AAPL'), 'delayed');
  assert.equal(priceSource(parseAsset('binance:BTC/USDT'), { demo: true }).kind, 'demo');
});

test('a position paid from the second paper cash pays the spread there too, in that cash\'s own money', () => {
  const ex = new PaperExecutor(1000);
  ex.wallet = { ccy: 'EUR', cash: 500, rate: 1.1, share: 0.5 };
  ex.spreadOf = () => 0.01;
  const pos = ex.open('kraken:BTC/EUR', 100, { qty: 1, wallet: 'EUR', feePct: 0, stopLossPct: 0, takeProfitPct: 0 });
  near(pos.costs.spread, 0.5); // half of 1% of 100 euro, not turned into dollars
  near(ex.wallet.cash, 500 - pos.entry);
  assert.equal(ex.cash, 1000);
  const trade = ex.close('kraken:BTC/EUR', 100, 'signal');
  near(trade.costs.spread, 0.5);
  assert.equal(trade.wallet, 'EUR');
});
