import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRATEGIES } from '../src/strategy/index.js';
import { checkOptionList, checkOptions, checkValue } from '../src/strategy/options.js';
import { assetsWithValues, restoreStrategyOptions, savedAssetValues, savedDefaults, setStrategyOptions, snapshotStrategyOptions } from '../src/strategy/userOptions.js';

const int = { key: 'n', label: 'Period', type: 'int', min: 2, max: 10 };

test('option values: numbers, whole numbers, limits, choices and on/off are checked with plain messages', () => {
  assert.equal(checkValue(int, '5'), 5, 'a number typed as text is accepted');
  assert.throws(() => checkValue(int, 2.5), /Period: must be a whole number/);
  assert.throws(() => checkValue(int, 1), /at least 2/);
  assert.throws(() => checkValue(int, 11), /at most 10/);
  assert.throws(() => checkValue(int, 'abc'), /must be a number/);
  assert.equal(checkValue({ key: 'g', label: 'Gap', type: 'number' }, 0.25), 0.25);
  const choice = { key: 't', label: 'Type', type: 'choice', choices: [{ value: 'sma' }, { value: 'ema' }] };
  assert.equal(checkValue(choice, 'ema'), 'ema');
  assert.throws(() => checkValue(choice, 'wma'), /one of sma, ema/);
  assert.throws(() => checkValue({ key: 'b', label: 'Exit', type: 'bool' }, 'yes'), /on or off/);
});

test('option lists: malformed lists are refused when a strategy registers', () => {
  assert.throws(() => checkOptionList('x', 'no', {}), /must be a list/);
  assert.throws(() => checkOptionList('x', [{ key: 'a', label: 'A', type: 'text' }], { a: 1 }), /type "text"/);
  assert.throws(() => checkOptionList('x', [{ key: 'a', label: 'A', type: 'choice' }], { a: 1 }), /needs choices/);
  assert.throws(() => checkOptionList('x', [{ key: 'a', label: 'A', type: 'int' }], {}), /no default/);
  for (const [id, def] of Object.entries(STRATEGIES)) assert.doesNotThrow(() => checkOptionList(id, def.options, def.defaults), id);
});

test('saved strategy options: defaults per strategy, values per asset, unknown keys refused', () => {
  const name = 'crossover';
  assert.ok(STRATEGIES[name], 'the crossover plugin is on by default');
  assert.throws(() => checkOptions(STRATEGIES[name], { nope: 1 }), /"nope" is not an option/);
  restoreStrategyOptions(null);
  try {
    setStrategyOptions({ strategy: name, values: { fastPeriod: 12 } });
    setStrategyOptions({ strategy: name, id: 'binance:BTC/USDT', values: { slowPeriod: 30 } });
    assert.deepEqual(savedDefaults(name), { fastPeriod: 12 });
    assert.deepEqual(savedAssetValues('binance:BTC/USDT', name), { slowPeriod: 30 });
    assert.deepEqual(assetsWithValues(name), { 'binance:BTC/USDT': { slowPeriod: 30 } });
    assert.throws(() => setStrategyOptions({ strategy: name, values: { fastPeriod: 1 } }), /at least 2/);
    assert.throws(() => setStrategyOptions({ strategy: 'gone', values: {} }), /no strategy called "gone"/);
    setStrategyOptions({ strategy: name, id: 'binance:BTC/USDT', values: {} });
    assert.deepEqual(assetsWithValues(name), {}, 'an empty set = back to the defaults, nothing saved');
  } finally { restoreStrategyOptions(null); }
});

test('saved strategy options: restore drops bad values of loaded strategies, keeps an unloaded one as it was', () => {
  restoreStrategyOptions({
    defaults: { crossover: { fastPeriod: 9, slowPeriod: 'x' }, 'my-off-plugin': { anything: 1 } },
    assets: { 'kraken:ETH/USD': { crossover: { entryWindow: 999 } } },
  });
  try {
    const s = snapshotStrategyOptions();
    assert.deepEqual(s.defaults.crossover, { fastPeriod: 9 });
    assert.deepEqual(s.defaults['my-off-plugin'], { anything: 1 });
    assert.deepEqual(s.assets, {}, 'an asset left with no valid value is not kept');
  } finally { restoreStrategyOptions(null); }
});
