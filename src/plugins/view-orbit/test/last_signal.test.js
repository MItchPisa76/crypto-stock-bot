// The last signal shown in the Orbit's descriptions (ui/lastSignal.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { lastSignal, lastSignalText } from '../ui/lastSignal.js';

const opened = { openedAt: 100, openedBy: { how: 'signal', strategy: null } };

test('last signal: a watched asset shows its strategy\'s own last signal', () => {
  assert.deepEqual(lastSignal({ side: 'sell', time: 50 }), { label: 'Sell signal', time: 50, note: null });
  assert.equal(lastSignal(null), null);
  assert.equal(lastSignalText(null), 'Last signal: none yet');
  assert.match(lastSignalText({ label: 'Sell signal', time: 50 }), /^Last signal: Sell signal, ./);
});

test('last signal: the newest of the opening, the strategy and the position signals wins', () => {
  assert.equal(lastSignal({ side: 'buy', time: 100 }, opened).note, 'Opened this position');
  assert.equal(lastSignal({ side: 'sell', time: 200 }, opened).label, 'Sell signal');
  const p = { ...opened, signalLog: {
    drop: { label: 'Sharp drop', last: 150, note: 'sharp drop of 3%' },
    sell: { label: 'Sell signal', last: 200, note: 'fees not covered yet' },
  } };
  assert.deepEqual(lastSignal({ side: 'sell', time: 200 }, p), { label: 'Sell signal', time: 200, note: 'Fees not covered yet' });
  p.signalLog.sell.note = 'sell signal';
  assert.equal(lastSignal(null, p).note, null, 'a note that repeats the name is left out');
});

test('last signal: a short and a position opened by hand', () => {
  assert.equal(lastSignal(null, { ...opened, short: true }).label, 'Short signal');
  assert.equal(lastSignal(null, { openedAt: 100, openedBy: { how: 'manual' } }), null, 'opened by you is not a signal');
  assert.equal(lastSignal(null, { openedAt: 100 }), null, 'an older position without the record');
});
