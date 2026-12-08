// stop-display plugin: the switches, the Telegram /info line, and that the stop it shows is the one the
// paper executor really sells at.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-stop-display-${process.pid}.json`);

const { defaults, validate, restore } = await import('../settings.js');
const { infoLine } = await import('../info.js');
const { activeStop } = await import('../../../risk/stops.js');
const { activeStop: clientActiveStop, stopSteps } = await import('../../../../client/src/stops.js');
const { default: PaperExecutor } = await import('../../../executor/paper.js');
const { handleCommand } = await import('../../notify-telegram/telegramCommands.js');
const { traderHandle } = await import('../../../core/traderHandle.js');
const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');
const { startPlugins } = await import('../../../core/plugins/boot.js');
const { registry: plugins } = await startPlugins();
const { updateSettings } = await import('../../../settings.js');

const BTC = 'binance:BTC/USDT';
const candle = (o, h, l, c, t) => ({ open: o, high: h, low: l, close: c, timestamp: t });

test('settings: all three on by default, only true/false for chart, table and telegram, lenient restore', () => {
  assert.deepEqual(defaults(), { chart: true, table: true, telegram: true });
  assert.deepEqual(validate({ chart: false }, defaults()), { chart: false, table: true, telegram: true });
  assert.throws(() => validate({ chart: 'no' }, defaults()), /must be true or false/);
  assert.throws(() => validate({ colour: true }, defaults()), /is not a setting/);
  assert.throws(() => validate(null, defaults()), /must be an object/);
  assert.deepEqual(restore({ chart: false, table: 'x', other: 1 }), { chart: false, table: true, telegram: true });
  assert.deepEqual(restore(undefined), defaults());
});

test('the stop shown is the price where the paper executor really sells (trailing stop and run level)', () => {
  const ex = new PaperExecutor(10_000);
  ex.open(BTC, 100, { qty: 1, stopLossPct: 0.05, trailingStopPct: 0.06, takeProfitPct: 0.2, takeProfitRunPct: 0.05 }); // trailing starts below the fixed stop
  assert.equal(activeStop(ex.positions[BTC]).kind, 'stop-loss');
  ex.markToMarket(BTC, candle(100, 110, 100, 109, 1)); // new high 110: trailing stop 103.4, above the fixed 95
  const s = activeStop(ex.positions[BTC]);
  assert.equal(s.kind, 'trailing-stop');
  assert.ok(Math.abs(s.price - 110 * 0.94) < 1e-9);
  assert.deepEqual(clientActiveStop(ex.positions[BTC]), s, 'the dashboard uses the same rule');
  const trade = ex.markToMarket(BTC, candle(108, 108, 100, 101, 2)); // falls through it
  assert.equal(trade.reason, 'trailing-stop');
  assert.ok(Math.abs(trade.price - s.price) / s.price < 0.01, 'sold at the shown stop (plus slippage)');

  const run = { entry: 100, stop: 95, takeProfit: 120, takeProfitRunPct: 0.05, runHigh: 130, trailingStopPct: 0, highest: 130 };
  assert.deepEqual(activeStop(run), { price: 130 * 0.95, kind: 'take-profit-run' });
  assert.deepEqual(activeStop({ ...run, runHigh: 121 }), { price: 120, kind: 'take-profit-run' }, 'never below the take-profit');
  assert.equal(activeStop({ entry: 100 }), null);
});

test('chart steps: start at the buy, only go up, end at the stop the bot uses now', () => {
  const p = { entry: 100, stop: 95, trailingStopPct: 0.1, highest: 125, openedAt: 2 };
  const pts = [1, 2, 3, 4, 5].map((time, i) => ({ time, price: [90, 100, 120, 110, 118][i] }));
  const steps = stopSteps(pts, p);
  assert.equal(steps[0], null, 'nothing before the buy');
  assert.equal(steps[1], 95);
  assert.equal(steps[2], 108);
  assert.equal(steps[3], 108, 'a lower close does not lower it');
  assert.equal(steps[4], 125 * 0.9, 'the last point is the real stop (from the real high)');
});

test('Telegram /info: "Sells now at" when the stop moved, only while its switch is on', async () => {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins });
  t.executor.open(BTC, 100, { qty: 1, stopLossPct: 0.05, trailingStopPct: 0.03 });
  t.executor.positions[BTC].highest = 120;
  const ctx = { handle: traderHandle(t), infoLines: plugins.chatInfo };
  try {
    let text = await handleCommand('/info BTC', ctx.handle, ctx);
    assert.match(text, /Sells now at 116\.4.* \(the trailing stop, raised from 95\.0/);
    updateSettings({ stopDisplay: { telegram: false } });
    text = await handleCommand('/info BTC', ctx.handle, ctx);
    assert.doesNotMatch(text, /Sells now at/);
  } finally {
    updateSettings({ stopDisplay: { telegram: true } });
  }
  assert.equal(infoLine({ symbol: BTC, stop: 95 }, { price: 95, kind: 'stop-loss' }), null, '/info already shows the plain stop-loss');
  assert.equal(infoLine({ symbol: BTC }, null), null);
});

test('Telegram /info: a failing plugin line is skipped, the others and the answer stay', async () => {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins });
  t.executor.open(BTC, 100, { qty: 1, stopLossPct: 0.05 });
  const handle = traderHandle(t);
  const seen = [];
  const infoLines = [
    { plugin: 'bad', fn: () => { throw new Error('boom'); } },
    { plugin: 'good', fn: (p) => { seen.push(p); p.entry = 1; return 'Extra line'; } },
    { plugin: 'quiet', fn: () => null },
  ];
  const text = await handleCommand('/info BTC', handle, { handle, infoLines });
  assert.match(text, /Extra line/);
  assert.match(text, /Close it with \/stop/);
  assert.notEqual(t.executor.positions[BTC].entry, 1, 'plugins get a copy of the position');
  assert.equal(seen.length, 1);
});
