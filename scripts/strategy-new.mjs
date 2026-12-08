/**
 * npm run strategy:new -- my-idea
 * Makes a new strategy plugin in src/plugins/strategy-my-idea/ with a working example (buy above a moving
 * average, sell below it), its options and its tests. Change the example into your idea, then run
 * npm test. See docs/strategies.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const id = String(process.argv[2] || '').trim().toLowerCase();
if (!/^[a-z][a-z0-9-]{1,30}$/.test(id) || id.startsWith('strategy-')) {
  console.error('Usage: npm run strategy:new -- my-idea   (lowercase letters, digits and -, without "strategy-")');
  process.exit(1);
}
const name = `strategy-${id}`;
const dir = path.join(ROOT, 'src', 'plugins', name);
if (fs.existsSync(dir)) { console.error(`${path.relative(ROOT, dir)} already exists.`); process.exit(1); }
const fn = id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

const files = {
  'plugin.json': `${JSON.stringify({ name, version: '1.0.0', description: `${id}: describe when it buys and sells`, group: 'strategies', needs: [], enabledByDefault: true }, null, 2)}\n`,
  [`${id}.js`]: `import { SMA } from 'technicalindicators';
import { last, lastOf } from '../../strategy/tools.js';

/** Every option needs a default here and an entry in OPTIONS (index.js). */
export const DEFAULTS = { period: 50 };

/**
 * The rule. \`closes\` are closing prices, oldest first, up to the last closed candle (never the future).
 * \`p\` = DEFAULTS with the user's values on top. Return 'buy', 'sell' or 'hold'.
 * Example: buy when the close is above its average of \`period\` candles, sell when it is below.
 */
export function ${fn}Signal(closes, p, { inPosition = false } = {}) {
  if (closes.length < p.period + 1) return 'hold'; // not enough candles yet
  const average = lastOf(SMA, p.period, closes);
  const close = last(closes);
  if (inPosition) return close < average ? 'sell' : 'hold';
  return close > average ? 'buy' : 'hold';
}
`,
  'index.js': `import { SMA, RSI } from 'technicalindicators';
import { lastOf } from '../../strategy/tools.js';
import { ${fn}Signal, DEFAULTS } from './${id}.js';

/** What people can change on the Strategies tab: { key, label, hint, type: int|number|choice|bool, min, max, step, choices }. */
export const OPTIONS = [
  { key: 'period', label: 'Average', type: 'int', min: 2, max: 400, hint: 'Candles in the moving average.' },
];

export const STRATEGY = {
  label: '${id}',
  description: 'Buys when the price closes above its moving average; sells when it closes below.',
  defaults: DEFAULTS,
  options: OPTIONS,
  signal: ${fn}Signal,
  warmup: (p) => p.period + 1, // candles needed before the first signal
  // two lines for the chart (smaFast, smaSlow; null = none) and an RSI value for the panel under it
  lines: (closes, p) => ({ smaFast: lastOf(SMA, p.period, closes), smaSlow: null, rsi: lastOf(RSI, 14, closes) }),
  lineLabels: (p) => [\`SMA \${p.period}\`],
};

// Only api.addStrategy here: the backtester loads strategy plugins without the rest of the plugin API.
export default function register(api) {
  api.addStrategy('${id}', STRATEGY);
}
`,
  'test/contract.test.js': `import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStrategyContract } from '../../../strategy/contract.js';
import register, { STRATEGY } from '../index.js';

test('${name} follows the strategy rules and registers as "${id}"', () => {
  const { signals } = checkStrategyContract('${id}', STRATEGY);
  assert.ok(signals.includes('buy') && signals.includes('sell'), 'buys and sells on the sample prices');
  const added = [];
  register({ addStrategy: (id, def) => added.push([id, def]) });
  assert.deepEqual(added, [['${id}', STRATEGY]]);
});
`,
  [`test/${id}.test.js`]: `import test from 'node:test';
import assert from 'node:assert/strict';
import { ${fn}Signal, DEFAULTS } from '../${id}.js';

// Write the cases that show your idea: made-up closes in, the signal you expect out.
test('${id}: buys above the average, sells below it, waits for enough candles', () => {
  const p = { ...DEFAULTS, period: 5 };
  const flat = Array(10).fill(100);
  assert.equal(${fn}Signal(flat.slice(0, 3), p), 'hold');
  assert.equal(${fn}Signal([...flat, 110], p, { inPosition: false }), 'buy');
  assert.equal(${fn}Signal([...flat, 90], p, { inPosition: true }), 'sell');
  assert.equal(${fn}Signal([...flat, 110], p, { inPosition: true }), 'hold');
});
`,
};

for (const [file, text] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}
console.log(`Made ${path.relative(ROOT, dir)}/ (${Object.keys(files).join(', ')}).
Next: change ${id}.js (the rule), OPTIONS in index.js, the tests; then npm test.
It is on after the next start; pick it per asset on the Strategies tab. Try it: npm run backtest -- --synthetic --strategy ${id}`);
