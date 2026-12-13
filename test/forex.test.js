import test from 'node:test';
import assert from 'node:assert/strict';

process.env.OANDA_API_TOKEN = 'test-token';
process.env.DEMO = 'true';

const { parseAsset, getAssetParams } = await import('../src/assets.js');
const { default: forex, parseCandles, forexMarketOpen, toGranularity } = await import('../src/exchange/forex.js');
const { feeSource, clearLearnedFees } = await import('../src/fees.js');
const { default: Trader } = await import('../src/trader.js');
const { periodsPerYear } = await import('../src/backtest/metrics.js');

test('forex specs: oanda, forex and fx prefixes, with or without a separator', () => {
  const want = { id: 'oanda:EUR/USD', venue: 'oanda', symbol: 'EUR/USD', type: 'forex' };
  assert.deepEqual(parseAsset('oanda:EUR/USD'), want);
  assert.deepEqual(parseAsset('forex:eurusd'), want);
  assert.deepEqual(parseAsset('fx:EUR_USD'), want);
  assert.throws(() => parseAsset('oanda:EURO'), /EUR\/USD/);
});

test('OANDA candles: mid prices, spread from bid/ask', () => {
  const { candles, spreadPct } = parseCandles({
    candles: [
      { time: '2026-12-01T10:00:00.000000000Z', volume: 12, mid: { o: '1.08000', h: '1.08100', l: '1.07900', c: '1.08050' }, bid: { c: '1.08043' }, ask: { c: '1.08057' } },
    ],
  });
  assert.deepEqual(candles[0], { timestamp: Date.parse('2026-12-01T10:00:00Z'), open: 1.08, high: 1.081, low: 1.079, close: 1.0805, volume: 12 });
  assert.ok(Math.abs(spreadPct - 0.00014 / 1.0805) < 1e-9);
  assert.equal(toGranularity('1h'), 'H1');
  assert.throws(() => toGranularity('3m'), /Unsupported/);
});

test('fetchCandles calls OANDA with the token and learns half the spread as the fee', async () => {
  clearLearnedFees();
  const realFetch = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, opts) => {
    seen = { url: String(url), auth: opts.headers.Authorization };
    return new Response(JSON.stringify({ candles: [
      { time: '2026-12-01T10:00:00Z', mid: { o: '1.1', h: '1.1', l: '1.1', c: '1.1' }, bid: { c: '1.0999' }, ask: { c: '1.1001' } },
    ] }), { status: 200 });
  };
  try {
    const c = await forex.fetchCandles('EUR/USD', '5m', { limit: 3 });
    assert.equal(c.length, 1);
    assert.match(seen.url, /api-fxpractice\.oanda\.com\/v3\/instruments\/EUR_USD\/candles\?granularity=M5&price=MBA&count=3/);
    assert.equal(seen.auth, 'Bearer test-token');
    const a = parseAsset('oanda:EUR/USD');
    assert.equal(feeSource(a), 'spread');
    assert.ok(Math.abs(getAssetParams(a).risk.feePct - 0.0002 / 1.1 / 2) < 1e-12); // half the spread
  } finally {
    globalThis.fetch = realFetch;
    clearLearnedFees();
  }
});

test('forex fee and slippage defaults are small, unlike crypto', () => {
  const p = getAssetParams(parseAsset('oanda:GBP/USD'));
  assert.ok(p.risk.feePct > 0 && p.risk.feePct < 0.0002);
  assert.ok(p.risk.slippagePct < 0.0001);
  assert.equal(p.risk.sellFees, null);
});

test('forex weekend: closed Friday 5 pm to Sunday 5 pm New York time', () => {
  const ny = (iso) => Date.parse(iso); // December: New York is UTC-5
  assert.equal(forexMarketOpen(ny('2026-12-04T21:59:00Z')), true); // Fri 4:59 pm
  assert.equal(forexMarketOpen(ny('2026-12-04T22:00:00Z')), false); // Fri 5:00 pm
  assert.equal(forexMarketOpen(ny('2026-12-05T15:00:00Z')), false); // Sat
  assert.equal(forexMarketOpen(ny('2026-12-06T21:59:00Z')), false); // Sun 4:59 pm
  assert.equal(forexMarketOpen(ny('2026-12-06T22:00:00Z')), true); // Sun 5:00 pm
  assert.equal(forexMarketOpen(ny('2026-12-08T03:00:00Z')), true); // Mon night
});

test('forex runs in demo mode with realistic prices', async (ctx) => {
  const t = new Trader({ assets: [parseAsset('oanda:EUR/USD')], demo: true });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const p = t.state['oanda:EUR/USD'].lastPrice;
  assert.ok(p > 0.9 && p < 1.3, `EUR/USD demo price ${p}`);
  t.stop();
});

test('forex backtests annualize over 260 trading days', () => {
  assert.equal(periodsPerYear('1h', 'forex'), 260 * 24);
});
