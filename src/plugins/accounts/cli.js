/**
 * `npm run accounts [-- --demo]`: the sign-in gateway. Put it behind a Cloudflare Tunnel and a Cloudflare
 * Access application with Google as the login method, or, without Cloudflare Access, let it sign people in
 * with Google itself (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, google.js) (README, "Accounts"). Everyone who signs in gets an
 * account at the first visit (ACCOUNTS_DENY blocks emails; ACCOUNTS_ALLOWED, when set, lets in only those),
 * each a bot on its own port on this computer with its own folder <ACCOUNTS_DIR>/<id>/ (data/,
 * .env, bot.log), and passes each signed-in person to their own bot. With neither Cloudflare nor Google set
 * up it starts the normal bot instead (scripts/run.js, as npm start).
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gatewaySettings } from './settings.js';
import { AccessChecker } from './access.js';
import { GoogleSignIn, SIGN_OUT_PATH } from './google.js';
import { sessionSecret } from './session.js';
import { loadAccounts, saveAccounts, planAccounts, botEnv } from './accountList.js';
import { AccountBook } from './book.js';
import { BotRunner } from './bots.js';
import { setAside } from './setAside.js';
import { makeGateway, cloudflareAuth } from './gateway.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

// The gateway's own .env is read here but never put into process.env, so no bot inherits its keys.
const envFile = path.resolve(ROOT, process.env.ENV_FILE || '.env');
const fileEnv = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const { settings, missing, mode } = gatewaySettings({ ...fileEnv, ...process.env });
const demo = process.argv.includes('--demo');

// No sign-in set up: no accounts. Run the normal bot instead, as npm start does.
if (mode === 'none') {
  console.log('Accounts: no sign-in is set up (Cloudflare Access: CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD; or Google: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET), so the normal bot starts: one account, no sign-in. See README, "Accounts".');
  const bot = spawn(process.execPath, ['scripts/run.js', ...(demo ? ['--demo'] : [])], { cwd: ROOT, stdio: 'inherit' });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => bot.kill(sig));
  bot.on('exit', (code) => process.exit(code ?? 0));
} else {
  startGateway();
}

/** Sign-in set up (Cloudflare or Google): check the settings, start every account's bot and the gateway in front of them. */
function startGateway() {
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
  const rule = { allowed: settings.allowed, deny: settings.deny };
  const { accounts, added } = planAccounts(loadAccounts(listFile), rule, settings.firstPort);
  saveAccounts(listFile, accounts);
  for (const email of added) console.log(`Accounts: new account for ${email}`);

  const runner = new BotRunner({ root: ROOT, dir, envFor: (a) => botEnv(a, { dir, live: settings.live, demo, signOut: mode === 'google' ? SIGN_OUT_PATH : null }) });
  for (const account of accounts.filter((a) => a.allowed)) runner.start(account);

  const book = new AccountBook({
    accounts, rule, firstPort: settings.firstPort, max: settings.max,
    save: (list) => saveAccounts(listFile, list),
    start: (account) => { console.log(`Accounts: new account for ${account.email}`); runner.start(account); },
    end: async (account) => {
      await runner.stop(account); // its bot saves its state first
      const kept = setAside(dir, account);
      console.log(`Accounts: ${account.email} cancelled its account; files kept in ${kept || '(no folder)'}`);
    },
  });
  const server = http.createServer(makeGateway({ auth: signInFor(dir, book), book, publicUrl: settings.publicUrl, max: settings.max }));
  server.on('error', (err) => {
    // usually the normal bot (npm start) or an earlier gateway still holds the port
    console.error(err.code === 'EADDRINUSE'
      ? `Accounts: port ${settings.port} is busy. Stop the normal bot (npm run stop) or the other gateway (Ctrl+C in its terminal), then start again.`
      : `Accounts: the gateway could not start: ${err.message}`);
    runner.stopAll();
    setTimeout(() => process.exit(1), 3000);
  });
  server.listen(settings.port, settings.host, () => {
    console.log(`Accounts: gateway on http://${settings.host}:${settings.port} for ${settings.publicUrl} (sign-in: ${mode === 'google' ? 'Google, by the gateway' : 'Cloudflare Access'}), ${accounts.filter((a) => a.allowed).length} account(s), up to ${settings.max}`);
  });

  const stop = () => {
    runner.stopAll();
    server.close();
    setTimeout(() => process.exit(0), 3000); // the bots save their state first
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

/** How people sign in: Cloudflare Access when it is set up, else the gateway's own Google sign-in. */
function signInFor(dir, book) {
  if (mode === 'cloudflare') {
    const checker = new AccessChecker({ teamDomain: settings.teamDomain, aud: settings.aud });
    return cloudflareAuth((t) => checker.verify(t), settings.publicUrl);
  }
  return new GoogleSignIn({
    clientId: settings.googleId, clientSecret: settings.googleSecret, publicUrl: settings.publicUrl,
    secret: sessionSecret(path.join(dir, 'session.key')),
    register: (email) => book.find(email), // a sign-in started from Register a new account
  });
}
