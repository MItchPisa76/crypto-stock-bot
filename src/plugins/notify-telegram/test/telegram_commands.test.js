import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-tgc-${process.pid}.json`);

const { TelegramNotifier } = await import('../telegram.js');
const { TelegramCommands, handleCommand } = await import('../telegramCommands.js');
const { updateSettings, getSettings } = await import('../../../settings.js');
// the telegram settings section comes from the notify-telegram plugin: load the plugins as the server does
const { startPlugins } = await import('../../../core/plugins/boot.js');
await startPlugins();
const { traderHandle } = await import('../../../core/traderHandle.js');
const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');

const OPTS = { token: '123:SECRET', chatId: '', apiBase: 'https://tg.test', maxPerHour: 60, batchMs: 5, dashboardUrl: '' };
const BTC = 'binance:BTC/USDT';
const ETH = 'binance:ETH/USDT';

function fakeTelegram(updates = []) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop();
    const body = JSON.parse(init.body);
    calls.push({ method, body });
    const result = method === 'getUpdates' ? updates.splice(0) : method === 'sendMessage' ? { message_id: calls.length } : true;
    return { ok: true, status: 200, json: async () => ({ ok: true, result }) };
  };
  return { calls, fetchImpl, sent: () => calls.filter(c => c.method === 'sendMessage').map(c => c.body.text) };
}

function setup() {
  updateSettings({ behavior: 'approve', telegram: { chatId: '222' } });
  const tg = fakeTelegram();
  const telegram = new TelegramNotifier({ opts: OPTS, fetchImpl: tg.fetchImpl, demo: false });
  const t = new Trader({ assets: parseAssets([BTC, ETH, 'alpaca:AAPL']), demo: true, telegram });
  t.executor.open(BTC, 100, { qty: 2, stopLossPct: 0.05 });
  t.executor.open(ETH, 50, { qty: 4, stopLossPct: 0.05 });
  t.state[BTC].lastPrice = 110;
  t.state[ETH].lastPrice = 45;
  return { t, tg, telegram };
}

const msg = (id, text, chat = 222, date = Math.floor(Date.now() / 1000)) => ({ update_id: id, message: { message_id: id, date, text, chat: { id: chat, type: 'private', first_name: 'Me' } } });

test('/list and /info show positions; a position can be named by coin, pair or id', async () => {
  const { t } = setup();
  const list = await handleCommand('/list', traderHandle(t));
  assert.match(list, /Open positions \(2\)/);
  assert.match(list, /BTC\/USDT \(binance\): \+19\.90 \$ \(\+9\.95%\), bought at 100\.05 \$, now 110\.00 \$/);
  assert.match(list, /ETH\/USDT .*-20\.10 \$/);
  assert.match(list, /Account value/);
  assert.match(list, /\/info_btc/);
  assert.match(list, /Also watching \(1\):\n- AAPL \(alpaca\): no price yet, signal hold  \/info_aapl/);
  assert.match(list, /mode: ask\./);
  for (const q of ['BTC', 'btc/usdt', BTC]) assert.match(await handleCommand(`/info ${q}`, traderHandle(t)), /BTC\/USDT on binance \(paper\)[\s\S]*Stop-loss 95/);
  assert.match(await handleCommand('/info', traderHandle(t)), /Which asset\?[\s\S]*\/info_aapl AAPL/);
  assert.match(await handleCommand('/info DOGE', traderHandle(t)), /"DOGE" is not one of the bot's assets/);
  assert.match(await handleCommand('/info USDT', traderHandle(t)), /matches 2 positions/);
  assert.match(await handleCommand('/info_btc', traderHandle(t)), /BTC\/USDT on binance \(paper\)/);
  assert.match(await handleCommand('/list@MyBot', traderHandle(t)), /Open positions/);
});

test('/stop closes one position; /stop-all needs /confirm, then closes everything and halts', async () => {
  const { t } = setup();
  const ctx = {};
  assert.match(await handleCommand('/stop BTC', traderHandle(t), ctx), /Closed BTC\/USDT at 109\.95 \$: \+19\.37 \$ after fees/);
  assert.equal(t.executor.getPosition(BTC), null);
  assert.ok(t.executor.getPosition(ETH));
  assert.match(await handleCommand('/stop BTC', traderHandle(t), ctx), /No open position/);

  const now = 1_000_000;
  assert.match(await handleCommand('/stop_all', traderHandle(t), ctx, now), /Send \/confirm within 60 seconds/);
  assert.ok(t.executor.getPosition(ETH), 'nothing happens before /confirm');
  assert.match(await handleCommand('/confirm', traderHandle(t), ctx, now + 61_000), /Nothing to confirm/);
  assert.ok(t.executor.getPosition(ETH), 'an expired confirmation does nothing');

  await handleCommand('/stop-all', traderHandle(t), ctx, now);
  await handleCommand('/list', traderHandle(t), ctx, now); // another command cancels the confirmation
  assert.match(await handleCommand('/confirm', traderHandle(t), ctx, now), /Nothing to confirm/);

  await handleCommand('/stop-all', traderHandle(t), ctx, now);
  assert.match(await handleCommand('/confirm', traderHandle(t), ctx, now + 1000), /Closed 1 position\. Trading is halted/);
  assert.equal(t.executor.openCount(), 0);
  assert.equal(t.risk.halted, true);
});

test('/mode shows and changes the mode; automatic needs /confirm', async () => {
  const { t } = setup();
  const ctx = {};
  assert.match(await handleCommand('/mode', traderHandle(t), ctx), /Mode: ask/);
  assert.match(await handleCommand('/mode notify', traderHandle(t), ctx), /now notify/);
  assert.equal(getSettings().behavior, 'signals');
  assert.match(await handleCommand('/mode automatic', traderHandle(t), ctx), /Send \/confirm/);
  assert.equal(getSettings().behavior, 'signals');
  assert.match(await handleCommand('/confirm', traderHandle(t), ctx), /now automatic/);
  assert.equal(getSettings().behavior, 'auto');
  assert.match(await handleCommand('/mode ASK', traderHandle(t), ctx), /now ask/);
  assert.equal(getSettings().behavior, 'approve');
  assert.match(await handleCommand('/mode fast', traderHandle(t), ctx), /Unknown mode/);
  assert.match(await handleCommand('/settings', traderHandle(t), ctx), /Mode: ask[\s\S]*Risk per trade[\s\S]*Assets \(3\):[\s\S]*binance:BTC\/USDT/);
  assert.match(await handleCommand('/nope', traderHandle(t), ctx), /Unknown command/);
  assert.match(await handleCommand('/help', traderHandle(t), ctx), /\/stop_all/);
});

test('poller: answers only the connected chat, skips old messages, registers the menu and notes chats for Connect', async () => {
  const { t, tg, telegram } = setup();
  const cmds = new TelegramCommands({ notifier: telegram, trader: traderHandle(t) });
  cmds.startedAt = Math.floor(Date.now() / 1000);
  await cmds.register();
  assert.equal(tg.calls[0].method, 'setMyCommands');
  assert.ok(tg.calls[0].body.commands.some(c => c.command === 'stop_all'));

  tg.calls.length = 0;
  const updates = [msg(10, '/list'), msg(11, '/stop BTC', 999), msg(12, '/stop ETH', 222, cmds.startedAt - 3600), msg(13, 'hello', 333)];
  const fake = fakeTelegram(updates);
  telegram.fetch = fake.fetchImpl;
  await cmds.poll(0);
  assert.equal(fake.calls[0].method, 'getUpdates');
  assert.deepEqual(fake.sent().length, 1);
  assert.match(fake.sent()[0], /Open positions \(2\)/);
  assert.equal(fake.calls[1].body.chat_id, '222');
  assert.ok(t.executor.getPosition(BTC), 'a command from another chat is ignored');
  assert.ok(t.executor.getPosition(ETH), 'a command sent while the bot was off is not replayed');
  assert.equal(cmds.offset, 14);
  assert.deepEqual(telegram.recentChats.map(c => c.id), [999, 222, 333]);

  await cmds.poll(0);
  assert.equal(fake.calls.at(-1).body.offset, 14, 'the next poll confirms the updates');
});

test('poller: does nothing until Telegram is connected, and reports errors', async (ctx) => {
  updateSettings({ telegram: { chatId: null } });
  const tg = fakeTelegram();
  const telegram = new TelegramNotifier({ opts: OPTS, fetchImpl: tg.fetchImpl, demo: false });
  const cmds = new TelegramCommands({ notifier: telegram, trader: {} });
  cmds.start();
  ctx.after(() => cmds.stop()); // also when a check fails: a running poller would keep the file from ending
  await new Promise(r => setTimeout(r, 20));
  assert.equal(tg.calls.length, 0);
  cmds.stop();
  assert.equal(new TelegramCommands({ notifier: telegram, trader: {}, enabled: false }).status().enabled, false);
  telegram.fetch = async () => ({ ok: false, status: 409, json: async () => ({ ok: false, description: 'Conflict: terminated by other getUpdates request' }) });
  await assert.rejects(() => cmds.poll(0), /Another program is reading/);
});

test('/list shows every asset even with no positions; /info works without a position; /stop all and /stop without a name', async () => {
  updateSettings({ behavior: 'approve', telegram: { chatId: '222' } });
  const telegram = new TelegramNotifier({ opts: OPTS, fetchImpl: fakeTelegram().fetchImpl, demo: false });
  const t = new Trader({ assets: parseAssets([BTC, 'coinbase:BTC/USD', 'alpaca:AAPL']), demo: true, telegram });
  t.state['alpaca:AAPL'].lastPrice = 231.5;
  t.state['alpaca:AAPL'].lastSignal = 'buy';
  const list = await handleCommand('/list', traderHandle(t));
  assert.match(list, /^No open positions\.\n\nWatching \(3\):/);
  assert.match(list, /- BTC\/USDT \(binance\): no price yet, signal hold  \/info_binance_btc_usdt/);
  assert.match(list, /- BTC\/USD \(coinbase\): .*\/info_coinbase_btc_usd/);
  assert.match(list, /- AAPL \(alpaca\): 231\.50 \$, signal buy  \/info_aapl/);
  assert.match(await handleCommand('/info_coinbase_btc_usd', traderHandle(t)), /^BTC\/USD on coinbase \(paper\): no open position/);
  assert.match(await handleCommand('/info BTC', traderHandle(t)), /matches 2 assets; tap one:\n- \/info_binance_btc_usdt binance:BTC\/USDT/);
  assert.match(await handleCommand('/info aapl', traderHandle(t)), /AAPL on alpaca \(paper\): no open position\nPrice 231\.50 \$, last signal buy/);
  assert.match(await handleCommand('/stop', traderHandle(t)), /No open positions to close/);

  t.executor.open(BTC, 100, { qty: 1, stopLossPct: 0.05 });
  t.state[BTC].lastPrice = 100;
  assert.match(await handleCommand('/stop', traderHandle(t)), /Which position\? Send one of these:\n- \/stop BTC\n/);
  assert.match(await handleCommand('/info', traderHandle(t)), /^BTC\/USDT on binance \(paper\)\nBought/, 'one position: /info shows it');
  const ctx = {};
  assert.match(await handleCommand('/stop all', traderHandle(t), ctx), /closes your open position[\s\S]*Send \/confirm/);
  assert.match(await handleCommand('/confirm', traderHandle(t), ctx), /Closed 1 position\./);
  assert.equal(t.executor.openCount(), 0);
});

test('poller: plain text in the private chat gets a hint; group chatter is ignored', async () => {
  updateSettings({ telegram: { chatId: '222' } });
  const fake = fakeTelegram([msg(1, 'hello'), { update_id: 2, message: { message_id: 2, date: Math.floor(Date.now() / 1000), text: 'hi all', chat: { id: 555, type: 'group' } } }]);
  const telegram = new TelegramNotifier({ opts: OPTS, fetchImpl: fake.fetchImpl, demo: false });
  const cmds = new TelegramCommands({ notifier: telegram, trader: {} });
  await cmds.poll(0);
  assert.deepEqual(fake.sent(), ['I only understand commands. Send /list to see every asset, or /help for all commands.']);
});
