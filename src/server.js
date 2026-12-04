import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import config from './config.js';
import logger from './logger.js';
import { getSettings, updateSettings } from './settings.js';
import Trader from './trader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const { port: PORT, host: HOST, token: TOKEN } = config.server;

// Only the local dashboard may call the API from a browser.
app.use(cors({
  origin: [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`, 'http://localhost:5173', 'http://127.0.0.1:5173'],
}));
app.use(express.json());

// Optional shared-secret protection for the control endpoints (set DASHBOARD_TOKEN).
function requireToken(req, res, next) {
  if (!TOKEN) return next();
  if (req.get('X-Auth-Token') === TOKEN) return next();
  res.status(401).json({ success: false, message: 'Unauthorized' });
}

const trader = new Trader();
let clients = [];

function broadcastStatus() {
  const payload = `data: ${JSON.stringify({ type: 'status', data: trader.getStatus() })}\n\n`;
  clients.forEach(res => res.write(payload));
}
trader.onUpdate(broadcastStatus);

setInterval(() => trader.running && trader.heartbeat(), 2 * 60 * 1000);

// ---------- API ----------
app.get('/api/status', (req, res) => {
  res.json(trader.getStatus(req.query.symbol));
});

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  clients.push(res);
  broadcastStatus();
  req.on('close', () => { clients = clients.filter(c => c !== res); });
});

app.post('/api/start', requireToken, async (req, res) => {
  if (trader.running) return res.json({ success: false, message: 'Bot already running' });
  try {
    await trader.start();
    res.json({ success: true, message: 'Bot started' });
  } catch (err) {
    logger.error(`Start failed: ${err.message}`);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/stop', requireToken, (req, res) => {
  if (!trader.running) return res.json({ success: false, message: 'Bot is not running' });
  trader.stop();
  res.json({ success: true, message: 'Bot stopped' });
});

app.get('/api/trades', (req, res) => res.json(trader.executor.trades));

// Runtime settings: behavior (auto|approve|signals) and leverage (clamped to the ceiling)
app.get('/api/settings', (req, res) => res.json(getSettings()));
app.post('/api/settings', requireToken, (req, res) => {
  try {
    const s = updateSettings(req.body || {});
    logger.info(`Settings changed: behavior=${s.behavior} leverage=${s.leverage}x`);
    trader.getStatus && broadcastStatus();
    res.json({ success: true, settings: s });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Approval flow
app.get('/api/pending', (req, res) => res.json([...trader.pending.values()]));
app.post('/api/pending/:id/approve', requireToken, (req, res) => {
  try {
    res.json({ success: true, order: trader.approve(req.params.id) });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
app.post('/api/pending/:id/reject', requireToken, (req, res) => {
  try {
    trader.reject(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Kill switch: close all positions and halt new entries
app.post('/api/panic', requireToken, (req, res) => {
  trader.panic();
  res.json({ success: true, message: 'All positions closed, trading halted' });
});
app.post('/api/resume', requireToken, (req, res) => {
  trader.risk.resume();
  broadcastStatus();
  res.json({ success: true });
});

app.use(express.static(path.join(__dirname, '../client/dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/dist/index.html'));
});

app.listen(PORT, HOST, () => {
  logger.info(`Web dashboard running at http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT}`);
});
