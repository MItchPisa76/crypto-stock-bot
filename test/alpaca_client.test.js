// Alpaca library 6.x: the broker and the market data code send the same requests as with 3.x
// (paper host, snake_case order bodies) and read the camelCase answers. A fake fetch plays Alpaca.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DEMO = 'true';
const { Alpaca } = await import('@alpacahq/alpaca-trade-api');
const { AlpacaBroker } = await import('../src/live/brokers.js');
const { default: stocks } = await import('../src/exchange/stocks.js');

const ORDER = { id: 'o1', client_order_id: 'c1', symbol: 'AAPL', status: 'filled', filled_qty: '0.5', filled_avg_price: '200.25', notional: null, qty: '0.5' };

/** A fake Alpaca: records each request, answers by path. */
function fakeAlpaca(answers = {}) {
  const calls = [];
  const fetchApi = async (url, init = {}) => {
    const u = new URL(String(url));
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method || 'GET', host: u.origin, path: u.pathname, query: Object.fromEntries(u.searchParams), body });
    const key = `${init.method || 'GET'} ${u.pathname}`;
    const answer = answers[key] ?? (key.startsWith('POST /v2/orders') ? ORDER : key.startsWith('GET /v2/orders/') ? ORDER : null);
    if (answer === null) return new Response(null, { status: 204 });
    if (answer?.status >= 400 && answer.fail) return new Response(JSON.stringify({ code: 40410000, message: answer.message }), { status: answer.status, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, client: (paper = true) => new Alpaca({ keyId: 'k', secret: 's', paper, fetchApi, retry: false, rateLimit: false }) };
}

const CLOCK = { is_open: true, next_open: '2026-12-21T09:30:00-05:00', next_close: '2026-12-18T16:00:00-05:00', timestamp: '2026-12-18T10:00:00-05:00' };

test('alpaca 6: a buy is a market order by notional on the paper host, read back as filled', async () => {
  const f = fakeAlpaca({ 'GET /v2/clock': CLOCK });
  const b = new AlpacaBroker({ sandbox: true });
  b.client = f.client(true);
  const r = await b.buy('AAPL', 100.129);
  assert.deepEqual(r, { orderId: 'o1', qty: 0.5, price: 200.25, fee: 0 });
  const post = f.calls.find(c => c.method === 'POST');
  assert.equal(post.host, 'https://paper-api.alpaca.markets');
  assert.equal(post.path, '/v2/orders');
  assert.deepEqual({ ...post.body }, { symbol: 'AAPL', side: 'buy', type: 'market', time_in_force: 'day', notional: '100.12' });
});

test('alpaca 6: real money uses api.alpaca.markets; sell by qty, stop with gtc for whole shares, day for fractions', async () => {
  const f = fakeAlpaca({ 'GET /v2/clock': CLOCK });
  const b = new AlpacaBroker({ sandbox: false });
  b.client = f.client(false);
  const s = await b.sell('AAPL', 0.5);
  assert.equal(s.qty, 0.5);
  assert.equal(s.price, 200.25);
  await b.placeStop('AAPL', 3, 190.456);
  await b.placeStop('AAPL', 0.5, 190);
  const posts = f.calls.filter(c => c.method === 'POST');
  assert.ok(f.calls.every(c => c.host === 'https://api.alpaca.markets'));
  assert.deepEqual({ ...posts[0].body }, { symbol: 'AAPL', side: 'sell', type: 'market', time_in_force: 'day', qty: '0.5' });
  assert.deepEqual({ ...posts[1].body }, { symbol: 'AAPL', side: 'sell', type: 'stop', time_in_force: 'gtc', qty: '3', stop_price: '190.46' });
  assert.equal(posts[2].body.time_in_force, 'day');
});

test('alpaca 6: a closed market refuses the order before any is sent', async () => {
  const f = fakeAlpaca({ 'GET /v2/clock': { ...CLOCK, is_open: false } });
  const b = new AlpacaBroker({ sandbox: true });
  b.client = f.client(true);
  await assert.rejects(() => b.buy('AAPL', 50), /market is closed/);
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 0);
  assert.equal(await b.marketOpen(), false);
});

test('alpaca 6: order status, cancel (a 404 is fine), held shares and cash', async () => {
  const f = fakeAlpaca({
    'GET /v2/orders/o2': { ...ORDER, id: 'o2', status: 'new', filled_qty: '0', filled_avg_price: null },
    'DELETE /v2/orders/o3': { status: 404, fail: true, message: 'order not found' },
    'GET /v2/orders/o3': { ...ORDER, id: 'o3', status: 'canceled' },
    'GET /v2/positions/AAPL': { symbol: 'AAPL', qty: '3.25' },
    'GET /v2/account': { id: 'a', cash: '1234.5' },
  });
  const b = new AlpacaBroker({ sandbox: true });
  b.client = f.client(true);
  assert.deepEqual(await b.order('AAPL', 'o2'), { status: 'open', price: null, qty: 0, fee: 0 });
  const done = await b.order('AAPL', 'o1');
  assert.equal(done.status, 'filled');
  assert.equal(done.price, 200.25);
  await b.cancel('AAPL', 'o3'); // must not throw
  assert.ok(f.calls.some(c => c.method === 'DELETE' && c.path === '/v2/orders/o3'));
  assert.equal(await b.held('AAPL'), 3.25);
  assert.equal(await b.freeCash(), 1234.5);
});

test('alpaca 6: bars and clock for the stock feed keep their old shape', async () => {
  const f = fakeAlpaca({
    'GET /v2/stocks/bars': { bars: { AAPL: [
      { t: '2026-12-18T15:00:00Z', o: 1, h: 2, l: 0.5, c: 1.5, v: 100, n: 3, vw: 1.2 },
      { t: '2026-12-18T15:05:00Z', o: 1.5, h: 2.5, l: 1, c: 2, v: 50, n: 2, vw: 1.8 },
    ] }, next_page_token: null },
    'GET /v2/clock': CLOCK,
  });
  stocks.reset();
  stocks.client = f.client(true);
  const bars = await stocks.fetchBars('AAPL', '5m', { limit: 1 });
  assert.deepEqual(bars, [{ timestamp: Date.parse('2026-12-18T15:05:00Z'), open: 1.5, high: 2.5, low: 1, close: 2, volume: 50 }]);
  const q = f.calls.find(c => c.path === '/v2/stocks/bars').query;
  assert.equal(q.symbols, 'AAPL');
  assert.equal(q.timeframe, '5Min');
  assert.equal(q.adjustment, 'split');
  const clock = await stocks.getClock();
  assert.equal(clock.isOpen, true);
  assert.equal(Date.parse(clock.nextOpen), Date.parse(CLOCK.next_open));
  assert.equal(typeof clock.nextOpen, 'string');
  stocks.reset();
});

test('alpaca 6: bid and ask come from all US exchanges, 15 minutes late without the paid plan', async () => {
  const f = fakeAlpaca({ 'GET /v2/stocks/quotes/latest': { quotes: { AAPL: { ap: 230.02, as: 1, ax: 'V', bp: 230, bs: 1, bx: 'V', c: ['R'], t: '2026-12-18T15:00:00Z', z: 'C' } } } });
  stocks.client = f.client(true);
  assert.deepEqual(await stocks.fetchQuotes(['AAPL', 'MSFT']), { AAPL: { bid: 230, ask: 230.02, delayed: 15 } });
  assert.deepEqual([f.calls[0].query.symbols, f.calls[0].query.feed], ['AAPL,MSFT', 'delayed_sip']);
  stocks.reset();
});
