import dotenv from 'dotenv';

/**
 * Reads the .env file into process.env before any other module looks at it (config.js imports this first).
 * ENV_FILE picks another file: each account's bot reads its own (plugin `accounts`). Values already in the
 * environment win, as before.
 */
export const ENV_FILE = process.env.ENV_FILE || '.env';
dotenv.config({ path: ENV_FILE });
