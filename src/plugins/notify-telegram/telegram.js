import config from '../../config.js';
import logger from '../../logger.js';
import { getSettings, updateSettings } from '../../settings.js';
import { BatchNotifier } from '../../notify/base.js';

const MAX_TEXT = 4000; // Telegram allows 4096 characters per message

/**
 * Telegram alerts through a bot you create with @BotFather (TELEGRAM_BOT_TOKEN).
 * The chat comes from TELEGRAM_CHAT_ID, or from the dashboard's Connect button, which reads the
 * latest message sent to the bot (getUpdates) and saves that chat in the settings.
 * The token is part of every API URL, so URLs are never logged.
 */
export class TelegramNotifier extends BatchNotifier {
  constructor({ opts = config.telegram, fetchImpl = (...a) => fetch(...a), now, demo = config.demo } = {}) {
    super({ channel: 'telegram', label: 'telegram', opts, now, demo });
    this.fetch = fetchImpl;
    this.recentChats = []; // chats seen by the command poller, newest last (Connect reads them: the poller confirms updates)
  }

  get hasToken() { return !!this.opts.token; }

  get chatId() {
    return this.opts.chatId || getSettings().telegram.chatId || null;
  }

  get configured() {
    return !!(this.opts.token && this.chatId);
  }

  /** One Bot API call; returns `result` or throws a readable error. */
  async call(method, body, timeoutMs = 15_000) {
    let res;
    try {
      res = await this.fetch(`${this.opts.apiBase}/bot${this.opts.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (err.name === 'TimeoutError') throw new Error('Telegram did not answer in time');
      throw new Error(`Telegram is not reachable (${err.cause?.code || err.name || 'network error'})`);
    }
    let data = {};
    try { data = await res.json(); } catch { /* not JSON */ }
    if (!res.ok || data.ok === false) {
      const desc = data.description || `HTTP ${res.status}`;
      if (res.status === 409) throw new Error(`Telegram: ${desc}. Another program is reading this bot's messages (or a webhook is set); commands need this bot to itself.`);
      if (res.status === 401 || res.status === 404) throw new Error(`Telegram refused the bot token (${desc}). Check TELEGRAM_BOT_TOKEN.`);
      if (/chat not found|bot was blocked|have no rights/i.test(desc)) throw new Error(`${desc}. Open your bot in Telegram, press Start, then connect again.`);
      throw new Error(`Telegram: ${desc}`);
    }
    return data.result;
  }

  async #send(text) {
    await this.call('sendMessage', {
      chat_id: this.chatId,
      text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text,
      disable_web_page_preview: true,
    });
  }

  /** Answer a command right away (not batched, not counted against the alert limit). */
  async reply(text) {
    await this.#send(`${this.demo ? '[Bot demo] ' : ''}${text}`);
  }

  /** Remember a chat that wrote to the bot (the command poller confirms updates, so getUpdates may not show it again). */
  noteChat(chat) {
    if (!chat?.id) return;
    this.recentChats = [...this.recentChats.filter(c => c.id !== chat.id), chat].slice(-10);
  }

  async deliver(title, lines) {
    await this.#send([title, '', ...lines].join('\n'));
  }

  /**
   * Find the chat of the latest message sent to the bot and save it (dashboard "Connect" button).
   * Returns { chatId, name }.
   */
  async connect() {
    if (!this.hasToken) throw new Error('Add TELEGRAM_BOT_TOKEN to your .env file and restart first.');
    if (this.opts.chatId) throw new Error('TELEGRAM_CHAT_ID is set in your .env file, so that chat is used.');
    let updates = [];
    try {
      updates = await this.call('getUpdates', { limit: 100, allowed_updates: ['message', 'channel_post', 'my_chat_member'] });
    } catch (err) {
      if (!this.recentChats.length) throw err; // e.g. 409 while the command poller is waiting for messages
    }
    const chats = [...this.recentChats, ...(updates || [])
      .map(u => (u.message || u.channel_post || u.my_chat_member)?.chat)
      .filter(Boolean)];
    const chat = chats.reverse()[0];
    if (!chat) throw new Error('No message found. Open your bot in Telegram, send it any message (for example /start), then press Connect again.');
    updateSettings({ telegram: { chatId: String(chat.id) } });
    const name = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || String(chat.id);
    try {
      await this.#send(`${this.demo ? '[Bot demo] ' : ''}Connected. crypto-stock-bot will send its alerts to this chat.`);
      this.sent();
    } catch (err) {
      this.failed(err);
      throw err;
    }
    logger.info(`[TELEGRAM] connected to chat ${chat.id} (${name})`);
    return { chatId: String(chat.id), name };
  }

  /** Dashboard "Send a test message" button. Throws a readable error. */
  async sendTest() {
    if (!this.configured) throw new Error(this.hasToken ? 'Press Connect first.' : 'Telegram is not set up: add TELEGRAM_BOT_TOKEN to your .env file and restart.');
    try {
      const foot = this.footerLine();
      await this.#send(`${this.demo ? '[Bot demo] ' : ''}Test message: Telegram alerts from crypto-stock-bot work.${foot ? `\n\n${foot}` : ''}`);
      this.sent();
    } catch (err) {
      this.failed(err);
      throw new Error(`Could not send the test message: ${err.message}`);
    }
    logger.info('[TELEGRAM] test message sent');
  }

  status() {
    return { ...super.status(), hasToken: this.hasToken, chatId: this.chatId, chatFromEnv: !!this.opts.chatId };
  }
}

export default TelegramNotifier;
