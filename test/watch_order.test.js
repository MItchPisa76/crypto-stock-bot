import test from 'node:test';
import assert from 'node:assert/strict';
import { orderAssets, filterAssets, lastTradeTimes, showChoices, errorIds } from '../client/src/watchOrder.js';

const sym = (symbol, extra = {}) => ({ symbol, type: 'crypto', ...extra });
const symbols = [
  sym('binance:BTC/USDT', { strategy: { label: 'Follow the trend' } }),
  sym('kraken:SOL/USD', { lastSignal: 'buy', strategy: { label: 'Buy and hold' } }),
  sym('alpaca:AAPL', { type: 'stock' }),
  sym('oanda:EUR/USD', { type: 'forex', lastSignal: 'hold' }),
  sym('bybit:ETH/USDT'),
];
const trades = [
  { symbol: 'alpaca:AAPL', exitAt: 300 },
  { symbol: 'binance:BTC/USDT', exitAt: 100 },
  { symbol: 'binance:BTC/USDT', exitAt: 200 },
];
const positions = [{ symbol: 'oanda:EUR/USD', openedAt: 50 }, { symbol: 'bybit:ETH/USDT', openedAt: 400 }];
const ids = (list) => list.map((s) => s.symbol);

test('last trade per asset: the newest close, or an open position\'s buy', () => {
  assert.deepEqual(lastTradeTimes(trades, positions), { 'alpaca:AAPL': 300, 'binance:BTC/USDT': 200, 'oanda:EUR/USD': 50, 'bybit:ETH/USDT': 400 });
});

test('open positions on top, newest first; then by last trade; never traded last in the saved order', () => {
  assert.deepEqual(ids(orderAssets(symbols, { positions, trades })), [
    'bybit:ETH/USDT', 'oanda:EUR/USD', // open, newest open first
    'alpaca:AAPL', 'binance:BTC/USDT', // last trade 300, then 200
    'kraken:SOL/USD', // never traded
  ]);
});

test('"As added": the saved order, open positions still on top; nothing traded = the saved order', () => {
  assert.deepEqual(ids(orderAssets(symbols, { positions, trades, sort: 'added' })), [
    'bybit:ETH/USDT', 'oanda:EUR/USD', 'binance:BTC/USDT', 'kraken:SOL/USD', 'alpaca:AAPL',
  ]);
  assert.deepEqual(ids(orderAssets(symbols)), ids(symbols));
  assert.deepEqual(ids(symbols)[0], 'binance:BTC/USDT', 'the list given is not changed');
});

test('filter by words (symbol, platform, strategy) and by show', () => {
  assert.deepEqual(ids(filterAssets(symbols, { text: 'btc' })), ['binance:BTC/USDT']);
  assert.deepEqual(ids(filterAssets(symbols, { text: 'kraken hold' })), ['kraken:SOL/USD'], 'platform name and strategy');
  assert.deepEqual(ids(filterAssets(symbols, { text: 'ALPACA' })), ['alpaca:AAPL']);
  assert.deepEqual(ids(filterAssets(symbols, { show: 'open', positions })), ['oanda:EUR/USD', 'bybit:ETH/USDT']);
  assert.deepEqual(ids(filterAssets(symbols, { show: 'signal' })), ['kraken:SOL/USD'], 'hold is no signal');
  assert.deepEqual(ids(filterAssets(symbols, { show: 'stock' })), ['alpaca:AAPL']);
  assert.equal(filterAssets(symbols, { show: 'nope' }).length, 5);
  assert.equal(filterAssets(symbols, { text: 'zzz' }).length, 0);
});

test('show choices: kinds only when an asset has them', () => {
  assert.deepEqual(showChoices(symbols).map((c) => c.value), ['all', 'open', 'signal', 'crypto', 'stock', 'forex']);
  assert.deepEqual(showChoices([]).map((c) => c.value), ['all', 'open', 'signal']);
});

test('connection errors: could not load, or the server is down; hidden unless in position', () => {
  const list = [
    sym('binance:BTC/USDT', { error: 'timeout' }),
    sym('alpaca:AAPL', { type: 'stock' }),
    sym('alpaca:MSFT', { type: 'stock' }),
    sym('oanda:EUR/USD', { type: 'forex' }),
  ];
  const connections = { services: [
    { group: 'market', name: 'Alpaca', assets: [{ id: 'alpaca:AAPL', state: 'down' }, { id: 'alpaca:MSFT', state: 'closed' }] },
    { group: 'market', name: 'OANDA', assets: [{ id: 'oanda:EUR/USD', state: 'slow' }] },
  ] };
  const broken = errorIds(list, connections);
  assert.deepEqual([...broken].sort(), ['alpaca:AAPL', 'binance:BTC/USDT'], 'closed and slow are not errors');
  assert.deepEqual(ids(filterAssets(list, { hide: broken })), ['alpaca:MSFT', 'oanda:EUR/USD']);
  assert.deepEqual(ids(filterAssets(list, { hide: broken, positions: [{ symbol: 'alpaca:AAPL' }] })), ['alpaca:AAPL', 'alpaca:MSFT', 'oanda:EUR/USD'], 'an open position stays');
  assert.equal(filterAssets(list).length, 4, 'nothing hidden without the choice');
  assert.equal(errorIds(list, null).size, 1, 'no connections yet: only the load error');
});
