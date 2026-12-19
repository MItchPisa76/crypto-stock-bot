import fs from 'node:fs';
import path from 'node:path';
import { dataPath } from '../../dataDir.js';

/**
 * The saved comparisons, newest first, at most `max` (the oldest go). Saved in data/backtest-history.json;
 * `file: null` keeps them in memory only (demo mode, tests).
 */
export const HISTORY_FILE = dataPath('backtest-history.json');

export class HistoryStore {
  constructor({ file = HISTORY_FILE, max = 200 } = {}) {
    this.file = file;
    this.max = max;
    this.runs = this.#load();
  }

  #load() {
    if (!this.file) return [];
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(d?.runs) ? d.runs.filter((r) => r && typeof r.id === 'string') : [];
    } catch {
      return []; // no file yet, or unreadable: start empty
    }
  }

  #save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ runs: this.runs }, null, 1));
  }

  list() { return this.runs.slice(); }

  add(run) {
    this.runs = [run, ...this.runs.filter((r) => r.id !== run.id)].slice(0, this.max);
    this.#save();
  }

  /** Deletes the runs with these ids; returns how many went. */
  remove(ids) {
    const drop = new Set(ids);
    const before = this.runs.length;
    this.runs = this.runs.filter((r) => !drop.has(r.id));
    this.#save();
    return before - this.runs.length;
  }

  clear() {
    const n = this.runs.length;
    this.runs = [];
    this.#save();
    return n;
  }
}
