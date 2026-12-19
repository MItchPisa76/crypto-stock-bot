import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { starterEnvText } from '../starterEnv.js';

const EXAMPLE = `MODE=paper
# === Exchanges ===
BINANCE_TESTNET=true
#LIVE_TRADING=true

# === Accounts with Google sign-in (npm run accounts) ===
#GOOGLE_CLIENT_ID=
# === Risk ===
RISK_PER_TRADE=1
`;

test('starterEnvText: every line switched off, the gateway section left out, a header naming the account', () => {
  const text = starterEnvText(EXAMPLE, 'a@x.com');
  assert.match(text, /^# Settings for the account a@x\.com\./);
  assert.match(text, /\n#MODE=paper\n/);
  assert.match(text, /\n#BINANCE_TESTNET=true\n/);
  assert.match(text, /\n#RISK_PER_TRADE=1\n$/);
  assert.doesNotMatch(text, /GOOGLE_CLIENT_ID|Accounts with Google/);
  assert.deepEqual(dotenv.parse(text), {}); // it changes nothing until a line is switched on
});

test('the real .env.example becomes a starter file that sets nothing', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
  const text = starterEnvText(fs.readFileSync(path.join(root, '.env.example'), 'utf8'), 'a@x.com');
  assert.deepEqual(dotenv.parse(text), {});
  assert.match(text, /#ASSETS=/);
  assert.doesNotMatch(text, /CF_ACCESS_|GOOGLE_CLIENT_|ACCOUNTS_DENY/);
});
