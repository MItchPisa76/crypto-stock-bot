import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEmails, slugOf, planAccounts, loadAccounts, saveAccounts, botEnv, isAllowed, addAccount } from '../accountList.js';
import { gatewaySettings } from '../settings.js';

test('parseEmails: lowercase, no repeats, commas or spaces', () => {
  assert.deepEqual(parseEmails(' A@x.com, b@y.com;a@X.com  not-an-email '), ['a@x.com', 'b@y.com']);
  assert.deepEqual(parseEmails(undefined), []);
});

test('slugOf: a readable folder name', () => {
  assert.equal(slugOf('Mitch.P+bot@gmail.com'), 'mitch-p-bot-gmail-com');
});

test('isAllowed: everyone unless blocked; with an allow-list only those, and blocked still wins', () => {
  assert.equal(isAllowed('a@x.com', {}), true);
  assert.equal(isAllowed('a@x.com', { deny: ['a@x.com'] }), false);
  assert.equal(isAllowed('b@x.com', { allowed: ['a@x.com'] }), false);
  assert.equal(isAllowed('a@x.com', { allowed: ['a@x.com'], deny: ['a@x.com'] }), false);
});

test('addAccount: next folder name and port', () => {
  const list = [{ email: 'a@x.com', id: 'a-x-com', port: 3105 }];
  assert.deepEqual(addAccount(list, 'b@y.com', 3101), { email: 'b@y.com', id: 'b-y-com', port: 3106 });
  assert.deepEqual(addAccount([], 'c@z.com', 3101).port, 3101);
  assert.equal(list.length, 2);
});

test('planAccounts: listed emails get a folder and the next port; saved ones keep theirs', () => {
  const first = planAccounts([], { allowed: ['a@x.com', 'b@y.com'] }, 3101);
  assert.deepEqual(first.accounts, [
    { email: 'a@x.com', id: 'a-x-com', port: 3101, allowed: true },
    { email: 'b@y.com', id: 'b-y-com', port: 3102, allowed: true },
  ]);
  assert.deepEqual(first.added, ['a@x.com', 'b@y.com']);
  // a@x.com taken off the list: kept (folder and port), not allowed; a new one gets 3103
  const next = planAccounts(first.accounts, { allowed: ['b@y.com', 'c@z.com'] }, 3101);
  assert.deepEqual(next.accounts.map((a) => [a.email, a.port, a.allowed]), [['a@x.com', 3101, false], ['b@y.com', 3102, true], ['c@z.com', 3103, true]]);
  assert.deepEqual(next.added, ['c@z.com']);
});

test('planAccounts: no allow-list = every saved account allowed unless blocked; nothing new is made', () => {
  const saved = [{ email: 'a@x.com', id: 'a', port: 3101 }, { email: 'b@x.com', id: 'b', port: 3102 }];
  const { accounts, added } = planAccounts(saved, { allowed: [], deny: ['b@x.com'] }, 3101);
  assert.deepEqual(accounts.map((a) => [a.email, a.allowed]), [['a@x.com', true], ['b@x.com', false]]);
  assert.deepEqual(added, []);
});

test('planAccounts: two emails with the same folder name get different folders', () => {
  const { accounts } = planAccounts([], { allowed: ['a.b@x.com', 'a-b@x.com'] }, 3101);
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
    HOST: '127.0.0.1', PORT: '3101', ACCOUNT_EMAIL: 'a@x.com', ACCOUNT_ID: 'a-x-com', LIVE_TRADING: 'false',
  });
  const live = botEnv(account, { dir: '/srv/accounts', env, live: ['a@x.com'], demo: true });
  assert.equal(live.LIVE_TRADING, undefined); // its own .env decides
  assert.equal(live.DEMO, 'true');
});

test('gatewaySettings: no Cloudflare values = not set up (the normal bot runs)', () => {
  assert.equal(gatewaySettings({}).cloudflare, false);
  assert.equal(gatewaySettings({ ACCOUNTS_PUBLIC_URL: 'https://b.example' }).cloudflare, false);
});

test('gatewaySettings: Cloudflare half set up names what is missing; defaults', () => {
  const half = gatewaySettings({ CF_ACCESS_AUD: 'a' });
  assert.equal(half.cloudflare, true);
  assert.deepEqual(half.missing, ['CF_ACCESS_TEAM_DOMAIN', 'ACCOUNTS_PUBLIC_URL']);
  const { settings, missing } = gatewaySettings({ CF_ACCESS_TEAM_DOMAIN: 't.cloudflareaccess.com', CF_ACCESS_AUD: 'a', ACCOUNTS_PUBLIC_URL: 'https://bot.example.com/', ACCOUNTS_DENY: 'B@x.com', ACCOUNTS_LIVE: 'a@x.com' });
  assert.deepEqual(missing, []);
  assert.equal(settings.publicUrl, 'https://bot.example.com');
  assert.deepEqual([settings.allowed, settings.deny, settings.live, settings.max, settings.dir, settings.firstPort, settings.port, settings.host], [[], ['b@x.com'], ['a@x.com'], 20, 'accounts', 3101, 3000, '127.0.0.1']);
  assert.equal(gatewaySettings({ ACCOUNTS_MAX: '5' }).settings.max, 5);
});

test('gatewaySettings: without Cloudflare, Google client values = the gateway signs in with Google; Cloudflare wins', () => {
  assert.equal(gatewaySettings({}).mode, 'none');
  const half = gatewaySettings({ GOOGLE_CLIENT_ID: 'id' });
  assert.equal(half.mode, 'google');
  assert.deepEqual(half.missing, ['GOOGLE_CLIENT_SECRET', 'ACCOUNTS_PUBLIC_URL']);
  const full = gatewaySettings({ GOOGLE_CLIENT_ID: ' id ', GOOGLE_CLIENT_SECRET: 's', ACCOUNTS_PUBLIC_URL: 'https://b.example' });
  assert.deepEqual([full.mode, full.missing, full.settings.googleId, full.cloudflare], ['google', [], 'id', false]);
  const both = gatewaySettings({ CF_ACCESS_AUD: 'a', GOOGLE_CLIENT_ID: 'id' });
  assert.equal(both.mode, 'cloudflare');
  assert.deepEqual(both.missing, ['CF_ACCESS_TEAM_DOMAIN', 'ACCOUNTS_PUBLIC_URL']);
});

test('botEnv: the sign-out address only with the gateway\'s own Google sign-in', () => {
  const a = { email: 'a@x.com', id: 'a', port: 3101 };
  assert.equal(botEnv(a, { dir: '/acc', env: {} }).ACCOUNT_SIGN_OUT, undefined);
  assert.equal(botEnv(a, { dir: '/acc', env: {}, signOut: '/auth/sign-out' }).ACCOUNT_SIGN_OUT, '/auth/sign-out');
});

test('gatewaySettings: public access on unless ACCOUNTS_PUBLIC=false; its limits and their defaults', () => {
  const d = gatewaySettings({}).settings;
  assert.deepEqual([d.publicAccess, d.publicMax, d.publicFirstPort, d.publicIdleMinutes], [true, 5, 3201, 15]);
  assert.equal(gatewaySettings({ ACCOUNTS_PUBLIC: ' False ' }).settings.publicAccess, false);
  assert.equal(gatewaySettings({ ACCOUNTS_PUBLIC: 'true' }).settings.publicAccess, true);
  const s = gatewaySettings({ ACCOUNTS_PUBLIC_MAX: '2', ACCOUNTS_PUBLIC_FIRST_PORT: '4000', ACCOUNTS_PUBLIC_IDLE_MINUTES: '30' }).settings;
  assert.deepEqual([s.publicMax, s.publicFirstPort, s.publicIdleMinutes], [2, 4000, 30]);
});
