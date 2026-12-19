import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEmails, slugOf, planAccounts, loadAccounts, saveAccounts, botEnv } from '../accountList.js';
import { gatewaySettings } from '../settings.js';

test('parseEmails: lowercase, no repeats, commas or spaces', () => {
  assert.deepEqual(parseEmails(' A@x.com, b@y.com;a@X.com  not-an-email '), ['a@x.com', 'b@y.com']);
  assert.deepEqual(parseEmails(undefined), []);
});

test('slugOf: a readable folder name', () => {
  assert.equal(slugOf('Mitch.P+bot@gmail.com'), 'mitch-p-bot-gmail-com');
});

test('planAccounts: new emails get a folder and the next port; saved ones keep theirs', () => {
  const first = planAccounts([], ['a@x.com', 'b@y.com'], 3101);
  assert.deepEqual(first.accounts, [
    { email: 'a@x.com', id: 'a-x-com', port: 3101, allowed: true },
    { email: 'b@y.com', id: 'b-y-com', port: 3102, allowed: true },
  ]);
  assert.deepEqual(first.added, ['a@x.com', 'b@y.com']);
  // a@x.com taken off the list: kept (folder and port), not allowed; a new one gets 3103
  const next = planAccounts(first.accounts, ['b@y.com', 'c@z.com'], 3101);
  assert.deepEqual(next.accounts.map((a) => [a.email, a.port, a.allowed]), [['a@x.com', 3101, false], ['b@y.com', 3102, true], ['c@z.com', 3103, true]]);
  assert.deepEqual(next.added, ['c@z.com']);
});

test('planAccounts: two emails with the same folder name get different folders', () => {
  const { accounts } = planAccounts([], ['a.b@x.com', 'a-b@x.com'], 3101);
  assert.deepEqual(accounts.map((a) => a.id), ['a-b-x-com', 'a-b-x-com-2']);
});

test('saveAccounts / loadAccounts: round trip; no file = none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accounts-'));
  const file = path.join(dir, 'sub', 'accounts.json');
  assert.deepEqual(loadAccounts(file), []);
  saveAccounts(file, [{ email: 'a@x.com', id: 'a-x-com', port: 3101, allowed: true }]);
  assert.deepEqual(loadAccounts(file), [{ email: 'a@x.com', id: 'a-x-com', port: 3101 }]);
});

test('botEnv: own folder, own .env, this computer only, none of the gateway\'s keys, real money off unless listed', () => {
  const account = { email: 'a@x.com', id: 'a-x-com', port: 3101 };
  const env = { PATH: '/bin', HOME: '/home/o', BINANCE_API_KEY: 'owner-key', DASHBOARD_TOKEN: 'owner', LIVE_TRADING: 'true', CF_ACCESS_AUD: 'x' };
  const out = botEnv(account, { dir: '/srv/accounts', env });
  assert.deepEqual(out, {
    PATH: '/bin', HOME: '/home/o',
    DATA_DIR: '/srv/accounts/a-x-com/data', ENV_FILE: '/srv/accounts/a-x-com/.env',
    HOST: '127.0.0.1', PORT: '3101', ACCOUNT_EMAIL: 'a@x.com', LIVE_TRADING: 'false',
  });
  const live = botEnv(account, { dir: '/srv/accounts', env, live: ['a@x.com'], demo: true });
  assert.equal(live.LIVE_TRADING, undefined); // its own .env decides
  assert.equal(live.DEMO, 'true');
});

test('gatewaySettings: names what is missing; defaults', () => {
  assert.deepEqual(gatewaySettings({}).missing, ['CF_ACCESS_TEAM_DOMAIN', 'CF_ACCESS_AUD', 'ACCOUNTS_PUBLIC_URL', 'ACCOUNTS_ALLOWED']);
  const { settings, missing } = gatewaySettings({ CF_ACCESS_TEAM_DOMAIN: 't.cloudflareaccess.com', CF_ACCESS_AUD: 'a', ACCOUNTS_PUBLIC_URL: 'https://bot.example.com/', ACCOUNTS_ALLOWED: 'A@x.com', ACCOUNTS_LIVE: 'a@x.com' });
  assert.deepEqual(missing, []);
  assert.equal(settings.publicUrl, 'https://bot.example.com');
  assert.deepEqual([settings.allowed, settings.live, settings.dir, settings.firstPort, settings.port, settings.host], [['a@x.com'], ['a@x.com'], 'accounts', 3101, 3000, '127.0.0.1']);
});
