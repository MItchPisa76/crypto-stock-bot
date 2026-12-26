import path from 'path';
import config from './config.js';
import logger from './logger.js';
import { getCalendarRules, getSettings, getRiskOverrides, getRefreshOverride, snapshotSettings, restoreSettings, getTimeframeOverride, setTimeframeOverride, getStrategyOverride, setStrategyOverride, snapshotStrategyChoices, replaceStrategyChoices } from './settings.js';
import { parseAsset, parseAssets, getAssetParams } from './assets.js';
import { saveStoredAssets } from './assetStore.js';
import { loadState, saveState, backupState, STATE_FILE } from './stateStore.js';
import { fetchClosedCandles } from './exchange/data.js';
import { QuoteDesk } from './quotes/desk.js';
import { quoteFor, spreadFor } from './quotes/store.js';
import { priceSource } from './quotes/source.js';
import { createFeed } from './feeds/index.js';
import { DemoFeed, DemoMarket } from './feeds/demoFeed.js';
import { strategySignal, warmupFor, indicatorLines, describeStrategy, hasFinalExit } from './strategy/index.js';
import { setStrategyOptions, snapshotStrategyOptions, restoreStrategyOptions } from './strategy/userOptions.js';
import PaperExecutor from './executor/paper.js';
import { RiskManager } from './risk/riskManager.js';
import { stopDistance } from './risk/stops.js';
import { LiveDesk } from './live/liveDesk.js';
import { timeframeToMs } from './utils/time.js';
import { recentTrend } from './utils/trend.js';
import { summarizeConnections } from './connections.js';
import { EquityHistory } from './equityHistory.js';
import { NewsDesk } from './news/index.js';
import { EventsDesk } from './events/desk.js';
import { checkEntry, anyRuleOn, describeCheck } from './calendar/rules.js';
import { todayStrip } from './calendar/today.js';
import { priceIn, signedIn, signedUsd, usd, registerCurrency } from './utils/money.js';
import { getVenue } from './brokers/index.js';
import { closeWallet, moveCash, openWallet, otherCurrency, resetBothCashes, resetCash, setWalletRate, walletFor, walletRate } from './executor/wallet.js';
import { bringBack, putAway, shelfProblem } from './executor/currencyShelf.js';
import { currencyName, currencyOfAsset } from './currencies.js';
import { fxForAsset, setFxRate, accountCurrency, useAccountCurrency } from './brokers/fx.js';
import { runBeforeEntry } from './core/plugins/hooks.js';
import { reactToSignal, checkOwnSignals, ownSignalsOf, signalOptions, signalDefaults } from './strategy/signals.js';
import { openedBy, noteSignal, noteMoved } from './strategy/tradeSignals.js';
import { entrySignal, positionSignal, directionFor } from './strategy/direction.js';
import { traderHandle } from './core/traderHandle.js';

/** Open, high, low and volume of a candle for the chart points (candle charts); a missing one = the close / null. */
const ohlcOf = (c) => ({ open: c.open ?? c.close, high: c.high ?? c.close, low: c.low ?? c.close, volume: Number.isFinite(c.volume) ? c.volume : null });
const MAX_HISTORY = 200;
const GROUP_NAME = { crypto: 'Crypto', stock: 'Stock', forex: 'Forex' };

/** data/state.json -> data/state.history.json */
export const historyFileFor = (stateFile) => stateFile.replace(/(\.json)?$/, '.history.json');
/** The chart while a currency is switched off is another one (state.without-eur.history.json): the full account's waits. */
export const historyWithout = (file, off) => file.replace(/\.history\.json$/, `.without-${off.toLowerCase()}.history.json`);
/** data/state.json -> data/state.news.json */
export const newsFileFor = (stateFile) => stateFile.replace(/(\.json)?$/, '.news.json');
export const eventsDirFor = (stateFile) => path.join(path.dirname(stateFile), 'events');

const REASON_TEXT = { signal: 'sell signal', 'stop-loss': 'stop-loss', 'take-profit': 'take-profit', 'take-profit-run': 'take-profit, after the rise', 'trailing-stop': 'trailing stop', liquidation: 'liquidation', manual: 'closed by you', panic: 'close everything', external: 'sold outside the bot' };

/** Email text for one executed trade. */
function tradeAlert(t, asset) {
  const pair = asset?.symbol || t.symbol.split(':').slice(1).join(':');
  const where = `${asset?.venue || t.symbol.split(':')[0]}, ${t.live ? 'REAL MONEY' : 'paper'}`;
  const qty = Number(t.qty.toPrecision(6));
  if (t.side === 'buy' && t.short) return { short: `Short ${pair}${t.manual ? ' (by you)' : ''}`, line: `Opened a short of ${qty} ${pair} at ${priceIn(t.price, t.symbol)} (${where}${t.manual ? ', opened by you' : ''}).` };
  if (t.side === 'buy') return { short: `Bought ${pair}${t.manual ? ' (by you)' : ''}`, line: `Bought ${qty} ${pair} at ${priceIn(t.price, t.symbol)} (${where}${t.manual ? ', opened by you' : ''}).` };
  const pnl = signedIn(t.pnl, t.symbol);
  if (t.short) return { short: `Covered ${pair} ${pnl}`, line: `Covered the short of ${qty} ${pair} at ${priceIn(t.price, t.symbol)}: ${REASON_TEXT[t.reason] || t.reason}, profit ${pnl} (${where}).` };
  return { short: `Sold ${pair} ${pnl}`, line: `Sold ${qty} ${pair} at ${priceIn(t.price, t.symbol)}: ${REASON_TEXT[t.reason] || t.reason}, profit ${pnl} (${where}).` };
}
const MAX_ASSETS = 30;
/** The largest starting cash a fresh paper account may be given (paper-reset's amount field). */
export const MAX_PAPER_START = 1_000_000_000;

function checkPaperStart(amount) {
  if (!(Number.isFinite(amount) && amount >= 1 && amount <= MAX_PAPER_START)) {
    throw new Error(`The starting amount must be a number from 1 to ${MAX_PAPER_START.toLocaleString('en-US')}.`);
  }
}

// Signals: 'buy' and 'short' open a position, 'sell' and 'cover' close one (short = paper only, see #signal)
const SIDE_WORD = { buy: 'Buy', sell: 'Sell', short: 'Short', cover: 'Cover' };
const isEntry = (side) => side === 'buy' || side === 'short';


/**
 * Orchestrates N assets (crypto on any ccxt exchange + Alpaca stocks):
 * market data -> strategy -> (behavior) -> risk -> executor.
 * Shared by the terminal bot (index.js) and the dashboard server (server.js).
 */
// Platforms that need more than their name typed before real money (added by the broker modules)
export const VENUE_CONFIRM = {};

/**
 * Where a real position's gain covers its fees: the buy fee it paid plus a sell fee at the asset's fee rate
 * (the exchange's real sell fee is known only after the sale). null without a fee rate.
 */
/** The strategy's reactions to the signals: its choice options from the signals plugin, { key: value }. */
function reactionsOf(strategyParams = {}) {
  const defaults = signalDefaults();
  return Object.fromEntries(signalOptions().filter((o) => o.type === 'choice').map((o) => [o.key, strategyParams[o.key] ?? defaults[o.key]]));
}

export function liveBreakEven(pos, feePct) {
  if (!(pos?.qty > 0) || !(pos.entry > 0) || !(feePct >= 0) || feePct >= 1) return null;
  if (pos.short) return (pos.entry * pos.qty - (pos.entryFee || 0)) / (pos.qty * (1 + feePct)); // a short: the price to buy back at, below the entry
  return (pos.entry * pos.qty + (pos.entryFee || 0)) / (pos.qty * (1 - feePct));
}

/** The signal behind an answer of the signals plugin: its plain name and the note with its values (display only). */
const signalWhy = (answer) => (answer?.signal ? { signal: answer.label || answer.signal, note: answer.reason || answer.signal } : null);

/** A signal that starts a trailing stop on a real position: remember when (display only, like executor.markTrailing). */
function markTrailingOn(pos, answer) {
  if (!answer.trail || pos.trailingSince) return;
  pos.trailingSince = Date.now();
  pos.trailingBy = answer.label || 'Signal';
}

export class Trader {
  constructor({
    assets = parseAssets(),
    executor = new PaperExecutor(),
    risk = new RiskManager(),
    live = new LiveDesk(),
    demo = config.demo,
    notifier = null, // email alerts: from the notify-email plugin unless given (tests)
    telegram = null, // Telegram alerts: from the notify-telegram plugin unless given (tests)
    persist = !demo, // save and restore the account in data/state.json (never for demo data)
    stateFile = STATE_FILE,
    history = null, // long account-value history (data/state.history.json next to the state file)
    news = null, // headlines and the news filter (data/state.news.json; off unless NEWS_ENABLED)
    events = null, // economic and earnings calendars for the calendar rules (data/events/*.csv|ics, Finnhub)
    plugins = null, // what the loaded plugins registered (src/core/plugins/registry.js); null = no plugins
  } = {}) {
    this.startedAt = Date.now(); // when this bot process started (shown next to the version on the dashboard)
    this.demo = demo;
    this.persist = persist;
    this.stateFile = stateFile;
    // forex is optional: without it, saved currency pairs are kept in the list file but not loaded
    this.forexOn = demo || config.forex.enabled;
    this.parked = this.forexOn ? [] : assets.filter(a => a.type === 'forex');
    if (this.parked.length) {
      logger.warn(`Forex is off (no OANDA_API_TOKEN), so ${this.parked.map(a => a.id).join(', ')} ${this.parked.length === 1 ? 'is' : 'are'} not loaded. Set OANDA_API_TOKEN to use ${this.parked.length === 1 ? 'it' : 'them'}.`);
      assets = assets.filter(a => a.type !== 'forex');
    }
    // a platform whose plugin is off: its assets stay in the saved list but are not loaded
    const unknown = assets.filter(a => a.type === 'unknown');
    if (unknown.length) {
      logger.warn(`${unknown.map(a => a.id).join(', ')}: the platform is not loaded (its plugin is off or missing), so ${unknown.length === 1 ? 'it is' : 'they are'} not watched. Switch the plugin on to use ${unknown.length === 1 ? 'it' : 'them'}.`);
      this.parked.push(...unknown);
      assets = assets.filter(a => a.type !== 'unknown');
    }
    this.assets = assets;
    this.symbols = assets.map(a => a.id); // asset ids, e.g. "binance:BTC/USDT"
    this.timeframe = config.crypto.timeframe; // default label; each asset has its own in state[id].timeframe
    this.executor = executor;
    this.executor.spreadOf = spreadFor; // the real spread, kept fresh by the quote desk while the bot runs
    this.quotes = new QuoteDesk({
      demo,
      assets: () => this.assets.filter(a => { const feed = this.state[a.id]?.feed; return feed && !feed.getHealth().marketClosed; }), // loaded, and its market is open
      priceOf: (id) => this.state[id]?.lastPrice,
    });
    this.executor.fxOf = (sym) => { const a = this.state[sym]?.asset; return a ? fxForAsset(a) : null; };
    this.risk = risk;
    this.live = live; // real-money positions (assets switched on in the dashboard)
    this.live.onChange = () => { this.saveSoon(); this.#emitSoon(true); };
    // email alerts (off unless SMTP is set up); null when the notify-email plugin is off
    this.notifier = notifier || plugins?.notifiers.find(n => n.id === 'email')?.notifier || null;
    // Telegram alerts; null when the notify-telegram plugin is off (its commands and profit alerts live there)
    this.telegram = telegram || plugins?.notifiers.find(n => n.id === 'telegram')?.notifier || null;
    // every email and Telegram message ends with the latest account value
    if (this.notifier) this.notifier.footer = () => this.accountLine();
    if (this.telegram) this.telegram.footer = () => this.accountLine();
    this.news = news || new NewsDesk({
      opts: { ...config.news, alpacaKey: config.stocks.apiKey, alpacaSecret: config.stocks.secret },
      limits: () => getSettings().news,
      file: persist ? newsFileFor(stateFile) : null,
      demo,
    });
    this.events = events || new EventsDesk({ dir: eventsDirFor(stateFile), demo });
    this.calendarLog = []; // recent entries the calendar rules blocked or made smaller (newest first)
    this.seenTrades = new WeakSet(); // trades already alerted (or from before this start)
    this.liveTimer = null;

    this.running = false;
    this.state = {};
    this.pending = new Map();
    this.pendingSeq = 0;
    this.listeners = [];
    this.equityHistory = [];
    this.history = history || new EquityHistory({ file: persist ? historyFileFor(stateFile) : null });
    this.connChecks = {}; // venue -> { ok, ms, error, at } from "Check now"
    this.checking = null;

    this.lastEmitAt = 0;
    this.emitTimer = null;
    this.saveTimer = null;
    this.restored = null; // { savedAt, wasRunning, positions, trades } after a restart
    this.resumeFrom = {}; // asset id -> last candle handled before the restart

    this.plugins = plugins; // set before #restore: plugins may keep values in the state file (api.saved)
    this.currencyOff = null; // 'EUR' while that currency is switched off (its plugin): not loaded, not shown, not traded
    this.currencyNote = null; // why a currency whose plugin is off is still on, for the Plugins tab
    this.waitingTs = {}; // last candle of the assets of the currency that is off, kept for when they are back
    if (!persist || !this.#restore(assets)) this.#settleCurrency();
    if (this.currencyOff && !history && persist) this.history = new EquityHistory({ file: historyWithout(historyFileFor(stateFile), this.currencyOff) });
    if (this.restored?.newAccount) { this.history.backup(); this.history.reset(); } // fresh paper account: fresh chart
    else this.history.importPoints(this.equityHistory);
    for (const t of [...this.executor.trades, ...this.live.trades]) this.seenTrades.add(t);
    for (const asset of this.assets) this.#initState(asset);

    // plugins that act on the trader get a narrow handle; what they return is called on shutdown
    this.pluginStops = [];
    for (const h of plugins?.onTrader || []) {
      try {
        const stop = h.fn(traderHandle(this));
        if (typeof stop === 'function') this.pluginStops.push(stop);
      } catch (err) {
        logger.error(`[PLUGINS] ${h.plugin} could not start: ${err.message}`);
      }
    }
  }

  // ---------- saving / restoring ----------

  #restore(assets) {
    const s = loadState(this.stateFile);
    if (!s) return false;
    try {
      // broker stocks whose id does not say their currency (saxo:SAP:xetr): the one learned last time
      for (const [id, ccy] of Object.entries(s.currencies || {})) registerCurrency(id, ccy);
      // a new STARTING_EQUITY means a new paper account: keep the settings, back up the old account
      // (an amount chosen at a fresh start is kept: it is compared by the STARTING_EQUITY it replaced)
      const savedStart = s.executor?.configuredStart ?? s.executor?.startingEquity;
      const wantStart = this.executor.startingEquity;
      if (Number.isFinite(savedStart) && Math.abs(savedStart - wantStart) > 1e-9) {
        restoreSettings(s.settings);
        if (s.live) this.live.restore(s.live); // real positions are not part of the paper account
        let backup = null;
        try { backupState(this.stateFile); backup = true; } catch (err) { logger.error(`Could not back up ${this.stateFile}: ${err.message}`); }
        this.restored = {
          savedAt: s.savedAt,
          wasRunning: !!s.running,
          newAccount: { from: savedStart, to: wantStart, backedUp: !!backup },
          positions: 0,
          trades: 0,
        };
        logger.warn(
          `Starting equity changed from ${savedStart} to ${wantStart}: starting a fresh paper account` +
          `${backup ? ' (the old one is backed up next to ' + this.stateFile + ')' : ''}`
        );
        this.#settleCurrency();
        this.save({ running: !!s.running });
        return true;
      }
      this.executor.restore(s.executor);
      this.risk.restore(s.risk);
      if (s.live) this.live.restore(s.live);
      restoreSettings(s.settings);
      if (Array.isArray(s.equityHistory)) this.equityHistory = s.equityHistory.slice(-MAX_HISTORY);
      this.resumeFrom = s.lastTs || {};
      this.#restorePluginValues(s);
      this.#settleCurrency();
      assets = this.assets;
      // an open position keeps its asset in the list, even if the list changed meanwhile
      for (const id of Object.keys(this.executor.positions)) {
        if (assets.some(a => a.id === id)) continue;
        try { assets.push(parseAsset(id)); this.symbols.push(id); } catch { delete this.executor.positions[id]; }
      }
      this.restored = {
        savedAt: s.savedAt,
        wasRunning: !!s.running,
        positions: Object.keys(this.executor.positions).length,
        trades: this.executor.trades.length,
      };
      logger.info(
        `Restored the paper account saved ${new Date(s.savedAt).toISOString()}: cash ${this.executor.cash.toFixed(2)}, ` +
        `${this.restored.positions} open position(s), ${this.restored.trades} trade(s)${this.risk.halted ? ', trading halted' : ''}`
      );
    } catch (err) {
      logger.error(`Could not restore ${this.stateFile}: ${err.message} (starting fresh)`);
    }
    return true;
  }

  // ---------- a currency switched off (src/currencies.js) ----------

  /** The currency of an asset id or asset; null = not known yet. */
  #currencyOf(x) {
    if (typeof x !== 'string') return currencyOfAsset(x);
    try { return currencyOfAsset(this.state[x]?.asset ?? parseAsset(x)); } catch { return currencyOfAsset({ id: x }); }
  }

  /** Is `id` of the currency that is off? An asset still loaded (an open real position) is not hidden. */
  isHidden(id) {
    return !!this.currencyOff && !this.state[id] && !this.assets.some(a => a.id === id) && this.#currencyOf(id) === this.currencyOff;
  }

  /**
   * At start, once the account is restored: bring back the currency that is on again, and put away the one whose
   * plugin is off, with its assets. When that is not possible the currency stays on and the Plugins tab says why.
   */
  #settleCurrency() {
    const ex = this.executor;
    const wanted = this.plugins?.currenciesOff || [];
    const before = { off: ex.shelf?.off ?? null, equity: ex.getEquity() };
    if (ex.shelf && !(wanted.length === 1 && wanted[0] === ex.shelf.off)) {
      this.#backupBeforeCurrency();
      bringBack(ex, accountCurrency());
      logger.warn(`${before.off} is switched on again: its assets, positions, trades and paper cash are back`);
    }
    if (!wanted.length) return this.#afterCurrencyChange(before);

    const off = wanted[0];
    const problem = wanted.length > 1 ? 'Dollars and euro cannot both be off.'
      : this.#noAssetsWithout(off) || (ex.shelf ? null : shelfProblem(ex, this.#shelfAsk(off)));
    if (problem) {
      this.currencyNote = { currencies: wanted, text: problem };
      logger.error(`${wanted.join(' and ')} stays on although its plugin is off. ${problem}`);
      if (ex.shelf) { this.#backupBeforeCurrency(); bringBack(ex, accountCurrency()); }
      return this.#afterCurrencyChange(before);
    }

    const account = accountCurrency();
    if (!ex.shelf) { this.#backupBeforeCurrency(); putAway(ex, this.#shelfAsk(off)); }
    if (off === account) useAccountCurrency(otherCurrency(account));
    this.currencyOff = off;
    // a real position is never left alone: its asset stays loaded, so its stop and exits go on, without new buys
    const away = this.assets.filter(a => this.#currencyOf(a) === off && !this.live.getPosition(a.id));
    this.parked.push(...away);
    for (const a of away) if (this.resumeFrom[a.id]) this.waitingTs[a.id] = this.resumeFrom[a.id];
    this.assets = this.assets.filter(a => !away.includes(a));
    this.symbols = this.assets.map(a => a.id);
    logger.warn(`${off} is switched off: ${away.length} asset(s) not loaded, and its paper cash, positions and trades wait until its plugin is on again`);
    this.#afterCurrencyChange(before);
  }

  /** Keep a copy of the saved account before money moves to or from the shelf. */
  #backupBeforeCurrency() {
    if (!this.persist) return;
    try { backupState(this.stateFile); } catch { /* nothing saved yet */ }
  }

  /** The account is another one when a currency went or came back: the loss limits keep their percentages, the short chart starts again. */
  #afterCurrencyChange(before) {
    if ((this.executor.shelf?.off ?? null) === before.off) return;
    this.risk.rescale(before.equity, this.executor.getEquity());
    this.equityHistory = [];
  }

  #shelfAsk(off) {
    return { off, account: accountCurrency(), name: currencyName(off), currencyOf: (id) => this.#currencyOf(id) };
  }

  #noAssetsWithout(off) {
    return this.assets.some(a => this.#currencyOf(a) !== off) ? null : `Every asset in the list is in ${currencyName(off)}: add one in another currency first.`;
  }

  /** Why the plugin of `ccy` cannot be switched off now, or null. `othersOff` = the currencies already off, or off at the next start. */
  currencyOffProblem(ccy, othersOff = []) {
    if (othersOff.some(c => c !== ccy)) return 'Dollars and euro cannot both be off.';
    if (this.currencyOff) return this.currencyOff === ccy ? null : `Restart the bot first, so that ${currencyName(this.currencyOff)} is back.`;
    const real = Object.keys(this.live.positions).filter(id => this.#currencyOf(id) === ccy);
    if (real.length) return `Close the real-money positions in ${currencyName(ccy)} first: ${real.join(', ')}.`;
    return this.#noAssetsWithout(ccy) || shelfProblem(this.executor, this.#shelfAsk(ccy));
  }

  /** Refuse anything new in the currency that is off. */
  #checkCurrencyOn(ccy) {
    if (this.currencyOff && ccy === this.currencyOff) throw new Error(`${ccy} is switched off: switch its plugin on (Plugins tab) and restart the bot.`);
  }

  /** Write the current state now (also called on shutdown). */
  save({ running = this.running } = {}) {
    if (!this.persist) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    try {
      saveState({
        ...this.#pluginValues(), // first, so a plugin value can never replace a core field
        running,
        executor: this.executor.snapshot(),
        risk: this.risk.snapshot(),
        live: this.live.snapshot(),
        settings: snapshotSettings(),
        equityHistory: this.equityHistory,
        lastTs: { ...this.waitingTs, ...Object.fromEntries(Object.entries(this.state).filter(([, st]) => st.lastTs).map(([id, st]) => [id, st.lastTs])) },
        ...this.#learnedCurrencies(),
      }, this.stateFile);
      this.history.saveIfDue();
    } catch (err) {
      logger.error(`Could not save the bot state: ${err.message}`);
    }
  }

  /** The currencies of the broker stocks, saved only when there are some: { currencies: { 'saxo:SAP:xetr': 'EUR' } }. */
  #learnedCurrencies() {
    const known = [...this.assets, ...this.parked].filter(a => 'currency' in a && this.#currencyOf(a)).map(a => [a.id, this.#currencyOf(a)]);
    return known.length ? { currencies: Object.fromEntries(known) } : {};
  }

  /** Save shortly after a change; bursts of updates cause one write. */
  saveSoon(delayMs = 1000) {
    if (!this.persist || this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.save(), delayMs);
    this.saveTimer.unref?.();
  }

  /** Process exit: save with the current running flag so the next start resumes trading, then stop. */
  shutdown() {
    for (const stop of this.pluginStops) { try { stop(); } catch { /* already stopped */ } }
    this.news.stop();
    this.events.stop();
    this.save();
    if (this.persist) this.history.save();
    this.persist = false; // stop() must not overwrite running=true
    this.stop();
  }

  #initState(asset) {
    const params = getAssetParams(asset);
    this.state[asset.id] = {
      asset,
      timeframe: params.timeframe,
      tfMs: timeframeToMs(params.timeframe),
      feed: null,
      market: this.demo ? new DemoMarket(asset) : null,
      error: null,
      closes: [],
      highs: [],
      lows: [],
      lastSignal: 'hold',
      signalSeen: null, // the last signal that was not 'hold': { side, time } (display only, since the start)
      notified: null, // signal already alerted / sent for approval (not repeated while it lasts)
      reentryBlocked: false, // after an exit: 'buy' or 'short', that entry signal must go away once before entering again
      seenTrades: null, // how far the paper and real trade lists were checked for exits of this asset
      lastPrice: 0,
      lastCandleTime: null,
      lastTickAt: null,
      lastTs: 0,
      candleCount: 0,
      cooldownUntil: 0,
      priceHistory: [],
    };
  }

  onUpdate(cb) {
    this.listeners.push(cb);
    return () => { this.listeners = this.listeners.filter(l => l !== cb); };
  }

  #emit() {
    this.lastEmitAt = Date.now();
    this.#alertNewTrades();
    this.saveSoon();
    for (const cb of this.listeners) {
      try { cb(); } catch (err) { logger.error(`listener error: ${err.message}`); }
    }
  }

  // ---------- lifecycle ----------

  async start() {
    if (this.running) return;

    // one broken asset (bad symbol, missing Alpaca keys, exchange down) must not stop the others
    for (const asset of this.assets) {
      const st = this.state[asset.id];
      st.error = null;
      try {
        await this.#bootstrap(asset.id);
      } catch (err) {
        st.error = err.message;
        logger.error(`[${asset.id}] disabled: ${err.message}`);
      }
    }
    const ok = this.assets.filter(a => !this.state[a.id].error);
    if (!ok.length) throw new Error('No asset could be started - check the log for the reasons');

    for (const asset of ok) this.#startFeed(asset);

    this.running = true;
    this.quotes.start();
    this.live.reconcile().catch(() => {});
    this.liveTimer = setInterval(() => this.live.reconcile().catch(() => {}), 30_000);
    this.liveTimer.unref?.();
    this.fxTimer = setInterval(() => { for (const a of this.assets) this.refreshFx(a).catch(() => {}); }, 10 * 60_000);
    this.fxTimer.unref?.();
    this.equityHistory.push({ time: Date.now(), equity: this.executor.getEquity() });
    this.history.record(this.executor.getEquity());
    const s = getSettings();
    logger.info(`Trader started | ${ok.map(a => a.id).join(', ')} | behavior=${s.behavior} leverage=${s.leverage}x`);
    this.#emit();
  }

  #startFeed(asset) {
    const st = this.state[asset.id];
    const feed = this.demo ? new DemoFeed(asset, st.timeframe, st.market, st.lastTs) : createFeed(asset, st.timeframe);
    feed.setLastTs?.(st.lastTs);
    feed.onKline((candle, meta = {}) => this.handleCandle(asset.id, candle, { quiet: !!meta.quiet }));
    feed.onTick?.((price) => this.handleTick(asset.id, price));
    feed.onReconnect(() => this.#backfill(asset.id).catch(err => logger.error(`backfill ${asset.id}: ${err.message}`)));
    feed.setRefreshMs?.(getAssetParams(asset).refreshSeconds * 1000);
    feed.start();
    st.feed = feed;
  }

  /** Apply changed runtime settings (refresh rate) to the running feeds. */
  applySettings() {
    this.saveSoon();
    for (const st of Object.values(this.state)) {
      if (st.feed) st.feed.setRefreshMs?.(getAssetParams(st.asset).refreshSeconds * 1000);
    }
    this.#emit();
  }

  /**
   * Live price between candle closes. Updates the shown price and account value and checks
   * stop-loss / take-profit / trailing stop right away. Signals still wait for closed candles.
   */
  handleTick(id, price) {
    const st = this.state[id];
    if (!st || !this.running || !st.lastTs || !(price > 0)) return;
    const now = Date.now();
    st.lastTick = price;
    st.lastPrice = price;
    st.lastTickAt = now;

    const stopped = this.executor.markToMarket(id, { timestamp: now, open: price, high: price, low: price, close: price });
    if (stopped) st.cooldownUntil = st.candleCount + getAssetParams(st.asset).strategy.cooldownCandles;
    this.#livePrice(id, price, price, price);
    this.risk.configure(this.portfolioLimits());
    this.risk.update(this.executor.getEquity(), now);
    this.history.record(this.executor.getEquity(), now);
    this.#emitSoon(!!stopped);
  }

  /** Dashboard pushes at most once per refresh interval (trades and candles go out at once). */
  #emitSoon(immediate = false) {
    const refreshMs = (getRefreshOverride() ?? config.refreshSeconds) * 1000;
    const wait = this.lastEmitAt + refreshMs - Date.now();
    if (immediate || wait <= 0) return this.#emit();
    if (!this.emitTimer) {
      this.emitTimer = setTimeout(() => { this.emitTimer = null; this.#emit(); }, wait);
    }
    return undefined;
  }

  stop() {
    if (!this.running) return;
    for (const st of Object.values(this.state)) {
      if (st.feed) {
        st.feed.clearCallbacks();
        st.feed.stop();
        st.feed = null;
      }
    }
    clearTimeout(this.emitTimer);
    this.notifier?.stop?.();
    this.telegram?.stop?.();
    this.quotes.stop();
    clearInterval(this.liveTimer);
    this.liveTimer = null;
    clearInterval(this.fxTimer);
    this.fxTimer = null;
    this.emitTimer = null;
    this.running = false;
    logger.info('Trader stopped (open positions stay open and are saved)');
    this.#emit();
    this.save();
  }

  /** Called periodically: ping sockets and refresh stale feeds. */
  heartbeat(staleMs = 12 * 60_000) {
    const now = Date.now();
    for (const [id, st] of Object.entries(this.state)) {
      if (!st.feed) continue;
      const h = st.feed.getHealth();
      const limit = Math.max(staleMs, st.tfMs * 3);
      if (h.lastMessageAt && now - h.lastMessageAt > limit) {
        logger.warn(`[${id}] no data for ${Math.round((now - h.lastMessageAt) / 60000)} min`);
        st.feed.forceReconnect('stale stream');
      }
      st.feed.ping();
    }
  }

  // ---------- data ----------

  /** Broker stocks: look up the instrument once (currency when the id has none) and the currency rate. */
  async #instrument(asset) {
    const broker = getVenue(asset.venue);
    if (!broker) return;
    if (!asset.currency) {
      const info = this.demo ? { currency: broker.demo?.search?.find(r => r.spec.toLowerCase() === asset.id.toLowerCase())?.currency || broker.demo?.currency || 'USD' } : await broker.instrument(asset);
      if (/^[A-Z]{3}$/.test(String(info?.currency))) {
        asset.currency = info.currency;
        registerCurrency(asset.id, asset.currency);
      }
    }
    // a stock whose currency is known only now: not started when that currency is off (not loaded at all from the next start on)
    if (!this.live.getPosition(asset.id)) this.#checkCurrencyOn(asset.currency);
    await this.refreshFx(asset).catch((err) => logger.warn(`[${asset.id}] currency rate: ${err.message}`));
  }

  /** Currency rates from the broker (demo: a fixed made-up rate). Without one, cross-currency buys are refused. */
  async refreshFx(asset) {
    const acct = accountCurrency();
    if (!asset.currency || asset.currency === acct) return;
    if (this.demo) { setFxRate(asset.currency, acct, asset.currency === 'USD' ? 0.92 : 1 / 0.92, 'demo'); return; }
    const broker = getVenue(asset.venue);
    if (broker?.fxRate) {
      const rate = await broker.fxRate(asset.currency, acct);
      if (!setFxRate(asset.currency, acct, rate, broker.id)) throw new Error(`no usable ${asset.currency}/${acct} rate from ${broker.name}`);
    }
  }

  /**
   * Extra paper-order settings for broker stocks: currency rate, commission model, whole shares.
   * With `wallet` (the second paper cash, src/executor/wallet.js) the asset trades in its own money: no rate needed.
   */
  #paperExtras(asset, params, wallet = null) {
    if (wallet) return { extras: { wallet, ...('currency' in asset ? { commission: params.risk.commission, wholeShares: asset.wholeShares !== false } : {}) } };
    if (!('currency' in asset)) return { extras: {} };
    const fx = fxForAsset(asset);
    if (!(fx > 0)) return { error: asset.currency ? `no ${asset.currency}/${accountCurrency()} rate yet` : 'the instrument currency is not known yet' };
    return { extras: { fx, commission: params.risk.commission, ccy: accountCurrency(), wholeShares: asset.wholeShares !== false } };
  }

  async #bootstrap(id) {
    const st = this.state[id];
    await this.#instrument(st.asset);
    const { strategy } = getAssetParams(st.asset);
    const need = Math.min(1000, Math.max(150, warmupFor(strategy) * 3));
    const candles = this.demo
      ? st.market.history(need, st.timeframe)
      : await fetchClosedCandles(st.asset, st.timeframe, { limit: need });
    if (!candles.length) throw new Error('no candles returned (wrong symbol, or market closed with no recent data?)');

    st.closes = candles.map(c => c.close);
    st.highs = candles.map(c => c.high ?? c.close);
    st.lows = candles.map(c => c.low ?? c.close);
    st.lastTs = candles[candles.length - 1].timestamp;
    st.priceHistory = [];
    const histStart = Math.max(0, candles.length - MAX_HISTORY);
    for (let i = histStart; i < candles.length; i++) {
      const slice = st.closes.slice(0, i + 1);
      const ind = indicatorLines(slice, strategy);
      st.priceHistory.push({ time: candles[i].timestamp, price: st.closes[i], ...ohlcOf(candles[i]), ...ind });
    }
    st.lastPrice = st.closes[st.closes.length - 1];
    logger.info(`[${id}] loaded ${st.closes.length} historical candles (${st.timeframe})`);
    this.#catchUpRestored(id, candles);
  }

  /**
   * After a restart, run a restored position's stop-loss / take-profit / trailing stop over the candles
   * that closed while the bot was off, so a stop hit meanwhile closes it at a realistic price.
   */
  #catchUpRestored(id, candles) {
    const since = this.resumeFrom[id];
    delete this.resumeFrom[id];
    if (!since || !this.executor.getPosition(id)) return;
    const missed = candles.filter(c => c.timestamp > since);
    for (const c of missed) {
      const trade = this.executor.markToMarket(id, c);
      if (trade) {
        logger.warn(`[${id}] ${trade.reason} was hit while the bot was off (${new Date(c.timestamp).toISOString()})`);
        break;
      }
    }
    if (missed.length && this.executor.getPosition(id)) this.executor.lastPrices[id] = candles[candles.length - 1].close;
  }

  /** After a reconnect, replay candles missed while offline. */
  async #backfill(id) {
    const st = this.state[id];
    const candles = await fetchClosedCandles(st.asset, st.timeframe, { limit: 50, since: st.lastTs + 1 });
    const fresh = candles.filter(c => c.timestamp > st.lastTs);
    if (!fresh.length) return;
    logger.warn(`[${id}] backfilling ${fresh.length} missed candle(s)`);
    fresh.forEach((c, i) => this.handleCandle(id, c, { quiet: i < fresh.length - 1 }));
  }

  // ---------- core ----------

  /**
   * @param quiet  when true, update data/stops but do not act on the signal
   *               (older candles replayed during backfill / catch-up)
   */
  handleCandle(id, candle, { quiet = false } = {}) {
    const st = this.state[id];
    if (!st || candle.timestamp <= st.lastTs) return; // dedupe
    const params = getAssetParams(st.asset);
    const maxCloses = Math.min(1500, Math.max(400, warmupFor(params.strategy) * 4));

    st.lastTs = candle.timestamp;
    st.candleCount++;
    st.closes.push(candle.close);
    st.highs.push(candle.high ?? candle.close);
    st.lows.push(candle.low ?? candle.close);
    for (const a of [st.closes, st.highs, st.lows]) if (a.length > maxCloses) a.shift();
    st.lastPrice = candle.close;
    st.lastCandleTime = candle.timestamp;

    // stop-loss / take-profit / trailing / liquidation first
    const stopped = this.executor.markToMarket(id, candle);
    if (stopped) st.cooldownUntil = st.candleCount + params.strategy.cooldownCandles;
    this.#livePrice(id, candle.close, candle.high, candle.low ?? candle.close);

    this.risk.configure(this.portfolioLimits());
    this.risk.update(this.executor.getEquity(), candle.timestamp);

    const ind = indicatorLines(st.closes, params.strategy);
    st.priceHistory.push({ time: candle.timestamp, price: candle.close, ...ohlcOf(candle), ...ind });
    if (st.priceHistory.length > MAX_HISTORY) st.priceHistory.shift();

    this.#expirePending();

    st.lastSignal = quiet ? 'hold' : this.#signal(id, params);
    if (st.lastSignal !== 'hold') st.signalSeen = { side: st.lastSignal, time: Date.now() };
    if (st.notified && st.lastSignal !== st.notified.side) st.notified = null;
    const exited = this.#exitedSinceLastCandle(st, id);
    if (exited) st.reentryBlocked = exited;
    if (st.lastSignal !== st.reentryBlocked) st.reentryBlocked = false;
    const held = !!this.#position(id); // watches only on a position held before this candle's own signal
    if (st.lastSignal !== 'hold') this.#onSignal(id, st.lastSignal, candle.close, params);
    if (!quiet && held && st.lastSignal === 'hold') this.#buyWhileHolding(id, candle.close, params);
    if (!quiet && held) this.#watchPosition(id, candle.close, params);

    const eq = this.executor.getEquity();
    this.equityHistory.push({ time: Date.now(), equity: eq });
    this.history.record(eq);
    if (this.equityHistory.length > MAX_HISTORY) this.equityHistory.shift();

    logger.info(
      `[CANDLE ${id}] ${new Date(candle.timestamp).toISOString()} close ${candle.close.toFixed(2)} | ` +
      `signal ${st.lastSignal.toUpperCase()} | equity ${eq.toFixed(2)}${this.risk.halted ? ' | HALTED' : ''}`
    );
    this.#emit();
  }

  /** Send an alert to every channel that wants this event (email, Telegram). */
  #alert(event, msg) {
    this.notifier?.notify(event, msg);
    this.telegram?.notify(event, msg);
  }

  /** Alert every buy and sell (paper or real, signal or stop) that happened since the last check. */
  #alertNewTrades() {
    for (const list of [this.executor.trades, this.live.trades]) {
      let i = list.length;
      while (i > 0 && !this.seenTrades.has(list[i - 1])) i--;
      for (const t of list.slice(i)) { // oldest first
        this.seenTrades.add(t);
        this.#alert('trade', tradeAlert(t, this.state[t.symbol]?.asset));
      }
    }
  }

  /**
   * The signal for an asset on this candle: 'buy' (open a long), 'short' (open a short, paper only),
   * 'sell' (close the long), 'cover' (close the short) or 'hold'. Without a direction plugin it is the
   * strategy's own buy / sell / hold, as always.
   */
  #signal(id, params) {
    const st = this.state[id];
    const pos = this.#position(id);
    const direction = this.directionOf(id);
    const when = this.#when(id, pos);
    if (direction === 'long' && !pos?.short) return strategySignal(st.closes, params.strategy, { ...when, inPosition: !!pos, side: 'long' });
    if (pos) return positionSignal(st.closes, params.strategy, pos, when) === 'exit' ? (pos.short ? 'cover' : 'sell') : 'hold';
    return entrySignal(st.closes, params.strategy, direction, when) || 'hold';
  }

  /** What a strategy that trades by the clock needs (strategy-bias): the last candle's close time, the asset, when the position opened. */
  #when(id, pos) {
    const st = this.state[id];
    return { time: st.lastCandleTime + st.tfMs, asset: st.asset, openedAt: pos?.openedAt ?? null };
  }

  /** 'long' | 'short' | 'both' for an asset, from the plugins (api.direction); real money is 'long' unless real shorts are allowed. */
  directionOf(id) {
    const st = this.state[id];
    if (!st) return 'long';
    return directionFor(this.plugins?.directions, st.asset, {
      live: this.live.isLive(id),
      liveShorts: this.live.allowsShort(st.asset),
      onError: (plugin, err) => logger.error(`[PLUGINS] ${plugin} direction failed: ${err.message}`),
    });
  }

  /**
   * @param forced  why a position signal (src/strategy/signals.js) asks to sell: the sell goes on without asking
   *                the "On a sell signal" reaction again
   * @param why     { signal, note } of that signal, kept for the paper trade (display only)
   */
  #onSignal(id, side, price, params, { forced = null, why = null } = {}) {
    const st = this.state[id];
    if (!isEntry(side)) st.sellWhy = forced ? why : null; // a later plain sell signal is not that signal
    const behavior = getSettings().behavior;
    const pos = this.#position(id);
    const entry = isEntry(side);

    if (entry && pos) { // a buy signal while holding: never a second buy, but the signals may move the stop
      if (behavior !== 'signals') this.#applySignal('buy', id, pos, price, params);
      return;
    }
    if (!entry && !pos) return;
    if (side === 'short' && this.live.isLive(id) && !this.live.allowsShort(st.asset)) return; // real money shorts only with every lock open

    if (entry) {
      const check = this.#canBuy(id, params);
      if (!check.ok) {
        logger.warn(`[RISK] BUY ${id} skipped: ${check.reason}`);
        return;
      }
      const newsBlock = this.news.blockReason(st.asset);
      if (newsBlock) {
        if (st.newsBlocked !== newsBlock) { // log and list once per reason while the signal lasts
          st.newsBlocked = newsBlock;
          logger.warn(`[NEWS] BUY ${id} blocked: ${newsBlock}`);
          this.news.recordBlocked({ symbol: id, price, reason: newsBlock, live: this.live.isLive(id) });
          this.news.save();
        }
        return;
      }
      st.newsBlocked = null;
      const cal = this.calendarCheck(id);
      st.calendar = cal ? { at: Date.now(), allow: cal.allow, scale: cal.scale, text: describeCheck(cal), notes: cal.notes, live: this.live.isLive(id) } : null;
      if (cal && !cal.allow) {
        const key = st.calendar.text.replace(/\d+/g, '#'); // "FOMC in 42 minutes" and "in 41 minutes" are one reason
        if (st.calendarBlocked !== key) { // log and list once per reason while the signal lasts
          st.calendarBlocked = key;
          logger.warn(`[CALENDAR] BUY ${id} ${st.calendar.text}`);
          this.#recordCalendar(id, price, st.calendar.text, 'blocked');
        }
        return;
      }
      st.calendarBlocked = null;
      const plug = this.#pluginCheck(id, price);
      if (!plug.allow) {
        const why = plug.reasons.join('; ') || 'blocked by a plugin';
        if (st.pluginBlocked !== why) { // log once per reason while the signal lasts
          st.pluginBlocked = why;
          logger.warn(`[PLUGINS] BUY ${id} blocked: ${why}`);
        }
        return;
      }
      st.pluginBlocked = null;
      if (st.reentryBlocked === side) {
        logger.info(`[RE-ENTRY] ${side.toUpperCase()} ${id} skipped: just exited, waiting for a new ${side} signal`);
        return;
      }
      if (st.candleCount < st.cooldownUntil) {
        logger.info(`[COOLDOWN] BUY ${id} skipped (${st.cooldownUntil - st.candleCount} candle(s) left)`);
        return;
      }
    }

    // the "On a sell signal" reaction (signals plugin) may keep the position, or only tighten its stop
    // (not for a strategy whose sell is final, such as the end of a bias window)
    if (!entry && !forced && behavior !== 'signals' && !hasFinalExit(params.strategy) && this.#applySignal('sell', id, pos, price, params)) return;

    // a signal can last several candles (the trend entry window, the sell while below): alert once
    if (behavior !== 'auto' && st.notified?.side === side && st.notified.behavior === behavior) return;

    if (behavior === 'signals') {
      st.notified = { side, behavior };
      logger.info(`[SIGNAL ONLY] ${side.toUpperCase()} ${id} @ ${price.toFixed(4)}`);
      const pair = st.asset.symbol;
      this.#alert('signal', { short: `${side.toUpperCase()} signal ${pair}`, line: `${SIDE_WORD[side]} signal for ${pair} (${st.asset.venue}) at ${priceIn(price, id)}, ${describeStrategy(params.strategy).label.toLowerCase()}. Alerts only: the bot did not trade.` });
      return;
    }
    if (behavior === 'auto') {
      this.#execute(side, id, price, 'signal');
      return;
    }
    // approve
    for (const p of this.pending.values()) {
      if (p.symbol === id && p.side === side) return; // already waiting
    }
    st.notified = { side, behavior };
    const pid = String(++this.pendingSeq);
    this.pending.set(pid, {
      id: pid, symbol: id, side, price, live: this.live.isLive(id),
      createdAt: Date.now(),
      expiresAt: Date.now() + config.risk.pendingTtlMs,
    });
    this.#alert('approval', { short: `Approve ${side.toUpperCase()} ${st.asset.symbol}?`, line: `${SIDE_WORD[side]} ${st.asset.symbol} (${st.asset.venue}) at ${priceIn(price, id)} is waiting for your approval${this.live.isLive(id) ? ' (real money)' : ''}. It expires in ${Math.round(config.risk.pendingTtlMs / 60000)} minutes.` });
    logger.info(`[APPROVAL NEEDED] #${pid} ${side.toUpperCase()} ${id} @ ${price.toFixed(4)} (expires in ${Math.round(config.risk.pendingTtlMs / 60000)} min)`);
  }

  /**
   * At each candle close: the signals' watches on the open position (trend turning, sharp drop, overbought,
   * no progress; src/strategy/signals.js). A sell goes through the usual path (auto, approve) as a signal sale;
   * a tighter stop is set at once. Nothing in "Alerts only" mode, nothing without an open position.
   */
  #watchPosition(id, price, params) {
    const pos = this.#position(id);
    if (!pos || getSettings().behavior === 'signals') return;
    const answer = this.#answerFor('candle', id, pos, price, params);
    if (answer?.action === 'sell') {
      logger.info(`[SIGNALS] ${id} sell: ${answer.reason}`);
      this.#onSignal(id, pos.short ? 'cover' : 'sell', price, params, { forced: answer.reason, why: signalWhy(answer) });
    } else if (answer?.action === 'stop') this.#carryOut(id, pos, answer);
  }

  /**
   * A buy signal while holding a long: the strategy would buy now if it held nothing. It is asked as if flat,
   * because in a position a strategy only answers sell or hold. Never a second buy; the signals may move the stop.
   */
  #buyWhileHolding(id, price, params) {
    const pos = this.#position(id);
    if (!pos || pos.short || this.directionOf(id) !== 'long' || getSettings().behavior === 'signals') return;
    if (strategySignal(this.state[id].closes, params.strategy, { ...this.#when(id, pos), inPosition: false, side: 'long' }) === 'buy') this.#applySignal('buy', id, pos, price, params);
  }

  /** The signals' answer for one event on this position (paper or real money). */
  #answerFor(event, id, pos, price, params) {
    const st = this.state[id];
    const live = this.live.isLive(id);
    const breakEven = live ? liveBreakEven(pos, params.risk.feePct) : this.executor.breakEven(id);
    const answer = reactToSignal({ event, position: pos, price, closes: st.closes, tfMs: st.tfMs, breakEven, params: params.strategy, own: ownSignalsOf(pos), now: Date.now() });
    if (answer?.note) logger.warn(`[SIGNALS] ${id}: ${answer.note}`);
    noteSignal(pos, answer); // counted on the position, copied to its closing trade (display only)
    return answer;
  }

  /**
   * What the strategy's sell (or buy) signal does to this position, through the signals plugin. true = keep it
   * (held, or its stop tightened); false = go on as usual (sell). The same for paper and real money: a real stop
   * is moved on the exchange by the live desk (cancel + replace, only ever closer to the price).
   */
  #applySignal(event, id, pos, price, params) {
    const answer = this.#answerFor(event, id, pos, price, params);
    if (!answer || answer.action === 'sell') return false;
    this.#carryOut(id, pos, answer);
    return true;
  }

  /** Carry out a 'hold' or 'stop' answer; logged once per answer and position. */
  #carryOut(id, pos, answer) {
    const st = this.state[id];
    if (this.live.isLive(id)) {
      if (answer.action !== 'stop') return;
      const job = this.live.tightenStop(id, answer.stop);
      if (job) job.then((moved) => moved && (markTrailingOn(pos, answer), (pos.stopBy = signalWhy(answer)), noteMoved(pos, answer), logger.info(`[SIGNALS] ${id} real stop moved to ${answer.stop.toFixed(4)}: ${answer.reason}`)),
        (err) => logger.error(`[SIGNALS] ${id} could not move the real stop: ${err.message}`));
      return;
    }
    const moved = answer.action === 'stop' ? this.executor.tightenStop(id, answer.stop, signalWhy(answer)) : false;
    if (moved && answer.trail) this.executor.markTrailing(id, Date.now(), answer.label || 'Signal');
    if (moved) noteMoved(pos, answer);
    const key = `${pos.openedAt}|${answer.signal}|${answer.action}`;
    if (moved || st.exitKept !== key) {
      st.exitKept = key;
      const what = answer.action === 'hold' ? 'kept' : moved ? `kept, stop moved to ${answer.stop.toFixed(4)}` : 'kept, stop already as tight';
      logger.info(`[SIGNALS] ${id} ${what}: ${answer.reason}`);
    }
    if (moved) { this.saveSoon(); this.#emit(); }
  }

  /** 'buy' or 'short' (the entry of the position closed) when this asset was closed (signal, stop, by you...) since the last check, else false. */
  #exitedSinceLastCandle(st, id) {
    let exited = false;
    const lists = { paper: this.executor.trades, live: this.live.trades };
    const seen = st.seenTrades || {};
    for (const [k, list] of Object.entries(lists)) {
      for (let i = seen[k] ?? list.length; i < list.length; i++) if (list[i].symbol === id && list[i].side === 'sell') exited = list[i].short ? 'short' : 'buy';
      seen[k] = list.length;
    }
    st.seenTrades = seen;
    return exited;
  }

  #expirePending() {
    const now = Date.now();
    for (const [pid, p] of this.pending) {
      if (p.expiresAt <= now) {
        this.pending.delete(pid);
        logger.info(`[APPROVAL] #${pid} ${p.side} ${p.symbol} expired`);
      }
    }
  }

  /** Open position for an asset: the real one when it trades real money, else the paper one. */
  #position(id) {
    return this.live.isLive(id) ? this.live.getPosition(id) : this.executor.getPosition(id);
  }

  /** Buy checks: a halt (panic, drawdown, daily loss) blocks real buys too. */
  #canBuy(id, params) {
    if (this.currencyOff && this.#currencyOf(id) === this.currencyOff) return { ok: false, reason: `${currencyName(this.currencyOff)} switched off` };
    if (!this.live.isLive(id)) {
      const check = this.risk.canOpen(this.executor.openCount(), params.risk.maxOpenPositions);
      if (!check.ok) return check;
      const g = this.groupExposure(this.state[id].asset.type, params.risk);
      if (g.room < this.executor.getEquity() * 0.01) {
        return { ok: false, reason: `${GROUP_NAME[g.type] || g.type} positions already use ${(g.pct * 100).toFixed(0)}% of the account (limit ${(g.limit * 100).toFixed(0)}%)` };
      }
      return check;
    }
    if (this.risk.halted) return { ok: false, reason: `halted (${this.risk.haltReason})` };
    return this.live.canBuy(id);
  }

  #livePrice(id, price, high, low) {
    if (!this.live.getPosition(id)) return;
    const st = this.state[id];
    const pending = this.live.onPrice(id, price, high, low); // a real short follows the lows
    pending?.then((t) => { if (t?.side === 'sell') st.cooldownUntil = st.candleCount + getAssetParams(st.asset).strategy.cooldownCandles; });
  }

  /** Tell the plugins that watch real orders (api.liveOrder) what happened: copies only, a failing listener is logged. */
  #tellLiveOrder(event) {
    for (const h of this.plugins?.liveOrders || []) {
      try { h.fn(structuredClone(event)); } catch (err) { logger.error(`[PLUGINS] ${h.plugin} real-order watch failed: ${err.message}`); }
    }
  }

  /**
   * What a real buy may spend: the same risk-based size as a paper buy (in the asset's currency), never more
   * than LIVE_MAX_ORDER (the live desk caps it again). The paper account's cash and group limits do not apply
   * to real money: when they leave nothing, the cap is used, as before.
   */
  #liveCost(id, price, params) {
    const max = this.live.opts.maxOrder;
    try {
      const d = this.sizing(id, price, params);
      const fx = this.#paperExtras(this.state[id].asset, params).extras?.fx || 1;
      const cost = d.qty > 0 && (d.limitedBy === 'risk' || d.limitedBy === 'cap' || d.limitedBy === 'order') ? d.notional / fx : max;
      return Math.min(max, cost);
    } catch {
      return max;
    }
  }

  /** An asset's strategy as { name, label } (e.g. { name: 'dip', label: 'Buy dips' }); null if its settings can't be read. */
  #strategyName(asset) {
    try { const { name, label } = describeStrategy(getAssetParams(asset).strategy); return { name, label }; } catch { return null; }
  }

  /** The two line names of an asset's strategy (e.g. ['SMA 9', 'SMA 21']); null if its settings can't be read. */
  #lineNames(asset) {
    try { return describeStrategy(getAssetParams(asset).strategy).lines; } catch { return null; }
  }

  /** Real-money order: runs in the background; the result (or the error) shows up in the status. */
  #executeLive(side, id, price, params, how = 'signal') {
    const st = this.state[id];
    const plan = {
      stopLossPct: stopDistance(params.risk, st, price).pct, // fixed or ATR stop, as for paper buys
      takeProfitPct: params.risk.takeProfitPct,
      trailingStopPct: params.risk.trailingStopPct,
      takeProfitRunPct: params.risk.takeProfitRunPct,
    };
    const open = side === 'short' ? (...a) => this.live.short(...a) : (...a) => this.live.buy(...a); // a short only gets here with every lock open
    const job = !isEntry(side) // 'sell' closes a long, 'cover' buys back a short: the live desk knows which it holds
      ? this.live.sell(id, price, 'signal').then((t) => { st.cooldownUntil = st.candleCount + params.strategy.cooldownCandles; return t; })
      : open(st.asset, price, { wantCost: this.#liveCost(id, price, params), ...plan, openedBy: openedBy(how, this.#strategyName(st.asset)) });
    // what paper would have assumed for the same order (for the paper-vs-real comparison plugins); no effect on the order
    const told = { id, side, signalPrice: price, plan: { ...plan, feePct: params.risk.feePct, slippagePct: this.executor.fillGap(id) }, at: Date.now() };
    this.#tellLiveOrder({ ...told, phase: 'placed' });
    job.then((result) => this.#tellLiveOrder({ ...told, phase: 'filled', result: result ?? null, at: Date.now() }),
      (err) => this.#tellLiveOrder({ ...told, phase: 'failed', error: String(err?.message || err), at: Date.now() }));
    job.catch(() => {}); // logged and shown by the live desk
    return job;
  }

  /** @param how  'signal' (automatic) or 'approved': how a new position is opened, kept on it (display only) */
  #execute(side, id, price, how = 'signal') {
    const st = this.state[id];
    const params = this.paramsOf(id);
    if (this.live.isLive(id)) return side === 'short' && !this.live.allowsShort(st.asset) ? null : this.#executeLive(side, id, price, params, how); // real shorts only with every lock open

    if (!isEntry(side)) {
      const trade = this.executor.close(id, price, 'signal', { time: st.lastCandleTime ?? Date.now(), why: st.sellWhy });
      st.sellWhy = null;
      if (trade) st.cooldownUntil = st.candleCount + params.strategy.cooldownCandles;
      return trade;
    }

    const sized = this.sizing(id, price, params);
    const { leverage, stop } = sized;
    let { qty, limitedBy } = sized;
    // calendar rules can make a paper entry smaller, never bigger (real-money orders are not changed here)
    const cal = this.calendarCheck(id);
    if (cal?.allow && cal.scale < 1 && qty > 0) {
      const { extras } = this.#paperExtras(st.asset, params, this.#walletOf(id));
      qty *= cal.scale;
      if (extras.wholeShares) qty = Math.floor(qty + 1e-9);
      if (qty <= 0) limitedBy = `calendar rule (${describeCheck(cal)}) leaves less than one share`;
      else {
        logger.info(`[CALENDAR] BUY ${id} ${describeCheck(cal)}`);
        this.#recordCalendar(id, price, describeCheck(cal), 'reduced');
      }
    }
    // plugins can make a paper entry smaller too, never bigger
    const plug = this.#pluginCheck(id, price);
    if (plug.allow && plug.scale < 1 && qty > 0) {
      const { extras } = this.#paperExtras(st.asset, params, this.#walletOf(id));
      qty *= plug.scale;
      if (extras.wholeShares) qty = Math.floor(qty + 1e-9);
      if (qty <= 0) limitedBy = `a plugin (${plug.reasons.join('; ') || 'smaller size'}) leaves less than one share`;
      else logger.info(`[PLUGINS] BUY ${id} size x${plug.scale}${plug.reasons.length ? `: ${plug.reasons.join('; ')}` : ''}`);
    }
    if (qty <= 0) {
      logger.warn(`[RISK] BUY ${id}: computed size is 0 (${limitedBy})`);
      return null;
    }
    const { extras } = this.#paperExtras(st.asset, params, this.#walletOf(id));
    return this.executor.open(id, price, {
      ...extras,
      qty,
      leverage,
      stopLossPct: stop.pct,
      takeProfitPct: params.risk.takeProfitPct,
      trailingStopPct: params.risk.trailingStopPct,
      takeProfitRunPct: params.risk.takeProfitRunPct,
      feePct: params.risk.feePct,
      sellFees: params.risk.sellFees,
      time: st.lastCandleTime ?? Date.now(),
      short: side === 'short',
      openedBy: openedBy(how, this.#strategyName(st.asset)),
    });
  }

  /** The plugins' values kept in the state file (api.saved): { key: value }. */
  #pluginValues() {
    const out = {};
    for (const v of this.plugins?.saved || []) {
      try { out[v.key] = v.get(); } catch (err) { logger.error(`[PLUGINS] ${v.plugin} could not give ${v.key}: ${err.message}`); }
    }
    return out;
  }

  /** Give each plugin its saved value back (only the keys present in the file, as before the plugins). */
  #restorePluginValues(s) {
    for (const v of this.plugins?.saved || []) {
      if (!s[v.key]) continue;
      try { v.set(s[v.key]); } catch (err) { logger.error(`[PLUGINS] ${v.plugin} could not restore ${v.key}: ${err.message}`); }
    }
  }

  /** The plugins' fields of the dashboard status (api.status); a failing one is left out. */
  #pluginStatus() {
    const out = {};
    for (const f of this.plugins?.status || []) {
      try { out[f.key] = f.fn(); } catch (err) { logger.error(`[PLUGINS] ${f.plugin} status ${f.key} failed: ${err.message}`); }
    }
    return out;
  }

  /** The alert channels that are loaded (email from its plugin, Telegram): used by the daily summary. */
  alertChannels() {
    return [this.notifier, this.telegram].filter(Boolean);
  }

  /** The plugins' beforeEntry checks for a buy of `id` now: { allow, scale, reasons, notes }. */
  #pluginCheck(id, price) {
    const st = this.state[id];
    const ctx = { id, asset: st.asset, price, time: Date.now(), realMoney: this.live.isLive(id), backtest: false };
    return runBeforeEntry(this.plugins?.beforeEntry || [], ctx, { onError: (plugin, err) => logger.error(`[PLUGINS] ${plugin} entry check failed: ${err.message}`) });
  }

  /**
   * Calendar and event rules for a new entry of `id` now: null when no rule is on, otherwise
   * { allow, scale, reasons, notes }. Exits and stops never pass through here.
   */
  calendarCheck(id, t = Date.now()) {
    const st = this.state[id];
    if (!st) return null;
    const rules = getCalendarRules(id);
    if (!anyRuleOn(rules)) return null;
    return checkEntry({ asset: st.asset, t, rules, events: this.events.store, tz: config.timezone, strategy: getAssetParams(st.asset).strategy.name });
  }

  #recordCalendar(id, price, text, kind) {
    this.calendarLog.unshift({ at: Date.now(), symbol: id, price, text, kind, live: this.live.isLive(id) });
    this.calendarLog.length = Math.min(this.calendarLog.length, 30);
  }

  /** Today strip, event-file status and the recent calendar decisions, for the dashboard. */
  calendarStatus() {
    return {
      today: todayStrip({ assets: this.assets, store: this.events.store }),
      events: this.events.status(this.assets),
      log: this.calendarLog.slice(0, 15),
      rulesOn: this.symbols.filter(id => anyRuleOn(getCalendarRules(id))),
      timezone: config.timezone,
    };
  }

  /** Read the event files again (after adding or changing one). */
  reloadEvents() {
    this.events.reload();
    this.#emit();
    return this.events.status(this.assets);
  }

  /** Account-wide limits: config < dashboard settings (per-asset overrides do not change them). */
  portfolioLimits() {
    return { ...config.risk, ...getRiskOverrides() };
  }

  /** Value of open paper positions of one asset type (crypto, stock, forex) and the room left under its limit. */
  groupExposure(type, risk = this.portfolioLimits()) {
    const equity = this.executor.getEquity();
    let value = 0;
    for (const [sym, pos] of Object.entries(this.executor.positions)) {
      const t = this.state[sym]?.asset.type ?? (() => { try { return parseAsset(sym).type; } catch { return 'crypto'; } })();
      if (t === type) value += pos.qty * (this.executor.lastPrices[sym] ?? pos.entry) * (pos.wallet ? walletRate(this.executor, pos.wallet) : this.executor.fxOf(sym) || pos.fx || 1);
    }
    const limit = risk.maxGroupExposurePct ?? 1;
    const room = limit >= 1 ? Infinity : Math.max(0, limit * equity - value);
    return { type, value, pct: equity > 0 ? value / equity : 0, limit, room };
  }

  /** The second paper cash a paper asset trades from, or null (the account's own cash; always for real money). */
  #walletOf(id) {
    return this.live.isLive(id) ? null : walletFor(this.executor, id);
  }

  /** An asset's parameters as it trades now: a buy from the cash of its own currency pays no conversion cost. */
  paramsOf(id) {
    return getAssetParams(this.state[id].asset, { ownCash: !!this.#walletOf(id) });
  }

  /**
   * The most one buy of `id` may be worth, in the asset's currency. Real money: always LIVE_MAX_ORDER. Paper: the
   * amount chosen in Settings (0 = no amount, the risk limits decide); nothing chosen = LIVE_MAX_ORDER too.
   */
  #mostPerBuy(id) {
    const realMax = this.live?.opts?.maxOrder ?? config.live.maxOrder;
    const chosen = getSettings().paperBuyAmount;
    if (this.live.isLive(id) || chosen === null) return realMax;
    return chosen === 0 ? Infinity : chosen;
  }

  /** The money a buy is sized on: its own currency's part of the paper account. Real buys keep the whole account. */
  #sizingMoney(id, wallet) {
    const ex = this.executor;
    if (this.live.isLive(id)) return { equity: ex.getEquity(), cash: ex.getStats().cash };
    return { equity: ex.equityOf(wallet), cash: wallet ? ex.wallet.cash : ex.cash };
  }

  /** The two paper cashes for the dashboard: [{ ccy, cash, equity, rate }], the account's own first; null with one. */
  paperWallets() {
    const ex = this.executor;
    if (!ex.wallet) return null;
    return [
      { ccy: accountCurrency(), cash: ex.cash, equity: ex.equityOf(null), rate: 1 },
      { ccy: ex.wallet.ccy, cash: ex.wallet.cash, equity: ex.equityOf(ex.wallet.ccy), rate: ex.wallet.rate },
    ];
  }

  /** Move paper cash into the other currency (`into`) or back, at `rate`; `amount` in the currency it leaves. */
  movePaperCash({ into, amount, rate }) {
    this.#checkCurrencyOn(otherCurrency(accountCurrency()));
    moveCash(this.executor, { ccy: otherCurrency(accountCurrency()), into: !!into, amount, rate });
    logger.warn(`[PAPER] moved ${amount.toFixed(2)} ${into ? 'into' : 'back from'} ${this.executor.wallet.ccy} at ${rate}`);
    this.save();
    this.#emit();
  }

  /** Back to one paper cash, at `rate`. */
  closePaperWallet(rate) {
    closeWallet(this.executor, rate);
    logger.warn('[PAPER] back to one cash');
    this.save();
    this.#emit();
  }

  /** A newer rate for the second paper cash (nothing without one). */
  setPaperWalletRate(rate) {
    if (setWalletRate(this.executor, rate)) this.saveSoon();
  }

  /**
   * Size of a paper buy of `id` at `price`: stop distance (fixed or ATR), then the quantity that loses
   * about the risk per trade at the stop after fees and slippage, within the position, cash and group limits.
   * With a second paper cash each currency is sized on its own money; the amounts are then in that currency.
   */
  sizing(id, price, params = this.paramsOf(id)) {
    const st = this.state[id];
    // leverage is a crypto/futures-style setting; stocks always trade 1x
    const leverage = st.asset.type === 'stock' ? 1 : getSettings().leverage;
    const stop = stopDistance(params.risk, st, price);
    const wallet = this.#walletOf(id);
    const { extras, error } = this.#paperExtras(st.asset, params, wallet);
    if (error) return { qty: 0, limitedBy: error, riskPct: 0, notional: 0, stopLossPct: stop.pct, leverage, stop };
    const fx = extras.fx ?? 1;
    const detail = this.risk.sizeDetail({
      ...this.#sizingMoney(id, wallet),
      price: price * fx, // account money per share; the quantity is the same

      leverage,
      feePct: params.risk.feePct,
      slippagePct: this.executor.fillGap(id),
      groupRoom: this.groupExposure(st.asset.type, params.risk).room / walletRate(this.executor, wallet),
      orderRoom: this.#mostPerBuy(id) * fx,
      riskPerTradePct: params.risk.riskPerTradePct,
      stopLossPct: stop.pct,
      maxPositionPct: params.risk.maxPositionPct,
    });
    if (extras.wholeShares && detail.qty > 0) {
      const whole = Math.floor(detail.qty + 1e-9);
      const fill = price * fx * (1 + this.executor.fillGap(id));
      return { ...detail, qty: whole, notional: whole * fill, riskPct: detail.qty ? (detail.riskPct * whole) / detail.qty : 0, limitedBy: whole ? detail.limitedBy : 'one share costs more than the size allowed', leverage, stop };
    }
    return { ...detail, leverage, stop };
  }

  /** Resume after a halt; the drawdown and daily loss are measured again from the current account value. */
  resumeTrading() {
    this.risk.resume({ equity: this.executor.getEquity() });
    this.saveSoon();
    this.#emit();
  }

  approve(pid) {
    const p = this.pending.get(String(pid));
    if (!p) throw new Error('Pending order not found (maybe expired)');
    this.pending.delete(p.id);

    const st = this.state[p.symbol];
    const price = st.lastPrice || p.price;
    const pos = this.#position(p.symbol);
    if (isEntry(p.side)) {
      if (pos) throw new Error('Position already open');
      const check = this.#canBuy(p.symbol, getAssetParams(st.asset));
      if (!check.ok) throw new Error(`Risk check failed: ${check.reason}`);
      const newsBlock = this.news.blockReason(st.asset);
      if (newsBlock) throw new Error(`Blocked by the news filter: ${newsBlock}`);
      const cal = this.calendarCheck(p.symbol);
      if (cal && !cal.allow) throw new Error(`Blocked by a calendar rule: ${describeCheck(cal).replace(/^blocked: /, '')}`);
      const plug = this.#pluginCheck(p.symbol, price);
      if (!plug.allow) throw new Error(`Blocked: ${plug.reasons.join('; ') || 'by a plugin'}`);
    } else if (!pos) {
      throw new Error('No open position to sell');
    }
    this.#execute(p.side, p.symbol, price, 'approved');
    this.#emit();
    return { ...p, executedAt: price };
  }

  reject(pid) {
    if (!this.pending.delete(String(pid))) throw new Error('Pending order not found');
    this.#emit();
  }

  // ---------- assets ----------

  #persistAssets() {
    if (this.demo) return;
    try { saveStoredAssets([...this.assets, ...this.parked].map(a => a.id)); } catch (err) { logger.error(`Could not save the asset list: ${err.message}`); }
  }

  /** Add an asset ("bybit:ETH/USDT", "alpaca:AAPL", ...). Loads its history first when the bot is running. */
  async addAsset(spec) {
    const asset = parseAsset(spec); // throws a readable error for unknown exchanges / bad symbols
    if (asset.type === 'forex' && !this.forexOn) throw new Error('Forex is off: add OANDA_API_TOKEN to your .env file and restart to trade currency pairs');
    this.#checkCurrencyOn(this.#currencyOf(asset));
    if (this.state[asset.id]) throw new Error(`${asset.id} is already in the list`);
    if (this.assets.length >= MAX_ASSETS) throw new Error(`At most ${MAX_ASSETS} assets are supported`);

    this.#initState(asset);
    if (this.running) {
      try {
        await this.#bootstrap(asset.id);
      } catch (err) {
        delete this.state[asset.id];
        throw new Error(`Could not load ${asset.id}: ${err.message}`);
      }
      this.#startFeed(asset);
    }
    this.assets.push(asset);
    this.symbols.push(asset.id);
    this.#persistAssets();
    logger.info(`[${asset.id}] added`);
    this.#emit();
    return asset;
  }

  /**
   * Change one asset's candle size. Reloads its history at the new size and restarts its feed;
   * on failure (e.g. the exchange does not offer that size) the old size is kept.
   * Open positions, stops and targets are untouched. `tf` null goes back to the configured size.
   */
  async setTimeframe(id, tf) {
    const st = this.state[id];
    if (!st) throw new Error('Unknown asset');
    const previous = getTimeframeOverride(id);
    setTimeframeOverride(st.asset, tf); // validates
    const next = getAssetParams(st.asset).timeframe;
    if (next === st.timeframe) { this.saveSoon(); this.#emit(); return next; }

    const old = { timeframe: st.timeframe, tfMs: st.tfMs, closes: st.closes, highs: st.highs, lows: st.lows, priceHistory: st.priceHistory, lastTs: st.lastTs, candleCount: st.candleCount, cooldownUntil: st.cooldownUntil, lastSignal: st.lastSignal, signalSeen: st.signalSeen };
    const wasFeeding = !!st.feed;
    if (st.feed) { st.feed.clearCallbacks(); st.feed.stop(); st.feed = null; }
    st.timeframe = next;
    st.tfMs = timeframeToMs(next);
    st.lastSignal = 'hold';
    st.signalSeen = null;
    st.candleCount = 0;
    st.cooldownUntil = 0;
    for (const [pid, p] of this.pending) if (p.symbol === id) this.pending.delete(pid); // signals from the old candles
    try {
      if (this.running) await this.#bootstrap(id);
      else { st.closes = []; st.highs = []; st.lows = []; st.priceHistory = []; st.lastTs = 0; }
      st.error = null;
    } catch (err) {
      Object.assign(st, old);
      setTimeframeOverride(st.asset, previous);
      if (wasFeeding) this.#startFeed(st.asset);
      throw new Error(`Could not switch ${id} to ${next} candles: ${err.message}`);
    }
    if (this.running) this.#startFeed(st.asset);
    logger.info(`[${id}] candles changed from ${old.timeframe} to ${next}`);
    this.saveSoon();
    this.#emit();
    return next;
  }

  /**
   * Change one asset's strategy. Reloads its history (a strategy may need more candles) and restarts
   * its feed; an open position stays and is now closed by the new strategy's rules and its stops.
   * `name` null goes back to the configured strategy.
   */
  async setStrategy(id, name) {
    const st = this.state[id];
    if (!st) throw new Error('Unknown asset');
    const previous = getStrategyOverride(id);
    setStrategyOverride(id, name); // validates
    await this.#restartStrategy(id, () => setStrategyOverride(id, previous));
    logger.info(`[${id}] strategy is now ${describeStrategy(getAssetParams(st.asset).strategy).label}`);
    this.saveSoon();
    this.#emit();
    return getAssetParams(st.asset).strategy.name;
  }

  /**
   * Change strategy options: the defaults of one strategy (no `id`) or one asset's own values (`values` =
   * the complete set, {} = back to the defaults). Every asset that now uses other values re-reads its
   * history with them, like a strategy switch. Returns the checked values.
   */
  async setStrategyOptions({ strategy, id = null, values }) {
    if (id && !this.state[id]) throw new Error('Unknown asset');
    const before = Object.fromEntries(Object.keys(this.state).map((a) => [a, JSON.stringify(getAssetParams(this.state[a].asset).strategy)]));
    const undo = snapshotStrategyOptions();
    const checked = setStrategyOptions({ strategy, id, values }); // validates
    const changed = Object.keys(this.state).filter((a) => JSON.stringify(getAssetParams(this.state[a].asset).strategy) !== before[a]);
    for (const a of changed) await this.#restartStrategy(a, () => restoreStrategyOptions(undo));
    if (changed.length) logger.info(`[STRATEGY] new ${strategy} options for ${id || 'every asset using it'}: ${changed.join(', ')}`);
    this.saveSoon();
    this.#emit();
    return checked;
  }

  /** Every asset's strategy choice and the strategy options set in the dashboard, copies: { strategies, strategyOptions }. */
  strategySetup() {
    return { strategies: snapshotStrategyChoices(), strategyOptions: snapshotStrategyOptions() };
  }

  /**
   * Put a whole strategy setup in place at once (a strategy profile): every asset's strategy choice and the
   * strategy options, as given by strategySetup(). Assets whose strategy or values change re-read their history,
   * like a strategy switch; open positions stay and follow the new rules. If one fails, the old setup comes back.
   */
  async applyStrategySetup({ strategies = {}, strategyOptions = {} } = {}) {
    const paramsOf = (a) => JSON.stringify(getAssetParams(this.state[a].asset).strategy);
    const before = Object.fromEntries(Object.keys(this.state).map((a) => [a, paramsOf(a)]));
    const undo = this.strategySetup();
    const putBack = () => { replaceStrategyChoices(undo.strategies); restoreStrategyOptions(undo.strategyOptions); };
    replaceStrategyChoices(strategies);
    restoreStrategyOptions(strategyOptions);
    const changed = Object.keys(this.state).filter((a) => paramsOf(a) !== before[a]);
    const done = [];
    try {
      for (const a of changed) { await this.#restartStrategy(a, putBack); done.push(a); }
    } catch (err) {
      // the old setup is back: the assets already switched read their history again with it
      for (const a of done) { try { await this.#restartStrategy(a, () => {}); } catch { /* its feed runs again; the next candle retries */ } }
      this.#emit();
      throw err;
    }
    if (changed.length) logger.info(`[STRATEGY] new strategy setup for ${changed.join(', ')}`);
    this.saveSoon();
    this.#emit();
    return changed;
  }

  /** After a strategy or option change: drop what the old rules decided and re-read the history. `undo` runs if that fails. */
  async #restartStrategy(id, undo) {
    const st = this.state[id];
    for (const [pid, p] of this.pending) if (p.symbol === id) this.pending.delete(pid); // decided by the old strategy
    st.lastSignal = 'hold';
    st.signalSeen = null;
    st.notified = null;
    st.cooldownUntil = 0;
    const wasFeeding = !!st.feed;
    if (!this.running) return;
    if (st.feed) { st.feed.clearCallbacks(); st.feed.stop(); st.feed = null; }
    try {
      await this.#bootstrap(id);
    } catch (err) {
      undo();
      if (wasFeeding) this.#startFeed(st.asset);
      throw new Error(`Could not switch ${id} to the new strategy: ${err.message}`);
    }
    this.#startFeed(st.asset);
  }

  removeAsset(id) {
    const st = this.state[id];
    if (!st) throw new Error('Unknown asset');
    if (this.executor.getPosition(id) || this.live.getPosition(id)) throw new Error('Close the open position first');
    if (this.live.isLive(id)) throw new Error('Switch it back to paper trading first');
    if (this.assets.length <= 1) throw new Error('Keep at least one asset in the list');

    if (st.feed) { st.feed.clearCallbacks(); st.feed.stop(); }
    delete this.state[id];
    this.assets = this.assets.filter(a => a.id !== id);
    this.symbols = this.symbols.filter(s => s !== id);
    for (const [pid, p] of this.pending) if (p.symbol === id) this.pending.delete(pid);
    setTimeframeOverride(st.asset, null);
    setStrategyOverride(id, null);
    this.#persistAssets();
    logger.info(`[${id}] removed`);
    this.#emit();
  }

  /**
   * Switch an asset between paper and real money. Turning it on needs `confirm` to equal the asset id,
   * no open paper position on it, and the checks in LiveDesk (LIVE_TRADING, keys).
   */
  setLive(id, on, confirm) {
    const st = this.state[id];
    if (!st) throw new Error('Unknown asset');
    if (on) {
      if (confirm !== id) throw new Error('Type the asset name to confirm real-money trading');
      if (this.executor.getPosition(id)) throw new Error('Close the paper position on this asset first');
    }
    this.live.setLive(st.asset, !!on);
    for (const [pid, p] of this.pending) if (p.symbol === id) this.pending.delete(pid); // decided under the other mode
    this.save();
    this.#emit();
    return this.live.isLive(id);
  }

  /**
   * Switch a whole platform between paper and real money. Turning it on needs `confirm` to equal the
   * platform id (e.g. "binance") plus the LiveDesk checks (LIVE_TRADING, real-money keys).
   */
  setVenueLive(venue, on, confirm) {
    const v = String(venue || '').toLowerCase();
    if (!/^[a-z0-9]{2,20}$/.test(v)) throw new Error('Unknown platform');
    const want = this.venueConfirmText(v);
    if (on && confirm !== want) throw new Error(`Type ${want} to confirm real-money trading on this platform`);
    this.live.setVenueLive(v, !!on);
    if (!on) for (const [pid, p] of this.pending) if (p.live && p.symbol.startsWith(`${v}:`)) this.pending.delete(pid);
    this.save();
    this.#emit();
    return this.live.isVenueLive(v);
  }

  /** What must be typed to switch a platform to real money (the platform id; some brokers ask for more). */
  venueConfirmText(venue) {
    return VENUE_CONFIRM[venue] || getVenue(venue)?.confirmText || venue;
  }

  /** Paper and real trades together, oldest first (without a currency that is off). */
  getTrades() {
    return [...this.executor.trades, ...this.live.trades.filter(t => !this.isHidden(t.symbol))].sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  }

  /** Close one position at the latest price (dashboard button). */
  closePosition(id) {
    const st = this.state[id];
    if (st && this.live.getPosition(id)) return this.live.sell(id, st.lastPrice, 'manual'); // a promise
    if (!st || !this.executor.getPosition(id)) throw new Error('No open position for this asset');
    const trade = this.executor.close(id, st.lastPrice, 'manual', { time: st.lastCandleTime ?? Date.now() });
    this.#emit();
    return trade;
  }

  /** Close a paper position for a plugin (e.g. before the market closes). Real-money positions are never touched. */
  closePaper(id, reason) {
    if (!/^[a-z][a-z-]{1,30}$/.test(String(reason))) throw new Error('closePaper: the reason must be a short lowercase word, e.g. market-close');
    const st = this.state[id];
    if (!st || !this.executor.getPosition(id)) return null;
    const trade = this.executor.close(id, st.lastPrice, reason, { time: st.lastCandleTime ?? Date.now() });
    this.save();
    this.#emit();
    return trade;
  }

  /**
   * Reset the paper statistics: trades, win rate, realized profit and fees count from now on, and the
   * account-value chart starts again (the old chart file is backed up). Cash, positions and the trades list
   * stay. Real money is not touched. Returns the new statistics.
   */
  resetPaperStats() {
    this.executor.resetStats(Date.now());
    this.history.backup();
    this.history.reset();
    this.equityHistory = [];
    logger.warn('[PAPER] statistics reset: they count from now on');
    this.save();
    this.#emit();
    return this.executor.getStats();
  }

  /**
   * Start a fresh paper account: the starting cash, no open paper positions, no paper trades, a new chart.
   * The saved state and the chart are backed up first. Waiting paper approvals are dropped. Real-money
   * positions, orders and limits are not touched, and a halt stays (only Resume clears it).
   * `amount` (optional) = the new starting cash, from 1 to MAX_PAPER_START; else the current starting cash.
   * Returns { closed: number of paper positions dropped, backup: backup file or null }.
   */
  freshPaperAccount({ amount } = {}) {
    if (amount !== undefined) checkPaperStart(amount);
    return this.#startPaperAgain(() => this.executor.startFresh(amount));
  }

  /** Save and back up the state file before paper money is reset. Returns the backup file or null. */
  #backupPaper() {
    if (!this.persist) return null;
    this.save(); // back up what is there right now
    try { return backupState(this.stateFile); } catch (err) { logger.error(`Could not back up ${this.stateFile}: ${err.message}`); return null; }
  }

  /** The whole paper account again: `startFresh()` puts the new cash in the executor. */
  #startPaperAgain(startFresh) {
    const backup = this.#backupPaper();
    this.history.backup();
    const closed = this.executor.openCount();
    startFresh();
    this.risk.rebase(this.executor.getEquity());
    for (const [pid, p] of this.pending) if (!p.live) this.pending.delete(pid);
    for (const st of Object.values(this.state)) {
      if (st.seenTrades) st.seenTrades.paper = 0; // the paper trades list starts again from empty
      if (!this.live.isLive(st.asset.id)) st.reentryBlocked = false;
    }
    this.history.reset();
    this.equityHistory = [];
    logger.warn(`[PAPER] fresh paper account: ${closed} paper position(s) dropped, cash ${this.executor.cash.toFixed(2)}${backup ? `, old state backed up to ${backup}` : ''}`);
    this.save();
    this.#emit();
    return { closed, backup };
  }

  /**
   * Start the paper money of one currency again, or of both. `amounts` = { USD: 5000 }, { EUR: 4000 } or both, each in
   * its own money. With one paper cash, an amount in the other currency opens the second cash with it at `rate` (account
   * money for one unit), and the account's own currency alone is a fresh paper account. With two cashes, one currency: its cash, positions, trades and waiting approvals only; the other currency, the chart
   * and the loss limits' percentages stay. Both = a fresh paper account. Real money is not touched, and a halt stays.
   */
  resetPaperCash(amounts, { rate } = {}) {
    const own = accountCurrency();
    const second = this.executor.wallet?.ccy ?? otherCurrency(own);
    const ccys = Object.keys(amounts || {});
    if (!ccys.length || !ccys.every((c) => c === own || c === second)) throw new Error(`Say which cash to reset: ${own}, ${second} or both.`);
    for (const c of ccys) { this.#checkCurrencyOn(c); checkPaperStart(amounts[c]); }
    if (!this.executor.wallet && ccys.includes(second) && !(Number.isFinite(rate) && rate > 0)) {
      throw new Error('No exchange rate yet: try again in a few minutes.'); // checked before anything changes
    }
    if (ccys.length === 2) {
      return this.#startPaperAgain(() => {
        openWallet(this.executor, second, rate);
        resetBothCashes(this.executor, amounts[own], amounts[second]);
      });
    }
    if (!this.executor.wallet && ccys[0] === own) return this.freshPaperAccount({ amount: amounts[own] });

    const wallet = ccys[0] === second ? second : null;
    const backup = this.#backupPaper();
    if (wallet) openWallet(this.executor, second, rate);
    const oldTrades = this.executor.trades;
    const before = this.executor.getEquity();
    const closed = resetCash(this.executor, wallet, amounts[ccys[0]]);
    this.risk.rescale(before, this.executor.getEquity());
    const kept = new Set(this.executor.trades);
    for (const [id, st] of Object.entries(this.state)) {
      if (st.seenTrades) st.seenTrades.paper = oldTrades.slice(0, st.seenTrades.paper).filter((t) => kept.has(t)).length; // the same place in the shorter list
      if (this.live.isLive(id) || this.#walletOf(id) !== wallet) continue;
      if (!this.executor.getPosition(id)) st.reentryBlocked = false;
      for (const [pid, p] of this.pending) if (p.symbol === id && !p.live) this.pending.delete(pid);
    }
    logger.warn(`[PAPER] ${ccys[0]} cash started again with ${amounts[ccys[0]]}: ${closed} paper position(s) dropped${backup ? `, old state backed up to ${backup}` : ''}`);
    this.save();
    this.#emit();
    return { closed, backup };
  }

  /**
   * What a manual buy of `id` would start from (the form's defaults): the price, the size the bot would
   * pick, the cash, and the asset's stop-loss, take-profit and trailing stop. Paper only.
   */
  manualPreview(id, { leverage: wanted, short = false } = {}) {
    const st = this.state[id];
    if (!st) throw new Error('Unknown asset');
    const params = this.paramsOf(id);
    const price = st.lastPrice;
    const canLeverage = this.#canLeverage(st.asset);
    const ceiling = canLeverage ? getSettings().leverageCeiling : 1;
    const leverage = canLeverage ? this.#manualLeverage(wanted ?? getSettings().leverage, ceiling) : 1;
    const check = this.#manualCheck(id, params);
    const suggested = price > 0 && check.ok ? this.sizing(id, price, params) : null;
    const feePct = params.risk.feePct;
    const wallet = this.#walletOf(id);
    const cash = wallet ? this.executor.wallet.cash : this.executor.cash;
    const canShort = this.#canShort(id);
    const isShort = !!short && canShort;
    return {
      symbol: id,
      price: price > 0 ? price : null,
      leverage,
      leverageCeiling: ceiling,
      canLeverage,
      canShort, // a short can be opened here (a direction plugin such as trade-cfd is on; paper only)
      direction: this.directionOf(id), // what the plugin chose for the strategy: the form starts on short for 'short'
      short: isShort,
      // isolated margin, as the paper executor: the price at which the margin is gone (a long at 1x has none;
      // a short always has one, because its loss has no ceiling)
      liquidationPrice: !(price > 0) ? null
        : isShort ? price * (1 + 1 / leverage - 0.005)
          : leverage > 1 ? price * (1 - 1 / leverage + 0.005) : null,
      feePct,
      spreadPct: spreadFor(id), // null = not known (OANDA: it is the fee)
      slippagePct: this.executor.slippagePct,
      commission: params.risk.commission ?? null, // per order, for a broker with a minimum
      ...(this.executor.wallet ? { currency: wallet ?? accountCurrency() } : {}), // two cashes: the money the amounts are in
      cash,
      equity: this.executor.getEquity() / walletRate(this.executor, wallet),
      maxValue: Math.max(0, cash / (1 / leverage + feePct) / (1 + this.executor.fillGap(id))),
      suggestedValue: suggested && suggested.qty > 0 ? suggested.notional : null,
      stopLossPct: suggested ? suggested.stop.pct : params.risk.stopLossPct,
      takeProfitPct: params.risk.takeProfitPct,
      trailingStopPct: params.risk.trailingStopPct,
      signalExit: params.strategy.signalExit ?? 'sell', // the strategy's "On a sell signal": the form's default
      signals: reactionsOf(params.strategy), // the strategy's reactions (signals plugin): the form's defaults
      signalChoices: signalOptions().filter((o) => o.type === 'choice').map(({ key, label, choices }) => ({ key, label, choices })), // what a position may set
      ok: check.ok,
      reason: check.ok ? null : check.reason,
    };
  }

  /** A short opened by hand: only while a plugin gives directions (trade-cfd), and never for real money. */
  #canShort(id) {
    return (this.plugins?.directions || []).length > 0 && !this.live.isLive(id);
  }

  /** Leverage for a paper position opened by hand: crypto and forex always; stocks only when a plugin allows it (trade-cfd). */
  #canLeverage(asset) {
    if (asset.type !== 'stock') return true;
    return (this.plugins?.leverage || []).some((h) => {
      try { return h.fn(asset) === true; } catch (err) { logger.error(`[PLUGINS] ${h.plugin} leverage check failed: ${err.message}`); return false; }
    });
  }

  /** Leverage for a manual buy: a number from 1 to the ceiling (MAX_LEVERAGE_CEILING), else a readable error. */
  #manualLeverage(v, ceiling) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 1 || n > ceiling) throw new Error(`Leverage must be between 1x and ${ceiling}x`);
    return Math.round(n * 100) / 100;
  }

  /** Why a manual buy is not possible right now, if it is not. */
  #manualCheck(id, params) {
    const st = this.state[id];
    if (this.currencyOff && this.#currencyOf(id) === this.currencyOff) return { ok: false, reason: `Assets in ${currencyName(this.currencyOff)} are switched off.` };
    if (this.live.isLive(id)) return { ok: false, reason: 'This asset trades real money. The form opens paper positions only: switch it back to paper first.' };
    if (this.executor.getPosition(id)) return { ok: false, reason: 'There is already an open position for this asset.' };
    if (!(st.lastPrice > 0)) return { ok: false, reason: 'No price yet: wait for the first candles to load.' };
    if (this.risk.halted) return { ok: false, reason: 'Trading is halted. Press Resume first.' };
    if (this.executor.openCount() >= params.risk.maxOpenPositions) return { ok: false, reason: `You already have the most open positions allowed (${params.risk.maxOpenPositions}). Close one or raise the limit in Settings.` };
    return { ok: true };
  }

  /**
   * A position's own reactions to the signals (signals plugin), changed after it was opened (its dialog).
   * Paper or real money; values {} = all as the strategy says. Returns the reactions now in force.
   */
  setPositionSignals(id, values) {
    const pos = this.#position(id);
    if (!pos) throw new Error('No open position for this asset');
    const own = checkOwnSignals(values);
    delete pos.signalExit; // the older field: now inside `signals`
    if (Object.keys(own).length) pos.signals = own; else delete pos.signals;
    this.saveSoon(); // real positions too: the live desk's snapshot is part of the saved state
    this.#emit();
    return ownSignalsOf(pos);
  }

  /**
   * Open a paper position by hand (dashboard form) at the latest price.
   * @param value     position value in dollars (before leverage margin and fees)
   * @param leverage  1 to MAX_LEVERAGE_CEILING (default: the dashboard's leverage); stocks 1 unless a plugin allows it
   * @param short     true = sell first and buy back later (only with a direction plugin such as trade-cfd)
   * @param signalExit what a sell signal does to it ('sell' | 'fees' | 'tighten' | 'ignore'; else the strategy's option)
   * @param signals    its own reactions to the other signals ({ key: value }, signals plugin; else the strategy's)
   * Stops, target and the strategy's signals then manage it like any other position.
   */
  openPosition(id, { value, stopLossPct, takeProfitPct = 0, trailingStopPct = 0, leverage, short = false, signalExit, signals } = {}) {
    const st = this.state[id];
    if (!st) throw new Error('Unknown asset');
    const params = this.paramsOf(id);
    const check = this.#manualCheck(id, params);
    if (!check.ok) throw new Error(check.reason);
    const num = (v, name, max) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(`${name} must be between 0 and ${max * 100}%`);
      return n;
    };
    const stop = num(stopLossPct ?? params.risk.stopLossPct, 'Stop-loss', 0.5);
    const tp = num(takeProfitPct, 'Take-profit', 5);
    const trail = num(trailingStopPct, 'Trailing stop', 0.5);
    const v = Number(value);
    if (!(v > 0)) throw new Error('Enter an amount above $0');
    if (!this.#canLeverage(st.asset) && leverage !== undefined && Number(leverage) !== 1) throw new Error('Stocks trade without leverage (1x)');
    if (short && !this.#canShort(id)) throw new Error('Short positions need the trade-cfd plugin (Plugins tab), and are paper only');
    if (short && tp >= 1) throw new Error('A short cannot gain more than 100%: use a take-profit under 100%');
    if (signalExit !== undefined && signalExit !== null && signalExit !== '') {
      try { checkOwnSignals({ signalExit }); } catch (err) { throw new Error(`Unknown choice for the sell signal: ${err.message}`); }
    }
    const ownSignals = checkOwnSignals(signals);
    const preview = this.manualPreview(id, { leverage, short });
    if (v > preview.maxValue * 1.0001) throw new Error(`Not enough cash: at most ${preview.currency ? `${preview.maxValue.toFixed(2)} ${preview.currency}` : usd(preview.maxValue)} at ${preview.leverage}x`);
    const price = st.lastPrice;
    const { extras, error } = this.#paperExtras(st.asset, params, this.#walletOf(id));
    if (error) throw new Error(`Cannot buy yet: ${error}`);
    const fillFactor = short ? 1 - this.executor.fillGap(id) : 1 + this.executor.fillGap(id); // a short sells first
    const qty = v / (price * (extras.fx ?? 1) * fillFactor);
    if (extras.wholeShares && Math.floor(qty + 1e-9) < 1) throw new Error('The amount does not buy one whole share');
    const pos = this.executor.open(id, price, {
      ...extras,
      qty,
      leverage: preview.leverage,
      stopLossPct: stop,
      takeProfitPct: tp,
      trailingStopPct: trail,
      takeProfitRunPct: params.risk.takeProfitRunPct,
      feePct: params.risk.feePct,
      sellFees: params.risk.sellFees,
      time: st.lastCandleTime ?? Date.now(),
      short: !!short,
      openedBy: openedBy('manual', this.#strategyName(st.asset)),
    });
    if (!pos) throw new Error('The position could not be opened');
    pos.manual = true;
    if (signalExit) pos.signalExit = signalExit; // its own choices, saved with the position (src/strategy/signals.js)
    if (Object.keys(ownSignals).length) pos.signals = ownSignals;
    const trade = this.executor.trades[this.executor.trades.length - 1];
    if (trade?.symbol === id && trade.side === 'buy') trade.manual = true;
    for (const [pid, p] of this.pending) if (p.symbol === id && isEntry(p.side)) this.pending.delete(pid); // decided now
    logger.warn(`[MANUAL] opened ${short ? 'a short on ' : ''}${id}: ${pos.qty.toFixed(6)} @ ${price} (value ${v.toFixed(2)}, ${preview.leverage}x, stop ${(stop * 100).toFixed(2)}%)`);
    this.#alertNewTrades();
    this.saveSoon();
    this.#emit();
    return pos;
  }

  /** Manual kill switch: close everything and halt new entries. */
  panic() {
    for (const id of Object.keys(this.executor.positions)) {
      this.executor.close(id, this.state[id]?.lastPrice || this.executor.lastPrices[id], 'panic', { time: this.state[id]?.lastCandleTime ?? Date.now() });
    }
    this.live.closeAll('panic').catch(() => {});
    this.risk.halt('manual', 'Panic button');
    this.pending.clear();
    this.#emit();
  }

  /** The live desk's status for showing it: without the assets of a currency that is off. */
  liveStatus() {
    const s = this.live.status();
    if (!this.currencyOff) return s;
    return { ...s, assets: s.assets.filter(id => !this.isHidden(id)), errors: Object.fromEntries(Object.entries(s.errors).filter(([id]) => !this.isHidden(id))) };
  }

  /** One line with the latest account value, for alerts: "Account value 10,445.85 $ (+445.85 $, +4.46% since the start) ..." */
  accountLine() {
    const s = this.executor.getStats();
    const start = this.executor.startingEquity;
    const diff = s.equity - start;
    const pctTxt = start ? `, ${diff >= 0 ? '+' : '-'}${Math.abs((diff / start) * 100).toFixed(2)}%` : '';
    let line = `Account value ${usd(s.equity)} (${signedUsd(diff)}${pctTxt} since the start), cash ${usd(s.cash)}, ${s.openPositions} open ${s.openPositions === 1 ? 'position' : 'positions'}`;
    const live = this.liveStatus();
    if (live.assets.length) {
      const today = live.todayRealized || 0;
      line += `. Real money today: ${signedUsd(today)}, ${this.live.openCount()} open`;
    }
    return `${line}.`;
  }

  /** Start the clocks that run while the process runs, even with the bot stopped (news, events). */
  startDailySummary() {
    this.news.start(() => this.assets); // headlines refresh while the process runs (only when NEWS_ENABLED)
    this.events.start(() => this.assets); // earnings dates from Finnhub (only with FINNHUB_API_KEY)
  }

  /** Fetch and score headlines now (dashboard "Refresh"). */
  async refreshNews() {
    if (!this.news.enabled) throw new Error('News is off: set NEWS_ENABLED=true in your .env file and restart');
    const r = await this.news.refresh(this.assets);
    this.#emit();
    return r;
  }

  newsStatus() {
    return this.news.status(this.assets);
  }

  // ---------- connections ----------

  /** Connection status per server: market data per venue, real-money orders, alert channels. */
  getConnections() {
    const live = {};
    const ls = this.liveStatus();
    for (const id of ls.assets) {
      const venue = id.split(':')[0];
      if (!live[venue]) live[venue] = { assets: [], errors: {}, sandbox: ls.sandbox, error: null };
      live[venue].assets.push(id);
      if (ls.errors[id]) { live[venue].errors[id] = ls.errors[id]; live[venue].error = ls.errors[id].message; }
    }
    return summarizeConnections({
      feeds: this.symbols.map(id => {
        const s = this.state[id];
        return { id, venue: s.asset.venue, type: s.asset.type, stream: s.asset.type === 'crypto' && s.asset.venue === 'binance', health: s.feed ? s.feed.getHealth() : null, error: s.error, source: priceSource(s.asset, { demo: this.demo }) };
      }),
      running: this.running,
      demo: this.demo,
      checks: this.connChecks,
      live,
      alerts: { email: this.notifier?.status(), telegram: this.telegram?.status() },
      names: this.#venueNames(),
    });
  }

  /** Display names of the platforms added by plugins (etoro -> eToro), for the connection list. */
  #venueNames() {
    const names = {};
    for (const id of this.symbols) {
      const venue = this.state[id].asset.venue;
      const name = getVenue(venue)?.name;
      if (name) names[venue] = name;
    }
    return names;
  }

  /**
   * Load again the assets that could not start (no keys yet, saved keys still locked...). The server calls it
   * when saved keys are unlocked or changed, so they start without a restart. Only while the bot runs (Start
   * loads every asset anyway). Returns the ids that loaded.
   */
  async retryFailedAssets() {
    if (!this.running) return [];
    const failed = this.assets.filter(a => this.state[a.id]?.error);
    const loaded = [];
    for (const asset of failed) {
      const st = this.state[asset.id];
      try {
        await this.#bootstrap(asset.id);
        st.error = null;
        if (st.feed) { st.feed.clearCallbacks(); st.feed.stop(); st.feed = null; } // never two feeds for one asset
        this.#startFeed(asset);
        loaded.push(asset.id);
        logger.info(`[${asset.id}] loaded now that the keys changed`);
      } catch (err) {
        st.error = err.message;
      }
    }
    if (failed.length) this.#emit();
    return loaded;
  }

  /**
   * "Check now": ask each venue once for its latest candles (the same request the bot uses) and time it.
   * Works while the bot is stopped. One check at a time; each venue gives up after `timeoutMs`.
   */
  checkConnections({ timeoutMs = 10_000 } = {}) {
    if (this.checking) return this.checking;
    const venues = new Map();
    for (const id of this.symbols) {
      const s = this.state[id];
      if (!venues.has(s.asset.venue)) venues.set(s.asset.venue, s);
    }
    const one = async (venue, s) => {
      const t0 = Date.now();
      try {
        if (!this.demo) { // demo prices are made up here: nothing to reach
          let timer;
          await Promise.race([
            fetchClosedCandles(s.asset, s.timeframe, { limit: 2, includeForming: true }),
            new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`no answer within ${timeoutMs / 1000} seconds`)), timeoutMs); }),
          ]).finally(() => clearTimeout(timer));
        }
        this.connChecks[venue] = { ok: true, ms: this.demo ? null : Date.now() - t0, error: null, at: Date.now() };
      } catch (err) {
        this.connChecks[venue] = { ok: false, ms: Date.now() - t0, error: err.message, at: Date.now() };
      }
    };
    this.checking = Promise.all([...venues].map(([v, s]) => one(v, s)))
      .then(() => { this.#emit(); return this.getConnections(); })
      .finally(() => { this.checking = null; });
    return this.checking;
  }

  // ---------- status ----------

  /** What one order of this asset costs besides the spread, for the dashboard. */
  #costsOf(asset) {
    const { risk, feeSource } = getAssetParams(asset, { ownCash: !!this.#walletOf(asset.id) });
    return { feePct: risk.feePct, commission: risk.commission ?? null, sellFees: risk.sellFees, slippagePct: this.executor.slippagePct, feeSource };
  }

  /** What the next paper buy of `id` would look like (for the Settings explanation). */
  #sizingPreview(id) {
    const st = this.state[id];
    const price = st?.lastPrice;
    if (!(price > 0) || this.live.isLive(id)) return null;
    try {
      const params = this.paramsOf(id);
      const d = this.sizing(id, price, params);
      const g = this.groupExposure(st.asset.type, params.risk);
      // the settings text speaks about the whole account: a buy from the second cash is turned into its money
      const equity = this.executor.getEquity();
      const wallet = this.#walletOf(id);
      const rate = walletRate(this.executor, wallet);
      const part = this.executor.wallet && equity > 0 ? (this.executor.equityOf(wallet) * rate) / equity : 1;
      return {
        symbol: id,
        type: st.asset.type,
        price,
        qty: d.qty,
        value: d.notional * rate,
        amount: d.notional / (this.#paperExtras(st.asset, params, wallet).extras?.fx ?? 1), // the same in the asset's own currency
        valuePct: equity > 0 ? (d.notional * rate) / equity : 0,
        limitedBy: d.limitedBy,
        riskPct: d.riskPct * part,
        intendedRiskPct: d.intendedRiskPct * part,
        stopPct: d.stop.pct,
        stopSource: d.stop.source,
        leverage: d.leverage,
        group: { used: g.pct, limit: g.limit },
      };
    } catch {
      return null;
    }
  }

  getStatus(primary) {
    primary = this.state[primary] ? primary : this.symbols[0];
    const stats = this.executor.getStats();
    const settings = getSettings();
    const st = this.state[primary];
    const last = st.priceHistory[st.priceHistory.length - 1] || {};
    const health = st.feed ? st.feed.getHealth() : { connected: false, uptimeSeconds: 0 };

    return {
      running: this.running,
      connected: health.connected,
      uptime: health.uptimeSeconds,
      symbol: primary,
      timeframe: st.timeframe,
      lastPrice: st.lastPrice,
      lastSignal: st.lastSignal,
      lastCandleTime: st.lastCandleTime,
      equity: stats.equity,
      cash: stats.cash,
      ...(this.executor.wallet ? { wallets: this.paperWallets() } : {}), // two paper cashes (src/executor/wallet.js)
      ...(this.currencyOff ? { currencyOff: this.currencyOff } : {}), // a currency switched off (src/currencies.js)
      openPositions: stats.openPositions,
      totalTrades: stats.totalTrades,
      winRatePct: stats.winRatePct,
      realizedPnl: stats.realizedPnl,
      feesPaid: stats.feesPaid,
      mode: config.mode,
      smaFast: last.smaFast,
      smaSlow: last.smaSlow,
      rsi: last.rsi,
      priceHistory: st.priceHistory.slice(-150),
      equityHistory: this.equityHistory.slice(-150),
      historyBounds: this.history.bounds(),
      demo: this.demo,
      ...this.#pluginStatus(),
      email: this.notifier?.status(),
      connections: this.getConnections(),
      news: this.news.summary(this.assets),
      calendar: this.calendarStatus(),
      refreshSeconds: settings.refreshSeconds,
      refreshOptions: settings.refreshOptions,
      timeframeOptions: settings.timeframeOptions[st.asset.type] || settings.timeframeOptions.crypto,
      strategy: describeStrategy(getAssetParams(st.asset).strategy),
      updatedAt: st.lastTickAt || st.lastCandleTime,
      startedAt: this.startedAt,
      startingEquity: this.executor.startingEquity,
      restored: this.restored,
      limits: (({ maxDailyLossPct, maxDrawdownPct, maxOpenPositions, maxGroupExposurePct }) => ({ maxDailyLossPct, maxDrawdownPct, maxOpenPositions, maxGroupExposurePct }))(this.portfolioLimits()),
      sizing: this.#sizingPreview(primary),
      // extra fields (ignored by the old dashboard, usable by a new one)
      behavior: settings.behavior,
      leverage: settings.leverage,
      leverageCeiling: settings.leverageCeiling,
      riskOverrides: settings.riskOverrides,
      riskLimits: settings.riskLimits,
      paperBuyAmount: settings.paperBuyAmount,
      risk: this.risk.getState(),
      pending: [...this.pending.values()],
      // paper positions also carry the price where the gain covers the fees (Orbit view)
      positions: [...Object.values(this.executor.positions).map(p => ({ ...p, breakEven: this.executor.breakEven(p.symbol), sellFee: this.executor.sellFeeAt(p.symbol, this.executor.lastPrices[p.symbol]), exitCosts: this.executor.exitCostsAt(p.symbol, this.executor.lastPrices[p.symbol]) })), ...Object.values(this.live.positions)],
      live: { ...this.liveStatus(), open: this.live.openCount(), trades: this.live.trades.filter(t => !this.isHidden(t.symbol)).length, blocked: this.live.blockedReason(st.asset), on: this.live.isLive(primary) },
      symbols: this.symbols.map(id => {
        const s = this.state[id];
        return {
          symbol: id,
          type: s.asset.type,
          timeframe: s.timeframe,
          lastPrice: s.lastPrice,
          quote: quoteFor(id), // { bid, ask, spreadPct, at, delayed } or null
          costs: this.#costsOf(s.asset), // the broker's fee and the assumed slippage per order
          priceSource: priceSource(s.asset, { demo: this.demo }), // where the prices come from: { kind, text, note }
          lastSignal: s.lastSignal,
          signalSeen: s.signalSeen, // the last buy / sell it gave: { side, time } or null (Orbit view)
          updatedAt: s.lastTickAt || s.lastCandleTime,
          connected: s.feed ? s.feed.getHealth().connected : false,
          error: s.error,
          live: this.live.isLive(id),
          calendar: s.calendar && Date.now() - s.calendar.at < 6 * 3_600_000 ? s.calendar : null,
          trend: recentTrend(s.closes, s.lastPrice, s.tfMs), // last 12 closed candles + the latest price (Orbit view)
          lines: this.#lineNames(s.asset), // its strategy's two line names (as status.strategy.lines for the shown asset)
          strategy: this.#strategyName(s.asset), // { name, label } of its strategy, shown in the asset list
        };
      }),
    };
  }
}

export default Trader;
