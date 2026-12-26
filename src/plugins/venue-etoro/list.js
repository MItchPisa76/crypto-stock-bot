import { toNum, toText } from '../../brokers/util.js';
import { CFD_WORDS, cfdMarket, parseEtoro } from './ids.js';
import { euroMarket } from './euroMarkets.js';
import { ShapeError, arrayAt, pick } from './replies.js';

/**
 * The full list of what the bot can add on eToro, for the "Add asset" dialog (read-only market data).
 *
 * 1. GET /api/v1/market-data/instrument-types: the type ids, matched by name (stocks, ETF, crypto),
 *    because eToro's docs do not list the ids themselves.
 * 2. GET /api/v1/market-data/instruments?instrumentTypeIds=...: every instrument of those types in one answer
 *    (`instrumentDisplayDatas`). If that gives nothing usable, the search route page by page
 *    (`pageSize`, `pageNumber`, required `fields`; answer `{ totalItems, items }`), most viewed first.
 * Kept: US stocks and ETFs (a plain ticker, see ids.js), stocks and ETFs in euro (ENEL.MI, AMZN.EUR, see euroMarkets.js), crypto (as BTC/USD) and the CFD markets priced in dollars
 * (indices, commodities and currencies, as cfd:SPX500, see ids.js); hidden, internal and delisted instruments are
 * left out. Everything else eToro offers (other exchanges, CFDs in other currencies) cannot be added yet, so it is not listed. An empty result is an error that says what eToro sent.
 */
const FIELDS = 'instrumentId,internalSymbolFull,displayname,instrumentTypeID,internalExchangeName,isHiddenFromClient,isDelisted,isBuyEnabled,currentRate';
const PAGE_SIZE = 1000;
const MAX_PAGES = 30; // 30 reads at most (eToro allows 60 a minute); a longer list is cut there
const MAX_ROWS = 20_000;
const ITEMS = ['instrumentDisplayDatas', 'items', 'results', 'data.instrumentDisplayDatas', 'data.items', 'data'];
const TYPE_ID = ['instrumentTypeID', 'instrumentTypeId', 'InstrumentTypeID'];

/** instrument-types answer -> { stock: Set(ids), crypto: Set(ids), cfd: Set(ids) } (ETFs count as stocks; indices, commodities and currencies as CFDs). */
export function readTypes(body) {
  const rows = arrayAt(body, ['instrumentTypes', 'data.instrumentTypes', 'data', '']);
  if (!rows) throw new ShapeError('instrument types');
  const out = { stock: new Set(), crypto: new Set(), cfd: new Set(), names: [] };
  for (const r of rows) {
    const id = toNum(pick(r, ['instrumentTypeID', 'instrumentTypeId', 'InstrumentTypeID']));
    const name = toText(pick(r, ['instrumentTypeDescription', 'InstrumentTypeDescription', 'description', 'name']), 40).toLowerCase();
    if (!Number.isInteger(id)) continue;
    out.names.push(`${id} ${name}`);
    if (/^(stocks?|etfs?)$/.test(name)) out.stock.add(id);
    else if (/^crypto/.test(name)) out.crypto.add(id);
    else if (/^(indices|index|indexes|commodit|currenc|forex)/.test(name)) out.cfd.add(id);
  }
  if (!out.stock.size && !out.crypto.size) throw new ShapeError('instrument types');
  return out;
}

/** An instruments answer or one search page -> rows for the dialog (the market list format of src/markets/index.js). */
export function listRows(body, types) {
  const items = arrayAt(body, ITEMS);
  if (!items) throw new ShapeError('instrument list');
  const rows = [];
  for (const r of items) {
    if (pick(r, ['isHiddenFromClient']) === true || pick(r, ['isDelisted']) === true || pick(r, ['isInternalInstrument']) === true) continue;
    const typeId = toNum(pick(r, TYPE_ID));
    const kind = types.stock.has(typeId) ? 'stock' : types.crypto.has(typeId) ? 'crypto' : types.cfd?.has(typeId) ? 'cfd' : null;
    const raw = toText(pick(r, ['internalSymbolFull', 'InternalSymbolFull', 'symbolFull', 'SymbolFull']), 20).toUpperCase();
    if (!kind || !raw) continue;
    if (kind === 'cfd' && !cfdMarket(raw)) continue; // a CFD priced in another currency (GER40, USDJPY)
    const symbol = kind === 'crypto' ? `${raw}/USD` : kind === 'cfd' ? `cfd:${raw}` : raw;
    let parsed;
    try { parsed = parseEtoro(symbol); } catch { continue; } // e.g. a stock on another exchange (BARC.L)
    if (parsed.type !== kind) continue;
    const last = toNum(pick(r, ['currentRate']));
    rows.push({
      id: `etoro:${symbol}`, symbol, base: raw, quote: parsed.currency, type: kind, ...(kind === 'cfd' ? { market: cfdMarket(raw) } : {}),
      instrumentId: toNum(pick(r, ['instrumentId', 'instrumentID', 'InstrumentID'])), // so adding it needs no second lookup
      name: withWords(toText(pick(r, ['displayname', 'displayName', 'instrumentDisplayName', 'InstrumentDisplayName']), 80) || null, kind === 'cfd' ? CFD_WORDS[raw] : null),
      exchange: kind === 'stock' ? euroMarket(raw)?.name || toText(pick(r, ['internalExchangeName']), 20) || null : null,
      volume24h: null, volumeUsd: null,
      active: pick(r, ['isBuyEnabled']) !== false,
      last: last !== null && last > 0 ? last : null,
    });
  }
  return { rows, total: toNum(pick(body, ['totalItems', 'total'])), count: items.length, sample: items[0] };
}

/** eToro's name plus plain words when they add something ("Oil · Crude oil, WTI"), so the search finds them. */
function withWords(name, words) {
  if (!words) return name;
  if (!name) return words;
  return name.toLowerCase() === words.toLowerCase() ? name : `${name} · ${words}`;
}

/** The whole list: the instruments route first, the search pages if it gives nothing usable. */
export async function loadList(client) {
  const types = readTypes(await client.get('/api/v1/market-data/instrument-types'));
  const ids = [...types.stock, ...types.crypto, ...types.cfd].join(',');
  const seen = { count: 0, sample: null };
  const first = await client.get('/api/v1/market-data/instruments', { instrumentTypeIds: ids }).then(b => listRows(b, types), () => null);
  if (first) Object.assign(seen, { count: first.count, sample: first.sample });
  let assets = first ? unique(first.rows) : [];
  let cut = false;
  if (!assets.length) ({ assets, cut } = await searchPages(client, types, seen));
  if (!assets.length) {
    const keys = seen.sample && typeof seen.sample === 'object' ? Object.keys(seen.sample).slice(0, 12).join(', ') : 'none';
    throw Object.assign(new Error(`eToro sent ${seen.count} instruments, but none is a US or euro stock, ETF, coin or dollar CFD the bot can add (types found: ${types.names.join('; ') || 'none'}; fields of the first one: ${keys}). You can still type an asset yourself.`), { plain: true });
  }
  return {
    assets, volume: false,
    note: `US stocks, ETFs and crypto in dollars, European stocks in euro (ENEL.MI, SAP.DE; Amazon in euro is AMZN.EUR) for paper trading, and CFD markets in dollars. ${euroNote(assets)}${cfdNote(assets, types)}${cut ? ' The list was cut short: type an asset yourself if it is missing.' : ''}`,
  };
}

/** How many euro stocks came in. */
function euroNote(assets) {
  const n = assets.filter(r => r.quote === 'EUR').length;
  return n ? `${n} in euro. ` : 'eToro sent no stocks in euro. ';
}

/** How many CFD markets came in, or why none did (eToro sent no instrument type the bot reads as a CFD). */
function cfdNote(assets, types) {
  const n = assets.filter(r => r.type === 'cfd').length;
  if (n) return `${n} CFD markets (search for cfd, oil, gold…).`;
  if (!types.cfd.size) return `No CFD markets: eToro's instrument types were ${types.names.join('; ') || 'none'}.`;
  return 'No CFD markets priced in dollars came in.';
}

function unique(rows) {
  const ids = new Set();
  return rows.filter(r => !ids.has(r.id) && ids.add(r.id) && ids.size <= MAX_ROWS);
}

/** The search route, page by page (the reads are paced by the client). */
async function searchPages(client, types, seen) {
  const rows = [];
  for (let page = 1; ; page++) {
    const body = await client.get('/api/v1/market-data/search', { fields: FIELDS, pageSize: PAGE_SIZE, pageNumber: page, sort: '-popularityUniques7Day' });
    const got = listRows(body, types);
    if (page === 1 && got.count) Object.assign(seen, { count: seen.count + got.count, sample: seen.sample || got.sample });
    rows.push(...got.rows);
    if (got.count === 0 || got.count < PAGE_SIZE || (got.total !== null && page * PAGE_SIZE >= got.total)) return { assets: unique(rows), cut: false };
    if (page >= MAX_PAGES) return { assets: unique(rows), cut: true };
  }
}
