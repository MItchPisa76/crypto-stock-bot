# Architecture

How the bot is put together: the core, the plugin manager that loads extra features, and the plugins themselves.
The core never imports a plugin; plugins are found in `src/plugins/*/plugin.json`, switched on or off in `plugins.json`
(or `PLUGINS_ENABLED` / `PLUGINS_DISABLED`), and talk to the core only through the `register(api)` object.

Every box carries its ID in brackets. The table under the diagram uses the same IDs and links to each folder or file.
**Prompts:** a click on a box (in viewers that allow Mermaid links: VS Code, mermaid.live) or on an ID in the table
opens that box's ready-to-paste prompt for Claude in [docs/prompts.md](docs/prompts.md): the only files to read, its
neighbours and the tests to run, so a change costs less reading. GitHub's own renderer turns Mermaid clicks off, so use
the table's IDs there. The Path column links to the code. After changing this file, run `npm run prompts`.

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
    DATADIR["[CORE-DATADIR] Data folder"]
    ASSETS["[CORE-ASSETS] Assets and fees"]
    FEEDS["[CORE-FEEDS] Price feeds"]
    QUOTES["[CORE-QUOTES] Bid and ask"]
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
    CURRENCY["[CORE-CURRENCY] Currencies on/off"]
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
      P_BIAS["[PLUGIN-BIAS] Bias window"]
      P_HOLD["[PLUGIN-HOLD] Buy and hold"]
      P_SIGNALS["[PLUGIN-SIGNALS] Position signals"]
    end
    subgraph G_CONN["Connections"]
      P_ETORO["[PLUGIN-ETORO] eToro venue"]
      P_ACCOUNTS["[PLUGIN-ACCOUNTS] Accounts and sign-in"]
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
      P_TAX["[PLUGIN-TAXITALY] Italian taxes"]
      P_PROFILES["[PLUGIN-PROFILES] Strategy profiles"]
      P_AIRES["[PLUGIN-AIRESEARCH] AI research"]
    end
    subgraph G_DISP["Display"]
      P_STOP["[PLUGIN-STOPDISPLAY] Stop display"]
      P_ORBIT["[PLUGIN-ORBIT] Orbit view"]
      P_CHART["[PLUGIN-CHARTLINE] Line chart"]
      P_CANDLE["[PLUGIN-CANDLES] Candles chart"]
      P_THIST["[PLUGIN-TRADEHISTORY] Trade history chart"]
      P_BTHIST["[PLUGIN-BTHISTORY] Backtest history"]
      P_BSTUDY["[PLUGIN-BIASSTUDY] Bias study"]
      P_RATE["[PLUGIN-RATINGS] Asset ratings"]
      P_APOS["[PLUGIN-ASSETPOS] Asset positions"]
      P_EURO["[PLUGIN-ENTRYEURO] Entry in euro"]
      P_CCY["[PLUGIN-CURRENCY] Portfolio by currency"]
      P_USD["[PLUGIN-DOLLAR] Dollars on/off"]
      P_EUR["[PLUGIN-EUROCARD] Euro on/off"]
      P_WALLET["[PLUGIN-WALLETS] Paper cash in dollars and euro"]
      P_ANEWS["[PLUGIN-ASSETNEWS] Asset news"]
      P_COSTS["[PLUGIN-PRICECOSTS] Prices and costs"]
      P_DISPLAY["[PLUGIN-DISPLAY] Display"]
      P_ABOUT["[PLUGIN-ABOUT] About"]
    end
  end

  %% ───────────── how they connect ─────────────
  CLIENT -->|"HTTP + SSE"| SERVER
  CLIENT --> PLUGUI
  PLUGUI -->|"ui/index.jsx"| G_DISP
  PLUGUI -->|"ui/index.jsx"| G_TRADE
  PLUGUI -->|"ui/index.jsx"| G_CONN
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
  TRADER --> QUOTES
  QUOTES --> EXCH
  FEEDS --> EXCH
  EXCH --> BROKERS
  TRADER --> STRAT
  TRADER --> RISK
  TRADER --> EXEC
  TRADER --> LIVE
  LIVE --> BROKERS
  LIVE --> RISK
  EXEC --> RISK
  EXEC -->|"tradeSignals"| STRAT
  LIVE -->|"tradeSignals"| STRAT
  TRADER --> NEWS
  TRADER --> CAL
  TRADER --> EVENTS
  TRADER --> CONN
  TRADER --> STATE
  TRADER --> HIST
  TRADER --> ASSETS
  TRADER --> CURRENCY
  SERVER --> CURRENCY
  CURRENCY --> UTILS
  TRADER -->|"beforeEntry"| HOOKS
  TRADER --> THANDLE
  THANDLE -->|"wallet"| EXEC
  BACKTEST --> STRAT
  BACKTEST --> EXEC
  BACKTEST --> RISK
  BROKERS --> SECRETS
  SECRETS --> CONFIG
  SETTINGS --> CONFIG
  MARKETS --> BROKERS
  STATE --> DATADIR
  ASSETS --> DATADIR
  SECRETS --> DATADIR
  SERVER --> DATADIR
  BACKTEST --> DATADIR

  G_STRAT --> STRAT
  P_ETORO --> BROKERS
  P_ETORO --> CAL
  P_ACCOUNTS -->|"one bot per account"| SERVER
  P_ACCOUNTS -->|"paper-reset form (public access)"| PLUGUI
  P_TG --> NOTIFY
  P_MAIL --> NOTIFY
  P_CLOSE --> CAL
  P_STOP --> RISK
  P_TWIN --> EXEC
  TRADER -->|"liveOrder"| P_TWIN
  P_THIST --> EXCH
  P_BSTUDY --> BACKTEST
  P_BSTUDY --> CAL
  P_BSTUDY --> STRAT
  P_BSTUDY --> THANDLE
  SERVER -->|"backtest event"| P_BTHIST
  P_BTHIST --> STRAT
  CLIENT -->|"asset-rating panel"| P_RATE
  CLIENT -->|"asset-positions panel"| P_APOS
  CLIENT -->|"ledger-entry panel"| P_EURO
  P_EURO -->|"ECB rates"| BROKERS
  CLIENT -->|"portfolio-top panel"| P_CCY
  P_CCY -->|"ECB rates"| BROKERS
  CLIENT -->|"portfolio-currency panel"| P_USD
  CLIENT -->|"portfolio-currency panel"| P_EUR
  CLIENT -->|"portfolio-top panel"| P_WALLET
  P_WALLET -->|"ECB rates"| BROKERS
  P_RESET -->|"ECB rates"| BROKERS
  P_TAX -->|"ECB rates"| BROKERS
  CLIENT -->|"asset-top panel"| P_ANEWS
  CLIENT -->|"asset-top panel"| P_COSTS
  CLIENT -->|"app panel"| P_DISPLAY
  CLIENT -->|"brand panel"| P_ABOUT
  CLIENT -->|"Taxes tab, comparison after tax"| P_TAX
  P_TAX --> THANDLE
  P_TAX --> CONFIG
  P_TAX --> EXCH
  P_PROFILES -->|"strategySetup / applyStrategySetup"| THANDLE
  CLIENT -->|"top-bar panel"| P_PROFILES
  P_AIRES -->|"read-only views"| THANDLE
  P_AIRES -->|"backtests"| BACKTEST
  P_AIRES --> STRAT
  P_AIRES --> SETTINGS
  P_AIRES --> ASSETS
  P_AIRES -->|"activeStop"| RISK
  P_ACCOUNTS -->|"AI key requests to the account's bot"| P_AIRES
  P_AIRES -->|"strategy-profile event: the AI tests profile"| P_PROFILES

  %% ───────────── links to the code ─────────────
  click CLIENT "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#ui"
  click PLUGUI "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#ui-plugins"
  click SERVER "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-server"
  click BOT "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-bot"
  click BTCLI "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-btcli"
  click TRADER "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-trader"
  click CONFIG "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-config"
  click SETTINGS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-settings"
  click STATE "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-state"
  click HIST "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-hist"
  click DATADIR "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-datadir"
  click ASSETS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-assets"
  click FEEDS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-feeds"
  click QUOTES "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-quotes"
  click EXCH "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-exch"
  click STRAT "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-strat"
  click EXEC "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-exec"
  click RISK "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-risk"
  click LIVE "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-live"
  click BROKERS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-brokers"
  click SECRETS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-secrets"
  click CONN "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-conn"
  click MARKETS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-markets"
  click NEWS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-news"
  click CAL "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-cal"
  click EVENTS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-events"
  click BACKTEST "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-backtest"
  click NOTIFY "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-notify"
  click LOG "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-log"
  click UTILS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-utils"
  click CURRENCY "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#core-currency"
  click BOOT "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#pm-boot"
  click DISCOVER "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#pm-discover"
  click LOADER "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#pm-loader"
  click CHOICES "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#pm-choices"
  click PAPI "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#pm-api"
  click PREG "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#pm-registry"
  click HOOKS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#pm-hooks"
  click BUS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#pm-bus"
  click THANDLE "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#pm-handle"
  click P_CROSS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-crossover"
  click P_BREAK "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-breakout"
  click P_DIP "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-dip"
  click P_TPULL "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-trendpullback"
  click P_SQUEEZE "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-squeeze"
  click P_BIAS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-bias"
  click P_HOLD "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-hold"
  click P_SIGNALS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-signals"
  click P_ETORO "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-etoro"
  click P_ACCOUNTS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-accounts"
  click P_AIRES "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-airesearch"
  click P_TG "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-telegram"
  click P_MAIL "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-email"
  click P_DAILY "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-daily"
  click P_CLOSE "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-marketclose"
  click P_RESET "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-paperreset"
  click P_PROFILES "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-profiles"
  click P_CFD "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-cfd"
  click P_TWIN "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-livetwin"
  click P_STOP "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-stopdisplay"
  click P_ORBIT "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-orbit"
  click P_CHART "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-chartline"
  click P_CANDLE "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-candles"
  click P_THIST "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-tradehistory"
  click P_BSTUDY "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-biasstudy"
  click P_BTHIST "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-bthistory"
  click P_RATE "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-ratings"
  click P_APOS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-assetpos"
  click P_EURO "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-entryeuro"
  click P_CCY "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-currency"
  click P_USD "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-dollar"
  click P_EUR "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-eurocard"
  click P_WALLET "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-wallets"
  click P_ANEWS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-assetnews"
  click P_COSTS "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-pricecosts"
  click P_DISPLAY "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-display"
  click P_ABOUT "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-about"
  click P_TAX "https://github.com/MItchPisa76/crypto-stock-bot/blob/main/docs/prompts.md#plugin-taxitaly"
```

## Reference

Dependencies list the other boxes a box imports from (or, for the dashboard, calls over HTTP); `LOG`, `CONFIG` and
`UTILS` are left out where they are the only extra.

### Entry points and dashboard

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| [`[UI]`](docs/prompts.md#ui) | [client/src](client/src) | React 18 + Vite dashboard: the asset list (open positions on top, then by last trade; find, show and hide-connection-errors filters, `watchOrder.js`) with the Portfolio button (account value + positions history on the board, `components/Portfolio.jsx`), charts, tabs (Settings, Connections, Plugins, Strategies…), dialogs. | CORE-SERVER (HTTP + SSE), UI-PLUGINS |
| [`[UI-PLUGINS]`](docs/prompts.md#ui-plugins) | [client/src/pluginUi.js](client/src/pluginUi.js), [client/src/pluginParts.js](client/src/pluginParts.js) | Finds plugins' dashboard parts (`src/plugins/*/ui/index.jsx`) at build time; shows a plugin's tabs (`api.tab`), panels (`api.panel` in named places: the Portfolio chart switch, the closed-trade chart, the Open a position form, the Backtest tab's history, under each asset of the assets list, the fold-down of each asset's strategy, whole board views next to Portfolio, at the top and at the bottom of the asset view, once for the whole page (`app`), in the top bar (`top-bar`, `brand` before the name)) and chart tools (`api.chart`, switch row above the chart) only while `GET /api/plugins` lists it; a plugin's `ui` may also bring its Plugins-tab Settings form (`settings`), recap line (`recap`) and the theme colors you can change for its own parts (`colors`; `pluginColors.js`, `usePluginColors.js`, `components/plugins/PluginColors.jsx`). | PLUGIN-ORBIT, PLUGIN-CHARTLINE, PLUGIN-CANDLES, PLUGIN-TRADEHISTORY, PLUGIN-BTHISTORY, PLUGIN-BIASSTUDY, PLUGIN-RATINGS, PLUGIN-ASSETPOS, PLUGIN-SIGNALS, PLUGIN-ASSETNEWS, PLUGIN-DISPLAY, PLUGIN-ABOUT, PLUGIN-MARKETCLOSE, PLUGIN-PAPERRESET, PLUGIN-CFD, PLUGIN-STOPDISPLAY, PLUGIN-ACCOUNTS, PLUGIN-EMAIL, PLUGIN-TELEGRAM, PLUGIN-DAILY, PLUGIN-PROFILES (and any plugin with `ui/`) |
| [`[CORE-SERVER]`](docs/prompts.md#core-server) | [src/server.js](src/server.js), [src/pidFile.js](src/pidFile.js) | Express + SSE API, starts secrets, plugins and the trader, serves the dashboard (`npm start`). `pidFile.js`: `data/bot.pid` for `npm run stop` and the busy-port message. | PM-BOOT, CORE-TRADER, CORE-SECRETS, CORE-MARKETS, CORE-BACKTEST, CORE-CAL, CORE-DATADIR, CORE-CURRENCY |
| [`[CORE-BOT]`](docs/prompts.md#core-bot) | [src/index.js](src/index.js) | Runs the bot without the web server. | PM-BOOT, CORE-TRADER, CORE-SETTINGS |
| [`[CORE-BTCLI]`](docs/prompts.md#core-btcli) | [src/backtest.js](src/backtest.js) | `npm run backtest` / `walkforward` / `compare` command line. | CORE-BACKTEST, CORE-STRAT, CORE-NEWS, CORE-CAL, CORE-EVENTS |

### Core

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| [`[CORE-TRADER]`](docs/prompts.md#core-trader) | [src/trader.js](src/trader.js) | Runs every asset: feed → strategy → behavior (auto/approve/signals) → risk → executor; add/remove assets. | CORE-FEEDS, CORE-QUOTES, CORE-STRAT, CORE-RISK, CORE-EXEC, CORE-LIVE, CORE-NEWS, CORE-CAL, CORE-EVENTS, CORE-CONN, CORE-STATE, CORE-HIST, CORE-ASSETS, CORE-CURRENCY, PM-HOOKS, PM-HANDLE |
| [`[CORE-CONFIG]`](docs/prompts.md#core-config) | [src/config.js](src/config.js), [src/loadEnv.js](src/loadEnv.js) | Defaults, `.env` and `bot.config.json` into one config object. `loadEnv.js` reads the `.env` file (or `ENV_FILE`) before anything else. | CORE-ASSETS (asset store) |
| [`[CORE-SETTINGS]`](docs/prompts.md#core-settings) | [src/settings.js](src/settings.js) | Settings changed at runtime (behavior, leverage, risk overrides, amount per paper buy, refresh rate, plugin sections). | CORE-CONFIG, CORE-STRAT, CORE-CAL |
| [`[CORE-STATE]`](docs/prompts.md#core-state) | [src/stateStore.js](src/stateStore.js) | Saves and restores the paper account, risk state, settings (`data/state.json`). | CORE-DATADIR |
| [`[CORE-HIST]`](docs/prompts.md#core-hist) | [src/equityHistory.js](src/equityHistory.js) | Long account-value history (`data/state.history.json`). | — |
| [`[CORE-DATADIR]`](docs/prompts.md#core-datadir) | [src/dataDir.js](src/dataDir.js) | The folder for every saved file (`data`, or `DATA_DIR`), `dataPath(...)` for the paths in it; used by the core stores and the plugins that save files (tax-italy, asset-ratings, venue-etoro, backtest-history, ai-research). | — |
| [`[CORE-ASSETS]`](docs/prompts.md#core-assets) | [src/assets.js](src/assets.js), [src/assetStore.js](src/assetStore.js), [src/fees.js](src/fees.js) | Asset ids and parsing, per-asset parameters, saved asset list, fees. | CORE-BROKERS, CORE-QUOTES (spread), CORE-SETTINGS, CORE-STRAT, CORE-DATADIR |
| [`[CORE-FEEDS]`](docs/prompts.md#core-feeds) | [src/feeds](src/feeds) | Live prices: Binance WebSocket, polling feed, demo feed. | CORE-EXCH, CORE-BROKERS |
| [`[CORE-QUOTES]`](docs/prompts.md#core-quotes) | [src/quotes](src/quotes) | The real bid and ask of each asset, read every 20 s (`desk.js`, `fetch.js`), kept in memory (`store.js`): paper fills and backtests pay the spread; `source.js` says where prices come from (official, one exchange, broker, delayed). | CORE-EXCH, CORE-BROKERS, CORE-CONN (platform names), CORE-CONFIG |
| [`[CORE-EXCH]`](docs/prompts.md#core-exch) | [src/exchange](src/exchange) | Candles and prices from ccxt exchanges, Alpaca stocks, OANDA forex. | CORE-BROKERS, CORE-ASSETS (fees) |
| [`[CORE-STRAT]`](docs/prompts.md#core-strat) | [src/strategy](src/strategy) | Strategy registry, options, per-asset choices; the position-signals registry (`signals.js`, asked by the trader and the backtester); what opened a trade and what its signals did (`tradeSignals.js`, kept on the position, copied to the closing trade); loads the strategy plugins. | PM-DISCOVER |
| [`[CORE-EXEC]`](docs/prompts.md#core-exec) | [src/executor](src/executor) | Paper account: fills, stops, take-profit, trailing (0.2% steps), shorts, fees; the second paper cash in the other main currency (`wallet.js`: each asset is paid from the cash of its own currency, nothing converted); the money of a currency that is switched off (`currencyShelf.js`); the closing trade takes `openedBy` / `signalStats`. | CORE-ASSETS (fees), CORE-RISK (trailing steps), CORE-STRAT (tradeSignals), CORE-UTILS (money) |
| [`[CORE-RISK]`](docs/prompts.md#core-risk) | [src/risk](src/risk) | Position sizing, loss limits, stop levels (`stops.js`). | — |
| [`[CORE-LIVE]`](docs/prompts.md#core-live) | [src/live](src/live) | Real-money orders: caps, exchange stop after every buy, reconcile, per-platform switch; the sell trade takes `openedBy` / `signalStats` (display only). | CORE-BROKERS, CORE-ASSETS (fees), CORE-RISK (trailing steps), CORE-STRAT (tradeSignals) |
| [`[CORE-BROKERS]`](docs/prompts.md#core-brokers) | [src/brokers](src/brokers) | Venue interface and registry; IBKR, Saxo, Webull; FX rates; the ECB daily euro rates reader (`ecb.js`, used by `tax-italy` and `entry-euro`; `latestRates.js` = the latest rate of each currency, used by `currency-portfolios` and `paper-wallets`). | CORE-SECRETS |
| [`[CORE-SECRETS]`](docs/prompts.md#core-secrets) | [src/secrets](src/secrets) | Saved keys (real-money ones behind the master password), redaction, Test connection, `/api/secrets*`. | CORE-BROKERS, CORE-CONN, CORE-DATADIR |
| [`[CORE-CONN]`](docs/prompts.md#core-conn) | [src/connections.js](src/connections.js) | Connection status per server in plain language. | — |
| [`[CORE-MARKETS]`](docs/prompts.md#core-markets) | [src/markets](src/markets) | The add dialog's market lists, cached in `data/markets/`. | CORE-BROKERS, CORE-CONN |
| [`[CORE-NEWS]`](docs/prompts.md#core-news) | [src/news](src/news) | Optional news filter: sources, scoring (keywords or Claude), blocked buys. | — |
| [`[CORE-CAL]`](docs/prompts.md#core-cal) | [src/calendar](src/calendar) | Exchange calendars, entry rules, filter studies; `slots.js` = time slots in market time (hour, hour of week, trading day of month, month) for the bias strategy and study. | CORE-BACKTEST, CORE-EVENTS, CORE-STRAT |
| [`[CORE-EVENTS]`](docs/prompts.md#core-events) | [src/events](src/events) | Event dates from CSV/ICS files and Finnhub earnings. | CORE-BROKERS, CORE-CAL |
| [`[CORE-BACKTEST]`](docs/prompts.md#core-backtest) | [src/backtest](src/backtest) | Backtester reusing strategy, risk and executor; compare (each strategy with its own saved values, position signals included; `compareInWorker(..., { names })` = only some strategies; each row's sales as `closed`, its signals in words as `signalsUsed`) and walk-forward; `history.js` = candle history for the comparison, the filter test and the bias study (saved copy, downloaded when stale; demo prices in demo mode). | CORE-STRAT, CORE-EXEC, CORE-RISK, CORE-EXCH, CORE-NEWS, CORE-DATADIR |
| [`[CORE-NOTIFY]`](docs/prompts.md#core-notify) | [src/notify](src/notify) | Shared alert batching, hourly cap and status for the alert plugins. | CORE-SETTINGS |
| [`[CORE-LOG]`](docs/prompts.md#core-log) | [src/logger.js](src/logger.js) | Logging (secrets redacted). | — |
| [`[CORE-UTILS]`](docs/prompts.md#core-utils) | [src/utils](src/utils), [src/version.js](src/version.js) | Money formatting, time zones, trend, time helpers; `version.js`: the app version from package.json. | — |
| [`[CORE-CURRENCY]`](docs/prompts.md#core-currency) | [src/currencies.js](src/currencies.js) | Which currency an asset belongs to, and what a currency switched off by its plugin (`plugin.json` `currency`) leaves out. | CORE-UTILS (money) |

### Plugin manager

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| [`[PM-BOOT]`](docs/prompts.md#pm-boot) | [src/core/plugins/boot.js](src/core/plugins/boot.js) | Loads plugins before the trader; plugin routes, settings sections, `GET /api/plugins`, config cards. | PM-LOADER, CORE-SECRETS, CORE-SETTINGS |
| [`[PM-DISCOVER]`](docs/prompts.md#pm-discover) | [src/core/plugins/discover.js](src/core/plugins/discover.js) | Finds `src/plugins/*/plugin.json`. | — |
| [`[PM-LOADER]`](docs/prompts.md#pm-loader) | [src/core/plugins/loader.js](src/core/plugins/loader.js) | Decides on/off (`enabledByDefault` < `plugins.json` < env) and calls each `register(api)`. | PM-DISCOVER, PM-CHOICES, PM-API |
| [`[PM-CHOICES]`](docs/prompts.md#pm-choices) | [src/core/plugins/choices.js](src/core/plugins/choices.js) | Plugins tab list and `POST /api/plugins/:name` (writes `plugins.json`). | PM-DISCOVER |
| [`[PM-API]`](docs/prompts.md#pm-api) | [src/core/pluginApi.js](src/core/pluginApi.js) | The `register(api)` object: venues, strategies, notifiers, hooks, routes, settings, chat commands, dashboard tabs and chart tools. | PM-REGISTRY, PM-HOOKS, PM-BUS, PM-HANDLE, CORE-BROKERS |
| [`[PM-REGISTRY]`](docs/prompts.md#pm-registry) | [src/core/plugins/registry.js](src/core/plugins/registry.js) | What the loaded plugins added, for the server and trader. | — |
| [`[PM-HOOKS]`](docs/prompts.md#pm-hooks) | [src/core/plugins/hooks.js](src/core/plugins/hooks.js) | `beforeEntry` vetoes (block wins, smallest scale). | — |
| [`[PM-BUS]`](docs/prompts.md#pm-bus) | [src/core/bus.js](src/core/bus.js) | Events from the core to plugins. | — |
| [`[PM-HANDLE]`](docs/prompts.md#pm-handle) | [src/core/traderHandle.js](src/core/traderHandle.js) | What plugins may do with the trader: read-only views, paper actions, the whole strategy setup (`strategySetup` / `applyStrategySetup`, for strategy profiles), only close / panic / mode for real money; moves money between the two paper cashes. | CORE-EXEC (`wallet.js`) |

### Plugins

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| [`[PLUGIN-CROSSOVER]`](docs/prompts.md#plugin-crossover) | [src/plugins/strategy-crossover](src/plugins/strategy-crossover) | Moving-average crossover strategy (group strategies). | PM-API, CORE-STRAT |
| [`[PLUGIN-BREAKOUT]`](docs/prompts.md#plugin-breakout) | [src/plugins/strategy-breakout](src/plugins/strategy-breakout) | Breakout strategy (group strategies). | PM-API, CORE-STRAT |
| [`[PLUGIN-DIP]`](docs/prompts.md#plugin-dip) | [src/plugins/strategy-dip](src/plugins/strategy-dip) | Buy-the-dip strategy (group strategies). | PM-API, CORE-STRAT |
| [`[PLUGIN-TRENDPULLBACK]`](docs/prompts.md#plugin-trendpullback) | [src/plugins/strategy-trend-pullback](src/plugins/strategy-trend-pullback) | Trend pullback strategy (group strategies): slow EMA trend with slope, chop filter (efficiency ratio), entry after an RSI pullback ends; mirrored for shorts. | PM-API, CORE-STRAT |
| [`[PLUGIN-SQUEEZE]`](docs/prompts.md#plugin-squeeze) | [src/plugins/strategy-squeeze](src/plugins/strategy-squeeze) | Squeeze breakout strategy (group strategies), made with oil in mind: narrow Bollinger bands, then the first close outside them with the trend; mirrored for shorts. | PM-API, CORE-STRAT |
| [`[PLUGIN-BIAS]`](docs/prompts.md#plugin-bias) | [src/plugins/strategy-bias](src/plugins/strategy-bias) | Bias window strategy (group strategies, after Andrea Unger's bias systems): in at the start slot (hour of day, weekday and hour, or trading day of the month, in market time), always out at the end slot (`finalExit`: no "On a sell signal" reaction) or after the longest hold; long, or short with the short plugin. Reads `ctx.time` / `asset` / `openedAt` / `side`. | PM-API, CORE-STRAT, CORE-CAL (`slots.js`) |
| [`[PLUGIN-HOLD]`](docs/prompts.md#plugin-hold) | [src/plugins/strategy-hold](src/plugins/strategy-hold) | Buy and hold strategy (group strategies, id `hold`): buys when there is no position, never sells on a signal, no options; only the stops, take-profit, risk limits or a manual close end a position, and the core re-entry rule keeps it out afterwards. | PM-API, CORE-STRAT |
| [`[PLUGIN-SIGNALS]`](docs/prompts.md#plugin-signals) | [src/plugins/signals](src/plugins/signals) | Position signals (group strategies): what an open position does on a sell signal, a buy signal while held, a trend turning, a sharp drop, an overbought RSI or no progress (sell / sell once fees are covered / tighten the stop / ignore); its options join every strategy, a position may set its own reactions; in the assets list the fold-down under each asset's strategy (`ui/StrategyFold.jsx`, place `strategy-fold`): each signal's reaction for that asset and its closed-trade stats (`ui/foldStats.js`); the **Signals** tab: one card per signal for a chosen strategy with its record and the positions it acts on (`ui/SignalsTab.jsx`, `ui/tabCards.js`). | PM-API, CORE-STRAT |
| [`[PLUGIN-ETORO]`](docs/prompts.md#plugin-etoro) | [src/plugins/venue-etoro](src/plugins/venue-etoro) | eToro venue: stocks (US; in euro on paper only), crypto, CFD markets, list, Test connection, demo checks, orders for the live desk (longs; shorts and CFDs at 1x behind LIVE_CFD, eToro's limits). | PM-API, CORE-BROKERS, CORE-CAL, CORE-EXCH, CORE-SECRETS |
| [`[PLUGIN-ACCOUNTS]`](docs/prompts.md#plugin-accounts) | [src/plugins/accounts](src/plugins/accounts) | User accounts with Google sign-in: `npm run accounts` gateway (Cloudflare Access, else its own Google sign-in `google.js` + signed session cookie `session.js`, else the normal bot; one or several public addresses, each answered on its own so the sign-in returns to the address and page it started on, `addresses.js`; optional HTTPS by the gateway itself, `tls.js`) checks who is signed in and passes each email that is not blocked (`ACCOUNTS_DENY`) to its own bot, made by **Register a new account** (`pages.js`, `book.js`, at most `ACCOUNTS_MAX`) (own port, `DATA_DIR`, `ENV_FILE`), started again when it stops; inside a bot `GET /api/account`, status field `account` and the signed-in email + Sign out in the top bar (place `top-bar`); the Settings tab's **Account** section (place `settings-section`) with **Cancel account** (gateway `POST /auth/cancel`: bot stopped, folder moved to `accounts/cancelled/`, `setAside.js`); **Public access (paper only)** on the Google sign-in page: a fresh bot per visit with its files in memory, deleted when the session ends (`guests.js`), its setup kept in the browser and loaded into the next one (place `app`, `ui/GuestStart.jsx`, `ui/guestSetup.js`, with the `paper-reset` form through the core plugin settings form); cookie policy `/auth/cookies`; a request to `/api/ai/` with an AI key goes to the bot of the account named at the start of the key, without a sign-in (`gateway.js` `aiAccountId`, `book.js` `byId`; each bot gets `ACCOUNT_ID`). | PM-API, CORE-SERVER (runs it), CORE-DATADIR (`DATA_DIR`), CORE-CONFIG (`ENV_FILE`), UI-PLUGINS (the plugin settings form) |
| [`[PLUGIN-TELEGRAM]`](docs/prompts.md#plugin-telegram) | [src/plugins/notify-telegram](src/plugins/notify-telegram) | Telegram alerts, profit alerts with Close, chat commands, `/reset` update. Its Settings form and recap line in `ui/`. | PM-API, CORE-NOTIFY, CORE-SETTINGS, CORE-STRAT, CORE-ASSETS, CORE-SECRETS, CORE-UTILS (version), UI (helpers in `client/src`) |
| [`[PLUGIN-EMAIL]`](docs/prompts.md#plugin-email) | [src/plugins/notify-email](src/plugins/notify-email) | Email alerts over SMTP. Its Settings form and recap line in `ui/`. | PM-API, CORE-NOTIFY, UI (helpers in `client/src`) |
| [`[PLUGIN-DAILY]`](docs/prompts.md#plugin-daily) | [src/plugins/daily-summary](src/plugins/daily-summary) | End-of-day summary by email and Telegram. Its Settings form and recap line in `ui/`. | PM-API, CORE-SETTINGS, UI (helpers in `client/src`) |
| [`[PLUGIN-MARKETCLOSE]`](docs/prompts.md#plugin-marketclose) | [src/plugins/market-close](src/plugins/market-close) | Sells paper positions before the market closes; blocks buys then. Its Settings form and recap line in `ui/`. | PM-API, CORE-CAL, UI (helpers in `client/src`) |
| [`[PLUGIN-PAPERRESET]`](docs/prompts.md#plugin-paperreset) | [src/plugins/paper-reset](src/plugins/paper-reset) | Reset paper statistics or start a fresh paper account; also by currency, dollars, euro or both (`ui/CashReset.jsx`). Its Plugins-tab dialog and recap line in `ui/`. | PM-API, CORE-BROKERS (`latestRates.js`), UI (helpers in `client/src`) |
| [`[PLUGIN-PROFILES]`](docs/prompts.md#plugin-profiles) | [src/plugins/strategy-profiles](src/plugins/strategy-profiles) | Strategy profiles: named sets of every asset's strategy and the strategy options (signals included) for the same account and connections (`profiles.js` `ProfileBook`, saved key `strategyProfiles`); routes `/api/strategy-profiles` (+ `/create`, `/switch`, `/rename`, `/delete`); a switch goes through the trader handle's `applyStrategySetup` and keeps the old setup in the old profile; picker in the top bar (place `top-bar`), list in its Plugins-tab Settings dialog; bus event `strategy-profile` = another plugin (ai-research) reads or fills a profile that is not in use (`put`), never a switch. | PM-API, PM-HANDLE, PM-BUS, UI-PLUGINS |
| [`[PLUGIN-CFD]`](docs/prompts.md#plugin-cfd) | [src/plugins/trade-cfd](src/plugins/trade-cfd) | Long and short in paper and backtests, leverage for stocks. Its Settings form and recap line in `ui/`. | PM-API, UI (helpers in `client/src`) |
| [`[PLUGIN-LIVETWIN]`](docs/prompts.md#plugin-livetwin) | [src/plugins/live-twin](src/plugins/live-twin) | Paper vs real money: a paper twin of each real trade (its own paper account), compared per unit; flags a trade that differs and says why (slippage, late fill, fees, stop gap, different exit). Display only. Told about real orders by `api.liveOrder`. | PM-API, PM-HANDLE, CORE-EXEC |
| [`[PLUGIN-TAXITALY]`](docs/prompts.md#plugin-taxitaly) | [src/plugins/tax-italy](src/plugins/tax-italy) | Italian taxes for a resident who declares on their own (regime dichiarativo): each closed trade in its tax category, its gain in euro (ECB rates of the buy and sell days, downloaded and saved by the plugin, the nearest earlier day when none), netted per basket and year, losses carried forward 4 years (oldest first, also from earlier returns), tax at that year's rate (crypto 33% from 2026); year-end duties on what is held abroad (IVAFE, IVCA) and the quadro RW lines, from the bot's real holdings (31 December prices from the platforms' daily candles via `exchange/data.js`, read only) and holdings entered by hand; profit after tax (the year, each sale's share of its basket's tax, the open positions as if sold now); the strategy comparison after tax (panel under the Backtest tab's comparison); CSV export; Taxes tab with the rule and source of each figure, trades not counted and points not settled. Display only. | PM-API, PM-HANDLE, CORE-CONFIG, CORE-EXCH, CORE-BROKERS (`ecb.js`) |
| [`[PLUGIN-ORBIT]`](docs/prompts.md#plugin-orbit) | [src/plugins/view-orbit](src/plugins/view-orbit) | The Orbit chart of the Portfolio view (switch Account value / Orbit; Fast / Slow average orbits from the strategy's lines): positions as planets around their buy price (an amber ring while the trailing stop is on), stop / take-profit / fees-covered rings (`api.panel` `portfolio-chart` + `ui/`); its Settings dialog with the view's Lightning / Tail / Speed choices (`ui/OrbitSettings.jsx`, `ui/usePrefs.js`); tails of past prices from `GET /api/orbit/tails` (`tails.js`, trader handle `priceHistory`); the orbit preview of the chosen asset in the Open a position form (`api.panel` `open-position`); the shown asset's orbit in the chart switch (`api.chart` `orbit`). | PM-API, PM-HANDLE, UI (helpers in `client/src`) |
| [`[PLUGIN-CHARTLINE]`](docs/prompts.md#plugin-chartline) | [src/plugins/chart-line](src/plugins/chart-line) | The line chart under the asset: price, the strategy's lines, buys and sells, stop / take-profit, RSI, where the trailing stop started (`api.chart` + `ui/`; core `components/charts/TrailingMark.jsx`, `trailing.js`). | PM-API, UI (helpers in `client/src`) |
| [`[PLUGIN-CANDLES]`](docs/prompts.md#plugin-candles) | [src/plugins/chart-candles](src/plugins/chart-candles) | The candle chart, next to the line chart in the chart switch: red / green candles, Bollinger bands, trend channel, EMA 20 / 50, MACD (else RSI), volume, where the trailing stop started, each with an on/off button kept in the browser; price scale with auto zoom (fits the candles) and zoom / move by hand (`api.chart` + `ui/`; candle data from `status.priceHistory` open / high / low / volume). | PM-API, UI (helpers in `client/src`) |
| [`[PLUGIN-TRADEHISTORY]`](docs/prompts.md#plugin-tradehistory) | [src/plugins/trade-history](src/plugins/trade-history) | In the Portfolio view, a click on a closed trade draws its price from a little before the open to a little after the close, with the buy and sell prices (`api.panel` `portfolio-trade` + `ui/`); the prices from `GET /api/trade-history` (`history.js`: the bot's memory, else the exchange read only via `exchange/data.js` `fetchClosedCandles`, else memory with a note). | PM-API, PM-HANDLE, CORE-EXCH, UI (helpers in `client/src`) |
| [`[PLUGIN-BTHISTORY]`](docs/prompts.md#plugin-bthistory) | [src/plugins/backtest-history](src/plugins/backtest-history) | Keeps every strategy comparison of the Backtest tab (the core's `backtest` bus event from `POST /api/compare`) with its date and time and, per strategy, its result and a short text of its options (`summary.js`: only values changed from the defaults, plus stops and costs); `store.js` = `data/backtest-history.json` (memory only in demo), `GET /api/backtest-history`, `POST /api/backtest-history/delete`; `ui/` = the table under the comparison (`api.panel` `backtest-history`, filters and order in `ui/rows.js`). | PM-API, PM-HANDLE (`isHidden`), PM-BUS, CORE-SERVER, CORE-STRAT, UI (helpers in `client/src`) |
| [`[PLUGIN-BIASSTUDY]`](docs/prompts.md#plugin-biasstudy) | [src/plugins/bias-study](src/plugins/bias-study) | The **Bias** view in the chart switch (`api.chart` `bias` + `ui/`) and `npm run bias` (`cli.js`): average change per hour, weekday and hour, trading day of the month or month in market time, cumulative curves of the whole history and of sub-periods, correlation and unstable slots (`study.js`), the best window (`windows.js`) and its walk-forward test on unseen data with fees, a permutation test and a verdict (`walk.js`, trading strategy-bias); `GET /api/bias` in `worker.js`, only while the view is open. Read only. | PM-API, PM-HANDLE (`directionOf`), CORE-BACKTEST (`history.js`, `engine.js`), CORE-CAL (`slots.js`, `study.js`), CORE-STRAT, UI (helpers in `client/src`) |
| [`[PLUGIN-RATINGS]`](docs/prompts.md#plugin-ratings) | [src/plugins/asset-ratings](src/plugins/asset-ratings) | Favorites and 0–5 stars with an optional note per asset (`ratings.js` `RatingsStore`, `data/asset-ratings.json`, memory only in demo); status field `ratings`, `GET` / `POST /api/asset-ratings`; `ui/` = the rating row under each asset of the assets list (`api.panel` `asset-rating`, place in `Watchlist.jsx`). | PM-API, UI (helpers in `client/src`) |
| [`[PLUGIN-ASSETPOS]`](docs/prompts.md#plugin-assetpos) | [src/plugins/asset-positions](src/plugins/asset-positions) | At the bottom of the asset view, the shown asset's open position and closed trades in the core positions table (`LedgerTable` with `asset`: only that asset, no Asset filter, no Chart button), Inspect and Close as in the Portfolio view (`api.panel` `asset-positions` + `ui/`; `ui/counts.js` `countsOf` for the heading). Dashboard only. | PM-API, UI (components and helpers in `client/src`) |
| [`[PLUGIN-ENTRYEURO]`](docs/prompts.md#plugin-entryeuro) | [src/plugins/entry-euro](src/plugins/entry-euro) | In the positions table (Portfolio view and the asset's own positions), the entry value in euro (size x entry price) under each entry price: in euro already as it is; a euro paper account with the rate it used for that buy; else the ECB rate of the opening day (the nearest earlier one within 10 days). `rates.js` keeps the ECB rates in memory (route `GET /api/entry-euro`; demo = a fixed rate), `ui/` = panel `ledger-entry`. Display only. | PM-API, CORE-BROKERS (`ecb.js`), UI (components and helpers in `client/src`) |
| [`[PLUGIN-CURRENCY]`](docs/prompts.md#plugin-currency) | [src/plugins/currency-portfolios](src/plugins/currency-portfolios) | At the top of the Portfolio view, positions and results split by currency: a card per currency plugin (PLUGIN-DOLLAR, PLUGIN-EUROCARD, handed over by the core place `portfolio-currency`), the others together; each one's share of the open positions, compared in euro. Pick one, several, All or None: the positions table, the Orbit and the assets list show only those. The latest ECB rates come from core `latestRates.js` (route `GET /api/currency-portfolios/rates`; demo = a fixed rate), `ui/` = panel `portfolio-top` (`split.js` pure helpers). Display only. | PM-API, CORE-BROKERS (`latestRates.js`), UI (components and helpers in `client/src`) |
| [`[PLUGIN-DOLLAR]`](docs/prompts.md#plugin-dollar) | [src/plugins/currency-dollar](src/plugins/currency-dollar) | The switch of dollars in the whole bot (`plugin.json` `currency`; the work is in CORE-CURRENCY, CORE-TRADER and CORE-EXEC): off = nothing in dollars is loaded, shown or traded. On: the dollar card in the Portfolio view's split (panel `portfolio-currency`). | PM-API, UI (`components/CurrencyCard.jsx`) |
| [`[PLUGIN-EUROCARD]`](docs/prompts.md#plugin-eurocard) | [src/plugins/currency-euro](src/plugins/currency-euro) | The same for euro. | PM-API, UI (`components/CurrencyCard.jsx`) |
| [`[PLUGIN-WALLETS]`](docs/prompts.md#plugin-wallets) | [src/plugins/paper-wallets](src/plugins/paper-wallets) | Two paper cashes, dollars and euro: moves paper money between them at the latest ECB rate and keeps the rate up to date in the core (`src/executor/wallet.js` holds the cash and the rules). Routes `GET /api/paper-wallets`, `POST /api/paper-wallets/move` / `close`; `ui/` = the cash line and dialog in the Portfolio view (panel `portfolio-top`) and on the Plugins tab. Paper only. | PM-API, CORE-BROKERS (`latestRates.js`), UI (components and helpers in `client/src`) |
| [`[PLUGIN-ASSETNEWS]`](docs/prompts.md#plugin-assetnews) | [src/plugins/asset-news](src/plugins/asset-news) | At the top of the asset view, under its header, the shown asset's latest news headlines with their score and the news filter's state (`api.panel` `asset-top` + `ui/`; `ui/pick.js` picks them out of the core `GET /api/news`); **Show** / **Hide** and how many headlines, kept in the browser (`bot-asset-news`). Dashboard only; with the news feed off it says so. | PM-API, UI (helpers in `client/src`), CORE-NEWS (`GET /api/news`, read only) |
| [`[PLUGIN-PRICECOSTS]`](docs/prompts.md#plugin-pricecosts) | [src/plugins/price-costs](src/plugins/price-costs) | At the top of the asset view: buy and sell price now, the spread, the fee per order, what a round trip of the bot's next buy costs, and where the prices come from (`api.panel` `asset-top` + `ui/`). Display only, from the core status. | PM-API, CORE-ASSETS (fee rules), UI (helpers in `client/src`) |
| [`[PLUGIN-DISPLAY]`](docs/prompts.md#plugin-display) | [src/plugins/display](src/plugins/display) | How the dashboard looks in this browser: text size (zoom on `#root`), compact rows (class `display--compact`), number format and clock (core `client/src/format.js` `setDisplayFormat`), kept in the browser (`bot-display`; `ui/prefs.js`). Its part in place `app` (`ui/ApplyDisplay.jsx`, mounted once by `App.jsx`) applies them; the defaults change nothing. Dashboard only. | PM-API, UI (helpers in `client/src`) |
| [`[PLUGIN-ABOUT]`](docs/prompts.md#plugin-about) | [src/plugins/about](src/plugins/about) | MItch's logo before the dashboard's name (place `brand`) and as the browser tab's icon; a click opens the About panel (version, paper or real money, running since, license, project page). Dashboard only. | PM-API, UI (helpers in `client/src`) |
| [`[PLUGIN-STOPDISPLAY]`](docs/prompts.md#plugin-stopdisplay) | [src/plugins/stop-display](src/plugins/stop-display) | Shows the stop the bot really sells at (chart, table, Telegram). Its Settings form and recap line in `ui/`. | PM-API, CORE-RISK, UI (helpers in `client/src`) |
| [`[PLUGIN-AIRESEARCH]`](docs/prompts.md#plugin-airesearch) | [src/plugins/ai-research](src/plugins/ai-research) | Lets an AI read this account, backtest strategy values and fill its own strategy profile "AI tests" (`profile.js`, through the bus event `strategy-profile` to strategy-profiles; never the profile in use, never a switch or an order): routes `/api/ai/` with `Authorization: Bearer <AI key>` (`keys.js`: made in its Plugins-tab Settings dialog, shown once, saved as a hash in `data/ai-research.json`; `auth.js`: wrong-key and request limits per caller); `account.js` (mode, settings, each asset's strategy with its option and signal values, stops and costs, positions, paper stats; strategy catalog; closed trades), `backtest.js` (the core comparison on chosen strategies with values to try, as jobs that answer within 25 s); outside the bot `npm run ai-research` (`cli.js`, `research.js`, `llm.js`: Gemini proposes values round after round, `botClient.js` tests them) and `npm run ai-mcp` (`mcp.js`, an MCP server over stdio for Antigravity CLI / Gemini CLI / Claude Desktop). Inside the accounts gateway a key starts with the account's folder name (`ACCOUNT_ID`), so the gateway passes it to that account's bot. Guide `docs/ai-research.md`. | PM-API, PM-HANDLE, PM-BUS (to PLUGIN-PROFILES), CORE-BACKTEST, CORE-STRAT, CORE-SETTINGS, CORE-ASSETS, CORE-DATADIR, CORE-RISK (`activeStop`), UI (helpers in `client/src`) |

## Keeping this file true

When a plugin or core module is added, removed, renamed or moved, update in the same commit: its box, its `click`
line, its edges and its table row (see `CLAUDE.md`, rule 8).
