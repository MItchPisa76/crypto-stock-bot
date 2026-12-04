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

## Behavior, risk and leverage (new)
- **Behavior** (`BEHAVIOR` or `POST /api/settings`): `auto` trades alone, `approve` waits for you (`/api/pending/:id/approve`), `signals` only logs.
- **Risk**: per-trade risk sizing, stop-loss / take-profit on every position, daily loss limit, max-drawdown kill switch, `/api/panic` to close everything.
- **Leverage**: chosen at runtime (`POST /api/settings {"leverage": 2}`), default 1x, always clamped to `MAX_LEVERAGE_CEILING`. Paper/testnet only; isolated-margin model with liquidation.
- **Several coins**: `SYMBOLS=BTC/USDT,ETH/USDT,SOL/USDT`.
- Server binds to `127.0.0.1`; set `DASHBOARD_TOKEN` to require `X-Auth-Token` on control endpoints.
- `npm test` runs the unit tests.

> Live trading is intentionally not implemented yet. Stocks (Alpaca) are not wired into the trader yet.

## Scripts
- `npm start` / `npm run dev` → Start web dashboard + bot API
- `npm run bot` → Run the bot in pure terminal mode
- `npm run backtest` → Run the SMA strategy backtest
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
