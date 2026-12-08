import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-email-${process.pid}.json`);

const { EmailNotifier } = await import('../email.js');
const { updateSettings, snapshotSettings, restoreSettings, getSettings, setStrategyOverride } = await import('../../../settings.js');
const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');
// the email settings section belongs to this plugin: load the plugins as the server does
const { startPlugins } = await import('../../../core/plugins/boot.js');
await startPlugins();

const OPTS = { host: 'smtp.gmail.com', port: 465, user: 'me@example.com', pass: 'app-pass', from: 'me@example.com', to: 'me@example.com', maxPerHour: 2, batchMs: 5, dashboardUrl: '' };

function fakeTransport({ fail } = {}) {
  const sent = [];
  return { sent, sendMail: async (m) => { if (fail) throw new Error(fail); sent.push(m); return { messageId: String(sent.length) }; } };
}

test('settings: email on/off and events are validated, saved and restored', () => {
  const before = snapshotSettings();
  updateSettings({ email: { on: false, events: ['trade', 'signal'] } });
  assert.deepEqual(getSettings().email, { on: false, events: ['signal', 'trade'], daily: true });
  assert.throws(() => updateSettings({ email: { events: ['spam'] } }), /email.events/);
  const snap = snapshotSettings();
  updateSettings({ email: { on: true, events: ['approval'] } });
  restoreSettings(snap);
  assert.deepEqual(getSettings().email, { on: false, events: ['signal', 'trade'], daily: true });
  restoreSettings(before);
  updateSettings({ email: { on: true, events: ['signal', 'approval', 'trade'] } });
});

test('notifier: nothing without SMTP settings, respects on/off and the chosen events', async () => {
  const tr = fakeTransport();
  const off = new EmailNotifier({ opts: { ...OPTS, pass: '' }, transport: tr, demo: false });
  assert.equal(off.configured, false);
  assert.equal(off.notify('trade', { short: 'x', line: 'x' }), false);
  await assert.rejects(() => off.sendTest(), /not set up/);

  const n = new EmailNotifier({ opts: OPTS, transport: tr, demo: false });
  updateSettings({ email: { on: true, events: ['trade'] } });
  assert.equal(n.notify('signal', { short: 'x', line: 'x' }), false);
  assert.equal(n.notify('trade', { short: 'x', line: 'x' }), true);
  updateSettings({ email: { on: false } });
  assert.equal(n.notify('trade', { short: 'x', line: 'x' }), false);
  updateSettings({ email: { on: true, events: ['signal', 'approval', 'trade'] } });
  n.stop();
});

test('notifier: batches close events into one email and caps emails per hour', async () => {
  let now = 1_000_000;
  const tr = fakeTransport();
  const n = new EmailNotifier({ opts: OPTS, transport: tr, now: () => now, demo: false });
  n.notify('trade', { short: 'Bought BTC/USDT', line: 'Bought 0.1 BTC/USDT' });
  n.notify('trade', { short: 'Bought ETH/USDT', line: 'Bought 1 ETH/USDT' });
  n.stop();
  assert.equal(await n.flush(), '[Bot] 2 alerts: Bought BTC/USDT, Bought ETH/USDT');
  assert.equal(tr.sent.length, 1);
  assert.match(tr.sent[0].text, /Bought 0\.1 BTC\/USDT\n.*Bought 1 ETH\/USDT/);
  assert.equal(tr.sent[0].to, 'me@example.com');

  n.notify('signal', { short: 'BUY signal SOL/USD', line: 'one' }); n.stop();
  assert.equal(await n.flush(), '[Bot] BUY signal SOL/USD');
  n.notify('signal', { short: 'third', line: 'three' }); n.stop();
  assert.equal(await n.flush(), null); // limit of 2 per hour
  assert.equal(tr.sent.length, 2);
  now += 3_600_001;
  n.notify('signal', { short: 'later', line: 'four' }); n.stop();
  assert.equal(await n.flush(), '[Bot] later');
  assert.match(tr.sent[2].text, /1 earlier alert\(s\) were not sent/);
  assert.equal(n.status().sentLastHour, 1);
});

test('notifier: a failed send is logged and shown, never thrown; the test email explains Gmail logins', async () => {
  const n = new EmailNotifier({ opts: OPTS, transport: fakeTransport({ fail: '535-5.7.8 Username and Password not accepted' }), demo: false });
  n.notify('trade', { short: 'x', line: 'x' }); n.stop();
  assert.equal(await n.flush(), null);
  assert.match(n.status().lastError.message, /535/);
  await assert.rejects(() => n.sendTest(), /app password/);
});

test('trader: emails approval requests, alerts-only signals and every trade, not old trades', () => {
  const tr = fakeTransport();
  const notifier = new EmailNotifier({ opts: { ...OPTS, maxPerHour: 100, batchMs: 60_000 }, transport: tr, demo: true });
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, notifier });
  const id = 'binance:BTC/USDT';
  t.executor.trades.push({ side: 'buy', symbol: id, price: 1, qty: 1, time: 0 }); // pushed after start-up: counts as new
  const old = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, notifier: new EmailNotifier({ opts: OPTS, transport: fakeTransport(), demo: true }), executor: t.executor });
  assert.ok(old.seenTrades.has(t.executor.trades[0]), 'trades present at start-up are never emailed');
  t.executor.trades.length = 0;
  setStrategyOverride(id, 'breakout'); // buys a close above the 20-candle high: easy to trigger
  const ts0 = Date.now() - 100 * 300_000;
  let k = 0;
  const candle = (close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low: close, close });
  for (let i = 0; i < 30; i++) t.handleCandle(id, candle(100), { quiet: true });

  updateSettings({ behavior: 'signals' });
  t.handleCandle(id, candle(110));
  assert.deepEqual(notifier.queue.map(q => q.event), ['signal']);
  assert.match(notifier.queue[0].line, /Buy signal for BTC\/USDT \(binance\) at 110\.00 \$, breakout\. Alerts only/);

  updateSettings({ behavior: 'approve' });
  t.handleCandle(id, candle(120));
  assert.equal(notifier.queue[1].event, 'approval');
  assert.match(notifier.queue[1].short, /Approve BUY BTC\/USDT\?/);
  const [pid] = t.pending.keys();
  t.approve(pid); // paper buy -> trade email
  assert.equal(notifier.queue[2].event, 'trade');
  assert.match(notifier.queue[2].line, /^Bought .* BTC\/USDT at 120\.\d+ \$ \(binance, paper\)\.$/);

  t.executor.close(id, 90, 'stop-loss');
  t.handleCandle(id, candle(90), { quiet: true });
  assert.equal(notifier.queue.length, 4);
  assert.match(notifier.queue[3].line, /Sold .* BTC\/USDT at .*: stop-loss, profit -/);
  assert.equal(t.getStatus(id).email.configured, true);

  updateSettings({ email: { events: ['signal'] } });
  t.executor.open(id, 90, { qty: 0.01, stopLossPct: 0.02 });
  t.handleCandle(id, candle(91), { quiet: true });
  assert.equal(notifier.queue.length, 4, 'trade emails switched off');
  updateSettings({ email: { events: ['signal', 'approval', 'trade'] }, behavior: 'approve' });
  setStrategyOverride(id, null);
  notifier.stop();
});

test('every email ends with the latest account value, the test email too', async () => {
  const tr = fakeTransport();
  const notifier = new EmailNotifier({ opts: { ...OPTS, maxPerHour: 100, batchMs: 60_000 }, transport: tr, demo: false });
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, notifier });
  const id = 'binance:BTC/USDT';
  t.executor.open(id, 100, { qty: 10, stopLossPct: 0.5 });
  t.executor.close(id, 90, 'stop-loss');
  t.handleCandle(id, { timestamp: Date.now() - 300_000, open: 90, high: 90, low: 90, close: 90 }, { quiet: true });
  notifier.stop();
  await notifier.flush();
  const usd = (v) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const body = tr.sent[0].text;
  const footer = body.split('\n\n').find((l) => l.startsWith('Account value'));
  assert.ok(footer, body);
  assert.ok(footer.startsWith(`Account value ${usd(t.executor.getEquity())} $ (-`), footer); // lost money: minus sign
  assert.ok(body.indexOf('Account value') < body.indexOf('Sent by crypto-stock-bot'), 'before the sign-off');
  await notifier.sendTest();
  assert.ok(tr.sent[1].text.includes('the Plugins tab, notify-email settings.\n\nAccount value '), tr.sent[1].text);
});
