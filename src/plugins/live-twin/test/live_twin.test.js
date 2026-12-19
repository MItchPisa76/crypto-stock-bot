// live-twin plugin: the paper twin of each real trade, the comparison and its reasons, the settings, and the core
// hook that tells it about real orders (with fake brokers only: no network, no keys).
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-live-twin-${process.pid}.json`);
process.env.LIVE_BINANCE_API_KEY = 'k';
process.env.LIVE_BINANCE_SECRET = 's';

const { defaults, validate, restore } = await import('../settings.js');
const { comparePair } = await import('../compare.js');
const { TwinBook } = await import('../twin.js');
const { LiveDesk } = await import('../../../live/liveDesk.js');
const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');
const { PluginRegistry } = await import('../../../core/plugins/registry.js');

const ID = 'binance:BTC/USDT';
const TOL = { pricePct: 0.2, feePts: 0.05, pnlPts: 0.5 };
const PLAN = { stopLossPct: 0.05, takeProfitPct: 0.1, trailingStopPct: 0, takeProfitRunPct: 0, feePct: 0.001, slippagePct: 0.0005 };

/** A real buy as the trader tells it: placed at the signal price, then filled. */
function buy(book, { signal = 100, fill = 100.05, qty = 0.5, feeRate = 0.001, delay = 500, at = 1000 } = {}) {
  book.order({ phase: 'placed', id: ID, side: 'buy', signalPrice: signal, plan: PLAN, at });
  const pos = { qty, entry: fill, entryFee: qty * fill * feeRate, stop: fill * (1 - PLAN.stopLossPct), openedAt: at + delay };
  return book.order({ phase: 'filled', id: ID, side: 'buy', signalPrice: signal, plan: PLAN, result: pos, at: at + delay })[0];
}

test('settings: default limits, ranges checked, lenient restore', () => {
  assert.deepEqual(defaults(), { pricePct: 0.2, feePts: 0.05, pnlPts: 0.5, alert: false });
  assert.equal(validate({ pricePct: 1 }).pricePct, 1);
  assert.throws(() => validate({ pricePct: 0 }), /from 0.01 to 10/);
  assert.throws(() => validate({ alert: 'yes' }), /true or false/);
  assert.throws(() => validate({ other: 1 }), /not a setting/);
  assert.deepEqual(restore({ pricePct: 'x', feePts: 0.1, alert: true }), { pricePct: 0.2, feePts: 0.1, pnlPts: 0.5, alert: true });
});

test('twin: opened at the signal price with the paper slippage and fee; a matching fill is not flagged', () => {
  const book = new TwinBook({ now: () => 2000 });
  const pair = buy(book);
  assert.equal(pair.status, 'open');
  assert.ok(Math.abs(pair.paper.entry - 100 * 1.0005) < 1e-9); // signal + paper slippage
  assert.equal(pair.paper.qty, 0.5); // the real size, so results compare
  assert.deepEqual(pair.findings, []);
});

test('entry: a worse fill names the slippage, and a late fill says how late', () => {
  const book = new TwinBook();
  const pair = buy(book, { fill: 100.6, delay: 4000 });
  const f = pair.findings.find((x) => x.kind === 'entry');
  assert.match(f.text, /higher than paper/);
  assert.match(f.text, /SLIPPAGE_PCT/);
  assert.match(f.text, /4\.0 s after the signal/);
});

test('fees: a different rate names the setting to change; zero fee hints at another coin', () => {
  const book = new TwinBook();
  assert.match(buy(book, { feeRate: 0.002 }).findings.find((x) => x.kind === 'fee-buy').text, /set its fee to about 0\.200%/);
  const book2 = new TwinBook();
  assert.match(buy(book2, { feeRate: 0 }).findings.find((x) => x.kind === 'fee-buy').text, /BNB/);
});

test('exit: the exchange stop filled while paper still holds (the real stop came from a higher fill)', () => {
  const book = new TwinBook();
  buy(book, { fill: 101 }); // real stop 95.95, paper stop ~95.05
  book.realTrades([]); // start: history skipped
  const [pair] = book.realTrades([{ side: 'sell', symbol: ID, price: 95.9, fee: 0.05, reason: 'stop-loss', time: 9000, pnl: -2.6 }]);
  assert.equal(pair.status, 'closed');
  assert.equal(pair.paper.exitReason, 'still-open');
  const f = pair.findings.find((x) => x.kind === 'exit-reason');
  assert.match(f.text, /stop-loss at 95\.9; paper would still hold/);
  assert.match(f.text, /real one was higher/);
});

test('exit: paper hits its stop on the bot\'s prices while the real position stays open', () => {
  const book = new TwinBook({ now: () => 3000 });
  buy(book, { fill: 99 }); // the real stop is lower than paper's
  const changed = book.price(ID, 94.8);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].paper.exitReason, 'stop-loss');
  assert.match(changed[0].findings.find((x) => x.kind === 'exit-reason').text, /still open/);
});

test('exit: a signal sell closes the twin at the signal; a gap under the stop is explained', () => {
  const book = new TwinBook();
  buy(book);
  book.realTrades([]);
  book.order({ phase: 'placed', id: ID, side: 'sell', signalPrice: 110, plan: PLAN, at: 5000 });
  const [pair] = book.realTrades([{ side: 'sell', symbol: ID, price: 109.9, fee: 0.055, reason: 'signal', time: 5100, pnl: 4.8 }]);
  assert.equal(pair.paper.exitReason, 'signal');
  assert.deepEqual(pair.findings, []); // within the limits

  const stopPair = { signalPrice: 100, plan: PLAN, delayMs: 0, real: { entry: 100, qty: 1, fee: 0.1, stop: 95, exit: 93, exitFee: 0.093, exitReason: 'stop-loss', pnl: -7.2 },
    paper: { entry: 100, qty: 1, fee: 0.1, stop: 95, exit: 94.95, exitFee: 0.095, exitReason: 'stop-loss', pnl: -5.25 } };
  const kinds = comparePair(stopPair, TOL).map((x) => x.kind);
  assert.deepEqual(kinds, ['exit', 'result']);
  assert.match(comparePair(stopPair, TOL)[0].text, /fills under its price/);
});

test('short: a real short gets a paper short twin; a cover from a signal closes it; texts mirrored', () => {
  const book = new TwinBook();
  book.order({ phase: 'placed', id: ID, side: 'short', signalPrice: 100, plan: PLAN, at: 1000 });
  const pos = { qty: 0.5, entry: 99.95, entryFee: 0.05, stop: 104.95, openedAt: 1500 };
  const [pair] = book.order({ phase: 'filled', id: ID, side: 'short', signalPrice: 100, plan: PLAN, result: pos, at: 1500 });
  assert.equal(pair.short, true);
  assert.ok(Math.abs(pair.paper.entry - 100 * (1 - 0.0005)) < 1e-9); // a short sells under the signal price
  assert.ok(pair.paper.stop > 100); // its stop sits above
  assert.deepEqual(pair.findings, []);
  book.realTrades([]);
  book.order({ phase: 'placed', id: ID, side: 'cover', signalPrice: 90, plan: PLAN, at: 5000 });
  assert.equal(pair.paper.exitReason, 'signal');
  assert.ok(pair.paper.pnl > 0); // the price fell: a short gains
  const [done] = book.realTrades([{ side: 'sell', short: true, symbol: ID, price: 92, fee: 0.046, reason: 'signal', time: 5100, pnl: 3.88 }]);
  const exit = done.findings.find((x) => x.kind === 'exit');
  assert.match(exit.text, /bought back at 92/);
  assert.match(exit.text, /higher than paper/);
  assert.match(exit.text, /spread or the slippage/); // higher is worse for a short

  // a short sold lower than paper is the worse fill; a stop filled over its price is explained
  const base = { short: true, signalPrice: 100, plan: PLAN, delayMs: 0 };
  const entry = comparePair({ ...base, real: { entry: 99.5, qty: 1, fee: 0.0995 }, paper: { entry: 99.95, qty: 1, fee: 0.09995 } }, TOL)[0];
  assert.match(entry.text, /^Entry: sold short at 99\.5.*SLIPPAGE_PCT/);
  const stop = comparePair({ ...base, real: { entry: 100, qty: 1, fee: 0.1, stop: 105, exit: 107, exitFee: 0.107, exitReason: 'stop-loss', pnl: -7.2 },
    paper: { entry: 100, qty: 1, fee: 0.1, stop: 105, exit: 105.05, exitFee: 0.105, exitReason: 'stop-loss', pnl: -5.25 } }, TOL);
  assert.match(stop[0].text, /fills over its price/);
  const failed = comparePair({ ...base, failed: 'no money' }, TOL)[0];
  assert.match(failed.text, /would have sold short at 100/);
});

test('a failed real order is a finding; limits apply again when changed; restart drops pairs whose position is gone', () => {
  const book = new TwinBook();
  book.order({ phase: 'placed', id: ID, side: 'buy', signalPrice: 100, plan: PLAN, at: 1 });
  const [failed] = book.order({ phase: 'failed', id: ID, side: 'buy', signalPrice: 100, plan: PLAN, error: 'below the exchange minimum', at: 2 });
  assert.match(failed.findings[0].text, /Paper would have bought .* below the exchange minimum/);

  const b2 = new TwinBook();
  const pair = buy(b2, { fill: 100.3 }); // 0.25% off: flagged at 0.2%
  assert.ok(pair.findings.some((x) => x.kind === 'entry'));
  b2.setLimits({ ...TOL, pricePct: 1 });
  assert.ok(!pair.findings.some((x) => x.kind === 'entry'));

  const saved = JSON.parse(JSON.stringify(b2.snapshot()));
  const b3 = new TwinBook();
  b3.restore(saved);
  assert.equal(b3.openPair(ID).id, ID);
  assert.ok(b3.paper.getPosition(ID));
  b3.dropGone(new Set());
  assert.equal(b3.openPair(ID), null);
  assert.equal(b3.pairs[0].gone, true);
});

test('core: a real order from a signal tells the liveOrder watchers (signal price, paper plan, result), copies only', async (ctx) => {
  const seen = [];
  const registry = new PluginRegistry();
  registry.liveOrders.push({ plugin: 'test', fn: (e) => { seen.push(e); e.plan.stopLossPct = 9; } }); // a change must not reach the order
  registry.liveOrders.push({ plugin: 'broken', fn: () => { throw new Error('boom'); } }); // a failing watcher changes nothing
  const live = new LiveDesk({ opts: { enabled: true, sandbox: false, maxOrder: 50, maxDailyLoss: 25, maxPositions: 2 }, brokerFor: () => null });
  const t = new Trader({ assets: parseAssets([ID]), demo: true, live, plugins: registry });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  live.setVenueLive('binance', true);
  t.setLive(ID, true, ID);
  const got = [];
  live.buy = async (asset, price, opts) => { got.push(opts); return { qty: 0.5, entry: price, entryFee: 0.05, openedAt: 1 }; };
  try {
    const price = t.state[ID].lastPrice;
    t.pending.set('7', { id: '7', symbol: ID, side: 'buy', price });
    t.approve('7');
    await new Promise((r) => setImmediate(r));
    assert.equal(got.length, 1);
    assert.notEqual(got[0].stopLossPct, 9);
    assert.deepEqual(seen.map((e) => e.phase), ['placed', 'filled']);
    assert.equal(seen[0].signalPrice, price);
    assert.ok(seen[0].plan.feePct >= 0 && seen[0].plan.slippagePct >= 0);
    assert.equal(seen[1].result.qty, 0.5);
  } finally {
    t.stop();
  }
});
