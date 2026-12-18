// The dashboard's words for how a trade was opened, what closed it and what its signals did
// (client/src/tradeSignals.js), and pairTrades keeping the fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openedText, closedText, strategySold, countsText, signalRows, signalsSummary } from '../client/src/tradeSignals.js';
import { pairTrades } from '../client/src/format.js';

const FOLLOW = { how: 'signal', strategy: { name: 'crossover', label: 'Follow the trend' } };

test('opened by: automatic, approved, by hand, shorts; nothing for older trades', () => {
  assert.deepEqual(openedText(FOLLOW), { text: 'Buy signal', strategy: 'Follow the trend' });
  assert.equal(openedText({ ...FOLLOW, how: 'approved' }).text, 'Buy signal, approved by you');
  assert.equal(openedText({ how: 'manual', strategy: null }).text, 'Opened by you');
  assert.equal(openedText(FOLLOW, true).text, 'Short signal');
  assert.equal(openedText(undefined), null);
  assert.equal(openedText({ how: 'other' }), null);
});

test('closed by: the strategy\'s own sell by name, else the trade reason', () => {
  assert.deepEqual(closedText({ reason: 'signal', openedBy: FOLLOW }), { text: 'Sell signal', strategy: 'Follow the trend' });
  assert.equal(closedText({ reason: 'signal', short: true }).text, 'Buy-back signal');
  assert.deepEqual(closedText({ reason: 'signal', signal: 'Sharp drop' }), { text: 'Signal', strategy: null }, 'a position signal: shown by SignalWhy next to it');
  // a backtest trade: the signals plugin answered the strategy's sell with "Sell", so it carries that signal
  assert.deepEqual(closedText({ reason: 'signal', signal: 'Sell signal', signalNote: 'sell signal', openedBy: FOLLOW }), { text: 'Sell signal', strategy: 'Follow the trend' });
  assert.equal(strategySold({ reason: 'signal', signal: 'Sell signal' }), true);
  assert.equal(strategySold({ reason: 'signal', signal: 'Sharp drop' }), false);
  assert.equal(strategySold({ reason: 'stop-loss' }), false);
  assert.equal(closedText({ reason: 'stop-loss' }).text, 'Stop-loss');
  assert.equal(closedText({ reason: 'odd' }).text, 'odd');
  assert.equal(closedText({}), null);
});

test('signal counts in words, the most active first', () => {
  assert.equal(countsText({ fired: 1, moved: 0, sold: 0, kept: 0 }), '1 time');
  assert.equal(countsText({ fired: 12, moved: 4, sold: 1, kept: 0 }), '12 times: stop moved 4 times, asked to sell');
  assert.equal(countsText({ fired: 2, moved: 1, sold: 0, kept: 1 }), '2 times: stop moved once, kept the position once');
  const stats = { sell: { label: 'Sell signal', fired: 1, moved: 0, sold: 1, kept: 0, last: 5 }, feesCovered: { label: 'Profit covers the fees', fired: 9, moved: 3, sold: 0, kept: 0, last: 4 }, drop: { label: 'Sharp drop', fired: 0 } };
  assert.deepEqual(signalRows(stats).map((r) => r.id), ['feesCovered', 'sell']);
  assert.equal(signalsSummary(stats), '2 signals, 10 answers');
  assert.equal(signalsSummary(undefined), null);
  assert.deepEqual(signalRows(null), []);
});

test('pairTrades keeps openedBy and signalStats on the closed trade (paper and real), and adds nothing without them', () => {
  const stats = { sell: { label: 'Sell signal', fired: 1, moved: 0, sold: 1, kept: 0 } };
  const [t] = pairTrades([
    { side: 'buy', symbol: 'a', price: 1, qty: 1, fee: 0, time: 1 },
    { side: 'sell', symbol: 'a', price: 2, qty: 1, fee: 0, pnl: 1, reason: 'signal', time: 2, live: true, openedBy: FOLLOW, signalStats: stats },
  ]);
  assert.deepEqual(t.openedBy, FOLLOW);
  assert.deepEqual(t.signalStats, stats);
  assert.equal(t.live, true);
  const [old] = pairTrades([{ side: 'buy', symbol: 'a', price: 1, qty: 1, time: 1 }, { side: 'sell', symbol: 'a', price: 2, qty: 1, pnl: 1, reason: 'signal', time: 2 }]);
  assert.equal('openedBy' in old || 'signalStats' in old, false);
});
