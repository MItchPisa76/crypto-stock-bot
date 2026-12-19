import fs from 'fs';
import path from 'path';
import { dataPath } from './dataDir.js';

// Assets added or removed from the dashboard are saved here and win over ASSETS / bot.config.json.
// Delete the file to go back to the configured list.
const FILE = process.env.ASSET_STORE || dataPath('assets.json');

export function loadStoredAssets() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return Array.isArray(data.assets) && data.assets.length ? data.assets.map(String) : null;
  } catch {
    return null;
  }
}

export function saveStoredAssets(specs) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ assets: specs, updatedAt: new Date().toISOString() }, null, 2));
}

export function clearStoredAssets() {
  try { fs.unlinkSync(FILE); } catch { /* nothing saved */ }
}

export const ASSET_STORE_FILE = FILE;
