import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import config, { ENV_FILE } from './config.js';
import logger from './logger.js';
import { getSettings, updateSettings } from './settings.js';
import Trader from './trader.js';
import { getAssetParams, strategyParamsAs } from './assets.js';
import { VERSION } from './version.js';
import { writePid, removePid, readPid, isAlive, portBusyText } from './pidFile.js';
import { compareInWorker } from './backtest/compare.js';
import { filterReportInWorker } from './calendar/study.js';
import { STRATEGY_NAMES } from './strategy/index.js';
import { strategiesView } from './strategy/view.js';
import { compareCandles } from './backtest/history.js';
import { initSecrets, getStore, unlockSecrets, onSecretsChange, applySavedKeys } from './secrets/index.js';
import { secretsRouter, requireToken } from './secrets/routes.js';
import { makeTesters } from './secrets/testers.js';
import { redact } from './secrets/redact.js';
import stocksExchange from './exchange/stocks.js';
import { brokerVenues, getVenue } from './brokers/index.js';
import { rateLimit } from './secrets/routes.js';
import { MarketCatalog, cryptoLoader, alpacaLoader, forexLoader, markAdded } from './markets/index.js';
import { demoLoaders } from './markets/demo.js';
import { CRYPTO_HOURS, alpacaHours, forexHours, stockHours } from './markets/hours.js';
import { startPlugins, pluginsView, mountPluginRoutes } from './core/plugins/boot.js';
import { pluginList, saveChoice } from './core/plugins/choices.js';
import { dataPath } from './dataDir.js';
import { withoutCurrency } from './currencies.js';
import { quoteOf } from './utils/money.js';
import { parseAsset } from './assets.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const { port: PORT, host: HOST } = config.server;
const ORIGINS = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`, 'http://localhost:5173', 'http://127.0.0.1:5173'];

// Only the local dashboard may call the API from a browser.
app.use(cors({ origin: ORIGINS }));
app.use(express.json({ limit: '64kb' }));

// Safety net: no known secret value can leave in a JSON response (error messages included).
app.use((req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => {
    const text = JSON.stringify(body);
    const clean = redact(text);
    return clean === text ? json(body) : res.type('application/json').send(clean);
  };
  next();
});

// Saved keys (data/secrets.enc.json): unlocked with the master password in the Configuration section of the Settings tab (no terminal prompt).
initSecrets();
if (getStore().state === 'locked' && !config.demo) logger.warn('Saved real-money keys are locked: unlock them in the Configuration section of the Settings tab to trade real money (the other saved keys are in use)');

// plugins (src/plugins/*, chosen in plugins.json / .env) load before the trader, so their venues are known
const plugins = await startPlugins();
applySavedKeys(); // plugin services (eToro) are known only now: their saved keys are used from the start too
const trader = new Trader({ plugins: plugins.registry });
let clients = [];

// each dashboard connection follows one symbol (?symbol=...), the rest of the status is shared
function broadcastStatus() {
  for (const client of clients) {
    const payload = redact(`data: ${JSON.stringify({ type: 'status', data: trader.getStatus(client.symbol) })}\n\n`);
    client.res.write(payload);
  }
}
trader.onUpdate(broadcastStatus);

setInterval(() => trader.running && trader.heartbeat(), 2 * 60 * 1000);

// ---------- API ----------
app.get('/api/status', (req, res) => {
  res.json(trader.getStatus(req.query.symbol));
});

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  const client = { res, symbol: req.query.symbol };
  clients.push(client);
  res.write(redact(`data: ${JSON.stringify({ type: 'status', data: trader.getStatus(client.symbol) })}\n\n`));
  req.on('close', () => { clients = clients.filter(c => c !== client); });
});

app.post('/api/start', requireToken, async (req, res) => {
  if (trader.running) return res.json({ success: false, message: 'Bot already running' });
  try {
    await trader.start();
    res.json({ success: true, message: 'Bot started' });
  } catch (err) {
    logger.error(`Start failed: ${err.message}`);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/stop', requireToken, (req, res) => {
  if (!trader.running) return res.json({ success: false, message: 'Bot is not running' });
  trader.stop();
  res.json({ success: true, message: 'Bot stopped' });
});

// Static configuration for the dashboard: assets with their effective parameters and the defaults
app.get('/api/config', (req, res) => {
  const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]));
  res.json({
    version: VERSION,
    accountCurrency: config.account.currency,
    mode: config.mode,
    demo: config.demo,
    authRequired: !!config.server.token,
    assets: trader.assets.map(a => {
      const p = trader.paramsOf(a.id);
      return { ...a, timeframe: p.timeframe, feeSource: p.feeSource, fxFeePct: p.fxFeePct || 0, strategy: p.strategy, risk: pick(p.risk, ['stopLossPct', 'takeProfitPct', 'trailingStopPct', 'takeProfitRunPct', 'riskPerTradePct', 'maxPositionPct', 'feePct', 'sellFees', 'commission', 'slippagePct', 'spreadPct']) };
    }),
    riskDefaults: pick(config.risk, ['stopLossPct', 'takeProfitPct', 'trailingStopPct', 'takeProfitRunPct', 'riskPerTradePct', 'maxPositionPct', 'maxOpenPositions', 'maxDailyLossPct', 'maxDrawdownPct', 'maxGroupExposurePct', 'stopAtrMult']),
  });
});

// Assets: add / remove while the bot runs (saved to data/assets.json)
const EXCHANGES = ['binance', 'bybit', 'okx', 'kraken', 'coinbase', 'kucoin', 'bitget', 'gate', 'alpaca', 'oanda'];
const PRESETS = {
  crypto: ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'XRP/USDT', 'ADA/USDT', 'DOGE/USDT'],
  cryptoUsd: ['BTC/USD', 'ETH/USD', 'SOL/USD', 'XRP/USD', 'ADA/USD', 'DOGE/USD', 'BTC/USDC'], // Coinbase, Kraken
  stocks: ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'SPY'],
  forex: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'AUD/USD', 'USD/CAD', 'EUR/GBP'],
};
const USD_EXCHANGES = ['coinbase', 'kraken']; // list most coins against USD rather than USDT
// a currency that is switched off (src/currencies.js) is not offered anywhere in the add dialog
const offered = (rows, currencyOf) => withoutCurrency(rows, trader.currencyOff, currencyOf);
const presetCurrency = (spec) => { try { const a = parseAsset(spec); return a.currency ?? quoteOf(a.id); } catch { return null; } };
const offeredPresets = (list) => offered(list, presetCurrency);
app.get('/api/markets', (req, res) => res.json({
  exchanges: EXCHANGES, usdExchanges: USD_EXCHANGES, presets: Object.fromEntries(Object.entries(PRESETS).map(([k, list]) => [k, offeredPresets(k === 'forex' ? list.map(p => `oanda:${p}`) : list).map(p => p.replace('oanda:', ''))])), max: 30, forex: trader.forexOn, parkedForex: trader.parked.map(a => a.id),
  brokers: brokerVenues().map(v => ({ id: v.id, name: v.name, presets: offeredPresets(v.presets || []), syntax: v.syntax || '', note: v.note || '', warning: v.warning || '', list: listLoaders.has(v.id) })),
}));

// The assets an exchange really offers, for the add dialog: GET /api/markets/binance (read-only, public data;
// cached ~1 hour in memory and in data/markets/, one download at a time per exchange)
const CRYPTO_LISTS = EXCHANGES.filter(e => e !== 'alpaca' && e !== 'oanda');
// broker venues with a full list (venue.marketList, e.g. eToro); in demo their made-up venue.demo.list
const listLoaders = new Map(brokerVenues()
  .filter(v => (config.demo ? Array.isArray(v.demo?.list) : typeof v.marketList === 'function'))
  .map(v => [v.id, config.demo ? async () => ({ assets: v.demo.list, volume: false }) : () => v.marketList()]));
const catalog = new MarketCatalog({
  loaders: {
    ...(config.demo
      ? demoLoaders(CRYPTO_LISTS)
      : { ...Object.fromEntries(CRYPTO_LISTS.map(v => [v, cryptoLoader(v)])), alpaca: alpacaLoader(), oanda: forexLoader() }),
    ...Object.fromEntries(listLoaders),
  },
  dir: config.demo ? null : path.join(path.dirname(process.env.STATE_FILE || dataPath('state.json')), 'markets'),
  staleBefore: Date.now(), // lists saved by an earlier run are downloaded again when first asked for
});
// broker lists (eToro) are refreshed in the background at startup, so the add dialog opens on a fresh list
function warmBrokerLists() {
  for (const id of listLoaders.keys()) {
    catalog.forget(id);
    catalog.list(id).then(d => logger.info(`[markets] ${id}: ${d.assets.length} assets${d.stale ? ` (saved list kept: ${d.message})` : ''}`), err => logger.info(`[markets] ${id}: no list yet (${err.message})`));
  }
}
if (!config.demo) {
  warmBrokerLists();
  // saved keys arrive later (unlocked or saved in the Configuration section of the Settings tab): download the broker lists again then
  onSecretsChange(() => {
    warmBrokerLists();
    // assets that could not start without the keys (eToro while the saved keys were locked) start now
    trader.retryFailedAssets().then(ids => ids.length && logger.info(`Started after the keys changed: ${ids.join(', ')}`), () => {});
  });
}
const listLimit = rateLimit({ max: 60 });
app.get('/api/markets/:exchange', listLimit, async (req, res) => {
  const exchange = String(req.params.exchange || '').toLowerCase();
  if (!/^[a-z0-9]{2,20}$/.test(exchange)) return res.status(400).json({ success: false, message: 'Unknown exchange' });
  const broker = getVenue(exchange);
  if (!catalog.has(exchange)) {
    // brokers without a full list yet (IBKR, Saxo, Webull): the dialog keeps their search
    if (broker) return res.json({ success: true, exchange, updatedAt: null, assets: [], volume: false, none: true, note: `There is no full list for ${broker.name} yet: search by name or ticker, or type the full id.` });
    return res.status(404).json({ success: false, message: 'Unknown exchange' });
  }
  try {
    const data = await catalog.list(exchange, { refresh: req.query.refresh === '1' });
    res.json({ success: true, ...data, ...(data.message ? { message: data.message } : {}), assets: markAdded(offered(data.assets, r => r.quote || quoteOf(r.id)), trader.assets.map(a => a.id)), hours: await hoursOf(exchange), server: serverOf(exchange) });
  } catch (err) {
    res.status(502).json({ success: false, exchange, message: err.message });
  }
});

// When the market is open (not cached: it changes) and where its prices come from
async function hoursOf(exchange) {
  if (getVenue(exchange)) return null; // a broker list can mix stocks and crypto: each row has its own hours
  if (exchange === 'oanda') return forexHours();
  if (exchange === 'alpaca') return config.demo ? stockHours() : alpacaHours(config.stocks.apiKey && config.stocks.secret ? () => stocksExchange.getClock() : null);
  return CRYPTO_HOURS;
}
function serverOf(exchange) {
  const svc = trader.getConnections().services.find(s => s.id === `market:${exchange}`);
  const name = svc?.name || { alpaca: 'Alpaca', oanda: 'OANDA' }[exchange] || getVenue(exchange)?.name || exchange.charAt(0).toUpperCase() + exchange.slice(1);
  const how = config.demo ? 'Made-up prices (demo)'
    : getVenue(exchange) ? `${name} market data, with the keys in the Configuration section of the Settings tab`
    : exchange === 'alpaca' ? `Alpaca market data, ${config.stocks.feed.toUpperCase()} feed${config.stocks.feed === 'iex' ? ' (free: prices from the IEX exchange only)' : ' (all US exchanges)'}`
      : exchange === 'oanda' ? `OANDA ${config.forex.env === 'live' ? 'live' : 'practice'} account prices`
        : exchange === 'binance' ? `Live price stream from Binance, public data, no keys needed`
          : `Prices fetched from ${name} every few seconds, public data, no keys needed`;
  // state of the connection when the bot already watches something there (null otherwise)
  const status = svc ? { state: svc.state, lastAt: svc.lastAt || null, error: svc.error || null } : null;
  return { name, how, status };
}

// Instrument search for the broker stocks: ?venue=ibkr&q=SAP (read-only; the broker paces its own calls)
const searchLimit = rateLimit({ max: 30 });
app.get('/api/instruments', searchLimit, async (req, res) => {
  const venue = getVenue(req.query.venue);
  const q = String(req.query.q || '').trim();
  if (!venue) return res.status(400).json({ success: false, message: 'Unknown broker' });
  if (!/^[\p{L}\p{N} .&'-]{1,40}$/u.test(q)) return res.status(400).json({ success: false, message: 'Type 1 to 40 letters or digits' });
  try {
    const results = config.demo ? demoSearch(venue, q) : await venue.search(q);
    res.json({ success: true, results: offered(results, r => r.currency).slice(0, 20) });
  } catch (err) {
    res.status(502).json({ success: false, message: `${venue.name} search failed: ${err.message}` });
  }
});
function demoSearch(venue, q) {
  const up = q.toUpperCase().replace(/[^A-Z0-9.]/g, '');
  return (venue.demo?.search || []).filter(r => r.symbol.includes(up) || r.name.toUpperCase().includes(up));
}
app.post('/api/assets', requireToken, async (req, res) => {
  try {
    const asset = await trader.addAsset(String(req.body?.spec || '').trim());
    broadcastStatus();
    res.json({ success: true, asset });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
app.post('/api/assets/remove', requireToken, (req, res) => {
  try {
    trader.removeAsset(String(req.body?.id || ''));
    broadcastStatus();
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Candle size per asset: {"id": "binance:BTC/USDT", "timeframe": "15m"} (null = back to the configured size)
app.post('/api/assets/timeframe', requireToken, async (req, res) => {
  try {
    const timeframe = await trader.setTimeframe(String(req.body?.id || ''), req.body?.timeframe ?? null);
    broadcastStatus();
    res.json({ success: true, timeframe });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Strategy per asset: {"id": "binance:BTC/USDT", "name": "breakout"} (null = back to the configured strategy)
app.post('/api/assets/strategy', requireToken, async (req, res) => {
  try {
    const name = await trader.setStrategy(String(req.body?.id || ''), req.body?.name ?? null);
    broadcastStatus();
    res.json({ success: true, name });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Each strategy's settings on this asset (dashboard defaults and the asset's own values), for the workers
const strategyParamsByName = (asset) => Object.fromEntries(STRATEGY_NAMES.map((n) => [n, strategyParamsAs(asset, n)]));

// Strategies tab: every strategy, its options and defaults, the assets using it
app.get('/api/strategies', (req, res) => {
  res.json(strategiesView({ assets: trader.assets, paramsOf: (a) => getAssetParams(a).strategy }));
});

// Strategy options: {"strategy": "crossover", "values": {"fastPeriod": 12}} sets that strategy's defaults;
// with "id": "binance:BTC/USDT" they are that asset's own values. "values" is the complete set ({} = back to the defaults).
app.post('/api/strategies/options', requireToken, async (req, res) => {
  try {
    const values = await trader.setStrategyOptions({ strategy: String(req.body?.strategy || ''), id: req.body?.id ? String(req.body.id) : null, values: req.body?.values ?? {} });
    broadcastStatus();
    res.json({ success: true, values });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Compare every strategy on one asset's history: {"id": "binance:BTC/USDT", "days": 365}
let comparing = false;

app.post('/api/compare', requireToken, async (req, res) => {
  const asset = trader.assets.find(a => a.id === String(req.body?.id || ''));
  if (!asset) return res.status(400).json({ success: false, message: 'Unknown asset' });
  if (comparing) return res.status(429).json({ success: false, message: 'A comparison is already running' });
  const days = Math.min(1825, Math.max(30, Number(req.body?.days) || 365));
  const warnings = [];
  comparing = true;
  try {
    const { candles, params, timeframe } = await compareCandles(asset, days, warnings);
    const result = await compareInWorker(candles, {
      strategy: params.strategy, strategyParams: strategyParamsByName(asset), risk: params.risk, timeframe, symbol: asset.symbol, assetType: asset.type,
      leverage: 1, startingEquity: 10_000,
    });
    result.notes.unshift(...warnings);
    const answer = { asset: asset.id, timeframe, days, current: params.strategy.name, ...result };
    plugins.bus.emit('backtest', { at: Date.now(), ...answer }); // e.g. the backtest-history plugin keeps it
    res.json({ success: true, ...answer });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  } finally {
    comparing = false;
  }
});

// Calendar and event filters: every strategy with and without each filter, walk-forward, descriptive report
// {"id": "binance:BTC/USDT", "days": 730}
app.post('/api/compare/filters', requireToken, async (req, res) => {
  const asset = trader.assets.find(a => a.id === String(req.body?.id || ''));
  if (!asset) return res.status(400).json({ success: false, message: 'Unknown asset' });
  if (comparing) return res.status(429).json({ success: false, message: 'A comparison is already running' });
  const days = Math.min(1825, Math.max(90, Number(req.body?.days) || 730));
  const want = String(req.body?.strategy || '');
  if (want && want !== 'all' && !STRATEGY_NAMES.includes(want)) return res.status(400).json({ success: false, message: `strategy must be all or one of ${STRATEGY_NAMES.join(', ')}` });
  const warnings = [];
  comparing = true;
  try {
    // calendar effects need years of history: candles of at least 1 hour (2 years = about 17,500)
    const { candles, params, timeframe, tf } = await compareCandles(asset, days, warnings, '1h');
    if (timeframe !== params.timeframe) warnings.push(`Tested on ${timeframe} candles (the asset trades on ${params.timeframe}) so the test covers enough years.`);
    const strategies = want === 'all' ? STRATEGY_NAMES : [want || params.strategy.name];
    const years = (candles[candles.length - 1].timestamp - candles[0].timestamp) / (365.25 * 86_400_000);
    if (years < 1.9) warnings.push(`Only ${years.toFixed(1)} years of history: at least 2 years are recommended to judge a calendar filter.`);
    const result = await filterReportInWorker({
      candles, asset,
      baseOpts: { strategy: params.strategy, strategyParams: strategyParamsByName(asset), risk: params.risk, timeframe, symbol: asset.symbol, assetType: asset.type, leverage: 1, startingEquity: 10_000 },
      strategies, events: trader.events.store.toJSON(), tz: config.timezone, timeframeMs: tf,
    });
    res.json({ success: true, asset: asset.id, timeframe, current: params.strategy.name, warnings, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  } finally {
    comparing = false;
  }
});

// Calendar: Today strip, event files and recent decisions; reload after adding event files
app.get('/api/calendar', (req, res) => res.json(trader.calendarStatus()));
app.post('/api/calendar/reload', requireToken, (req, res) => {
  try {
    res.json({ success: true, events: trader.reloadEvents() });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});


// Connection status per server (exchanges, brokers, alerts); POST /check pings each venue now
app.get('/api/connections', (req, res) => res.json(trader.getConnections()));
app.post('/api/connections/check', requireToken, async (req, res) => {
  try {
    res.json({ success: true, ...(await trader.checkConnections()) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Account value history for the scrollable chart: ?from=<ms>&to=<ms>&points=<n>
app.get('/api/equity', (req, res) => {
  const num = (v, d) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
  const from = num(req.query.from, -Infinity);
  const to = num(req.query.to, Infinity);
  res.json({ ...trader.history.bounds(), points: trader.history.range(from, to, num(req.query.points, 1000)) });
});

// End-of-day summary: GET = preview of today's text, POST /send = send it now to the channels switched on
// News: headlines, scores and buys blocked by the news filter
app.get('/api/news', (req, res) => {
  res.json(trader.newsStatus());
});
app.post('/api/news/refresh', requireToken, async (req, res) => {
  try {
    const r = await trader.refreshNews();
    broadcastStatus();
    res.json({ success: true, ...r, news: trader.newsStatus() });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.get('/api/trades', (req, res) => res.json(trader.getTrades()));

// Real money, per asset: {"id": "binance:BTC/USDT", "on": true, "confirm": "binance:BTC/USDT"}
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1'];
app.post('/api/live', requireToken, (req, res) => {
  try {
    const on = !!req.body?.on;
    if (on && !config.server.token && !LOCAL_HOSTS.includes(HOST)) {
      throw new Error('The dashboard is reachable from other computers: set DASHBOARD_TOKEN before using real money');
    }
    const live = trader.setLive(String(req.body?.id || ''), on, req.body?.confirm);
    broadcastStatus();
    res.json({ success: true, live });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Runtime settings: behavior (auto|approve|signals) and leverage (clamped to the ceiling)
app.get('/api/settings', (req, res) => res.json(getSettings()));
app.post('/api/settings', requireToken, (req, res) => {
  try {
    const s = updateSettings(req.body || {});
    logger.info(`Settings changed: behavior=${s.behavior} leverage=${s.leverage}x refresh=${s.refreshSeconds}s`);
    trader.applySettings();
    // a new scorer re-scores recent headlines now rather than at the next refresh
    if (req.body?.news?.scorer !== undefined && trader.news.enabled) trader.refreshNews().catch(() => {});
    broadcastStatus();
    res.json({ success: true, settings: s });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Approval flow
app.get('/api/pending', (req, res) => res.json([...trader.pending.values()]));
app.post('/api/pending/:id/approve', requireToken, (req, res) => {
  try {
    res.json({ success: true, order: trader.approve(req.params.id) });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
app.post('/api/pending/:id/reject', requireToken, (req, res) => {
  try {
    trader.reject(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/close', requireToken, async (req, res) => {
  try {
    await trader.closePosition(req.body?.symbol);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Open a paper position by hand: defaults for the form, then the order
app.get('/api/open', (req, res) => {
  try {
    const lev = req.query.leverage === undefined ? undefined : Number(req.query.leverage);
    res.json(trader.manualPreview(String(req.query.symbol || ''), { leverage: lev, short: req.query.short === 'true' }));
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
app.post('/api/open', requireToken, (req, res) => {
  try {
    const { symbol, value, stopLossPct, takeProfitPct, trailingStopPct, leverage, short, signalExit, signals } = req.body || {};
    const pos = trader.openPosition(String(symbol || ''), { value, stopLossPct, takeProfitPct, trailingStopPct, leverage, short: short === true, signalExit, signals });
    broadcastStatus();
    res.json({ success: true, position: pos });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
// a position's own reactions to the signals (signals plugin), changed in its dialog; {} = as the strategy says
app.post('/api/positions/signals', requireToken, (req, res) => {
  try {
    const { symbol, signals } = req.body || {};
    const own = trader.setPositionSignals(String(symbol || ''), signals);
    broadcastStatus();
    res.json({ success: true, signals: own });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Kill switch: close all positions and halt new entries
app.post('/api/panic', requireToken, (req, res) => {
  trader.panic();
  res.json({ success: true, message: 'All positions closed, trading halted' });
});
app.post('/api/resume', requireToken, (req, res) => {
  trader.resumeTrading();
  trader.save();
  broadcastStatus();
  res.json({ success: true });
});

// a currency whose plugin is off but that had to stay on says why in its row
const pluginRows = () => pluginList({ loaded: plugins.loaded }).map(p => (!p.next && trader.currencyNote?.currencies.includes(p.currency) ? { ...p, note: `Still on: ${trader.currencyNote.text}` } : p));
// switching off a currency plugin takes that currency out of the whole bot: refused while that cannot be done safely
function checkCurrencySwitch(name, enabled) {
  const rows = pluginList({ loaded: plugins.loaded });
  const ccy = rows.find(p => p.name === name)?.currency;
  if (!ccy || enabled !== false) return;
  const problem = trader.currencyOffProblem(ccy, rows.filter(p => p.currency && p.name !== name && !p.next).map(p => p.currency));
  if (problem) throw new Error(problem);
}

// What the plugins add: their routes, and the list the dashboard builds its plugin tabs from
app.get('/api/plugins', (req, res) => res.json({ ...pluginsView(plugins), available: pluginRows() }));
// Plugins tab: switch a plugin on or off in plugins.json; it applies at the next start.
// PLUGINS_LOCKED=true (a public bot of the accounts gateway): refused, since plugins.json is shared by every bot of this folder
app.post('/api/plugins/:name', requireToken, (req, res) => {
  if (process.env.PLUGINS_LOCKED === 'true') return res.status(403).json({ success: false, message: 'Plugins cannot be switched on or off in this bot' });
  try {
    checkCurrencySwitch(req.params.name, req.body?.enabled);
    const plugin = saveChoice(req.params.name, req.body?.enabled, { loaded: plugins.loaded });
    logger.info(`[PLUGINS] ${plugin.name} switched ${req.body.enabled ? 'on' : 'off'} in plugins.json (applies at the next start)`);
    res.json({ success: true, plugin });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
mountPluginRoutes(app, plugins.registry, requireToken, () => broadcastStatus());

// Configuration section (Settings tab): keys and passwords (write-only), connection tests, paper / real money per platform
const secretsApi = secretsRouter({
  trader,
  testers: makeTesters(),
  host: HOST,
  allowedOrigins: ORIGINS,
  envFile: ENV_FILE, // Export writes to the .env file this bot reads
  onApplied: () => {
    stocksExchange.reset(); // new Alpaca keys on the next call
    if (trader.notifier) trader.notifier.transport = null; // new mail login on the next email
    if (trader.news?.scorers?.claude) trader.news.scorers.claude.client = null; // new Claude key on the next scoring
    broadcastStatus();
  },
});
secretsApi.markStarted();
app.use('/api', secretsApi.router);

// an /api address that no route answers: a plain 404 in JSON, not the dashboard page (every API route, plugin ones
// included, is registered above this line)
app.use('/api', (req, res) => res.status(404).json({ success: false, message: `Unknown address: ${req.method} ${req.baseUrl}${req.path}` }));

app.use(express.static(path.join(__dirname, '../client/dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/dist/index.html'));
});

const server = app.listen(PORT, HOST, () => {
  if (!config.demo) { try { writePid({ port: PORT }); } catch (err) { logger.warn(`Could not write data/bot.pid: ${err.message}`); } }
  trader.startDailySummary();
  logger.info(`Bot desk v${VERSION} running at http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT}${config.demo ? ' (DEMO data)' : ''}`);
  if (config.demo) trader.start().catch(err => logger.error(`Demo start failed: ${err.message}`));
  else if (trader.restored?.wasRunning) {
    logger.info('The bot was running before the restart: starting it again');
    trader.start().catch(err => logger.error(`Restart failed: ${err.message}`));
  }
});

// A busy port (usually another copy of the bot): explain and stop before anything starts. Nothing is saved:
// this copy never ran, and saving would overwrite the other copy's account.
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    const info = readPid();
    console.error(`\n${portBusyText({ port: PORT, host: HOST, info, alive: !!info && isAlive(info.pid) })}\n`);
  } else {
    console.error(`\nThe server could not start: ${err.message}\n`);
  }
  process.exit(1);
});

// Save the account before exiting so the next start restores it (and resumes trading if it was running).
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    logger.info('Saving state and shutting down...');
    trader.shutdown();
    removePid();
    process.exit(0);
  });
}
