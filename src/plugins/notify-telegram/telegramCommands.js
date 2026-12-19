import logger from '../../logger.js';
import { getSettings } from '../../settings.js';
import { getAssetParams } from '../../assets.js';
import { describeStrategy } from '../../strategy/index.js';
import { moneyIn, priceIn, signedIn } from '../../utils/money.js';
import { startReset, afterReset } from './update.js';
import { startMmm, TARGET, LAST, whatOf } from './mmm.js';
import { VERSION } from '../../version.js';

/**
 * Telegram commands: control the bot from the chat it sends alerts to.
 *
 *   /list               every asset the bot watches: open positions first, then the others with price and signal
 *   /info <asset>       one asset or position in detail (BTC, BTC/USDT or binance:BTC/USDT; also /info_btc, a tappable link)
 *   /stop <position>    close one position at the latest price
 *   /stop-all           close every position and halt new buys (asks for /confirm)
 *   /mode [automatic|ask|notify]   show or change how the bot acts on signals (automatic asks for /confirm)
 *   /settings           behavior, risk limits, assets and strategies
 *   /reset (/update)    5 s later: git pull, npm install, npm install in client/, then restart with npm start (asks for /confirm)
 *   /reset main | lastPR | <PR>  5 s later: MMM.sh start main | <last PR number> | <PR> (asks for /confirm; mmm.js)
 *
 * Only messages from the connected chat (TELEGRAM_CHAT_ID or the dashboard's Connect) are obeyed;
 * anything else is ignored. Messages sent while the bot was off are not replayed.
 */

const CONFIRM_MS = 60_000;
const MODES = { automatic: 'auto', auto: 'auto', ask: 'approve', approve: 'approve', notify: 'signals', signals: 'signals', alerts: 'signals' };
const MODE_TEXT = { auto: 'automatic: trades on its own', approve: 'ask: every buy and sell waits for your approval', signals: 'notify: alerts only, never trades' };
const REASON = { 'daily-loss': 'daily loss limit', 'max-drawdown': 'drawdown limit', manual: 'stopped by you' };

const pct = (v, d = 2) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(d)}%`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pair = (id) => id.split(':').slice(1).join(':');
const when = (t) => (t ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '?');

const MENU = [
  { command: 'list', description: 'Every asset: open positions, prices, signals' },
  { command: 'info', description: 'One asset in detail: /info BTC' },
  { command: 'stop', description: 'Close one position: /stop BTC' },
  { command: 'stop_all', description: 'Close everything and halt new buys' },
  { command: 'mode', description: 'Show or change the mode: automatic, ask, notify' },
  { command: 'settings', description: 'Mode, risk limits, assets and strategies' },
  { command: 'reset', description: 'Update and restart (or /reset main, /reset lastPR, /reset 96 with MMM.sh)' },
  { command: 'help', description: 'List the commands' },
];

export const HELP = [
  'Commands:',
  '/list - every asset: open positions, prices and signals',
  '/info BTC - one asset or position in detail (tap the /info_... links in /list)',
  '/stop BTC - close that position now',
  '/stop_all - close everything and halt new buys (asks for /confirm)',
  '/mode - show the mode; /mode automatic, /mode ask or /mode notify to change it',
  '/settings - mode, risk limits, assets and strategies',
  '/reset - update and restart the bot: git pull, npm install (also in client), npm start (asks for /confirm)',
  '/reset main - restart with MMM.sh start main (asks for /confirm)',
  '/reset lastPR - restart with the newest pull request on GitHub (MMM.sh; asks for /confirm)',
  '/reset 96 - restart with pull request 96 (MMM.sh start 96; asks for /confirm)',
  '/help - this list',
  'An asset can be named BTC, BTC/USDT or binance:BTC/USDT.',
].join('\n');

const base = (id) => pair(id).split('/')[0];

/** Ids matching what the user typed: the full id, the pair, else the coin / stock symbol or part of the id. */
function matchIds(ids, query) {
  const q = query.trim().toUpperCase();
  const exact = ids.filter(id => id.toUpperCase() === q || pair(id).toUpperCase() === q);
  if (exact.length) return exact;
  return ids.filter(id => base(id).toUpperCase() === q || id.toUpperCase().includes(q));
}

/** A tappable command for one asset: /info_btc, or /info_kraken_sol_usd when the coin alone is ambiguous. */
function infoLink(trader, id) {
  const ids = trader.assets().map(a => a.id);
  const unique = ids.filter(x => base(x).toUpperCase() === base(id).toUpperCase()).length === 1;
  const token = (unique ? base(id) : id).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return `/info_${token}`.slice(0, 33);
}

function fromLink(trader, token) {
  return trader.assets().map(a => a.id).find(id => infoLink(trader, id) === `/info_${token}`) || token.replace(/_/g, ' ');
}

/** Open positions (paper and real) with their latest price. */
function positions(trader) {
  return trader.openPositions();
}

/** Positions matching what the user typed: the full id, the pair, or the base coin / stock symbol. */
function find(trader, query) {
  const all = positions(trader);
  const ids = new Set(matchIds(all.map(p => p.symbol), query));
  return all.filter(p => ids.has(p.symbol));
}

/** One watched asset without a position, for /list. */
function assetLine(trader, a) {
  const st = trader.assetState(a.id);
  const price = st?.lastPrice > 0 ? priceIn(st.lastPrice, a.id) : 'no price yet';
  const waiting = trader.pendingApprovals().find(p => p.symbol === a.id);
  return `${pair(a.id)} (${a.venue}${trader.isLive(a.id) ? ', real money' : ''}): ${price}, signal ${st?.lastSignal || 'none yet'}${waiting ? `, ${waiting.side} waiting for your approval` : ''}  ${infoLink(trader, a.id)}`;
}

function line(p) {
  const pnl = (p.last - p.entry) * p.qty;
  return `${pair(p.symbol)} (${p.symbol.split(':')[0]}${p.live ? ', real money' : ''}): ${signedIn(pnl, p.symbol)} (${pct(p.last / p.entry - 1)}), bought at ${priceIn(p.entry, p.symbol)}, now ${priceIn(p.last, p.symbol)}`;
}

/**
 * Handle one command text. Returns the reply text.
 * `ctx.pending` holds an action waiting for /confirm: { action, text, expires }.
 */
/** /reset <target>: ask for /confirm, then MMM.sh start <target> (mmm.js). Only main, lastPR or a pull request number. */
function askMmm(arg, trader, ctx, now) {
  const target = arg.toLowerCase();
  if (!TARGET.test(target)) return 'Use /reset main, /reset lastPR or /reset <pull request number>, for example /reset 96. /reset alone updates the current version.';
  ctx.pending = {
    expires: now + CONFIRM_MS,
    action: () => {
      logger.warn(`[TELEGRAM] /reset ${target} confirmed`);
      return (ctx.startMmm || startMmm)({ target, onFail: (t) => ctx.notify?.(t) });
    },
  };
  const real = positions(trader).filter(p => p.live).length;
  const what = target === 'main' ? 'main (git pull)' : whatOf(target);
  const run = target === LAST ? '<the last pull request number>' : target;
  return `This restarts the bot with MMM.sh start ${run}, 5 seconds after you confirm: the bot stops, switches to ${what} and runs npm start${real ? `; the ${real} real-money ${real === 1 ? 'position keeps its' : 'positions keep their'} stop-loss on the exchange meanwhile` : ''}. If a step fails after the bot has stopped, it stays stopped and cannot tell you here. Send /confirm within 60 seconds to do it, or any other command to cancel.`;
}

export async function handleCommand(text, trader, ctx = {}, now = Date.now()) {
  const [rawCmd, ...rest] = text.trim().split(/\s+/);
  let cmd = rawCmd.toLowerCase().replace(/@\w+$/, '').replace(/_/g, '-'); // "/list@MyBot", "/stop_all"
  let arg = rest.join(' ');
  const link = rawCmd.toLowerCase().replace(/@\w+$/, '').match(/^\/info_([a-z0-9_]+)$/); // tappable /info_btc
  if (link) { cmd = '/info'; arg = fromLink(trader, link[1]); }
  if (cmd === '/stop' && /^all$/i.test(arg)) cmd = '/stop-all'; // "/stop all"

  if (cmd === '/confirm') {
    const p = ctx.pending;
    ctx.pending = null;
    if (!p || p.expires < now) return 'Nothing to confirm (a confirmation lasts 60 seconds).';
    return p.action();
  }
  ctx.pending = null; // any other command cancels a waiting confirmation

  switch (cmd) {
    case '/start':
    case '/help':
      return [HELP, ...(ctx.extra || []).map(c => `/${c.name} - ${c.description}${c.confirm ? ' (asks for /confirm)' : ''}`)].join('\n');

    case '/list': {
      const all = positions(trader);
      const held = new Set(all.map(p => p.symbol));
      const others = trader.assets().filter(a => !held.has(a.id));
      const risk = trader.riskState();
      const out = [all.length ? `Open positions (${all.length}):` : 'No open positions.', ...all.map(p => `- ${line(p)}  ${infoLink(trader, p.symbol)}`)];
      if (others.length) out.push('', `${all.length ? 'Also watching' : 'Watching'} (${others.length}):`, ...others.map(a => `- ${assetLine(trader, a)}`));
      out.push('', trader.accountLine());
      out.push(`Bot ${trader.running() ? 'running' : 'stopped'}${risk.halted ? `, new buys halted (${REASON[risk.haltReason] || risk.haltReason})` : ''}, mode: ${MODE_TEXT[getSettings().behavior].split(':')[0]}.`);
      out.push('Tap /info_... for details. /stop BTC closes a position, /stop_all closes everything, /help lists every command.');
      return out.join('\n');
    }

    case '/info': {
      if (!arg) {
        const all = positions(trader);
        if (all.length !== 1) return `Which asset? For example: /info BTC, or tap one:\n${trader.assets().map(a => `- ${infoLink(trader, a.id)} ${pair(a.id)} (${a.venue})`).join('\n')}`;
        arg = all[0].symbol; // only one position: show it
      }
      const found = find(trader, arg);
      if (!found.length) {
        const ids = matchIds(trader.assets().map(a => a.id), arg);
        if (!ids.length) return `"${arg}" is not one of the bot's assets. /list shows them.`;
        if (ids.length > 1) return `"${arg}" matches ${ids.length} assets; tap one:\n${ids.map(id => `- ${infoLink(trader, id)} ${id}`).join('\n')}`;
        const st = trader.assetState(ids[0]);
        const lines = [
          `${pair(ids[0])} on ${st.asset.venue}${trader.isLive(ids[0]) ? ' (real money)' : ' (paper)'}: no open position`,
          `Price ${st.lastPrice > 0 ? priceIn(st.lastPrice, ids[0]) : 'not known yet'}, last signal ${st.lastSignal}, ${st.timeframe} candles`,
          `Strategy: ${describeStrategy(getAssetParams(st.asset).strategy).label}`,
        ];
        const waiting = trader.pendingApprovals().find(p => p.symbol === ids[0]);
        if (waiting) lines.push(`A ${waiting.side} at ${priceIn(waiting.price, ids[0])} is waiting for your approval in the dashboard.`);
        if (st.error) lines.push(`Problem: ${st.error}`);
        const news = trader.newsFor(st.asset);
        if (news?.key && news.score !== null) lines.push(`News score ${news.score >= 0 ? '+' : ''}${news.score.toFixed(2)}${news.block ? ` (buys blocked: ${news.block})` : ''}`);
        return lines.join('\n');
      }
      if (found.length > 1) return `"${arg}" matches ${found.length} positions; tap one:\n${found.map(p => `- ${infoLink(trader, p.symbol)} ${p.symbol}`).join('\n')}`;
      const p = found[0];
      const pnl = (p.last - p.entry) * p.qty;
      const st = trader.assetState(p.symbol);
      const lines = [
        `${pair(p.symbol)} on ${p.symbol.split(':')[0]}${p.live ? ' (real money)' : ' (paper)'}`,
        `Bought ${p.qty.toPrecision(6)} at ${priceIn(p.entry, p.symbol)} on ${when(p.openedAt)}${p.leverage > 1 ? `, ${p.leverage}x leverage` : ''}`,
        `Now ${priceIn(p.last, p.symbol)}: ${signedIn(pnl, p.symbol)} (${pct(p.last / p.entry - 1)}), value ${moneyIn(p.qty * p.last, p.symbol)}`,
        `Stop-loss ${p.stop ? priceIn(p.stop, p.symbol) : 'none'}${p.trailingStopPct ? `, trailing ${(p.trailingStopPct * 100).toFixed(1)}% below the high of ${priceIn(p.highest, p.symbol)}` : ''}${p.takeProfit ? `, take-profit ${priceIn(p.takeProfit, p.symbol)}${p.runHigh ? ` reached: letting it run, sells on a ${(p.takeProfitRunPct * 100).toFixed(1)}% drop from ${priceIn(p.runHigh, p.symbol)}` : p.takeProfitRunPct ? ` (then lets it run until a ${(p.takeProfitRunPct * 100).toFixed(1)}% drop)` : ''}` : ''}`,
      ];
      for (const extra of ctx.infoLines || []) { // other plugins' lines (api.chatInfo); a failing one is skipped
        try { const line = extra.fn(structuredClone(p)); if (line) lines.push(String(line)); } catch { /* skipped */ }
      }
      if (st) lines.push(`Strategy: ${describeStrategy(getAssetParams(st.asset).strategy).label}, last signal ${st.lastSignal}, ${st.timeframe} candles`);
      const news = st ? trader.newsFor(st.asset) : null;
      if (news?.key && news.score !== null) lines.push(`News score ${news.score >= 0 ? '+' : ''}${news.score.toFixed(2)}${news.block ? ` (buys blocked: ${news.block})` : ''}`);
      lines.push(`Close it with /stop ${pair(p.symbol)}`);
      return lines.join('\n');
    }

    case '/stop': {
      if (!arg) {
        const all = positions(trader);
        if (!all.length) return 'No open positions to close.';
        return `Which position? Send one of these:\n${all.map(p => `- /stop ${matchIds(all.map(x => x.symbol), base(p.symbol)).length === 1 ? base(p.symbol) : p.symbol}`).join('\n')}\nTo close everything: /stop_all`;
      }
      const found = find(trader, arg);
      if (!found.length) return `No open position matches "${arg}". /list shows them.`;
      if (found.length > 1) return `"${arg}" matches ${found.length} positions; name one:\n${found.map(p => `- /stop ${p.symbol}`).join('\n')}`;
      const p = found[0];
      try {
        const t = await trader.closePosition(p.symbol);
        logger.warn(`[TELEGRAM] /stop ${p.symbol}`);
        if (p.live) return `Real-money sell of ${pair(p.symbol)} sent${t?.price ? ` and filled at ${priceIn(t.price, p.symbol)}` : ''}${t?.pnl !== undefined ? `: ${signedIn(t.pnl, p.symbol)}` : ''}.`;
        return `Closed ${pair(p.symbol)} at ${priceIn(t.price, p.symbol)}: ${signedIn(t.pnl, p.symbol)} after fees.\n${trader.accountLine()}`;
      } catch (err) {
        return `Could not close ${pair(p.symbol)}: ${err.message}`;
      }
    }

    case '/reset':
    case '/update': {
      // One bot of several (accounts plugin, ACCOUNT_EMAIL from the gateway): git pull and npm start would restart the
      // wrong thing, so updates are the owner's job on the server.
      if (ctx.accountEmail ?? process.env.ACCOUNT_EMAIL) return 'This bot is one account of several, so /reset is off here. The owner updates and restarts all accounts on the server.';
      if (arg) return askMmm(arg, trader, ctx, now); // /reset main, /reset 96: MMM.sh start <arg>
      ctx.pending = {
        expires: now + CONFIRM_MS,
        action: () => {
          logger.warn('[TELEGRAM] /reset confirmed');
          return (ctx.startReset || startReset)({ onFail: (t) => ctx.notify?.(t) });
        },
      };
      const real = positions(trader).filter(p => p.live).length;
      return `This updates and restarts the bot on the computer it runs on, 5 seconds after you confirm: git pull, npm install, cd client, npm install, cd .., npm start. The bot stops for a minute or two while it restarts${real ? `; the ${real} real-money ${real === 1 ? 'position keeps its' : 'positions keep their'} stop-loss on the exchange meanwhile` : ''}. Open positions and settings are saved and come back. Send /confirm within 60 seconds to do it, or any other command to cancel.`;
    }

    case '/stop-all':
    case '/stopall': {
      const all = positions(trader);
      const real = all.filter(p => p.live).length;
      ctx.pending = {
        expires: now + CONFIRM_MS,
        action: () => {
          trader.panic();
          logger.warn('[TELEGRAM] /stop-all confirmed');
          return `${all.length ? `Closed ${plural(all.length, 'position')}` : 'No positions were open'}${real ? ` (${real} with real money: sells sent)` : ''}. Trading is halted: new buys are blocked until you press Resume in the dashboard.\n${trader.accountLine()}`;
        },
      };
      return `This closes ${all.length === 1 ? 'your open position' : all.length ? `all ${all.length} open positions` : 'every position (none open now)'}${real ? ` (${real} with real money)` : ''} and halts new buys until you resume in the dashboard. Send /confirm within 60 seconds to do it, or any other command to cancel.`;
    }

    case '/mode': {
      const current = getSettings().behavior;
      if (!arg) return `Mode: ${MODE_TEXT[current]}.\nChange it with /mode automatic, /mode ask or /mode notify.`;
      const next = MODES[arg.toLowerCase()];
      if (!next) return `Unknown mode "${arg}". Use /mode automatic, /mode ask or /mode notify.`;
      if (next === current) return `Already ${MODE_TEXT[current]}.`;
      const apply = () => {
        trader.setMode(next);
        logger.warn(`[TELEGRAM] mode changed to ${next}`);
        return `Mode is now ${MODE_TEXT[next]}.`;
      };
      if (next !== 'auto') return apply(); // safer modes need no confirmation
      ctx.pending = { expires: now + CONFIRM_MS, action: apply };
      const live = trader.realMoneySummary().assets.length;
      return `In automatic mode the bot buys and sells on its own${live ? `, including real money on ${live} asset(s)` : ''}. Send /confirm within 60 seconds to switch.`;
    }

    case '/settings': {
      const s = getSettings();
      const risk = trader.riskState();
      const r = trader.portfolioLimits();
      const p = (v, d = 1) => `${(v * 100).toFixed(d)}%`;
      const lines = [
        `Bot ${trader.running() ? 'running' : 'stopped'}${risk.halted ? `, trading halted (${REASON[risk.haltReason] || risk.haltReason})` : ''}`,
        `Mode: ${MODE_TEXT[s.behavior]}`,
        `Leverage ${s.leverage}x`,
        `Risk per trade ${p(r.riskPerTradePct, 2)}, stop-loss ${r.stopAtrMult > 0 ? `${r.stopAtrMult}x the usual move` : p(r.stopLossPct)}, take-profit ${r.takeProfitPct ? `${p(r.takeProfitPct)}${r.takeProfitRunPct ? `, then lets it run until a ${p(r.takeProfitRunPct)} drop` : ''}` : 'off'}, trailing ${r.trailingStopPct ? p(r.trailingStopPct) : 'off'}`,
        `Largest position ${p(r.maxPositionPct, 0)}, most in one market ${r.maxGroupExposurePct >= 1 ? 'off' : p(r.maxGroupExposurePct, 0)}, at most ${r.maxOpenPositions} open`,
        `Daily loss limit ${r.maxDailyLossPct ? p(r.maxDailyLossPct) : 'off'} (${risk.timezone}), drawdown limit ${r.maxDrawdownPct ? p(r.maxDrawdownPct, 0) : 'off'}`,
        trader.newsEnabled() ? `News filter ${s.news.filter ? `on: block buys below ${s.news.minScore} or ${s.news.highRiskHours}h around high-risk events` : 'off (news shown only)'}` : 'News filter: off',
        '',
        `Assets (${trader.assets().length}):`,
        ...trader.assets().map(a => {
          const st = trader.assetState(a.id);
          return `- ${a.id}: ${describeStrategy(getAssetParams(a).strategy).label}, ${st?.timeframe || '?'} candles${trader.isLive(a.id) ? ', real money' : ''}`;
        }),
      ];
      return lines.join('\n');
    }

    default: {
      const plugin = (ctx.extra || []).find(c => `/${c.name.replace(/_/g, '-')}` === cmd);
      if (plugin) return pluginCommand(plugin, arg, ctx, now);
      return `Unknown command ${rawCmd}. /help lists the commands.`;
    }
  }
}

/** A command added by a plugin (api.chatCommand): asks for /confirm first when it has a question. */
async function pluginCommand(c, arg, ctx, now) {
  const run = async () => {
    try { return await c.run(ctx.handle, arg); } catch (err) { return `Could not run /${c.name}: ${err.message}`; }
  };
  if (!c.confirm) return run();
  ctx.pending = { expires: now + CONFIRM_MS, action: run };
  return `${c.confirm(ctx.handle, arg)} Send /confirm within 60 seconds to do it, or any other command to cancel.`;
}

/**
 * Long-polls the Bot API (getUpdates) and answers commands from the connected chat.
 * Runs only while Telegram is set up (token + chat) and TELEGRAM_COMMANDS is on.
 */
export class TelegramCommands {
  // trader = the narrow handle (src/core/traderHandle.js); moveAlerts = the profit alerts whose buttons
  // this answers; extra = the plugins' commands (api.chatCommand), run with the same handle
  constructor({ notifier, trader, moveAlerts = null, enabled = true, now = () => Date.now(), extra = [], infoLines = [] }) {
    this.notifier = notifier;
    this.trader = trader;
    this.moveAlerts = moveAlerts;
    this.enabled = enabled;
    this.now = now;
    this.offset = null;
    this.running = false;
    this.ctx = { pending: null, notify: (text) => this.notifier.reply(text).catch(() => {}), extra, infoLines, handle: trader };
    this.lastCommandAt = null;
    this.lastError = null;
    this.ignored = new Set(); // chats we ignored (logged once)
  }

  start() {
    if (!this.enabled || this.running) return;
    this.running = true;
    this.startedAt = Math.floor(this.now() / 1000);
    this.#loop();
  }

  stop() {
    this.running = false;
  }

  async #loop() {
    let wait = 0;
    while (this.running) {
      if (wait) await new Promise(r => { const t = setTimeout(r, wait); t.unref?.(); });
      if (!this.running) break;
      if (!this.notifier.configured) { wait = 10_000; continue; } // not set up (yet): check again later
      try {
        if (!this.registered) await this.register();
        if (!this.announced) { // first contact after a start: say so if it came from /reset
          this.announced = true;
          const back = afterReset({ version: VERSION });
          if (back) await this.notifier.reply(back).catch(() => {});
        }
        await this.poll(25);
        wait = 0;
        this.lastError = null;
      } catch (err) {
        this.lastError = { message: err.message, at: this.now() };
        wait = Math.min(60_000, Math.max(5_000, wait * 2));
      }
    }
  }

  /** Show the commands in Telegram's "/" menu. Failing here does not stop the commands from working. */
  async register() {
    this.registered = true;
    try {
      const added = this.ctx.extra.filter(c => !MENU.some(m => m.command === c.name)).map(c => ({ command: c.name, description: c.description.slice(0, 256) || c.name }));
      await this.notifier.call('setMyCommands', { commands: [...MENU.slice(0, -1), ...added, MENU.at(-1)] }); // help stays last
    } catch (err) {
      logger.warn(`[TELEGRAM] could not set the command menu: ${err.message}`);
    }
  }

  /** One getUpdates round: answer every new command from the connected chat. */
  async poll(timeout = 0) {
    const updates = await this.notifier.call('getUpdates', {
      offset: this.offset ?? undefined, timeout, allowed_updates: ['message', 'channel_post', 'callback_query'],
    }, (timeout + 10) * 1000);
    for (const u of updates || []) {
      this.offset = u.update_id + 1;
      if (u.callback_query) { await this.button(u.callback_query); continue; }
      const msg = u.message || u.channel_post;
      if (msg?.chat) this.notifier.noteChat?.(msg.chat); // lets the dashboard's Connect find a new chat
      if (!msg?.text) continue;
      const chatId = String(msg.chat.id);
      const command = msg.text.startsWith('/');
      if (!command && !(chatId === String(this.notifier.chatId) && msg.chat.type === 'private')) continue; // group chatter is not for the bot
      if (chatId !== String(this.notifier.chatId)) {
        if (!this.ignored.has(chatId)) { this.ignored.add(chatId); logger.warn(`[TELEGRAM] ignored a command from chat ${chatId}: only the connected chat may send commands`); }
        continue;
      }
      if (msg.date && this.startedAt && msg.date < this.startedAt - 5) continue; // sent while the bot was off: not replayed
      let reply;
      try {
        reply = command ? await handleCommand(msg.text, this.trader, this.ctx, this.now()) : 'I only understand commands. Send /list to see every asset, or /help for all commands.';
      } catch (err) {
        reply = `Something went wrong: ${err.message}`;
      }
      this.lastCommandAt = this.now();
      logger.info(`[TELEGRAM] ${command ? `command ${msg.text.split(/\s+/)[0]}` : 'text message (not a command)'}`);
      await this.notifier.reply(reply);
    }
  }

  /** A tap on an alert's button (Close / Close everything / Yes). Only from the connected chat. */
  async button(cq) {
    const chatId = String(cq.message?.chat?.id ?? '');
    const answer = (text) => this.notifier.call('answerCallbackQuery', { callback_query_id: cq.id, ...(text ? { text: text.slice(0, 200) } : {}) }).catch(() => {});
    if (!chatId || chatId !== String(this.notifier.chatId)) {
      if (!this.ignored.has(`cb:${chatId}`)) { this.ignored.add(`cb:${chatId}`); logger.warn(`[TELEGRAM] ignored a button from chat ${chatId || '?'}: only the connected chat may use the buttons`); }
      await answer('Not allowed from this chat');
      return;
    }
    let r;
    try {
      r = this.moveAlerts ? await this.moveAlerts.onButton(cq.data, (text) => handleCommand(text, this.trader, this.ctx, this.now())) : { toast: 'Buttons are off', reply: null };
    } catch (err) {
      r = { toast: 'Something went wrong', reply: `Something went wrong: ${err.message}` };
    }
    await answer(r.toast);
    this.lastCommandAt = this.now();
    if (!r.reply) return;
    if (r.confirm) {
      await this.notifier.call('sendMessage', { chat_id: this.notifier.chatId, text: `${this.notifier.demo ? '[Bot demo] ' : ''}${r.reply}`, reply_markup: { inline_keyboard: [[r.confirm]] } });
    } else {
      await this.notifier.reply(r.reply);
    }
  }

  status() {
    return { enabled: this.enabled, running: this.running, lastCommandAt: this.lastCommandAt, lastError: this.lastError };
  }
}
