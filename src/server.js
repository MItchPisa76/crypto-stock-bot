import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { SMA, RSI } from 'technicalindicators';
import config from './config.js';
import logger from './logger.js';
import cryptoWs from './exchange/cryptoWs.js';
import cryptoExchange from './exchange/crypto.js';
import { smaCrossSignal } from './strategy/smaCross.js';
import PaperExecutor from './executor/paper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

// ---------- Bot State ----------
const executor = new PaperExecutor(10_000);
const SYMBOL = config.crypto.symbol;
let closes = [];
let botRunning = false;
let lastSignal = 'hold';
let lastPrice = 0;
let lastCandleTime = null;
let clients = [];

const priceHistory = [];   // { time, price, smaFast, smaSlow, rsi }
const equityHistory = [];
const MAX_HISTORY = 100;

const FAST = config.strategy.fastPeriod || 9;
const SLOW = config.strategy.slowPeriod || 21;

// ---------- Helpers ----------
function computeIndicators(closesArr) {
  const smaFast = SMA.calculate({ period: FAST, values: closesArr });
  const smaSlow = SMA.calculate({ period: SLOW, values: closesArr });
  const rsi = RSI.calculate({ period: 14, values: closesArr });

  return {
    smaFast: smaFast[smaFast.length - 1] ?? null,
    smaSlow: smaSlow[smaSlow.length - 1] ?? null,
    rsi: rsi[rsi.length - 1] ?? null,
  };
}

// ---------- Bot Logic ----------
async function bootstrapHistory() {
  try {
    const candles = await cryptoExchange.fetchOHLCV(SYMBOL, config.crypto.timeframe, 120);
    closes = candles.map(c => c.close);

    priceHistory.length = 0;

    // Build history with indicators
    for (let i = 0; i < candles.length; i++) {
      const slice = closes.slice(0, i + 1);
      const indicators = slice.length >= SLOW ? computeIndicators(slice) : { smaFast: null, smaSlow: null, rsi: null };

      priceHistory.push({
        time: candles[i].timestamp,
        price: candles[i].close,
        smaFast: indicators.smaFast,
        smaSlow: indicators.smaSlow,
        rsi: indicators.rsi,
      });
    }

    logger.info(`Loaded ${closes.length} historical candles with indicators`);
  } catch (err) {
    logger.error(`Bootstrap error: ${err.message}`);
  }
}

function onNewCandle(candle) {
  closes.push(candle.close);
  if (closes.length > 200) closes.shift();

  lastPrice = candle.close;
  lastCandleTime = candle.timestamp;
  lastSignal = smaCrossSignal(closes);

  const indicators = computeIndicators(closes);

  priceHistory.push({
    time: candle.timestamp,
    price: candle.close,
    smaFast: indicators.smaFast,
    smaSlow: indicators.smaSlow,
    rsi: indicators.rsi,
  });
  if (priceHistory.length > MAX_HISTORY) priceHistory.shift();

  executor.execute(lastSignal, SYMBOL, lastPrice).then(() => {
    const stats = executor.getStats();
    equityHistory.push({ time: Date.now(), equity: stats.equity });
    if (equityHistory.length > MAX_HISTORY) equityHistory.shift();
    broadcastStatus();
  });
}

function broadcastStatus() {
  const health = cryptoWs.getHealth();
  const stats = executor.getStats();
  const last = priceHistory[priceHistory.length - 1] || {};

  const payload = {
    type: 'status',
    data: {
      running: botRunning,
      connected: health.connected,
      uptime: health.uptimeSeconds,
      symbol: SYMBOL,
      timeframe: config.crypto.timeframe,
      lastPrice,
      lastSignal,
      lastCandleTime,
      equity: stats.equity,
      cash: stats.cash,
      openPositions: stats.openPositions,
      totalTrades: stats.totalTrades,
      mode: config.mode,
      smaFast: last.smaFast,
      smaSlow: last.smaSlow,
      rsi: last.rsi,
      priceHistory: priceHistory.slice(-80),
      equityHistory: equityHistory.slice(-80),
    }
  };

  const data = `data: ${JSON.stringify(payload)}\n\n`;
  clients.forEach(res => res.write(data));
}

// ---------- API ----------
app.get('/api/status', (req, res) => {
  const health = cryptoWs.getHealth();
  const stats = executor.getStats();
  const last = priceHistory[priceHistory.length - 1] || {};

  res.json({
    running: botRunning,
    connected: health.connected,
    uptime: health.uptimeSeconds,
    symbol: SYMBOL,
    timeframe: config.crypto.timeframe,
    lastPrice,
    lastSignal,
    lastCandleTime,
    equity: stats.equity,
    cash: stats.cash,
    openPositions: stats.openPositions,
    totalTrades: stats.totalTrades,
    mode: config.mode,
    smaFast: last.smaFast,
    smaSlow: last.smaSlow,
    rsi: last.rsi,
    priceHistory: priceHistory.slice(-80),
    equityHistory: equityHistory.slice(-80),
  });
});

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  clients.push(res);
  broadcastStatus();

  req.on('close', () => {
    clients = clients.filter(c => c !== res);
  });
});

app.post('/api/start', async (req, res) => {
  if (botRunning) return res.json({ success: false, message: 'Bot already running' });

  try {
    await bootstrapHistory();
    cryptoWs.onKline(onNewCandle);
    cryptoWs.connect();
    botRunning = true;

    equityHistory.length = 0;
    equityHistory.push({ time: Date.now(), equity: 10000 });

    logger.info('Bot started from web interface');
    broadcastStatus();
    res.json({ success: true, message: 'Bot started' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/stop', (req, res) => {
  if (!botRunning) return res.json({ success: false, message: 'Bot is not running' });

  cryptoWs.close();
  botRunning = false;
  logger.info('Bot stopped from web interface');
  broadcastStatus();
  res.json({ success: true, message: 'Bot stopped' });
});

app.get('/api/trades', (req, res) => {
  res.json(executor.trades || []);
});

app.use(express.static(path.join(__dirname, '../client/dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/dist/index.html'));
});

app.listen(PORT, () => {
  logger.info(`Web dashboard running at http://localhost:${PORT}`);
});
