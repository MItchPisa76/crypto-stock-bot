import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChanges, profileView, askProfiles, PROFILE_NAME } from '../profile.js';

const A = 'binance:BTC/USDT';
const B = 'kraken:SOL/USD';
const BASE = { strategies: { [A]: 'crossover' }, strategyOptions: { defaults: { dip: { dipBuyBelow: 15 } }, assets: { [A]: { crossover: { fastPeriod: 10 } } } } };
const opts = { assetIds: [A, B], strategyNow: (id) => (id === B ? 'breakout' : null) };

test('applyChanges merges values per asset and per strategy, checked; the base is not changed', () => {
  const before = structuredClone(BASE);
  const out = applyChanges(BASE, { assets: { [A]: { values: { slowPeriod: 30 } }, [B]: { strategy: 'dip', values: { dipBuyBelow: 5 } } }, defaults: { crossover: { fastPeriod: 8 } } }, opts);
  assert.deepEqual(BASE, before);
  assert.deepEqual(out.strategies, { [A]: 'crossover', [B]: 'dip' });
  assert.deepEqual(out.strategyOptions.assets[A].crossover, { fastPeriod: 10, slowPeriod: 30 });
  assert.deepEqual(out.strategyOptions.assets[B], { dip: { dipBuyBelow: 5 } });
  assert.deepEqual(out.strategyOptions.defaults.crossover, { fastPeriod: 8 });
  const cleared = applyChanges(BASE, { assets: { [A]: { values: {} } }, defaults: { dip: null } }, opts);
  assert.equal(cleared.strategyOptions.assets[A], undefined);
  assert.equal(cleared.strategyOptions.defaults.dip, undefined);
  // an asset without a strategy in the profile uses the one it follows now
  assert.deepEqual(applyChanges(BASE, { assets: { [B]: { values: { breakoutEntry: 30 } } } }, opts).strategyOptions.assets[B], { breakout: { breakoutEntry: 30 } });
});

test('applyChanges refuses unknown assets, strategies and options', () => {
  assert.throws(() => applyChanges(BASE, { assets: { 'x:Y': {} } }, opts), /Unknown asset/);
  assert.throws(() => applyChanges(BASE, { assets: { [A]: { strategy: 'nope' } } }, opts), /Unknown strategy/);
  assert.throws(() => applyChanges(BASE, { defaults: { crossover: { nope: 1 } } }, opts), /not an option/);
  assert.throws(() => applyChanges(BASE, 'x', opts), /changes must be/);
});

test('profileView and askProfiles', () => {
  const v = profileView({ exists: true, inUse: false, setup: BASE }, [A, B], opts.strategyNow);
  assert.equal(v.name, PROFILE_NAME);
  assert.deepEqual(v.assets, [{ id: A, strategy: 'crossover', ownValues: { fastPeriod: 10 } }, { id: B, strategy: 'breakout', ownValues: {} }]);
  assert.match(profileView({ inUse: true }).note, /in use/);
  assert.equal(askProfiles(() => {}, { action: 'get' }), null); // the plugin is off: nobody answers
  assert.deepEqual(askProfiles((e, d) => d.reply({ ok: e }), { action: 'get' }), { ok: 'strategy-profile' });
});
