// The Signals tab's cards (ui/tabCards.js): reaction, options, the trades of the strategy's assets, open positions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assetsOf, netByCurrency, reactionOf, signalCards, signalTrades, summaryOf } from '../ui/tabCards.js';
import { SIGNAL_LIST } from '../options.js';

const BTC = 'binance:BTC/USDT';
const ETH = 'binance:ETH/EUR';
const AAPL = 'alpaca:AAPL';
const symbols = [
  { symbol: BTC, strategy: { name: 'dip' } },
  { symbol: ETH, strategy: { name: 'dip' } },
  { symbol: AAPL, strategy: { name: 'crossover' } },
];
const trades = [
  { symbol: BTC, reason: 'signal', pnl: 5, exitAt: 100 }, // plain strategy sale: Sell signal
  { symbol: BTC, reason: 'stop-loss', pnl: 2, exitAt: 300, signal: 'Sharp drop' }, // the stop the drop moved
  { symbol: ETH, reason: 'signal', pnl: -1, exitAt: 200, signal: 'Sharp drop', ccy: 'EUR' },
  { symbol: AAPL, reason: 'signal', pnl: 7, exitAt: 400, signal: 'Sharp drop' },
  { symbol: AAPL, reason: 'take-profit', pnl: 9, exitAt: 500 }, // no signal: counts for none
];
const sig = (id) => SIGNAL_LIST.find((s) => s.id === id);

test('assetsOf: the assets on a strategy, null = every asset', () => {
  assert.deepEqual([...assetsOf(symbols, 'dip')], [BTC, ETH]);
  assert.equal(assetsOf(symbols, null), null);
  assert.equal(assetsOf(symbols, 'bias').size, 0);
});

test('signalTrades: sold by the signal or ended at its stop, only among the given assets', () => {
  assert.equal(signalTrades(sig('drop'), trades).length, 3);
  assert.equal(signalTrades(sig('drop'), trades, assetsOf(symbols, 'dip')).length, 2);
  assert.deepEqual(signalTrades(sig('sell'), trades).map((t) => t.pnl), [5], 'a take-profit is not a sell signal');
  assert.equal(signalTrades(sig('stall'), trades).length, 0);
});

test('netByCurrency: profit per currency, never added across currencies', () => {
  const net = netByCurrency(signalTrades(sig('drop'), trades));
  assert.equal(Object.keys(net).length, 2, JSON.stringify(net));
  assert.ok(Object.values(net).includes(-1), 'the EUR trade on its own');
  assert.ok(Object.values(net).includes(9), 'BTC/USDT 2 + AAPL 7 in dollars');
});

test('signalCards: on or off with the reaction text, changed options with their default', () => {
  const cards = signalCards({ values: { sharpDrop: 'tighten', dropPct: 4 }, trades, ids: assetsOf(symbols, 'dip') });
  assert.equal(cards.length, SIGNAL_LIST.length);
  const drop = cards.find((c) => c.id === 'drop');
  assert.equal(drop.on, true);
  assert.equal(drop.reaction, 'Tighten the stop');
  assert.match(drop.reactionText, /closer, never back/);
  const pct = drop.options.find((o) => o.key === 'dropPct');
  assert.equal(pct.changed, true);
  assert.equal(pct.value, '4%');
  assert.notEqual(pct.default, pct.value);
  assert.equal(drop.options.find((o) => o.key === 'dropMinutes').changed, false);
  assert.equal(drop.options[0].changed, true, 'the reaction itself differs from the default (off)');
  assert.equal(drop.options[0].default, 'Off');
  assert.equal(drop.stats.trades, 2);
  assert.equal(drop.stats.sold, 1);
  assert.equal(drop.stats.stopHits, 1);
  const stall = cards.find((c) => c.id === 'stall');
  assert.equal(stall.on, false, 'new signals are off by default');
  assert.equal(stall.stats.trades, 0);
});

test('signalCards: the open positions a signal acts on, only among the counted assets', () => {
  const positions = [
    { symbol: BTC, stopBy: { signal: 'Sharp drop' } },
    { symbol: AAPL, trailingBy: 'Profit covers the fees' },
  ];
  const names = { [BTC]: 'BTC/USDT', [AAPL]: 'AAPL' };
  const dip = signalCards({ positions, names, ids: assetsOf(symbols, 'dip') });
  assert.deepEqual(dip.find((c) => c.id === 'drop').now, [{ symbol: BTC, name: 'BTC/USDT', text: 'Moved the stop of the open position' }]);
  assert.deepEqual(dip.find((c) => c.id === 'feesCovered').now, [], 'AAPL is on another strategy');
  const all = signalCards({ positions, names });
  assert.equal(all.find((c) => c.id === 'feesCovered').now[0].name, 'AAPL');
});

test('summaryOf: signals on, trades acted on and net per currency for the line on top', () => {
  const sum = summaryOf(signalCards({ values: { sharpDrop: 'sell' }, trades }));
  assert.equal(sum.total, SIGNAL_LIST.length);
  assert.ok(sum.on >= 2, 'the sell signal and the sharp drop');
  assert.equal(sum.acted, 4, 'the sell signal 1 + the sharp drop 3');
  assert.equal(Object.values(sum.net).reduce((a, b) => a + b, 0), 13);
  assert.equal(sum.now, 0);
  assert.deepEqual(summaryOf([]), { on: 0, total: 0, acted: 0, net: {}, now: 0 });
});

test('reactionOf: the explanation of a reaction, null for an unknown one', () => {
  assert.equal(reactionOf('sell').label, 'Sell');
  assert.equal(reactionOf('nope'), null);
});
