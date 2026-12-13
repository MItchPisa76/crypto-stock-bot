import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-daily-${process.pid}.json`);

const { startOfDay, dayKey, zonedParts, buildDailySummary, DailySummary } = await import('../daily.js');
const { updateSettings, getSettings, snapshotSettings, restoreSettings } = await import('../../../settings.js');
const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');
const { traderHandle } = await import('../../../core/traderHandle.js');
// the daily settings, the email settings and the email channel come from plugins: load them as the server does
const { startPlugins } = await import('../../../core/plugins/boot.js');
const { registry: plugins } = await startPlugins();

const HOUR = 3_600_000;

test('time zones: local midnight and day keys, also across a daylight-saving change', () => {
  const t = Date.UTC(2026, 11, 6, 22, 30); // 23:30 in Rome (winter, UTC+1)
  assert.equal(dayKey(t, 'Europe/Rome'), '2026-12-06');
  assert.equal(startOfDay(t, 'Europe/Rome'), Date.UTC(2026, 11, 5, 23, 0));
  assert.equal(dayKey(Date.UTC(2026, 11, 6, 23, 30), 'Europe/Rome'), '2026-12-07'); // already tomorrow in Rome
  assert.equal(startOfDay(Date.UTC(2026, 6, 1, 12), 'Europe/Rome'), Date.UTC(2026, 5, 30, 22, 0)); // summer, UTC+2
  assert.equal(startOfDay(Date.UTC(2026, 2, 29, 12), 'Europe/Rome'), Date.UTC(2026, 2, 28, 23, 0)); // the day clocks go forward
  assert.equal(startOfDay(Date.UTC(2026, 11, 6, 3), 'America/New_York'), Date.UTC(2026, 11, 5, 5, 0));
  assert.deepEqual(zonedParts(t, 'UTC'), { y: 2026, m: 12, d: 6, hh: 22, mm: 30, ss: 0 });
});

test('settings: daily switch per channel and the time are validated, saved and restored', () => {
  const before = snapshotSettings();
  updateSettings({ email: { daily: false }, daily: { time: '21:30' } });
  assert.equal(getSettings().email.daily, false);
  assert.equal(getSettings().daily.time, '21:30');
  assert.throws(() => updateSettings({ daily: { time: '24:00' } }), /HH:MM/);
  assert.throws(() => updateSettings({ daily: { time: '9:5' } }), /HH:MM/);
  const snap = snapshotSettings();
  updateSettings({ email: { daily: true }, daily: { time: '23:55' } });
  restoreSettings(snap);
  assert.equal(getSettings().email.daily, false);
  assert.equal(getSettings().daily.time, '21:30');
  restoreSettings(before);
  updateSettings({ email: { daily: true }, telegram: { daily: true }, daily: { time: '23:55' } });
});

function dayTrader() {
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT', 'kraken:SOL/USD']), demo: true, plugins });
  const now = Date.UTC(2026, 11, 6, 22, 0); // 23:00 in Rome
  const from = startOfDay(now, 'Europe/Rome');
  t.history.record(10_000, from - HOUR); // yesterday evening
  t.history.record(9_950, from + HOUR);
  t.history.record(10_080, from + 5 * HOUR);
  const ex = t.executor;
  // yesterday's trade must not count
  ex.trades.push({ side: 'sell', symbol: 'binance:BTC/USDT', price: 1, qty: 1, pnl: -500, reason: 'stop-loss', fee: 1, at: from - 10 * HOUR });
  ex.open('binance:BTC/USDT', 100, { qty: 10, stopLossPct: 0.05 }); ex.trades.at(-1).at = from + 2 * HOUR;
  ex.close('binance:BTC/USDT', 110, 'take-profit'); ex.trades.at(-1).at = from + 3 * HOUR;
  ex.open('kraken:SOL/USD', 50, { qty: 4, stopLossPct: 0.1 }); ex.trades.at(-1).at = from + 4 * HOUR;
  ex.close('kraken:SOL/USD', 45, 'stop-loss'); ex.trades.at(-1).at = from + 4.5 * HOUR;
  ex.open('binance:BTC/USDT', 200, { qty: 1, stopLossPct: 0.05 }); ex.trades.at(-1).at = from + 6 * HOUR;
  ex.lastPrices['binance:BTC/USDT'] = 210;
  return { t, now };
}

test('summary text: day change from the last value before midnight, today\'s trades only, open positions', () => {
  const { t, now } = dayTrader();
  const { day, title, lines } = buildDailySummary(traderHandle(t), { now, tz: 'Europe/Rome' });
  const text = lines.join('\n');
  assert.equal(day, '2026-12-06');
  assert.ok(title.startsWith('[Bot demo] Daily summary Dec 6: '), title);
  assert.ok(text.startsWith('Daily summary for Sun, Dec 6, 2026 (Europe/Rome)'), text);
  assert.ok(text.includes(', from 10,000.00 $'), text); // start of the day = last value before midnight
  assert.ok(text.includes('Trades today: 5 (3 buys, 2 sells)'), text); // yesterday's sell not counted
  assert.ok(text.includes('Closed: 2, won 1, lost 1.'), text);
  assert.match(text, /Best: BTC\/USDT \+[\d.,]+ \$ \(take-profit\)\. Worst: SOL\/USD -[\d.,]+ \$ \(stop-loss\)/);
  assert.ok(text.includes('Open positions (1), cash '), text);
  assert.match(text, /- BTC\/USDT: bought at 200\.\d\d \$, now 210\.00 \$, \+[\d.]+ \$ \(\+4\.\d\d%\), stop [\d.]+ \$/);
  assert.ok(text.includes("Today's range: low 9,950.00 $"), text);
  assert.ok(text.includes('\n\nBot: stopped, '), text);
});

function fakeChannel(name, { configured = true, fail = null } = {}) {
  const sent = [];
  return {
    channel: name, label: name, configured, sent,
    prefs: () => getSettings()[name],
    sendNow: async (title, lines) => { if (fail) throw new Error(fail); sent.push({ title, text: lines.join('\n') }); },
  };
}

test('schedule: sends once at the set time, to channels with the daily summary on, never twice a day', async () => {
  updateSettings({ email: { on: true, daily: true }, telegram: { on: true, daily: false }, daily: { time: '23:55' } });
  const { t } = dayTrader();
  const email = fakeChannel('email');
  const telegram = fakeChannel('telegram');
  let now = Date.UTC(2026, 11, 6, 22, 50); // 23:50 in Rome
  const d = new DailySummary({ trader: traderHandle(t), channels: [email, telegram], tz: 'Europe/Rome', now: () => now });
  assert.equal(await d.tick(), null, 'too early');
  now = Date.UTC(2026, 11, 6, 22, 55); // 23:55
  assert.deepEqual(await d.tick(), ['email']);
  assert.equal(telegram.sent.length, 0, 'daily summary off for Telegram');
  now += 60_000;
  assert.equal(await d.tick(), null, 'already sent today');
  assert.equal(email.sent.length, 1);
  assert.equal(d.status().lastDay, '2026-12-06');

  now = Date.UTC(2026, 11, 7, 8, 0); // next morning: yesterday's missed summary is not sent late
  assert.equal(await d.tick(), null);
  now = Date.UTC(2026, 11, 7, 22, 56);
  updateSettings({ telegram: { daily: true } });
  assert.deepEqual(await d.tick(), ['email', 'telegram']);

  const broken = new DailySummary({ trader: traderHandle(t), channels: [fakeChannel('email', { fail: 'smtp down' })], tz: 'Europe/Rome', now: () => now });
  await assert.rejects(() => broken.send(), /smtp down/);
  assert.match(broken.status().lastError.message, /smtp down/);
  updateSettings({ email: { daily: false }, telegram: { daily: false } });
  await assert.rejects(() => d.send(), /Turn on the daily summary/);
  updateSettings({ email: { daily: true }, telegram: { daily: true } });
});

test('the last sent day is saved with the state, so a restart does not send it again', () => {
  const stateFile = path.join(os.tmpdir(), `state-daily-${process.pid}.json`);
  // the plugin keeps the day through api.saved, under the same key of data/state.json as before
  const day = plugins.saved.find(v => v.key === 'dailySummaryDay');
  const a = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, persist: true, stateFile, plugins });
  day.set('2026-12-06');
  a.save();
  assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).dailySummaryDay, '2026-12-06');
  day.set(null); // forget it, so only the restart can bring it back
  const b = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, persist: true, stateFile, plugins });
  assert.equal(day.get(), '2026-12-06');
  assert.equal(b.getStatus().daily.lastDay, '2026-12-06');
  for (const f of [stateFile, stateFile.replace('.json', '.history.json')]) fs.rmSync(f, { force: true });
});

test('summary text: closed trades with trade profit, buy and sell fees and net profit; open positions net if sold now', () => {
  const { t, now } = dayTrader();
  const text = buildDailySummary(traderHandle(t), { now, tz: 'Europe/Rome' }).lines.join('\n');
  const num = (s) => Number(s.replace(/[,$\s+]/g, '').replace('−', '-'));
  const m = /Trade profit ([+−-]?[\d.,]+) \$, fees ([\d.,]+) \$ \(buy ([\d.,]+) \$, sell ([\d.,]+) \$\), net profit ([+−-]?[\d.,]+) \$/.exec(text);
  assert.ok(m, text);
  const [gross, fees, buy, sell, net] = m.slice(1).map(num);
  // today's closed trades: BTC bought at 100 sold at 110 (x10), SOL bought at 50 sold at 45 (x4); their own buys' fees
  const ex = t.executor;
  const sells = ex.trades.filter((x) => x.side === 'sell' && x.at >= now - 20 * HOUR);
  const buys = ex.trades.filter((x) => x.side === 'buy').slice(0, 2); // the BTC and SOL buys before those sells
  const round = (v) => Math.round(v * 100) / 100;
  assert.equal(sell, round(sells.reduce((s, x) => s + x.fee, 0)));
  assert.equal(buy, round(buys.reduce((s, x) => s + x.fee, 0)));
  assert.equal(fees, round(buy + sell));
  assert.equal(net, round(sells.reduce((s, x) => s + x.pnl, 0)), 'net = the saved pnl (already after fees)');
  assert.ok(Math.abs(gross - (net + fees)) <= 0.011, 'trade profit = net + fees');
  assert.ok(text.includes('Closed: 2, won 1, lost 1. Trade profit'), 'on the same line as before');
  // the open BTC bought near 200 (with slippage), now 210 (x1): its gain, minus its buy fee and about the same rate to sell
  const pos = ex.positions['binance:BTC/USDT'];
  const expected = (210 - pos.entry) * pos.qty - pos.entryFee - pos.entryFee * (210 / pos.entry);
  const open = /stop [\d.]+ \$, net ([+−-][\d.,]+) \$ if sold now/.exec(text);
  assert.ok(open, text);
  assert.equal(num(open[1]), round(expected));
});

test('summary text: real money\'s day is named as net profit after fees', () => {
  const { t, now } = dayTrader();
  const h = traderHandle(t);
  const text = buildDailySummary({ ...h, realMoneySummary: () => ({ assets: ['binance:ETH/USDT'], sandbox: false, todayRealized: -3.5, open: 1 }) }, { now, tz: 'Europe/Rome' }).lines.join('\n');
  assert.match(text, /Real money today: net profit −?-?3\.50 \$ \(after fees\), 1 open, on ETH\/USDT/);
});
