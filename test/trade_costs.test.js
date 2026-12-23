// The spread and slippage of a trade in the dashboard: words, sums, and that the net profit is not charged twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bothSides, costRows, spreadText } from '../client/src/costs.js';
import { ledgerRows, ledgerTotals } from '../client/src/ledger.js';
import { pairTrades } from '../client/src/format.js';

const buy = { spreadPct: 0.002, spread: 0.1, slippage: 0.05 };
const sell = { spreadPct: 0.001, spread: 0.05, slippage: 0.05 };

test('spread in words: the amount, not known, inside a forex fee or a real price', () => {
  assert.match(spreadText(buy, 'kraken:BTC/USD'), /^0.10 \$ \(0\.200% spread\)$/);
  assert.equal(spreadText({ spreadPct: null, spread: null }, 'webull:AAPL'), 'not known');
  assert.match(spreadText(buy, 'oanda:EUR/USD'), /inside the fee/);
  assert.match(spreadText(null, 'kraken:BTC/USD', { live: true }), /inside the real price/);
  assert.equal(bothSides(buy, { spread: null }, 'spread'), null);
});

test('dialog rows: every cost and their sum; nothing for a trade from before', () => {
  const rows = Object.fromEntries(costRows({ buy, sell, symbol: 'kraken:BTC/USD', fees: 0.2 }));
  assert.match(rows['All costs'], /^0.45 \$ \(fees/);
  assert.deepEqual(costRows({ symbol: 'kraken:BTC/USD', fees: 0.2 }), []);
});

test('table: a closed trade and an open position carry the spread; the net profit stays the saved one', () => {
  const raw = [
    { side: 'buy', symbol: 'x:A', price: 100, qty: 1, fee: 0.1, costs: buy, time: 1, at: 1 },
    { side: 'sell', symbol: 'x:A', price: 110, qty: 1, fee: 0.1, pnl: 9.8, costs: sell, time: 2, at: 2 },
  ];
  const open = { symbol: 'x:B', qty: 1, entry: 100, entryFee: 0.1, sellFee: 0.1, costs: buy, exitCosts: sell };
  const rows = ledgerRows([open], pairTrades(raw), { 'x:B': 101 });
  assert.ok(rows.every((r) => Math.abs(r.spread - 0.15) < 1e-9));
  assert.equal(rows[1].net, 9.8);
  const [t] = ledgerTotals(rows);
  assert.ok(Math.abs(t.closed.spread - 0.15) < 1e-9 && Math.abs(t.open.spread - 0.15) < 1e-9);
});
