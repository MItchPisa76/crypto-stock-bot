# crypto-stock-bot

Paper-trading bot (Node 22 ESM) for crypto (any ccxt exchange), stocks (Alpaca, Interactive Brokers, Saxo, Webull) and OANDA forex, with a React dashboard. Long-only. Paper by default; real money only with `LIVE_TRADING=true`, live keys, the platform switch (Configuration tab) and the asset switch (`src/live/*`).

## Commands
- `npm start` – installs missing deps, builds the dashboard, runs bot + server (http://localhost:3000). Flags: `-- --demo`, `-- --open`
- `npm run dev` – backend auto-restart + Vite hot reload (http://localhost:5173)
- `npm run demo` – synthetic market data, no keys or network
- `npm test` – `node --test test/*.test.js` (keep green; version in root and `client/package.json` must match)
- `npm run backtest` / `npm run walkforward` / `npm run compare` – see README
- `npm run build` – build the dashboard into `client/dist`

## Layout
- `src/trader.js` – orchestrates assets (id = `venue:SYMBOL`): feed -> strategy -> behavior (auto/approve/signals) -> risk -> executor; live ticks, add/remove assets
- `src/assets.js`, `src/fees.js`, `src/assetStore.js` – asset parsing, per-asset params, fee resolution, saved asset list (`data/assets.json`)
- `src/stateStore.js` – saves/restores the paper account, risk state, settings and running flag (`data/state.json`, not in demo)
- `src/live/brokers.js`, `src/live/liveDesk.js` – real orders (ccxt spot, Alpaca, and the broker venues via `getVenue(...).liveBroker`): caps, exchange stop after every buy, reconcile loop, per-platform paper / real switch (`setVenueLive`, saved in the state; Webull's confirmation text is `WEBULL REAL MONEY` from `venue.confirmText`); tests use fake brokers only
- `src/brokers/*` – stock brokers beyond Alpaca. `registry.js` (venue objects: parse, candles, clock, search, instrument, fees, fxRate, liveKeys, liveBroker, test, demo), `interface.js` (the method lists), `fx.js` (rates into `ACCOUNT_CURRENCY`; unknown rate = buy refused; assets without a `currency` field stay 1:1), `util.js` (toNum/toText for untrusted data, RateGate, TtlCache, fetchWithTimeout). `ibkr/` (TWS API via `@stoqey/ib`; `connection.js` is the only file using the library), `saxo/` (OpenAPI REST; `auth.js` OAuth code grant, tokens only in the secrets store, login routes `/api/oauth/saxo/*`), `webull/` (signed HTTP, `signRequest` tested against Webull's worked example, 2FA token action). Sources and unverified points: `docs/brokers-plan.md`. Tests use fake connections / fake fetch only
- `src/secrets/*` – Configuration tab: `store.js` (AES-256-GCM file `data/secrets.enc.json`, scrypt master password), `redact.js` (every known secret hidden in logs, JSON responses, SSE), `catalog.js` (cards and fields per service; brokers add theirs with `addService`), `index.js` (saved > .env, `refreshConfig`, write-only field views), `routes.js` (`/api/secrets*`, `/api/platforms/live`, `/api/oauth/:id/*`; Origin check, token, rate limits, refused on a non-local HOST without a token), `testers.js` (read-only Test connection). `LIVE_TRADING` is never settable there
- `src/notify/*` – alerts for trades, approvals and alerts-only signals: `base.js` (batching, hourly cap, status), `email.js` (SMTP via nodemailer, Gmail default), `telegram.js` (Bot API via fetch, chat found by the dashboard's Connect), `telegramCommands.js` (long-polled commands from the connected chat only: /list = every watched asset with /info_<coin> links, /info, /stop, /stop_all and /mode automatic need /confirm, /settings), `daily.js` (end-of-day summary: text, time-zone-aware schedule, last day saved in the state); tests use fake transports
- `src/news/*` – optional news filter (off unless `NEWS_ENABLED`): `sources.js` (Alpaca news for stocks and crypto), `dedupe.js` (story id from the normalized headline, earliest time kept), `scorer.js` (optional Claude API via `@anthropic-ai/sdk`, structured JSON output, `fallbacks: "default"`; `pickScorer` for `NEWS_SCORER` auto/claude/keywords), `keywords.js` (free built-in scorer: word lists, event phrases, ticker/coin mentions, event dates), `assess.js` (decaying per-asset score + high-risk events; shared with the backtester, never looks past `now`), `index.js` (`NewsDesk`: polling, cost guard, cache `data/state.news.json`, blocked buys), `history.js` (news files and scored Alpaca history for `--news` / `--news-download`), `demo.js`; tests use fake fetch and a fake Claude client
- `src/equityHistory.js` – long account-value history (1-min points for 7 days, hourly for 2 years, low/high kept), own file `data/state.history.json`, range + thinning for `/api/equity`
- `src/connections.js` – connection status per server (market data per venue, real-money orders, alerts) from feed health; plain-language errors; trader adds "Check now" pings
- `src/settings.js` – runtime settings (behavior, leverage clamped to ceiling, risk overrides, refresh rate)
- `src/strategy/index.js` – strategy registry (crossover, breakout, dip): signal, warm-up, chart lines; chosen per asset (`STRATEGY`, config, dashboard via `settings.strategies`)
- `src/executor/paper.js`, `src/risk/riskManager.js` (fee-aware `sizeDetail`, local-day loss limit, `resume({equity})` resets the peak), `src/risk/stops.js` (fixed or ATR stop), `src/strategy/crossover.js` (entry window + gap filter); trader adds the per-market cap (`groupExposure`), the re-entry block, once-per-signal alerts and manual paper buys (`manualPreview` / `openPosition`, `/api/open`, dashboard form `OpenPositionDialog.jsx`)
- `src/utils/tz.js` – time-zone helpers (`config.timezone` from `TIMEZONE`) for the daily loss limit and the daily summary
- `src/feeds/*`, `src/exchange/*` – Binance WebSocket, polling feed for other venues/Alpaca/OANDA (`exchange/forex.js`, weekend-aware; forex optional: `config.forex.enabled` from `OANDA_API_TOKEN`/`FOREX_ENABLED`, off -> trader parks saved pairs), demo feed
- `src/backtest/*` – backtester reusing the same strategy/risk/executor (signals at close, fills at next open); `compare.js` runs all strategies (server runs it in a worker)
- `src/server.js` – Express + SSE API; `client/src/*` – React 18 + Vite dashboard (custom SVG charts)

## Conventions
- Config priority: defaults/env < `bot.config.json` < per-asset overrides < runtime settings. Keys: `.env` < saved on the Configuration tab.
- `ACCOUNT_CURRENCY` (USD|EUR): the paper account's currency; broker stocks carry `currency` and are converted with `fx.js`. Money formatting puts the symbol last (`client/src/format.js`, `src/utils/money.js`).
- Never commit `.env`, API keys or tokens. Live-order code exists only in `src/live/*` and the broker classes in `src/brokers/*`; don't extend it, loosen its limits or enable it by default without an explicit request.
- Dashboard copy is plain language, sentence case. UI changes: rebuild and check in a browser (Playwright is available).
- Commits end with the `Co-Authored-By` line; open PRs against `main`.
- When a change is finished and tests pass: push, open a PR against main and merge it.
