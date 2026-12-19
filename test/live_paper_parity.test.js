// Real money and paper sell at the same level, for the same reason, with the same profit, when they see the
// same prices: the paper executor (fed as trader.handleTick feeds it) next to the live desk with a fake exchange
// that fills its stop order when a price reaches it. Same fee, no slippage. No network, no real keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-parity-${process.pid}.json`);
process.env.LIVE_BINANCE_API_KEY = 'k';
process.env.LIVE_BINANCE_SECRET = 's';

const { default: PaperExecutor } = await import('../src/executor/paper.js');
const { LiveDesk } = await import('../src/live/liveDesk.js');
const { parseAsset } = await import('../src/assets.js');

const FEE = 0.001;
const quiet = { info() {}, warn() {}, error() {} };

/** A fake exchange: market orders fill at the last price, a stop order fills when a price reaches it. */
class Exchange {
  constructor() { this.price = 100; this.base = 0; this.shorted = 0; this.orders = {}; this.seq = 0; this.canShort = true; }
  async check() {}
  async freeCash() { return 1e9; }
  async minCost() { return 1; }
  async held(m, opt) { return opt?.short ? this.shorted : this.base; }
  async openShort(m, cost) { const qty = cost / this.price; this.shorted += qty; return { orderId: `x${++this.seq}`, qty, price: this.price, fee: cost * FEE }; }
  async cover(m, qty) { this.shorted -= qty; return { orderId: `c${++this.seq}`, qty, price: this.price, fee: qty * this.price * FEE }; }
  async buy(m, cost) { const qty = cost / this.price; this.base += qty; return { orderId: `b${++this.seq}`, qty, price: this.price, fee: cost * FEE }; }
  async sell(m, qty) { this.base -= qty; return { orderId: `s${++this.seq}`, qty, price: this.price, fee: qty * this.price * FEE }; }
  async placeStop(m, qty, stop, opt) { const id = `t${++this.seq}`; this.orders[id] = { status: 'open', stop, qty, short: !!opt?.short }; return { orderId: id }; }
  async cancel(m, id) { if (this.orders[id]?.status === 'open') this.orders[id].status = 'canceled'; }
  async order(m, id) { const o = this.orders[id]; return { status: o.status, price: o.fill ?? null, qty: o.qty, fee: o.fee ?? 0 }; }
  tick(p) {
    this.price = p;
    for (const o of Object.values(this.orders)) {
      if (o.status !== 'open' || (o.short ? p < o.stop : p > o.stop)) continue; // a short's stop is a buy-stop above the price
      Object.assign(o, { status: 'filled', fill: p, fee: o.qty * p * FEE });
      if (o.short) this.shorted -= o.qty; else this.base -= o.qty;
    }
  }
}

/** Run one price path through both; returns { paper, real } closing trades (null = still open). */
async function both(prices, plan, { stepMs = 60_000, tighten = null, short = false } = {}) {
  const asset = parseAsset('binance:BTC/USDT');
  const ex = new Exchange();
  let t = 1_000_000;
  const desk = new LiveDesk({ opts: { enabled: true, sandbox: false, maxOrder: 1e9, maxDailyLoss: 1e9, maxPositions: 5, cfd: short }, brokerFor: () => ex, now: () => t, venueFor: () => ({ liveCfd: true }) });
  desk.setVenueLive('binance', true);
  desk.setLive(asset, true);
  const paper = new PaperExecutor(1e6, { feePct: FEE, slippagePct: 0, logger: quiet });
  ex.tick(prices[0]);
  paper.open(asset.id, prices[0], { qty: 10, feePct: FEE, ...plan, time: t, short });
  if (short) await desk.short(asset, prices[0], { wantCost: 10 * prices[0], ...plan });
  else await desk.buy(asset, prices[0], { wantCost: 10 * prices[0], ...plan });
  let p = null;
  let r = null;
  for (let i = 1; i < prices.length; i++) {
    t += stepMs;
    const price = prices[i];
    if (tighten?.at === i) { paper.tightenStop(asset.id, tighten.stop); await desk.tightenStop(asset.id, tighten.stop); }
    if (!p) p = paper.markToMarket(asset.id, { timestamp: t, open: price, high: price, low: price, close: price });
    if (!r) {
      ex.tick(price);
      await desk.onPrice(asset.id, price, price, price);
      if (desk.positions[asset.id]) await desk.reconcile(); // finds a filled exchange stop
      if (!desk.positions[asset.id]) r = desk.trades.at(-1);
    }
  }
  return { paper: p, real: r };
}

const up = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / n);
const BASE = { stopLossPct: 0.05, takeProfitPct: 0, trailingStopPct: 0, takeProfitRunPct: 0 };
const CASES = [
  ['stop-loss', [100, 99, 97, 95.5, 94.9, 94], BASE, {}, 'stop-loss'],
  ['a gap below the stop', [100, 99, 90], BASE, {}, 'stop-loss'],
  ['take-profit', [100, 104, 109, 110.5, 111], { ...BASE, takeProfitPct: 0.1 }, {}, 'take-profit'],
  ['take-profit, let it run, then a drop', [100, 105, 110.5, 113, 115, 113.5, 112], { ...BASE, takeProfitPct: 0.1, takeProfitRunPct: 0.02 }, {}, 'take-profit-run'],
  ['trailing stop, 1 min prices', [100, ...up(100, 110, 20), 109, 107, 105, 104, 103], { ...BASE, trailingStopPct: 0.03 }, {}, 'trailing-stop'],
  ['trailing stop, 1 s prices', [100, ...up(100, 110, 60), 109.5, 108, 106.5, 106, 105], { ...BASE, trailingStopPct: 0.03 }, { stepMs: 1000 }, 'trailing-stop'],
  ['a signal tightens the stop', [100, 102, 103, 104, 102.5, 101.9], BASE, { tighten: { at: 3, stop: 102 } }, 'stop-loss'],
  ['tightened, then the trailing stop', [100, 102, 103, 104, ...up(104, 112, 10), 110, 108], { ...BASE, trailingStopPct: 0.03 }, { tighten: { at: 3, stop: 102 } }, 'trailing-stop'],
  ['take-profit run and trailing stop together', [100, ...up(100, 112, 12), 111, 109.6, 108], { ...BASE, takeProfitPct: 0.1, takeProfitRunPct: 0.02, trailingStopPct: 0.03 }, {}, 'take-profit-run'],
  ['the run level drops within 30 s', [100, 105, 110.5, 113, 115, 112.6, 112], { ...BASE, takeProfitPct: 0.1, takeProfitRunPct: 0.02 }, { stepMs: 1000 }, 'take-profit-run'],
  ['a jump past the take-profit, back under it', [100, 112, 109], { ...BASE, takeProfitPct: 0.1, takeProfitRunPct: 0.05 }, {}, 'take-profit-run'],
  // the exchange stop moves at most every 30 s and never above the price: the desk sells at paper's trailing level itself
  ['a fast spike and drop within 30 s, 1 s prices', [100, ...up(100, 110, 10), 108, 106.6, 106, 105], { ...BASE, trailingStopPct: 0.03 }, { stepMs: 1000 }, 'trailing-stop'],
  ['a fast spike, then a slow drift down', [100, ...up(100, 110, 10), 108, 106.6, 106, 105, ...Array(60).fill(105), ...up(105, 97, 16)], { ...BASE, trailingStopPct: 0.03 }, { stepMs: 1000 }, 'trailing-stop'],
];

for (const [name, prices, plan, opts, reason] of CASES) {
  test(`paper and real money close the same way: ${name}`, async () => {
    const { paper, real } = await both(prices, plan, opts);
    assert.ok(paper, 'paper closed');
    assert.ok(real, 'real money closed');
    assert.equal(paper.reason, reason);
    assert.equal(real.reason, paper.reason);
    assert.ok(Math.abs(real.price - paper.price) < 1e-9, `price paper ${paper.price} real ${real.price}`);
    assert.ok(Math.abs(real.pnl - paper.pnl) < 1e-6, `profit paper ${paper.pnl} real ${real.pnl}`);
  });
}

test('after a fast spike the real position is sold at the trailing level, not left on the lower exchange stop', async () => {
  const { real } = await both([100, ...up(100, 110, 10), 108, 106.6], { ...BASE, trailingStopPct: 0.03 }, { stepMs: 1000 });
  assert.equal(real.reason, 'trailing-stop');
  assert.ok(real.price > 106, `sold at ${real.price}`);
});

// the same cases for a short: the price path mirrored around the entry (100 + x becomes 100 - x)
const mirror = (prices) => prices.map((p) => 200 - p);
const mirrorTighten = (o) => (o.tighten ? { ...o, tighten: { ...o.tighten, stop: 200 - o.tighten.stop } } : o);
for (const [name, prices, plan, opts, reason] of CASES) {
  test(`paper and real money close a short the same way: ${name}`, async () => {
    const { paper, real } = await both(mirror(prices), plan, { ...mirrorTighten(opts), short: true });
    assert.ok(paper, 'paper closed');
    assert.ok(real, 'real money closed');
    assert.equal(paper.short, true);
    assert.equal(real.short, true);
    assert.equal(paper.reason, reason);
    assert.equal(real.reason, paper.reason);
    assert.ok(Math.abs(real.price - paper.price) < 1e-9, `price paper ${paper.price} real ${real.price}`);
    assert.ok(Math.abs(real.pnl - paper.pnl) < 1e-6, `profit paper ${paper.pnl} real ${real.pnl}`);
  });
}
