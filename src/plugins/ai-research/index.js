/**
 * ai-research plugin: lets an AI (a custom GPT in ChatGPT, Gemini, Claude...) read this account and backtest
 * strategy values on its assets, through /api/ai/ with a key made in the plugin's Settings dialog.
 * Read only: no route here changes a setting or places an order; values an AI finds are applied by the owner.
 *
 * Routes:
 *   GET  /api/ai/openapi?server=https://…   the description for a GPT's Actions (no key needed: no data in it)
 *   GET  /api/ai/account                          account.js accountView
 *   GET  /api/ai/strategies                       account.js strategyCatalog
 *   GET  /api/ai/trades?asset=&limit=             account.js tradesView
 *   POST /api/ai/backtest                         backtest.js (a job; waits up to 25 s)
 *   GET  /api/ai/backtest/:id                     the job
 *   GET  /api/ai-key, POST /api/ai-key/create, POST /api/ai-key/delete   the dashboard's key buttons (dashboard token)
 * The /api/ai/ routes need `Authorization: Bearer <key>` (auth.js). Inside the accounts gateway a key starts
 * with the account's folder name (ACCOUNT_ID), and the gateway passes it to that account's bot.
 */
import config from '../../config.js';
import { dataPath } from '../../dataDir.js';
import { getSettings } from '../../settings.js';
import { getAssetParams, strategyParamsAs } from '../../assets.js';
import { strategiesView } from '../../strategy/view.js';
import { signalOptions } from '../../strategy/signals.js';
import { compareCandles } from '../../backtest/history.js';
import { compareInWorker } from '../../backtest/compare.js';
import { KeyStore } from './keys.js';
import { requireAiKey } from './auth.js';
import { accountView, strategyCatalog, tradesView } from './account.js';
import { BacktestJobs, checkRequest, summarize } from './backtest.js';
import { openApiSpec, serverOf } from './openapi.js';

export const KEY_FILE = 'ai-research.json';

/** The comparison for one checked request (backtest.js checkRequest), small for an AI. */
async function runComparison(req) {
  const warnings = [];
  const { candles, params, timeframe } = await compareCandles(req.asset, req.days, warnings, null, { timeframe: req.timeframe });
  const strategyParams = Object.fromEntries(req.names.map((n) => [n, { ...strategyParamsAs(req.asset, n), ...(n === req.strategy ? req.values : {}) }]));
  const result = await compareInWorker(candles, {
    strategy: params.strategy, strategyParams, risk: { ...params.risk, ...req.risk }, timeframe, symbol: req.asset.symbol, assetType: req.asset.type,
    leverage: 1, startingEquity: 10_000,
  }, { names: req.names });
  result.notes.unshift(...warnings);
  return summarize({ ...result, timeframe }, req);
}

export default function register(api) {
  const guest = process.env.ACCOUNT_GUEST === 'true';
  const keys = new KeyStore({ file: api.config.demo || guest ? null : dataPath(KEY_FILE) });
  const prefix = process.env.ACCOUNT_ID || 'bot';
  const account = { id: process.env.ACCOUNT_ID || null, email: process.env.ACCOUNT_EMAIL || null };
  const jobs = new BacktestJobs({ run: runComparison });
  const auth = requireAiKey(keys);
  let handle = null;
  api.onTrader((t) => { handle = t; });

  api.status('aiResearch', () => keys.view());

  /** A route behind the AI key; 503 until the trader is ready. */
  const guarded = (fn) => (req, res) => auth(req, res, () => {
    if (!handle) return res.status(503).json({ success: false, message: 'The bot is starting: try again in a few seconds.' });
    Promise.resolve()
      .then(() => fn(req, res))
      .catch((err) => { if (!res.headersSent) res.status(400).json({ success: false, message: err.message }); });
  });
  const view = () => strategiesView({ assets: handle.assets(), paramsOf: (a) => getAssetParams(a).strategy });

  api.route('get', '/ai/openapi', (req, res) => res.json(openApiSpec(serverOf(req.query.server))));

  api.route('get', '/ai/account', guarded((req, res) => res.json(accountView({ handle, settings: getSettings(), view: view(), paramsOf: getAssetParams, account }))));
  api.route('get', '/ai/strategies', guarded((req, res) => res.json(strategyCatalog(view(), signalOptions()))));
  api.route('get', '/ai/trades', guarded((req, res) => res.json(tradesView(handle, { asset: req.query.asset ? String(req.query.asset) : null, limit: Number(req.query.limit) || 100 }))));

  api.route('post', '/ai/backtest', guarded(async (req, res) => {
    const request = checkRequest(req.body || {}, handle.assets());
    const started = jobs.start(request);
    if (started.refused) return res.status(429).json({ success: false, message: started.refused });
    api.logger.info(`[AI] backtest ${request.asset.id} ${request.strategy || 'all strategies'} ${request.days} days`);
    res.json(await jobs.settle(started.job));
  }), { token: false });

  api.route('get', '/ai/backtest/:id', guarded((req, res) => {
    const job = jobs.find(req.params.id);
    if (!job) return res.status(404).json({ success: false, message: 'No such backtest (only the latest 20 are kept, until a restart).' });
    res.json(jobs.view(job));
  }));

  // the dashboard's key buttons (writes need the dashboard token, as every plugin write)
  api.route('get', '/ai-key', (req, res) => res.json(keys.view()));
  api.route('post', '/ai-key/create', (req, res) => {
    if (guest) return res.status(403).json({ success: false, message: 'Public access has no AI key: sign in with your own account.' });
    const key = keys.create(prefix);
    api.logger.info('[AI] a new AI key was made (the old one, if any, stops working)');
    res.json({ success: true, key, ...keys.view(), memoryOnly: !keys.file });
  });
  api.route('post', '/ai-key/delete', (req, res) => {
    keys.remove();
    api.logger.info('[AI] AI key removed: AI access is off');
    res.json({ success: true, ...keys.view() });
  });

  if (config.demo) api.logger.info('[AI] demo mode: the AI key lives in memory only');
}
