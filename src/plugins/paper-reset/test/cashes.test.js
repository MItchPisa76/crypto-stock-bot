// The "which currency" part of the paper-reset dialog (ui/cashes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountsOf, cashesOf, effects, firstForm, openIn } from '../ui/cashes.js';

const wallets = [{ ccy: 'USD', equity: 5000.123 }, { ccy: 'EUR', equity: 4000 }];
const positions = [{ symbol: 'a' }, { symbol: 'b', wallet: 'EUR' }, { symbol: 'c', wallet: 'EUR' }, { symbol: 'd', live: true }];

const bothPicked = () => { const f = firstForm(wallets); for (const c of Object.values(f)) c.on = true; return f; };

test('the form starts with nothing picked, each amount at the value of its cash now', () => {
  assert.equal(amountsOf(firstForm(wallets)), null);
  assert.deepEqual(amountsOf(bothPicked()), { USD: 5000.12, EUR: 4000 });
});

test('amountsOf: only the picked ones; null with none picked or a bad picked amount', () => {
  const form = bothPicked();
  form.USD = { on: false, text: 'abc' };
  assert.deepEqual(amountsOf(form), { EUR: 4000 });
  assert.equal(amountsOf({ ...form, EUR: { on: true, text: '0' } }), null);
  assert.equal(amountsOf({ USD: { on: false, text: '5' } }), null);
});

test('openIn counts paper positions by the cash they were paid from', () => {
  assert.deepEqual([openIn(positions, 'USD', 'USD'), openIn(positions, 'EUR', 'USD')], [1, 2]);
});

test('effects say what is deleted and what stays', () => {
  const form = bothPicked();
  assert.deepEqual(effects(form, positions, 'USD').map((e) => e.kind), ['gone', 'gone', 'gone']);
  form.USD.on = false;
  const texts = effects(form, positions, 'USD').map((e) => e.text);
  assert.match(texts[0], /Deleted: 2 open euro positions and all closed euro trades/);
  assert.match(texts[1], /Stays: the dollar cash/);
  assert.match(texts[2], /Stays: the account-value chart/);
  form.EUR.on = false;
  assert.deepEqual(effects(form, positions, 'USD'), []);
});

test('with one cash the other currency starts empty, and the effects say it is new', () => {
  const cashes = cashesOf({ equity: 9000 }, 'USD');
  assert.deepEqual(cashes.map((c) => c.ccy), ['USD', 'EUR']);
  assert.deepEqual(cashesOf({ equity: 1 }, 'EUR').map((c) => c.ccy), ['EUR', 'USD']);
  assert.equal(cashesOf({ wallets }, 'USD'), wallets);
  const form = firstForm(cashes);
  assert.equal(form.EUR.text, '');
  const texts = (usd, eur) => effects({ USD: { on: usd }, EUR: { on: eur } }, [{ symbol: 'a' }], 'USD', false).map((e) => e.text).join(' ');
  assert.match(texts(false, true), /^New: a euro cash.* Stays: the dollar cash.* Stays: the account-value chart/);
  assert.match(texts(true, false), /^Deleted: 1 open dollar position and all closed dollar trades. Deleted: the account-value chart/);
});
