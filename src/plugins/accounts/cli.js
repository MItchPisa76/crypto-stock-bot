/**
 * `npm run accounts [-- --demo]`: the sign-in gateway. Put it behind a Cloudflare Tunnel and a Cloudflare
 * Access application with Google as the login method (README, "Accounts"). It starts one bot per email in
 * ACCOUNTS_ALLOWED, each on its own port on this computer with its own folder <ACCOUNTS_DIR>/<id>/ (data/,
 * .env, bot.log), and passes each signed-in person to their own bot.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { gatewaySettings } from './settings.js';
import { AccessChecker } from './access.js';
import { loadAccounts, saveAccounts, planAccounts, botEnv } from './accountList.js';
import { BotRunner } from './bots.js';
import { makeGateway } from './gateway.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

// The gateway's own .env is read here but never put into process.env, so no bot inherits its keys.
const envFile = path.resolve(ROOT, process.env.ENV_FILE || '.env');
const fileEnv = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const { settings, missing } = gatewaySettings({ ...fileEnv, ...process.env });
if (missing.length) {
  console.error(`Accounts: set ${missing.join(', ')} in .env first (README, "Accounts").`);
  process.exit(1);
}
if (!fs.existsSync(path.join(ROOT, 'client', 'dist', 'index.html'))) {
  console.error('Accounts: the dashboard is not built yet. Run npm run build first.');
  process.exit(1);
}

const dir = path.resolve(ROOT, settings.dir);
const listFile = path.join(dir, 'accounts.json');
const { accounts, added } = planAccounts(loadAccounts(listFile), settings.allowed, settings.firstPort);
saveAccounts(listFile, accounts);
for (const email of added) console.log(`Accounts: new account for ${email}`);

const demo = process.argv.includes('--demo');
const runner = new BotRunner({ root: ROOT, dir, envFor: (a) => botEnv(a, { dir, live: settings.live, demo }) });
for (const account of accounts.filter((a) => a.allowed)) runner.start(account);

const checker = new AccessChecker({ teamDomain: settings.teamDomain, aud: settings.aud });
const server = http.createServer(makeGateway({ verify: (t) => checker.verify(t), accounts: () => accounts, publicUrl: settings.publicUrl }));
server.on('error', (err) => {
  // usually the normal bot (npm start) or an earlier gateway still holds the port
  console.error(err.code === 'EADDRINUSE'
    ? `Accounts: port ${settings.port} is busy. Stop the normal bot (npm run stop) or the other gateway (Ctrl+C in its terminal), then start again.`
    : `Accounts: the gateway could not start: ${err.message}`);
  runner.stopAll();
  setTimeout(() => process.exit(1), 3000);
});
server.listen(settings.port, settings.host, () => {
  console.log(`Accounts: gateway on http://${settings.host}:${settings.port} for ${settings.publicUrl}, ${accounts.filter((a) => a.allowed).length} account(s)`);
});

const stop = () => {
  runner.stopAll();
  server.close();
  setTimeout(() => process.exit(0), 3000); // the bots save their state first
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
