# crypto-stock-bot

Local automated trading system for **crypto + stocks**.  
Starts in pure paper/simulation mode. Designed so you can later switch to live with minimal changes.

## Features
- Real-time WebSocket klines (Binance)
- Heartbeat + stale connection monitoring
- Paper trading executor
- SMA Crossover strategy (easy to replace)
- Clean modular structure

## Stack
- Node.js (ESM)
- ccxt + native WebSocket
- technicalindicators
- Winston logging

## Quick start

```bash
cp .env.example .env
npm install
npm run dev
```

## Structure
```
src/
├── index.js
├── config.js
├── logger.js
├── exchange/
│   ├── crypto.js
│   ├── cryptoWs.js
│   └── stocks.js
├── strategy/
│   └── smaCross.js
└── executor/
    └── paper.js
```
