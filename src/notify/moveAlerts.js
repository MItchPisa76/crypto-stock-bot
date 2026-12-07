import logger from '../logger.js';
import { getSettings } from '../settings.js';
import { priceIn, signedIn, usd, signedUsd } from '../utils/money.js';

/**
 * Telegram profit alerts with a Close button.
 *
 * For every open position (paper and real money) the profit is (price / buy price - 1) x leverage, before
 * fees: the same number as the "In position" chip in the dashboard. In the `account` mode the account value
 * is compared with its value at the start of the day (the daily loss limit's start, in your time zone).
 *
 * Modes (settings.telegram.moves):
 *   gainLoss  red when the profit falls below -lossPct, green when it rises above +gainPct
 *   recover   red below -lossPct, green when it is back above -lossPct
 *   account   red / green as gainLoss, on the account; the button closes everything (asks again)
 *
 * Each alert fires once when the line is crossed. To fire again the value must first move back by a
 * quarter of the threshold, so a price sitting on the line does not send a stream of messages. When a
 * position (or the day) is first seen its side of the line is recorded without an alert, so a restart
 * does not send a burst. Messages go out at once, within the Telegram limit of messages per hour.
 *
 * Buttons (Telegram Bot API, inline keyboard): callback_data "c:<token>" closes one position,
 * "a:<token>" asks to close everything, "y:<token>" confirms. Tokens live in memory only and name the
 * exact position (symbol + opening time), so an old button never closes a newer position; after a
 * restart old buttons answer "use /stop".
 */

const BAND = 0.25; // part of the threshold the value must move back before the same alert can fire again
const CONFIRM_MS = 60_000;
const MAX_TOKENS = 200;
const pair = (id) => id.split(':').slice(1).join(':');
const pctTxt = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(2)}%`;

/**
 * Next zone ('loss' | 'mid' | 'gain') and the alert to send (null, 'red', 'green').
 * `prev` null = first sight: the zone is recorded without an alert.
 */
export function nextZone(prev, value, { mode, lossPct, gainPct }) {
  const L = lossPct; const G = gainPct;
  const plain = value < -L ? 'loss' : (mode !== 'recover' && value > G) ? 'gain' : 'mid';
  if (prev === null || prev === undefined) return { zone: plain, alert: null };
  if (mode === 'recover') {
    if (prev === 'loss') return value > -L + BAND * L ? { zone: 'mid', alert: 'green' } : { zone: 'loss', alert: null };
    return value < -L ? { zone: 'loss', alert: 'red' } : { zone: 'mid', alert: null };
  }
  // gainLoss / account
  if (value < -L && prev !== 'loss') return { zone: 'loss', alert: 'red' };
  if (value > G && prev !== 'gain') return { zone: 'gain', alert: 'green' };
  if (prev === 'loss' && value > -L + BAND * L) return { zone: 'mid', alert: null };
  if (prev === 'gain' && value < G - BAND * G) return { zone: 'mid', alert: null };
  return { zone: prev, alert: null };
}

export class MoveAlerts {
  constructor({ trader, telegram, now = () => Date.now() }) {
    this.trader = trader;
    this.telegram = telegram;
    this.now = now;
    this.zones = new Map(); // key -> zone
    this.tokens = new Map(); // token -> { kind: 'close' | 'all' | 'confirm', symbol, openedAt, expires }
    this.seq = 0;
    this.sending = Promise.resolve();
    this.last = null; // { at, text } of the latest alert, for the dashboard
  }

  prefs() { return getSettings().telegram.moves; }

  get active() {
    const s = getSettings().telegram;
    return !!(this.telegram.configured && s.on && s.moves?.on);
  }

  /** Open positions (paper and real money) with their latest price and profit. */
  positions() {
    const t = this.trader;
    const out = [];
    for (const p of Object.values(t.executor.positions)) out.push({ ...p, live: false, last: t.state[p.symbol]?.lastPrice || t.executor.lastPrices[p.symbol] || p.entry });
    for (const p of Object.values(t.live.positions)) out.push({ ...p, live: true, last: t.state[p.symbol]?.lastPrice || p.entry });
    return out.filter(p => p.entry > 0 && p.last > 0).map(p => ({ ...p, pnlPct: (p.last / p.entry - 1) * (p.leverage || 1) }));
  }

  /** Look at every position (or the account) and send the alerts due. Called on every dashboard update. */
  check() {
    if (!this.active) return [];
    const m = this.prefs();
    const sent = [];
    if (m.mode === 'account') {
      const risk = this.trader.risk.getState();
      const start = risk.dayStartEquity;
      const equity = this.trader.executor.getEquity();
      if (!(start > 0)) return sent;
      const key = `account|${risk.dayKey ?? ''}`;
      const value = equity / start - 1;
      const r = nextZone(this.zones.has(key) ? this.zones.get(key) : null, value, m);
      this.#forget('account|', key);
      this.zones.set(key, r.zone);
      if (r.alert) sent.push(this.#send(this.#accountMessage(r.alert, value, equity, start, m)));
      return sent;
    }
    const keys = new Set();
    for (const p of this.positions()) {
      const key = `${p.symbol}|${p.openedAt}`;
      keys.add(key);
      const r = nextZone(this.zones.has(key) ? this.zones.get(key) : null, p.pnlPct, m);
      this.zones.set(key, r.zone);
      if (r.alert) sent.push(this.#send(this.#positionMessage(r.alert, p, m)));
    }
    for (const k of [...this.zones.keys()]) if (!k.startsWith('account|') && !keys.has(k)) this.zones.delete(k); // closed positions
    return sent;
  }

  #forget(prefix, keep) {
    for (const k of [...this.zones.keys()]) if (k.startsWith(prefix) && k !== keep) this.zones.delete(k);
  }

  #token(entry) {
    const tok = (++this.seq).toString(36);
    this.tokens.set(tok, entry);
    while (this.tokens.size > MAX_TOKENS) this.tokens.delete(this.tokens.keys().next().value);
    return tok;
  }

  #positionMessage(alert, p, m) {
    const money = (p.last - p.entry) * p.qty;
    const red = alert === 'red';
    const line = red
      ? (m.mode === 'recover' ? `fell below ${pctTxt(-m.lossPct)}` : `is losing: below ${pctTxt(-m.lossPct)}`)
      : (m.mode === 'recover' ? `is back above ${pctTxt(-m.lossPct)}` : `is winning: above ${pctTxt(m.gainPct)}`);
    const text = [
      `${red ? '🔴' : '🟢'} ${pair(p.symbol)} ${line}`,
      `${pctTxt(p.pnlPct)} (${signedIn(money, p.symbol)}) since the buy at ${priceIn(p.entry, p.symbol)}, now ${priceIn(p.last, p.symbol)}${p.leverage > 1 ? `, ${p.leverage}x leverage` : ''}. ${p.live ? 'Real money.' : 'Paper.'} Before fees.`,
    ].join('\n');
    const tok = this.#token({ kind: 'close', symbol: p.symbol, openedAt: p.openedAt });
    const button = { text: `Close ${pair(p.symbol)}${p.live ? ' (real money)' : ''}`, callback_data: `c:${tok}`, style: red ? 'danger' : 'success' };
    return { text, button, log: `${alert} ${p.symbol} ${pctTxt(p.pnlPct)}` };
  }

  #accountMessage(alert, value, equity, start, m) {
    const red = alert === 'red';
    const n = this.positions().length;
    const text = [
      `${red ? '🔴' : '🟢'} Account ${red ? `down more than ${pctTxt(-m.lossPct)}` : `up more than ${pctTxt(m.gainPct)}`} today`,
      `${pctTxt(value)} (${signedUsd(equity - start)}) since the start of the day: ${usd(equity)}, ${n} open ${n === 1 ? 'position' : 'positions'}.`,
    ].join('\n');
    const tok = this.#token({ kind: 'all' });
    const button = { text: 'Close everything', callback_data: `a:${tok}`, style: red ? 'danger' : 'success' };
    return { text, button, log: `${alert} account ${pctTxt(value)}` };
  }

  #send({ text, button, log }) {
    if (!this.telegram.underLimit()) {
      logger.warn(`[TELEGRAM] profit alert not sent (limit of ${this.telegram.opts.maxPerHour} messages per hour): ${log}`);
      return null;
    }
    const foot = this.telegram.footerLine?.();
    const body = `${this.telegram.demo ? '[Bot demo] ' : ''}${text}${foot ? `\n\n${foot}` : ''}`;
    this.last = { at: this.now(), text };
    this.sending = this.sending.then(async () => {
      try {
        await this.telegram.call('sendMessage', { chat_id: this.telegram.chatId, text: body, disable_web_page_preview: true, reply_markup: { inline_keyboard: [[button]] } });
        this.telegram.sent();
        logger.info(`[TELEGRAM] profit alert: ${log}`);
      } catch (err) {
        this.telegram.failed(err);
        logger.error(`[TELEGRAM] could not send a profit alert: ${err.message}`);
      }
    });
    return this.sending;
  }

  /**
   * A tap on one of the buttons. Returns { toast, reply }: `toast` for answerCallbackQuery (short),
   * `reply` a message to send (or null), `confirm` an optional button for the reply.
   */
  async onButton(data, handleCommand) {
    const m = /^([cay]):([a-z0-9]{1,12})$/.exec(String(data || ''));
    if (!m) return { toast: 'Unknown button', reply: null };
    const entry = this.tokens.get(m[2]);
    if (!entry) return { toast: 'This button has expired', reply: 'This button is from before the bot restarted (or too old). Use /list, then /stop BTC or /stop_all.' };
    if (m[1] === 'c' && entry.kind === 'close') {
      this.tokens.delete(m[2]);
      const pos = this.trader.executor.positions[entry.symbol] || this.trader.live.positions[entry.symbol];
      if (!pos || pos.openedAt !== entry.openedAt) return { toast: 'Already closed', reply: `${pair(entry.symbol)}: that position is already closed.` };
      const reply = await handleCommand(`/stop ${entry.symbol}`);
      logger.warn(`[TELEGRAM] Close button: ${entry.symbol}`);
      return { toast: `Closing ${pair(entry.symbol)}`, reply };
    }
    if (m[1] === 'a' && entry.kind === 'all') {
      const n = this.positions();
      const real = n.filter(p => p.live).length;
      const tok = this.#token({ kind: 'confirm', expires: this.now() + CONFIRM_MS });
      return {
        toast: 'Confirm to close everything',
        reply: `This closes ${n.length === 1 ? 'your open position' : n.length ? `all ${n.length} open positions` : 'every position (none open now)'}${real ? ` (${real} with real money)` : ''} and halts new buys until you press Resume in the dashboard. Tap below within 60 seconds to do it.`,
        confirm: { text: 'Yes, close everything', callback_data: `y:${tok}`, style: 'danger' },
      };
    }
    if (m[1] === 'y' && entry.kind === 'confirm') {
      this.tokens.delete(m[2]);
      if (entry.expires < this.now()) return { toast: 'Too late', reply: 'That confirmation expired (60 seconds). Nothing was closed.' };
      const n = this.positions();
      const real = n.filter(p => p.live).length;
      this.trader.panic();
      logger.warn('[TELEGRAM] Close everything button confirmed');
      return { toast: 'Closing everything', reply: `${n.length ? `Closed ${n.length} ${n.length === 1 ? 'position' : 'positions'}` : 'No positions were open'}${real ? ` (${real} with real money: sells sent)` : ''}. Trading is halted: new buys are blocked until you press Resume in the dashboard.\n${this.trader.accountLine()}` };
    }
    return { toast: 'Unknown button', reply: null };
  }

  status() {
    return { ...this.prefs(), active: this.active, last: this.last };
  }
}
