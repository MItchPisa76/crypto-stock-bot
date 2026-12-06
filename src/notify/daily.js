import logger from '../logger.js';
import { getSettings } from '../settings.js';

const MIN = 60_000;
const DAY = 86_400_000;

// ---------- time zones (no dependency: Intl only) ----------

export function validTimeZone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

/** Calendar parts of `t` in `tz`. */
export function zonedParts(t, tz) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day, hh: p.hour, mm: p.minute, ss: p.second };
}

/** Day key "2026-12-06" of `t` in `tz`. */
export function dayKey(t, tz) {
  const p = zonedParts(t, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** Timestamp of midnight at the start of `t`'s day in `tz` (DST-safe). */
export function startOfDay(t, tz) {
  const p = zonedParts(t, tz);
  const wall = Date.UTC(p.y, p.m - 1, p.d);
  const offsetAt = (ts) => { const q = zonedParts(ts, tz); return Date.UTC(q.y, q.m - 1, q.d, q.hh, q.mm, q.ss) - Math.floor(ts / 1000) * 1000; };
  let guess = wall - offsetAt(wall);
  guess = wall - offsetAt(guess);
  return guess;
}

// ---------- the summary text ----------

const usd = (v) => `$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (v) => `${v >= 0 ? '+' : '-'}${usd(v)}`;
const pctOf = (v, base) => (base ? `${v >= 0 ? '+' : '-'}${Math.abs((v / base) * 100).toFixed(2)}%` : '');
const num = (p) => (p >= 1000 ? p.toLocaleString('en-US', { maximumFractionDigits: 2 }) : p >= 1 ? p.toFixed(p >= 100 ? 2 : 4) : p.toPrecision(4));
const pair = (id) => id.split(':').slice(1).join(':');
const REASON = { signal: 'sell signal', 'stop-loss': 'stop-loss', 'take-profit': 'take-profit', 'trailing-stop': 'trailing stop', liquidation: 'liquidation', manual: 'closed by you', panic: 'close everything', external: 'sold outside the bot' };

/**
 * Build the end-of-day summary for the day containing `now` (in `tz`).
 * Reads the trader's paper account, history, risk state and real-money desk; changes nothing.
 * Returns { day, title, lines }.
 */
export function buildDailySummary(trader, { now = Date.now(), tz }) {
  const from = startOfDay(now, tz);
  const day = dayKey(now, tz);
  const label = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(now));
  const ex = trader.executor;
  const stats = ex.getStats();
  const equity = stats.equity;
  const start = ex.startingEquity;

  // value at the start of the day: last recorded point before midnight, else the first one today, else the starting balance
  const pts = trader.history.range(from - 7 * DAY, now, 100_000);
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
      lines.push(`Closed: ${sells.length}, won ${won}, lost ${sells.length - won}. Realized ${signed(realized)} (after their fees)`);
      const sorted = [...sells].sort((a, b) => b.pnl - a.pnl);
      const fmt = (t) => `${pair(t.symbol)} ${signed(t.pnl)} (${REASON[t.reason] || t.reason})`;
      lines.push(sells.length > 1 ? `Best: ${fmt(sorted[0])}. Worst: ${fmt(sorted[sorted.length - 1])}` : `Trade: ${fmt(sorted[0])}`);
    }
  }

  const positions = Object.values(ex.positions);
  lines.push('');
  if (!positions.length) lines.push(`No open positions. Cash ${usd(stats.cash)}`);
  else {
    lines.push(`Open positions (${positions.length}), cash ${usd(stats.cash)}:`);
    for (const p of positions) {
      const last = ex.lastPrices[p.symbol] ?? p.entry;
      const pnl = (last - p.entry) * p.qty;
      lines.push(`- ${pair(p.symbol)}: bought at ${num(p.entry)}, now ${num(last)}, ${signed(pnl)} (${pctOf(last - p.entry, p.entry)})${p.stop ? `, stop ${num(p.stop)}` : ''}`);
    }
  }

  const live = trader.live.status();
  if (live.assets.length) {
    lines.push('', `Real money${live.sandbox ? ' (exchange test account)' : ''} today: ${signed(live.todayRealized || 0)}, ${trader.live.openCount()} open, on ${live.assets.map(pair).join(', ')}`);
  }

  const risk = trader.risk.getState();
  const s = getSettings();
  const mode = { auto: 'trades automatically', approve: 'asks before each trade', signals: 'alerts only' }[s.behavior] || s.behavior;
  lines.push('', `Bot: ${trader.running ? 'running' : 'stopped'}, ${mode}${risk.halted ? `. Trading is halted (${risk.haltReason === 'daily-loss' ? 'daily loss limit' : risk.haltReason === 'max-drawdown' ? 'drawdown limit' : 'stopped by you'})` : ''}.`);

  const tag = trader.demo ? '[Bot demo]' : '[Bot]';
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
    this.channels = channels; // [EmailNotifier, TelegramNotifier]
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
