import { fakeEtoro } from './fakeEtoro.js';

/**
 * A fake eToro demo account with state, for the broker tests: instruments by symbol, a portfolio, cash.
 * Orders open positions at the current rate; close removes them; PATCH sets the stop-loss rate.
 * `lagPolls` makes a new position (or a close) show only after that many portfolio reads, like eToro's
 * background execution. Shorts (transaction sellShort) open with isBuy false and need a stop above the price;
 * `limits` = the eligibility answer per instrument (POST .../eligibility); `fees` is put on new positions as totalFees.
 * Everything is in memory; no network.
 */
export function fakeAccount({ instruments = { AAPL: 1001, BTC: 100000, SPX500: 27 }, rates = { 1001: 200, 100000: 50_000, 27: 5000 }, cash = 1000, lagPolls = 1, limits = {} } = {}) {
  const state = { positions: [], cash, nextId: 500, pendingOpen: [], pendingClose: [], closed: [], rates, ignoreStops: false, limits, fees: 0, eligibilityReads: 0 };
  const portfolioRead = () => {
    // background execution: pending opens and closes land after `lagPolls` reads
    for (const p of state.pendingOpen) if (--p.lag < 0) state.positions.push(p.pos);
    state.pendingOpen = state.pendingOpen.filter(p => p.lag >= 0);
    for (const c of state.pendingClose) if (--c.lag < 0) {
      const pos = state.positions.find(p => p.positionID === c.id);
      if (pos) { state.positions = state.positions.filter(p => p !== pos); state.closed.push({ positionId: c.id, closeRate: state.rates[pos.instrumentID] }); }
    }
    state.pendingClose = state.pendingClose.filter(c => c.lag >= 0);
    return { clientPortfolio: { credit: state.cash, positions: state.positions.map(p => ({ ...p })) } };
  };
  const routes = {
    'GET /api/v1/market-data/search': (c) => {
      const sym = c.query.internalSymbolFull;
      return { results: instruments[sym] ? [{ instrumentId: instruments[sym], internalSymbolFull: sym, displayname: sym }] : [] };
    },
    'GET /api/v1/market-data/instruments/rates': (c) => ({ rates: [{ instrumentID: Number(c.query.instrumentIds), lastExecution: state.rates[c.query.instrumentIds] }] }),
    'GET /api/v1/trading/info/demo/portfolio': portfolioRead,
    'GET /api/v1/trading/info/demo/pnl': () => ({ availableBalance: state.cash, totalBalance: state.cash }),
    'GET /api/v1/trading/info/trade/history': () => ({ trades: state.closed }),
    'POST /api/v2/trading/info/demo/eligibility': (c) => {
      state.eligibilityReads++;
      const id = c.body.instrumentIds[0];
      return { currency: 'USD', eligibilities: state.limits[id] ? [{ instrumentId: id, ...state.limits[id] }] : [], notFoundInstrumentIds: state.limits[id] ? [] : [id] };
    },
    'POST /api/v2/trading/execution/demo/orders': (c) => {
      const b = c.body;
      const short = b.transaction === 'sellShort';
      if (b.action !== 'open' || !['buy', 'sellShort'].includes(b.transaction) || b.leverage !== 1 || b.orderType !== 'mkt') return { status: 400, body: { title: 'unexpected order' } };
      const rate = state.rates[b.instrumentId];
      if (short && !(b.stopLossRate > rate)) return { status: 400, body: { title: 'a short needs a stop-loss above the rate' } };
      const pos = { positionID: state.nextId++, instrumentID: b.instrumentId, isBuy: !short, units: b.amount / rate, openRate: rate, amount: b.amount, stopLossRate: !state.ignoreStops && b.stopLossRate > 0 ? b.stopLossRate : 0, openDateTime: '2026-12-08T15:00:00Z', totalFees: state.fees };
      state.cash -= b.amount;
      state.pendingOpen.push({ pos, lag: lagPolls });
      return { orderId: `o${pos.positionID}`, referenceId: 'ref' };
    },
  };
  const fake = fakeEtoro(routes);
  // routes with an id in the path
  const base = fake.fetchFn;
  fake.fetchFn = async (url, opts = {}) => {
    const u = new URL(url);
    const close = /^\/api\/v1\/trading\/execution\/demo\/market-close-orders\/positions\/(\d+)$/.exec(u.pathname);
    const edit = /^\/api\/v2\/trading\/demo\/positions\/(\d+)$/.exec(u.pathname);
    if (close && opts.method === 'POST') {
      fake.calls.push({ method: 'POST', path: u.pathname });
      state.pendingClose.push({ id: Number(close[1]), lag: lagPolls });
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ orderId: 'c1' }) };
    }
    const cancel = /^\/api\/v2\/trading\/execution\/demo\/orders\/([\w-]+)$/.exec(u.pathname);
    if (cancel && opts.method === 'DELETE') {
      fake.calls.push({ method: 'DELETE', path: u.pathname });
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => '' };
    }
    if (edit && opts.method === 'PATCH') {
      const body = JSON.parse(opts.body);
      fake.calls.push({ method: 'PATCH', path: u.pathname, body });
      const pos = state.positions.find(p => p.positionID === Number(edit[1]));
      if (!pos) return { ok: false, status: 404, headers: { get: () => null }, text: async () => '{"title":"no position"}' };
      if (!state.ignoreStops) pos.stopLossRate = state.stopDecimals === undefined ? body.stopLossRate : Number(body.stopLossRate.toFixed(state.stopDecimals));
      return { ok: true, status: 202, headers: { get: () => null }, text: async () => JSON.stringify({ operationId: 'op', positionId: pos.positionID }) };
    }
    return base(url, opts);
  };
  return { ...fake, state };
}
