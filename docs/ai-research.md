# AI research: Gemini and other AIs

The `ai-research` plugin lets an AI read one account of the bot and backtest strategy values on its assets, so
you can ask it to look for better settings. No AI route changes what the bot runs, switches a mode or places an
order, paper or real. The one thing an AI may write is its own strategy profile **AI tests** (next section),
which you switch to yourself when you want to try it.

Two ways to use it:

| Way | Who drives | Needs |
|---|---|---|
| `npm run ai-research` | Gemini on its own, round after round | `GEMINI_API_KEY` (free tier from Google AI Studio) |
| `npm run ai-mcp` | you, chatting in an MCP client: Antigravity CLI, Gemini CLI (paid key), Claude Desktop | the bot's folder on that computer |

The Gemini app and its Gems cannot call outside services, so for Gemini use the research script or an MCP client.
ChatGPT is not supported: OpenAI is retiring custom GPTs and their Actions.

## The test profile "AI tests"

With the `strategy-profiles` plugin on (it is by default), the AI keeps the values it likes in a strategy profile
of its own called **AI tests**: which strategy each asset follows and its option and signal values. The first
time it is a copy of the setup the bot runs; then the AI changes only what it names. It is never the profile in
use: while you have switched to it, the AI cannot change it. To try it, pick **AI tests** in the top bar's
profile picker (the bot then trades it on paper as usual; real-money assets stay under the live desk's limits)
and pick your own profile again to go back. Stops and targets (stop-loss, take-profit, trailing) are account
settings, not part of a profile: the AI can test them in a backtest and tell you, and you set them on the
Settings tab.

## 1. Make an AI key

Plugins tab, **AI research**, **Settings**, **Make a key**. Copy it: it is shown only once (only a hash is saved,
in `data/ai-research.json`). **Make a new key** replaces it, **Remove the key** turns AI access off. In demo mode
the key lives in memory only.

With the accounts gateway (`npm run accounts`) each account makes its own key in its own dashboard. The key
starts with the account's folder name (`ACCOUNT_ID`), so the gateway sends the request to that account's bot
without a Google sign-in; the bot checks the whole key. A key opens only `/api/ai/...`: everything else still
needs the sign-in. Public access (paper only) has no key.

Wrong keys are counted per caller: after 5 in a minute, that caller waits a minute. Every caller may make 60
requests a minute.

## 2. Where the bot is

The research script and the MCP server call the bot from the computer they run on, at `BOT_URL`: the address
you open the dashboard on (`http://localhost:3000` on the same computer, or the public address of the bot or
of the accounts gateway, any port). They need the bot's folder there (`npm install` done) for the code.

## 3. The research script (Gemini on its own)

In `.env` of the computer that runs it (any computer with the bot's folder):

```ini
BOT_URL=https://<address>          # or http://localhost:3000
BOT_AI_KEY=<the AI key>
GEMINI_API_KEY=<from Google AI Studio>
# GEMINI_MODEL=gemini-3.6-flash    (the default; model names change often)
```

```sh
npm run ai-research                                   # lists the account's assets
npm run ai-research -- --asset binance:BTC/USDT --strategy crossover --days 365 --rounds 5
```

Each round the AI gets the asset's settings, its recent trades, the option list and every result so far, and
proposes up to `--per-round` (3) sets of values; the bot backtests each one with its own backtester (fees and
slippage included). At the end the script prints the best three: ranked by Sharpe ratio among results with at
least 20 trades that made money both on the whole period and in the recent third. The report is saved in
`data/ai-research/<time>.json`. Nothing the bot runs is changed; with `--save-profile` the best values go into
the **AI tests** profile. Check promising values with `npm run walkforward`
before trusting them: values tuned on one history often fail on the next.

A run of 5 rounds is 5 Gemini calls. The free tier is enough for that, but its limits are small and change
(your key's limits are in Google AI Studio); on the free tier Google may use what you send to improve its
products, and Google's terms keep the free tier for your own use: an app offered to other people in the EU
needs a paid key. When Gemini answers "too many requests", the script stops and keeps what the earlier rounds
found; wait a minute or use fewer `--rounds` / `--per-round`. When Gemini no longer knows the model, the error
lists the Flash models your key can use: put one in `GEMINI_MODEL` (or `--model`). The script asks Gemini through
its `generateContent` API, which Google still supports while it recommends its newer Interactions API for new
work.

## 4. MCP: Antigravity CLI, Gemini CLI, Claude Desktop

`npm run ai-mcp` is a small MCP server over stdio with the tools `get_account`, `list_strategies`, `list_trades`,
`run_backtest`, `get_test_profile` and `save_test_profile`. Every MCP client takes the same block:

```json
{
  "mcpServers": {
    "trading-bot": {
      "command": "node",
      "args": ["src/plugins/ai-research/mcp.js"],
      "cwd": "/path/to/crypto-stock-bot",
      "env": { "BOT_URL": "https://<address>", "BOT_AI_KEY": "<the AI key>" }
    }
  }
}
```

- **Antigravity CLI** (`agy`, Google's terminal agent; a free personal Google account gets it with a weekly
  quota): in `~/.gemini/config/mcp_config.json`.
- **Gemini CLI**: in `~/.gemini/settings.json`. Since June 2026 it no longer serves free personal accounts
  (Google moved them to Antigravity CLI); it still works with a paid Gemini API key.
- **Claude Desktop**: in `claude_desktop_config.json` (with the full path in `args` instead of `cwd`).

Then ask, for example: "Use the trading-bot tools to find better crossover values for BTC."

## The API

All under `/api/ai/`, with `Authorization: Bearer <key>`:

| Route | What |
|---|---|
| `GET /api/ai/account` | mode (and what it means), settings (risk overrides, leverage, news and calendar filters, CFD, market close), every asset with its strategy, the option and signal values in use, its own values, stops and costs, candle size, paper or real money; open positions with the stop in use; paper statistics |
| `GET /api/ai/strategies` | every strategy with its options (key, type, min, max, choices) and defaults; the position signal options once |
| `GET /api/ai/trades?asset=&limit=` | closed paper trades with entry, exit, profit after fees, why each ended, which signal acted |
| `POST /api/ai/backtest` | `{ asset, days, timeframe, strategy, values, risk }`: the asset's own settings plus these values, never saved; `strategy` omitted or `all` = every strategy. Waits up to 25 s, then answers `{ id, status: 'running' }` |
| `GET /api/ai/backtest/<id>` | that backtest: `running`, `done` with `result`, or `failed` with `error` (latest 20, until a restart) |
| `GET /api/ai/profile` | the **AI tests** profile: per asset its strategy and own values, the changed defaults, whether it exists and is in use |
| `POST /api/ai/profile` | `{ changes: { assets: { <id>: { strategy, values } }, defaults: { <strategy>: values } }, reset }`: merged into the AI tests profile (made from the running setup the first time, or again with `reset: true`); `values: {}` = back to the defaults; refused while the profile is in use; needs the `strategy-profiles` plugin |

One backtest runs at a time. `risk` may try `stopLossPct`, `stopAtrMult`, `takeProfitPct`, `trailingStopPct`,
`takeProfitRunPct` (fractions: 0.02 = 2%). Results use the same engine as the Backtest tab: `metrics` = the whole
period, `recent` = the latest third, `buyAndHold` = the yardstick.
