import { readCandles, readMe, readPortfolio, readRates, readSearch } from './replies.js';
import { ROUTES } from './routes.js';
import { INTERVALS } from './ids.js';

/**
 * The Test connection button on the eToro card (read-only: nothing is bought or sold).
 * For each key pair that is filled in, it reads the profile and the portfolio, and with the data keys
 * a price and the daily candles of AAPL, so a reply eToro changed shows up here and not in a trade.
 * It also asks for 5 candles of every other size and lists the sizes eToro accepts (only daily ones are documented).
 */
export async function testEtoro(venue, { probe = 'AAPL' } = {}) {
  const parts = [];
  const checks = {};
  let ok = true;
  for (const account of ['demo', 'real']) {
    const c = venue.client(account);
    if (!c.hasKeys()) continue;
    const label = account === 'demo' ? 'Demo' : 'Real money';
    try {
      const me = readMe(await c.get('/api/v1/me'));
      const { positions } = readPortfolio(await c.get(ROUTES[account].portfolio));
      checks[account] = ['profile', 'portfolio'];
      parts.push(`${label}: keys accepted, ${positions.length} open position${positions.length === 1 ? '' : 's'}${me.scopes.length ? ` (permissions: ${me.scopes.join(', ')})` : ''}.`);
    } catch (err) {
      ok = false;
      parts.push(`${label}: ${/HTTP 403/.test(err.message) ? noAccountAccess(account, label) : err.message}.`);
    }
  }
  if (!parts.length) return { ok: false, detail: 'Add the demo API key and user key first.' };
  try {
    const c = venue.dataClient();
    const hit = readSearch(await c.get('/api/v1/market-data/search', { internalSymbolFull: probe, fields: 'instrumentId,internalSymbolFull,displayname', pageSize: 5 })).find(r => r.symbol === probe);
    if (!hit) throw new Error(`eToro search did not find ${probe}`);
    const rate = readRates(await c.get(ROUTES.rates, { instrumentIds: hit.instrumentId })).get(hit.instrumentId);
    if (!rate) throw new Error(`eToro sent no price for ${probe}`);
    const candles = readCandles(await c.get(`/api/v1/market-data/instruments/${hit.instrumentId}/history/candles/desc/OneDay/5`), hit.instrumentId);
    if (!candles.length) throw new Error(`eToro sent no daily candles for ${probe}`);
    checks.data = ['search', 'price', 'candles'];
    parts.push(`Prices: ${probe} ${rate.price}, ${candles.length} daily candles.`);
    parts.push(await candleSizes(c, hit.instrumentId));
  } catch (err) {
    ok = false;
    parts.push(`Prices: ${err.message}.`);
  }
  // every answer of the demo account was recognised (prices read with the demo keys too): one of the two demo checks
  if (ok && checks.demo && checks.data && venue.dataClient() === venue.client('demo')) venue.checks.markRead();
  const locked = venue.checks.missing();
  if (venue.client('real').hasKeys() && locked) parts.push(locked);
  return { ok, detail: parts.join(' '), checks };
}

/**
 * eToro gives each user key its own permissions; market data is a separate grant from the accounts. A 403 on
 * the profile (GET /api/v1/me accepts any account permission) means this key has no access to that account.
 */
function noAccountAccess(account, label) {
  return `eToro refused to show this account (HTTP 403): the user key has no permission for the ${account} account. `
    + `Prices can still work, because market data is a separate permission. Create a user key on eToro with ${account} read and write access `
    + `(scopes etoro-public:${account}:read and etoro-public:${account}:write) and save it here as the ${label.toLowerCase()} user key`;
}

/** "Candle sizes eToro accepts: ...": one small read per size; a refusal (or an answer the bot cannot read) = not usable. */
async function candleSizes(client, instrumentId) {
  const ok = ['1d'];
  const no = [];
  for (const [tf, interval] of Object.entries(INTERVALS)) {
    if (tf === '1d') continue;
    try {
      const bars = readCandles(await client.get(`/api/v1/market-data/instruments/${instrumentId}/history/candles/desc/${interval}/5`), instrumentId);
      (bars.length ? ok : no).push(tf);
    } catch {
      no.push(tf);
    }
  }
  return `Candle sizes eToro accepts: ${ok.join(', ')}${no.length ? ` (not: ${no.join(', ')}; use an accepted size for eToro assets)` : ''}.`;
}
