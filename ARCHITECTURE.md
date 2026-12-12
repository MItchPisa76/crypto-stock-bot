# Architecture

A map of the bot: the core, the plugin manager and the plugins, with who uses whom. Every box carries an ID in
brackets; the table under the diagram has one row per ID with its path, what it does and what it depends on.
How plugins work in detail: [docs/plugins.md](docs/plugins.md). Where to find a single file: the Layout
section of [CLAUDE.md](CLAUDE.md).

Arrows are calls and data flow (the dotted one: the strategy runner finds the strategy plugins itself). To keep
the picture readable, two kinds of links are only in the table: the core modules each plugin imports directly, and
the shared helpers (config, logging, utils).

```mermaid
flowchart LR
    CLIENT["[CLIENT] React dashboard"]

    subgraph CORE["Core"]
        subgraph CORE_ENTRY_G["Entry points"]
            CORE_ENTRY["[CORE-ENTRY] Terminal bot"]
            CORE_SERVER["[CORE-SERVER] Server shell: Express + SSE API"]
            CORE_BACKTEST["[CORE-BACKTEST] Backtester and compare"]
        end
        subgraph CORE_PIPE_G["Trading pipeline"]
            CORE_TRADER["[CORE-TRADER] Trader: feed, strategy, risk, executor"]
            CORE_FEEDS["[CORE-FEEDS] Market data feeds and exchanges"]
            CORE_STRATEGY["[CORE-STRATEGY] Strategy runner and registry"]
            CORE_RISK["[CORE-RISK] Risk manager and stops"]
            CORE_EXECUTOR["[CORE-EXECUTOR] Paper executor"]
            CORE_LIVE["[CORE-LIVE] Live desk: real orders and caps"]
        end
        subgraph CORE_DATA_G["Assets and venues"]
            CORE_ASSETS["[CORE-ASSETS] Assets, fees, saved asset list"]
            CORE_BROKERS["[CORE-BROKERS] Venue registry: IBKR, Saxo, Webull, FX"]
            CORE_MARKETS["[CORE-MARKETS] Market lists for the add dialog"]
            CORE_CONNECTIONS["[CORE-CONNECTIONS] Connection status"]
        end
        subgraph CORE_STATE_G["Settings, state and secrets"]
            CORE_SETTINGS["[CORE-SETTINGS] Runtime settings"]
            CORE_STATE["[CORE-STATE] Saved state and equity history"]
            CORE_SECRETS["[CORE-SECRETS] Secrets store and key cards"]
            CORE_CONFIG["[CORE-CONFIG] Config and logging"]
        end
        subgraph CORE_FILTER_G["Optional filters, off by default"]
            CORE_NEWS["[CORE-NEWS] News filter"]
            CORE_CALENDAR["[CORE-CALENDAR] Exchange calendars and rules"]
            CORE_EVENTS["[CORE-EVENTS] Economic and earnings events"]
        end
        subgraph CORE_HELP_G["Shared helpers"]
            CORE_NOTIFY["[CORE-NOTIFY] Alert batching base"]
            CORE_UTILS["[CORE-UTILS] Time, money, trend helpers"]
        end
    end

    subgraph PM["Plugin manager"]
        PM_BOOT["[PM-BOOT] Boot: load plugins before the trader"]
        PM_DISCOVER["[PM-DISCOVER] Find plugin.json files"]
        PM_LOADER["[PM-LOADER] Loader: on/off, register"]
        PM_API["[PM-API] Plugin API object"]
        PM_REGISTRY["[PM-REGISTRY] What plugins registered"]
        PM_HOOKS["[PM-HOOKS] Entry checks: block wins"]
        PM_CHOICES["[PM-CHOICES] Plugins tab: list and switches"]
        PM_BUS["[PM-BUS] Event bus"]
        PM_HANDLE["[PM-HANDLE] Trader handle for plugins"]
    end

    subgraph PLUGINS["Plugins"]
        subgraph PG_STRATEGIES["Strategies"]
            P_STRATEGY_CROSSOVER["[PLUGIN-STRATEGY-CROSSOVER] MA crossover"]
            P_STRATEGY_BREAKOUT["[PLUGIN-STRATEGY-BREAKOUT] Breakout"]
            P_STRATEGY_DIP["[PLUGIN-STRATEGY-DIP] Buy the dip"]
        end
        subgraph PG_CONNECTIONS["Connections"]
            P_VENUE_ETORO["[PLUGIN-VENUE-ETORO] eToro platform"]
        end
        subgraph PG_ALERTS["Alerts and messages"]
            P_NOTIFY_TELEGRAM["[PLUGIN-NOTIFY-TELEGRAM] Telegram alerts and commands"]
            P_NOTIFY_EMAIL["[PLUGIN-NOTIFY-EMAIL] Email alerts"]
            P_DAILY_SUMMARY["[PLUGIN-DAILY-SUMMARY] End-of-day summary"]
        end
        subgraph PG_DISPLAY["Display"]
            P_STOP_DISPLAY["[PLUGIN-STOP-DISPLAY] Real stop on chart and table"]
        end
        subgraph PG_TRADING["Trading"]
            P_MARKET_CLOSE["[PLUGIN-MARKET-CLOSE] Sell before the market closes"]
            P_PAPER_RESET["[PLUGIN-PAPER-RESET] Reset paper stats or account"]
            P_TRADE_CFD["[PLUGIN-TRADE-CFD] Long and short, leverage"]
        end
    end

    %% entry points
    CLIENT -->|HTTP + SSE| CORE_SERVER
    CORE_ENTRY --> CORE_TRADER
    CORE_SERVER --> CORE_TRADER
    CORE_ENTRY --> PM_BOOT
    CORE_SERVER --> PM_BOOT
    CORE_BACKTEST --> PM_BOOT
    CORE_SERVER --> PM_CHOICES
    CORE_SERVER --> CORE_SECRETS
    CORE_SERVER --> CORE_MARKETS

    %% trading pipeline
    CORE_TRADER --> CORE_FEEDS
    CORE_TRADER --> CORE_STRATEGY
    CORE_TRADER --> CORE_RISK
    CORE_TRADER --> CORE_EXECUTOR
    CORE_TRADER --> CORE_LIVE
    CORE_TRADER --> CORE_ASSETS
    CORE_TRADER --> CORE_STATE
    CORE_TRADER --> CORE_SETTINGS
    CORE_TRADER --> CORE_CONNECTIONS
    CORE_TRADER --> CORE_NEWS
    CORE_TRADER --> CORE_CALENDAR
    CORE_TRADER --> CORE_EVENTS
    CORE_TRADER --> PM_HOOKS
    CORE_TRADER --> PM_HANDLE
    CORE_FEEDS --> CORE_BROKERS
    CORE_LIVE --> CORE_BROKERS
    CORE_MARKETS --> CORE_CONNECTIONS
    CORE_BACKTEST --> CORE_STRATEGY
    CORE_BACKTEST --> CORE_EXECUTOR
    CORE_BACKTEST --> CORE_RISK
    CORE_BACKTEST --> CORE_FEEDS

    %% plugin manager
    PM_BOOT --> PM_LOADER
    PM_LOADER --> PM_DISCOVER
    PM_LOADER --> PM_API
    PM_API --> PM_REGISTRY
    PM_API --> PM_HOOKS
    PM_API --> PM_BUS
    PM_CHOICES --> PM_LOADER
    PM_BOOT -->|venues| CORE_BROKERS
    PM_BOOT -->|strategies| CORE_STRATEGY
    PM_BOOT -->|settings sections| CORE_SETTINGS
    PM_BOOT -->|configuration cards| CORE_SECRETS
    CORE_STRATEGY -.->|loads strategy plugins| PM_DISCOVER
    PM_HANDLE -->|read-only view, paper actions| CORE_TRADER

    %% plugins register through the API; their direct imports of core modules are in the table
    PLUGINS -->|"register(api)"| PM_API

    %% every box opens its folder or entry file
    click CLIENT "./client/src"
    click CORE_ENTRY "./src/index.js"
    click CORE_SERVER "./src/server.js"
    click CORE_BACKTEST "./src/backtest"
    click CORE_TRADER "./src/trader.js"
    click CORE_FEEDS "./src/feeds"
    click CORE_STRATEGY "./src/strategy"
    click CORE_RISK "./src/risk"
    click CORE_EXECUTOR "./src/executor"
    click CORE_LIVE "./src/live"
    click CORE_ASSETS "./src/assets.js"
    click CORE_BROKERS "./src/brokers"
    click CORE_MARKETS "./src/markets"
    click CORE_CONNECTIONS "./src/connections.js"
    click CORE_SETTINGS "./src/settings.js"
    click CORE_STATE "./src/stateStore.js"
    click CORE_SECRETS "./src/secrets"
    click CORE_CONFIG "./src/config.js"
    click CORE_NEWS "./src/news"
    click CORE_CALENDAR "./src/calendar"
    click CORE_EVENTS "./src/events"
    click CORE_NOTIFY "./src/notify"
    click CORE_UTILS "./src/utils"
    click PM_BOOT "./src/core/plugins/boot.js"
    click PM_DISCOVER "./src/core/plugins/discover.js"
    click PM_LOADER "./src/core/plugins/loader.js"
    click PM_API "./src/core/pluginApi.js"
    click PM_REGISTRY "./src/core/plugins/registry.js"
    click PM_HOOKS "./src/core/plugins/hooks.js"
    click PM_CHOICES "./src/core/plugins/choices.js"
    click PM_BUS "./src/core/bus.js"
    click PM_HANDLE "./src/core/traderHandle.js"
    click P_STRATEGY_CROSSOVER "./src/plugins/strategy-crossover"
    click P_STRATEGY_BREAKOUT "./src/plugins/strategy-breakout"
    click P_STRATEGY_DIP "./src/plugins/strategy-dip"
    click P_VENUE_ETORO "./src/plugins/venue-etoro"
    click P_NOTIFY_TELEGRAM "./src/plugins/notify-telegram"
    click P_NOTIFY_EMAIL "./src/plugins/notify-email"
    click P_DAILY_SUMMARY "./src/plugins/daily-summary"
    click P_STOP_DISPLAY "./src/plugins/stop-display"
    click P_MARKET_CLOSE "./src/plugins/market-close"
    click P_PAPER_RESET "./src/plugins/paper-reset"
    click P_TRADE_CFD "./src/plugins/trade-cfd"
```

The `click` links work where Mermaid allows them, such as a local Markdown preview. GitHub may show the diagram
without clickable boxes: the paths in the table below are always links.

## Reference

Dependencies name other IDs from this page; "helpers" means `CORE-CONFIG` and `CORE-UTILS`. Plugins never get
imported by the core (rule 5 in CLAUDE.md): the core reaches them only through `PM-LOADER` and what they
register with `PM-API`.

### Core

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| `CLIENT` | [client/src](client/src) | React 18 + Vite dashboard: charts, positions, Orbit, Plugins, Connections and Configuration tabs. | `CORE-SERVER` (HTTP + SSE) |
| `CORE-ENTRY` | [src/index.js](src/index.js) | Terminal bot without the web server. | `PM-BOOT`, `CORE-TRADER`, `CORE-SETTINGS`, helpers |
| `CORE-SERVER` | [src/server.js](src/server.js) | Express + SSE API, bot control, dashboard files, compare worker, plugin routes. | `CORE-TRADER`, `PM-BOOT`, `PM-CHOICES`, `CORE-SECRETS`, `CORE-MARKETS`, `CORE-STRATEGY`, `CORE-BACKTEST`, `CORE-CALENDAR`, `CORE-BROKERS`, `CORE-FEEDS`, `CORE-ASSETS`, `CORE-SETTINGS`, helpers |
| `CORE-BACKTEST` | [src/backtest](src/backtest) (CLI [src/backtest.js](src/backtest.js)) | Backtester with the same strategy, risk and executor; optimize, walk-forward, compare all strategies. | `PM-BOOT`, `CORE-STRATEGY`, `CORE-EXECUTOR`, `CORE-RISK`, `CORE-FEEDS`, `CORE-NEWS`, `CORE-CALENDAR`, `CORE-EVENTS`, helpers |
| `CORE-TRADER` | [src/trader.js](src/trader.js) | Runs every asset: feed, strategy, behavior (auto / approve / signals), risk, executor; manual opens, live ticks. | `CORE-FEEDS`, `CORE-STRATEGY`, `CORE-RISK`, `CORE-EXECUTOR`, `CORE-LIVE`, `CORE-ASSETS`, `CORE-STATE`, `CORE-SETTINGS`, `CORE-CONNECTIONS`, `CORE-NEWS`, `CORE-CALENDAR`, `CORE-EVENTS`, `CORE-BROKERS`, `PM-HOOKS`, `PM-HANDLE`, helpers |
| `CORE-FEEDS` | [src/feeds](src/feeds), [src/exchange](src/exchange) | Binance WebSocket, polling feed, demo feed; candles and prices from ccxt, Alpaca and OANDA. | `CORE-BROKERS`, helpers |
| `CORE-STRATEGY` | [src/strategy](src/strategy) | Strategy registry, option lists, direction (long / short), loads the strategy plugins for bot, backtester and tests. | `PM-DISCOVER` |
| `CORE-RISK` | [src/risk](src/risk) | Position sizing with fees, daily loss limit, fixed or ATR stops, `activeStop`. | helpers |
| `CORE-EXECUTOR` | [src/executor](src/executor) | Paper account: fills, fees, stops, take-profit and trailing, shorts, statistics. | `CORE-ASSETS` (fees), helpers |
| `CORE-LIVE` | [src/live](src/live) | Real orders only: caps, exchange stop after every buy, reconcile loop, per-platform paper / real switch. | `CORE-BROKERS`, helpers |
| `CORE-ASSETS` | [src/assets.js](src/assets.js), [src/fees.js](src/fees.js), [src/assetStore.js](src/assetStore.js) | Asset ids and parsing, per-asset parameters, fee resolution, saved asset list. | `CORE-BROKERS`, `CORE-SETTINGS`, `CORE-STRATEGY`, helpers |
| `CORE-BROKERS` | [src/brokers](src/brokers) | Venue registry and interface (built-in IBKR, Saxo, Webull plus plugin venues), FX rates, request helpers. | helpers |
| `CORE-MARKETS` | [src/markets](src/markets) | Lists for the add dialog, cached about one hour. | `CORE-CONNECTIONS`, `CORE-BROKERS`, helpers |
| `CORE-CONNECTIONS` | [src/connections.js](src/connections.js) | Connection status per server in plain language. | – |
| `CORE-SETTINGS` | [src/settings.js](src/settings.js) | Runtime settings (behavior, leverage ceiling, risk overrides, plugin sections). | `CORE-STRATEGY`, `CORE-CALENDAR`, helpers |
| `CORE-STATE` | [src/stateStore.js](src/stateStore.js), [src/equityHistory.js](src/equityHistory.js) | Saves and restores the paper account, risk state, settings; long account-value history. | helpers |
| `CORE-SECRETS` | [src/secrets](src/secrets) | Encrypted key store, key cards, redaction of every secret, `/api/secrets*` routes, Test connection. | helpers |
| `CORE-CONFIG` | [src/config.js](src/config.js), [src/logger.js](src/logger.js) | Config from defaults, `.env` and `bot.config.json`; logging. | – |
| `CORE-NEWS` | [src/news](src/news) | Optional news filter: sources, scoring (keywords or Claude), blocked buys. | helpers |
| `CORE-CALENDAR` | [src/calendar](src/calendar) | Exchange holiday calendars, calendar rules for entries, filter studies. | helpers |
| `CORE-EVENTS` | [src/events](src/events) | Economic and earnings event files, Finnhub earnings. | `CORE-CALENDAR`, helpers |
| `CORE-NOTIFY` | [src/notify](src/notify) | Shared alert batching, hourly cap and status for the alert plugins. | `CORE-SETTINGS`, helpers |
| `CORE-UTILS` | [src/utils](src/utils) | Time zones, money formatting, trend and time helpers. | – |

### Plugin manager

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| `PM-BOOT` | [src/core/plugins/boot.js](src/core/plugins/boot.js) | Loads the plugins before the trader starts; hands venues, strategies, settings sections and configuration cards to the core; `GET /api/plugins`. | `PM-LOADER`, `CORE-BROKERS`, `CORE-STRATEGY`, `CORE-SETTINGS`, `CORE-SECRETS`, helpers |
| `PM-DISCOVER` | [src/core/plugins/discover.js](src/core/plugins/discover.js) | Finds `src/plugins/*/plugin.json` and reads each plugin's group. | – |
| `PM-LOADER` | [src/core/plugins/loader.js](src/core/plugins/loader.js) | Decides on / off (`enabledByDefault` < `plugins.json` < `PLUGINS_DISABLED` / `PLUGINS_ENABLED`), imports each plugin and calls `register(api)`; a broken plugin is skipped. | `PM-DISCOVER`, `PM-API`, `PM-REGISTRY`, `PM-BUS` |
| `PM-API` | [src/core/pluginApi.js](src/core/pluginApi.js) | The `register(api)` object: `addVenue`, `addStrategy`, `beforeEntry`, `route`, `setting`, `notifier`, `onTrader`, `chatCommand` and the rest. | `PM-REGISTRY`, `PM-HOOKS`, `PM-BUS`, `CORE-SETTINGS` |
| `PM-REGISTRY` | [src/core/plugins/registry.js](src/core/plugins/registry.js) | Holds what every plugin registered. | – |
| `PM-HOOKS` | [src/core/plugins/hooks.js](src/core/plugins/hooks.js) | Runs the entry checks: a block wins, the smallest scale wins; a hook can only refuse or shrink a buy. | – (gets the hooks from its caller) |
| `PM-CHOICES` | [src/core/plugins/choices.js](src/core/plugins/choices.js) | Plugins tab data: available plugins, on / off switch written to `plugins.json`. | `PM-LOADER` |
| `PM-BUS` | [src/core/bus.js](src/core/bus.js) | Events between the core and plugins. | – |
| `PM-HANDLE` | [src/core/traderHandle.js](src/core/traderHandle.js) | What plugins get from the trader: read-only views, paper actions, and only close, panic and mode for real money. | `CORE-TRADER`, `CORE-SETTINGS` |

### Plugins

Grouped like the Plugins tab (`group` in each `plugin.json`). Every plugin registers through `PM-API`; the
Dependencies column lists the API calls it makes and the core modules it imports.

| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| `PLUGIN-STRATEGY-CROSSOVER` | [src/plugins/strategy-crossover](src/plugins/strategy-crossover) | Moving-average crossover strategy with entry window and gap filter. On by default. | `PM-API` (`addStrategy`), `CORE-STRATEGY`, `technicalindicators` |
| `PLUGIN-STRATEGY-BREAKOUT` | [src/plugins/strategy-breakout](src/plugins/strategy-breakout) | Breakout strategy. On by default. | `PM-API` (`addStrategy`), `CORE-STRATEGY`, `technicalindicators` |
| `PLUGIN-STRATEGY-DIP` | [src/plugins/strategy-dip](src/plugins/strategy-dip) | Buy-the-dip strategy. On by default. | `PM-API` (`addStrategy`), `CORE-STRATEGY`, `technicalindicators` |
| `PLUGIN-VENUE-ETORO` | [src/plugins/venue-etoro](src/plugins/venue-etoro) | eToro as a platform: stocks, ETFs, crypto and dollar CFDs, market list, Test connection, demo checks before real money, orders for the live desk. On by default. | `PM-API` (`addVenue`, `configCard`, `route`), `CORE-BROKERS`, `CORE-CALENDAR`, `CORE-FEEDS`, `CORE-SECRETS` |
| `PLUGIN-NOTIFY-TELEGRAM` | [src/plugins/notify-telegram](src/plugins/notify-telegram) | Telegram alerts, profit alerts with a Close button, chat commands, `/reset` update. On by default. | `PM-API` (`notifier`, `route`, `setting`, `status`, `onTrader`, `chatCommand(s)`, `chatInfo(Lines)`), `CORE-NOTIFY`, `CORE-STRATEGY`, `CORE-ASSETS`, `CORE-SECRETS`, `CORE-SETTINGS`, helpers |
| `PLUGIN-NOTIFY-EMAIL` | [src/plugins/notify-email](src/plugins/notify-email) | Email alerts over SMTP, test email. On by default. | `PM-API` (`notifier`, `route`, `setting`), `CORE-NOTIFY`, helpers, `nodemailer` |
| `PLUGIN-DAILY-SUMMARY` | [src/plugins/daily-summary](src/plugins/daily-summary) | End-of-day summary by email and Telegram at a set time. On by default. | `PM-API` (`onTrader`, `route`, `saved`, `setting`, `status`), `CORE-SETTINGS`, helpers |
| `PLUGIN-STOP-DISPLAY` | [src/plugins/stop-display](src/plugins/stop-display) | Shows the stop the bot really sells at on the chart, in the table and in Telegram `/info`. Display only. On by default. | `PM-API` (`setting`, `status`, `chatInfo`), `CORE-RISK`, helpers |
| `PLUGIN-MARKET-CLOSE` | [src/plugins/market-close](src/plugins/market-close) | Sells paper positions shortly before their market closes and blocks new paper buys then. On by default. | `PM-API` (`beforeEntry`, `onTrader`, `setting`), `CORE-CALENDAR`, helpers |
| `PLUGIN-PAPER-RESET` | [src/plugins/paper-reset](src/plugins/paper-reset) | Reset the paper statistics or start a fresh paper account. Paper only. On by default. | `PM-API` (`route`, `status`, `onTrader`, `chatCommand`), helpers |
| `PLUGIN-TRADE-CFD` | [src/plugins/trade-cfd](src/plugins/trade-cfd) | Long and short in paper and backtests, leverage for stocks on the Open a position form. Off by default. | `PM-API` (`direction`, `leverage`, `setting`) |

## Keeping this page true

This page changes in the same commit as the code it describes. When a plugin or a core module is added, removed,
renamed, moved or gets new dependencies:

1. Add, remove or edit its box in the diagram, inside the right subgraph (plugins: the subgraph of their `group`).
2. Add, remove or edit its `click` line; the path must exist.
3. Add, remove or edit its row in the table, with the same ID.
4. Update the arrows and the Dependencies column from its real imports and API calls.
