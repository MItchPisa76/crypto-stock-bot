import logger from '../logger.js';
import { getSettings } from '../settings.js';

/** What can trigger an alert: a signal in "alerts only" mode, an order waiting for approval, a buy or sell that happened. */
export const ALERT_EVENTS = ['signal', 'approval', 'trade'];

const HOUR = 3_600_000;

/**
 * Shared by every alert channel (email, Telegram): alerts that arrive close together are sent as one
 * message, at most `opts.maxPerHour` messages go out (the rest are counted and mentioned in the next one),
 * and a failed send is logged and shown in the dashboard, never thrown into the trading loop.
 * Subclasses set `channel` (the settings key) and implement `configured`, `deliver(items, extra)` and `sendTest()`.
 */
export class BatchNotifier {
  constructor({ channel, label, opts, now = () => Date.now(), demo = false }) {
    this.channel = channel;
    this.label = label;
    this.opts = opts;
    this.now = now;
    this.demo = demo;
    this.queue = [];
    this.timer = null;
    this.sentAt = []; // send times in the last hour
    this.dropped = 0;
    this.lastSentAt = null;
    this.lastError = null;
    this.footer = null; // optional () => string, added to every message when it is sent (e.g. the account value)
  }

  get configured() { return false; }

  /** The footer line, worked out now (so it is the latest value), or null. Never throws. */
  footerLine() {
    try { return this.footer?.() || null; } catch { return null; }
  }

  prefs() {
    return getSettings()[this.channel];
  }

  wants(event) {
    const p = this.prefs();
    return this.configured && p.on && p.events.includes(event);
  }

  /** Queue one alert: `line` is a sentence for the body, `short` a few words for a subject or title. */
  notify(event, { short, line }) {
    if (!this.wants(event)) return false;
    this.queue.push({ event, short, line, time: this.now() });
    if (!this.timer) {
      this.timer = setTimeout(() => { this.timer = null; this.flush().catch(() => {}); }, this.opts.batchMs);
      this.timer.unref?.();
    }
    return true;
  }

  underLimit() {
    const t = this.now();
    this.sentAt = this.sentAt.filter(s => t - s < HOUR);
    return this.sentAt.length < this.opts.maxPerHour;
  }

  sent() {
    this.sentAt.push(this.now());
    this.lastSentAt = this.now();
    this.lastError = null;
  }

  failed(err) {
    this.lastError = { message: err.message, time: this.now() };
  }

  /** Common text pieces for a batch. */
  compose(items) {
    const tag = this.demo ? '[Bot demo]' : '[Bot]';
    const title = items.length === 1
      ? `${tag} ${items[0].short}`
      : `${tag} ${items.length} alerts: ${items.slice(0, 3).map(i => i.short).join(', ')}${items.length > 3 ? '…' : ''}`;
    const lines = items.map(i => `${new Date(i.time).toISOString().slice(11, 16)} UTC  ${i.line}`);
    if (this.dropped) lines.push('', `${this.dropped} earlier alert(s) were not sent because of the limit of ${this.opts.maxPerHour} messages per hour.`);
    const foot = this.footerLine();
    if (foot) lines.push('', foot);
    if (this.demo) lines.push('', 'Demo mode: these prices are made up.');
    if (this.opts.dashboardUrl) lines.push('', `Dashboard: ${this.opts.dashboardUrl}`);
    return { title, lines };
  }

  /** Send everything queued as one message (called by the batch timer). Returns the title, or null. */
  async flush() {
    if (!this.queue.length) return null;
    const items = this.queue.splice(0);
    if (!this.underLimit()) {
      this.dropped += items.length;
      logger.warn(`[${this.label.toUpperCase()}] ${items.length} alert(s) not sent: limit of ${this.opts.maxPerHour} per hour reached`);
      return null;
    }
    const { title, lines } = this.compose(items);
    try {
      await this.deliver(title, lines);
      this.sent();
      this.dropped = 0;
      logger.info(`[${this.label.toUpperCase()}] sent "${title}"`);
      return title;
    } catch (err) {
      this.failed(err);
      logger.error(`[${this.label.toUpperCase()}] could not send "${title}": ${err.message}`);
      return null;
    }
  }

  /** Send one message now, outside the batching and the hourly cap (the daily summary). Throws on failure. */
  async sendNow(title, lines) {
    if (!this.configured) throw new Error('not set up');
    try {
      await this.deliver(title, lines);
      this.sent();
    } catch (err) {
      this.failed(err);
      throw err;
    }
  }

  status() {
    const p = this.prefs();
    this.underLimit();
    return {
      configured: this.configured,
      on: p.on,
      events: p.events,
      daily: p.daily,
      maxPerHour: this.opts.maxPerHour,
      sentLastHour: this.sentAt.length,
      lastSentAt: this.lastSentAt,
      lastError: this.lastError,
    };
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
