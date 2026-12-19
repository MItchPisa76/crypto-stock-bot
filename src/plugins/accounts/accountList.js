import fs from 'node:fs';
import path from 'node:path';

/**
 * Which accounts exist: one per allowed email, each with a folder name (`id`) and a port of its own.
 * Saved in <ACCOUNTS_DIR>/accounts.json so an account keeps its folder and port when the list changes.
 * An email taken off ACCOUNTS_ALLOWED keeps its entry and folder (nothing is deleted); its bot is not started.
 */

/** 'a@x.com, B@y.com' -> ['a@x.com', 'b@y.com'] (lowercase, no repeats) */
export function parseEmails(text) {
  const list = String(text || '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'));
  return [...new Set(list)];
}

/** 'Mitch.P@gmail.com' -> 'mitch-p-gmail-com': a readable folder name */
export function slugOf(email) {
  return email.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'account';
}

/**
 * The saved accounts plus a new entry for each allowed email not seen before.
 * @returns { accounts: [{ email, id, port, allowed }], added: [emails] }
 */
export function planAccounts(saved, allowed, firstPort) {
  const accounts = (saved || []).map((a) => ({ email: a.email, id: a.id, port: a.port }));
  const added = [];
  for (const email of allowed) {
    if (accounts.some((a) => a.email === email)) continue;
    const ids = new Set(accounts.map((a) => a.id));
    let id = slugOf(email);
    for (let n = 2; ids.has(id); n++) id = `${slugOf(email)}-${n}`;
    const port = Math.max(firstPort - 1, ...accounts.map((a) => a.port)) + 1;
    accounts.push({ email, id, port });
    added.push(email);
  }
  for (const a of accounts) a.allowed = allowed.includes(a.email);
  return { accounts, added };
}

export function loadAccounts(file) {
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw new Error(`${file} could not be read: ${err.message}`);
  }
}

export function saveAccounts(file, accounts) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const list = accounts.map(({ email, id, port }) => ({ email, id, port }));
  fs.writeFileSync(file, `${JSON.stringify(list, null, 2)}\n`);
}

// Only these pass from the gateway's environment to a bot: never the owner's keys or settings.
const PASS_THROUGH = ['PATH', 'HOME', 'LANG', 'TZ', 'SYSTEMROOT', 'NODE_EXTRA_CA_CERTS', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY'];

/**
 * The environment of one account's bot: its own data folder and .env file, this computer only,
 * real money off unless the account is in ACCOUNTS_LIVE (then its own .env decides, as for any bot).
 */
export function botEnv(account, { dir, live = [], demo = false, env = process.env }) {
  const out = {};
  for (const name of PASS_THROUGH) if (env[name] !== undefined) out[name] = env[name];
  const home = path.resolve(dir, account.id);
  Object.assign(out, {
    DATA_DIR: path.join(home, 'data'),
    ENV_FILE: path.join(home, '.env'),
    HOST: '127.0.0.1',
    PORT: String(account.port),
    ACCOUNT_EMAIL: account.email,
  });
  if (!live.includes(account.email)) out.LIVE_TRADING = 'false';
  if (demo) out.DEMO = 'true';
  return out;
}
