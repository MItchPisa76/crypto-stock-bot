import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { optionsText, riskText, entryFrom } from '../summary.js';
import { HistoryStore } from '../store.js';
import { flatRows, filterRows, sortRows, signalsText, choicesOf } from '../ui/rows.js';

const OPTIONS = [
  { key: 'fast', label: 'Fast average', type: 'int' },
  { key: 'kind', label: 'Average type', type: 'choice', choices: [{ value: 'sma', label: 'Simple' }, { value: 'ema', label: 'Exponential' }] },
  { key: 'sharpDrop', label: 'On a sharp drop', type: 'choice', group: 'Sharp drop', choices: [{ value: 'off', label: 'Off' }, { value: 'sell', label: 'Sell' }] },
  { key: 'dropPct', label: 'Drop', type: 'number', group: 'Sharp drop' },
];
const DEFAULTS = { fast: 9, kind: 'sma', sharpDrop: 'off', dropPct: 1 };

test('options text lists only the changed values, by label', () => {
  assert.equal(optionsText(DEFAULTS, OPTIONS, DEFAULTS), 'defaults');
  assert.equal(optionsText({ ...DEFAULTS, fast: 12, kind: 'ema' }, OPTIONS, DEFAULTS), 'Fast average 12, Average type: Exponential');
  assert.equal(optionsText({ ...DEFAULTS, sharpDrop: 'sell', dropPct: 0.5 }, OPTIONS, DEFAULTS), 'On a sharp drop: Sell, Drop 0.5');
});

test('options text leaves out the values of a signal that is off', () => {
  assert.equal(optionsText({ ...DEFAULTS, dropPct: 0.5 }, OPTIONS, DEFAULTS), 'defaults');
});

test('risk text in percent', () => {
  assert.equal(riskText({ stopLossPct: 0.02, takeProfitPct: 0.04, trailingStopPct: 0, feePct: 0.001, slippagePct: 0.0005 }),
    'stop 2%, take-profit 4%, fee 0.1%, slippage 0.05%');
  assert.equal(riskText({ stopAtrMult: 2, takeProfitPct: 0, trailingStopPct: 0.01 }), 'stop 2 ATR, no take-profit, trailing 1%');
});

const event = {
  at: 1000, asset: 'binance:BTC/USDT', timeframe: '5m', days: 60, current: 'a', best: 'a',
  risk: { stopLossPct: 0.02, takeProfitPct: 0.04 }, buyHoldReturnPct: -2,
  rows: [
    { name: 'a', label: 'A', options: { ...DEFAULTS, fast: 12, name: 'a' }, metrics: { totalReturnPct: 5, maxDrawdownPct: 1, trades: 10, winRatePct: 60, sharpe: 1.2 }, recent: { totalReturnPct: 2 }, signals: { 'Sharp drop': 3 }, equityCurve: [1, 2] },
    { name: 'gone', label: 'Gone', options: {}, metrics: { totalReturnPct: -1, trades: 2 }, recent: { totalReturnPct: 0 } },
  ],
};
const describe = (name) => (name === 'a' ? { options: OPTIONS, defaults: DEFAULTS } : null);

test('a saved run keeps the result and the options text, not the curves', () => {
  const e = entryFrom(event, describe);
  assert.equal(e.id, '1000');
  assert.equal(e.risk, 'stop 2%, take-profit 4%');
  assert.deepEqual(e.rows[0], { name: 'a', label: 'A', options: 'Fast average 12', returnPct: 5, recentPct: 2, drawdownPct: 1, trades: 10, winRatePct: 60, sharpe: 1.2, signals: { 'Sharp drop': 3 } });
  assert.equal(e.rows[1].options, 'unknown strategy');
  assert.equal(JSON.stringify(e).includes('equityCurve'), false);
});

test('the store keeps the newest first, at most max, and deletes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bthist-'));
  const file = path.join(dir, 'h.json');
  const s = new HistoryStore({ file, max: 2 });
  s.add({ id: '1', rows: [] }); s.add({ id: '2', rows: [] }); s.add({ id: '3', rows: [] });
  assert.deepEqual(s.list().map((r) => r.id), ['3', '2']);
  assert.deepEqual(new HistoryStore({ file }).list().map((r) => r.id), ['3', '2']); // read back from the file
  assert.equal(s.remove(['3']), 1);
  assert.equal(s.clear(), 1);
  const mem = new HistoryStore({ file: null });
  mem.add({ id: 'x', rows: [] });
  assert.equal(mem.list().length, 1);
});

test('table rows: one per strategy, filters and orders', () => {
  const runs = [entryFrom({ ...event, at: 2000, asset: 'kraken:SOL/USD' }, describe), entryFrom(event, describe)];
  const rows = flatRows(runs);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].best, true);
  assert.equal(filterRows(rows, { asset: 'kraken:SOL/USD', strategy: 'a' }).length, 1);
  assert.deepEqual(sortRows(rows, 'return').map((r) => r.returnPct), [5, 5, -1, -1]);
  assert.deepEqual(sortRows(rows, 'newest').map((r) => r.at), [2000, 2000, 1000, 1000]);
  assert.equal(signalsText({ 'Sharp drop': 3, 'Sell signal': 1 }), 'Sharp drop 3, Sell signal 1');
  assert.deepEqual(choicesOf(rows, 'name', 'label'), [{ value: 'a', label: 'A' }, { value: 'gone', label: 'Gone' }]);
});
