import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isGuest, snapshotOf, parseSetup, restoreSteps, restoreText } from '../ui/guestSetup.js';

test('isGuest: only a status that says account.guest', () => {
  assert.equal(isGuest({ account: { guest: true } }), true);
  assert.equal(isGuest({ account: { email: 'a@x.com' } }), false);
  assert.equal(isGuest(null), false);
});

const STATUS = { symbols: [{ symbol: 'binance:BTC/USDT' }, { symbol: 'alpaca:AAPL' }] };
const SETTINGS = {
  behavior: 'auto', leverage: 1, paperBuyAmount: 200, refreshSeconds: 5, riskOverrides: { riskPerTrade: 0.01 },
  timeframes: { 'binance:BTC/USDT': '15m' }, strategies: { 'alpaca:AAPL': 'dip' }, other: 'not kept',
};
const STRATEGIES = {
  strategies: [{ name: 'crossover', savedDefaults: { smaFast: 8 } }, { name: 'dip', savedDefaults: {} }],
  assets: [{ id: 'alpaca:AAPL', strategy: 'dip', own: { dipPct: 3 } }, { id: 'binance:BTC/USDT', strategy: 'crossover', own: {} }],
};

test('snapshotOf: assets with candle size and strategy, main settings, saved defaults and own values; nothing else', () => {
  assert.deepEqual(snapshotOf({ status: STATUS, settings: SETTINGS, strategies: STRATEGIES }), {
    assets: [
      { id: 'binance:BTC/USDT', timeframe: '15m', strategy: null },
      { id: 'alpaca:AAPL', timeframe: null, strategy: 'dip' },
    ],
    settings: { behavior: 'auto', leverage: 1, paperBuyAmount: 200, refreshSeconds: 5, risk: { riskPerTrade: 0.01 } },
    defaults: { crossover: { smaFast: 8 } },
    own: [{ id: 'alpaca:AAPL', strategy: 'dip', values: { dipPct: 3 } }],
  });
  assert.deepEqual(snapshotOf({ status: {} }), { assets: [], settings: {}, defaults: {}, own: [] });
});

test('parseSetup: the saved setup back; broken text or wrong shapes = null, bad entries left out', () => {
  const setup = snapshotOf({ status: STATUS, settings: SETTINGS, strategies: STRATEGIES });
  assert.deepEqual(parseSetup(JSON.stringify(setup)), setup);
  for (const bad of [null, '', '{', '[]', '{"assets":"x"}', '"text"']) assert.equal(parseSetup(bad), null);
  const messy = parseSetup(JSON.stringify({ assets: [{ id: 'a' }, { id: '' }, 3, null], settings: [], defaults: 'x', own: [{ id: 'a', strategy: 'dip', values: {} }, { id: 'a' }] }));
  assert.deepEqual(messy, { assets: [{ id: 'a' }], settings: {}, defaults: {}, own: [{ id: 'a', strategy: 'dip', values: {} }] });
});

test('restoreSteps: remove the extra assets, add the missing ones, then candle sizes, strategies, values, settings', () => {
  const setup = snapshotOf({ status: STATUS, settings: SETTINGS, strategies: STRATEGIES });
  assert.deepEqual(restoreSteps(setup, ['binance:BTC/USDT', 'binance:ETH/USDT']), [
    ['/api/assets/remove', { id: 'binance:ETH/USDT' }],
    ['/api/assets', { spec: 'alpaca:AAPL' }],
    ['/api/assets/timeframe', { id: 'binance:BTC/USDT', timeframe: '15m' }],
    ['/api/assets/strategy', { id: 'alpaca:AAPL', name: 'dip' }],
    ['/api/strategies/options', { strategy: 'crossover', values: { smaFast: 8 } }],
    ['/api/strategies/options', { strategy: 'dip', id: 'alpaca:AAPL', values: { dipPct: 3 } }],
    ['/api/settings', { behavior: 'auto', leverage: 1, paperBuyAmount: 200, refreshSeconds: 5, risk: { riskPerTrade: 0.01 } }],
  ]);
  assert.deepEqual(restoreSteps({ assets: [{ id: 'x' }], settings: {}, defaults: {}, own: [] }, ['x']), []);
});

test('restoreText: what was loaded, and how many parts failed', () => {
  assert.equal(restoreText({ assets: [{ id: 'a' }] }, 0), '1 asset and its strategies loaded from this browser.');
  assert.equal(restoreText({ assets: [{ id: 'a' }, { id: 'b' }] }, 2), '2 assets and their strategies loaded from this browser; 2 parts could not be loaded.');
  assert.equal(restoreText({ assets: [{ id: 'a' }, { id: 'b' }] }, 1), '2 assets and their strategies loaded from this browser; 1 part could not be loaded.');
});
