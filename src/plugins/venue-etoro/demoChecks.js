import fs from 'node:fs';
import path from 'node:path';
import { dataPath } from '../../dataDir.js';

/**
 * What must have worked on the eToro demo account before real money is allowed (step 3 of the eToro plan):
 *   read       a Test connection on the demo keys that recognised every answer it read
 *              (profile, portfolio, search, price, candles)
 *   roundTrip  one full demo trade through the bot: buy, stop-loss set and read back, position closed
 * and before real CFDs and real shorts (LIVE_CFD=true) also:
 *   shortRoundTrip  one demo short through the bot: sellShort, stop-loss above the price read back, bought back
 *   cfdRoundTrip    one demo trade on a CFD market (etoro:cfd:...) through the bot, long or short
 * Saved in data/etoro.checks.json ({ readAt, roundTripAt, shortRoundTripAt, cfdRoundTripAt }, times in ms). `file: null` keeps it in memory (demo mode, tests).
 * Delete the file to lock real money again.
 */
export const CHECKS_FILE = dataPath('etoro.checks.json');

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
      const out = { readAt: Number.isFinite(d?.readAt) ? d.readAt : null, roundTripAt: Number.isFinite(d?.roundTripAt) ? d.roundTripAt : null };
      // the CFD checks only once they happened, so the file stays as before for those who never use them
      for (const k of ['shortRoundTripAt', 'cfdRoundTripAt']) if (Number.isFinite(d?.[k])) out[k] = d[k];
      return out;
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
  markShortRoundTrip() { this.#mark('shortRoundTripAt'); }
  markCfdRoundTrip() { this.#mark('cfdRoundTripAt'); }

  /** null when real money may be used, else what is still missing, in plain words. */
  missing() {
    const d = this.read();
    const need = [];
    if (!d.readAt) need.push('a Test connection on the eToro card with the demo keys');
    if (!d.roundTripAt) need.push('one full trade on the eToro demo account (LIVE_SANDBOX=true: buy, stop-loss, sell)');
    return need.length ? `eToro real money stays locked until these have worked: ${need.join('; ')}.` : null;
  }

  /** null when real CFDs and real shorts may be used (every check above, and the two below), else what is missing. */
  missingCfd() {
    const base = this.missing();
    if (base) return base;
    const d = this.read();
    const need = [];
    if (!d.shortRoundTripAt) need.push('one short on the eToro demo account through the bot (LIVE_SANDBOX=true and LIVE_CFD=true: sell short, stop-loss, buy back)');
    if (!d.cfdRoundTripAt) need.push('one trade on an eToro CFD market (etoro:cfd:...) on the demo account through the bot');
    return need.length ? `eToro real CFDs and short positions stay locked until these have worked: ${need.join('; ')}.` : null;
  }
}
