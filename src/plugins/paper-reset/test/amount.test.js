// The starting-cash field of the paper-reset dialog (ui/amount.js), owed from PR 152.
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountOf, AMOUNT_HINTS, MAX_AMOUNT } from '../ui/amount.js';
import { MAX_PAPER_START } from '../../../trader.js';

test('amountOf reads the typed text: whole numbers, decimals with a dot or comma, spaces', () => {
  assert.equal(amountOf('5000'), 5000);
  assert.equal(amountOf(' 10 000 '), 10000);
  assert.equal(amountOf('2500,50'), 2500.5);
  assert.equal(amountOf('2500.5'), 2500.5);
  assert.equal(amountOf(1), 1, 'a number works too');
});

test('amountOf refuses what is not an amount from 1 to the limit', () => {
  for (const bad of ['', null, undefined, 'abc', '-5', '0', '0.5', '1e5', '5,000.00', '12abc']) assert.equal(amountOf(bad), null, String(bad));
  assert.equal(amountOf(String(MAX_AMOUNT)), MAX_AMOUNT);
  assert.equal(amountOf(String(MAX_AMOUNT + 1)), null);
});

test('the dialog and the server use the same limit, and the quick picks are inside it', () => {
  assert.equal(MAX_AMOUNT, MAX_PAPER_START);
  assert.deepEqual(AMOUNT_HINTS, [1000, 2000, 5000, 10000, 20000]);
  for (const n of AMOUNT_HINTS) assert.equal(amountOf(String(n)), n);
});
