/**
 * npm run ai-mcp: the bot's AI routes as an MCP server over stdio, for Antigravity CLI, Gemini CLI, Claude Desktop or
 * any MCP client. A small hand-written JSON-RPC loop (one JSON message per line), no extra packages. It reaches the bot
 * like the research script (botClient.js: BOT_URL + BOT_AI_KEY from .env or the client's env block), so it can
 * only read, backtest and fill the AI's own test profile. Nothing but MCP messages may go to stdout: notes go to stderr.
 */
import '../../loadEnv.js';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { botClient } from './botClient.js';
import { RISK_TRY, TIMEFRAMES } from './backtest.js';

export const PROTOCOL = '2025-06-18';

export const TOOLS = [
  {
    name: 'get_account',
    description: 'The bot account: mode, settings, each asset with its strategy, option and signal values, stops and costs, open positions, paper statistics. Start here.',
    inputSchema: { type: 'object', properties: {} },
    run: (bot) => bot.account(),
  },
  {
    name: 'list_strategies',
    description: 'Every strategy with its options (key, type, min, max, choices) and defaults, and the position signal options shared by all strategies.',
    inputSchema: { type: 'object', properties: {} },
    run: (bot) => bot.strategies(),
  },
  {
    name: 'list_trades',
    description: 'Closed paper trades, newest last: entry, exit, profit after fees, why each ended and which signal acted.',
    inputSchema: { type: 'object', properties: { asset: { type: 'string', description: 'only this asset id' }, limit: { type: 'integer', minimum: 1, maximum: 500 } } },
    run: (bot, a) => bot.trades({ asset: a.asset || null, limit: a.limit || 100 }),
  },
  {
    name: 'run_backtest',
    description: 'Backtest one asset with its own settings plus the values given (never saved). strategy = one name, or all to compare every strategy. Percent values are fractions (0.02 = 2%). Can take a minute.',
    inputSchema: {
      type: 'object',
      required: ['asset'],
      properties: {
        asset: { type: 'string', description: 'an asset id from get_account' },
        days: { type: 'integer', minimum: 30, maximum: 1825 },
        timeframe: { type: 'string', enum: TIMEFRAMES },
        strategy: { type: 'string' },
        values: { type: 'object', description: 'option values for that strategy' },
        risk: { type: 'object', properties: Object.fromEntries(Object.keys(RISK_TRY).map((k) => [k, { type: 'number' }])) },
      },
    },
    run: (bot, a) => bot.backtest(a),
  },
  {
    name: 'get_test_profile',
    description: 'The AI\'s own strategy profile "AI tests": each asset\'s strategy and own values. It never runs until the owner switches to it.',
    inputSchema: { type: 'object', properties: {} },
    run: (bot) => bot.profile(),
  },
  {
    name: 'save_test_profile',
    description: 'Save good values in the test profile "AI tests" (never the profile in use). changes = { assets: { id: { strategy, values } }, defaults: { strategy: values } }; reset = start from the running setup again.',
    inputSchema: {
      type: 'object',
      properties: {
        reset: { type: 'boolean' },
        changes: { type: 'object', properties: { assets: { type: 'object' }, defaults: { type: 'object' } } },
      },
    },
    run: (bot, a) => bot.saveProfile({ changes: a.changes || {}, reset: a.reset === true }),
  },
];

const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
const failure = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

/** One JSON-RPC message in, the answer out (null for a notification). `bot` = botClient(...). */
export async function handleMessage(msg, bot, { version = '1.0.0' } = {}) {
  const { id, method, params = {} } = msg || {};
  const isNote = id === undefined || id === null;
  if (method === 'initialize') {
    return reply(id, { protocolVersion: params.protocolVersion || PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'crypto-stock-bot', version } });
  }
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') return reply(id, { tools: TOOLS.map(({ run, ...t }) => t) });
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return failure(id, -32602, `Unknown tool ${params.name}`);
    try {
      const out = await tool.run(bot, params.arguments || {});
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(out) }] });
    } catch (err) {
      return reply(id, { content: [{ type: 'text', text: err.message }], isError: true }); // the model reads it and can correct itself
    }
  }
  if (isNote) return null; // notifications/initialized and the like need no answer
  return failure(id, -32601, `Unknown method ${method}`);
}

/** Read messages from `input`, write answers to `output`. */
export function serve({ bot, input = process.stdin, output = process.stdout }) {
  const lines = readline.createInterface({ input });
  lines.on('line', async (text) => {
    if (!text.trim()) return;
    let msg;
    try { msg = JSON.parse(text); } catch { return output.write(`${JSON.stringify(failure(null, -32700, 'Not JSON'))}\n`); }
    const answer = await handleMessage(msg, bot);
    if (answer) output.write(`${JSON.stringify(answer)}\n`);
  });
  return lines;
}

// started as a program (not imported by a test)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const bot = botClient({ url: process.env.BOT_URL || `http://localhost:${process.env.PORT || 3000}`, key: process.env.BOT_AI_KEY });
    serve({ bot });
    console.error(`crypto-stock-bot MCP server: ${process.env.BOT_URL || 'local bot'}`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
