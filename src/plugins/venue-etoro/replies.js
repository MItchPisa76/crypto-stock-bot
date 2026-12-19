import { cleanBars, toNum, toText } from '../../brokers/util.js';

/**
 * Reading eToro's answers. eToro's docs show the routes but not every answer in full, and their examples
 * spell fields in more than one way (instrumentId / instrumentID / InstrumentID), so each reader accepts
 * the spellings seen in the docs and nothing else. An answer that does not fit throws a ShapeError:
 * the bot then does nothing rather than guess (for orders, a guess could lose money).
 */
export class ShapeError extends Error {
  constructor(what) {
    super(`eToro sent a ${what} answer the bot does not recognise`);
    this.shape = what;
  }
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The first value present under one of the names (the spellings eToro uses), else undefined. */
export function pick(obj, names) {
  if (!isObj(obj)) return undefined;
  for (const n of names) if (obj[n] !== undefined && obj[n] !== null) return obj[n];
  return undefined;
}

/** The first array found at one of the paths ('a.b' = obj.a.b; '' = obj itself), else null. */
export function arrayAt(obj, paths) {
  for (const p of paths) {
    const v = p === '' ? obj : p.split('.').reduce((o, k) => (isObj(o) ? o[k] : undefined), obj);
    if (Array.isArray(v)) return v;
  }
  return null;
}

const ID = ['instrumentId', 'instrumentID', 'InstrumentID', 'InstrumentId'];
const POSITION_ID = ['positionId', 'positionID', 'PositionID', 'PositionId'];
const intOf = (v) => { const n = toNum(typeof v === 'number' ? v : String(v ?? '')); return Number.isInteger(n) && n > 0 ? n : null; };

/** A time from eToro: an ISO text (with or without a zone; without = UTC) or milliseconds. */
export function timeOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? (v < 1e11 ? v * 1000 : v) : NaN;
  if (typeof v !== 'string') return NaN;
  const s = /[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}Z`;
  return Date.parse(s);
}

// ---------------------------------------------------------------- market data

/** GET /api/v1/market-data/search -> [{ instrumentId, symbol, name, typeId }] (rows without an id or symbol are skipped). */
export function readSearch(body) {
  const rows = arrayAt(body, ['results', 'items', 'data.results', 'data.items', 'data', '']);
  if (!rows) throw new ShapeError('search');
  return rows.map(r => ({
    instrumentId: intOf(pick(r, ID)),
    symbol: toText(pick(r, ['internalSymbolFull', 'InternalSymbolFull', 'symbolFull', 'SymbolFull', 'symbol']), 20).toUpperCase(),
    name: toText(pick(r, ['displayname', 'displayName', 'instrumentDisplayName', 'InstrumentDisplayName', 'name']), 80),
    typeId: intOf(pick(r, ['instrumentTypeId', 'instrumentTypeID', 'InstrumentTypeID'])),
  })).filter(r => r.instrumentId && r.symbol);
}

/**
 * GET /api/v1/market-data/instruments/{id}/history/candles/... -> candles oldest first.
 * Accepts a flat list, or eToro's grouped form { candles: [{ instrumentId, candles: [...] }] }.
 */
export function readCandles(body, instrumentId) {
  let rows = arrayAt(body, ['candles', 'data.candles', 'data', '']);
  if (!rows) throw new ShapeError('candles');
  if (rows.length && Array.isArray(rows[0]?.candles)) {
    const group = rows.find(g => intOf(pick(g, ID)) === instrumentId) || (rows.length === 1 ? rows[0] : null);
    if (!group) throw new ShapeError('candles');
    rows = group.candles;
  }
  const bars = rows.map(b => ({
    timestamp: timeOf(pick(b, ['fromDate', 'FromDate', 'date', 'Date', 'time', 'timestamp'])),
    open: toNum(pick(b, ['open', 'Open'])),
    high: toNum(pick(b, ['high', 'High'])),
    low: toNum(pick(b, ['low', 'Low'])),
    close: toNum(pick(b, ['close', 'Close'])),
    volume: Math.max(0, toNum(pick(b, ['volume', 'Volume'])) ?? 0),
  }));
  const clean = cleanBars(bars);
  if (rows.length && !clean.length) throw new ShapeError('candles');
  return clean;
}

/** GET /api/v1/market-data/instruments/rates -> Map(instrumentId -> { price, bid, ask }). */
export function readRates(body) {
  const rows = arrayAt(body, ['rates', 'data.rates', 'data', '']) || (pick(body, ID) !== undefined ? [body] : isObj(body?.data) && pick(body.data, ID) !== undefined ? [body.data] : null);
  if (!rows) throw new ShapeError('price');
  const out = new Map();
  for (const r of rows) {
    const id = intOf(pick(r, ID));
    const bid = toNum(pick(r, ['bid', 'Bid']));
    const ask = toNum(pick(r, ['ask', 'Ask']));
    const last = toNum(pick(r, ['lastExecution', 'LastExecution', 'lastPrice', 'last']));
    const price = last > 0 ? last : bid > 0 && ask > 0 ? (bid + ask) / 2 : null;
    if (id && price > 0) out.set(id, { price, bid: bid > 0 ? bid : null, ask: ask > 0 ? ask : null });
  }
  if (rows.length && !out.size) throw new ShapeError('price');
  return out;
}

// ---------------------------------------------------------------- account

/** GET /api/v1/me -> { realCid, demoCid, scopes }. */
export function readMe(body) {
  if (!isObj(body)) throw new ShapeError('profile');
  const scopes = arrayAt(body, ['scopes', 'data.scopes']) || [];
  return {
    realCid: intOf(pick(body, ['realCid', 'realCID'])),
    demoCid: intOf(pick(body, ['demoCid', 'demoCID'])),
    scopes: scopes.filter(s => typeof s === 'string').map(s => toText(s, 60)),
  };
}

/**
 * GET /api/v1/trading/info/[demo/]portfolio -> { positions: [{ positionId, instrumentId, isBuy, units, openRate, stopLossRate, openedAt }], credit }.
 * Every position must have its id, instrument, direction, units and open rate, or the whole answer is refused.
 */
export function readPortfolio(body) {
  const rows = arrayAt(body, ['positions', 'clientPortfolio.positions', 'portfolio.positions', 'data.positions', 'data.clientPortfolio.positions', '']);
  if (!rows) throw new ShapeError('portfolio');
  const positions = rows.map((p) => {
    const row = {
      positionId: intOf(pick(p, POSITION_ID)),
      instrumentId: intOf(pick(p, ID)),
      isBuy: pick(p, ['isBuy', 'IsBuy']),
      units: toNum(pick(p, ['units', 'Units'])),
      openRate: toNum(pick(p, ['openRate', 'OpenRate'])),
      stopLossRate: toNum(pick(p, ['stopLossRate', 'StopLossRate'])),
      openedAt: timeOf(pick(p, ['openDateTime', 'OpenDateTime', 'openDate'])),
      // overnight fees and dividends (negative = refund) plus other fees, in dollars; missing = none known
      fees: (toNum(pick(p, ['totalFees', 'TotalFees'])) ?? 0) + (toNum(pick(p, ['totalExternalFees', 'TotalExternalFees'])) ?? 0),
    };
    if (!row.positionId || !row.instrumentId || typeof row.isBuy !== 'boolean' || !(row.units > 0) || !(row.openRate > 0)) throw new ShapeError('portfolio');
    return row;
  });
  const credit = toNum(pick(body, ['credit', 'Credit'])) ?? toNum(pick(body?.clientPortfolio, ['credit', 'Credit'])) ?? toNum(pick(body?.data, ['credit']));
  return { positions, credit };
}

/** GET /api/v1/trading/info/{demo|real}/pnl -> { available, total } in dollars. */
export function readCash(body) {
  const src = [body, body?.data, body?.clientPortfolio].find(o => isObj(o) && pick(o, ['availableBalance', 'credit', 'Credit', 'available']) !== undefined);
  const available = toNum(pick(src, ['availableBalance', 'credit', 'Credit', 'available']));
  if (available === null || available < 0) throw new ShapeError('balance');
  const total = toNum(pick(src, ['totalBalance', 'equity', 'Equity']));
  return { available, total: total ?? null };
}

// ---------------------------------------------------------------- orders

/** POST /api/v2/trading/execution/[demo/]orders -> { orderId, referenceId, positionId|null }. */
export function readOrder(body) {
  const src = [body, body?.data, body?.orderForOpen].find(o => isObj(o) && (pick(o, ['orderId', 'orderID', 'OrderID']) !== undefined || pick(o, ['referenceId', 'referenceID']) !== undefined));
  if (!src) throw new ShapeError('order');
  const orderId = toText(String(pick(src, ['orderId', 'orderID', 'OrderID']) ?? ''), 60);
  const referenceId = toText(String(pick(src, ['referenceId', 'referenceID']) ?? ''), 60);
  if (!orderId && !referenceId) throw new ShapeError('order');
  return { orderId: orderId || null, referenceId: referenceId || null, positionId: intOf(pick(src, POSITION_ID)) };
}

/** GET /api/v1/trading/info/trade/history -> the close rate of one position, or null when it is not listed. */
export function readCloseRate(body, positionId) {
  const rows = arrayAt(body, ['trades', 'data.trades', 'items', 'data', '']);
  if (!rows) return null;
  const row = rows.find(r => intOf(pick(r, POSITION_ID)) === positionId);
  const rate = toNum(pick(row, ['closeRate', 'CloseRate']));
  return rate > 0 ? rate : null;
}
