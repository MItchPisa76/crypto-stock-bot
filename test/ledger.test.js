import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ledgerRows, filterRows, sortRows, nextSort, assetsIn, tradeKey, FILTER_DEFAULTS, reasonsIn, pageOf, pageWith, PAGE_SIZE } from '../client/src/ledger.js';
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

// trade profit before fees, the buy and sell fees apart, net profit after them; totals for paper and real money
test('pairTrades keeps the buy and the sell fee apart (fees = both)', async () => {
  const [oil] = pairTrades(raw).filter((t) => t.symbol === 'etoro:cfd:OIL');
  assert.deepEqual([oil.buyFee, oil.sellFee, oil.fees], [0.1, 0.1, 0.2]);
  const [eth] = pairTrades(raw).filter((t) => t.symbol === 'binance:ETH/USDT');
  assert.deepEqual([eth.buyFee, eth.sellFee, eth.fees], [null, null, 0], 'no fees recorded');
});

test('rows: trade profit (gross) before fees, net after both; a closed pnl is already net', async () => {
  const { sellFeeEstimate } = await import('../client/src/ledger.js');
  const open = rows[0]; // bought 2 at 100, now 110, buy fee 0.2
  assert.equal(open.gross, 20);
  assert.equal(open.buyFee, 0.2);
  assert.ok(Math.abs(open.sellFee - 0.22) < 1e-12, 'no paper estimate given: at the buy fee\'s rate');
  assert.ok(Math.abs(open.net - (20 - 0.2 - 0.22)) < 1e-12);
  const oil = rows.find((r) => r.asset === 'cfd:OIL');
  assert.ok(Math.abs(oil.gross - 7.2) < 1e-12, 'pnl 7 + fees 0.2');
  assert.equal(oil.net, 7);
  assert.deepEqual([oil.buyFee, oil.sellFee], [0.1, 0.1]);
  // the paper executor's own estimate wins; nothing to go on = unknown
  assert.equal(sellFeeEstimate({ sellFee: 0.5, entryFee: 0.2, entry: 100 }, 110), 0.5);
  assert.equal(sellFeeEstimate({ entry: 100 }, 110), null);
  assert.equal(sellFeeEstimate({ entryFee: 0.2, entry: 100 }, null), null);
  const noPrice = ledgerRows(positions, [], {})[0];
  assert.deepEqual([noPrice.gross, noPrice.net], [null, null]);
});

test('sorting by trade profit and by net profit', async () => {
  assert.deepEqual(sortRows(rows, { col: 'pnl', dir: 'desc' }).map((r) => r.asset), ['BTC/USDT', 'cfd:OIL', 'ETH/USDT']);
  assert.deepEqual(sortRows(rows, { col: 'net', dir: 'asc' }).map((r) => r.asset), ['ETH/USDT', 'cfd:OIL', 'BTC/USDT']);
});

test('ledgerTotals: paper and real money apart, closed and open apart, each currency apart', async () => {
  const { ledgerTotals } = await import('../client/src/ledger.js');
  const { currencyFor } = await import('../client/src/format.js');
  const mixed = ledgerRows(
    [{ symbol: 'binance:SOL/USDT', entry: 10, qty: 10, entryFee: 0.1, live: true }, { symbol: 'binance:BTC/EUR', entry: 100, qty: 1, entryFee: 0.1 }],
    pairTrades([...raw, { side: 'buy', symbol: 'binance:ADA/USDT', price: 1, qty: 100, fee: 0.1, time: 5, live: true }, { side: 'sell', symbol: 'binance:ADA/USDT', price: 0.9, qty: 100, fee: 0.09, pnl: -10.19, time: 6, live: true }]),
    { 'binance:SOL/USDT': 12, 'binance:BTC/EUR': 110 },
  );
  const groups = ledgerTotals(mixed, (r) => currencyFor(r.symbol, r.trade?.ccy));
  assert.deepEqual(groups.map((g) => g.money), ['paper', 'paper', 'real'], 'paper first');
  assert.deepEqual(groups.map((g) => `${g.money} ${g.sign}`).sort(), ['paper $', 'paper €', 'real $']);
  const real = groups.find((g) => g.money === 'real');
  assert.equal(real.closed.count, 1);
  assert.ok(Math.abs(real.closed.gross - -10) < 1e-9);
  assert.ok(Math.abs(real.closed.buyFees - 0.1) < 1e-12 && Math.abs(real.closed.sellFees - 0.09) < 1e-12);
  assert.ok(Math.abs(real.closed.net - -10.19) < 1e-12);
  assert.equal(real.open.count, 1);
  assert.ok(Math.abs(real.open.net - (20 - 0.1 - 0.12)) < 1e-9, 'open: if sold now');
  const eur = groups.find((g) => g.sign === '€');
  assert.deepEqual([eur.open.count, eur.closed.count], [1, 0]);
  // every group: net = trade profit - buy fees - sell fees
  for (const g of groups) for (const part of [g.closed, g.open]) assert.ok(Math.abs(part.net - (part.gross - part.buyFees - part.sellFees)) < 1e-9);
  assert.deepEqual(ledgerTotals([]), []);
});

test('overnight fees so far: on an open real position, in its net and in the totals; paper and closed rows have none', async () => {
  const { ledgerTotals, carryFeeOf, carryFeeText } = await import('../client/src/ledger.js');
  const rows = ledgerRows(
    [{ symbol: 'etoro:cfd:SPX500', entry: 5000, qty: 0.02, entryFee: 0, short: true, live: true, carryFee: 1.5 }, { symbol: 'binance:BTC/EUR', entry: 100, qty: 1, entryFee: 0.1 }],
    pairTrades(raw),
    { 'etoro:cfd:SPX500': 4900, 'binance:BTC/EUR': 110 },
  );
  const cfd = rows.find((r) => r.symbol === 'etoro:cfd:SPX500');
  assert.equal(cfd.carryFee, 1.5);
  assert.ok(Math.abs(cfd.gross - 2) < 1e-9);
  assert.ok(Math.abs(cfd.net - 0.5) < 1e-9, 'net = trade profit - overnight fees so far');
  assert.equal(rows.find((r) => r.symbol === 'binance:BTC/EUR').carryFee, null);
  assert.ok(rows.filter((r) => r.kind === 'closed').every((r) => r.carryFee === null));
  const real = ledgerTotals(rows).find((g) => g.money === 'real');
  assert.equal(real.open.carryFees, 1.5);
  for (const g of ledgerTotals(rows)) for (const part of [g.closed, g.open]) assert.ok(Math.abs(part.net - (part.gross - part.buyFees - part.sellFees - part.carryFees)) < 1e-9);
  assert.equal(carryFeeOf({ carryFee: 0 }), null);
  assert.equal(carryFeeOf({}), null);
  assert.equal(carryFeeOf({ carryFee: -0.4 }), -0.4, 'money back, such as a dividend');
  const fmt = (v) => `${v.toFixed(2)} $`;
  assert.equal(carryFeeText(1.5, fmt), '1.50 $ overnight so far');
  assert.equal(carryFeeText(-0.4, fmt), '0.40 $ back so far (overnight, dividends)');
});

test('filters: paper / real money and what ended a trade (open positions have no reason)', () => {
  const live = ledgerRows([{ ...positions[0], live: true }], pairTrades(raw), {});
  const pick = (f) => filterRows(live, { ...FILTER_DEFAULTS, ...f }).map((r) => r.asset);
  assert.deepEqual(pick({ money: 'real' }), ['BTC/USDT']);
  assert.deepEqual(pick({ money: 'paper' }), ['ETH/USDT', 'cfd:OIL']);
  assert.deepEqual(pick({ ended: 'stop-loss' }), ['ETH/USDT']);
  assert.deepEqual(reasonsIn(live), ['stop-loss', 'take-profit']);
  assert.equal(filterRows(live, { status: 'all' }).length, 3, 'a filter left out lets everything through');
});

test('pages: the rows of one page, numbers shown, the page kept in range, the page of a row', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ key: `k${i}` }));
  const p1 = pageOf(many);
  assert.equal(PAGE_SIZE, 25);
  assert.deepEqual([p1.rows.length, p1.page, p1.pages, p1.from, p1.to], [25, 1, 3, 1, 25]);
  const p3 = pageOf(many, 3, 25);
  assert.deepEqual([p3.rows.length, p3.from, p3.to, p3.rows[0].key], [10, 51, 60, 'k50']);
  assert.equal(pageOf(many, 9).page, 3, 'past the end = the last page');
  assert.equal(pageOf(many, 0).page, 1);
  assert.equal(pageOf(many, 1, 50).pages, 2);
  assert.equal(pageOf(many, 1, 7).rows.length, 25, 'an unknown size = the usual one');
  assert.deepEqual([pageOf([]).pages, pageOf([]).from, pageOf([]).to], [1, 0, 0]);
  assert.equal(pageWith(many, 'k30'), 2);
  assert.equal(pageWith(many, 'k30', 100), 1);
  assert.equal(pageWith(many, 'nope'), null);
});

test('pairTrades keeps the buy\'s rate into account money as entryFx, only for broker stocks (ccy set)', () => {
  const [stock] = pairTrades([
    { symbol: 'ibkr:AAPL', side: 'buy', price: 200, qty: 1, time: 1000, ccy: 'USD', fx: 0.92 },
    { symbol: 'ibkr:AAPL', side: 'sell', price: 210, qty: 1, time: 2000, pnl: 9.2, ccy: 'USD', fx: 0.93 },
  ])
  assert.equal(stock.entryFx, 0.92, 'the buy\'s rate, not the sell\'s')
  assert.equal(stock.exitFx, 0.93, 'the sale\'s rate (currency-portfolios)')
  const [oil] = pairTrades(raw).filter((t) => t.symbol === 'etoro:cfd:OIL')
  assert.equal('entryFx' in oil, false, 'no ccy on the buy = no entryFx')
})

test('ledgerRows keep what the entry-euro plugin reads: the open position and the closed trade with its entryFx', () => {
  const [open, closed] = ledgerRows(
    [{ symbol: 'ibkr:MSFT', entry: 400, qty: 1, openedAt: 10, ccy: 'USD', fx: 0.9 }],
    pairTrades([
      { symbol: 'ibkr:AAPL', side: 'buy', price: 200, qty: 1, time: 1000, ccy: 'USD', fx: 0.92 },
      { symbol: 'ibkr:AAPL', side: 'sell', price: 210, qty: 1, time: 2000, pnl: 9.2, ccy: 'USD' },
    ]), {})
  assert.equal(open.position.fx, 0.9)
  assert.equal(open.position.ccy, 'USD')
  assert.equal(closed.trade.entryFx, 0.92)
  assert.equal(closed.openedAt, 1000)
})
