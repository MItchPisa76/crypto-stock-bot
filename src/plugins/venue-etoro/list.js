import { toNum, toText } from '../../brokers/util.js';
import { parseEtoro } from './ids.js';
import { ShapeError, arrayAt, pick } from './replies.js';

/**
 * The full list of what the bot can add on eToro, for the "Add asset" dialog (read-only market data).
 *
 * 1. GET /api/v1/market-data/instrument-types: the type ids, matched by name (stocks, ETF, crypto),
 *    because eToro's docs do not list the ids themselves.
 * 2. GET /api/v1/market-data/search page by page (`pageSize`, `pageNumber`, required `fields`; answer
 *    `{ totalItems, items }`), most viewed first.
 * Kept: US stocks and ETFs (a plain ticker, see ids.js) and crypto (as BTC/USD); hidden and delisted
 * instruments are left out. Everything else eToro offers (other exchanges, forex, indices, commodities)
 * cannot be added yet, so it is not listed.
 */
const FIELDS = 'instrumentId,internalSymbolFull,displayname,instrumentTypeID,internalExchangeName,isHiddenFromClient,isDelisted,isBuyEnabled,currentRate';
const PAGE_SIZE = 1000;
const MAX_PAGES = 30; // 30 reads at most (eToro allows 60 a minute); a longer list is cut there
const MAX_ROWS = 20_000;

/** instrument-types answer -> { stock: Set(ids), crypto: Set(ids) } (ETFs count as stocks). */
export function readTypes(body) {
  const rows = arrayAt(body, ['instrumentTypes', 'data.instrumentTypes', 'data', '']);
  if (!rows) throw new ShapeError('instrument types');
  const out = { stock: new Set(), crypto: new Set() };
  for (const r of rows) {
    const id = toNum(pick(r, ['instrumentTypeID', 'instrumentTypeId', 'InstrumentTypeID']));
    const name = toText(pick(r, ['instrumentTypeDescription', 'InstrumentTypeDescription', 'description', 'name']), 40).toLowerCase();
    if (!Number.isInteger(id)) continue;
    if (/^(stocks?|etfs?)$/.test(name)) out.stock.add(id);
    else if (/^crypto/.test(name)) out.crypto.add(id);
  }
  if (!out.stock.size && !out.crypto.size) throw new ShapeError('instrument types');
  return out;
}

/** One search page -> rows for the dialog (the market list format of src/markets/index.js). */
export function listRows(body, types) {
  const items = arrayAt(body, ['items', 'results', 'data.items', 'data']);
  if (!items) throw new ShapeError('instrument list');
  const rows = [];
  for (const r of items) {
    if (pick(r, ['isHiddenFromClient']) === true || pick(r, ['isDelisted']) === true) continue;
    const typeId = toNum(pick(r, ['instrumentTypeID', 'instrumentTypeId', 'InstrumentTypeID']));
    const kind = types.stock.has(typeId) ? 'stock' : types.crypto.has(typeId) ? 'crypto' : null;
    const raw = toText(pick(r, ['internalSymbolFull', 'InternalSymbolFull', 'symbolFull']), 20).toUpperCase();
    if (!kind || !raw) continue;
    const symbol = kind === 'crypto' ? `${raw}/USD` : raw;
    try {
      if (parseEtoro(symbol).type !== kind) continue; // e.g. a stock on another exchange (BARC.L)
    } catch { continue; }
    const last = toNum(pick(r, ['currentRate']));
    rows.push({
      id: `etoro:${symbol}`, symbol, base: raw, quote: 'USD', type: kind,
      name: toText(pick(r, ['displayname', 'displayName', 'instrumentDisplayName']), 80) || null,
      exchange: kind === 'stock' ? toText(pick(r, ['internalExchangeName']), 20) || null : null,
      volume24h: null, volumeUsd: null,
      active: pick(r, ['isBuyEnabled']) !== false,
      last: last !== null && last > 0 ? last : null,
    });
  }
  return { rows, total: toNum(pick(body, ['totalItems', 'total'])) };
}

/** Every page, one after the other (the client paces the reads). */
export async function loadList(client) {
  const types = readTypes(await client.get('/api/v1/market-data/instrument-types'));
  const seen = new Set();
  const assets = [];
  let cut = false;
  for (let page = 1; ; page++) {
    const body = await client.get('/api/v1/market-data/search', { fields: FIELDS, pageSize: PAGE_SIZE, pageNumber: page, sort: '-popularityUniques7Day' });
    const { rows, total } = listRows(body, types);
    for (const r of rows) if (!seen.has(r.id) && assets.length < MAX_ROWS) { seen.add(r.id); assets.push(r); }
    const got = arrayAt(body, ['items', 'results', 'data.items', 'data']).length;
    const done = got === 0 || got < PAGE_SIZE || (total !== null && page * PAGE_SIZE >= total);
    if (done) break;
    if (page >= MAX_PAGES) { cut = true; break; }
  }
  return {
    assets, volume: false,
    note: `US stocks, ETFs and crypto the bot can trade on eToro, all in dollars.${cut ? ' The list was cut short: type an asset yourself if it is missing.' : ''}`,
  };
}
