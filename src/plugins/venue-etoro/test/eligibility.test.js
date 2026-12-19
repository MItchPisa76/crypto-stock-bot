// eToro's limits for CFD and short orders (eligibility.js): read strictly, the strictest configuration wins,
// an order that does not fit is refused in plain words, a stop never comes closer than allowed nor goes deeper.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readEligibility, limitsFor, orderProblem, allowedStop } from '../eligibility.js';

// eToro's own example answer (route spec getInstrumentEligibilityDemo, December 2026), plus a short configuration
const EXAMPLE = {
  currency: 'USD',
  eligibilities: [{
    instrumentId: 1001, symbol: 'AAPL', minPositionExposure: 50.0, allowOpenPosition: true, allowClosePosition: true,
    leverageConfigs: [
      { settlementType: 'CFD', direction: 'LONG', leverageValues: [1, 2, 5], isPotential: false, minPositionAmount: 50.0, allowEditStopLoss: true, minStopLossPercentage: 5.0, maxStopLossPercentage: 50.0, defaultStopLossPercentage: 50.0 },
      { settlementType: 'REAL', direction: 'LONG', leverageValues: [1], minPositionAmount: 10.0, allowEditStopLoss: true, minStopLossPercentage: 0, maxStopLossPercentage: 100.0 },
      { settlementType: 'CFD', direction: 'short', leverageValues: [1, 2], minPositionAmount: 50.0, allowEditStopLoss: true, minStopLossPercentage: 5.0, maxStopLossPercentage: 50.0 },
    ],
  }],
  notFoundInstrumentIds: [], notFoundSymbols: [],
};

test('read: eToro\'s example; direction in any case; another instrument or a missing field is refused', () => {
  const e = readEligibility(EXAMPLE, 1001);
  assert.equal(e.allowOpen, true);
  assert.equal(e.minExposure, 50);
  assert.deepEqual(e.configs.map((c) => c.direction), ['long', 'long', 'short']);
  assert.throws(() => readEligibility(EXAMPLE, 42), /eligibility answer the bot does not recognise/);
  assert.throws(() => readEligibility({}, 1001), /eligibility/);
  const bad = structuredClone(EXAMPLE);
  delete bad.eligibilities[0].leverageConfigs[0].maxStopLossPercentage;
  assert.throws(() => readEligibility(bad, 1001), /eligibility/);
  const odd = structuredClone(EXAMPLE);
  odd.eligibilities[0].leverageConfigs[0].direction = 'up';
  assert.throws(() => readEligibility(odd, 1001), /eligibility/);
});

test('limits at 1x: the strictest of every configuration of that direction', () => {
  const e = readEligibility(EXAMPLE, 1001);
  assert.deepEqual(limitsFor(e, false), { minAmount: 50, allowEditStop: true, minStopPct: 5, maxStopPct: 50 });
  assert.deepEqual(limitsFor(e, true), { minAmount: 50, allowEditStop: true, minStopPct: 5, maxStopPct: 50 });
  const noShort = { ...e, configs: e.configs.filter((c) => c.direction === 'long') };
  assert.equal(limitsFor(noShort, true), null);
  const only2x = { ...e, configs: [{ ...e.configs[2], leverages: [2] }] };
  assert.equal(limitsFor(only2x, true), null, 'no 1x short = none');
});

test('orders that do not fit are refused with the reason; the bot never widens a stop to fit', () => {
  const e = readEligibility(EXAMPLE, 1001);
  const ask = (o) => orderProblem(e, { short: true, cost: 100, stopPct: 6, symbol: 'AAPL', ...o });
  assert.equal(ask({}), null);
  assert.match(ask({ stopPct: 2 }), /at least 5% from the price \(it is 2%\): set a wider stop-loss for this asset/);
  assert.match(ask({ stopPct: 60 }), /at most 50% from the price/);
  assert.match(ask({ cost: 40 }), /smallest position on AAPL is 50 dollars/);
  assert.match(orderProblem({ ...e, allowOpen: false }, { short: true, cost: 100, stopPct: 6, symbol: 'AAPL' }), /does not allow new positions/);
  assert.match(orderProblem({ ...e, configs: [] }, { short: true, cost: 100, stopPct: 6, symbol: 'AAPL' }), /does not offer short positions on AAPL without leverage/);
  const fixed = { ...e, configs: e.configs.map((c) => ({ ...c, allowEditStop: false })) };
  assert.match(orderProblem(fixed, { short: true, cost: 100, stopPct: 6, symbol: 'AAPL' }), /does not let the bot move the stop-loss/);
});

test('a moved stop: as asked when allowed, else the closest allowed rate, never deeper than the stop in force', () => {
  const lim = { minStopPct: 5 };
  // a short at price 100: the closest allowed stop is 105
  assert.equal(allowedStop(lim, { short: true, price: 100, asked: 110, current: 120 }), 110);
  assert.equal(allowedStop(lim, { short: true, price: 100, asked: 102, current: 120 }), 105);
  assert.equal(allowedStop(lim, { short: true, price: 100, asked: 102, current: 104 }), 104, 'never moved deeper');
  // a long at price 100: the closest allowed stop is 95
  assert.equal(allowedStop(lim, { short: false, price: 100, asked: 98, current: 90 }), 95);
  assert.equal(allowedStop(lim, { short: false, price: 100, asked: 93, current: 90 }), 93);
  assert.equal(allowedStop(lim, { short: false, price: 100, asked: 98, current: 96 }), 96);
});
