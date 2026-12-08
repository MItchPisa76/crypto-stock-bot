import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-tg-${process.pid}.json`);

const { TelegramNotifier } = await import('../telegram.js');
const { updateSettings, snapshotSettings, restoreSettings, getSettings } = await import('../../../settings.js');
// the telegram settings section comes from the notify-telegram plugin: load the plugins as the server does
const { startPlugins } = await import('../../../core/plugins/boot.js');
const { registry: plugins } = await startPlugins();
const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');

const OPTS = { token: '123:SECRET', chatId: '', apiBase: 'https://tg.test', maxPerHour: 60, batchMs: 5, dashboardUrl: '' };

/** Fake Telegram Bot API: records calls, answers getUpdates with `updates`. */
function fakeTelegram({ updates = [], status = 200, description } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop();
    const body = JSON.parse(init.body);
    calls.push({ url, method, body });
    const ok = status === 200;
    const result = method === 'getUpdates' ? updates : { message_id: calls.length };
    return { ok, status, json: async () => (ok ? { ok: true, result } : { ok: false, description }) };
  };
  return { calls, fetchImpl };
}

const reset = () => updateSettings({ telegram: { on: true, events: ['signal', 'approval', 'trade'], chatId: null } });

test('settings: telegram on/off, events and chat are validated, saved and restored', () => {
  reset();
  updateSettings({ telegram: { on: false, events: ['trade'], chatId: '-100123', daily: true } });
  assert.deepEqual(getSettings().telegram, { on: false, events: ['trade'], chatId: '-100123', daily: true, moves: { on: true, mode: 'gainLoss', lossPct: 0.001, gainPct: 0.001 } });
  assert.throws(() => updateSettings({ telegram: { chatId: 'https://evil' } }), /chat number/);
  assert.throws(() => updateSettings({ telegram: { events: ['x'] } }), /telegram.events/);
  const snap = snapshotSettings();
  reset();
  restoreSettings(snap);
  assert.deepEqual(getSettings().telegram, { on: false, events: ['trade'], chatId: '-100123', daily: true, moves: { on: true, mode: 'gainLoss', lossPct: 0.001, gainPct: 0.001 } });
  reset();
});

test('connect: finds the latest chat that messaged the bot, saves it and confirms in Telegram', async () => {
  reset();
  const none = new TelegramNotifier({ opts: OPTS, fetchImpl: fakeTelegram().fetchImpl, demo: false });
  assert.equal(none.configured, false);
  await assert.rejects(() => none.connect(), /send it any message/);
  await assert.rejects(() => none.sendTest(), /Press Connect/);

  const tg = fakeTelegram({ updates: [
    { update_id: 1, message: { chat: { id: 111, first_name: 'Old' } } },
    { update_id: 2, message: { chat: { id: 222, first_name: 'Mitch', last_name: 'P' } } },
  ] });
  const n = new TelegramNotifier({ opts: OPTS, fetchImpl: tg.fetchImpl, demo: false });
  assert.deepEqual(await n.connect(), { chatId: '222', name: 'Mitch P' });
  assert.equal(getSettings().telegram.chatId, '222');
  assert.equal(n.configured, true);
  assert.equal(tg.calls[1].method, 'sendMessage');
  assert.equal(tg.calls[1].body.chat_id, '222');
  assert.equal(tg.calls[0].url, 'https://tg.test/bot123:SECRET/getUpdates');

  const fixed = new TelegramNotifier({ opts: { ...OPTS, chatId: '999' }, fetchImpl: tg.fetchImpl, demo: false });
  assert.equal(fixed.chatId, '999'); // TELEGRAM_CHAT_ID wins
  await assert.rejects(() => fixed.connect(), /TELEGRAM_CHAT_ID is set/);
  await assert.rejects(() => new TelegramNotifier({ opts: { ...OPTS, token: '' } }).connect(), /TELEGRAM_BOT_TOKEN/);
  reset();
});

test('alerts: batched into one message, respect events, errors are readable and never thrown', async () => {
  reset();
  updateSettings({ telegram: { chatId: '222' } });
  const tg = fakeTelegram();
  const n = new TelegramNotifier({ opts: OPTS, fetchImpl: tg.fetchImpl, demo: false });
  n.notify('trade', { short: 'Bought BTC/USDT', line: 'Bought 0.1 BTC/USDT at 87,000' });
  n.notify('approval', { short: 'Approve SELL ETH/USDT?', line: 'Sell ETH/USDT is waiting' });
  n.stop();
  assert.equal(await n.flush(), '[Bot] 2 alerts: Bought BTC/USDT, Approve SELL ETH/USDT?');
  assert.match(tg.calls[0].body.text, /^\[Bot\] 2 alerts.*\n\n.*Bought 0\.1 BTC\/USDT at 87,000\n.*Sell ETH\/USDT is waiting/);

  updateSettings({ telegram: { events: ['trade'] } });
  assert.equal(n.notify('signal', { short: 's', line: 's' }), false);
  updateSettings({ telegram: { on: false } });
  assert.equal(n.notify('trade', { short: 't', line: 't' }), false);

  updateSettings({ telegram: { on: true } });
  const bad = new TelegramNotifier({ opts: OPTS, fetchImpl: fakeTelegram({ status: 401, description: 'Unauthorized' }).fetchImpl, demo: false });
  bad.notify('trade', { short: 't', line: 't' }); bad.stop();
  assert.equal(await bad.flush(), null);
  assert.match(bad.status().lastError.message, /refused the bot token/);
  assert.doesNotMatch(bad.status().lastError.message, /SECRET/);
  const blocked = new TelegramNotifier({ opts: OPTS, fetchImpl: fakeTelegram({ status: 400, description: 'Bad Request: chat not found' }).fetchImpl, demo: false });
  await assert.rejects(() => blocked.sendTest(), /press Start/);
  const offline = new TelegramNotifier({ opts: OPTS, fetchImpl: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); }, demo: false });
  await assert.rejects(() => offline.sendTest(), /not reachable \(ENOTFOUND\)/);
  reset();
});

test('trader: the same alerts go to Telegram and email', () => {
  reset();
  updateSettings({ telegram: { chatId: '222' } });
  const tg = fakeTelegram();
  // the plugin's own notifier, with the fake transport: the trader and the status both use it
  const telegram = plugins.notifiers.find(n => n.id === 'telegram').notifier;
  Object.assign(telegram, { opts: { ...OPTS, batchMs: 60_000 }, fetch: tg.fetchImpl, demo: true });
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, plugins });
  const id = 'binance:BTC/USDT';
  t.executor.open(id, 100, { qty: 1, stopLossPct: 0.02 });
  t.executor.close(id, 97, 'stop-loss');
  t.handleCandle(id, { timestamp: Date.now() - 300_000, open: 97, high: 97, low: 97, close: 97 }, { quiet: true });
  assert.deepEqual(telegram.queue.map(q => q.event), ['trade', 'trade']);
  assert.match(telegram.queue[1].line, /Sold 1 BTC\/USDT at .*: stop-loss, profit -/);
  const st = t.getStatus(id).telegram;
  assert.equal(st.configured, true);
  assert.equal(st.chatId, '222');
  telegram.stop();
  reset();
});

test('every Telegram message ends with the latest account value', async () => {
  reset();
  updateSettings({ telegram: { chatId: '222' } });
  const tg = fakeTelegram();
  const telegram = new TelegramNotifier({ opts: { ...OPTS, batchMs: 60_000 }, fetchImpl: tg.fetchImpl, demo: false });
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, telegram });
  const id = 'binance:BTC/USDT';
  t.executor.open(id, 100, { qty: 10, stopLossPct: 0.5 });
  t.executor.close(id, 120, 'take-profit');
  t.handleCandle(id, { timestamp: Date.now() - 300_000, open: 120, high: 120, low: 120, close: 120 }, { quiet: true });
  telegram.stop();
  const equity = t.executor.getEquity();
  assert.ok(equity > t.executor.startingEquity);
  await telegram.flush();
  const text = tg.calls[0].body.text;
  const usd = (v) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const footer = text.split('\n\n').find((l) => l.startsWith('Account value'));
  assert.ok(footer, text);
  assert.ok(footer.startsWith(`Account value ${usd(equity)} $ (+`), footer);
  assert.ok(footer.includes('% since the start), cash '), footer);
  assert.ok(footer.endsWith(', 0 open positions.'), footer);

  await telegram.sendTest();
  assert.ok(tg.calls[1].body.text.includes('work.\n\nAccount value '), tg.calls[1].body.text);

  telegram.footer = () => { throw new Error('boom'); }; // a broken footer never blocks the alert
  telegram.notify('trade', { short: 'x', line: 'x' });
  telegram.stop();
  assert.ok(await telegram.flush());
  assert.ok(!tg.calls[2].body.text.includes('Account value'));
  reset();
});
