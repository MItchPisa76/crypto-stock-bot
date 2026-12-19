import fs from 'fs';
import path from 'path';
import { dataPath } from './dataDir.js';

// The paper account (cash, open positions, trade history), risk state, dashboard settings and whether
// the bot was running are saved here, so a restart picks up where it left off.
// Delete the file (or set STATE_FILE to a new path) to start over with a fresh account.
const FILE = process.env.STATE_FILE || dataPath('state.json');
const VERSION = 1;

export function loadState(file = FILE) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && data.version === VERSION ? data : null;
  } catch {
    return null;
  }
}

/** Atomic write: a crash mid-write never leaves a half-written file behind. */
export function saveState(state, file = FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: VERSION, savedAt: Date.now(), ...state }));
  fs.renameSync(tmp, file);
}

/** Copy the saved state next to it (data/state-<time>.json) before it is replaced. Returns the copy's path. */
export function backupState(file = FILE, now = Date.now()) {
  const copy = file.replace(/(\.json)?$/, `-${new Date(now).toISOString().replace(/[:.]/g, '-')}.json`);
  fs.copyFileSync(file, copy);
  return copy;
}

export function clearState(file = FILE) {
  try { fs.unlinkSync(file); } catch { /* nothing saved */ }
}

export const STATE_FILE = FILE;
