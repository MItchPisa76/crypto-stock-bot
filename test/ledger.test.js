import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ledgerRows, filterRows, sortRows, nextSort, assetsIn, tradeKey, FILTER_DEFAULTS } from '../client/src/ledger.js';
import { pairTrades } from '../client/src/format.js';

const positions = [{ symbol: 'binance:BTC/USDT', entry: 100, qty: 2, leverage: 1, openedAt: 5000, entryFee: 0.2 }];
const raw = [
  { symbol: 'etoro:cfd:OIL', side: 'buy', price: 70, qty: 1, time: 1000, fee: 0.1 },
  { symbol: 'etoro:cfd:OIL', side: 'sell', price: 77, qty: 1, time: 2000, at: 2050, pnl: 7, reason: 'take-profit', fee: 0.1 },
  { symbol: 'binance:ETH/USDT', side: 'buy', price: 50, qty: 1, time: 3000, short: true },
  { symbol: 'binance:ETH/USDT', side: 'sell', price: 55, qty: 1, time: 4000, pnl: -5, short: true, reason: 'stop-loss' },
];
const rows = ledgerRows(positions, pairTrades(raw), { 'binance:BTC/USDT': 110 });

test('one row per open position and per closed trade, open first, the same fields on both', () => {
  assert.deepEqual(rows.map((r) => [r.kind, r.asset]), [['open', 'BTC/USDT'], ['closed', 'ETH/USDT'], ['closed', 'cfd:OIL']]);
  assert.equal(rows[0].pnl, 20);
  assert.equal(rows[0].pnlPct, 10);
  assert.equal(rows[1].pnlPct, -10, 'a short that rose lost');
  assert.equal(rows[2].key, tradeKey('etoro:cfd:OIL', 2050), 'the key uses the clock time it closed, like the chart dot');
  assert.equal(ledgerRows(positions, [], {})[0].pnl, null, 'no price yet: no profit');
});

test('filters: open / closed, one asset, long / short, win / loss', () => {
  const pick = (f) => filterRows(rows, { ...FILTER_DEFAULTS, ...f }).map((r) => r.asset);
  assert.deepEqual(pick({}), ['BTC/USDT', 'ETH/USDT', 'cfd:OIL']);
  assert.deepEqual(pick({ status: 'closed' }), ['ETH/USDT', 'cfd:OIL']);
  assert.deepEqual(pick({ asset: 'etoro:cfd:OIL' }), ['cfd:OIL']);
  assert.deepEqual(pick({ side: 'short' }), ['ETH/USDT']);
  assert.deepEqual(pick({ side: 'long', result: 'win' }), ['BTC/USDT', 'cfd:OIL']);
  assert.deepEqual(pick({ result: 'loss' }), ['ETH/USDT']);
  assert.deepEqual(assetsIn(rows).map(([, a]) => a), ['BTC/USDT', 'cfd:OIL', 'ETH/USDT'], 'A to Z, ignoring capitals');
});

test('sorting: click a header for biggest first, again to flip, a third time back to the usual order', () => {
  assert.deepEqual(sortRows(rows, { col: 'pnl', dir: 'desc' }).map((r) => r.pnl), [20, 7, -5]);
  assert.deepEqual(sortRows(rows, { col: 'pnl', dir: 'asc' }).map((r) => r.pnl), [-5, 7, 20]);
  assert.deepEqual(sortRows(rows, { col: 'closed', dir: 'desc' }).map((r) => r.kind), ['open', 'closed', 'closed'], 'open counts as newest');
  assert.deepEqual(sortRows(rows, null), rows);
  let s = nextSort(null, 'pnl');
  assert.deepEqual(s, { col: 'pnl', dir: 'desc' });
  s = nextSort(s, 'pnl');
  assert.deepEqual(s, { col: 'pnl', dir: 'asc' });
  assert.equal(nextSort(s, 'pnl'), null);
  assert.deepEqual(nextSort(null, 'asset'), { col: 'asset', dir: 'asc' }, 'names start A to Z');
});
