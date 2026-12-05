# crypto-stock-bot

Local automated trading system for **crypto + stocks** with a modern **dark-mode web dashboard**.

Starts in pure paper/simulation mode. Designed so you can later switch to live with minimal changes.

## Features
- Real-time WebSocket klines (Binance)
- Heartbeat + stale connection monitoring
- Paper trading executor
- SMA Crossover strategy
- **Web Dashboard** (React + dark mode) with Start/Stop and live status
- Custom JavaScript backtester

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
| `npm run dev` | Backend restarts on code changes and the dashboard hot-reloads (http://localhost:5173) |
| `npm run bot` | Terminal only, no dashboard |
| `npm run setup` | Install both sets of dependencies without starting |

## Dashboard
- **Asset list** with live price, signal and open-position profit for every asset (any exchange, plus stocks).
- **Strip chart**: price with its two averages on graph paper, buy/sell markers, the open position's stop-loss and target, RSI underneath; hover or touch to read any candle.
- **Approval tickets**: in "Ask first" mode each buy or sell waits for you, with a countdown and a warning if the price moved since the signal.
- **Controls**: Auto / Ask first / Alerts only, leverage (up to your ceiling), start/stop, close a single position, and a hold-to-confirm button that closes everything and halts trading.
- **Settings**: risk limits as sliders (position size, stop-loss, take-profit, trailing stop, daily loss and drawdown limits) that apply immediately, with reset to the default.
- **Backtest results**: drop the file made by `npm run backtest -- ... --json result.json` to see metrics, the equity curve with drawdown, trades and walk-forward windows.
- The version (from `package.json`, shown next to the title) appears in the top bar; if the dashboard was built for an older version than the running bot it shows "Rebuild needed".
- Light and dark themes; works on a phone. If you set `DASHBOARD_TOKEN`, the dashboard asks for it once.
- **Candle size** (buttons above the chart, or `POST /api/assets/timeframe {"id": "binance:BTC/USDT", "timeframe": "15m"}`): 1m, 5m, 15m, 30m, 1h, 4h or 1d per asset. The bot reloads that asset's history at the new size; signals use the new candles, open positions and their stops are kept. The choice is saved across restarts and beats `TIMEFRAME` and per-asset overrides; `null` goes back to the configured size.
- **Refresh rate** (top bar, `REFRESH_SECONDS`, or `POST /api/settings {"refreshSeconds": 2}`): how often the live price, account value and stops update. Binance streams the forming candle; other exchanges and Alpaca are polled (at least every 3 seconds). Stops and targets are checked on every update; buy and sell signals still use closed candles only.
- **Add / remove assets** with the Add asset button (exchange + pair, or a stock ticker). The list is saved in `data/assets.json`; delete that file to go back to `ASSETS`.
- **Survives restarts.** Cash, open positions, trade history, the account chart, risk limits (peak, today's start, a halt) and your dashboard settings are saved in `data/state.json` a moment after every change and on shutdown. On the next start the bot picks up where it left off, starts trading again if it was running, and checks open positions' stop-loss / take-profit against the candles that closed while it was off. Changing `STARTING_EQUITY` starts a fresh paper account with the new amount (settings are kept and the old account is backed up as `data/state-<time>.json`). Pending approvals are not kept. Delete `data/state.json` (or set `STATE_FILE`) to start over with a fresh account. Demo mode never saves.
- **Fees** are shown in the summary, per trade and in Settings.

## Behavior, risk and leverage (new)
- **Behavior** (`BEHAVIOR` or `POST /api/settings`): `auto` trades alone, `approve` waits for you (`/api/pending/:id/approve`), `signals` only logs.
- **Risk**: per-trade risk sizing, stop-loss / take-profit on every position, daily loss limit, max-drawdown kill switch, `/api/panic` to close everything.
- **Leverage**: chosen at runtime (`POST /api/settings {"leverage": 2}`), default 1x, always clamped to `MAX_LEVERAGE_CEILING`. Paper/testnet only; isolated-margin model with liquidation.
- **Several coins**: `SYMBOLS=BTC/USDT,ETH/USDT,SOL/USDT`.
- Server binds to `127.0.0.1`; set `DASHBOARD_TOKEN` to require `X-Auth-Token` on control endpoints.
- `npm test` runs the unit tests.

### Commissions
Every buy and sell pays a fee. The rate comes from, in order: a per-asset override, `FEES` (per exchange, e.g. `{"kraken":0.0026}`), `STOCK_FEE_PCT` for stocks, `FEE_PCT` if you set it, the fee the exchange reports, a built-in table of typical taker fees (Binance 0.1%, Kraken 0.26%, Coinbase 1.2% ...), else 0.1%. Alpaca stocks are commission free, but sells pay the US regulatory fees Alpaca passes on: the SEC fee (`STOCK_SEC_FEE_PCT`, default 0.00206% of the sale) and the FINRA trading activity fee (`STOCK_TAF_PER_SHARE`, default $0.000195 per share, at most `STOCK_TAF_MAX` $9.79), each rounded up to the cent. Forex has no commission: each buy and sell pays half the live bid/ask spread OANDA reports (until the first price arrives, half a typical EUR/USD spread). Slippage (`SLIPPAGE_PCT`, or `FOREX_SLIPPAGE_PCT` for forex) is charged on top.

### Exchanges and stocks
`ASSETS=binance:BTC/USDT,bybit:ETH/USDT,kraken:SOL/USD,alpaca:AAPL` - any [ccxt](https://github.com/ccxt/ccxt) exchange (Binance uses a real-time WebSocket, the others are polled) plus Alpaca stocks (market-hours aware, 1x only, no commission) and forex pairs from OANDA (`oanda:EUR/USD`, needs a free practice-account `OANDA_API_TOKEN`; no polling over the Friday 5 pm to Sunday 5 pm New York weekend; leverage works as for crypto). Paper trading only needs public market data, so exchange keys are not required; Alpaca needs paper keys for its data API. An asset that fails to load is disabled without stopping the others.

### Custom parameters
- **Strategy**: `STRATEGY_TYPE` (sma/ema), fast/slow periods, `TREND_PERIOD` (EMA trend filter), `RSI_BUY_MAX`, `RSI_EXIT`, `EXIT_ON_CROSS`, `COOLDOWN_CANDLES`.
- **Risk**: risk per trade, stop-loss, take-profit, `TRAILING_STOP_PCT`, max open positions, daily loss / drawdown limits, fees, slippage.
- **Per asset**: copy `bot.config.example.json` to `bot.config.json` (or use `ASSET_OVERRIDES` JSON) to give each asset its own timeframe, strategy and risk values.
- **While running**: `POST /api/settings {"risk": {"stopLossPct": 0.03, "trailingStopPct": 0.02}}` (validated ranges; `null` resets a value). Runtime values override file/env values for new positions.
- Priority: defaults/env < `bot.config.json` < per-asset overrides < runtime settings.

> Live trading is intentionally not implemented yet. The Alpaca integration has not been tested against the live Alpaca API yet; try it with paper keys first.

## Backtesting
The backtester runs the **same strategy, risk manager and paper executor as the live bot**, so what you test is what runs. Orders are decided on a candle's close and filled at the **next candle's open**, with fees, slippage, stop-loss / take-profit / trailing stop and liquidation inside candles.

```bash
# download 2 years of history (cached in data/candles) and run with your configured parameters
npm run backtest -- --asset binance:BTC/USDT --tf 1h --days 730

# grid search on all data (in-sample: optimistic by construction)
npm run backtest -- --asset bybit:ETH/USDT --tf 1h --optimize --grid "fastPeriod=5,9,13;slowPeriod=21,34,55;type=sma,ema;stopLossPct=0.02,0.04"

# recommended: walk-forward - pick parameters on 180 days, measure on the NEXT unseen 60 days, repeat
npm run backtest -- --asset binance:BTC/USDT --tf 1h --days 730 --walkforward --train 180 --test 60

npm run backtest -- --help   # all options (--csv, --json, --leverage, --fee, --objective, ...)
```
Reports total return vs **buy & hold**, CAGR, max drawdown, Sharpe / Sortino / Calmar, profit factor, win rate, exposure and exit reasons, with warnings for too few trades, too little history and overfitting. Only trust the out-of-sample numbers from `--walkforward`. `--synthetic` generates random data to test the tooling; it says nothing about real markets.

## Scripts
- `npm start` → One command: install, build, bot + server + dashboard (`-- --demo`, `-- --open`)
- `npm run dev` → Backend auto-restart + dashboard hot reload
- `npm run bot` → Run the bot in pure terminal mode
- `npm run backtest` → Backtest / optimize / walk-forward (see above)
- `npm run build` → Build the React dashboard for production

## Structure
```
src/
├── server.js             ← Express + SSE + bot control
├── index.js              ← Pure terminal bot
├── config.js
├── logger.js
├── exchange/
├── strategy/
├── executor/
└── backtest/
client/                   ← React dashboard (Vite)
```
