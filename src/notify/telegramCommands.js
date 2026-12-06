import logger from '../logger.js';
import { getSettings, updateSettings } from '../settings.js';
import { getAssetParams } from '../assets.js';
import { describeStrategy } from '../strategy/index.js';

/**
 * Telegram commands: control the bot from the chat it sends alerts to.
 *
 *   /list               open positions
 *   /info <position>    one position in detail (BTC, BTC/USDT or binance:BTC/USDT)
 *   /stop <position>    close one position at the latest price
 *   /stop-all           close every position and halt new buys (asks for /confirm)
 *   /mode [automatic|ask|notify]   show or change how the bot acts on signals (automatic asks for /confirm)
 *   /settings           behavior, risk limits, assets and strategies
 *
 * Only messages from the connected chat (TELEGRAM_CHAT_ID or the dashboard's Connect) are obeyed;
 * anything else is ignored. Messages sent while the bot was off are not replayed.
 */

const CONFIRM_MS = 60_000;
const MODES = { automatic: 'auto', auto: 'auto', ask: 'approve', approve: 'approve', notify: 'signals', signals: 'signals', alerts: 'signals' };
const MODE_TEXT = { auto: 'automatic: trades on its own', approve: 'ask: every buy and sell waits for your approval', signals: 'notify: alerts only, never trades' };
const REASON = { 'daily-loss': 'daily loss limit', 'max-drawdown': 'drawdown limit', manual: 'stopped by you' };

const usd = (v) => `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signedUsd = (v) => `${v >= 0 ? '+' : ''}${usd(v)}`;
const pct = (v, d = 2) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(d)}%`;
const num = (p) => (p >= 1000 ? p.toLocaleString('en-US', { maximumFractionDigits: 2 }) : p >= 1 ? p.toFixed(p >= 100 ? 2 : 4) : p.toPrecision(4));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pair = (id) => id.split(':').slice(1).join(':');
const when = (t) => (t ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '?');

const MENU = [
  { command: 'list', description: 'Open positions' },
  { command: 'info', description: 'One position in detail: /info BTC' },
  { command: 'stop', description: 'Close one position: /stop BTC' },
  { command: 'stop_all', description: 'Close everything and halt new buys' },
  { command: 'mode', description: 'Show or change the mode: automatic, ask, notify' },
  { command: 'settings', description: 'Mode, risk limits, assets and strategies' },
  { command: 'help', description: 'List the commands' },
];

export const HELP = [
  'Commands:',
  '/list - open positions',
  '/info BTC - one position in detail',
  '/stop BTC - close that position now',
  '/stop-all - close everything and halt new buys',
  '/mode - show the mode; /mode automatic, /mode ask or /mode notify to change it',
  '/settings - mode, risk limits, assets and strategies',
  'A position can be named BTC, BTC/USDT or binance:BTC/USDT.',
].join('\n');

/** Open positions (paper and real) with their latest price. */
function positions(trader) {
  const out = [];
  for (const p of Object.values(trader.executor.positions)) out.push({ ...p, live: false, last: trader.state[p.symbol]?.lastPrice || trader.executor.lastPrices[p.symbol] || p.entry });
  for (const p of Object.values(trader.live.positions)) out.push({ ...p, live: true, last: trader.state[p.symbol]?.lastPrice || p.entry });
  return out;
}

/** Positions matching what the user typed: the full id, the pair, or the base coin / stock symbol. */
function find(trader, query) {
  const q = query.trim().toUpperCase();
  const all = positions(trader);
  const exact = all.filter(p => p.symbol.toUpperCase() === q || pair(p.symbol).toUpperCase() === q);
  if (exact.length) return exact;
  return all.filter(p => pair(p.symbol).toUpperCase().split('/')[0] === q || p.symbol.toUpperCase().includes(q));
}

function line(p) {
  const pnl = (p.last - p.entry) * p.qty;
  return `${pair(p.symbol)} (${p.symbol.split(':')[0]}${p.live ? ', real money' : ''}): ${signedUsd(pnl)} (${pct(p.last / p.entry - 1)}), bought at ${num(p.entry)}, now ${num(p.last)}`;
}

/**
 * Handle one command text. Returns the reply text.
 * `ctx.pending` holds an action waiting for /confirm: { action, text, expires }.
 */
export async function handleCommand(text, trader, ctx = {}, now = Date.now()) {
  const [rawCmd, ...rest] = text.trim().split(/\s+/);
  const cmd = rawCmd.toLowerCase().replace(/@\w+$/, '').replace(/_/g, '-'); // "/list@MyBot", "/stop_all"
  const arg = rest.join(' ');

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
      return HELP;

    case '/list': {
      const all = positions(trader);
      if (!all.length) return `No open positions.\n${trader.accountLine()}`;
      return [`Open positions (${all.length}):`, ...all.map(p => `- ${line(p)}`), '', trader.accountLine()].join('\n');
    }

    case '/info': {
      if (!arg) return 'Which position? For example: /info BTC';
      const found = find(trader, arg);
      if (!found.length) return `No open position matches "${arg}". /list shows them.`;
      if (found.length > 1) return `"${arg}" matches ${found.length} positions; name one:\n${found.map(p => `- /info ${p.symbol}`).join('\n')}`;
      const p = found[0];
      const pnl = (p.last - p.entry) * p.qty;
      const st = trader.state[p.symbol];
      const lines = [
        `${pair(p.symbol)} on ${p.symbol.split(':')[0]}${p.live ? ' (real money)' : ' (paper)'}`,
        `Bought ${p.qty.toPrecision(6)} at ${num(p.entry)} on ${when(p.openedAt)}${p.leverage > 1 ? `, ${p.leverage}x leverage` : ''}`,
        `Now ${num(p.last)}: ${signedUsd(pnl)} (${pct(p.last / p.entry - 1)}), value ${usd(p.qty * p.last)}`,
        `Stop-loss ${p.stop ? num(p.stop) : 'none'}${p.trailingStopPct ? `, trailing ${(p.trailingStopPct * 100).toFixed(1)}% below the high of ${num(p.highest)}` : ''}${p.takeProfit ? `, take-profit ${num(p.takeProfit)}` : ''}`,
      ];
      if (st) lines.push(`Strategy: ${describeStrategy(getAssetParams(st.asset).strategy).label}, last signal ${st.lastSignal}, ${st.timeframe} candles`);
      const news = st && trader.news?.enabled ? trader.news.assess(st.asset) : null;
      if (news?.key && news.score !== null) lines.push(`News score ${news.score >= 0 ? '+' : ''}${news.score.toFixed(2)}${news.block ? ` (buys blocked: ${news.block})` : ''}`);
      lines.push(`Close it with /stop ${pair(p.symbol)}`);
      return lines.join('\n');
    }

    case '/stop': {
      if (!arg) return 'Which position? For example: /stop BTC. To close everything: /stop-all';
      const found = find(trader, arg);
      if (!found.length) return `No open position matches "${arg}". /list shows them.`;
      if (found.length > 1) return `"${arg}" matches ${found.length} positions; name one:\n${found.map(p => `- /stop ${p.symbol}`).join('\n')}`;
      const p = found[0];
      try {
        const t = await trader.closePosition(p.symbol);
        logger.warn(`[TELEGRAM] /stop ${p.symbol}`);
        if (p.live) return `Real-money sell of ${pair(p.symbol)} sent${t?.price ? ` and filled at ${num(t.price)}` : ''}${t?.pnl !== undefined ? `: ${signedUsd(t.pnl)}` : ''}.`;
        return `Closed ${pair(p.symbol)} at ${num(t.price)}: ${signedUsd(t.pnl)} after fees.\n${trader.accountLine()}`;
      } catch (err) {
        return `Could not close ${pair(p.symbol)}: ${err.message}`;
      }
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
          return `Closed ${plural(all.length, 'position')}${real ? ` (${real} with real money: sells sent)` : ''}. Trading is halted: new buys are blocked until you press Resume in the dashboard.\n${trader.accountLine()}`;
        },
      };
      return `This closes ${all.length === 1 ? 'your open position' : all.length ? `all ${all.length} open positions` : 'every position (none open now)'}${real ? ` (${real} with real money)` : ''} and halts new buys until you resume in the dashboard. Send /confirm within 60 seconds to do it.`;
    }

    case '/mode': {
      const current = getSettings().behavior;
      if (!arg) return `Mode: ${MODE_TEXT[current]}.\nChange it with /mode automatic, /mode ask or /mode notify.`;
      const next = MODES[arg.toLowerCase()];
      if (!next) return `Unknown mode "${arg}". Use /mode automatic, /mode ask or /mode notify.`;
      if (next === current) return `Already ${MODE_TEXT[current]}.`;
      const apply = () => {
        updateSettings({ behavior: next });
        trader.applySettings?.();
        logger.warn(`[TELEGRAM] mode changed to ${next}`);
        return `Mode is now ${MODE_TEXT[next]}.`;
      };
      if (next !== 'auto') return apply(); // safer modes need no confirmation
      ctx.pending = { expires: now + CONFIRM_MS, action: apply };
      const live = trader.live.status().assets.length;
      return `In automatic mode the bot buys and sells on its own${live ? `, including real money on ${live} asset(s)` : ''}. Send /confirm within 60 seconds to switch.`;
    }

    case '/settings': {
      const s = getSettings();
      const risk = trader.risk.getState();
      const r = { ...trader.portfolioLimits?.() };
      const p = (v, d = 1) => `${(v * 100).toFixed(d)}%`;
      const lines = [
        `Bot ${trader.running ? 'running' : 'stopped'}${risk.halted ? `, trading halted (${REASON[risk.haltReason] || risk.haltReason})` : ''}`,
        `Mode: ${MODE_TEXT[s.behavior]}`,
        `Leverage ${s.leverage}x`,
        `Risk per trade ${p(r.riskPerTradePct, 2)}, stop-loss ${r.stopAtrMult > 0 ? `${r.stopAtrMult}x the usual move` : p(r.stopLossPct)}, take-profit ${r.takeProfitPct ? p(r.takeProfitPct) : 'off'}, trailing ${r.trailingStopPct ? p(r.trailingStopPct) : 'off'}`,
        `Largest position ${p(r.maxPositionPct, 0)}, most in one market ${r.maxGroupExposurePct >= 1 ? 'off' : p(r.maxGroupExposurePct, 0)}, at most ${r.maxOpenPositions} open`,
        `Daily loss limit ${r.maxDailyLossPct ? p(r.maxDailyLossPct) : 'off'} (${risk.timezone}), drawdown limit ${r.maxDrawdownPct ? p(r.maxDrawdownPct, 0) : 'off'}`,
        trader.news?.enabled ? `News filter ${s.news.filter ? `on: block buys below ${s.news.minScore} or ${s.news.highRiskHours}h around high-risk events` : 'off (news shown only)'}` : 'News filter: off',
        '',
        `Assets (${trader.assets.length}):`,
        ...trader.assets.map(a => {
          const st = trader.state[a.id];
          return `- ${a.id}: ${describeStrategy(getAssetParams(a).strategy).label}, ${st?.timeframe || '?'} candles${trader.live.isLive(a.id) ? ', real money' : ''}`;
        }),
      ];
      return lines.join('\n');
    }

    default:
      return `Unknown command ${rawCmd}. /help lists the commands.`;
  }
}

/**
 * Long-polls the Bot API (getUpdates) and answers commands from the connected chat.
 * Runs only while Telegram is set up (token + chat) and TELEGRAM_COMMANDS is on.
 */
export class TelegramCommands {
  constructor({ notifier, trader, enabled = true, now = () => Date.now() }) {
    this.notifier = notifier;
    this.trader = trader;
    this.enabled = enabled;
    this.now = now;
    this.offset = null;
    this.running = false;
    this.ctx = { pending: null };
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
      await this.notifier.call('setMyCommands', { commands: MENU });
    } catch (err) {
      logger.warn(`[TELEGRAM] could not set the command menu: ${err.message}`);
    }
  }

  /** One getUpdates round: answer every new command from the connected chat. */
  async poll(timeout = 0) {
    const updates = await this.notifier.call('getUpdates', {
      offset: this.offset ?? undefined, timeout, allowed_updates: ['message', 'channel_post'],
    }, (timeout + 10) * 1000);
    for (const u of updates || []) {
      this.offset = u.update_id + 1;
      const msg = u.message || u.channel_post;
      if (msg?.chat) this.notifier.noteChat?.(msg.chat); // lets the dashboard's Connect find a new chat
      if (!msg?.text?.startsWith('/')) continue;
      const chatId = String(msg.chat.id);
      if (chatId !== String(this.notifier.chatId)) {
        if (!this.ignored.has(chatId)) { this.ignored.add(chatId); logger.warn(`[TELEGRAM] ignored a command from chat ${chatId}: only the connected chat may send commands`); }
        continue;
      }
      if (msg.date && this.startedAt && msg.date < this.startedAt - 5) continue; // sent while the bot was off: not replayed
      let reply;
      try {
        reply = await handleCommand(msg.text, this.trader, this.ctx, this.now());
      } catch (err) {
        reply = `Something went wrong: ${err.message}`;
      }
      this.lastCommandAt = this.now();
      logger.info(`[TELEGRAM] command ${msg.text.split(/\s+/)[0]}`);
      await this.notifier.reply(reply);
    }
  }

  status() {
    return { enabled: this.enabled, running: this.running, lastCommandAt: this.lastCommandAt, lastError: this.lastError };
  }
}
