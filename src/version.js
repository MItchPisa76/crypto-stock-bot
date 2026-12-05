import { readFileSync } from 'node:fs';

/** App version, read from package.json (the single source of truth). */
export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
