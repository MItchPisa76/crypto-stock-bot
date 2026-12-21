/**
 * The OpenAPI 3.1 description of /api/ai/, for a custom GPT's Actions (ChatGPT: Configure > Actions > paste it,
 * authentication API key, type Bearer). GPT Actions need an https address on port 443 and keep each operation's
 * description under 300 characters.
 */
import { RISK_TRY, TIMEFRAMES } from './backtest.js';

export const PLACEHOLDER = 'https://your-bot-address';

/** 'https://x.com:443/path?q' -> 'https://x.com'; anything that is not http(s) -> PLACEHOLDER. */
export function serverOf(text) {
  try {
    const u = new URL(String(text || ''));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return PLACEHOLDER;
    return u.origin;
  } catch {
    return PLACEHOLDER;
  }
}

const anyObject = { type: 'object', additionalProperties: true };
const ok = (description) => ({ 200: { description, content: { 'application/json': { schema: anyObject } } } });

export function openApiSpec(server = PLACEHOLDER) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Trading bot research API',
      version: '1.0.0',
      description: 'Read one account of a paper-trading bot, backtest strategy values on its assets and keep the good ones in its own test profile "AI tests". It never changes what the bot runs and never trades.',
    },
    servers: [{ url: server }],
    components: {
      securitySchemes: { aiKey: { type: 'http', scheme: 'bearer' } },
      schemas: {
        BacktestRequest: {
          type: 'object',
          required: ['asset'],
          properties: {
            asset: { type: 'string', description: 'An asset id from getAccount, e.g. binance:BTC/USDT' },
            days: { type: 'integer', minimum: 30, maximum: 1825, default: 365, description: 'History length in days' },
            timeframe: { type: 'string', enum: TIMEFRAMES, description: 'Candle size; default the asset\'s own' },
            strategy: { type: 'string', description: 'A strategy name from listStrategies, or all (default) to compare every strategy' },
            values: { type: 'object', additionalProperties: true, description: 'Option values to try for that strategy (its options and the position signals), on top of the asset\'s own' },
            risk: {
              type: 'object',
              description: 'Stops and targets to try, fractions (0.02 = 2%)',
              properties: Object.fromEntries(Object.entries(RISK_TRY).map(([k, [min, max]]) => [k, { type: 'number', minimum: min, maximum: max }])),
            },
          },
        },
        ProfileChanges: {
          type: 'object',
          properties: {
            reset: { type: 'boolean', description: 'true = start again from a copy of the setup the bot runs now' },
            changes: {
              type: 'object',
              properties: {
                assets: { type: 'object', additionalProperties: { type: 'object', properties: { strategy: { type: 'string' }, values: { type: 'object', additionalProperties: true } } }, description: 'Per asset id: the strategy to follow and its own option values ({} = back to the defaults)' },
                defaults: { type: 'object', additionalProperties: { type: 'object', additionalProperties: true }, description: 'Per strategy name: default option values for every asset using it' },
              },
            },
          },
        },
      },
    },
    security: [{ aiKey: [] }],
    paths: {
      '/api/ai/account': {
        get: {
          operationId: 'getAccount',
          summary: 'The account: mode, settings, assets with strategy, options and signals, positions, paper stats',
          description: 'Start here. Each asset lists its strategy, the option and signal values in use, its stops and costs, candle size, paper or real money. Fractions: 0.02 = 2%.',
          responses: ok('The account'),
        },
      },
      '/api/ai/strategies': {
        get: {
          operationId: 'listStrategies',
          summary: 'Every strategy with its options, limits and defaults, and the position signals',
          description: 'What can be tried in runBacktest: each option has key, type, min, max, choices. Signal options are shared by all strategies; each signal has an on/off option first.',
          responses: ok('Strategies and signals'),
        },
      },
      '/api/ai/trades': {
        get: {
          operationId: 'listTrades',
          summary: 'Closed paper trades, newest last',
          description: 'Each trade with entry, exit, profit after fees, why it ended (stop-loss, take-profit, signal...) and which signal acted.',
          parameters: [
            { name: 'asset', in: 'query', required: false, schema: { type: 'string' }, description: 'Only this asset id' },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 500, default: 100 } },
          ],
          responses: ok('Closed trades'),
        },
      },
      '/api/ai/backtest': {
        post: {
          operationId: 'runBacktest',
          summary: 'Backtest values on one asset\'s history (never saved)',
          description: 'Runs the bot\'s own backtester with the asset\'s settings plus the values given. Waits up to 25 s; if status is running, call getBacktest with the id. One at a time. Compare metrics with recent and buyAndHold.',
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/BacktestRequest' } } } },
          responses: ok('The result, or a job still running'),
        },
      },
      '/api/ai/profile': {
        get: {
          operationId: 'getTestProfile',
          summary: 'The AI\'s own strategy profile "AI tests"',
          description: 'Each asset\'s strategy and own values in the test profile, and whether it is in use. It never runs until the owner switches to it in the top bar.',
          responses: ok('The test profile'),
        },
        post: {
          operationId: 'updateTestProfile',
          summary: 'Save values in the test profile "AI tests" (never the profile in use)',
          description: 'Merges the changes into the test profile (made from the running setup the first time). The bot keeps running the owner\'s setup; the owner may switch to this profile to paper-test it.',
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ProfileChanges' } } } },
          responses: ok('The test profile after the change'),
        },
      },
      '/api/ai/backtest/{id}': {
        get: {
          operationId: 'getBacktest',
          summary: 'A backtest started by runBacktest',
          description: 'status running (ask again in about 20 s), done (with result) or failed (with error).',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: ok('The job'),
        },
      },
    },
  };
}
