import test from 'node:test';
import assert from 'node:assert/strict';
import { signalRows, statsOf, statsText, tradesOf, valueText, nowText } from '../ui/foldStats.js';
import { SIGNAL_LIST } from '../options.js';

const A = 'binance:BTC/USDT';
const sell = SIGNAL_LIST.find((s) => s.id === 'sell');
const drop = SIGNAL_LIST.find((s) => s.id === 'drop');
const trades = [
  { symbol: A, reason: 'signal', pnl: 5, exitAt: 100 }, // a plain strategy sale: Sell signal
  { symbol: A, reason: 'signal', pnl: -2, exitAt: 300, signal: 'Sharp drop' }, // sold by the sharp drop
  { symbol: A, reason: 'stop-loss', pnl: 1, exitAt: 200, signal: 'Sharp drop' }, // its moved stop was hit
  { symbol: A, reason: 'stop-loss', pnl: -4, exitAt: 400 }, // a plain stop: no signal
  { symbol: 'kraken:SOL/USD', reason: 'signal', pnl: 9, exitAt: 500, signal: 'Sharp drop' }, // another asset
];

test('trades of a signal: by its label and asset; plain strategy sales count for the Sell signal', () => {
  assert.equal(tradesOf(sell, A, trades).length, 1);
  assert.equal(tradesOf(drop, A, trades).length, 2);
  assert.equal(tradesOf(drop, 'kraken:SOL/USD', trades).length, 1);
});

test('stats: sold, stop hits, net, won / lost, last', () => {
  const s = statsOf(tradesOf(drop, A, trades));
  assert.deepEqual({ ...s, ccy: undefined }, { trades: 2, sold: 1, stopHits: 1, net: -1, won: 1, lost: 1, last: 300, ccy: undefined });
  assert.equal(statsText(s), 'Sold 1, stop hit 1 · 1 won, 1 lost');
  assert.equal(statsOf([]).net, null);
  assert.equal(statsText(statsOf([])), 'Not used in a closed trade yet');
});

test('rows: every signal, reaction from the asset values else the default, on / off', () => {
  const rows = signalRows({ assetId: A, values: { sharpDrop: 'tighten', dropPct: 2 }, trades });
  assert.deepEqual(rows.map((r) => r.id), SIGNAL_LIST.map((s) => s.id));
  const d = rows.find((r) => r.id === 'drop');
  assert.equal(d.on, true);
  assert.equal(d.reaction, 'Tighten the stop');
  assert.ok(d.details.includes('Drop of 2%'));
  assert.equal(d.stats.trades, 2);
  const t = rows.find((r) => r.id === 'trend');
  assert.equal(t.on, false, 'the new watches start off');
  assert.equal(t.reaction, 'Off');
  assert.equal(rows.find((r) => r.id === 'sell').on, true);
});

test('values and the open position now', () => {
  assert.equal(valueText('stallHours', 6), '6 h');
  assert.equal(valueText('signalExit', 'ignore'), 'Ignore it');
  assert.equal(valueText('dropPct', null), '–');
  assert.equal(nowText(drop, { stopBy: { signal: 'Sharp drop' } }), 'Moved the stop of the open position');
  assert.equal(nowText(drop, { trailingBy: 'Sharp drop' }), 'Trailing the open position');
  assert.equal(nowText(drop, { stopBy: { signal: 'Overbought' } }), null);
  assert.equal(nowText(drop, null), null);
});
