// The comparison after tax on a real strategy comparison: the sales the core gives (`closed`) add up to
// each row's profit, and the tax ranking uses them as they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-taxcmp-${process.pid}.json`);

const { compareStrategies } = await import('../../../backtest/compare.js');
const { generateSynthetic } = await import('../../../backtest/data.js');
const { comparisonAfterTax } = await import('../backtestTax.js');
const { defaults } = await import('../settings.js');

const near = (a, b) => Math.abs(a - b) < 0.05;

test('a real comparison: every row taxed, profit = sum of its sales, tax never negative, sorted after tax', () => {
  const candles = generateSynthetic({ n: 3000, timeframe: '1h', seed: 11 });
  const latest = compareStrategies(candles, { timeframe: '1h', symbol: 'X/USD', assetType: 'crypto', startingEquity: 10_000, strategy: {}, risk: { feePct: 0.001 } });
  const out = comparisonAfterTax(latest, 'crypto', defaults());
  assert.ok(out, 'every row carries its sales');
  assert.equal(out.rows.length, latest.rows.length);
  for (const row of out.rows) {
    const source = latest.rows.find((r) => r.name === row.name);
    const sum = source.closed.reduce((s, c) => s + c.pnl, 0);
    assert.ok(near(row.profit, sum), `${row.name}: ${row.profit} vs ${sum}`);
    assert.ok(row.tax >= 0, `${row.name}: tax ${row.tax}`);
    assert.ok(near(row.afterTax, row.profit - row.tax), row.name);
    assert.equal(row.trades, source.closed.length);
  }
  for (let i = 1; i < out.rows.length; i++) assert.ok(out.rows[i - 1].afterTax >= out.rows[i].afterTax, 'sorted by profit after tax');
  assert.equal(out.firstAfter, out.rows[0].name);
  assert.ok(out.benchmark, 'buy and hold is taxed too');
  assert.equal(out.benchmark.trades, 1, 'one sale at the end');
});

test('an older comparison without sales: no tax panel numbers, no error', () => {
  assert.equal(comparisonAfterTax({ rows: [{ name: 'a', metrics: {} }] }, 'stock', defaults()), null);
  assert.equal(comparisonAfterTax(null, 'stock', defaults()), null);
});
