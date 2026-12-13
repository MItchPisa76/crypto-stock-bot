import logger from '../../logger.js';
import { getSettings } from '../../settings.js';

const MIN = 60_000;
const DAY = 86_400_000;

// time zones live in utils/tz.js (also used by the daily loss limit)
import { validTimeZone, zonedParts, dayKey, startOfDay } from '../../utils/tz.js';
import { priceIn, signedIn, signedUsd, usdAbs } from '../../utils/money.js';
export { validTimeZone, zonedParts, dayKey, startOfDay };

// ---------- the summary text ----------

const usd = usdAbs;
const signed = signedUsd;
const pctOf = (v, base) => (base ? `${v >= 0 ? '+' : '-'}${Math.abs((v / base) * 100).toFixed(2)}%` : '');
const pair = (id) => id.split(':').slice(1).join(':');
const REASON = { signal: 'sell signal', 'stop-loss': 'stop-loss', 'take-profit': 'take-profit', 'take-profit-run': 'take-profit, after the rise', 'trailing-stop': 'trailing stop', liquidation: 'liquidation', manual: 'closed by you', 'market-close': 'before the market close', panic: 'close everything', external: 'sold outside the bot' };

/**
 * Build the end-of-day summary for the day containing `now` (in `tz`).
 * `trader` is the plugin handle (src/core/traderHandle.js): it reads the paper account, the account-value
 * history, the halt state and a real-money summary; it changes nothing. Returns { day, title, lines }.
 */
/** Profit of an open position after its buy fee and about what selling now would cost (the sell at the buy fee's rate). */
function netIfSold(p, last, pnl) {
  const sellFee = p.entryFee > 0 && p.entry > 0 ? p.entryFee * (last / p.entry) : 0;
  return pnl - (p.entryFee || 0) - sellFee;
}

export function buildDailySummary(trader, { now = Date.now(), tz }) {
  const from = startOfDay(now, tz);
  const day = dayKey(now, tz);
  const label = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(now));
  const ex = trader.paperAccount();
  const stats = ex.stats;
  const equity = stats.equity;
  const start = ex.startingEquity;

  // value at the start of the day: last recorded point before midnight, else the first one today, else the starting balance
  const pts = trader.equityPoints(from - 7 * DAY, now);
  const before = pts.filter(p => p.t < from);
  const today = pts.filter(p => p.t >= from);
  const open = before.length ? before[before.length - 1].v : today.length ? today[0].v : start;
  const lo = Math.min(equity, ...today.map(p => p.lo));
  const hi = Math.max(equity, ...today.map(p => p.hi));
  const change = equity - open;

  const lines = [`Daily summary for ${label} (${tz})`, ''];
  lines.push(`Account value ${usd(equity)}`);
  lines.push(`Today: ${signed(change)} (${pctOf(change, open)}), from ${usd(open)}`);
  lines.push(`Since the start: ${signed(equity - start)} (${pctOf(equity - start, start)})`);
  if (today.length) lines.push(`Today's range: low ${usd(lo)}, high ${usd(hi)}`);

  // paper trades of the day (clock time `at`; older trades only have the candle time)
  const when = (t) => t.at ?? t.time ?? 0;
  const trades = ex.trades.filter(t => when(t) >= from && when(t) <= now);
  const buys = trades.filter(t => t.side === 'buy');
  const sells = trades.filter(t => t.side === 'sell');
  lines.push('');
  if (!trades.length) lines.push('No trades today.');
  else {
    lines.push(`Trades today: ${trades.length} (${buys.length} ${buys.length === 1 ? 'buy' : 'buys'}, ${sells.length} ${sells.length === 1 ? 'sell' : 'sells'})`);
    lines.push(`Fees paid today: ${usd(trades.reduce((sum, t) => sum + (t.fee || 0), 0))}`);
    if (sells.length) {
      const won = sells.filter(t => t.pnl > 0).length;
      const realized = sells.reduce((s, t) => s + t.pnl, 0);
      // a sell's pnl is already after both fees; its buy fee is on the buy before it (maybe on an earlier day)
      const buyFee = (sell) => ex.trades.filter(t => t.side === 'buy' && t.symbol === sell.symbol && when(t) <= when(sell)).at(-1)?.fee || 0;
      const buyFees = sells.reduce((s, t) => s + buyFee(t), 0);
      const sellFees = sells.reduce((s, t) => s + (t.fee || 0), 0);
      lines.push(`Closed: ${sells.length}, won ${won}, lost ${sells.length - won}. Trade profit ${signed(realized + buyFees + sellFees)}, fees ${usd(buyFees + sellFees)} (buy ${usd(buyFees)}, sell ${usd(sellFees)}), net profit ${signed(realized)}`);
      const sorted = [...sells].sort((a, b) => b.pnl - a.pnl);
      const fmt = (t) => `${pair(t.symbol)} ${signed(t.pnl)} (${REASON[t.reason] || t.reason})`;
      lines.push(sells.length > 1 ? `Best: ${fmt(sorted[0])}. Worst: ${fmt(sorted[sorted.length - 1])}` : `Trade: ${fmt(sorted[0])}`);
    }
  }

  const positions = ex.positions;
  lines.push('');
  if (!positions.length) lines.push(`No open positions. Cash ${usd(stats.cash)}`);
  else {
    lines.push(`Open positions (${positions.length}), cash ${usd(stats.cash)}:`);
    for (const p of positions) {
      const last = ex.lastPrices[p.symbol] ?? p.entry;
      const pnl = (last - p.entry) * p.qty;
      lines.push(`- ${pair(p.symbol)}: bought at ${priceIn(p.entry, p.symbol)}, now ${priceIn(last, p.symbol)}, ${signedIn(pnl, p.symbol)} (${pctOf(last - p.entry, p.entry)})${p.stop ? `, stop ${priceIn(p.stop, p.symbol)}` : ''}, net ${signedIn(netIfSold(p, last, pnl), p.symbol)} if sold now`);
    }
  }

  const live = trader.realMoneySummary();
  if (live.assets.length) {
    lines.push('', `Real money${live.sandbox ? ' (exchange test account)' : ''} today: net profit ${signed(live.todayRealized)} (after fees), ${live.open} open, on ${live.assets.map(pair).join(', ')}`);
  }

  const risk = trader.haltState();
  const s = getSettings();
  const mode = { auto: 'trades automatically', approve: 'asks before each trade', signals: 'alerts only' }[s.behavior] || s.behavior;
  lines.push('', `Bot: ${trader.running() ? 'running' : 'stopped'}, ${mode}${risk.halted ? `. Trading is halted (${risk.haltReason === 'daily-loss' ? 'daily loss limit' : risk.haltReason === 'max-drawdown' ? 'drawdown limit' : 'stopped by you'})` : ''}.`);

  const tag = trader.demo() ? '[Bot demo]' : '[Bot]';
  const title = `${tag} Daily summary ${new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric' }).format(new Date(now))}: ${signed(change)} (${pctOf(change, open)})`;
  return { day, title, lines };
}

// ---------- the schedule ----------

/**
 * Sends the summary once a day at `getSettings().daily.time` (HH:MM in `tz`) to every channel
 * whose daily summary is switched on. If the bot was off at that time, it is sent when it starts
 * later the same day; a missed day is not sent the next day. `lastDay` is saved with the state,
 * so a restart never sends the same day twice.
 */
export class DailySummary {
  constructor({ trader, channels, tz, now = () => Date.now() }) {
    this.trader = trader;
    this.channels = channels; // alert channels { channel, label, configured, prefs(), sendNow() }: email, Telegram
    this.tz = tz;
    this.now = now;
    this.lastDay = null;
    this.lastSentAt = null;
    this.lastError = null;
    this.timer = null;
  }

  start(everyMs = 30_000) {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick().catch(() => {}), everyMs);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  /** Channels that would get it now (set up, switched on, daily summary on). */
  targets() {
    return this.channels.filter(c => c.configured && c.prefs().on && c.prefs().daily);
  }

  due(t = this.now()) {
    const [h, m] = getSettings().daily.time.split(':').map(Number);
    const p = zonedParts(t, this.tz);
    return dayKey(t, this.tz) !== this.lastDay && p.hh * 60 + p.mm >= h * 60 + m;
  }

  async tick() {
    const t = this.now();
    if (!this.due(t)) return null;
    this.lastDay = dayKey(t, this.tz); // mark first: a slow or failed send is not retried every 30 seconds
    this.trader.saveSoon?.();
    if (!this.targets().length) return null;
    return this.send(t);
  }

  /** Build and send now (also the dashboard's "Send now"). Returns the channels it went to. */
  async send(t = this.now()) {
    const targets = this.targets();
    if (!targets.length) throw new Error('Turn on the daily summary for email or Telegram first (and set that channel up).');
    const { title, lines } = buildDailySummary(this.trader, { now: t, tz: this.tz });
    const sent = [];
    const errors = [];
    for (const c of targets) {
      try { await c.sendNow(title, lines); sent.push(c.channel); } catch (err) { errors.push(`${c.label}: ${err.message}`); }
    }
    this.lastError = errors.length ? { message: errors.join('; '), time: t } : null;
    if (sent.length) this.lastSentAt = t;
    logger.info(`[DAILY] summary ${sent.length ? `sent by ${sent.join(' and ')}` : 'not sent'}${errors.length ? ` (${errors.join('; ')})` : ''}`);
    if (!sent.length) throw new Error(`Could not send the daily summary: ${errors.join('; ')}`);
    return sent;
  }

  status() {
    const d = getSettings().daily;
    return {
      time: d.time,
      tz: this.tz,
      lastDay: this.lastDay,
      lastSentAt: this.lastSentAt,
      lastError: this.lastError,
      channels: Object.fromEntries(this.channels.map(c => [c.channel, { configured: c.configured, on: c.prefs().on, daily: c.prefs().daily }])),
    };
  }
}

export { MIN };
