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
# 1. Install backend dependencies
npm install

# 2. Install frontend dependencies
cd client && npm install && cd ..

# 3. Copy environment file
cp .env.example .env

# 4. Start the server + dashboard
npm start
```

Then open: **http://localhost:3000**

> For development with hot-reload of the React app:
> - Terminal 1: `npm start` (backend on port 3000)
> - Terminal 2: `cd client && npm run dev` (Vite on port 5173)

## Dashboard
```bash
cd client && npm install && npm run build && cd ..   # once, and after UI changes
npm start                                             # http://localhost:3000
npm run demo                                          # same dashboard with made-up market data: no keys, no network
```
- **Asset list** with live price, signal and open-position profit for every asset (any exchange, plus stocks).
- **Strip chart**: price with its two averages on graph paper, buy/sell markers, the open position's stop-loss and target, RSI underneath; hover or touch to read any candle.
- **Approval tickets**: in "Ask first" mode each buy or sell waits for you, with a countdown and a warning if the price moved since the signal.
- **Controls**: Auto / Ask first / Alerts only, leverage (up to your ceiling), start/stop, close a single position, and a hold-to-confirm button that closes everything and halts trading.
- **Settings**: risk limits as sliders (position size, stop-loss, take-profit, trailing stop, daily loss and drawdown limits) that apply immediately, with reset to the default.
- **Backtest results**: drop the file made by `npm run backtest -- ... --json result.json` to see metrics, the equity curve with drawdown, trades and walk-forward windows.
- The version (from `package.json`, shown next to the title) appears in the top bar; if the dashboard was built for an older version than the running bot it shows "Rebuild needed".
- Light and dark themes; works on a phone. If you set `DASHBOARD_TOKEN`, the dashboard asks for it once.
- UI development with hot reload: `npm start` in one terminal, `cd client && npm run dev` in another (port 5173).

## Behavior, risk and leverage (new)
- **Behavior** (`BEHAVIOR` or `POST /api/settings`): `auto` trades alone, `approve` waits for you (`/api/pending/:id/approve`), `signals` only logs.
- **Risk**: per-trade risk sizing, stop-loss / take-profit on every position, daily loss limit, max-drawdown kill switch, `/api/panic` to close everything.
- **Leverage**: chosen at runtime (`POST /api/settings {"leverage": 2}`), default 1x, always clamped to `MAX_LEVERAGE_CEILING`. Paper/testnet only; isolated-margin model with liquidation.
- **Several coins**: `SYMBOLS=BTC/USDT,ETH/USDT,SOL/USDT`.
- Server binds to `127.0.0.1`; set `DASHBOARD_TOKEN` to require `X-Auth-Token` on control endpoints.
- `npm test` runs the unit tests.

### Exchanges and stocks
`ASSETS=binance:BTC/USDT,bybit:ETH/USDT,kraken:SOL/USD,alpaca:AAPL` - any [ccxt](https://github.com/ccxt/ccxt) exchange (Binance uses a real-time WebSocket, the others are polled) plus Alpaca stocks (market-hours aware, 1x only, no commission). Paper trading only needs public market data, so exchange keys are not required; Alpaca needs paper keys for its data API. An asset that fails to load is disabled without stopping the others.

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
- `npm start` / `npm run dev` → Start web dashboard + bot API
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
