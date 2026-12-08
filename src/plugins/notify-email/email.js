import nodemailer from 'nodemailer';
import config from '../../config.js';
import logger from '../../logger.js';
import { BatchNotifier, ALERT_EVENTS } from '../../notify/base.js';

export const EMAIL_EVENTS = ALERT_EVENTS;

/** Email alerts over SMTP (Gmail by default: SMTP_USER + an app password). */
export class EmailNotifier extends BatchNotifier {
  constructor({ opts = config.email, transport = null, now, demo = config.demo } = {}) {
    super({ channel: 'email', label: 'email', opts, now, demo });
    this.transport = transport;
  }

  get configured() {
    return !!(this.opts.user && this.opts.pass && this.opts.to);
  }

  #transport() {
    if (!this.transport) {
      const { host, port, user, pass } = this.opts;
      this.transport = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
    }
    return this.transport;
  }

  async deliver(subject, lines) {
    const text = [...lines, '', 'Sent by crypto-stock-bot. Turn these emails off in the dashboard: Settings, Email alerts.'].join('\n');
    await this.#transport().sendMail({ from: this.opts.from, to: this.opts.to, subject, text });
  }

  /** Dashboard "Send a test email" button. Throws a readable error. */
  async sendTest() {
    if (!this.configured) throw new Error('Email is not set up: add SMTP_USER, SMTP_PASS and EMAIL_TO to your .env file and restart.');
    try {
      await this.#transport().sendMail({
        from: this.opts.from, to: this.opts.to,
        subject: `${this.demo ? '[Bot demo]' : '[Bot]'} Test email`,
        text: `Email alerts from crypto-stock-bot work.\n\nYou will get an email for the events you picked in the Plugins tab, notify-email settings.${this.footerLine() ? `\n\n${this.footerLine()}` : ''}`,
      });
      this.sent();
    } catch (err) {
      this.failed(err);
      const hint = /535|Username and Password not accepted|Invalid login/i.test(err.message)
        ? ' For Gmail, SMTP_PASS must be an app password (Google account, Security, 2-Step Verification, App passwords), not your normal password.'
        : '';
      throw new Error(`Could not send the test email: ${err.message}.${hint}`);
    }
    logger.info(`[EMAIL] test email sent to ${this.opts.to}`);
  }

  status() {
    return { ...super.status(), to: this.opts.to || null };
  }
}

export default EmailNotifier;
