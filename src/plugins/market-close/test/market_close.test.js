import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { closeOf, inCloseWindow, forexWeeklyClose } from '../closeTime.js';
import { defaultsFromEnv, validate } from '../settings.js';
import register, { closeDue } from '../index.js';

const NY_STOCK = { type: 'stock', venue: 'alpaca', symbol: 'AAPL' };
const XETRA = { type: 'stock', venue: 'ibkr', symbol: 'SAP', exchange: 'IBIS', currency: 'EUR' };
const FX = { type: 'forex', symbol: 'EUR/USD' };
const BTC = { type: 'crypto', symbol: 'BTC/USDT' };
const quiet = { info() {}, warn() {}, error() {} };

test('close times: New York, its half days, Xetra, forex on Friday; crypto and closed markets never', () => {
  // Friday 2026-12-11, 15:55 New York (EST, UTC-5)
  const t = Date.UTC(2026, 11, 11, 20, 55);
  assert.deepEqual(inCloseWindow(NY_STOCK, t, 10), { closesAt: Date.UTC(2026, 11, 11, 21, 0), market: 'NYSE / Nasdaq', minutesLeft: 5 });
  assert.equal(inCloseWindow(NY_STOCK, t, 4), null); // 5 minutes left, window of 4
  assert.equal(inCloseWindow(BTC, t, 10), null);
  // day after Thanksgiving 2026: early close at 13:00 New York
  assert.equal(inCloseWindow(NY_STOCK, Date.UTC(2026, 10, 27, 17, 55), 10).closesAt, Date.UTC(2026, 10, 27, 18, 0));
  // Xetra closes at 17:30 Berlin (UTC+1 in December)
  assert.equal(inCloseWindow(XETRA, Date.UTC(2026, 11, 9, 16, 25), 10).market, 'Xetra');
  // markets already closed: nothing to do
  assert.equal(closeOf(NY_STOCK, Date.UTC(2026, 11, 12, 18, 0)), null); // Saturday
  assert.equal(closeOf(NY_STOCK, Date.UTC(2026, 11, 25, 18, 0)), null); // Christmas
  // forex: only Friday before 17:00 New York
  assert.equal(inCloseWindow(FX, Date.UTC(2026, 11, 11, 21, 55), 10).minutesLeft, 5);
  assert.equal(forexWeeklyClose(Date.UTC(2026, 11, 10, 21, 55)), null); // Thursday
  assert.equal(forexWeeklyClose(Date.UTC(2026, 11, 11, 22, 5)), null); // Friday after the close
  // summer time: New York is UTC-4 in July
  assert.equal(inCloseWindow(NY_STOCK, Date.UTC(2026, 6, 10, 19, 52), 10).closesAt, Date.UTC(2026, 6, 10, 20, 0));
});

test('settings: on by default with 10 minutes; .env and the dashboard can change them, bad values are refused', () => {
  assert.deepEqual(defaultsFromEnv({}), { on: true, minutes: 10 });
  assert.deepEqual(defaultsFromEnv({ MARKET_CLOSE_EXIT: 'false', MARKET_CLOSE_MINUTES: '15' }), { on: false, minutes: 15 });
  assert.deepEqual(defaultsFromEnv({ MARKET_CLOSE_MINUTES: '500' }), { on: true, minutes: 10 });
  assert.deepEqual(validate({ minutes: 5 }, { on: true, minutes: 10 }), { on: true, minutes: 5 });
  assert.throws(() => validate({ on: 'yes' }, { on: true, minutes: 10 }), /true or false/);
  assert.throws(() => validate({ minutes: 0 }, { on: true, minutes: 10 }), /1 to 120/);
  assert.throws(() => validate({ minutes: 2.5 }, { on: true, minutes: 10 }), /whole number/);
});

/** A fake trader handle with paper positions. */
function fakeTrader(positions, running = true) {
  const closed = [];
  return {
    closed,
    running: () => running,
    paperPositions: () => positions,
    closePaper: (id, reason) => { closed.push([id, reason]); return { symbol: id, reason }; },
  };
}

test('closeDue sells only the paper positions whose market closes soon, only while running and switched on', () => {
  const t = Date.UTC(2026, 11, 11, 20, 55); // Friday, 5 min before New York closes
  const positions = [{ id: 'alpaca:AAPL', asset: NY_STOCK }, { id: 'binance:BTC/USDT', asset: BTC }, { id: 'ibkr:SAP@IBIS', asset: XETRA }];
  const tr = fakeTrader(positions);
  assert.equal(closeDue(tr, { on: true, minutes: 10 }, t, quiet).length, 1);
  assert.deepEqual(tr.closed, [['alpaca:AAPL', 'market-close']]);
  const off = fakeTrader(positions);
  closeDue(off, { on: false, minutes: 10 }, t, quiet);
  assert.deepEqual(off.closed, []);
  const stopped = fakeTrader(positions, false);
  closeDue(stopped, { on: true, minutes: 10 }, t, quiet);
  assert.deepEqual(stopped.closed, []);
  const early = fakeTrader(positions);
  closeDue(early, { on: true, minutes: 10 }, t - 60 * 60_000, quiet); // an hour earlier
  assert.deepEqual(early.closed, []);
});

test('register: the entry check blocks paper buys in the last minutes, never real-money buys or backtests', () => {
  const got = {};
  register({
    logger: quiet,
    setting: (section, s) => { got.section = section; got.defaults = s.defaults; return () => ({ on: true, minutes: 10 }); },
    beforeEntry: (fn, opts) => { got.check = fn; got.order = opts.order; },
    onTrader: (fn) => { got.onTrader = fn; },
  });
  assert.equal(got.section, 'marketClose');
  const t = Date.UTC(2026, 11, 11, 20, 55);
  assert.deepEqual(got.check({ asset: NY_STOCK, time: t, realMoney: false }), { allow: false, reasons: ['NYSE / Nasdaq closes in 5 min'] });
  assert.equal(got.check({ asset: NY_STOCK, time: t, realMoney: true }), undefined);
  assert.equal(got.check({ asset: NY_STOCK, time: t, backtest: true }), undefined);
  assert.equal(got.check({ asset: BTC, time: t }), undefined);
  assert.equal(got.check({ asset: NY_STOCK, time: t - 60 * 60_000 }), undefined);
  const stop = got.onTrader(fakeTrader([]));
  assert.equal(typeof stop, 'function');
  stop();
});

test('with the real loader and trader: a buy before the close is blocked and the position is sold with reason market-close', async (tc) => {
  process.env.DEMO = 'true';
  const { loadPlugins } = await import('../../../core/plugins/loader.js');
  const { registerSettingsSection, getSettings } = await import('../../../settings.js');
  const { default: Trader } = await import('../../../trader.js');
  const { parseAssets } = await import('../../../assets.js');
  const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
  const { registry, loaded } = await loadPlugins({ dir, choicesFile: null, env: { PLUGINS_ENABLED: 'market-close' }, logger: quiet, config: {}, registerVenue() {}, addStrategy() {} });
  assert.ok(loaded.includes('market-close'));
  for (const s of registry.settings) { try { registerSettingsSection(s.section, s); } catch { /* registered by an earlier test run */ } }
  assert.deepEqual(getSettings().marketClose, { on: true, minutes: 10 });

  const t = new Trader({ assets: parseAssets(['alpaca:AAPL']), demo: true, plugins: registry });
  t.shutdown(); // stops the plugin's timer; the test calls the check itself
  const id = 'alpaca:AAPL';
  t.state[id].lastPrice = 200;
  // a buy waiting for approval, approved 5 minutes before New York closes: refused by the plugin
  tc.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 11, 20, 55) });
  t.pending.set('1', { id: '1', symbol: id, side: 'buy', price: 200, createdAt: Date.now(), expiresAt: Date.now() + 60_000 });
  assert.throws(() => t.approve('1'), /Blocked: NYSE \/ Nasdaq closes in 5 min/);
  tc.mock.timers.reset();

  t.executor.open(id, 200, { qty: 1, stopLossPct: 0.5 });
  const trade = t.closePaper(id, 'market-close');
  assert.equal(trade.reason, 'market-close');
  assert.ok(!t.executor.getPosition(id));
  assert.throws(() => t.closePaper(id, 'Bad Reason'), /short lowercase word/);
  assert.equal(t.closePaper(id, 'market-close'), null); // nothing open any more
});
