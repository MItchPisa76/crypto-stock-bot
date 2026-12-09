import fs from 'node:fs';
import path from 'node:path';

/**
 * What must have worked on the eToro demo account before real money is allowed (step 3 of the eToro plan):
 *   read       a Test connection on the demo keys that recognised every answer it read
 *              (profile, portfolio, search, price, candles)
 *   roundTrip  one full demo trade through the bot: buy, stop-loss set and read back, position closed
 * Saved in data/etoro.checks.json ({ readAt, roundTripAt }, times in ms). `file: null` keeps it in memory (demo mode, tests).
 * Delete the file to lock real money again.
 */
export const CHECKS_FILE = 'data/etoro.checks.json';

export class DemoChecks {
  constructor({ file = CHECKS_FILE, now = () => Date.now() } = {}) {
    this.file = file;
    this.now = now;
    this.memory = {};
  }

  read() {
    if (!this.file) return { ...this.memory };
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { readAt: Number.isFinite(d?.readAt) ? d.readAt : null, roundTripAt: Number.isFinite(d?.roundTripAt) ? d.roundTripAt : null };
    } catch {
      return {};
    }
  }

  #mark(key) {
    const d = { ...this.read(), [key]: this.now() };
    if (!this.file) { this.memory = d; return; }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(d, null, 2));
  }

  markRead() { this.#mark('readAt'); }
  markRoundTrip() { this.#mark('roundTripAt'); }

  /** null when real money may be used, else what is still missing, in plain words. */
  missing() {
    const d = this.read();
    const need = [];
    if (!d.readAt) need.push('a Test connection on the eToro card with the demo keys');
    if (!d.roundTripAt) need.push('one full trade on the eToro demo account (LIVE_SANDBOX=true: buy, stop-loss, sell)');
    return need.length ? `eToro real money stays locked until these have worked: ${need.join('; ')}.` : null;
  }
}
