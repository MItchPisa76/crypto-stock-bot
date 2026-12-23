import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roundTrips, strategyCatalog, accountView, tradesView, MODES } from '../account.js';

const TRADES = [
  { side: 'buy', symbol: 'binance:BTC/USDT', price: 100, qty: 1, fee: 0.1, time: 1 },
  { side: 'buy', symbol: 'binance:ETH/USDT', price: 10, qty: 2, fee: 0.02, time: 2 },
  { side: 'sell', symbol: 'binance:BTC/USDT', price: 110, qty: 1, fee: 0.11, pnl: 9.79, reason: 'take-profit', time: 3 },
  { side: 'sell', symbol: 'binance:ETH/USDT', price: 9, qty: 2, fee: 0.02, pnl: -2.04, reason: 'signal', signal: 'Sharp drop', openedBy: 'signal', short: true, time: 4 },
];

test('roundTrips pairs each sale with the buy before it', () => {
  const trips = roundTrips(TRADES);
  assert.equal(trips.length, 2);
  assert.deepEqual(trips[0], { asset: 'binance:BTC/USDT', direction: 'long', opened: 1, closed: 3, entry: 100, exit: 110, qty: 1, pnl: 9.79, fee: 0.21, reason: 'take-profit' });
  assert.equal(trips[1].direction, 'short');
  assert.equal(trips[1].signal, 'Sharp drop');
});

const SIGNALS = [{ key: 'sharpDrop', label: 'On a sharp drop', type: 'choice', choices: [{ value: 'off' }], group: 'Sharp drop', section: 'Position signals' }];
const VIEW = {
  defaultStrategy: 'crossover',
  strategies: [{ name: 'crossover', label: 'Follow the trend', description: 'd', options: [{ key: 'fast', label: 'Fast', type: 'int', min: 2, max: 50, section: 'x' }, ...SIGNALS], defaults: { fast: 9, sharpDrop: 'off' }, assets: ['binance:BTC/USDT'] }],
  assets: [{ id: 'binance:BTC/USDT', strategy: 'crossover', values: { fast: 12, sharpDrop: 'off' }, own: { fast: 12 } }],
};

test('strategyCatalog lists the signals once, not in every strategy', () => {
  const c = strategyCatalog(VIEW, SIGNALS);
  assert.deepEqual(c.strategies[0].options, [{ key: 'fast', label: 'Fast', type: 'int', min: 2, max: 50 }]);
  assert.deepEqual(c.strategies[0].defaults, { fast: 9 });
  assert.deepEqual(c.signals.options.map((o) => o.key), ['sharpDrop']);
  assert.deepEqual(c.signals.defaults, { sharpDrop: 'off' });
});

const handle = {
  running: () => true,
  demo: () => false,
  paperAccount: () => ({ startingEquity: 1000, stats: { equity: 1007.75, cash: 900, closedTrades: 2, winRatePct: 50, realizedPnl: 7.75, feesPaid: 0.25 }, statsSince: null, trades: TRADES }),
  assets: () => [{ id: 'binance:BTC/USDT', type: 'crypto', venue: 'binance', symbol: 'BTC/USDT' }],
  assetState: () => ({ lastPrice: 105, lastSignal: 'hold' }),
  isLive: () => false,
  directionOf: () => 'long',
  openPositions: () => [{ symbol: 'binance:BTC/USDT', live: false, qty: 1, entry: 100, last: 105, stop: 98, takeProfit: 104, openedAt: 5 }],
  haltState: () => ({ halted: false }),
  pendingApprovals: () => [],
};
const SETTINGS = { behavior: 'auto', leverage: 1, riskOverrides: {}, telegram: { chatId: 'secret-chat' }, email: { on: true } };
const paramsOf = () => ({ timeframe: '1h', risk: { stopLossPct: 0.02, feePct: 0.001, maxDailyLossPct: 0.05 } });

test('accountView: mode in words, each asset with its strategy values, no alert settings', () => {
  const v = accountView({ handle, settings: SETTINGS, view: VIEW, paramsOf, account: { id: 'a', email: 'a@x.com' } });
  assert.equal(v.mode, 'auto');
  assert.equal(v.modeMeans, MODES.auto);
  assert.deepEqual(v.account, { id: 'a', email: 'a@x.com' });
  assert.equal(v.settings.telegram, undefined);
  assert.equal(v.settings.email, undefined);
  const a = v.assets[0];
  assert.equal(a.strategy, 'crossover');
  assert.deepEqual(a.values, { fast: 12, sharpDrop: 'off' });
  assert.deepEqual(a.ownValues, { fast: 12 });
  assert.deepEqual(a.risk, { stopLossPct: 0.02, feePct: 0.001 });
  assert.equal(a.money, 'paper');
  assert.equal(v.positions[0].stop, 98);
  assert.equal(v.positions[0].stopKind, 'stop-loss');
  assert.equal(v.paper.realizedPnl, 7.75);
});

test('tradesView filters by asset and keeps the newest', () => {
  assert.equal(tradesView(handle, { asset: 'binance:ETH/USDT' }).total, 1);
  const last = tradesView(handle, { limit: 1 });
  assert.equal(last.total, 2);
  assert.equal(last.trades[0].asset, 'binance:ETH/USDT');
});
