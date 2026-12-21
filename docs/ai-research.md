# AI research: ChatGPT, Gemini and other AIs

The `ai-research` plugin lets an AI read one account of the bot and backtest strategy values on its assets, so
you can ask it to look for better settings. No AI route changes what the bot runs, switches a mode or places an
order, paper or real. The one thing an AI may write is its own strategy profile **AI tests** (next section),
which you switch to yourself when you want to try it.

Three ways to use it:

| Way | Who drives | Needs |
|---|---|---|
| A custom GPT in ChatGPT | you, chatting | ChatGPT Plus (or a plan that can make GPTs), the bot on **https, port 443** |
| `npm run ai-research` | Gemini or OpenAI on its own, round after round | `GEMINI_API_KEY` or `OPENAI_API_KEY` |
| `npm run ai-mcp` | Gemini CLI, Claude Desktop or any MCP client | the bot's folder on that computer |

The Gemini app and its Gems cannot call outside services, so for Gemini use the research script or Gemini CLI.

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

## 2. Reach the bot from outside

ChatGPT calls the bot from OpenAI's servers, and GPT Actions accept only **https on port 443** with a valid
certificate. An address like `https://example.ddnsfree.com:1010` does not work for a GPT:

1. On the router, forward port **443** to the computer and port the gateway listens on (keep the old port too if
   you like).
2. Put the address without the port in `ACCOUNTS_PUBLIC_URL` (several addresses may be listed, comma-separated) and
   restart `npm run accounts`.
3. With the gateway's own Google sign-in, add the callback of the new address in the Google console
   (`https://<address>/auth/google/callback`).
4. Open the dashboard on the new address: the plugin's Settings dialog says when the address will not work for a GPT.

The research script and the MCP server can use any address, port 1010 or `http://localhost:3000` included.

## 3. A custom GPT (ChatGPT)

1. ChatGPT, **Explore GPTs**, **Create**, **Configure**.
2. **Instructions**: the dialog's **Copy instructions** button, or this text:

```text
You help the owner of a paper-trading bot find better strategy settings. Through the actions you can read one account of the bot, backtest values on its assets and save good values in your own test profile "AI tests". You cannot change what the bot runs, and you cannot trade.

How to work:
1. Call getAccount first: it lists the mode, each asset with its strategy, option and signal values, stops and costs. Call listStrategies to see which options exist, their limits and choices.
2. Before you propose, look at listTrades for the asset: why trades ended (stop-loss, take-profit, signal) shows what to change.
3. Test with runBacktest: one asset, one strategy, a few values changed at a time. If the answer says status running, call getBacktest with its id after about 20 seconds.
4. Judge a result by totalReturnPct, maxDrawdownPct, sharpe, profitFactor and the number of trades, always against buyAndHold, and check that the recent part (the latest third) agrees. Fewer than 30 trades proves little. Be wary of values that only win on the whole period: that is overfitting.
5. Percent values are fractions: 0.02 = 2%. Fees and slippage are already in the results.
6. When the owner agrees, save the best values with updateTestProfile (per asset: strategy and values). getTestProfile shows what is in it. Stops and targets (risk) are not part of a profile: tell the owner to set them on the Settings tab.
7. At the end give the best values found as a short list (asset, strategy, option = value) and say how sure you are. To try them, the owner switches to the "AI tests" profile in the top bar (paper trading) and can switch back at any time; say so.

Answer in the language the owner writes in. Never promise profits.
```

3. **Create new action**:
   - **Authentication**: API key, **Auth type** Bearer, the key from step 1.
   - **Schema**: the dialog's **Copy schema** button, or **Import from URL** with
     `https://<address>/api/ai/openapi?server=https://<address>` (the `server` part becomes the address the GPT calls).
4. Try it: "Read my account and tell me which asset has the weakest strategy, then try better values."

Keep the GPT private (Only me): anyone using it reads your account through your key.

## 4. The research script (Gemini or OpenAI on its own)

In `.env` of the computer that runs it (any computer with the bot's folder):

```ini
BOT_URL=https://<address>          # or http://localhost:3000
BOT_AI_KEY=<the AI key>
GEMINI_API_KEY=<from Google AI Studio>   # and/or
OPENAI_API_KEY=<from platform.openai.com>
# GEMINI_MODEL=gemini-3.6-flash    OPENAI_MODEL=gpt-5.4-mini   (defaults; model names change often)
```

```sh
npm run ai-research                                   # lists the account's assets
npm run ai-research -- --asset binance:BTC/USDT --provider gemini --strategy crossover --days 365 --rounds 5
```

Each round the AI gets the asset's settings, its recent trades, the option list and every result so far, and
proposes up to `--per-round` (3) sets of values; the bot backtests each one with its own backtester (fees and
slippage included). At the end the script prints the best three: ranked by Sharpe ratio among results with at
least 20 trades that made money both on the whole period and in the recent third. The report is saved in
`data/ai-research/<time>.json`. Nothing the bot runs is changed; with `--save-profile` the best values go into
the **AI tests** profile. Check promising values with `npm run walkforward`
before trusting them: values tuned on one history often fail on the next.

The AI's calls are paid by its own key (Gemini has a free tier); a run of 5 rounds is 5 AI calls.

## 5. MCP: Gemini CLI, Claude Desktop

`npm run ai-mcp` is a small MCP server over stdio with the tools `get_account`, `list_strategies`, `list_trades`,
`run_backtest`, `get_test_profile` and `save_test_profile`. Gemini CLI, in `~/.gemini/settings.json`:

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

Claude Desktop takes the same block in `claude_desktop_config.json` (with the full path in `args` instead of `cwd`).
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
| `GET /api/ai/openapi?server=` | the OpenAPI description for a GPT (no key needed: no data in it) |

One backtest runs at a time. `risk` may try `stopLossPct`, `stopAtrMult`, `takeProfitPct`, `trailingStopPct`,
`takeProfitRunPct` (fractions: 0.02 = 2%). Results use the same engine as the Backtest tab: `metrics` = the whole
period, `recent` = the latest third, `buyAndHold` = the yardstick.
