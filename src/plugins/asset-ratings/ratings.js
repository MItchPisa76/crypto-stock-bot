import fs from 'node:fs';
import path from 'node:path';
import { dataPath } from '../../dataDir.js';

/**
 * The ratings of the assets: { [assetId]: { favorite, stars, note, at } }. Saved in data/asset-ratings.json;
 * `file: null` keeps them in memory only (demo mode, tests). A rating with nothing in it is removed.
 */
export const RATINGS_FILE = dataPath('asset-ratings.json');
export const MAX_STARS = 5;
export const MAX_NOTE = 200;

/** A clean rating from what the dashboard sent, on top of the current one; throws a readable error. */
export function cleanRating(patch = {}, current = {}) {
  const next = { favorite: !!current.favorite, stars: current.stars || 0, note: current.note || '' };
  if (patch.favorite !== undefined) {
    if (typeof patch.favorite !== 'boolean') throw new Error('favorite must be true or false.');
    next.favorite = patch.favorite;
  }
  if (patch.stars !== undefined) {
    if (!Number.isInteger(patch.stars) || patch.stars < 0 || patch.stars > MAX_STARS) throw new Error(`stars must be a whole number from 0 to ${MAX_STARS}.`);
    next.stars = patch.stars;
  }
  if (patch.note !== undefined) {
    if (typeof patch.note !== 'string') throw new Error('note must be text.');
    next.note = patch.note.trim().replace(/\s+/g, ' ').slice(0, MAX_NOTE);
  }
  return next;
}

/** True when a rating says nothing (no favorite, no stars, no note): it is then removed. */
export const isEmpty = (r) => !r.favorite && !r.stars && !r.note;

export class RatingsStore {
  constructor({ file = RATINGS_FILE } = {}) {
    this.file = file;
    this.ratings = this.#load();
  }

  #load() {
    if (!this.file) return {};
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const out = {};
      for (const [id, r] of Object.entries(d?.ratings || {})) {
        try { const c = cleanRating(r); if (!isEmpty(c)) out[id] = { ...c, at: Number(r.at) || 0 }; } catch { /* a bad entry is dropped */ }
      }
      return out;
    } catch {
      return {}; // no file yet, or unreadable: start empty
    }
  }

  #save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ ratings: this.ratings }, null, 1));
  }

  all() { return { ...this.ratings }; }

  /** Changes one asset's rating; returns the new rating (null once empty). */
  set(id, patch, now = Date.now()) {
    if (typeof id !== 'string' || !id.includes(':')) throw new Error('Give the asset id, for example binance:BTC/USDT.');
    const next = cleanRating(patch, this.ratings[id]);
    if (isEmpty(next)) delete this.ratings[id];
    else this.ratings[id] = { ...next, at: now };
    this.#save();
    return this.ratings[id] || null;
  }
}
