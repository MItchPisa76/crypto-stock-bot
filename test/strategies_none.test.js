import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// A fresh process, so the strategy plugins are loaded with the given .env choices.
const run = (env, code) => execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, DEMO: 'true', ...env }, encoding: 'utf8' }).trim();

test('every strategy plugin off: the assets only watch (no strategy, never a buy)', () => {
  const out = run({ PLUGINS_DISABLED: 'strategy-crossover,strategy-breakout,strategy-dip,strategy-trend-pullback,strategy-squeeze,strategy-bias,strategy-hold' }, `
    const s = await import('./src/strategy/index.js');
    const up = Array.from({ length: 400 }, (_, i) => 100 + i);
    console.log(JSON.stringify({ names: s.STRATEGY_NAMES, name: s.resolveStrategy({ name: 'crossover' }).name,
      buy: s.strategySignal(up, { name: 'crossover' }, { inPosition: false }), lines: s.describeStrategy({}).lines }));`);
  assert.deepEqual(JSON.parse(out), { names: [], name: 'none', buy: 'hold', lines: [] });
});

test('one strategy plugin off: an asset that asked for it uses crossover, as for an unknown name', () => {
  const out = run({ PLUGINS_DISABLED: 'strategy-dip' }, `
    const s = await import('./src/strategy/index.js');
    console.log(JSON.stringify({ names: s.STRATEGY_NAMES, name: s.resolveStrategy({ name: 'dip' }).name }));`);
  assert.deepEqual(JSON.parse(out), { names: ['crossover', 'breakout', 'trend-pullback', 'squeeze', 'bias', 'hold'], name: 'crossover' });
});
