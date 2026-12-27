# Prompts per box

One prompt per box of [ARCHITECTURE.md](../ARCHITECTURE.md): copy it (the copy button on the block), write the task
in place of `<write the change here>` and send it to Claude. It names the only files to read, the neighbours,
and the tests to run, so the job needs less reading. Made by `npm run prompts` from ARCHITECTURE.md and the
imports of the tests; do not edit by hand.

## UI

```text
Work only on [UI] (client/src).
What it does: React 18 + Vite dashboard: the asset list (open positions on top, then by last trade; find, show and hide-connection-errors filters, watchOrder.js) with the Portfolio button (account value + positions history on the board, components/Portfolio.jsx), charts, tabs (Settings, Connections, Plugins, Strategies…), dialogs.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under client/src; do not explore the rest of the repository.
- It uses: CORE-SERVER (src/server.js, src/pidFile.js); UI-PLUGINS (client/src/pluginUi.js, client/src/pluginParts.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: PLUGIN-TELEGRAM, PLUGIN-EMAIL, PLUGIN-DAILY, PLUGIN-MARKETCLOSE, PLUGIN-PAPERRESET, PLUGIN-CFD, PLUGIN-ORBIT, PLUGIN-CHARTLINE, PLUGIN-CANDLES, PLUGIN-TRADEHISTORY, PLUGIN-BTHISTORY, PLUGIN-BIASSTUDY, PLUGIN-RATINGS, PLUGIN-ASSETPOS, PLUGIN-ENTRYEURO, PLUGIN-CURRENCY, PLUGIN-DOLLAR, PLUGIN-EUROCARD, PLUGIN-WALLETS, PLUGIN-ASSETNEWS, PLUGIN-PRICECOSTS, PLUGIN-DISPLAY, PLUGIN-ABOUT, PLUGIN-STOPDISPLAY, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/asset-positions/test/asset_positions.test.js src/plugins/display/test/prefs.test.js src/plugins/stop-display/test/stop_display.test.js test/asset_selection.test.js test/connection_settings.test.js test/key_ring.test.js test/ledger.test.js test/market_list_client.test.js test/market_state.test.js test/plugin_colors.test.js test/plugin_recaps.test.js test/plugin_ui.test.js test/short_stops.test.js test/signal_why.test.js test/since_text.test.js test/trade_costs.test.js test/trade_signals_ui.test.js test/trail_step.test.js test/trailing_marker.test.js test/waiting.test.js test/watch_order.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## UI-PLUGINS

```text
Work only on [UI-PLUGINS] (client/src/pluginUi.js, client/src/pluginParts.js).
What it does: Finds plugins' dashboard parts (src/plugins/*/ui/index.jsx) at build time; shows a plugin's tabs (api.tab), panels (api.panel in named places: the Portfolio chart switch, the closed-trade chart, the Open a position form, the Backtest tab's history, under each asset of the assets list, the fold-down of each asset's strategy, whole board views next to Portfolio, at the top and at the bottom of the asset view, once for the whole page (app), in the top bar (top-bar, brand before the name)) and chart tools (api.chart, switch row above the chart) only while GET /api/plugins lists it; a plugin's ui may also bring its Plugins-tab Settings form (settings), recap line (recap) and the theme colors you can change for its own parts (colors; pluginColors.js, usePluginColors.js, components/plugins/PluginColors.jsx).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under client/src/pluginUi.js, client/src/pluginParts.js; do not explore the rest of the repository.
- It uses: PLUGIN-ORBIT (src/plugins/view-orbit); PLUGIN-CHARTLINE (src/plugins/chart-line); PLUGIN-CANDLES (src/plugins/chart-candles); PLUGIN-TRADEHISTORY (src/plugins/trade-history); PLUGIN-BTHISTORY (src/plugins/backtest-history); PLUGIN-BIASSTUDY (src/plugins/bias-study); PLUGIN-RATINGS (src/plugins/asset-ratings); PLUGIN-ASSETPOS (src/plugins/asset-positions); PLUGIN-SIGNALS (src/plugins/signals); PLUGIN-ASSETNEWS (src/plugins/asset-news); PLUGIN-DISPLAY (src/plugins/display); PLUGIN-ABOUT (src/plugins/about); PLUGIN-MARKETCLOSE (src/plugins/market-close); PLUGIN-PAPERRESET (src/plugins/paper-reset); PLUGIN-CFD (src/plugins/trade-cfd); PLUGIN-STOPDISPLAY (src/plugins/stop-display); PLUGIN-ACCOUNTS (src/plugins/accounts); PLUGIN-EMAIL (src/plugins/notify-email); PLUGIN-TELEGRAM (src/plugins/notify-telegram); PLUGIN-DAILY (src/plugins/daily-summary); PLUGIN-PROFILES (src/plugins/strategy-profiles). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI, PLUGIN-ACCOUNTS, PLUGIN-PROFILES. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/plugin_ui.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-SERVER

```text
Work only on [CORE-SERVER] (src/server.js, src/pidFile.js).
What it does: Express + SSE API, starts secrets, plugins and the trader, serves the dashboard (npm start). pidFile.js: data/bot.pid for npm run stop and the busy-port message.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/server.js, src/pidFile.js; do not explore the rest of the repository.
- It uses: PM-BOOT (src/core/plugins/boot.js); CORE-TRADER (src/trader.js); CORE-SECRETS (src/secrets); CORE-MARKETS (src/markets); CORE-BACKTEST (src/backtest); CORE-CAL (src/calendar); CORE-DATADIR (src/dataDir.js); CORE-CURRENCY (src/currencies.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI, PLUGIN-ACCOUNTS, PLUGIN-BTHISTORY. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/data_dir.test.js test/pidfile.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-BOT

```text
Work only on [CORE-BOT] (src/index.js).
What it does: Runs the bot without the web server.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/index.js; do not explore the rest of the repository.
- It uses: PM-BOOT (src/core/plugins/boot.js); CORE-TRADER (src/trader.js); CORE-SETTINGS (src/settings.js). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- No test covers it yet: say so, and run the tests of anything else you change.
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-BTCLI

```text
Work only on [CORE-BTCLI] (src/backtest.js).
What it does: npm run backtest / walkforward / compare command line.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/backtest.js; do not explore the rest of the repository.
- It uses: CORE-BACKTEST (src/backtest); CORE-STRAT (src/strategy); CORE-NEWS (src/news); CORE-CAL (src/calendar); CORE-EVENTS (src/events). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- No test covers it yet: say so, and run the tests of anything else you change.
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-TRADER

```text
Work only on [CORE-TRADER] (src/trader.js).
What it does: Runs every asset: feed → strategy → behavior (auto/approve/signals) → risk → executor; add/remove assets.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/trader.js; do not explore the rest of the repository.
- It uses: CORE-FEEDS (src/feeds); CORE-QUOTES (src/quotes); CORE-STRAT (src/strategy); CORE-RISK (src/risk); CORE-EXEC (src/executor); CORE-LIVE (src/live); CORE-NEWS (src/news); CORE-CAL (src/calendar); CORE-EVENTS (src/events); CORE-CONN (src/connections.js); CORE-STATE (src/stateStore.js); CORE-HIST (src/equityHistory.js); CORE-ASSETS (src/assets.js, src/assetStore.js, src/fees.js); CORE-CURRENCY (src/currencies.js); PM-HOOKS (src/core/plugins/hooks.js); PM-HANDLE (src/core/traderHandle.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-SERVER, CORE-BOT. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/daily-summary/test/daily.test.js src/plugins/live-twin/test/live_twin.test.js src/plugins/market-close/test/market_close.test.js src/plugins/notify-email/test/email.test.js src/plugins/notify-telegram/test/move_alerts.test.js src/plugins/notify-telegram/test/telegram.test.js src/plugins/notify-telegram/test/telegram_commands.test.js src/plugins/paper-reset/test/amount.test.js src/plugins/paper-reset/test/paper_reset.test.js src/plugins/stop-display/test/stop_display.test.js src/plugins/strategy-profiles/test/routes.test.js src/plugins/trade-cfd/test/trade_cfd.test.js test/brokers_plumbing.test.js test/calendar.test.js test/connections.test.js test/currency_off.test.js test/demo.test.js test/equity_history.test.js test/exit_signal.test.js test/forex.test.js test/forex_optional.test.js test/live.test.js test/manual_open.test.js test/news.test.js test/order_cap.test.js test/paper_wallets.test.js test/position_signals.test.js test/prompts.test.js test/refactor_e2e.test.js test/refresh_assets_fees.test.js test/restore.test.js test/risk.test.js test/strategies.test.js test/strategy_setup.test.js test/symbol_strategy.test.js test/timeframe.test.js test/trader_handle.test.js test/venue_plugins.test.js test/webull.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-CONFIG

```text
Work only on [CORE-CONFIG] (src/config.js, src/loadEnv.js).
What it does: Defaults, .env and bot.config.json into one config object. loadEnv.js reads the .env file (or ENV_FILE) before anything else.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/config.js, src/loadEnv.js; do not explore the rest of the repository.
- It uses: CORE-ASSETS (src/assets.js, src/assetStore.js, src/fees.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-SETTINGS, CORE-QUOTES, PLUGIN-ACCOUNTS, PLUGIN-TAXITALY. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/currency_off.test.js test/forex_optional.test.js test/news.test.js test/saxo.test.js test/secrets.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-SETTINGS

```text
Work only on [CORE-SETTINGS] (src/settings.js).
What it does: Settings changed at runtime (behavior, leverage, risk overrides, amount per paper buy, refresh rate, plugin sections).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/settings.js; do not explore the rest of the repository.
- It uses: CORE-CONFIG (src/config.js, src/loadEnv.js); CORE-STRAT (src/strategy); CORE-CAL (src/calendar). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-BOT, CORE-ASSETS, CORE-NOTIFY, PM-BOOT, PLUGIN-TELEGRAM, PLUGIN-DAILY, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/daily-summary/test/daily.test.js src/plugins/market-close/test/market_close.test.js src/plugins/notify-email/test/email.test.js src/plugins/notify-telegram/test/move_alerts.test.js src/plugins/notify-telegram/test/telegram.test.js src/plugins/notify-telegram/test/telegram_commands.test.js src/plugins/stop-display/test/stop_display.test.js src/plugins/strategy-profiles/test/routes.test.js src/plugins/trade-cfd/test/trade_cfd.test.js test/assets.test.js test/calendar.test.js test/demo.test.js test/exit_signal.test.js test/live.test.js test/manual_open.test.js test/news.test.js test/order_cap.test.js test/paper.test.js test/position_signals.test.js test/refactor_e2e.test.js test/refresh_assets_fees.test.js test/restore.test.js test/risk.test.js test/strategies.test.js test/strategy_setup.test.js test/timeframe.test.js test/trader_handle.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-STATE

```text
Work only on [CORE-STATE] (src/stateStore.js).
What it does: Saves and restores the paper account, risk state, settings (data/state.json).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/stateStore.js; do not explore the rest of the repository.
- It uses: CORE-DATADIR (src/dataDir.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-TRADER. Check them only if you change what this box exports or answers.
- No test covers it yet: say so, and run the tests of anything else you change.
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-HIST

```text
Work only on [CORE-HIST] (src/equityHistory.js).
What it does: Long account-value history (data/state.history.json).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/equityHistory.js; do not explore the rest of the repository.
- It uses no other box.
- Used by: CORE-TRADER. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/equity_history.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-DATADIR

```text
Work only on [CORE-DATADIR] (src/dataDir.js).
What it does: The folder for every saved file (data, or DATA_DIR), dataPath(...) for the paths in it; used by the core stores and the plugins that save files (tax-italy, asset-ratings, venue-etoro, backtest-history, ai-research).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/dataDir.js; do not explore the rest of the repository.
- It uses no other box.
- Used by: CORE-SERVER, CORE-STATE, CORE-ASSETS, CORE-SECRETS, CORE-BACKTEST, PLUGIN-ACCOUNTS, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/data_dir.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-ASSETS

```text
Work only on [CORE-ASSETS] (src/assets.js, src/assetStore.js, src/fees.js).
What it does: Asset ids and parsing, per-asset parameters, saved asset list, fees.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/assets.js, src/assetStore.js, src/fees.js; do not explore the rest of the repository.
- It uses: CORE-BROKERS (src/brokers); CORE-QUOTES (src/quotes); CORE-SETTINGS (src/settings.js); CORE-STRAT (src/strategy); CORE-DATADIR (src/dataDir.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-TRADER, CORE-CONFIG, CORE-EXCH, CORE-EXEC, CORE-LIVE, PLUGIN-TELEGRAM, PLUGIN-PRICECOSTS, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/daily-summary/test/daily.test.js src/plugins/live-twin/test/live_twin.test.js src/plugins/market-close/test/market_close.test.js src/plugins/notify-email/test/email.test.js src/plugins/notify-telegram/test/move_alerts.test.js src/plugins/notify-telegram/test/telegram.test.js src/plugins/notify-telegram/test/telegram_commands.test.js src/plugins/paper-reset/test/paper_reset.test.js src/plugins/stop-display/test/stop_display.test.js src/plugins/strategy-profiles/test/routes.test.js src/plugins/trade-cfd/test/trade_cfd.test.js src/plugins/venue-etoro/test/broker.test.js src/plugins/venue-etoro/test/shorts.test.js src/plugins/venue-etoro/test/venue.test.js test/assets.test.js test/backtest_history.test.js test/brokers_plumbing.test.js test/calendar.test.js test/connections.test.js test/currency_off.test.js test/demo.test.js test/equity_history.test.js test/exit_signal.test.js test/forex.test.js test/forex_optional.test.js test/ibkr.test.js test/live.test.js test/live_paper_parity.test.js test/manual_open.test.js test/news.test.js test/order_cap.test.js test/paper_wallets.test.js test/position_signals.test.js test/quotes.test.js test/refactor_e2e.test.js test/refresh_assets_fees.test.js test/restore.test.js test/risk.test.js test/saxo.test.js test/stock_fees.test.js test/strategies.test.js test/strategy_setup.test.js test/symbol_strategy.test.js test/timeframe.test.js test/trade_signals.test.js test/trader_handle.test.js test/venue_plugins.test.js test/webull.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-FEEDS

```text
Work only on [CORE-FEEDS] (src/feeds).
What it does: Live prices: Binance WebSocket, polling feed, demo feed.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/feeds; do not explore the rest of the repository.
- It uses: CORE-EXCH (src/exchange); CORE-BROKERS (src/brokers). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-TRADER. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/demo.test.js test/refresh_floor.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-QUOTES

```text
Work only on [CORE-QUOTES] (src/quotes).
What it does: The real bid and ask of each asset, read every 20 s (desk.js, fetch.js), kept in memory (store.js): paper fills and backtests pay the spread; source.js says where prices come from (official, one exchange, broker, delayed).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/quotes; do not explore the rest of the repository.
- It uses: CORE-EXCH (src/exchange); CORE-BROKERS (src/brokers); CORE-CONN (src/connections.js); CORE-CONFIG (src/config.js, src/loadEnv.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-TRADER, CORE-ASSETS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/quotes.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-EXCH

```text
Work only on [CORE-EXCH] (src/exchange).
What it does: Candles and prices from ccxt exchanges, Alpaca stocks, OANDA forex.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/exchange; do not explore the rest of the repository.
- It uses: CORE-BROKERS (src/brokers); CORE-ASSETS (src/assets.js, src/assetStore.js, src/fees.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-FEEDS, CORE-QUOTES, CORE-BACKTEST, PLUGIN-ETORO, PLUGIN-TAXITALY, PLUGIN-TRADEHISTORY. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/alpaca_client.test.js test/brokers_plumbing.test.js test/crypto_exchange.test.js test/forex.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-STRAT

```text
Work only on [CORE-STRAT] (src/strategy).
What it does: Strategy registry, options, per-asset choices; the position-signals registry (signals.js, asked by the trader and the backtester); what opened a trade and what its signals did (tradeSignals.js, kept on the position, copied to the closing trade); loads the strategy plugins.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/strategy; do not explore the rest of the repository.
- It uses: PM-DISCOVER (src/core/plugins/discover.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-BTCLI, CORE-TRADER, CORE-SETTINGS, CORE-ASSETS, CORE-EXEC, CORE-LIVE, CORE-CAL, CORE-BACKTEST, PLUGIN-CROSSOVER, PLUGIN-BREAKOUT, PLUGIN-DIP, PLUGIN-TRENDPULLBACK, PLUGIN-SQUEEZE, PLUGIN-BIAS, PLUGIN-HOLD, PLUGIN-SIGNALS, PLUGIN-TELEGRAM, PLUGIN-BTHISTORY, PLUGIN-BIASSTUDY, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/ai-research/test/backtest.test.js src/plugins/bias-study/test/study.test.js src/plugins/strategy-bias/test/bias.test.js src/plugins/strategy-bias/test/contract.test.js src/plugins/strategy-breakout/test/contract.test.js src/plugins/strategy-crossover/test/contract.test.js src/plugins/strategy-dip/test/contract.test.js src/plugins/strategy-hold/test/contract.test.js src/plugins/strategy-hold/test/hold.test.js src/plugins/strategy-profiles/test/routes.test.js src/plugins/strategy-squeeze/test/contract.test.js src/plugins/strategy-trend-pullback/test/contract.test.js src/plugins/trade-cfd/test/trade_cfd.test.js test/backtest_direction.test.js test/exit_signal.test.js test/live.test.js test/plugins_loader.test.js test/position_signals.test.js test/signal_settings.test.js test/signal_why.test.js test/signals_registry.test.js test/strategies.test.js test/strategy_options.test.js test/strategy_when.test.js test/symbol_strategy.test.js test/trade_signals.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-EXEC

```text
Work only on [CORE-EXEC] (src/executor).
What it does: Paper account: fills, stops, take-profit, trailing (0.2% steps), shorts, fees; the second paper cash in the other main currency (wallet.js: each asset is paid from the cash of its own currency, nothing converted); the money of a currency that is switched off (currencyShelf.js); the closing trade takes openedBy / signalStats.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/executor; do not explore the rest of the repository.
- It uses: CORE-ASSETS (src/assets.js, src/assetStore.js, src/fees.js); CORE-RISK (src/risk); CORE-STRAT (src/strategy); CORE-UTILS (src/utils, src/version.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-TRADER, CORE-BACKTEST, PM-HANDLE, PLUGIN-LIVETWIN. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/paper-reset/test/paper_reset.test.js src/plugins/stop-display/test/stop_display.test.js src/plugins/view-orbit/test/orbit.test.js test/brokers_plumbing.test.js test/currency_off.test.js test/exit_signal.test.js test/live_paper_parity.test.js test/order_cap.test.js test/paper.test.js test/paper_short.test.js test/paper_wallets.test.js test/quotes.test.js test/refactor_e2e.test.js test/restore.test.js test/risk.test.js test/sell_fee.test.js test/signal_why.test.js test/stock_fees.test.js test/trade_signals.test.js test/trail_step.test.js test/trend.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-RISK

```text
Work only on [CORE-RISK] (src/risk).
What it does: Position sizing, loss limits, stop levels (stops.js).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/risk; do not explore the rest of the repository.
- It uses no other box.
- Used by: CORE-TRADER, CORE-EXEC, CORE-LIVE, CORE-BACKTEST, PLUGIN-STOPDISPLAY, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/stop-display/test/stop_display.test.js test/order_cap.test.js test/paper.test.js test/paper_wallets.test.js test/refactor_e2e.test.js test/restore.test.js test/risk.test.js test/short_stops.test.js test/trail_step.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-LIVE

```text
Work only on [CORE-LIVE] (src/live).
What it does: Real-money orders: caps, exchange stop after every buy, reconcile, per-platform switch; the sell trade takes openedBy / signalStats (display only).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/live; do not explore the rest of the repository.
- It uses: CORE-BROKERS (src/brokers); CORE-ASSETS (src/assets.js, src/assetStore.js, src/fees.js); CORE-RISK (src/risk); CORE-STRAT (src/strategy). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-TRADER. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/live-twin/test/live_twin.test.js src/plugins/venue-etoro/test/broker.test.js src/plugins/venue-etoro/test/lock.test.js src/plugins/venue-etoro/test/shorts.test.js src/plugins/venue-etoro/test/venue.test.js test/alpaca_client.test.js test/brokers_plumbing.test.js test/cfd_markets.test.js test/currency_off.test.js test/ibkr.test.js test/live.test.js test/live_paper_parity.test.js test/saxo.test.js test/secrets.test.js test/trade_signals.test.js test/webull.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-BROKERS

```text
Work only on [CORE-BROKERS] (src/brokers).
What it does: Venue interface and registry; IBKR, Saxo, Webull; FX rates; the ECB daily euro rates reader (ecb.js, used by tax-italy and entry-euro; latestRates.js = the latest rate of each currency, used by currency-portfolios and paper-wallets).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/brokers; do not explore the rest of the repository.
- It uses: CORE-SECRETS (src/secrets). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-ASSETS, CORE-FEEDS, CORE-QUOTES, CORE-EXCH, CORE-LIVE, CORE-SECRETS, CORE-MARKETS, CORE-EVENTS, PM-API, PLUGIN-ETORO, PLUGIN-PAPERRESET, PLUGIN-TAXITALY, PLUGIN-ENTRYEURO, PLUGIN-CURRENCY, PLUGIN-WALLETS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/currency-portfolios/test/currency_portfolios.test.js src/plugins/venue-etoro/test/broker.test.js src/plugins/venue-etoro/test/lock.test.js src/plugins/venue-etoro/test/shorts.test.js src/plugins/venue-etoro/test/venue.test.js test/brokers_plumbing.test.js test/currency_off.test.js test/ecb_core.test.js test/ibkr.test.js test/refresh_floor.test.js test/saxo.test.js test/venue_plugins.test.js test/webull.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-SECRETS

```text
Work only on [CORE-SECRETS] (src/secrets).
What it does: Saved keys (real-money ones behind the master password), redaction, Test connection, /api/secrets*.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/secrets; do not explore the rest of the repository.
- It uses: CORE-BROKERS (src/brokers); CORE-CONN (src/connections.js); CORE-DATADIR (src/dataDir.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-SERVER, CORE-BROKERS, PM-BOOT, PLUGIN-ETORO, PLUGIN-TELEGRAM. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/ibkr.test.js test/key_ring.test.js test/saxo.test.js test/secrets.test.js test/venue_plugins.test.js test/webull.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-CONN

```text
Work only on [CORE-CONN] (src/connections.js).
What it does: Connection status per server in plain language.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/connections.js; do not explore the rest of the repository.
- It uses no other box.
- Used by: CORE-TRADER, CORE-QUOTES, CORE-SECRETS, CORE-MARKETS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/connections.test.js test/refresh_floor.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-MARKETS

```text
Work only on [CORE-MARKETS] (src/markets).
What it does: The add dialog's market lists, cached in data/markets/.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/markets; do not explore the rest of the repository.
- It uses: CORE-BROKERS (src/brokers); CORE-CONN (src/connections.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-SERVER. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/cfd_markets.test.js test/markets.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-NEWS

```text
Work only on [CORE-NEWS] (src/news).
What it does: Optional news filter: sources, scoring (keywords or Claude), blocked buys.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/news; do not explore the rest of the repository.
- It uses no other box.
- Used by: CORE-BTCLI, CORE-TRADER, CORE-BACKTEST, PLUGIN-ASSETNEWS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/venue-etoro/test/venue.test.js test/news.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-CAL

```text
Work only on [CORE-CAL] (src/calendar).
What it does: Exchange calendars, entry rules, filter studies; slots.js = time slots in market time (hour, hour of week, trading day of month, month) for the bias strategy and study.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/calendar; do not explore the rest of the repository.
- It uses: CORE-BACKTEST (src/backtest); CORE-EVENTS (src/events); CORE-STRAT (src/strategy). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-SERVER, CORE-BTCLI, CORE-TRADER, CORE-SETTINGS, CORE-EVENTS, PLUGIN-BIAS, PLUGIN-ETORO, PLUGIN-MARKETCLOSE, PLUGIN-BIASSTUDY. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/bias-study/test/study.test.js test/calendar.test.js test/calendar_slots.test.js test/cfd_markets.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-EVENTS

```text
Work only on [CORE-EVENTS] (src/events).
What it does: Event dates from CSV/ICS files and Finnhub earnings.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/events; do not explore the rest of the repository.
- It uses: CORE-BROKERS (src/brokers); CORE-CAL (src/calendar). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-BTCLI, CORE-TRADER, CORE-CAL. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/calendar.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-BACKTEST

```text
Work only on [CORE-BACKTEST] (src/backtest).
What it does: Backtester reusing strategy, risk and executor; compare (each strategy with its own saved values, position signals included; compareInWorker(..., { names }) = only some strategies; each row's sales as closed, its signals in words as signalsUsed) and walk-forward; history.js = candle history for the comparison, the filter test and the bias study (saved copy, downloaded when stale; demo prices in demo mode).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/backtest; do not explore the rest of the repository.
- It uses: CORE-STRAT (src/strategy); CORE-EXEC (src/executor); CORE-RISK (src/risk); CORE-EXCH (src/exchange); CORE-NEWS (src/news); CORE-DATADIR (src/dataDir.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-SERVER, CORE-BTCLI, CORE-CAL, PLUGIN-BIASSTUDY, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/strategy-bias/test/bias.test.js src/plugins/strategy-hold/test/hold.test.js src/plugins/tax-italy/test/backtest_compare.test.js test/backtest.test.js test/backtest_direction.test.js test/backtest_history.test.js test/calendar.test.js test/exit_signal.test.js test/forex.test.js test/news.test.js test/position_signals.test.js test/quotes.test.js test/risk.test.js test/signal_settings.test.js test/signal_why.test.js test/strategies.test.js test/strategy_when.test.js test/trade_signals.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-NOTIFY

```text
Work only on [CORE-NOTIFY] (src/notify).
What it does: Shared alert batching, hourly cap and status for the alert plugins.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/notify; do not explore the rest of the repository.
- It uses: CORE-SETTINGS (src/settings.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: PLUGIN-TELEGRAM, PLUGIN-EMAIL. Check them only if you change what this box exports or answers.
- No test covers it yet: say so, and run the tests of anything else you change.
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-LOG

```text
Work only on [CORE-LOG] (src/logger.js).
What it does: Logging (secrets redacted).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/logger.js; do not explore the rest of the repository.
- It uses no other box.
- No other box imports it.
- Tests to run before each commit: node --test test/secrets.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-UTILS

```text
Work only on [CORE-UTILS] (src/utils, src/version.js).
What it does: Money formatting, time zones, trend, time helpers; version.js: the app version from package.json.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/utils, src/version.js; do not explore the rest of the repository.
- It uses no other box.
- Used by: CORE-EXEC, CORE-CURRENCY, PLUGIN-TELEGRAM. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/brokers_plumbing.test.js test/currency_off.test.js test/timeframe.test.js test/trend.test.js test/version.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## CORE-CURRENCY

```text
Work only on [CORE-CURRENCY] (src/currencies.js).
What it does: Which currency an asset belongs to, and what a currency switched off by its plugin (plugin.json currency) leaves out.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/currencies.js; do not explore the rest of the repository.
- It uses: CORE-UTILS (src/utils, src/version.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-SERVER, CORE-TRADER. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/currency_off.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PM-BOOT

```text
Work only on [PM-BOOT] (src/core/plugins/boot.js).
What it does: Loads plugins before the trader; plugin routes, settings sections, GET /api/plugins, config cards.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/core/plugins/boot.js; do not explore the rest of the repository.
- It uses: PM-LOADER (src/core/plugins/loader.js); CORE-SECRETS (src/secrets); CORE-SETTINGS (src/settings.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-SERVER, CORE-BOT. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/daily-summary/test/daily.test.js src/plugins/notify-email/test/email.test.js src/plugins/notify-telegram/test/move_alerts.test.js src/plugins/notify-telegram/test/telegram.test.js src/plugins/notify-telegram/test/telegram_commands.test.js src/plugins/paper-reset/test/paper_reset.test.js src/plugins/stop-display/test/stop_display.test.js test/plugin_ui.test.js test/plugins_choices.test.js test/refactor_e2e.test.js test/venue_plugins.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PM-DISCOVER

```text
Work only on [PM-DISCOVER] (src/core/plugins/discover.js).
What it does: Finds src/plugins/*/plugin.json.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/core/plugins/discover.js; do not explore the rest of the repository.
- It uses no other box.
- Used by: CORE-STRAT, PM-LOADER, PM-CHOICES. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/currency_off.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PM-LOADER

```text
Work only on [PM-LOADER] (src/core/plugins/loader.js).
What it does: Decides on/off (enabledByDefault < plugins.json < env) and calls each register(api).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/core/plugins/loader.js; do not explore the rest of the repository.
- It uses: PM-DISCOVER (src/core/plugins/discover.js); PM-CHOICES (src/core/plugins/choices.js); PM-API (src/core/pluginApi.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: PM-BOOT. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/market-close/test/market_close.test.js test/plugins_choices.test.js test/plugins_loader.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PM-CHOICES

```text
Work only on [PM-CHOICES] (src/core/plugins/choices.js).
What it does: Plugins tab list and POST /api/plugins/:name (writes plugins.json).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/core/plugins/choices.js; do not explore the rest of the repository.
- It uses: PM-DISCOVER (src/core/plugins/discover.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: PM-LOADER. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/plugins_choices.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PM-API

```text
Work only on [PM-API] (src/core/pluginApi.js).
What it does: The register(api) object: venues, strategies, notifiers, hooks, routes, settings, chat commands, dashboard tabs and chart tools.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/core/pluginApi.js; do not explore the rest of the repository.
- It uses: PM-REGISTRY (src/core/plugins/registry.js); PM-HOOKS (src/core/plugins/hooks.js); PM-BUS (src/core/bus.js); PM-HANDLE (src/core/traderHandle.js); CORE-BROKERS (src/brokers). Look up only what you need there (grep for the name), do not read them whole.
- Used by: PM-LOADER, PLUGIN-CROSSOVER, PLUGIN-BREAKOUT, PLUGIN-DIP, PLUGIN-TRENDPULLBACK, PLUGIN-SQUEEZE, PLUGIN-BIAS, PLUGIN-HOLD, PLUGIN-SIGNALS, PLUGIN-ETORO, PLUGIN-ACCOUNTS, PLUGIN-TELEGRAM, PLUGIN-EMAIL, PLUGIN-DAILY, PLUGIN-MARKETCLOSE, PLUGIN-PAPERRESET, PLUGIN-PROFILES, PLUGIN-CFD, PLUGIN-LIVETWIN, PLUGIN-TAXITALY, PLUGIN-ORBIT, PLUGIN-CHARTLINE, PLUGIN-CANDLES, PLUGIN-TRADEHISTORY, PLUGIN-BTHISTORY, PLUGIN-BIASSTUDY, PLUGIN-RATINGS, PLUGIN-ASSETPOS, PLUGIN-ENTRYEURO, PLUGIN-CURRENCY, PLUGIN-DOLLAR, PLUGIN-EUROCARD, PLUGIN-WALLETS, PLUGIN-ASSETNEWS, PLUGIN-PRICECOSTS, PLUGIN-DISPLAY, PLUGIN-ABOUT, PLUGIN-STOPDISPLAY, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/plugin_ui.test.js test/plugins_loader.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PM-REGISTRY

```text
Work only on [PM-REGISTRY] (src/core/plugins/registry.js).
What it does: What the loaded plugins added, for the server and trader.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/core/plugins/registry.js; do not explore the rest of the repository.
- It uses no other box.
- Used by: PM-API. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/live-twin/test/live_twin.test.js src/plugins/trade-cfd/test/trade_cfd.test.js test/currency_off.test.js test/exit_signal.test.js test/live.test.js test/plugin_ui.test.js test/plugins_loader.test.js test/position_signals.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PM-HOOKS

```text
Work only on [PM-HOOKS] (src/core/plugins/hooks.js).
What it does: beforeEntry vetoes (block wins, smallest scale).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/core/plugins/hooks.js; do not explore the rest of the repository.
- It uses no other box.
- Used by: CORE-TRADER, PM-API. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/plugins_loader.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PM-BUS

```text
Work only on [PM-BUS] (src/core/bus.js).
What it does: Events from the core to plugins.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/core/bus.js; do not explore the rest of the repository.
- It uses no other box.
- Used by: PM-API, PLUGIN-PROFILES, PLUGIN-BTHISTORY, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test test/plugins_loader.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PM-HANDLE

```text
Work only on [PM-HANDLE] (src/core/traderHandle.js).
What it does: What plugins may do with the trader: read-only views, paper actions, the whole strategy setup (strategySetup / applyStrategySetup, for strategy profiles), only close / panic / mode for real money; moves money between the two paper cashes.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/core/traderHandle.js; do not explore the rest of the repository.
- It uses: CORE-EXEC (src/executor). Look up only what you need there (grep for the name), do not read them whole.
- Used by: CORE-TRADER, PM-API, PLUGIN-PROFILES, PLUGIN-LIVETWIN, PLUGIN-TAXITALY, PLUGIN-ORBIT, PLUGIN-TRADEHISTORY, PLUGIN-BTHISTORY, PLUGIN-BIASSTUDY, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/daily-summary/test/daily.test.js src/plugins/notify-telegram/test/move_alerts.test.js src/plugins/notify-telegram/test/telegram_commands.test.js src/plugins/paper-reset/test/paper_reset.test.js src/plugins/stop-display/test/stop_display.test.js src/plugins/strategy-profiles/test/routes.test.js test/currency_off.test.js test/paper_wallets.test.js test/trader_handle.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-CROSSOVER

```text
Work only on [PLUGIN-CROSSOVER] (src/plugins/strategy-crossover).
What it does: Moving-average crossover strategy (group strategies).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/strategy-crossover; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-STRAT (src/strategy). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/strategy-crossover/test/contract.test.js src/plugins/strategy-crossover/test/crossover.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-BREAKOUT

```text
Work only on [PLUGIN-BREAKOUT] (src/plugins/strategy-breakout).
What it does: Breakout strategy (group strategies).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/strategy-breakout; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-STRAT (src/strategy). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/strategy-breakout/test/contract.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-DIP

```text
Work only on [PLUGIN-DIP] (src/plugins/strategy-dip).
What it does: Buy-the-dip strategy (group strategies).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/strategy-dip; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-STRAT (src/strategy). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/strategy-dip/test/contract.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-TRENDPULLBACK

```text
Work only on [PLUGIN-TRENDPULLBACK] (src/plugins/strategy-trend-pullback).
What it does: Trend pullback strategy (group strategies): slow EMA trend with slope, chop filter (efficiency ratio), entry after an RSI pullback ends; mirrored for shorts.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/strategy-trend-pullback; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-STRAT (src/strategy). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/strategy-trend-pullback/test/contract.test.js src/plugins/strategy-trend-pullback/test/trend-pullback.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-SQUEEZE

```text
Work only on [PLUGIN-SQUEEZE] (src/plugins/strategy-squeeze).
What it does: Squeeze breakout strategy (group strategies), made with oil in mind: narrow Bollinger bands, then the first close outside them with the trend; mirrored for shorts.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/strategy-squeeze; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-STRAT (src/strategy). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/strategy-squeeze/test/contract.test.js src/plugins/strategy-squeeze/test/squeeze.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-BIAS

```text
Work only on [PLUGIN-BIAS] (src/plugins/strategy-bias).
What it does: Bias window strategy (group strategies, after Andrea Unger's bias systems): in at the start slot (hour of day, weekday and hour, or trading day of the month, in market time), always out at the end slot (finalExit: no "On a sell signal" reaction) or after the longest hold; long, or short with the short plugin. Reads ctx.time / asset / openedAt / side.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/strategy-bias; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-STRAT (src/strategy); CORE-CAL (src/calendar). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/strategy-bias/test/bias.test.js src/plugins/strategy-bias/test/contract.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-HOLD

```text
Work only on [PLUGIN-HOLD] (src/plugins/strategy-hold).
What it does: Buy and hold strategy (group strategies, id hold): buys when there is no position, never sells on a signal, no options; only the stops, take-profit, risk limits or a manual close end a position, and the core re-entry rule keeps it out afterwards.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/strategy-hold; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-STRAT (src/strategy). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/strategy-hold/test/contract.test.js src/plugins/strategy-hold/test/hold.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-SIGNALS

```text
Work only on [PLUGIN-SIGNALS] (src/plugins/signals).
What it does: Position signals (group strategies): what an open position does on a sell signal, a buy signal while held, a trend turning, a sharp drop, an overbought RSI or no progress (sell / sell once fees are covered / tighten the stop / ignore); its options join every strategy, a position may set its own reactions; in the assets list the fold-down under each asset's strategy (ui/StrategyFold.jsx, place strategy-fold): each signal's reaction for that asset and its closed-trade stats (ui/foldStats.js); the **Signals** tab: one card per signal for a chosen strategy with its record and the positions it acts on (ui/SignalsTab.jsx, ui/tabCards.js).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/signals; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-STRAT (src/strategy). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/signals/test/fees_trail.test.js src/plugins/signals/test/fold_stats.test.js src/plugins/signals/test/signals.test.js src/plugins/signals/test/tab_cards.test.js src/plugins/signals/test/watches.test.js test/exit_signal.test.js test/signal_settings.test.js test/signals_registry.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-ETORO

```text
Work only on [PLUGIN-ETORO] (src/plugins/venue-etoro).
What it does: eToro venue: stocks (US; in euro on paper only), crypto, CFD markets, list, Test connection, demo checks, orders for the live desk (longs; shorts and CFDs at 1x behind LIVE_CFD, eToro's limits).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/venue-etoro; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-BROKERS (src/brokers); CORE-CAL (src/calendar); CORE-EXCH (src/exchange); CORE-SECRETS (src/secrets). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/venue-etoro/test/broker.test.js src/plugins/venue-etoro/test/eligibility.test.js src/plugins/venue-etoro/test/list.test.js src/plugins/venue-etoro/test/lock.test.js src/plugins/venue-etoro/test/shorts.test.js src/plugins/venue-etoro/test/venue.test.js test/cfd_markets.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-ACCOUNTS

```text
Work only on [PLUGIN-ACCOUNTS] (src/plugins/accounts).
What it does: User accounts with Google sign-in: npm run accounts gateway (Cloudflare Access, else its own Google sign-in google.js + signed session cookie session.js, else the normal bot; one or several public addresses, each answered on its own so the sign-in returns to the address and page it started on, addresses.js; optional HTTPS by the gateway itself, tls.js) checks who is signed in and passes each email that is not blocked (ACCOUNTS_DENY) to its own bot, made by **Register a new account** (pages.js, book.js, at most ACCOUNTS_MAX) (own port, DATA_DIR, ENV_FILE), started again when it stops; inside a bot GET /api/account, status field account and the signed-in email + Sign out in the top bar (place top-bar); the Settings tab's **Account** section (place settings-section) with **Cancel account** (gateway POST /auth/cancel: bot stopped, folder moved to accounts/cancelled/, setAside.js); **Public access (paper only)** on the Google sign-in page: a fresh bot per visit with its files in memory, deleted when the session ends (guests.js), its setup kept in the browser and loaded into the next one (place app, ui/GuestStart.jsx, ui/guestSetup.js, with the paper-reset form through the core plugin settings form); cookie policy /auth/cookies; a request to /api/ai/ with an AI key goes to the bot of the account named at the start of the key, without a sign-in (gateway.js aiAccountId, book.js byId; each bot gets ACCOUNT_ID).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/accounts; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-SERVER (src/server.js, src/pidFile.js); CORE-DATADIR (src/dataDir.js); CORE-CONFIG (src/config.js, src/loadEnv.js); UI-PLUGINS (client/src/pluginUi.js, client/src/pluginParts.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/accounts/test/access.test.js src/plugins/accounts/test/accountList.test.js src/plugins/accounts/test/addresses.test.js src/plugins/accounts/test/book.test.js src/plugins/accounts/test/bots.test.js src/plugins/accounts/test/gateway.test.js src/plugins/accounts/test/gateway_public.test.js src/plugins/accounts/test/google.test.js src/plugins/accounts/test/guest_setup.test.js src/plugins/accounts/test/guests.test.js src/plugins/accounts/test/pages.test.js src/plugins/accounts/test/proxy.test.js src/plugins/accounts/test/session.test.js src/plugins/accounts/test/setAside.test.js src/plugins/accounts/test/starterEnv.test.js src/plugins/accounts/test/tls.test.js src/plugins/accounts/test/ui.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-TELEGRAM

```text
Work only on [PLUGIN-TELEGRAM] (src/plugins/notify-telegram).
What it does: Telegram alerts, profit alerts with Close, chat commands, /reset update. Its Settings form and recap line in ui/.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/notify-telegram; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-NOTIFY (src/notify); CORE-SETTINGS (src/settings.js); CORE-STRAT (src/strategy); CORE-ASSETS (src/assets.js, src/assetStore.js, src/fees.js); CORE-SECRETS (src/secrets); CORE-UTILS (src/utils, src/version.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/notify-telegram/test/mmm.test.js src/plugins/notify-telegram/test/move_alerts.test.js src/plugins/notify-telegram/test/recap.test.js src/plugins/notify-telegram/test/reset.test.js src/plugins/notify-telegram/test/telegram.test.js src/plugins/notify-telegram/test/telegram_commands.test.js src/plugins/paper-reset/test/paper_reset.test.js src/plugins/stop-display/test/stop_display.test.js test/prompts.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-EMAIL

```text
Work only on [PLUGIN-EMAIL] (src/plugins/notify-email).
What it does: Email alerts over SMTP. Its Settings form and recap line in ui/.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/notify-email; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-NOTIFY (src/notify); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/notify-email/test/email.test.js src/plugins/notify-email/test/recap.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-DAILY

```text
Work only on [PLUGIN-DAILY] (src/plugins/daily-summary).
What it does: End-of-day summary by email and Telegram. Its Settings form and recap line in ui/.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/daily-summary; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-SETTINGS (src/settings.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/daily-summary/test/daily.test.js src/plugins/daily-summary/test/recap.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-MARKETCLOSE

```text
Work only on [PLUGIN-MARKETCLOSE] (src/plugins/market-close).
What it does: Sells paper positions before the market closes; blocks buys then. Its Settings form and recap line in ui/.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/market-close; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-CAL (src/calendar); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/market-close/test/market_close.test.js src/plugins/market-close/test/recap.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-PAPERRESET

```text
Work only on [PLUGIN-PAPERRESET] (src/plugins/paper-reset).
What it does: Reset paper statistics or start a fresh paper account; also by currency, dollars, euro or both (ui/CashReset.jsx). Its Plugins-tab dialog and recap line in ui/.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/paper-reset; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-BROKERS (src/brokers); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/paper-reset/test/amount.test.js src/plugins/paper-reset/test/cashes.test.js src/plugins/paper-reset/test/paper_reset.test.js src/plugins/paper-reset/test/recap.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-PROFILES

```text
Work only on [PLUGIN-PROFILES] (src/plugins/strategy-profiles).
What it does: Strategy profiles: named sets of every asset's strategy and the strategy options (signals included) for the same account and connections (profiles.js ProfileBook, saved key strategyProfiles); routes /api/strategy-profiles (+ /create, /switch, /rename, /delete); a switch goes through the trader handle's applyStrategySetup and keeps the old setup in the old profile; picker in the top bar (place top-bar), list in its Plugins-tab Settings dialog; bus event strategy-profile = another plugin (ai-research) reads or fills a profile that is not in use (put), never a switch.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/strategy-profiles; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); PM-HANDLE (src/core/traderHandle.js); PM-BUS (src/core/bus.js); UI-PLUGINS (client/src/pluginUi.js, client/src/pluginParts.js). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS, PLUGIN-AIRESEARCH. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/strategy-profiles/test/profiles.test.js src/plugins/strategy-profiles/test/routes.test.js src/plugins/strategy-profiles/test/text.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-CFD

```text
Work only on [PLUGIN-CFD] (src/plugins/trade-cfd).
What it does: Long and short in paper and backtests, leverage for stocks. Its Settings form and recap line in ui/.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/trade-cfd; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/trade-cfd/test/recap.test.js src/plugins/trade-cfd/test/trade_cfd.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-LIVETWIN

```text
Work only on [PLUGIN-LIVETWIN] (src/plugins/live-twin).
What it does: Paper vs real money: a paper twin of each real trade (its own paper account), compared per unit; flags a trade that differs and says why (slippage, late fill, fees, stop gap, different exit). Display only. Told about real orders by api.liveOrder.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/live-twin; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); PM-HANDLE (src/core/traderHandle.js); CORE-EXEC (src/executor). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/live-twin/test/live_twin.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-TAXITALY

```text
Work only on [PLUGIN-TAXITALY] (src/plugins/tax-italy).
What it does: Italian taxes for a resident who declares on their own (regime dichiarativo): each closed trade in its tax category, its gain in euro (ECB rates of the buy and sell days, downloaded and saved by the plugin, the nearest earlier day when none), netted per basket and year, losses carried forward 4 years (oldest first, also from earlier returns), tax at that year's rate (crypto 33% from 2026); year-end duties on what is held abroad (IVAFE, IVCA) and the quadro RW lines, from the bot's real holdings (31 December prices from the platforms' daily candles via exchange/data.js, read only) and holdings entered by hand; profit after tax (the year, each sale's share of its basket's tax, the open positions as if sold now); the strategy comparison after tax (panel under the Backtest tab's comparison); CSV export; Taxes tab with the rule and source of each figure, trades not counted and points not settled. Display only.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/tax-italy; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); PM-HANDLE (src/core/traderHandle.js); CORE-CONFIG (src/config.js, src/loadEnv.js); CORE-EXCH (src/exchange); CORE-BROKERS (src/brokers). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/tax-italy/test/after_tax.test.js src/plugins/tax-italy/test/after_tax_text.test.js src/plugins/tax-italy/test/backtest_compare.test.js src/plugins/tax-italy/test/backtest_tax.test.js src/plugins/tax-italy/test/backtest_text.test.js src/plugins/tax-italy/test/carry.test.js src/plugins/tax-italy/test/duties.test.js src/plugins/tax-italy/test/duty_text.test.js src/plugins/tax-italy/test/ecb.test.js src/plugins/tax-italy/test/export.test.js src/plugins/tax-italy/test/holdings.test.js src/plugins/tax-italy/test/lots.test.js src/plugins/tax-italy/test/prices.test.js src/plugins/tax-italy/test/rate_book.test.js src/plugins/tax-italy/test/route.test.js src/plugins/tax-italy/test/rules.test.js src/plugins/tax-italy/test/settings.test.js src/plugins/tax-italy/test/year.test.js test/ecb_core.test.js test/paper_wallets.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-ORBIT

```text
Work only on [PLUGIN-ORBIT] (src/plugins/view-orbit).
What it does: The Orbit chart of the Portfolio view (switch Account value / Orbit; Fast / Slow average orbits from the strategy's lines): positions as planets around their buy price (an amber ring while the trailing stop is on), stop / take-profit / fees-covered rings (api.panel portfolio-chart + ui/); its Settings dialog with the view's Lightning / Tail / Speed choices (ui/OrbitSettings.jsx, ui/usePrefs.js); tails of past prices from GET /api/orbit/tails (tails.js, trader handle priceHistory); the orbit preview of the chosen asset in the Open a position form (api.panel open-position); the shown asset's orbit in the chart switch (api.chart orbit).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/view-orbit; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); PM-HANDLE (src/core/traderHandle.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/view-orbit/test/averages.test.js src/plugins/view-orbit/test/fees_color.test.js src/plugins/view-orbit/test/last_signal.test.js src/plugins/view-orbit/test/orbit.test.js src/plugins/view-orbit/test/orbit_short.test.js src/plugins/view-orbit/test/prefs.test.js src/plugins/view-orbit/test/preview.test.js src/plugins/view-orbit/test/steps.test.js src/plugins/view-orbit/test/stretch_speed.test.js src/plugins/view-orbit/test/tails.test.js src/plugins/view-orbit/test/zoom.test.js test/plugin_ui.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-CHARTLINE

```text
Work only on [PLUGIN-CHARTLINE] (src/plugins/chart-line).
What it does: The line chart under the asset: price, the strategy's lines, buys and sells, stop / take-profit, RSI, where the trailing stop started (api.chart + ui/; core components/charts/TrailingMark.jsx, trailing.js).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/chart-line; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/chart-line/test/chart_line.test.js src/plugins/chart-line/test/prefs.test.js test/plugin_ui.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-CANDLES

```text
Work only on [PLUGIN-CANDLES] (src/plugins/chart-candles).
What it does: The candle chart, next to the line chart in the chart switch: red / green candles, Bollinger bands, trend channel, EMA 20 / 50, MACD (else RSI), volume, where the trailing stop started, each with an on/off button kept in the browser; price scale with auto zoom (fits the candles) and zoom / move by hand (api.chart + ui/; candle data from status.priceHistory open / high / low / volume).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/chart-candles; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/chart-candles/test/chart_candles.test.js src/plugins/chart-candles/test/zoom.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-TRADEHISTORY

```text
Work only on [PLUGIN-TRADEHISTORY] (src/plugins/trade-history).
What it does: In the Portfolio view, a click on a closed trade draws its price from a little before the open to a little after the close, with the buy and sell prices (api.panel portfolio-trade + ui/); the prices from GET /api/trade-history (history.js: the bot's memory, else the exchange read only via exchange/data.js fetchClosedCandles, else memory with a note).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/trade-history; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); PM-HANDLE (src/core/traderHandle.js); CORE-EXCH (src/exchange); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/trade-history/test/history.test.js src/plugins/trade-history/test/scale.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-BTHISTORY

```text
Work only on [PLUGIN-BTHISTORY] (src/plugins/backtest-history).
What it does: Keeps every strategy comparison of the Backtest tab (the core's backtest bus event from POST /api/compare) with its date and time and, per strategy, its result and a short text of its options (summary.js: only values changed from the defaults, plus stops and costs); store.js = data/backtest-history.json (memory only in demo), GET /api/backtest-history, POST /api/backtest-history/delete; ui/ = the table under the comparison (api.panel backtest-history, filters and order in ui/rows.js).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/backtest-history; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); PM-HANDLE (src/core/traderHandle.js); PM-BUS (src/core/bus.js); CORE-SERVER (src/server.js, src/pidFile.js); CORE-STRAT (src/strategy); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/backtest-history/test/backtest_history.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-BIASSTUDY

```text
Work only on [PLUGIN-BIASSTUDY] (src/plugins/bias-study).
What it does: The **Bias** view in the chart switch (api.chart bias + ui/) and npm run bias (cli.js): average change per hour, weekday and hour, trading day of the month or month in market time, cumulative curves of the whole history and of sub-periods, correlation and unstable slots (study.js), the best window (windows.js) and its walk-forward test on unseen data with fees, a permutation test and a verdict (walk.js, trading strategy-bias); GET /api/bias in worker.js, only while the view is open. Read only.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/bias-study; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); PM-HANDLE (src/core/traderHandle.js); CORE-BACKTEST (src/backtest); CORE-CAL (src/calendar); CORE-STRAT (src/strategy); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/bias-study/test/route.test.js src/plugins/bias-study/test/study.test.js src/plugins/bias-study/test/ui.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-RATINGS

```text
Work only on [PLUGIN-RATINGS] (src/plugins/asset-ratings).
What it does: Favorites and 0–5 stars with an optional note per asset (ratings.js RatingsStore, data/asset-ratings.json, memory only in demo); status field ratings, GET / POST /api/asset-ratings; ui/ = the rating row under each asset of the assets list (api.panel asset-rating, place in Watchlist.jsx).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/asset-ratings; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/asset-ratings/test/ratings.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-ASSETPOS

```text
Work only on [PLUGIN-ASSETPOS] (src/plugins/asset-positions).
What it does: At the bottom of the asset view, the shown asset's open position and closed trades in the core positions table (LedgerTable with asset: only that asset, no Asset filter, no Chart button), Inspect and Close as in the Portfolio view (api.panel asset-positions + ui/; ui/counts.js countsOf for the heading). Dashboard only.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/asset-positions; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/asset-positions/test/asset_positions.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-ENTRYEURO

```text
Work only on [PLUGIN-ENTRYEURO] (src/plugins/entry-euro).
What it does: In the positions table (Portfolio view and the asset's own positions), the entry value in euro (size x entry price) under each entry price: in euro already as it is; a euro paper account with the rate it used for that buy; else the ECB rate of the opening day (the nearest earlier one within 10 days). rates.js keeps the ECB rates in memory (route GET /api/entry-euro; demo = a fixed rate), ui/ = panel ledger-entry. Display only.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/entry-euro; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-BROKERS (src/brokers); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/entry-euro/test/entry_euro.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-CURRENCY

```text
Work only on [PLUGIN-CURRENCY] (src/plugins/currency-portfolios).
What it does: At the top of the Portfolio view, positions and results split by currency: a card per currency plugin (PLUGIN-DOLLAR, PLUGIN-EUROCARD, handed over by the core place portfolio-currency), the others together; each one's share of the open positions, compared in euro. Pick one, several, All or None: the positions table, the Orbit and the assets list show only those. The latest ECB rates come from core latestRates.js (route GET /api/currency-portfolios/rates; demo = a fixed rate), ui/ = panel portfolio-top (split.js pure helpers). Display only.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/currency-portfolios; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-BROKERS (src/brokers); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/currency-portfolios/test/currency_portfolios.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-DOLLAR

```text
Work only on [PLUGIN-DOLLAR] (src/plugins/currency-dollar).
What it does: The switch of dollars in the whole bot (plugin.json currency; the work is in CORE-CURRENCY, CORE-TRADER and CORE-EXEC): off = nothing in dollars is loaded, shown or traded. On: the dollar card in the Portfolio view's split (panel portfolio-currency).

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/currency-dollar; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/currency-dollar/test/currency_dollar.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-EUROCARD

```text
Work only on [PLUGIN-EUROCARD] (src/plugins/currency-euro).
What it does: The same for euro.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/currency-euro; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/currency-euro/test/currency_euro.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-WALLETS

```text
Work only on [PLUGIN-WALLETS] (src/plugins/paper-wallets).
What it does: Two paper cashes, dollars and euro: moves paper money between them at the latest ECB rate and keeps the rate up to date in the core (src/executor/wallet.js holds the cash and the rules). Routes GET /api/paper-wallets, POST /api/paper-wallets/move / close; ui/ = the cash line and dialog in the Portfolio view (panel portfolio-top) and on the Plugins tab. Paper only.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/paper-wallets; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-BROKERS (src/brokers); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/paper-wallets/test/paper_wallets_plugin.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-ASSETNEWS

```text
Work only on [PLUGIN-ASSETNEWS] (src/plugins/asset-news).
What it does: At the top of the asset view, under its header, the shown asset's latest news headlines with their score and the news filter's state (api.panel asset-top + ui/; ui/pick.js picks them out of the core GET /api/news); **Show** / **Hide** and how many headlines, kept in the browser (bot-asset-news). Dashboard only; with the news feed off it says so.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/asset-news; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src); CORE-NEWS (src/news). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/asset-news/test/pick.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-PRICECOSTS

```text
Work only on [PLUGIN-PRICECOSTS] (src/plugins/price-costs).
What it does: At the top of the asset view: buy and sell price now, the spread, the fee per order, what a round trip of the bot's next buy costs, and where the prices come from (api.panel asset-top + ui/). Display only, from the core status.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/price-costs; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-ASSETS (src/assets.js, src/assetStore.js, src/fees.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/price-costs/test/price_costs.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-DISPLAY

```text
Work only on [PLUGIN-DISPLAY] (src/plugins/display).
What it does: How the dashboard looks in this browser: text size (zoom on #root), compact rows (class display--compact), number format and clock (core client/src/format.js setDisplayFormat), kept in the browser (bot-display; ui/prefs.js). Its part in place app (ui/ApplyDisplay.jsx, mounted once by App.jsx) applies them; the defaults change nothing. Dashboard only.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/display; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/display/test/prefs.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-ABOUT

```text
Work only on [PLUGIN-ABOUT] (src/plugins/about).
What it does: MItch's logo before the dashboard's name (place brand) and as the browser tab's icon; a click opens the About panel (version, paper or real money, running since, license, project page). Dashboard only.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/about; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/about/test/about.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-STOPDISPLAY

```text
Work only on [PLUGIN-STOPDISPLAY] (src/plugins/stop-display).
What it does: Shows the stop the bot really sells at (chart, table, Telegram). Its Settings form and recap line in ui/.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/stop-display; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); CORE-RISK (src/risk); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- Used by: UI-PLUGINS. Check them only if you change what this box exports or answers.
- Tests to run before each commit: node --test src/plugins/stop-display/test/recap.test.js src/plugins/stop-display/test/stop_display.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```

## PLUGIN-AIRESEARCH

```text
Work only on [PLUGIN-AIRESEARCH] (src/plugins/ai-research).
What it does: Lets an AI read this account, backtest strategy values and fill its own strategy profile "AI tests" (profile.js, through the bus event strategy-profile to strategy-profiles; never the profile in use, never a switch or an order): routes /api/ai/ with Authorization: Bearer <AI key> (keys.js: made in its Plugins-tab Settings dialog, shown once, saved as a hash in data/ai-research.json; auth.js: wrong-key and request limits per caller); account.js (mode, settings, each asset's strategy with its option and signal values, stops and costs, positions, paper stats; strategy catalog; closed trades), backtest.js (the core comparison on chosen strategies with values to try, as jobs that answer within 25 s); outside the bot npm run ai-research (cli.js, research.js, llm.js: Gemini proposes values round after round, botClient.js tests them) and npm run ai-mcp (mcp.js, an MCP server over stdio for Antigravity CLI / Gemini CLI / Claude Desktop). Inside the accounts gateway a key starts with the account's folder name (ACCOUNT_ID), so the gateway passes it to that account's bot. Guide docs/ai-research.md.

Task: <write the change here>

Keep the job small and cheap:
- Follow the rules at the top of CLAUDE.md. Read only the files under src/plugins/ai-research; do not explore the rest of the repository.
- It uses: PM-API (src/core/pluginApi.js); PM-HANDLE (src/core/traderHandle.js); PM-BUS (src/core/bus.js); PLUGIN-PROFILES (src/plugins/strategy-profiles); CORE-BACKTEST (src/backtest); CORE-STRAT (src/strategy); CORE-SETTINGS (src/settings.js); CORE-ASSETS (src/assets.js, src/assetStore.js, src/fees.js); CORE-DATADIR (src/dataDir.js); CORE-RISK (src/risk); UI (client/src). Look up only what you need there (grep for the name), do not read them whole.
- No other box imports it.
- Tests to run before each commit: node --test src/plugins/ai-research/test/account.test.js src/plugins/ai-research/test/backtest.test.js src/plugins/ai-research/test/keys_auth.test.js src/plugins/ai-research/test/llm.test.js src/plugins/ai-research/test/mcp.test.js src/plugins/ai-research/test/profile.test.js src/plugins/ai-research/test/research.test.js src/plugins/ai-research/test/routes.test.js src/plugins/ai-research/test/ui_text.test.js
  plus any other test that imports a file you change (grep). Not the whole suite.
- If the task needs another box, name it and say why before changing it.
- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.
```
