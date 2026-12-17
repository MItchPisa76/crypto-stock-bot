// asset-positions: registers one panel at the bottom of the asset view, counts the asset's rows, and the core
// table it uses keeps only that asset's rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import register, { PANEL } from '../index.js';
import { countsOf } from '../ui/counts.js';
import { ledgerRows, filterRows, FILTER_DEFAULTS } from '../../../../client/src/ledger.js';

test('register: only the asset-positions panel', () => {
  const calls = [];
  register({ panel: (p) => calls.push(p) });
  assert.deepEqual(calls, [PANEL]);
  assert.equal(PANEL.id, 'asset-positions');
});

test('countsOf: open positions and closed trades of one asset only', () => {
  const positions = [{ symbol: 'binance:BTC/USDT' }, { symbol: 'binance:ETH/USDT' }];
  const trades = [{ symbol: 'binance:BTC/USDT' }, { symbol: 'binance:BTC/USDT' }, { symbol: 'binance:ETH/USDT' }];
  assert.deepEqual(countsOf('binance:BTC/USDT', positions, trades), { open: 1, closed: 2 });
  assert.deepEqual(countsOf('alpaca:AAPL', positions, trades), { open: 0, closed: 0 });
  assert.deepEqual(countsOf('x'), { open: 0, closed: 0 });
});

test('the table\'s asset filter keeps only that asset\'s open and closed rows', () => {
  const positions = [{ symbol: 'binance:BTC/USDT', entry: 100, qty: 1, openedAt: 1 }, { symbol: 'binance:ETH/USDT', entry: 10, qty: 1, openedAt: 1 }];
  const trades = [
    { symbol: 'binance:BTC/USDT', entry: 90, exit: 95, qty: 1, pnl: 5, exitTime: 2, reason: 'signal' },
    { symbol: 'binance:ETH/USDT', entry: 9, exit: 8, qty: 1, pnl: -1, exitTime: 3, reason: 'stop-loss' },
  ];
  const rows = filterRows(ledgerRows(positions, trades, {}), { ...FILTER_DEFAULTS, asset: 'binance:BTC/USDT' });
  assert.deepEqual(rows.map((r) => [r.kind, r.symbol]).sort(), [['closed', 'binance:BTC/USDT'], ['open', 'binance:BTC/USDT']]);
});
