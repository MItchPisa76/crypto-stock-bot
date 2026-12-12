# crypto-stock-bot

Local automated trading system for **crypto + stocks** with a modern **dark-mode web dashboard**.

Starts in pure paper/simulation mode. Designed so you can later switch to live with minimal changes.

## Features
- Real-time WebSocket klines (Binance)
- Heartbeat + stale connection monitoring
- Paper trading executor
- Five strategies, chosen per asset: follow the trend (moving-average crossover), breakout, buy dips, trend pullback, squeeze breakout
- **Web Dashboard** (React + dark mode) with Start/Stop and live status
- Custom JavaScript backtester
- Optional news filter: headlines per asset scored by Claude, blocks buys on bad news (off by default)
- Optional calendar and event rules (weekdays, hours, month end, holidays, FOMC / ECB / CPI / jobs report, earnings) that block or shrink new buys, with a test that says whether they help (off by default)
- Stocks through Interactive Brokers, Saxo and Webull (paper first), with a euro or dollar account
- Keys and passwords saved encrypted: on the Connections tab each connection has a **Settings** button (keys, test button, paper or real money per platform); the Configuration section of the Settings tab keeps the master password, the dashboard password and Export to .env

## Quick Start

```bash
cp .env.example .env     # optional: defaults already paper trade
npm start                # installs what is missing, builds the dashboard, starts bot + server
```

Then open **http://localhost:3000**. One command does everything; `npm start` also works on a fresh clone.

| Command | What it does |
|---|---|
| `npm start` | Bot + server + dashboard (add `-- --open` to open the browser) |
| `npm run demo` | Same, with made-up market data: no keys, no internet |
| `npm run stop` | Stops the running bot, also one running in the background after a Telegram `/reset` (it saves the account first) |
| `npm run dev` | Backend restarts on code changes and the dashboard hot-reloads (http://localhost:5173) |
| `npm run bot` | Terminal only, no dashboard |
| `npm run setup` | Install both sets of dependencies without starting |

## Dashboard
- **Asset list** with live price, signal and open-position profit for every asset (any exchange, plus stocks). **Select** at its top turns on check boxes: pick several assets (or **Select all**), choose a strategy under the list and **Use it on N assets** gives them all that strategy, one after the other (an asset that fails is named and the others still change).
- **Top bar**: the version under the name, and next to it how long the bot has run (*up 3 h 12 min*; hover for the start time).
- **Strip chart** (the `chart-line` plugin, on by default; more chart plugins show up as buttons in the row above the chart, so you switch between them with one click, and your choice is kept in the browser): price with its two averages on graph paper, buy/sell markers, the open position's stop-loss and target, RSI underneath; the strategy lines, RSI and the buy/sell markers each have an on/off button in that row; hover or touch to read any candle. The `chart-candles` plugin (on by default) adds a **Candles chart** to that picker: red and green candles, Bollinger bands (20, 2), a trend channel (a straight line fitted through the last 50 closes with a band around it, and the trend per candle in words and %), EMA 20 / 50, MACD (12, 26, 9) in the lower strip (off: RSI) and volume bars where the platform sends volume. Each has an on/off button in the row above the chart, remembered in this browser; hover a candle for its open, high, low and close and the tools' values. The candles chart's price scale has **Auto zoom** (on by default): it fits the candles, so a coin at 40 000 that moves by 50 still fills the chart; the stop, target and bands may then sit past the edge, shown as an arrow tag. Zoom by hand with the + / − buttons on the chart, the mouse wheel over the price axis or a drag on it; **Fit** (or a double-click on the axis) goes back. Both charts also have a **Settings** button on the Plugins tab: show that chart, and pick what it draws.
- **Approval tickets**: in "Ask first" mode each buy or sell waits for you, with a countdown and a warning if the price moved since the signal.
- **Controls**: Auto / Ask first / Alerts only, leverage (up to your ceiling), start/stop, close a single position, and a hold-to-confirm button that closes everything and halts trading.
- **Open a position yourself** (Portfolio tab, **Open a position**; or `POST /api/open {"symbol": "binance:BTC/USDT", "value": 1500, "stopLossPct": 0.03, "takeProfitPct": 0.06, "trailingStopPct": 0, "leverage": 3}`, add `"short": true` for a short): pick an asset, the direction (**Buy (long)** or, while the `trade-cfd` plugin is on, **Sell short**; it starts on short for an asset the plugin trades short only; the form shows the stop-loss and take-profit prices, above and below, and the price at which a short is liquidated, at 1x too; a short's take-profit must be under 100%), an amount in dollars (prefilled with the size the bot would buy), the leverage (1x up to the leverage ceiling, prefilled with the dashboard's leverage; for crypto and forex, and for stocks too while the `trade-cfd` plugin is on, as with a stock CFD; otherwise the form says why it stays 1x), and the stop-loss, take-profit and trailing stop (prefilled from your settings, 0 = off). The form shows the quantity, the fee, what you would lose at the stop and, with leverage, the margin used and the liquidation price (with a warning when liquidation would come before the stop). While the form is open its price follows the live updates, and so do the quantity, the stop-loss and take-profit prices and the liquidation price it shows. It buys on the paper account at the latest price; the position is marked "By you" and is then managed like the bot's own (stops, target and the strategy's sell signal can close it). It is refused while trading is halted, at the open-position limit, beyond your cash, or for an asset on real money. With the `view-orbit` plugin on, the form shows an **orbit preview** of that asset: the price as the middle ring, the stop-loss, trailing stop and liquidation inside, fees covered (about) and the take-profit outside, at their real distances and redrawn as you change the form (the bold ring is the stop that would sell first). The middle ring is the price the form uses (fetched when the form opens, and again when you change the asset, leverage or direction); the planet is the live price and moves with every update while the form is open: outwards, in green, as the trade would gain, inwards, in red, as it would lose, with the move in the list. Where the asset can be sold short (the `trade-cfd` plugin) or is a CFD, the preview says the action on top: **Buy (long)** or **Sell (short)**.
- **Settings**: risk limits as sliders (position size, stop-loss, take-profit, trailing stop, daily loss and drawdown limits) that apply immediately, with reset to the default.
- **Backtest results**: **Compare strategies** runs every strategy on the selected asset's past prices (3 months, 1 year or 2 years at its candle size) and shows return, the most recent third, worst drop, trades, win rate and Sharpe next to buy and hold, the equity curve of each, and a button to use one. You can also drop the file made by `npm run backtest -- ... --json result.json` to see metrics, the equity curve with drawdown, trades and walk-forward windows.
- **Strategy under the chart**: the shown asset's strategy (pick one) and its own option values (**Save for …**, **Back to default**, **Backtest it**); empty fields use the defaults.
- **Strategies tab**: the defaults: every strategy with its description, the assets using it and its **Default options** for every asset using it. With every strategy plugin off it says so and links to the Plugins tab. The Settings tab links here.
- **Strategy per asset** (under the chart, or `POST /api/assets/strategy {"id": "binance:BTC/USDT", "name": "breakout"}`): see [Strategies](#strategies). Saved across restarts; `null` goes back to `STRATEGY`. An open position is kept and closed by the new strategy's rules or its stops; pending approvals for that asset are dropped.
- The version (from `package.json`, shown next to the title) appears in the top bar; if the dashboard was built for an older version than the running bot it shows "Rebuild needed".
- Light, warm (cream paper, brown ink, terracotta accents) and dark themes: the round button at the end of the top bar cycles through them and the choice is remembered in the browser; without a choice it follows the system's light or dark setting. Works on a phone. If you set `DASHBOARD_TOKEN`, the dashboard asks for it once.
- **Candle size** (buttons above the chart, or `POST /api/assets/timeframe {"id": "binance:BTC/USDT", "timeframe": "15m"}`): 1m, 5m, 15m, 30m, 1h, 4h or 1d per asset. The bot reloads that asset's history at the new size; signals use the new candles, open positions and their stops are kept. The choice is saved across restarts and beats `TIMEFRAME` and per-asset overrides; `null` goes back to the configured size.
- **Refresh rate** (top bar, `REFRESH_SECONDS`, or `POST /api/settings {"refreshSeconds": 2}`): how often the live price, account value and stops update. Binance streams the forming candle; the others are polled, each as fast as its request limits allow: other crypto exchanges and OANDA forex down to every second, Alpaca stocks every 3 seconds (200 requests a minute for all assets), eToro one request a second shared by its assets (with 3 eToro assets each gets a new price about every 3 seconds), the other brokers every 3 seconds. The Connections tab says how often each platform is asked and, when its limit makes it slower, how often it really updates. Stops and targets are checked on every update; buy and sell signals still use closed candles only.
- **Add / remove assets** with the Add asset button. The list is saved in `data/assets.json`; delete that file to go back to `ASSETS`.
  - **Pick from the exchange's own list.** Choosing an exchange (Crypto), Alpaca (Stock) or Forex loads the assets it really offers: a search box over a scrollable list. Each row shows the coin or company name, the quote currency and, when the exchange gives them, the last price with its 24h change, the 24h traded value, the 24h low and high, the trading fee per buy or sell, the smallest order the exchange accepts and the opening hours (crypto 24/7; stocks Monday to Friday 9:30 to 16:00 New York time, with the listing exchange and whether fractional shares are possible; forex Sunday 17:00 to Friday 17:00 New York time) with an Open / Closed tag. Above the list, a short panel says which server the prices come from (for example Binance's live stream, Alpaca's IEX or SIP feed, OANDA practice or live), its connection state when the bot already watches something there, and whether the market is open now, with the next opening or closing in your own time (Alpaca's calendar, so holidays included, when the keys are set). Filters: quote currency (from what the exchange lists), **Spot only** (on by default: hides leveraged tokens such as BTCUP or ETH3L and markets that are not trading; futures, swaps and options are never listed because the bot buys spot), **Available only** (off by default: hides the assets already in your list and markets that are not trading, so only what you can still add is shown), **Most traded** or **A to Z**, and the number of matches. Rows already in your list show **Added**. Tick several rows to add them in one go: they are added one after the other with progress, and one that fails shows its reason and stays ticked without stopping the others. Keyboard: arrow keys move, Enter ticks, Escape clears the search (a second Escape closes). The last exchange, broker and type you used are remembered in the browser.
  - **Type it yourself** for anything not in the list, or when the list cannot be loaded; it checks the pair as before. IBKR, Saxo and Webull have no full list yet and keep their **Search**; forex shows a short list of common pairs (OANDA offers more: type them).
  - **Where the lists come from** (`GET /api/markets/:exchange` → `{ exchange, updatedAt, assets: [{ id, symbol, base, quote, type, name, volume24h, volumeUsd, active, added, last, change24h, high24h, low24h, takerFee, makerFee, minCost, minAmount, exchange, fractionable }], volume, note, stale, hours: { always, open, nextOpen, nextClose, hours, holidays }, server: { name, how, status } }`, no token needed, like the other read endpoints): crypto from the exchange's public market list (ccxt `loadMarkets`, on a connection made without any keys, so no private endpoint is ever called) plus one public price call for the 24h volumes on exchanges that answer it in one go (otherwise the list is A to Z); stocks from Alpaca's assets list (active, tradable US stocks, not OTC; needs the Alpaca keys, and without them the dialog says so and offers Type it yourself). Each list is kept about an hour in memory and in `data/markets/`, but a list saved by an earlier run is downloaded again the first time it is asked for after a start (and the broker lists, such as eToro's, are downloaded in the background right at start); the saved copy is shown only if that download fails (an old copy with nothing in it is not shown: the dialog gives the reason, with **Try again**). Keys saved in the Configuration section of the Settings tab are used only once unlocked with the master password: until then a list that needs them says so, and unlocking or saving keys downloads the broker lists (eToro) again at once. Opening the dialog twice downloads it once, and a failure is remembered for a minute. When an exchange cannot be reached the dialog gives the reason in plain words (for example *refuses connections from where you are (blocked in your country or region)*, *did not answer in time*), with **Try again** and **Type it yourself**; an older saved list is shown instead when there is one. Symbols and names from exchanges are checked against strict patterns before use. Demo mode serves made-up lists. While the dashboard waits for a server (the list, an asset's price history, the price for a manual buy) it says what it is waiting for and from where, and after 5 s counts the seconds and explains that some servers allow only a few requests a minute.
- **Survives restarts.** Cash, open positions, trade history, the account chart, risk limits (peak, today's start, a halt) and your dashboard settings are saved in `data/state.json` a moment after every change and on shutdown. On the next start the bot picks up where it left off, starts trading again if it was running, and checks open positions' stop-loss / take-profit against the candles that closed while it was off. Changing `STARTING_EQUITY` starts a fresh paper account with the new amount (settings are kept and the old account is backed up as `data/state-<time>.json`). Pending approvals are not kept. Delete `data/state.json` (or set `STATE_FILE`) to start over with a fresh account. Demo mode never saves.
- **Fees** are shown in the summary, per trade and in Settings.
- **Portfolio tab**: the account value chart on top, then one table with the open positions (first, marked green at the left) and the closed trades. Filters for open / closed, asset, long / short and gains / losses, and headers that sort (asset, opened, closed, profit, change, fees: click again to flip, a third time for the normal order). Each row has **Inspect** (all the properties; a closed trade's details), **Chart** (shows the asset in the chart above) and, for an open position, **Close**. The chart's trade dots and the rows are linked: point at a dot or a row and the other is marked; click a dot and the table scrolls to its row (clearing a filter that hides it); click a row and the chart moves to its dot. The newest 200 closed trades are drawn; filter or sort to find older ones. A saved choice of the old Positions, Account value or Trades tab opens Portfolio.
- **Account value history** (Portfolio tab, or click the small chart in the summary; `GET /api/equity?from=&to=&points=`): a chart you can drag or swipe back in time, zoom with the mouse wheel or a pinch, or move with the arrow and plus/minus keys, with 1h / 1d / 1w / 1m / All buttons and **Back to now**. Hover for the value, the change since the left edge, and the low/high inside that point; dots are closed trades. It keeps one point per minute for the last 7 days and one per hour for up to 2 years, saved in `data/state.history.json` (at most once a minute; a new `STARTING_EQUITY` backs it up and starts a fresh chart). Older versions' short history is imported on the first start.
The tabs (Portfolio, Settings, Strategies, News, Calendar, Connections, Backtest results, Plugins) are below the price chart. **Configuration** (master password, dashboard password, Export to .env) is the last section of the Settings tab. The top bar has two shortcuts: the connections chip opens the Connections tab, **⚙ Configuration** opens the Settings tab and scrolls to that section. A saved choice of the old Configuration tab opens Settings.

- **Fees of open positions**: the positions table and the position properties show the fee paid on the buy and, for paper positions, about what selling now would cost (`entryFee` and `sellFee` in the status, account currency; same fee rules as the sale, slippage included). The profit shown is still before fees; **Fees covered at** is the price where it would be after both fees.
- **Long and short** (`trade-cfd` plugin, off by default: switch it on in the Plugins tab and restart): an asset can also go **short**, as with a CFD: it sells first and buys back later, so it gains when the price falls. A short opens when the strategy would sell and closes (covers) when it would buy; its stop-loss and trailing stop are above the price it sold at, its take-profit below, and with leverage it is liquidated if the price rises too far. With the plugin on, the **Open a position** form can also sell short and offers leverage for stocks (paper). Choose **Long only**, **Short only** or **Long and short** for every asset and for each asset (trade-cfd → **Settings**, or `CFD_DIRECTION` in `.env`). Shorts show a **Short** tag in the asset list, the positions and the trades, and alerts say *Short* / *Covered*. The chart marks a short's entry with a down triangle (*Sold short*) and its exit with an up one (*Bought back*); its stop line sits above the price and only moves down; the positions show **Entry** / **Exit** prices; the Orbit draws a short as a mirror image, so it moves out towards the take-profit as the price falls and in towards the stop as it rises. Paper trading and backtests only (`npm run backtest -- --direction both`): real money stays long.
- **Paper vs real money** (`live-twin` plugin, off by default: switch it on in the Plugins tab and restart): each real-money buy gets a paper twin, bought at the signal price with the paper slippage and fee, with the same stop-loss, take-profit and trailing stop, and fed the same prices; it never touches your paper account. When the real trade and its twin differ by more than the limits in live-twin → **Settings** (price 0.2%, fee rate 0.05 points, result 0.5 points by default), the trade is marked **Paper ≠ real** in the Portfolio table and **Inspect** says why: a fill worse than the signal (slippage, or a late fill and by how many seconds), a fee different from the paper fee (with the fee to set), an exchange stop that filled under its price, an exit only one of them made (for example the exchange stop hit by a spike the bot's prices did not show, or a stop placed from a different fill price), or a real order that failed. Prices and results are compared per unit, because real orders are sized from the real-money maximum order. Optionally each flagged trade is sent as an alert. `GET /api/live-twin` gives the pairs. Display only: real orders are not changed.
- **Current stop** (`stop-display` plugin, on by default): a trailing stop follows the price up, and after the take-profit the stop is raised, so the stop the bot really sells at can be above the first stop-loss. The price chart draws it as a red line that steps up with each new high, labelled **Trailing stop …** (the first stop-loss stays as a faint dotted **First stop** line; past steps come from closing prices, the last one is exact); the positions table and the position properties show it marked *trailing* or *after the take-profit*; Telegram `/info` adds **Sells now at … (the trailing stop, raised from …)**. Each of the three can be switched off on the Plugins tab (stop-display → **Settings**). Display only: the stops themselves do not change.
- **Chart panel**: when the selected asset's market is closed, a **Market closed** label next to the price says when it opens; when its server does not answer, a red line above the chart says so in plain words, with a link to the Connections tab.
- **Orbit** (the last tab, an optional animated view from the `view-orbit` plugin, on by default; switch it off on the Plugins tab; the same view for the shown asset alone is also a chart under the asset: **Orbit** in the chart switch next to Line chart and Candles chart, to watch one trade; the view itself only has **Pause**: its **Lightning**, **Trail** and **Speed** choices and a short how-to-read-it are in the plugin's **Settings** on the Plugins tab, and its Now line there shows the speed, trail and lightning): the assets you watch without a position are gray and circle on the buy price ring; every open position circles the center in color. The open positions share the circle at equal distances (three positions are a third of a turn apart, in the order of their names; they spread out again when one opens or closes) and all turn together: by default one turn lasts one candle, of the longest candle size on the orbit (the open positions' assets, else every watched asset: with 5m and 1h assets, one turn per hour). Under **Speed** (Settings on the Plugins tab) you can pick a custom speed instead, from 30 seconds to 15 minutes per turn (saved in this browser; **Pause** stops it, and it starts paused if your system asks for reduced motion). The planet's size shows its ETA: the longer the estimated time to its take-profit or stop-loss, the bigger it is (the usual size when there is no clear direction). Its distance from the center shows where the price is on a scale that is the same for every trade: inner red ring = the stop the bot really sells at now (the fixed stop-loss, or the trailing stop once it has followed the price up), middle ring = its buy price, outer green ring = its take-profit, with the price placed in proportion between them (halfway between the buy price and the take-profit = halfway between the two rings). Past the take-profit it moves just outside the outer ring. A short amber mark on each position's line, just outside the buy price ring, is its **Fees covered** price, where selling would cover the buy and sell fees: past it the gain is real (paper positions; each position has its own mark, since its fees and take-profit differ; point at the mark for the price). A position without a stop-loss or take-profit uses the other one mirrored around the buy price. When a trailing or raised stop has climbed above the buy price (profit protected), a short red mark on the position's line shows where it sits. Green = in profit with the fees covered, light green = in profit but the gain does not cover the fees yet (paper positions, below their Fees covered price), red = at a loss, an amber outline = real money. At each refresh every asset flashes a small lightning with a ring that fades in under a second: green if its price went up since the previous refresh, red if it went down (the same meaning as the 🟢 / 🔴 Telegram alerts; no change keeps the last color; paused, it stays lit until the next refresh). Make it your own under **Lightning** above the view: on or off, shape (bolt and ring, bolt only, ring only), every asset or open positions only, the up and down colors, size (50–200%) and how long it lasts (0.2–3 s); saved in this browser, **Back to default** restores it. Each body leaves a **tail** of its past prices (candle closes from the bot plus every live update), on the same rings and turning with it, fading towards the oldest end: an open position's tail covers its whole life, from when it opened (in the position's color; time runs at the orbit's speed, squeezed into 330° when longer); an asset you only watch has a gray tail for the time of **Tail of the assets you watch** (0 = off, up to 360° of the orbit, that is one full turn = one candle at the default speed; default 90°; saved in this browser), drawn outside its dot where the price was higher then and inside where it was lower. In the **Open a position** form the planet's tail starts when the form opens (and again when you change the asset or the direction). Point at an open position (or Tab to it) to see only its tail, and a card with its price and profit, the buy price, the highest and lowest price since the buy, the trend (a line through the last 12 closed candles and the latest price: rising, falling or flat, with the change and how many minutes it covers), the **ETA** (estimated time to the take-profit when rising or to the stop-loss when falling, at the trend's current pace: an estimate, not a forecast) and its stop ("Trailing stop … (raised from …)" when it moved) and take-profit; the whole view holds still while you point. **Click** an open position for all its properties (paper or real money, size, buy price, profit, where the fees are covered, stop-loss, take-profit, trailing stop, let-it-run, highest and lowest, leverage) with **Close position** and **Show in chart**; click a gray asset without a position to open a new one (the open-position form, with that asset already picked).
- **Connections** (tab, and the *All connected* / *N connection problems* chip in the top bar, shown as *Connections* while the bot is stopped; `GET /api/connections`): one line per server: market data per exchange (Binance stream, polled exchanges, Alpaca, OANDA) with each asset, real-money order connections, and email / Telegram. Shows connected, no answer lately, not connected, market closed or off, the time of the last answer, and the reason in plain language (hover for the raw error). **Check now** (`POST /api/connections/check`) asks every server for its latest candles and shows how long it took, also while the bot is stopped.

## Behavior, risk and leverage (new)
- **Behavior** (`BEHAVIOR` or `POST /api/settings`): `auto` trades alone, `approve` waits for you (`/api/pending/:id/approve`), `signals` only logs.
- **Risk**: per-trade risk sizing, stop-loss / take-profit on every position, daily loss limit, max-drawdown kill switch, a limit per market, `/api/panic` to close everything.
  - **Position size**: a stop-out loses `RISK_PER_TRADE_PCT` of the account *including* the fee on both sides and slippage on both fills. The size is then capped by `MAX_POSITION_PCT`, the cash, and the market limit; Settings shows the next buy's size, which limit decided it, and what a stop-out would really cost (with the defaults the 25% position cap decides, so a stop-out costs about 0.56%, not 1%).
  - **Stop distance**: fixed `STOP_LOSS_PCT`, or `STOP_ATR_MULT` x the average true range of `ATR_PERIOD` (14) candles, kept between 0.2% and 50% (wider when prices swing more). Used for paper trades and backtests; real-money positions keep the fixed stop.
  - **Most in one market**: `MAX_GROUP_EXPOSURE_PCT` (default 0.5, 1 = off) caps all open crypto positions together, and the same for stocks and for forex, as a share of the account (full position value with leverage). Coins tend to move together.
  - **Daily loss limit**: the day starts at midnight in `TIMEZONE` (default: `DAILY_SUMMARY_TZ`, `TZ`, else the computer's time zone), the same day as the daily summary. The real-money desk keeps its own daily cap on the UTC day.
  - **Resume**: after a drawdown or daily-loss halt, Resume measures both limits again from the account value at that moment (before, the old peak halted it again on the next price).
  - **Re-entry**: after a position closes (signal, stop, target, by you), the bot waits for the buy signal to go away once before buying the same asset again. Every strategy.
- **Leverage**: chosen at runtime (`POST /api/settings {"leverage": 2}`), default 1x, always clamped to `MAX_LEVERAGE_CEILING`. Paper/testnet only; isolated-margin model with liquidation.
- **Several coins**: `SYMBOLS=BTC/USDT,ETH/USDT,SOL/USDT`.
- Server binds to `127.0.0.1`; set `DASHBOARD_TOKEN` to require `X-Auth-Token` on control endpoints.
- `npm test` runs the unit tests.

### Commissions
Every buy and sell pays a fee. The rate comes from, in order: a per-asset override, `FEES` (per exchange, e.g. `{"kraken":0.0026}`), `STOCK_FEE_PCT` for stocks, `FEE_PCT` if you set it, the fee the exchange reports, a built-in table of typical taker fees (Binance 0.1%, Kraken 0.26%, Coinbase 1.2% ...), else 0.1%. Alpaca stocks are commission free, but sells pay the US regulatory fees Alpaca passes on: the SEC fee (`STOCK_SEC_FEE_PCT`, default 0.00206% of the sale) and the FINRA trading activity fee (`STOCK_TAF_PER_SHARE`, default $0.000195 per share, at most `STOCK_TAF_MAX` $9.79), each rounded up to the cent. Forex has no commission: each buy and sell pays half the live bid/ask spread OANDA reports (until the first price arrives, half a typical EUR/USD spread). Slippage (`SLIPPAGE_PCT`, or `FOREX_SLIPPAGE_PCT` for forex) is charged on top.

### Exchanges and stocks
`ASSETS=binance:BTC/USDT,bybit:ETH/USDT,kraken:SOL/USD,alpaca:AAPL` - any [ccxt](https://github.com/ccxt/ccxt) exchange (Binance uses a real-time WebSocket, the others are polled) plus Alpaca stocks (market-hours aware, 1x only, no commission) and, optionally, forex pairs from OANDA (`oanda:EUR/USD`, needs a free practice-account `OANDA_API_TOKEN`; without it forex is off: saved currency pairs are kept in the list but not loaded, and the Forex tab of **Add an asset** explains how to turn it on; `FOREX_ENABLED=false` hides it even with a token; no polling over the Friday 5 pm to Sunday 5 pm New York weekend; leverage works as for crypto). Paper trading only needs public market data, so exchange keys are not required; Alpaca needs paper keys for its data API. An asset that fails to load is disabled without stopping the others.

### Strategies
All five read closed candles only, are long only (with the `trade-cfd` plugin a sell signal can open a short in paper), and use the same stop-loss, take-profit, trailing stop and position sizing. Pick one with `STRATEGY` (default `crossover`), per asset in `bot.config.json` (`"strategy": {"name": "dip"}`), or in the dashboard.

Each strategy is a plugin (`strategy-crossover`, `strategy-breakout`, `strategy-dip`, `strategy-trend-pullback`, `strategy-squeeze`, all on by default, in the Strategies section of the Plugins tab), so you can switch one off or add your own. An asset whose strategy is off uses `crossover` (or the first strategy that is on); its saved choice is kept and comes back when you switch the plugin on again. With every strategy plugin off, the assets only watch prices: no buys and no signal sales (stops and take-profits still work). The backtester loads the same strategy plugins. To write your own (or ask Claude Code to): `npm run strategy:new -- my-idea`, see [docs/strategies.md](docs/strategies.md).

**Options.** Each strategy lists its options (periods, filters, levels). Change them for every asset using a strategy (its defaults) or for one asset only (`POST /api/strategies/options {"strategy": "crossover", "values": {"fastPeriod": 12}}`, add `"id": "binance:BTC/USDT"` for one asset; `"values": {}` goes back to the defaults; `GET /api/strategies` lists strategies, options, defaults and assets). A value is checked against the option's limits. Weakest first: the strategy's own default < `.env` / `"strategy"` in `bot.config.json` < the dashboard default < the asset's `"strategy"` in `bot.config.json` < the asset's own dashboard value. Saved across restarts (kept even while a strategy's plugin is off). After a change the assets concerned re-read their history with the new values (an open position is kept). Compare strategies and Test filters use each strategy's values on that asset; the command line does so with `--saved`.

| Name | Buys | Sells | Good at | Weak at |
|---|---|---|---|---|
| `crossover` (follow the trend) | the fast average is above the slow one, within `ENTRY_WINDOW` (5) candles of the cross, with a gap of at least `MIN_GAP` (0.25) x the average candle move | the fast average is below the slow one (or RSI exit) | long trends | sideways markets: many small losses |
| `breakout` | the close is above the highest close of the last `BREAKOUT_ENTRY` (20) candles, optionally only above EMA(`BREAKOUT_TREND`) | the close is below the lowest close of the last `BREAKOUT_EXIT` (10) | big moves | false breakouts; wins rarely |
| `dip` (buy dips) | in an uptrend (above EMA(`DIP_TREND`), 200), RSI(`DIP_RSI_PERIOD`, 2) at or below `DIP_BUY_BELOW` (10) | RSI reaches `DIP_SELL_ABOVE` (70) or the close is above SMA(`DIP_EXIT_PERIOD`, 5) | rising markets with pullbacks | crashes; small frequent gains, rare large losses |
| `trend-pullback` | a clear uptrend (close 0.2 % above EMA 100, the EMA higher than 10 candles ago), not sideways (efficiency ratio of 20 candles at least 0.15), RSI(7) under 40 in the last 8 candles and the close back above EMA 20 | the mirrored downtrend setup; otherwise the stop, trailing stop or take-profit | trends with pullbacks; in long and short both sides use the same filters | few trades; sharp reversals (counts on the stops); a sell needs a bounce first |
| `squeeze` (squeeze breakout, made with oil in mind) | after a quiet spell (Bollinger(20, 2) width under 65 % of its usual width in the last 120 candles, at most 6 candles ago), the close above the upper band and above EMA 50 | the mirrored breakout down; otherwise the stop, trailing stop or take-profit | markets that go quiet before news and then move hard (oil before OPEC or the weekly inventory report) | false breakouts; gaps over the weekend; wins rarely, needs a trailing stop |

None of them is guaranteed to make money. Compare them on your own history (dashboard or `npm run compare`) and check a walk-forward test before trusting one.

### Custom parameters
- **Strategy**: `STRATEGY` (crossover/breakout/dip). Crossover: `STRATEGY_TYPE` (sma/ema), fast/slow periods, `ENTRY_WINDOW` (buy up to N candles after the cross while the filters pass; 1 = the cross candle only), `MIN_GAP` / `GAP_PERIOD` (skip weak crosses; 0 = off), `TREND_PERIOD` (EMA trend filter), `RSI_BUY_MAX`, `RSI_EXIT`, `EXIT_ON_CROSS`. Breakout: `BREAKOUT_ENTRY`, `BREAKOUT_EXIT`, `BREAKOUT_TREND`. Dip: `DIP_TREND`, `DIP_RSI_PERIOD`, `DIP_BUY_BELOW`, `DIP_SELL_ABOVE`, `DIP_EXIT_PERIOD`. Trend pullback and squeeze breakout: their options on the Strategies tab (no `.env` names). All: `COOLDOWN_CANDLES`.
- **Risk**: risk per trade, stop-loss (`STOP_LOSS_PCT` or `STOP_ATR_MULT`), take-profit, `TRAILING_STOP_PCT`, max open positions, `MAX_GROUP_EXPOSURE_PCT`, daily loss / drawdown limits, fees, slippage, `TIMEZONE`.
- **Let it run past the take-profit** (Settings → *Let it run past the take-profit*, `TAKE_PROFIT_RUN_PCT`, backtest `--take-profit-run 0.01`; off by default): when the price reaches the take-profit the bot does not sell; it keeps the position while the price goes on rising and sells at the first drop of this size from the highest price since, and never below the take-profit price. Example: buy at 100, take-profit 4%, run 1%: at 104 it holds, the price climbs to 108, then it sells when the price falls to 106.92. Like the trailing stop, it reacts to highs from earlier candles (or ticks), so a candle's own high never sells it on the same candle. The trade shows as *Take-profit, after the rise*. It applies to paper, backtests and real-money positions. For real money the bot sells at market on the drop, and also raises the stop order on the exchange to the same level (first to the take-profit price, then following the high; at most one change every 30 seconds and only for a rise of at least 0.2%, like the trailing stop), so if the bot stops or loses the connection the profit is still protected by the exchange. A crypto stop sits on the exchange as a stop-limit 1% under the trigger, so a fast fall can fill lower or skip it (the bot's check then sells at market).
- **Per asset**: copy `bot.config.example.json` to `bot.config.json` (or use `ASSET_OVERRIDES` JSON) to give each asset its own timeframe, strategy and risk values.
- **While running**: `POST /api/settings {"risk": {"stopLossPct": 0.03, "trailingStopPct": 0.02}}` (validated ranges; `null` resets a value). Runtime values override file/env values for new positions.
- Priority: defaults/env < `bot.config.json` < per-asset overrides < runtime settings.

> Everything trades on paper unless you switch an asset to real money (below).

### Email alerts (Gmail or any SMTP)
Get an email when the bot buys or sells (including stop-loss, take-profit and trailing stop, paper or real), when an order waits for your approval ("Ask first"), or when a signal fires in "Alerts only" mode.

1. Turn on 2-Step Verification on your Google account, then create an **app password** (Google account → Security → 2-Step Verification → App passwords). Your normal Gmail password does not work over SMTP.
2. Add to `.env` and restart:
   ```
   SMTP_USER=you@gmail.com
   SMTP_PASS=abcd efgh ijkl mnop   # the app password (spaces are ignored)
   EMAIL_TO=you@gmail.com          # optional, defaults to SMTP_USER; several addresses: a,b
   ```
3. In the dashboard (Plugins tab → notify-email → **Settings**) switch the emails on or off, pick the events and send a test email. The choice is saved across restarts.

Each email ends with the latest account value, like Telegram messages. Alerts a few seconds apart arrive in one email (`EMAIL_BATCH_SECONDS`, default 10) and at most `EMAIL_MAX_PER_HOUR` (default 20) emails go out an hour; skipped alerts are counted in the next email. Other providers: set `SMTP_HOST` and `SMTP_PORT` (465 = SSL, 587 = STARTTLS). `EMAIL_ALERTS=false` starts with emails off, `EMAIL_EVENTS=trade,approval,signal` sets the default events, `DASHBOARD_URL` adds a link. A failed email never affects trading; the error is logged and shown in Settings. Email alerts are the `notify-email` plugin: `PLUGINS_DISABLED=notify-email` removes them.

### Telegram alerts
The same alerts (buys and sells, orders waiting for approval, alerts-only signals) as Telegram messages, usually within a few seconds. Telegram (alerts, profit alerts, commands, `/reset`) is the `notify-telegram` plugin: `PLUGINS_DISABLED=notify-telegram` removes it.

1. In Telegram, open **@BotFather**, send `/newbot` and follow the steps. It gives you a token like `123456789:AAH...`.
2. Add `TELEGRAM_BOT_TOKEN=<that token>` to `.env` and restart.
3. Open your new bot in Telegram and send it any message (for example `/start`).
4. In the dashboard (Plugins tab → notify-telegram → **Settings**) press **Connect**: the bot finds your chat, saves it and sends a confirmation. Then pick the events and send a test message.

Every Telegram message (and every email) ends with the latest account value (worked out when the message is sent), for example: *Account value $10,445.85 (+$445.85, +4.46% since the start), cash $8,200.00, 2 open positions.* With assets on real money it also shows today's real-money result.

To send to a group or channel, add the bot there, post a message and press Connect, or set `TELEGRAM_CHAT_ID` (it wins over Connect). Alerts a few seconds apart arrive in one message (`TELEGRAM_BATCH_SECONDS`, default 3), at most `TELEGRAM_MAX_PER_HOUR` (default 60) per hour. `TELEGRAM_ALERTS=false` starts with them off; `TELEGRAM_EVENTS=trade,approval,signal` sets the default events. Keep the token secret: anyone with it can send messages as your bot.

#### Telegram commands
Once connected, you can also control the bot from the same chat (the commands appear in Telegram's **/** menu):

| Command | What it does |
|---|---|
| `/list` | Every asset the bot watches: open positions first (profit so far), then the others with their price, last signal and any order waiting for approval. Also the account value, whether the bot is running and the mode |
| `/info BTC` | One asset: for a position, size, entry, price now, profit, stop-loss, take-profit, trailing stop; otherwise its price and signal. Plus the strategy and news score. `/list` has a tappable `/info_btc` link per asset; `/info` alone lists them |
| `/stop BTC` | Closes that position now at the latest price (a real-money position is sold on the exchange). `/stop` alone lists the open positions |
| `/stop_all` (or `/stop-all`, `/stop all`) | Closes every position and halts new buys, like the dashboard's panic button. Asks you to send `/confirm` within 60 seconds. Resume in the dashboard. |
| `/mode` | Shows the mode. `/mode automatic`, `/mode ask` or `/mode notify` changes it; automatic asks for `/confirm` |
| `/settings` | Mode, leverage, risk limits, news filter, assets and their strategies |
| `/reset` (or `/update`) | Updates and restarts the bot on the computer it runs on. Asks you to send `/confirm` within 60 seconds; 5 seconds later a bash command runs, in the bot's folder: `git pull`, `npm install`, `cd client`, `npm install`, `cd ..`, then stops the old bot and runs `npm start` (with `-- --demo` if it runs in demo). Stopping the old bot means its whole `npm start` (also a `npm run dev` with its auto-restart), forced after 30 seconds if needed; `npm start` runs only once the port is free again (a leftover copy of the bot from the same folder is stopped too; another program on the port is never touched, and if it keeps the port the update stops there and says so in `data/reset.log`). If a step before the restart fails, the bot keeps running the current version and sends you the end of the log. When the new bot is up it writes *Bot restarted after /reset* with its version. Output goes to `data/reset.log`. The restarted bot runs in the background (its output also goes to that log), not in the terminal it was first started from: to stop it, run `npm run stop` (then `npm start` brings it back in your terminal). Starting a second copy while one runs is refused with a message saying so (the port is taken); nothing is traded or changed by the second copy. Open positions and settings are saved on the way down and come back; real-money positions keep their stop on the exchange while it restarts. Needs bash and a git clone (Linux, macOS, WSL; not plain Windows). Only the connected chat can use it. |
| `/reset_stats` | Resets the paper statistics (see *Reset the paper account* below). Asks for `/confirm` |
| `/fresh_account` | Starts a fresh paper account (see below). Asks for `/confirm` |
| `/help` | The list of commands |

A position can be named by its coin or stock (`BTC`), its pair (`BTC/USDT`) or its full id (`binance:BTC/USDT`); if a name fits several, the bot lists them. Plain text in your private chat with the bot gets a pointer to `/help`. Only the connected chat is obeyed (commands from any other chat are ignored and logged), and commands sent while the bot was off are not replayed. In a group, anyone in the group can send commands. `TELEGRAM_COMMANDS=false` turns them off. Commands read messages with long polling, so no other program (or webhook) may use the same bot token.

#### Profit alerts with a Close button
Once connected, the bot also messages you when a position crosses a profit line, with a button under the message that closes it (Plugins tab → notify-telegram → **Settings** → *Profit alerts with a Close button*, on by default). Three choices:

| Alert when | Red message | Green message | Button |
|---|---|---|---|
| Losing or winning (recommended, default) | a position falls below −0.1% | a position rises above +0.1% | closes that position |
| Losing, then back | a position falls below −0.1% | it climbs back above −0.1% | closes that position |
| Whole account today | the account is down more than 0.1% since the start of the day (your time zone) | it is up more than 0.1% | closes everything, after a second tap on *Yes, close everything* within 60 seconds |

Both lines can be changed (0.01% to 50%). The profit is (price now / buy price − 1) × leverage, before fees: the same number as the dashboard's position chip, for paper and real-money positions. Each message comes once when the line is crossed; the same one comes again only after the value has moved back by a quarter of the line, so a price sitting on the line does not flood you. When the bot starts (or a position opens) it notes which side of the line it is on without a message. Profit alerts count towards `TELEGRAM_MAX_PER_HOUR`.

The Close button works like `/stop` (a real-money position is sold on the exchange). Only taps from the connected chat are obeyed. A button works once and only for the position it was sent for: if that position was closed (even if a new one was opened on the same asset since), it answers *already closed*. Buttons are kept in memory, so after a restart old buttons answer with a pointer to `/stop`.

### Daily summary
At the end of each day (default 23:55) the bot sends one summary by email and/or Telegram: the account value and the day's change (from the last value before midnight), the day's low and high, today's trades with fees, wins and losses, the best and worst trade, open positions with their profit so far, the real-money result, and whether the bot is running or halted. Switch it on per channel and change the time in the dashboard (Plugins tab → daily-summary → **Settings**), where **Preview today** shows the text and **Send now** sends it right away.

- The day and the time follow `DAILY_SUMMARY_TZ` (default: `TIMEZONE`, then `TZ`, else the computer's time zone), e.g. `DAILY_SUMMARY_TZ=Europe/Rome`. `DAILY_SUMMARY_TIME=23:55` sets the default time, `DAILY_SUMMARY=false` starts with it off.
- It is sent once per day: the day is saved with the state, so a restart does not send it again. If the bot (or computer) was off at that time, it is sent when it starts later the same day; a missed day is not sent the next morning.
- It runs while the dashboard server or terminal bot runs, even with trading stopped. It does not count toward the hourly message limits.
- It is the `daily-summary` plugin: `PLUGINS_DISABLED=daily-summary` removes it (and its row on the Plugins tab).

### News filter (optional, off by default)
The bot can read headlines for each asset, score them (with built-in keyword rules, or optionally with Claude), and block **buys** (never sells) when the news is bad. No Anthropic key is needed.

- **Sources:**
  - Stocks and crypto: Alpaca news (crypto as `BTCUSD`), with the same `ALPACA_API_KEY` / `ALPACA_SECRET_KEY` used for stock prices. A free Alpaca account is enough, even if you only trade crypto.
  - Forex: no news.
- **Scoring:** each headline gets, once per asset:
  - sentiment from −1 to +1 for that asset;
  - relevance from 0 to 1;
  - the event type (earnings, rate decision, hack, delisting, regulation...);
  - the date of a scheduled event, if the headline names one.

  Choose who scores with `NEWS_SCORER`, or in the News tab (saved):
  - `auto` (default): Claude when `ANTHROPIC_API_KEY` is set, otherwise the keyword rules.
  - `keywords`: built-in rules, free and instant, no key. They look for words ("beats estimates", "plunges", "hacked", "downgrade"), for the ticker or coin name in the headline, and for dates such as "on Jan 30" or "Thursday". They read words, not meaning, so the scores are rougher than Claude's.
  - `claude`: the Claude API (`ANTHROPIC_API_KEY`; model `NEWS_MODEL`, default `claude-opus-5-5` at `NEWS_EFFORT=low`). Headlines are sent in batches of `NEWS_BATCH_SIZE` (20), at most `NEWS_MAX_SCORED_PER_HOUR` (200) per hour. If Claude declines a batch, it is retried on Anthropic's recommended fallback model.

  After you switch, headlines from the last `NEWS_LOOKBACK_HOURS` are scored again by the new choice.
- **Caching:** the same story from several sources, or fetched twice, is kept once (matched by its normalized headline, keeping the earliest time). Scores are cached in `data/state.news.json`, so nothing is scored twice. Headlines refresh every `NEWS_REFRESH_MINUTES` (10).
- **Score per asset:** the average sentiment, weighted by relevance and by age. A headline counts half after `NEWS_HALF_LIFE_HOURS` (12) and not at all after `NEWS_LOOKBACK_HOURS` (72); headlines below `NEWS_MIN_RELEVANCE` (0.3) are ignored.
- **A buy is blocked when:**
  - the score is below `NEWS_MIN_SCORE` (−0.3), with at least `NEWS_MIN_WEIGHT` of recent, relevant news; or
  - a high-risk event (`NEWS_HIGH_RISK_EVENTS`) is within `NEWS_HIGH_RISK_HOURS` (24). A dated event (earnings on the 5th) counts that many hours before and after it; an undated one (a hack) counts from its publication.

  The block applies to paper and real-money buys, and an approval waiting for you is checked again when you approve it.
- **Turn it on:** `NEWS_ENABLED=true` fetches, scores and shows the news; `NEWS_FILTER=true` also blocks buys. The **News** tab shows each asset's score, the headlines with their scores, and the blocked buys. It also has the filter switch, the two thresholds and **Refresh now**.
  - In demo mode, `NEWS_ENABLED=true npm run demo` shows made-up, pre-scored headlines, with no keys and no Claude calls.
- **Backtests** (no look-ahead: a buy decided at a candle's close only sees headlines published by that close):
  - `--news <file>` replays your own timestamped, scored headlines: JSON, JSON lines with `publishedAt, headline, symbol, sentiment[, relevance, event, eventAt]`, or the bot's own `data/state.news.json`.
  - `--news-download` downloads Alpaca's news history for the asset (stocks, and crypto as `BTCUSD`) and scores it (`--news-scorer auto|claude|keywords`, default `NEWS_SCORER`). It is cached in `data/news/`. With Claude, it stops if more than `NEWS_MAX_BACKTEST_SCORE` (2000) headlines would need scoring.
  - A single backtest prints the result with and without the filter. `--walkforward` runs each unseen test window with and without it, using the same parameters, and prints both side by side. Thresholds: `--news-min-score`, `--news-high-risk-hours`.
  - Caveat: a model scoring old headlines may know what happened next (the keyword rules cannot). The prompt tells it to judge only from the text, but treat backtested news results with extra care.

### Calendar and events (optional, off by default)
Rules that hold back **new buys** at certain times, on top of whatever strategy an asset uses. They never block a sale, a stop-loss, a take-profit or a trailing stop, and they never loosen a risk limit. Each rule is **off**, **no new buys** (block) or **smaller buys** (for example 50% of the normal size; the smallest size wins when several rules apply, and a block beats any size). Real-money buys can be blocked but are never resized: the real-money order code is unchanged.

Set them in the **Calendar** tab, for all assets or for one asset (an asset's own rule replaces the rule for all assets; `POST /api/settings {"calendar": {"global": {...}, "assets": {"alpaca:AAPL": {...} | null}}}`). Saved across restarts.

| Rule | What it checks |
|---|---|
| Weekdays | the day in your time zone (`TIMEZONE`, e.g. `Europe/Rome`) or in the market's |
| Hours | between / outside two clock times, your time or the market's (a window can cross midnight; daylight saving is followed) |
| First minutes | more than N minutes after the exchange opened (stocks) |
| Turn of the month | inside / outside the last N and first M **trading** days of the month (holidays skipped) |
| Before a holiday | the last N trading days before a market holiday |
| Half days | days the market closes early |
| Economic events | from X minutes before to Y minutes after FOMC, ECB, US CPI and the US jobs report; only for assets the event moves (USD events: US stocks, USD forex pairs, crypto; ECB: euro stocks, EUR pairs, EUR-quoted crypto) |
| Earnings | from N trading days before a company's earnings to the day itself (stocks) |
| After an event | optionally, only the breakout strategy may buy for N hours after one of those events |

On a blocked or smaller buy the asset list and the chart say why (*Blocked: FOMC statement in 40 minutes*), the Calendar tab lists recent decisions, and the log has a `[CALENDAR]` line (once per reason). An approval waiting for you is checked again when you approve it. Manual buys (Open a position) are not affected.

**Today strip** (above the account summary, `GET /api/calendar`): Borsa Italiana and Xetra (always), NYSE / Nasdaq when you watch a US stock, open or closed with the next opening or closing in your time, each one's next holiday or half day, crypto (always open), and the next events for your assets.

**Holiday calendars.** NYSE / Nasdaq (with half days), Borsa Italiana and Xetra (with its 14:00 last trading day of the year) are computed from rules (fixed dates, Easter, nth weekday, weekend shifts) plus a list of one-off closures, in `src/calendar/exchanges.js`. The rules are transcribed from the open-source [exchange_calendars](https://github.com/gerrymanoim/exchange_calendars) library, version 4.13.4 (Apache-2.0: `exchange_calendars/exchange_calendar_xnys.py`, `us_holidays.py`, `exchange_calendar_xmil.py`, `exchange_calendar_xetr.py`, `common_holidays.py`), and tested day by day against that library's own answer files (`tests/resources/xnys.csv`, `xmil.csv`, `xetr.csv`, kept in `test/fixtures/calendars/`): every holiday and early close from 2000 matches. What is verified and what is not:
- NYSE verified up to 2023-01-13, Xetra up to 2023-06-06, **Borsa Italiana only up to 2019-09-27** (the end of the library's answer file). Later dates come from the same rules and are marked *not yet checked* in the dashboard.
- Crypto has no holidays; forex follows its weekly hours only.
- Years outside 2000 to 2035 are unknown: holiday rules then do nothing and say so.
- The exchanges' own pages (nyse.com, borsaitaliana.it, xetra.com) could not be reached from where this was written, so they were not compared directly.

**Keeping them correct in future years.** Run `npm run calendars:check` (also `-- --csv xnys=path/to/xnys.csv` with newer exchange_calendars answer files): it compares the rules with the fixtures, with any newer answer file you pass, and, when `ALPACA_API_KEY` / `ALPACA_SECRET_KEY` are set, with Alpaca's market calendar for the coming years (`getCalendar` of `@alpacahq/alpaca-trade-api`, i.e. `GET /v2/calendar`: every weekday missing there is a day without trading). It ends by listing the coming holidays and half days of each exchange to compare with the exchange's yearly notice. A one-off closure (a national day of mourning, a new holiday) goes into `ADHOC` in `exchanges.js`; then regenerate the fixtures (`node scripts/calendar-fixtures.mjs <dir with the CSVs>`) and move `verifiedTo`.

**Event calendars.** No event date is built in: FOMC, ECB, CPI and jobs-report dates change every year and must come from the official calendars (Federal Reserve FOMC calendar, ECB monetary policy meetings, BLS release schedule). Put them in `.csv` or `.ics` files in `data/events/` (read at start; **Read the files again** in the Calendar tab, or `POST /api/calendar/reload`):
```
# covers 2027-01-01 2027-12-31 macro
# covers 2027-01-01 2027-06-30 earnings AAPL
time,type,name,currency,impact,symbol,hour
2027-01-01T14:00:00-05:00,FOMC,Example only (not a real date),USD,high,,
2027-01-01,EARNINGS,,,,AAPL,amc
```
- `time` needs a date **and a time zone** for FOMC, ECB, CPI and NFP (a line without one is refused and reported); earnings need only the date (`hour`: `bmo` before the open, `amc` after the close).
- The `# covers` lines say for which period a file is complete. Without them a file covers its first to its last event. Outside the covered period the event rules do nothing and the Calendar tab says *No economic calendar loaded*: a missing or broken calendar never changes how the bot trades.
- `.ics` files: each event's `DTSTART` (UTC or with `TZID`) and `SUMMARY`; the type is read from the title (FOMC / Federal Open Market, ECB / Governing Council, CPI / Consumer Price Index, Employment Situation / Nonfarm).
- **Earnings from Finnhub** (optional, `FINNHUB_API_KEY`, also in the Configuration section of the Settings tab): `GET https://finnhub.io/api/v1/calendar/earnings?from=&to=&symbol=&token=` for each US stock you watch, from 7 days back to 120 days ahead, refreshed every 12 hours, one request every 2 seconds. The path and fields (`earningsCalendar[].symbol, date, hour`) are taken from Finnhub's own published client (npm `finnhub` 2.0.16 `src/index.js`, 1.2.19 `dist/model/EarningRelease.js`). Finnhub's free-plan coverage and rate limit could not be checked from here: see [finnhub.io/pricing](https://finnhub.io/pricing) and [finnhub.io/docs/api/earnings-calendar](https://finnhub.io/docs/api/earnings-calendar) before relying on it. A refused or failed request is listed in the Calendar tab and the earnings rule then does nothing for that stock. Finnhub's economic calendar is not used (its time zone could not be verified).
- Demo mode shows a few made-up events (their names say so).

**Does a rule help? Measure it.** In **Backtest results**, **Test filters** runs two years of the asset's history (at least 1-hour candles, the asset's fees and slippage, the same risk settings) for the strategy in use or all three (`POST /api/compare/filters {"id": "...", "days": 730, "strategy": "all"}`), and shows:
- each filter on its own against no filter: return, worst drop, trades, win rate and Sharpe side by side;
- a verdict: **helps**, **no clear effect** or **hurts**. The trades a filter would have removed or shrunk are compared with the ones it keeps; a permutation test (the labels shuffled 1,000 to 2,000 times, seeded) gives the chance that a difference that large is luck. *Helps* needs less than 5% and a better Sharpe; *hurts* the reverse. With fewer than 30 trades, or fewer than 10 trades changed by the filter, the verdict is *too few trades to tell: treat any difference as noise*. On random data a filter shows an effect by chance only about 5% of the time (tested);
- a walk-forward test: on each training window (a third of the period) the best filter, or none, is picked; it is then judged on the next unseen window (a twelfth). Only the unseen windows are reported, against no filter on the same windows;
- average return and volatility by weekday (market time and your time), by hour (your time), around the month end, around holidays and half days and around events, with the number of days or candles and *too few to tell* under 30 observations;
- when an event filter is tested on a period the event files do not cover: *Historical event data is missing for N% of the period* instead of a silent skip.

The same from the terminal, over several assets with an overall verdict:
```bash
npm run backtest -- --filters --assets binance:BTC/USDT,alpaca:AAPL,alpaca:MSFT --strategies all --days 1095 --events data/events
npm run backtest -- --filter-walkforward --assets alpaca:AAPL --only no-pre-holiday,no-macro
npm run backtest -- --calendar-report --asset alpaca:SPY --tz Europe/Rome
```

### Reset the paper account
On the Plugins tab, paper-reset → **Settings**, two buttons (each asks you to confirm first; also `/reset_stats` and `/fresh_account` in Telegram):
- **Reset statistics**: trades, win rate, realized profit and fees count from now on, and the account-value chart starts again (the old chart file is backed up). Cash, open positions and the trades list stay.
- **Start a fresh paper account**: the open paper positions are closed, cash goes back to the starting balance, the paper trades and the chart are cleared. The old `data/state.json` is backed up next to it first.

Both change paper money only: real-money positions, orders and limits are never touched, and a halted bot stays halted until you press Resume. It is the `paper-reset` plugin: `PLUGINS_DISABLED=paper-reset` removes it.

### Market close (on by default)
Shortly before a market closes, the bot sells the open **paper** positions on it: stocks before their exchange closes (New York, Milan and Xetra from the holiday calendar, half days included), forex before the weekend (Friday 17:00 New York time). In those last minutes it makes no new paper buys, so it does not buy something only to sell it again. Crypto never closes and is not affected; real-money positions are not touched (they keep their exchange stop). Stocks on an exchange the calendar does not cover are not closed. Change it in the Plugins tab (market-close → **Settings**: on/off, 5 to 60 minutes) or with `MARKET_CLOSE_EXIT` / `MARKET_CLOSE_MINUTES` (1 to 120) in `.env`; the sales show as "Market close" in the trades. It is the `market-close` plugin: `PLUGINS_DISABLED=market-close` removes it.

### Real money (per asset)

Real orders are off by default and need four things: `LIVE_TRADING=true` in `.env`, live API keys for that venue, the platform switched to **Real money** in the Configuration section of the Settings tab (type the confirmation it asks for: the platform name, or `WEBULL REAL MONEY` for Webull), and the asset switched on in the dashboard (Settings tab, **Switch to real money**, then type the asset name). Supported: spot crypto on any exchange (Binance, Bybit, Kraken, Coinbase, OKX...), Alpaca, Interactive Brokers, Saxo and Webull stocks, and eToro (real money only after its demo checks, see the eToro section). Not forex. Switching a platform back to paper stops new real buys on it at once; open real positions keep their stop order.

- **Keys** use their own names so paper or data keys can never place real orders: `LIVE_BINANCE_API_KEY` / `LIVE_BINANCE_SECRET` (any exchange: `LIVE_<EXCHANGE>_API_KEY`, `_SECRET`, and `_PASSWORD` where the exchange has a passphrase, e.g. OKX, KuCoin, Bitget), `ALPACA_LIVE_API_KEY` / `ALPACA_LIVE_SECRET_KEY`. Give the keys trading permission only, never withdrawals.
- **Try it first with `LIVE_SANDBOX=true`**: real orders on the exchange's test account (Binance spot testnet with testnet keys, Bybit/OKX/Gate testnets, or your Alpaca paper account), no real money. Kraken, Coinbase, KuCoin and Bitget have no test account.
- **Limits that always apply**: each buy spends at most `LIVE_MAX_ORDER` (default 50, in the pair's quote currency: USD, USDT, EUR...), at most `LIVE_MAX_POSITIONS` (default 2) open real positions, no new real buys for the rest of the day (UTC) after `LIVE_MAX_DAILY_LOSS` (default 25) of realized losses, no leverage, long only. A halt (panic button, drawdown or daily loss limit of the paper account) also blocks real buys, and the panic button sells real positions too.
- **Stops**: right after a buy the bot places a stop-loss order on the exchange (stop-limit, selling down to 1% below the trigger), so it works while the bot is off. Its size is the stop-loss % or, with the ATR stop chosen in Settings, the ATR distance, as for paper buys. If it cannot be placed, the bot sells the position again at once. Take-profit and the trailing stop are handled by the bot while it runs (it raises the exchange stop as the price climbs). Every 30 seconds the bot checks each real position against the exchange: a filled stop is recorded, a missing stop is placed again, a position sold in the exchange app is closed in the bot, and if the price gaps more than 1.5% below a stop-limit that did not fill, the bot sells at market.
- **Alpaca**: market orders only while the market is open. Closing a real stock position (dashboard, Telegram `/stop`, a sell signal) while the market is closed is refused and the stop-loss stays on the exchange; before selling, the bot waits until Alpaca confirms the stop is cancelled. If a stop order cannot be cancelled, nothing is sold. Also, fractional shares only allow day orders, so their stop is placed again each session (nothing protects them before the bot re-places it after the open).
- Real positions and trades are saved with the rest of the state and shown with a red **Real** tag. The dashboard refuses the switch when it is reachable from other computers without `DASHBOARD_TOKEN`.

> The real-order code is tested against simulated exchanges only. Start with `LIVE_SANDBOX=true`, then real money with a small `LIVE_MAX_ORDER`, and watch the first trades in the exchange app.

### Keys and passwords (Connections tab and Configuration on the Settings tab)

Every key, token and password (Alpaca, OANDA, crypto exchanges, Interactive Brokers, Saxo, Webull, eToro, email, Telegram, the Claude API, Finnhub and the dashboard token) can be entered in the dashboard instead of `.env`:
- **Connections** tab: every connection row has a **Settings** button that opens that service's keys, its **Test connection**, the **Paper / Real money** switch and broker logins in a dialog, with a one-line recap of its keys. Services the bot does not use yet are listed under **Not in use yet** (the unused crypto exchanges share one row with a picker). While the saved real-money keys are locked, the unlock form is at the top of the tab.
- **Configuration** tab (or **⚙ Configuration** in the top bar): the master password for real-money keys (choose it, or unlock them), the dashboard password and **Export to .env**.

- **Real-money keys** (every name with `LIVE_` in it, such as `LIVE_BINANCE_API_KEY`, `ALPACA_LIVE_API_KEY`, `ETORO_LIVE_API_KEY`, the Saxo live tokens) are saved encrypted in `data/secrets.enc.json` (AES-256-GCM, key from a master password with scrypt). They need a master password to be saved, and after each start you unlock them in the Configuration section of the Settings tab (until then the real-money `.env` values are used). The bot never asks for the password in the terminal. Forgetting it means entering the real-money keys again; nothing can recover them.
- **All other keys** (paper and demo broker keys, market data, Telegram, email, the Claude API, Finnhub, the dashboard token) need no master password: they are saved in `data/secrets.local.json`, encrypted with a random key kept next to it in `data/secrets.local.key` (both readable only by your user). They are in use right after a start, with no unlock. That is about as safe as `.env` on your disk: anyone who can read the `data/` folder can read them, so give real money its own keys behind the master password. Keys of this kind saved by an older version sit in the encrypted file until the first unlock, which moves them over once (until then the `.env` values are used).
- **Write-only**: a saved secret is never shown again. Each field says where its value comes from (*Saved here*, *From .env*, *Not set*) and, for long values, its last 4 characters. A saved value beats the same name in `.env`; **Remove** brings the `.env` value back.
- **Test connection** makes one read-only call per service (nothing is bought or sent).
- **Export to .env** writes the saved values into `.env` as plain text, after you type `EXPORT`.
- **Safety**: every call needs `DASHBOARD_TOKEN` when one is set, comes only from the dashboard's own page (Origin check) and is rate-limited. Saving is refused when the dashboard is reachable from other computers (`HOST` not localhost) without a token. Saved values never appear in logs, API answers, the status stream or the state files. `LIVE_TRADING` cannot be set here: it stays a deliberate change in `.env` with a restart.
- In demo mode values are kept in memory only.

### Interactive Brokers, Saxo and Webull

Stocks through three more brokers, each working first with market data and the paper account. Add them with **Add asset** (pick the broker, then **Search**) or in `ASSETS`. Whole shares only.

| Broker | Ids | Needs | Paper / test | Real money |
|---|---|---|---|---|
| Interactive Brokers | `ibkr:AAPL`, `ibkr:SAP@IBIS/EUR` | IB Gateway or TWS on this computer with the API on | IBKR paper account (`IBKR_PORT`, 4002) | `IBKR_LIVE_PORT` and `IBKR_LIVE_ACCOUNT` |
| Saxo | `saxo:AAPL:xnas`, `saxo:SAP:xetr` | A Saxo developer app; **Log in** in the Configuration section of the Settings tab | SIM app and login | A separate live app, login and `SAXO_LIVE_ACCOUNT_ID` |
| Webull | `webull:AAPL` | A Webull OpenAPI app (US stocks) | Webull's sandbox app | The production app, `WEBULL_LIVE_ACCOUNT_ID`, typing `WEBULL REAL MONEY` |

- **Currencies**: `ACCOUNT_CURRENCY=EUR` keeps the paper account in euros. A stock in another currency is valued and bought at the broker's rate (IBKR's IDEALPRO quote, Saxo's FX spot quote; Webull has none, so a euro account uses the rate from IBKR or Saxo). Without a rate, buys of that stock are refused. Prices stay in the stock's currency; totals are in the account currency.
- **Fees**: IBKR uses its published commissions for your plan (`IBKR_PRICING` fixed or tiered: US per share, Germany 0.05% with a minimum) plus `IBKR_FX_FEE_PCT` for currency conversion. Saxo's prices depend on your account, so its paper fees are settings with estimated defaults (`SAXO_COMMISSION_PCT`, `SAXO_COMMISSION_MIN`, `SAXO_FX_FEE_PCT`); real orders record the commission Saxo reports. Webull: `WEBULL_COMMISSION_PER_ORDER` (default 0) plus the US sell fees. Real fills always record the broker's reported commission.
- **Real money does not convert currencies**: an IBKR buy of a dollar stock needs dollars in the IBKR account. Saxo converts on its side.
- **Limits**: IBKR history requests are spaced 10.5 s apart and cached; Saxo follows its rate-limit headers; Webull spaces each endpoint to its documented limit. Prices can be delayed (IBKR without a data subscription, the Saxo SIM and Webull sandbox).
- **Webull** was built from Webull's US documentation; its European service was not verified. It uses the regular US session (9:30-16:00 New York) without the holiday calendar.

### eToro (plugin `venue-etoro`)

US stocks and ETFs (`etoro:AAPL`), crypto against the dollar (`etoro:BTC/USD`) and CFD markets priced in dollars (`etoro:cfd:SPX500`, `etoro:cfd:GOLD`, `etoro:cfd:EURUSD`; paper only) through the eToro public API. It is a plugin in the **Connections** section of the Plugins tab: switch it off and eToro disappears (saved `etoro:` assets are kept in the list but not watched).

- **Keys**: on eToro, Settings, Trading, API Key Management. Create a key for the demo (virtual) account and put the API key (the public key, `ETORO_API_KEY`) and the user key (the private key, `ETORO_USER_KEY`) on the eToro card of the Configuration section of the Settings tab. Real money uses its own pair (`ETORO_LIVE_API_KEY`, `ETORO_LIVE_USER_KEY`). **Test connection** only reads: your profile, the portfolio, a price and the daily candles of AAPL, and it lists the candle sizes eToro accepts (5 candles of each size). The user key needs access to the account: eToro gives each key its own permissions, and market data is a separate one, so a key can read prices and still get **HTTP 403** on the account. The test then says so: create a user key with read and write access to the demo account (`etoro-public:demo:read`, `etoro-public:demo:write`; `real` for the real-money pair).
- **Prices**: from the demo keys (else the real ones). Daily candles are the only size shown in eToro's docs; the others are tried and, if eToro refuses them, the bot says to use `1d`. Pick an eToro asset's candle size from the list Test connection shows. eToro allows 60 reads a minute, so candles are kept 30 s.
- **Adding assets**: **Add asset**, **Stock**, broker **eToro** shows every US stock, ETF and coin the bot can trade on eToro, and the CFD markets below (most viewed on eToro first in the download, shown A to Z), read with your keys at every start and kept about an hour (`data/markets/etoro.json`). An asset added from the list uses the eToro id the list gave it; a ticker typed by hand is looked up by eToro's search, then by eToro's lookup by symbol. Without keys, or if eToro sends nothing the bot can add, the dialog says so (with what eToro sent); **Type it yourself** still works.
- **CFD markets** (paper trading and backtests only): US indices (`SPX500`, `NSDQ100`, `DJ30`), commodities (`GOLD`, `SILVER`, `OIL` = crude oil WTI, `EUROOIL` = Brent, `NATGAS`, `COPPER`, `PLATINUM`, `PALLADIUM`) and currency pairs ending in USD (`EURUSD`, `GBPUSD`…), written `etoro:cfd:<eToro symbol>`. They are their own market (asset type `cfd`, with its own "most in one market" share), use the dashboard's leverage, and with the `trade-cfd` plugin they can also go short. Real money is refused for them ("Real money is not available for CFDs yet"). CFDs priced in another currency (`GER40`, `UK100`, `USDJPY`) are not offered, because their currency is not known here. They show a **CFD · paper** tag in the add dialog; type `cfd` in its search to see them all.
- **Market hours**: stocks follow the NYSE calendar with its holidays; crypto never closes; CFD markets are taken as open from Sunday 17:00 to Friday 17:00 New York (eToro's daily breaks and holidays are not modelled; currency CFDs follow the forex calendar, so the market-close plugin sells them on Friday).
- **Fees** (paper, an estimate): none on stocks, ETFs and CFDs (the spread is in the price; CFD overnight fees are not counted), 1% each way on crypto; `ETORO_FEE_PCT` replaces all of them.
- **Orders on the eToro demo account**: with `LIVE_TRADING=true` and `LIVE_SANDBOX=true`, the usual real-money steps (switch eToro to real money in the Configuration section of the Settings tab, then the asset) send the bot's buys to your eToro demo account, with the same caps as any platform. eToro works with positions: a buy opens one (in dollars, leverage 1) with the stop-loss already in the order, so even a position eToro fills late is protected; the stop is then set to the exact rate and read back (no confirmation = the position is sold again). A buy that does not show up within 30 s is reported and the bot asks eToro to cancel it. A sell closes that position only: after a restart the bot recognises its own position from the saved stop id; if it still cannot tell it from one you opened by hand with the same size, it sells nothing and says so. Smallest order: `ETORO_MIN_ORDER` (default 10 dollars).
- **Real money on eToro** needs everything any platform needs (`LIVE_TRADING=true`, `LIVE_SANDBOX` off, the real-money keys `ETORO_LIVE_API_KEY` / `ETORO_LIVE_USER_KEY`, the platform switch with `ETORO REAL MONEY` typed, and the asset switch), plus two demo checks that only you can run, because parts of eToro's answers could not be checked when this was built:
  1. **Test connection** on the eToro card with the demo keys, with every answer recognised;
  2. **one full trade on the demo account** through the bot (`LIVE_SANDBOX=true`): a buy, its stop-loss set and read back, and the sell.

  Until both have worked, the platform switch shows what is missing and real orders are refused. They are recorded in `data/etoro.checks.json`; delete that file to lock real money again. In demo mode (`npm run demo`) nothing is recorded.
- **Not yet**: stocks on other exchanges (`BARC.L`, `BMW.DE`) are refused, because their currency and calendar are not known here.
- What eToro's docs do not show in full is listed in [docs/brokers-plan.md](docs/brokers-plan.md), section 10.
- Sources and what was verified: [docs/brokers-plan.md](docs/brokers-plan.md).

## Backtesting
The backtester runs the **same strategy, risk manager and paper executor as the live bot**, so what you test is what runs. Orders are decided on a candle's close and filled at the **next candle's open**, with fees, slippage, stop-loss / take-profit / trailing stop and liquidation inside candles.

```bash
# download 2 years of history (cached in data/candles) and run with your configured parameters
npm run backtest -- --asset binance:BTC/USDT --tf 1h --days 730

# grid search on all data (in-sample: optimistic by construction)
npm run backtest -- --asset bybit:ETH/USDT --tf 1h --optimize --grid "fastPeriod=5,9,13;slowPeriod=21,34,55;type=sma,ema;stopLossPct=0.02,0.04"

# compare every strategy on the same data (whole period and the most recent third, vs buy and hold)
npm run compare -- --asset binance:BTC/USDT --tf 1h --days 730

# use the strategies and options chosen in the dashboard: add --saved
# test or tune one strategy (the walk-forward grid defaults to that strategy's settings)
npm run backtest -- --asset binance:BTC/USDT --tf 1h --strategy breakout --breakout-entry 40
npm run walkforward -- --asset binance:BTC/USDT --tf 1h --strategy dip

# recommended: walk-forward - pick parameters on 180 days, measure on the NEXT unseen 60 days, repeat
npm run backtest -- --asset binance:BTC/USDT --tf 1h --days 730 --walkforward --train 180 --test 60

npm run backtest -- --help   # all options (--csv, --json, --leverage, --fee, --objective, ...)
```
Reports total return vs **buy & hold**, CAGR, max drawdown, Sharpe / Sortino / Calmar, profit factor, win rate, exposure and exit reasons, with warnings for too few trades, too little history and overfitting. Only trust the out-of-sample numbers from `--walkforward`. The dashboard comparison uses history cached in `data/candles` (from the CLI) when it covers the period, otherwise it downloads it; with `BINANCE_TESTNET=true` that download comes from the Binance testnet, so run `npm run compare` once for real Binance history. `--synthetic` generates random data to test the tooling; it says nothing about real markets.

## Scripts
- `npm start` → One command: install, build, bot + server + dashboard (`-- --demo`, `-- --open`)
- `npm run dev` → Backend auto-restart + dashboard hot reload
- `npm run bot` → Run the bot in pure terminal mode
- `npm run backtest` → Backtest / optimize / walk-forward (see above)
- `npm run compare` → All strategies side by side on the same history
- `npm run calendars:check` → Compare the holiday rules with the reference data and list the coming holidays
- `npm run build` → Build the React dashboard for production

## Plugins
Extra features are being moved into plugins (`src/plugins/<name>/`) that you can switch off: in `plugins.json` in the bot folder (`{ "news": false }`, not in git) or with `PLUGINS_DISABLED=news,ibkr` in `.env`. A missing or broken plugin is skipped with one line in the log; the bot still starts. The **Plugins** tab lists every plugin, grouped in sections (Strategies, Connections, Alerts and messages, Display, Trading), with what it adds, a one-line recap of its settings, a **Settings** button that opens them in a dialog (they apply at once), and an on/off switch (saved in `plugins.json`; restart the bot to apply; a choice in `.env` wins and is shown there). `GET /api/plugins` lists what is loaded. How to write one: [docs/plugins.md](docs/plugins.md).

## Structure
A diagram of how the core, the plugin manager and the plugins fit together, with a table of every module: [ARCHITECTURE.md](ARCHITECTURE.md).
```
src/
├── server.js             ← Express + SSE + bot control
├── core/                 ← plugin loader, plugin API, event bus
├── plugins/              ← one folder per plugin (see docs/plugins.md)
├── index.js              ← Pure terminal bot
├── config.js
├── logger.js
├── exchange/
├── brokers/              ← IBKR, Saxo, Webull (venue registry, FX, fee models)
├── secrets/              ← encrypted keys, Configuration API (Settings tab)
├── live/                 ← real orders (LiveDesk)
├── calendar/             ← holiday calendars, calendar rules, filter tests
├── events/               ← economic and earnings event files, Finnhub earnings
├── strategy/             ← strategy registry, options, loader (the strategies are plugins)
├── plugins/              ← plugins: strategy-*, alerts, display, trading tools
├── executor/
└── backtest/
client/                   ← React dashboard (Vite)
```
