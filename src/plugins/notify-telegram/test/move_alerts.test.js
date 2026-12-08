import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-move-${process.pid}.json`);

const { nextZone, MoveAlerts } = await import('../moveAlerts.js');
const { TelegramNotifier } = await import('../telegram.js');
const { TelegramCommands } = await import('../telegramCommands.js');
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
const P = { lossPct: 0.001, gainPct: 0.001 };

function fakeTelegram() {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop();
    const body = JSON.parse(init.body);
    calls.push({ method, body });
    const result = method === 'getUpdates' ? [] : method === 'sendMessage' ? { message_id: calls.length } : true;
    return { ok: true, status: 200, json: async () => ({ ok: true, result }) };
  };
  return { calls, fetchImpl, messages: () => calls.filter(c => c.method === 'sendMessage').map(c => c.body) };
}

function setup(moves = {}) {
  updateSettings({ behavior: 'approve', telegram: { on: true, chatId: '222', moves: { on: true, mode: 'gainLoss', lossPct: null, gainPct: null, ...moves } } });
  const tg = fakeTelegram();
  const telegram = new TelegramNotifier({ opts: OPTS, fetchImpl: tg.fetchImpl, demo: false });
  const t = new Trader({ assets: parseAssets([BTC, ETH]), demo: true, telegram });
  t.executor.open(BTC, 100, { qty: 1, stopLossPct: 0.05 });
  t.state[BTC].lastPrice = 100;
  return { t, tg, telegram, ma: new MoveAlerts({ trader: traderHandle(t), telegram }) };
}
const price = (t, p) => { t.state[BTC].lastPrice = p; t.executor.lastPrices[BTC] = p; };
const entry = (t) => t.executor.positions[BTC].entry;

test('nextZone gainLoss: first sight is silent, each line fires once, a quarter of the threshold re-arms', () => {
  const m = { mode: 'gainLoss', ...P };
  assert.deepEqual(nextZone(null, -0.005, m), { zone: 'loss', alert: null });
  assert.deepEqual(nextZone('mid', -0.0011, m), { zone: 'loss', alert: 'red' });
  assert.deepEqual(nextZone('loss', -0.002, m), { zone: 'loss', alert: null });
  assert.deepEqual(nextZone('loss', -0.0008, m), { zone: 'loss', alert: null }, 'inside the band: still loss');
  assert.deepEqual(nextZone('loss', -0.0007, m), { zone: 'mid', alert: null });
  assert.deepEqual(nextZone('mid', 0.0011, m), { zone: 'gain', alert: 'green' });
  assert.deepEqual(nextZone('gain', 0.0008, m), { zone: 'gain', alert: null });
  assert.deepEqual(nextZone('gain', -0.002, m), { zone: 'loss', alert: 'red' }, 'a jump straight across fires');
});

test('nextZone recover: red below -L, green when back above -L (with the band)', () => {
  const m = { mode: 'recover', ...P };
  assert.deepEqual(nextZone(null, 0.01, m), { zone: 'mid', alert: null });
  assert.deepEqual(nextZone('mid', 0.01, m), { zone: 'mid', alert: null }, 'no green on a gain');
  assert.deepEqual(nextZone('mid', -0.0015, m), { zone: 'loss', alert: 'red' });
  assert.deepEqual(nextZone('loss', -0.0009, m), { zone: 'loss', alert: null });
  assert.deepEqual(nextZone('loss', -0.0007, m), { zone: 'mid', alert: 'green' });
});

test('settings: defaults, validation and reset', () => {
  updateSettings({ telegram: { moves: { on: true, mode: 'gainLoss', lossPct: null, gainPct: null } } });
  assert.deepEqual(getSettings().telegram.moves, { on: true, mode: 'gainLoss', lossPct: 0.001, gainPct: 0.001 });
  assert.deepEqual(getSettings().moveModes, ['gainLoss', 'recover', 'account']);
  assert.throws(() => updateSettings({ telegram: { moves: { mode: 'up' } } }), /moves\.mode/);
  assert.throws(() => updateSettings({ telegram: { moves: { lossPct: 0.9 } } }), /lossPct/);
  updateSettings({ telegram: { moves: { lossPct: 0.02 } } });
  assert.equal(getSettings().telegram.moves.lossPct, 0.02);
  updateSettings({ telegram: { moves: { lossPct: null } } });
  assert.equal(getSettings().telegram.moves.lossPct, 0.001);
});

test('a position crossing the lines sends red and green messages with a Close button', async () => {
  const { t, tg, ma } = setup();
  const e = entry(t);
  price(t, e); await Promise.all(ma.check());
  assert.equal(tg.messages().length, 0, 'first sight is silent');
  price(t, e * 0.998); await Promise.all(ma.check());
  price(t, e * 0.997); await Promise.all(ma.check());
  let msgs = tg.messages();
  assert.equal(msgs.length, 1);
  assert.match(msgs[0].text, /^🔴 BTC\/USDT is losing: below −0\.10%\n−0\.20%/);
  assert.match(msgs[0].text, /Paper\. Before fees\./);
  const btn = msgs[0].reply_markup.inline_keyboard[0][0];
  assert.equal(btn.text, 'Close BTC/USDT');
  assert.equal(btn.style, 'danger');
  assert.match(btn.callback_data, /^c:[a-z0-9]+$/);
  price(t, e * 1.002); await Promise.all(ma.check());
  msgs = tg.messages();
  assert.equal(msgs.length, 2);
  assert.match(msgs[1].text, /^🟢 BTC\/USDT is winning: above \+0\.10%/);
  assert.equal(msgs[1].reply_markup.inline_keyboard[0][0].style, 'success');
  assert.ok(msgs[1].text.startsWith(ma.status().last.text));
});

test('off switch, Telegram off and the recover mode', async () => {
  let { t, tg, ma } = setup({ on: false });
  const e = entry(t);
  price(t, e); ma.check(); price(t, e * 0.99); assert.deepEqual(ma.check(), []);
  assert.equal(ma.status().active, false);

  ({ t, tg, ma } = setup({ mode: 'recover' }));
  price(t, e); await Promise.all(ma.check());
  price(t, e * 0.99); await Promise.all(ma.check());
  price(t, e * 1.01); await Promise.all(ma.check());
  const msgs = tg.messages();
  assert.equal(msgs.length, 2);
  assert.match(msgs[0].text, /fell below −0\.10%/);
  assert.match(msgs[1].text, /is back above −0\.10%/);
});

test('the Close button closes that position only; old or unknown buttons do nothing', async () => {
  const { t, tg, ma, telegram } = setup();
  const cmds = new TelegramCommands({ notifier: telegram, trader: traderHandle(t), moveAlerts: ma });
  const e = entry(t);
  price(t, e); ma.check(); price(t, e * 0.99); await Promise.all(ma.check());
  const data = tg.messages()[0].reply_markup.inline_keyboard[0][0].callback_data;

  await cmds.button({ id: 'q1', data, message: { message_id: 1, chat: { id: 999 } } });
  assert.ok(t.executor.positions[BTC], 'another chat cannot close');
  assert.equal(tg.calls.at(-1).method, 'answerCallbackQuery');
  assert.equal(tg.calls.at(-1).body.text, 'Not allowed from this chat');

  await cmds.button({ id: 'q2', data, message: { message_id: 1, chat: { id: 222 } } });
  assert.equal(t.executor.positions[BTC], undefined, 'closed');
  assert.ok(tg.calls.some(c => c.method === 'answerCallbackQuery' && c.body.callback_query_id === 'q2' && /Closing BTC/.test(c.body.text)));

  const r = await ma.onButton(data, async () => 'should not run');
  assert.equal(r.toast, 'This button has expired', 'a button works once');
  assert.equal((await ma.onButton('c:zzz', async () => '')).toast, 'This button has expired');
  assert.equal((await ma.onButton('x:1', async () => '')).toast, 'Unknown button');

  // a button for an older position never closes a newer one on the same asset
  t.executor.open(BTC, 100, { qty: 1, stopLossPct: 0.05 });
  price(t, e); ma.check(); price(t, e * 0.99); await Promise.all(ma.check());
  const data2 = tg.messages().at(-1).reply_markup.inline_keyboard[0][0].callback_data;
  const tok = ma.tokens.get(data2.slice(2));
  tok.openedAt = tok.openedAt - 1000;
  let ran = false;
  const r2 = await ma.onButton(data2, async () => { ran = true; return ''; });
  assert.equal(r2.toast, 'Already closed');
  assert.equal(ran, false);
  assert.ok(t.executor.positions[BTC]);
});

test('account mode: one alert for the account; Close everything asks, then closes', async () => {
  let now = 1_000_000;
  const { t, tg, ma, telegram } = setup({ mode: 'account' });
  ma.now = () => now;
  const cmds = new TelegramCommands({ notifier: telegram, trader: traderHandle(t), moveAlerts: ma });
  const e = entry(t);
  t.risk.dayStartEquity = t.executor.getEquity();
  t.risk.dayKey = 'today';
  ma.check();
  t.risk.dayStartEquity = t.executor.getEquity() * 1.01; // the account is 1% down on the day
  await Promise.all(ma.check());
  const msg = tg.messages().at(-1);
  assert.match(msg.text, /^🔴 Account down more than −0\.10% today/);
  const all = msg.reply_markup.inline_keyboard[0][0];
  assert.equal(all.text, 'Close everything');

  await cmds.button({ id: 'q1', data: all.callback_data, message: { message_id: 1, chat: { id: 222 } } });
  assert.ok(t.executor.positions[BTC], 'nothing closed before the confirmation');
  const ask = tg.messages().at(-1);
  assert.match(ask.text, /This closes your open position/);
  const yes = ask.reply_markup.inline_keyboard[0][0];
  assert.match(yes.callback_data, /^y:/);

  now += 61_000;
  assert.equal((await ma.onButton(yes.callback_data, async () => '')).toast, 'Too late');
  assert.ok(t.executor.positions[BTC]);

  const r = await ma.onButton(all.callback_data, async () => '');
  now += 1000;
  const done = await ma.onButton(r.confirm.callback_data, async () => '');
  assert.equal(done.toast, 'Closing everything');
  assert.equal(t.executor.positions[BTC], undefined);
  assert.match(done.reply, /Closed 1 position/);
  void e;
});
