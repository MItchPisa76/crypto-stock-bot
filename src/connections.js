/**
 * Connection status per server (exchange, broker, alert channel), built from the feeds' health.
 * Pure: the trader passes in what it knows, so this is easy to test.
 *
 * States: ok | closed (market closed, nothing to fetch) | slow (no answer for a while) | down | stopped (bot off) | demo | off (not set up)
 */

const NAMES = { ibkr: 'Interactive Brokers', saxo: 'Saxo', webull: 'Webull', binance: 'Binance', bybit: 'Bybit', kraken: 'Kraken', coinbase: 'Coinbase', okx: 'OKX', kucoin: 'KuCoin', bitget: 'Bitget', gate: 'Gate', alpaca: 'Alpaca', oanda: 'OANDA' };
/** The name shown for a venue: `names` = the platforms' own names (eToro...), then the built-in ones. */
export const venueLabel = (v, names = {}) => names[v] || NAMES[v] || v.charAt(0).toUpperCase() + v.slice(1);

/**
 * How a polled platform gets its prices: the asked pace and, when its request limit makes the polls wait
 * (eToro: one read a second shared by its assets), the real one, from the slowest asset.
 */
export function pollText(healths) {
  const asked = healths.find(h => h?.intervalMs)?.intervalMs;
  if (!asked) return 'Asks for new prices every few seconds';
  const secs = (ms) => { const n = Math.round(ms / 100) / 10; return n === 1 ? '1 second' : `${n} seconds`; };
  const real = Math.max(0, ...healths.map(h => h?.actualMs || 0));
  const text = `Asks for new prices every ${secs(asked)}`;
  return real > asked * 1.3 ? `${text}; in practice about every ${secs(real)} (the platform's request limit, shared by its assets)` : text;
}

/** A short plain-language reason for a raw network / exchange error (the raw text stays available as `detail`). */
export function explainError(message) {
  if (!message) return null;
  const m = String(message);
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(m)) return "Can't find the server: no internet connection, or the address is blocked";
  if (/ECONNREFUSED/i.test(m)) return 'The server refused the connection';
  if (/ETIMEDOUT|timed? ?out|no answer within/i.test(m)) return 'The server did not answer in time';
  if (/ECONNRESET|socket hang up|EPIPE/i.test(m)) return 'The connection was cut off';
  if (/CERT|certificate|SSL|TLS/i.test(m)) return 'Secure connection failed (certificate problem)';
  // "Add the ... key ... first": no keys in use yet (not set; a real-money key may also be saved but locked)
  if (/^add\b.*(key|token|secret).*\bfirst\b/i.test(m)) return 'No API keys in use yet: add them with Settings on the Connections tab (real-money keys also need the unlock in the Configuration section of the Settings tab)';
  if (/\b401\b|\b403\b|unauthori[sz]ed|forbidden|invalid api|api[- ]?key|signature/i.test(m)) return 'The server refused the API keys';
  if (/\b429\b|rate limit|too many requests/i.test(m)) return 'Too many requests: the server is slowing the bot down';
  if (/does not have market symbol|unknown symbol|invalid symbol|not found/i.test(m)) return 'The server does not know this pair or ticker';
  if (/\b5\d\d\b|service unavailable|maintenance|bad gateway/i.test(m)) return 'The server has a problem on its side';
  if (/fetch failed|network/i.test(m)) return 'Network error';
  return m.length > 140 ? `${m.slice(0, 139)}…` : m;
}

const nextOpenOf = (assets) => {
  const t = Math.min(...assets.map(a => a.nextOpen || Infinity));
  return Number.isFinite(t) ? t : null;
};

const RANK = { down: 4, slow: 3, ok: 1, closed: 1, demo: 1, stopped: 0, off: 0 };
const worst = (states) => (states.length ? states.reduce((a, b) => ((RANK[b] ?? 0) > (RANK[a] ?? 0) ? b : a)) : 'ok');

/** One asset's feed: is it answering? */
export function feedState({ running, demo, health, error, now = Date.now() }) {
  if (demo) return 'demo';
  if (error) return 'down'; // history could not be loaded
  if (!running || !health) return 'stopped';
  if (health.marketClosed && health.connected) return 'closed';
  if (!health.connected) return health.lastMessageAt || health.lastError ? 'down' : 'slow'; // never answered yet: still connecting
  // polling: expect an answer every interval; stream: Binance pings every few minutes, candles every timeframe
  const quietLimit = health.kind === 'polling' ? Math.max(60_000, (health.intervalMs || 5000) * 6) : 5 * 60_000;
  if (health.lastMessageAt && now - health.lastMessageAt > quietLimit) return 'slow';
  return 'ok';
}

/**
 * @param feeds   [{ id, venue, type, health, error, source }]
 * @param checks  venue -> { ok, ms, error, at }   (from "Check now")
 * @param live    { [venue]: { assets: [id], error } }  real-money order connections
 * @param alerts  { email, telegram } notifier status
 * @param names   venue -> display name of a platform (from its venue object, e.g. eToro)
 */
export function summarizeConnections({ feeds = [], running, demo, checks = {}, live = {}, alerts = {}, names = {}, now = Date.now() }) {
  const byVenue = new Map();
  for (const f of feeds) {
    if (!byVenue.has(f.venue)) byVenue.set(f.venue, []);
    byVenue.get(f.venue).push(f);
  }

  const services = [];
  for (const [venue, list] of byVenue) {
    const assets = list.map((f) => ({
      id: f.id,
      state: feedState({ running, demo, health: f.health, error: f.error, now }),
      lastMessageAt: f.health?.lastMessageAt ?? null,
      nextOpen: f.health?.nextOpen ?? null,
      error: f.error || f.health?.lastError?.message || null,
    }));
    let state = worst(assets.map(a => a.state));
    if (assets.every(a => a.state === 'closed')) state = 'closed';
    const kinds = new Set(list.map(f => f.health?.kind || (f.stream ? 'stream' : 'polling')));
    const type = list[0].type;
    const check = checks[venue] || null;
    const how = demo ? 'Made-up prices (demo)'
      : kinds.has('stream') ? 'Live stream'
        : pollText(list.map(f => f.health));
    const lastAt = Math.max(0, ...assets.map(a => a.lastMessageAt || 0)) || null;
    const raw = assets.find(a => a.error && a.state === 'down')?.error || null;
    services.push({
      id: `market:${venue}`,
      group: 'market',
      name: venueLabel(venue, names),
      what: type === 'stock' ? 'Stock prices' : type === 'forex' ? 'Currency prices' : 'Crypto prices',
      how,
      source: list[0].source || null, // where the prices come from: { kind, text, note } (src/quotes/source.js)
      state,
      lastAt,
      nextOpen: state === 'closed' ? nextOpenOf(assets) : null,
      error: explainError(raw),
      detail: raw,
      check: check && { ...check, reason: explainError(check.error) },
      assets,
    });
  }

  for (const [venue, l] of Object.entries(live)) {
    services.push({
      detail: l.error || null,
      id: `live:${venue}`,
      group: 'orders',
      name: venueLabel(venue, names),
      what: 'Real-money orders',
      how: `${l.assets.length} ${l.assets.length === 1 ? 'asset' : 'assets'} on real money${l.sandbox ? ' (exchange test account)' : ''}`,
      state: l.error ? 'down' : running ? 'ok' : 'stopped',
      lastAt: null,
      error: explainError(l.error),
      check: null,
      assets: l.assets.map(id => ({ id, state: l.errors?.[id] ? 'down' : 'ok', error: l.errors?.[id]?.message || null })),
    });
  }

  const alert = (id, name, s, how) => {
    if (!s) return;
    const recentError = s.lastError && (!s.lastSentAt || s.lastError.time > s.lastSentAt);
    services.push({
      id: `alerts:${id}`,
      group: 'alerts',
      name,
      what: 'Alerts',
      how: s.configured ? (s.on ? how : 'Switched off') : 'Not set up',
      state: !s.configured || !s.on ? 'off' : recentError ? 'down' : 'ok',
      stateText: s.configured && s.on && !recentError && !s.lastSentAt ? 'Ready, nothing sent yet' : null,
      lastAt: s.lastSentAt || null,
      error: recentError ? explainError(s.lastError.message) : null,
      detail: recentError ? s.lastError.message : null,
      check: null,
      assets: [],
    });
  };
  alert('email', 'Email', alerts.email, alerts.email?.to ? `To ${alerts.email.to}` : 'Email');
  alert('telegram', 'Telegram', alerts.telegram, alerts.telegram?.chatId ? `Chat ${alerts.telegram.chatId}` : 'Telegram');

  const problems = services.filter(s => s.state === 'down' || s.state === 'slow').length;
  const overall = !running && !demo ? 'stopped' : problems ? worst(services.map(s => s.state)) : 'ok';
  return { overall, problems, services, checkedAt: Math.max(0, ...Object.values(checks).map(c => c.at || 0)) || null };
}
