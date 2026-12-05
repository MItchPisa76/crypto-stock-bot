import nodemailer from 'nodemailer';
import config from '../config.js';
import logger from '../logger.js';
import { getSettings } from '../settings.js';

/** What can trigger an email: a signal in "alerts only" mode, an order waiting for approval, a buy or sell that happened. */
export const EMAIL_EVENTS = ['signal', 'approval', 'trade'];

const HOUR = 3_600_000;

/**
 * Email alerts over SMTP (Gmail by default). Events that arrive close together are sent as one email,
 * and at most `maxPerHour` emails go out; the rest are counted and mentioned in the next email.
 * Sending never blocks or breaks trading: errors are logged and shown in the dashboard.
 */
export class EmailNotifier {
  constructor({ opts = config.email, transport = null, now = () => Date.now(), demo = config.demo } = {}) {
    this.opts = opts;
    this.transport = transport;
    this.now = now;
    this.demo = demo;
    this.queue = [];
    this.timer = null;
    this.sentAt = []; // send times in the last hour
    this.dropped = 0;
    this.lastSentAt = null;
    this.lastError = null;
  }

  get configured() {
    return !!(this.opts.user && this.opts.pass && this.opts.to);
  }

  #prefs() {
    return getSettings().email;
  }

  wants(event) {
    const p = this.#prefs();
    return this.configured && p.on && p.events.includes(event);
  }

  /** Queue one alert: `line` is a sentence for the email body, `short` a few words for the subject. */
  notify(event, { short, line }) {
    if (!this.wants(event)) return false;
    this.queue.push({ event, short, line, time: this.now() });
    if (!this.timer) {
      this.timer = setTimeout(() => { this.timer = null; this.flush().catch(() => {}); }, this.opts.batchMs);
      this.timer.unref?.();
    }
    return true;
  }

  #transport() {
    if (!this.transport) {
      const { host, port, user, pass } = this.opts;
      this.transport = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
    }
    return this.transport;
  }

  #underLimit() {
    const t = this.now();
    this.sentAt = this.sentAt.filter(s => t - s < HOUR);
    return this.sentAt.length < this.opts.maxPerHour;
  }

  async #send(subject, text) {
    await this.#transport().sendMail({ from: this.opts.from, to: this.opts.to, subject, text });
    this.sentAt.push(this.now());
    this.lastSentAt = this.now();
    this.lastError = null;
  }

  /** Send everything queued as one email (called by the batch timer). */
  async flush() {
    if (!this.queue.length) return null;
    const items = this.queue.splice(0);
    if (!this.#underLimit()) {
      this.dropped += items.length;
      logger.warn(`[EMAIL] ${items.length} alert(s) not emailed: limit of ${this.opts.maxPerHour} emails per hour reached`);
      return null;
    }
    const tag = this.demo ? '[Bot demo]' : '[Bot]';
    const subject = items.length === 1
      ? `${tag} ${items[0].short}`
      : `${tag} ${items.length} alerts: ${items.slice(0, 3).map(i => i.short).join(', ')}${items.length > 3 ? '…' : ''}`;
    const lines = items.map(i => `${new Date(i.time).toISOString().slice(11, 16)} UTC  ${i.line}`);
    if (this.dropped) lines.push('', `${this.dropped} earlier alert(s) were not emailed because of the limit of ${this.opts.maxPerHour} emails per hour.`);
    if (this.demo) lines.push('', 'Demo mode: these prices are made up.');
    if (this.opts.dashboardUrl) lines.push('', `Dashboard: ${this.opts.dashboardUrl}`);
    lines.push('', 'Sent by crypto-stock-bot. Turn these emails off in the dashboard: Settings, Email alerts.');
    try {
      await this.#send(subject, lines.join('\n'));
      this.dropped = 0;
      logger.info(`[EMAIL] sent "${subject}" to ${this.opts.to}`);
      return subject;
    } catch (err) {
      this.lastError = { message: err.message, time: this.now() };
      logger.error(`[EMAIL] could not send "${subject}": ${err.message}`);
      return null;
    }
  }

  /** Dashboard "Send a test email" button. Throws a readable error. */
  async sendTest() {
    if (!this.configured) throw new Error('Email is not set up: add SMTP_USER, SMTP_PASS and EMAIL_TO to your .env file and restart.');
    try {
      await this.#send(`${this.demo ? '[Bot demo]' : '[Bot]'} Test email`, 'Email alerts from crypto-stock-bot work.\n\nYou will get an email for the events you picked in Settings, Email alerts.');
    } catch (err) {
      this.lastError = { message: err.message, time: this.now() };
      const hint = /535|Username and Password not accepted|Invalid login/i.test(err.message)
        ? ' For Gmail, SMTP_PASS must be an app password (Google account, Security, 2-Step Verification, App passwords), not your normal password.'
        : '';
      throw new Error(`Could not send the test email: ${err.message}.${hint}`);
    }
    logger.info(`[EMAIL] test email sent to ${this.opts.to}`);
  }

  status() {
    const p = this.#prefs();
    this.#underLimit();
    return {
      configured: this.configured,
      on: p.on,
      events: p.events,
      to: this.opts.to || null,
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

export default EmailNotifier;
