import fs from 'node:fs';

/**
 * A starter .env for an account that has none, so there is always a file to edit by hand
 * (<ACCOUNTS_DIR>/<id>/.env, read by that account's bot only). It is the bot's .env.example with every line
 * commented out, so it changes nothing until a line is switched on; the gateway's own section
 * (Accounts with Google sign-in) is left out, since an account's bot never reads it.
 */
export function starterEnvText(example, email) {
  const lines = [];
  let skipping = false;
  for (const line of String(example).split('\n')) {
    if (/^# === /.test(line)) skipping = /Accounts with Google sign-in/.test(line);
    if (skipping) continue;
    lines.push(line.trim() === '' || line.startsWith('#') ? line : `#${line}`);
  }
  const head = [
    `# Settings for the account ${email}. Only this account's bot reads this file.`,
    '# Every line starts switched off (#). Remove the # in front of a line to use it, then restart the accounts',
    '# (MMM.sh accounts). Keys and settings saved in the dashboard are kept in data/ and win over this file.',
    '',
  ];
  return `${head.join('\n')}${lines.join('\n').trimEnd()}\n`;
}

/** Writes the starter file when the account has no .env yet; an existing file is never touched. */
export function writeStarterEnv(file, exampleFile, email) {
  if (fs.existsSync(file)) return false;
  const example = fs.existsSync(exampleFile) ? fs.readFileSync(exampleFile, 'utf8') : '';
  fs.writeFileSync(file, starterEnvText(example, email), { mode: 0o600, flag: 'wx' }); // keys may go in it later
  return true;
}
