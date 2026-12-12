# Architecture

How the bot is put together: the core, the plugin manager that loads extra features, and the plugins themselves.
The core never imports a plugin; plugins are found in `src/plugins/*/plugin.json`, switched on or off in `plugins.json`
(or `PLUGINS_ENABLED` / `PLUGINS_DISABLED`), and talk to the core only through the `register(api)` object.

Every box carries its ID in brackets. The table under the diagram uses the same IDs and links to each folder or file.
In viewers that allow Mermaid links (VS Code, mermaid.live) a click on a box opens its code on GitHub; GitHub's own
renderer turns Mermaid clicks off, so use the table's links there.

```mermaid
flowchart TD
  %% ───────────── entry points and dashboard ─────────────
  subgraph ENTRY["Entry points"]
    CLIENT["[UI] React dashboard"]
    PLUGUI["[UI-PLUGINS] Plugin dashboard parts"]
    SERVER["[CORE-SERVER] Server + API"]
    BOT["[CORE-BOT] Headless bot"]
    BTCLI["[CORE-BTCLI] Backtest CLI"]
  end

  %% ───────────── core ─────────────
  subgraph CORE["Core"]
    TRADER["[CORE-TRADER] Trader"]
    CONFIG["[CORE-CONFIG] Config"]
    SETTINGS["[CORE-SETTINGS] Runtime settings"]
    STATE["[CORE-STATE] Saved state"]
    HIST["[CORE-HIST] Equity history"]
    ASSETS["[CORE-ASSETS] Assets and fees"]
    FEEDS["[CORE-FEEDS] Price feeds"]
    EXCH["[CORE-EXCH] Market data"]
    STRAT["[CORE-STRAT] Strategy runner"]
    EXEC["[CORE-EXEC] Paper executor"]
    RISK["[CORE-RISK] Risk manager"]
    LIVE["[CORE-LIVE] Live desk"]
    BROKERS["[CORE-BROKERS] Broker venues"]
    SECRETS["[CORE-SECRETS] Secrets store"]
    CONN["[CORE-CONN] Connection status"]
    MARKETS["[CORE-MARKETS] Market lists"]
    NEWS["[CORE-NEWS] News filter"]
    CAL["[CORE-CAL] Calendar rules"]
    EVENTS["[CORE-EVENTS] Event dates"]
    BACKTEST["[CORE-BACKTEST] Backtester"]
    NOTIFY["[CORE-NOTIFY] Alert base"]
    LOG["[CORE-LOG] Logger"]
    UTILS["[CORE-UTILS] Helpers"]
  end

  %% ───────────── plugin manager ─────────────
  subgraph PM["Plugin manager"]
    BOOT["[PM-BOOT] Boot"]
    DISCOVER["[PM-DISCOVER] Discover"]
    LOADER["[PM-LOADER] Loader"]
    CHOICES["[PM-CHOICES] On/off choices"]
    PAPI["[PM-API] Plugin API"]
    PREG["[PM-REGISTRY] Plugin registry"]
    HOOKS["[PM-HOOKS] Entry hooks"]
    BUS["[PM-BUS] Event bus"]
    THANDLE["[PM-HANDLE] Trader handle"]
  end

  %% ───────────── plugins, by Plugins-tab group ─────────────
  subgraph PLUGINS["Plugins (src/plugins)"]
    subgraph G_STRAT["Strategies"]
      P_CROSS["[PLUGIN-CROSSOVER] Crossover"]
      P_BREAK["[PLUGIN-BREAKOUT] Breakout"]
      P_DIP["[PLUGIN-DIP] Buy dips"]
      P_TPULL["[PLUGIN-TRENDPULLBACK] Trend pullback"]
      P_SQUEEZE["[PLUGIN-SQUEEZE] Squeeze breakout"]
    end
    subgraph G_CONN["Connections"]
      P_ETORO["[PLUGIN-ETORO] eToro venue"]
    end
    subgraph G_ALERT["Alerts"]
      P_TG["[PLUGIN-TELEGRAM] Telegram"]
      P_MAIL["[PLUGIN-EMAIL] Email"]
      P_DAILY["[PLUGIN-DAILY] Daily summary"]
    end
    subgraph G_TRADE["Trading"]
      P_CLOSE["[PLUGIN-MARKETCLOSE] Market close"]
      P_RESET["[PLUGIN-PAPERRESET] Paper reset"]
      P_CFD["[PLUGIN-CFD] Long and short"]
      P_TWIN["[PLUGIN-LIVETWIN] Paper vs real money"]
    end
    subgraph G_DISP["Display"]
      P_STOP["[PLUGIN-STOPDISPLAY] Stop display"]
      P_ORBIT["[PLUGIN-ORBIT] Orbit view"]
      P_CHART["[PLUGIN-CHARTLINE] Line chart"]
      P_CANDLE["[PLUGIN-CANDLES] Candles chart"]
      P_THIST["[PLUGIN-TRADEHISTORY] Trade history chart"]
    end
  end

  %% ───────────── how they connect ─────────────
  CLIENT -->|"HTTP + SSE"| SERVER
  CLIENT --> PLUGUI
  PLUGUI -->|"ui/index.jsx"| P_ORBIT
  PLUGUI -->|"ui/index.jsx"| P_CHART
  PLUGUI -->|"ui/index.jsx"| P_CANDLE
  PLUGUI -->|"ui/index.jsx"| P_THIST
  SERVER --> BOOT
  BOT --> BOOT
  BTCLI --> BACKTEST
  SERVER --> TRADER
  BOT --> TRADER
  SERVER --> SECRETS
  SERVER --> MARKETS

  BOOT --> LOADER
  LOADER --> DISCOVER
  LOADER --> CHOICES
  LOADER --> PAPI
  PAPI --> PREG
  PAPI --> HOOKS
  PAPI --> BUS
  PAPI --> THANDLE
  PLUGINS -->|"register(api)"| PAPI

  TRADER --> FEEDS
  FEEDS --> EXCH
  EXCH --> BROKERS
  TRADER --> STRAT
  TRADER --> RISK
  TRADER --> EXEC
  TRADER --> LIVE
  LIVE --> BROKERS
  TRADER --> NEWS
  TRADER --> CAL
  TRADER --> EVENTS
  TRADER --> CONN
  TRADER --> STATE
  TRADER --> HIST
  TRADER --> ASSETS
  TRADER -->|"beforeEntry"| HOOKS
  TRADER --> THANDLE
  BACKTEST --> STRAT
  BACKTEST --> EXEC
  BACKTEST --> RISK
  BROKERS --> SECRETS
  SECRETS --> CONFIG
  SETTINGS --> CONFIG
  MARKETS --> BROKERS

  G_STRAT --> STRAT
  P_ETORO --> BROKERS
  P_ETORO --> CAL
  P_TG --> NOTIFY
  P_MAIL --> NOTIFY
  P_CLOSE --> CAL
  P_STOP --> RISK
  P_TWIN --> EXEC
  TRADER -->|"liveOrder"| P_TWIN
  P_THIST --> EXCH

  %% ───────────── links to the code ─────────────
  click CLIENT "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/client/src"
  click PLUGUI "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/client/src/pluginUi.js"
  click SERVER "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/server.js"
  click BOT "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/index.js"
  click BTCLI "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/backtest.js"
  click TRADER "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/trader.js"
  click CONFIG "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/config.js"
  click SETTINGS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/settings.js"
  click STATE "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/stateStore.js"
  click HIST "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/equityHistory.js"
  click ASSETS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/assets.js"
  click FEEDS "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/feeds"
  click EXCH "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/exchange"
  click STRAT "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/strategy"
  click EXEC "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/executor"
  click RISK "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/risk"
  click LIVE "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/live"
  click BROKERS "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/brokers"
  click SECRETS "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/secrets"
  click CONN "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/connections.js"
  click MARKETS "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/markets"
  click NEWS "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/news"
  click CAL "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/calendar"
  click EVENTS "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/events"
  click BACKTEST "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/backtest"
  click NOTIFY "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/notify"
  click LOG "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/logger.js"
  click UTILS "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/utils"
  click BOOT "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/core/plugins/boot.js"
  click DISCOVER "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/core/plugins/discover.js"
  click LOADER "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/core/plugins/loader.js"
  click CHOICES "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/core/plugins/choices.js"
  click PAPI "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/core/pluginApi.js"
  click PREG "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/core/plugins/registry.js"
  click HOOKS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/core/plugins/hooks.js"
  click BUS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/core/bus.js"
  click THANDLE "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/src/core/traderHandle.js"
  click P_CROSS "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/strategy-crossover"
  click P_BREAK "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/strategy-breakout"
  click P_DIP "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/strategy-dip"
  click P_TPULL "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/strategy-trend-pullback"
  click P_SQUEEZE "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/strategy-squeeze"
  click P_ETORO "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/venue-etoro"
  click P_TG "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/notify-telegram"
  click P_MAIL "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/notify-email"
  click P_DAILY "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/daily-summary"
  click P_CLOSE "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/market-close"
  click P_RESET "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/paper-reset"
  click P_CFD "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/trade-cfd"
  click P_TWIN "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/live-twin"
  click P_STOP "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/stop-display"
  click P_ORBIT "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/view-orbit"
  click P_CHART "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/chart-line"
  click P_CANDLE "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/chart-candles"
  click P_THIST "https://github.com/MItchPisa76/crypto-stock-bot/tree/main/src/plugins/trade-history"
```

## Reference

Dependencies list the other boxes a box imports from (or, for the dashboard, calls over HTTP); `LOG`, `CONFIG` and
`UTILS` are left out where they are the only extra.

### Entry points and dashboard

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| `[UI]` | [client/src](client/src) | React 18 + Vite dashboard: the asset list with the Portfolio button (account value + positions history on the board, `components/Portfolio.jsx`), charts, tabs (Settings, Connections, Plugins, Strategies…), dialogs. | CORE-SERVER (HTTP + SSE), UI-PLUGINS |
| `[UI-PLUGINS]` | [client/src/pluginUi.js](client/src/pluginUi.js), [client/src/pluginParts.js](client/src/pluginParts.js) | Finds plugins' dashboard parts (`src/plugins/*/ui/index.jsx`) at build time; shows a plugin's tabs (`api.tab`), panels (`api.panel` in named places: the Portfolio chart switch, the closed-trade chart, the Open a position form) and chart tools (`api.chart`, switch row above the chart) only while `GET /api/plugins` lists it; a plugin's `ui` may also bring its Plugins-tab Settings form (`settings`), recap line (`recap`) and the theme colors you can change for its own parts (`colors`; `pluginColors.js`, `usePluginColors.js`, `components/plugins/PluginColors.jsx`). | PLUGIN-ORBIT, PLUGIN-CHARTLINE, PLUGIN-CANDLES, PLUGIN-TRADEHISTORY (and any plugin with `ui/`) |
| `[CORE-SERVER]` | [src/server.js](src/server.js) | Express + SSE API, starts secrets, plugins and the trader, serves the dashboard (`npm start`). | PM-BOOT, CORE-TRADER, CORE-SECRETS, CORE-MARKETS, CORE-BACKTEST, CORE-CAL |
| `[CORE-BOT]` | [src/index.js](src/index.js) | Runs the bot without the web server. | PM-BOOT, CORE-TRADER, CORE-SETTINGS |
| `[CORE-BTCLI]` | [src/backtest.js](src/backtest.js) | `npm run backtest` / `walkforward` / `compare` command line. | CORE-BACKTEST, CORE-STRAT, CORE-NEWS, CORE-CAL, CORE-EVENTS |

### Core

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| `[CORE-TRADER]` | [src/trader.js](src/trader.js) | Runs every asset: feed → strategy → behavior (auto/approve/signals) → risk → executor; add/remove assets. | CORE-FEEDS, CORE-STRAT, CORE-RISK, CORE-EXEC, CORE-LIVE, CORE-NEWS, CORE-CAL, CORE-EVENTS, CORE-CONN, CORE-STATE, CORE-HIST, CORE-ASSETS, PM-HOOKS, PM-HANDLE |
| `[CORE-CONFIG]` | [src/config.js](src/config.js) | Defaults, `.env` and `bot.config.json` into one config object. | CORE-ASSETS (asset store) |
| `[CORE-SETTINGS]` | [src/settings.js](src/settings.js) | Settings changed at runtime (behavior, leverage, risk overrides, refresh rate, plugin sections). | CORE-CONFIG, CORE-STRAT, CORE-CAL |
| `[CORE-STATE]` | [src/stateStore.js](src/stateStore.js) | Saves and restores the paper account, risk state, settings (`data/state.json`). | — |
| `[CORE-HIST]` | [src/equityHistory.js](src/equityHistory.js) | Long account-value history (`data/state.history.json`). | — |
| `[CORE-ASSETS]` | [src/assets.js](src/assets.js), [src/assetStore.js](src/assetStore.js), [src/fees.js](src/fees.js) | Asset ids and parsing, per-asset parameters, saved asset list, fees. | CORE-BROKERS, CORE-SETTINGS, CORE-STRAT |
| `[CORE-FEEDS]` | [src/feeds](src/feeds) | Live prices: Binance WebSocket, polling feed, demo feed. | CORE-EXCH, CORE-BROKERS |
| `[CORE-EXCH]` | [src/exchange](src/exchange) | Candles and prices from ccxt exchanges, Alpaca stocks, OANDA forex. | CORE-BROKERS, CORE-ASSETS (fees) |
| `[CORE-STRAT]` | [src/strategy](src/strategy) | Strategy registry, options, per-asset choices; loads the strategy plugins. | PM-DISCOVER |
| `[CORE-EXEC]` | [src/executor](src/executor) | Paper account: fills, stops, take-profit, trailing, shorts, fees. | CORE-ASSETS (fees) |
| `[CORE-RISK]` | [src/risk](src/risk) | Position sizing, loss limits, stop levels (`stops.js`). | — |
| `[CORE-LIVE]` | [src/live](src/live) | Real-money orders: caps, exchange stop after every buy, reconcile, per-platform switch. | CORE-BROKERS, CORE-ASSETS (fees) |
| `[CORE-BROKERS]` | [src/brokers](src/brokers) | Venue interface and registry; IBKR, Saxo, Webull; FX rates. | CORE-SECRETS |
| `[CORE-SECRETS]` | [src/secrets](src/secrets) | Saved keys (real-money ones behind the master password), redaction, Test connection, `/api/secrets*`. | CORE-BROKERS, CORE-CONN |
| `[CORE-CONN]` | [src/connections.js](src/connections.js) | Connection status per server in plain language. | — |
| `[CORE-MARKETS]` | [src/markets](src/markets) | The add dialog's market lists, cached in `data/markets/`. | CORE-BROKERS, CORE-CONN |
| `[CORE-NEWS]` | [src/news](src/news) | Optional news filter: sources, scoring (keywords or Claude), blocked buys. | — |
| `[CORE-CAL]` | [src/calendar](src/calendar) | Exchange calendars, entry rules, filter studies. | CORE-BACKTEST, CORE-EVENTS, CORE-STRAT |
| `[CORE-EVENTS]` | [src/events](src/events) | Event dates from CSV/ICS files and Finnhub earnings. | CORE-BROKERS, CORE-CAL |
| `[CORE-BACKTEST]` | [src/backtest](src/backtest) | Backtester reusing strategy, risk and executor; compare and walk-forward. | CORE-STRAT, CORE-EXEC, CORE-RISK, CORE-EXCH, CORE-NEWS |
| `[CORE-NOTIFY]` | [src/notify](src/notify) | Shared alert batching, hourly cap and status for the alert plugins. | CORE-SETTINGS |
| `[CORE-LOG]` | [src/logger.js](src/logger.js) | Logging (secrets redacted). | — |
| `[CORE-UTILS]` | [src/utils](src/utils) | Money formatting, time zones, trend, time helpers. | — |

### Plugin manager

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| `[PM-BOOT]` | [src/core/plugins/boot.js](src/core/plugins/boot.js) | Loads plugins before the trader; plugin routes, settings sections, `GET /api/plugins`, config cards. | PM-LOADER, CORE-SECRETS, CORE-SETTINGS |
| `[PM-DISCOVER]` | [src/core/plugins/discover.js](src/core/plugins/discover.js) | Finds `src/plugins/*/plugin.json`. | — |
| `[PM-LOADER]` | [src/core/plugins/loader.js](src/core/plugins/loader.js) | Decides on/off (`enabledByDefault` < `plugins.json` < env) and calls each `register(api)`. | PM-DISCOVER, PM-CHOICES, PM-API |
| `[PM-CHOICES]` | [src/core/plugins/choices.js](src/core/plugins/choices.js) | Plugins tab list and `POST /api/plugins/:name` (writes `plugins.json`). | PM-DISCOVER |
| `[PM-API]` | [src/core/pluginApi.js](src/core/pluginApi.js) | The `register(api)` object: venues, strategies, notifiers, hooks, routes, settings, chat commands, dashboard tabs and chart tools. | PM-REGISTRY, PM-HOOKS, PM-BUS, PM-HANDLE, CORE-BROKERS |
| `[PM-REGISTRY]` | [src/core/plugins/registry.js](src/core/plugins/registry.js) | What the loaded plugins added, for the server and trader. | — |
| `[PM-HOOKS]` | [src/core/plugins/hooks.js](src/core/plugins/hooks.js) | `beforeEntry` vetoes (block wins, smallest scale). | — |
| `[PM-BUS]` | [src/core/bus.js](src/core/bus.js) | Events from the core to plugins. | — |
| `[PM-HANDLE]` | [src/core/traderHandle.js](src/core/traderHandle.js) | What plugins may do with the trader: read-only views, paper actions, only close / panic / mode for real money. | — |

### Plugins

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| `[PLUGIN-CROSSOVER]` | [src/plugins/strategy-crossover](src/plugins/strategy-crossover) | Moving-average crossover strategy (group strategies). | PM-API, CORE-STRAT |
| `[PLUGIN-BREAKOUT]` | [src/plugins/strategy-breakout](src/plugins/strategy-breakout) | Breakout strategy (group strategies). | PM-API, CORE-STRAT |
| `[PLUGIN-DIP]` | [src/plugins/strategy-dip](src/plugins/strategy-dip) | Buy-the-dip strategy (group strategies). | PM-API, CORE-STRAT |
| `[PLUGIN-TRENDPULLBACK]` | [src/plugins/strategy-trend-pullback](src/plugins/strategy-trend-pullback) | Trend pullback strategy (group strategies): slow EMA trend with slope, chop filter (efficiency ratio), entry after an RSI pullback ends; mirrored for shorts. | PM-API, CORE-STRAT |
| `[PLUGIN-SQUEEZE]` | [src/plugins/strategy-squeeze](src/plugins/strategy-squeeze) | Squeeze breakout strategy (group strategies), made with oil in mind: narrow Bollinger bands, then the first close outside them with the trend; mirrored for shorts. | PM-API, CORE-STRAT |
| `[PLUGIN-ETORO]` | [src/plugins/venue-etoro](src/plugins/venue-etoro) | eToro venue: stocks, crypto, CFD markets, list, Test connection, demo checks, orders for the live desk. | PM-API, CORE-BROKERS, CORE-CAL, CORE-EXCH, CORE-SECRETS |
| `[PLUGIN-TELEGRAM]` | [src/plugins/notify-telegram](src/plugins/notify-telegram) | Telegram alerts, profit alerts with Close, chat commands, `/reset` update. | PM-API, CORE-NOTIFY, CORE-SETTINGS, CORE-STRAT, CORE-ASSETS, CORE-SECRETS |
| `[PLUGIN-EMAIL]` | [src/plugins/notify-email](src/plugins/notify-email) | Email alerts over SMTP. | PM-API, CORE-NOTIFY |
| `[PLUGIN-DAILY]` | [src/plugins/daily-summary](src/plugins/daily-summary) | End-of-day summary by email and Telegram. | PM-API, CORE-SETTINGS |
| `[PLUGIN-MARKETCLOSE]` | [src/plugins/market-close](src/plugins/market-close) | Sells paper positions before the market closes; blocks buys then. | PM-API, CORE-CAL |
| `[PLUGIN-PAPERRESET]` | [src/plugins/paper-reset](src/plugins/paper-reset) | Reset paper statistics or start a fresh paper account. | PM-API |
| `[PLUGIN-CFD]` | [src/plugins/trade-cfd](src/plugins/trade-cfd) | Long and short in paper and backtests, leverage for stocks. | PM-API |
| `[PLUGIN-LIVETWIN]` | [src/plugins/live-twin](src/plugins/live-twin) | Paper vs real money: a paper twin of each real trade (its own paper account), compared per unit; flags a trade that differs and says why (slippage, late fill, fees, stop gap, different exit). Display only. Told about real orders by `api.liveOrder`. | PM-API, PM-HANDLE, CORE-EXEC |
| `[PLUGIN-ORBIT]` | [src/plugins/view-orbit](src/plugins/view-orbit) | The Orbit chart of the Portfolio view (switch Account value / Orbit; Fast / Slow average orbits from the strategy's lines): positions as planets around their buy price, stop / take-profit / fees-covered rings (`api.panel` `portfolio-chart` + `ui/`); its Settings dialog with the view's Lightning / Tail / Speed choices (`ui/OrbitSettings.jsx`, `ui/usePrefs.js`); tails of past prices from `GET /api/orbit/tails` (`tails.js`, trader handle `priceHistory`); the orbit preview of the chosen asset in the Open a position form (`api.panel` `open-position`); the shown asset's orbit in the chart switch (`api.chart` `orbit`). | PM-API, PM-HANDLE, UI (helpers in `client/src`) |
| `[PLUGIN-CHARTLINE]` | [src/plugins/chart-line](src/plugins/chart-line) | The line chart under the asset: price, the strategy's lines, buys and sells, stop / take-profit, RSI (`api.chart` + `ui/`). | PM-API, UI (helpers in `client/src`) |
| `[PLUGIN-CANDLES]` | [src/plugins/chart-candles](src/plugins/chart-candles) | The candle chart, next to the line chart in the chart switch: red / green candles, Bollinger bands, trend channel, EMA 20 / 50, MACD (else RSI), volume, each with an on/off button kept in the browser; price scale with auto zoom (fits the candles) and zoom / move by hand (`api.chart` + `ui/`; candle data from `status.priceHistory` open / high / low / volume). | PM-API, UI (helpers in `client/src`) |
| `[PLUGIN-TRADEHISTORY]` | [src/plugins/trade-history](src/plugins/trade-history) | In the Portfolio view, a click on a closed trade draws its price from a little before the open to a little after the close, with the buy and sell prices (`api.panel` `portfolio-trade` + `ui/`); the prices from `GET /api/trade-history` (`history.js`: the bot's memory, else the exchange read only via `exchange/data.js` `fetchClosedCandles`, else memory with a note). | PM-API, PM-HANDLE, CORE-EXCH, UI (helpers in `client/src`) |
| `[PLUGIN-STOPDISPLAY]` | [src/plugins/stop-display](src/plugins/stop-display) | Shows the stop the bot really sells at (chart, table, Telegram). | PM-API, CORE-RISK |

## Keeping this file true

When a plugin or core module is added, removed, renamed or moved, update in the same commit: its box, its `click`
line, its edges and its table row (see `CLAUDE.md`, rule 8).
