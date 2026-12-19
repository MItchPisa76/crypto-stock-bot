import path from 'node:path';

/**
 * The folder for everything the bot saves (state, assets, keys, plugin files).
 * DATA_DIR moves it, so one copy of the code can run several bots with their own files
 * (one per account); without it the folder is `data`, as always.
 */
export function dataDir() {
  return process.env.DATA_DIR || 'data';
}

/** A path inside the data folder: dataPath('state.json') -> data/state.json */
export function dataPath(...parts) {
  return path.join(dataDir(), ...parts);
}
