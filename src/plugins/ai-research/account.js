/**
 * What an AI may read about this account (GET /api/ai/account, /api/ai/strategies, /api/ai/trades).
 * Pure functions over the trader handle and the core's views, so they are easy to test. Only what helps to
 * study strategies: no keys, chat ids, email settings or real-money limits.
 */
import { activeStop } from '../../risk/stops.js';

// Settings an AI sees (GET /api/settings has more, e.g. alert chats, which an AI does not need)
const SETTINGS_SHOWN = ['behavior', 'leverage', 'riskOverrides', 'refreshSeconds', 'news', 'calendar', 'cfd', 'marketClose'];
// The asset's stops and costs (fractions: 0.02 = 2%)
const RISK_SHOWN = ['stopLossPct', 'stopAtrMult', 'takeProfitPct', 'trailingStopPct', 'takeProfitRunPct', 'feePct', 'slippagePct', 'riskPerTradePct', 'maxPositionPct'];
// What each mode does, in words for the AI
export const MODES = {
  auto: 'buys and sells on its own at each signal',
  approve: 'asks the owner to approve each buy',
  signals: 'only reports the signals, never trades',
};

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));
const round = (v, d = 6) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(d)) : v ?? null);

/** An option of the strategy form, without the form-only fields. */
export function optionOf(o) {
  return pick(o, ['key', 'label', 'hint', 'type', 'min', 'max', 'step', 'choices', 'group']);
}

/**
 * Every strategy with its own options and defaults, and the position signals once (they are added to every
 * strategy). `view` = strategiesView(...), `signalKeys` = the keys of the signal options.
 */
export function strategyCatalog(view, signalOptions = []) {
  const signalKeys = new Set(signalOptions.map((o) => o.key));
  const own = (s) => s.options.filter((o) => !signalKeys.has(o.key));
  const anyDefaults = view.strategies[0]?.defaults || {};
  return {
    strategies: view.strategies.map((s) => ({
      name: s.name,
      label: s.label,
      description: s.description,
      options: own(s).map(optionOf),
      defaults: pick(s.defaults, own(s).map((o) => o.key)),
      assets: s.assets,
    })),
    signals: {
      note: 'Position signals: shared by every strategy, set per strategy (and per asset). Each group has an on/off option first.',
      options: signalOptions.map(optionOf),
      defaults: pick(anyDefaults, [...signalKeys]),
    },
  };
}

/** Paper trades as round trips, newest last: the sale with the price of the buy before it. */
export function roundTrips(trades = []) {
  const lastBuy = new Map();
  const out = [];
  for (const t of trades) {
    if (t.side === 'buy') { lastBuy.set(t.symbol, t); continue; }
    if (t.side !== 'sell') continue;
    const buy = lastBuy.get(t.symbol);
    lastBuy.delete(t.symbol);
    out.push({
      asset: t.symbol,
      direction: t.short ? 'short' : 'long',
      opened: buy?.time ?? null,
      closed: t.time ?? null,
      entry: round(buy?.price),
      exit: round(t.price),
      qty: round(t.qty),
      pnl: round(t.pnl, 2), // after fees, in the account's money
      fee: round((t.fee || 0) + (buy?.fee || 0), 2),
      reason: t.reason ?? null, // stop-loss, take-profit, signal, manual, ...
      ...(t.signal ? { signal: t.signal } : {}),
      ...(t.openedBy ? { openedBy: t.openedBy } : {}),
    });
  }
  return out;
}

/** The closed paper trades, filtered by asset, the newest `limit`. */
export function tradesView(handle, { asset = null, limit = 100 } = {}) {
  const all = roundTrips(handle.paperAccount().trades).filter((t) => !asset || t.asset === asset);
  return { total: all.length, trades: all.slice(-Math.max(1, Math.min(500, limit))) };
}

/**
 * The whole account in one answer.
 * @param handle    the trader handle (api.onTrader)
 * @param settings  getSettings()
 * @param view      strategiesView(...) (each asset's strategy and values)
 * @param paramsOf  asset -> getAssetParams(asset) (candle size, risk)
 * @param account   { id, email } inside the accounts gateway, else nulls
 */
export function accountView({ handle, settings, view, paramsOf, account = {} }) {
  const used = new Map(view.assets.map((a) => [a.id, a]));
  const paper = handle.paperAccount();
  const stats = paper.stats || {};
  const assets = handle.assets().map((a) => {
    const params = paramsOf(a);
    const st = handle.assetState(a.id) || {};
    const s = used.get(a.id) || {};
    return {
      id: a.id,
      type: a.type,
      venue: a.venue ?? null,
      symbol: a.symbol,
      timeframe: params.timeframe,
      money: handle.isLive(a.id) ? 'real' : 'paper',
      direction: handle.directionOf(a.id),
      strategy: s.strategy ?? null,
      values: s.values ?? {}, // the strategy's options and signals in use on this asset
      ownValues: s.own ?? {}, // the ones set for this asset only (the rest = the strategy's defaults)
      risk: pick(params.risk, RISK_SHOWN),
      lastPrice: round(st.lastPrice),
      lastSignal: st.lastSignal ?? null,
      error: st.error ?? null,
    };
  });
  const positions = handle.openPositions().map((p) => ({
    asset: p.symbol,
    money: p.live ? 'real' : 'paper',
    direction: p.short ? 'short' : 'long',
    qty: round(p.qty),
    entry: round(p.entry),
    last: round(p.last),
    stop: round(activeStop(p)?.price ?? p.stop), // the stop it really sells at (fixed, trailing or take-profit run)
    stopKind: activeStop(p)?.kind ?? null,
    takeProfit: round(p.takeProfit),
    openedAt: p.openedAt ?? null,
    openedBy: p.openedBy ?? null,
  }));
  const halt = handle.haltState();
  return {
    account: { id: account.id ?? null, email: account.email ?? null },
    running: handle.running(),
    demo: handle.demo(),
    mode: settings.behavior,
    modeMeans: MODES[settings.behavior] ?? null,
    halted: halt.halted ? halt.haltReason || true : false,
    settings: pick(settings, SETTINGS_SHOWN),
    defaultStrategy: view.defaultStrategy,
    paper: {
      startingEquity: round(paper.startingEquity, 2),
      equity: round(stats.equity, 2),
      cash: round(stats.cash, 2),
      closedTrades: stats.closedTrades ?? 0,
      winRatePct: round(stats.winRatePct, 1),
      realizedPnl: round(stats.realizedPnl, 2),
      feesPaid: round(stats.feesPaid, 2),
      statsSince: paper.statsSince ?? null,
    },
    assets,
    positions,
    pendingApprovals: handle.pendingApprovals(),
    notes: [
      'This API never changes what the bot runs and never trades. Good values go into the test profile "AI tests" (updateTestProfile); the owner switches to it in the top bar to try them.',
      'Percent values are fractions: 0.02 = 2%.',
    ],
  };
}
