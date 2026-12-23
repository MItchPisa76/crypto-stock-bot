import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountBook } from '../book.js';

function makeBook({ accounts = [], rule = {}, max = 20 } = {}) {
  const saved = [];
  const started = [];
  const book = new AccountBook({ accounts, rule, firstPort: 3101, max, save: (list) => saved.push(list.map((a) => a.email)), start: (a) => started.push(a.email) });
  return { book, saved, started };
}

test('a first sign-in makes the account, saves the list and starts its bot; the next visit finds it', () => {
  const { book, saved, started } = makeBook();
  const first = book.find('a@x.com');
  assert.equal(first.created, true);
  assert.deepEqual(first.account, { email: 'a@x.com', id: 'a-x-com', port: 3101, allowed: true });
  assert.deepEqual(saved, [['a@x.com']]);
  assert.deepEqual(started, ['a@x.com']);
  const again = book.find('a@x.com');
  assert.equal(again.created, undefined);
  assert.equal(again.account, first.account);
  assert.deepEqual(started, ['a@x.com']); // not started twice
});

test('a blocked email (ACCOUNTS_DENY) gets nothing, even with a saved account', () => {
  const { book, started } = makeBook({ accounts: [{ email: 'b@x.com', id: 'b', port: 3101, allowed: false }], rule: { deny: ['b@x.com', 'c@x.com'] } });
  assert.deepEqual(book.find('b@x.com'), { refused: 'blocked' });
  assert.deepEqual(book.find('c@x.com'), { refused: 'blocked' });
  assert.deepEqual(started, []);
});

test('with an allow-list, other emails are blocked', () => {
  const { book } = makeBook({ rule: { allowed: ['a@x.com'] } });
  assert.deepEqual(book.find('z@x.com'), { refused: 'blocked' });
  assert.equal(book.find('a@x.com').created, true);
});

test('no room past ACCOUNTS_MAX; a known account still gets in', () => {
  const { book, started } = makeBook({ accounts: [{ email: 'a@x.com', id: 'a', port: 3101, allowed: true }], max: 1 });
  assert.deepEqual(book.find('new@x.com'), { refused: 'full' });
  assert.equal(book.find('a@x.com').account.email, 'a@x.com');
  assert.deepEqual(started, []);
});

test('look never makes an account: missing for a new email, the same refusals as find', () => {
  const { book, saved, started } = makeBook({ accounts: [{ email: 'a@x.com', id: 'a', port: 3101, allowed: true }], rule: { deny: ['b@x.com'] }, max: 2 });
  assert.deepEqual(book.look('new@x.com'), { missing: true });
  assert.deepEqual(book.look('b@x.com'), { refused: 'blocked' });
  assert.equal(book.look('a@x.com').account.email, 'a@x.com');
  assert.deepEqual([saved, started], [[], []]);
  book.find('new@x.com');
  assert.deepEqual(book.look('z@x.com'), { refused: 'full' });
});

test('cancel: off the list (saved), its bot ended; no new account for it until that is done; an unknown email changes nothing', async () => {
  const ended = [];
  const saved = [];
  let finish;
  const book = new AccountBook({ accounts: [], rule: {}, firstPort: 3101, max: 20, save: (list) => saved.push(list.map((a) => a.email)), start: () => {}, end: (a) => { ended.push(a.email); return new Promise((r) => { finish = r; }); } });
  book.find('a@x.com');
  book.find('b@x.com');
  assert.equal(book.cancel('a@x.com'), true);
  assert.deepEqual(saved.at(-1), ['b@x.com']);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(ended, ['a@x.com']);
  assert.deepEqual(book.find('a@x.com'), { refused: 'leaving' }); // its old bot is still stopping
  finish();
  await new Promise((r) => setImmediate(r));
  assert.equal(book.find('a@x.com').created, true); // then it may register again
  book.cancel('a@x.com');
  finish();
  await new Promise((r) => setImmediate(r));
  assert.equal(book.look('a@x.com').missing, true);
  assert.equal(book.cancel('a@x.com'), false);
  assert.deepEqual(ended, ['a@x.com', 'a@x.com']);
});

test('byId: the account with that folder name, only while it may use the bot', () => {
  const { book } = makeBook({ accounts: [{ email: 'a@x.com', id: 'a', port: 3101, allowed: true }, { email: 'b@x.com', id: 'b', port: 3102, allowed: false }], rule: { deny: ['b@x.com'] } });
  assert.equal(book.byId('a').email, 'a@x.com');
  assert.equal(book.byId('b'), null);
  assert.equal(book.byId('zzz'), null);
  book.cancel('a@x.com');
  assert.equal(book.byId('a'), null);
});
