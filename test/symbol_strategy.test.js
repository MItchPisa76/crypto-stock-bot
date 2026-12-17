// The asset list names each asset's strategy: status.symbols[].strategy = { name, label } of that asset's own
// strategy, and it follows a switch of strategy.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-symbol-strategy-${process.pid}.json`);

const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');
const { describeStrategy } = await import('../src/strategy/index.js');

test('each asset in the status names its own strategy, and a switch shows at once', async (ctx) => {
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT', 'kraken:SOL/USD']), demo: true });
  await t.start();
  ctx.after(() => t.stop());
  const of = () => Object.fromEntries(t.getStatus('binance:BTC/USDT').symbols.map((s) => [s.symbol, s.strategy]));
  const crossover = describeStrategy({ name: 'crossover' });
  assert.deepEqual(of()['binance:BTC/USDT'], { name: 'crossover', label: crossover.label });
  await t.setStrategy('binance:BTC/USDT', 'dip');
  assert.deepEqual(of()['binance:BTC/USDT'], { name: 'dip', label: describeStrategy({ name: 'dip' }).label });
  assert.equal(of()['kraken:SOL/USD'].name, 'crossover', 'the other asset keeps its own');
  await t.setStrategy('binance:BTC/USDT', null);
});
