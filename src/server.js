import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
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

// History for charts (keep last 100 points)
const priceHistory = [];
const equityHistory = [];
const MAX_HISTORY = 100;

// ---------- Bot Logic ----------
async function bootstrapHistory() {
  try {
    const candles = await cryptoExchange.fetchOHLCV(SYMBOL, config.crypto.timeframe, 100);
    closes = candles.map(c => c.close);

    // Seed price history
    priceHistory.length = 0;
    candles.forEach(c => {
      priceHistory.push({
        time: c.timestamp,
        price: c.close
      });
    });

    logger.info(`Loaded ${closes.length} historical candles`);
  } catch (err) {
    logger.error(`Bootstrap error: ${err.message}`);
  }
}

function onNewCandle(candle) {
  closes.push(candle.close);
  if (closes.length > 150) closes.shift();

  lastPrice = candle.close;
  lastCandleTime = candle.timestamp;
  lastSignal = smaCrossSignal(closes);

  // Update price history
  priceHistory.push({ time: candle.timestamp, price: candle.close });
  if (priceHistory.length > MAX_HISTORY) priceHistory.shift();

  executor.execute(lastSignal, SYMBOL, lastPrice).then(() => {
    const stats = executor.getStats();

    // Update equity history
    equityHistory.push({ time: Date.now(), equity: stats.equity });
    if (equityHistory.length > MAX_HISTORY) equityHistory.shift();

    broadcastStatus();
  });
}

function broadcastStatus() {
  const health = cryptoWs.getHealth();
  const stats = executor.getStats();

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
      priceHistory: priceHistory.slice(-60),
      equityHistory: equityHistory.slice(-60)
    }
  };

  const data = `data: ${JSON.stringify(payload)}\n\n`;
  clients.forEach(res => res.write(data));
}

// ---------- API Routes ----------
app.get('/api/status', (req, res) => {
  const health = cryptoWs.getHealth();
  const stats = executor.getStats();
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
    priceHistory: priceHistory.slice(-60),
    equityHistory: equityHistory.slice(-60)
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
  if (botRunning) {
    return res.json({ success: false, message: 'Bot already running' });
  }

  try {
    await bootstrapHistory();
    cryptoWs.onKline(onNewCandle);
    cryptoWs.connect();
    botRunning = true;

    // Seed equity history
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
  if (!botRunning) {
    return res.json({ success: false, message: 'Bot is not running' });
  }

  cryptoWs.close();
  botRunning = false;
  logger.info('Bot stopped from web interface');
  broadcastStatus();
  res.json({ success: true, message: 'Bot stopped' });
});

app.get('/api/trades', (req, res) => {
  res.json(executor.trades || []);
});

// Serve React build
app.use(express.static(path.join(__dirname, '../client/dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/dist/index.html'));
});

app.listen(PORT, () => {
  logger.info(`Web dashboard running at http://localhost:${PORT}`);
});
