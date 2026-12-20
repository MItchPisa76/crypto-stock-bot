// A whole strategy setup at once (used by the strategy-profiles plugin): settings.js snapshotStrategyChoices /
// replaceStrategyChoices and trader strategySetup / applyStrategySetup. Demo trader, not started: no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-strategy-setup-${process.pid}.json`);

const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');
const { snapshotStrategyChoices, replaceStrategyChoices, restoreSettings, snapshotSettings, getStrategyOverride, setStrategyOverride } = await import('../src/settings.js');

const BTC = 'binance:BTC/USDT';
const SOL = 'kraken:SOL/USD';

test('replaceStrategyChoices: every choice replaced; a valid name of a strategy that is off is parked and kept, junk dropped', (ctx) => {
  ctx.after(() => replaceStrategyChoices({}));
  setStrategyOverride(BTC, 'dip');
  replaceStrategyChoices({ [SOL]: 'breakout', 'x:A': 'some-plugin-off', 'x:B': 'Not A Name', 'x:C': 3 });
  assert.equal(getStrategyOverride(BTC), null, 'the old choice is gone');
  assert.equal(getStrategyOverride(SOL), 'breakout');
  assert.deepEqual(snapshotStrategyChoices(), { [SOL]: 'breakout', 'x:A': 'some-plugin-off' });
  assert.deepEqual(snapshotSettings().strategies, { [SOL]: 'breakout', 'x:A': 'some-plugin-off' }, 'parked names are saved too');
  replaceStrategyChoices(undefined);
  assert.deepEqual(snapshotStrategyChoices(), {});
});

test('restoreSettings keeps parking names the same way', (ctx) => {
  ctx.after(() => replaceStrategyChoices({}));
  restoreSettings({ ...snapshotSettings(), strategies: { [BTC]: 'dip', 'x:A': 'plugin-off', 'x:B': '!' } });
  assert.deepEqual(snapshotStrategyChoices(), { [BTC]: 'dip', 'x:A': 'plugin-off' });
});

test('applyStrategySetup: only assets whose strategy or values change are switched; strategySetup gives the setup back', async (ctx) => {
  const t = new Trader({ assets: parseAssets([BTC, SOL]), demo: true });
  ctx.after(async () => { await t.applyStrategySetup({}); t.stop(); });
  const setup = { strategies: { [BTC]: 'dip' }, strategyOptions: { defaults: {}, assets: {} } };
  assert.deepEqual(await t.applyStrategySetup(setup), [BTC]);
  assert.deepEqual(t.strategySetup(), setup);
  assert.deepEqual(await t.applyStrategySetup(setup), [], 'the same setup again changes nothing');
  const copy = t.strategySetup();
  copy.strategies[SOL] = 'breakout';
  assert.equal(getStrategyOverride(SOL), null, 'strategySetup is a copy');
  assert.deepEqual(await t.applyStrategySetup({}), [BTC]);
  assert.deepEqual(t.strategySetup(), { strategies: {}, strategyOptions: { defaults: {}, assets: {} } });
});
