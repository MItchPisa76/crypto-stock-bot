/**
 * The narrow part of the trader a plugin may use (api.onTrader). Plugins get this, never the trader itself,
 * so they cannot reach the live desk, the risk limits or the secrets. Everything it returns is a copy.
 *
 * Actions: besides the paper ones, only what the connected Telegram chat could always do: close one position,
 * close everything and halt (the panic button), and change the mode. They only sell or halt (or change how
 * signals are handled); every real-money sale still goes through the live desk with its caps and limits.
 */
import { updateSettings } from '../settings.js';
import { walletRate } from '../executor/wallet.js';

/** A fill's spread and slippage at an exchange rate; the spread stays null when it is not known. */
const costsAt = (c, rate) => ({ ...c, spread: c.spread === null ? null : c.spread * rate, slippage: c.slippage * rate });

/** A paper trade with its money in the account's currency (only trades of the second paper cash change). */
const inAccountMoney = ({ wallet, walletFx, ...t }) => (wallet
  ? { ...t, fee: (t.fee || 0) * walletFx, ...(t.costs ? { costs: costsAt(t.costs, walletFx) } : {}), ...(t.pnl === undefined ? {} : { pnl: t.pnl * walletFx }) }
  : t);

export function traderHandle(trader) {
  return Object.freeze({
    /** True while the bot is trading. */
    running: () => trader.running,
    /** True with made-up demo data. */
    demo: () => !!trader.demo,
    /** Open paper positions: [{ id, asset, qty, entry, openedAt }]. Real-money positions are not listed. */
    paperPositions: () => Object.values(trader.executor.positions).map(p => ({
      id: p.symbol, asset: trader.state[p.symbol]?.asset || null, qty: p.qty, entry: p.entry, openedAt: p.openedAt,
    })),
    /** Close a paper position at the latest price with this reason (shown in the trades list). */
    closePaper: (id, reason) => trader.closePaper(id, reason),

    /**
     * The paper account, read only: { startingEquity, stats, statsSince, trades, positions, lastPrices }. With a second
     * paper cash its trades' profit and fees are turned into account money (the rate of that trade), so they can be
     * added up; its open positions keep their own money and carry `accountFx`, account money for one unit of it now.
     */
    paperAccount: () => {
      const ex = trader.executor;
      return structuredClone({ startingEquity: ex.startingEquity, stats: ex.getStats(), statsSince: ex.statsSince, trades: ex.trades.map(inAccountMoney), positions: Object.values(ex.positions).map((p) => (p.wallet ? { ...p, accountFx: walletRate(ex, p.wallet) } : p)), lastPrices: ex.lastPrices });
    },
    /** Account-value points { t, v, lo, hi } between two times (the long history). */
    equityPoints: (from, to) => structuredClone(trader.history.range(from, to, 100_000)),
    /** A short real-money summary: { sandbox, assets, todayRealized, open }. No orders, keys or limits. */
    realMoneySummary: () => {
      const live = trader.liveStatus();
      return { sandbox: !!live.sandbox, assets: [...live.assets], todayRealized: live.todayRealized || 0, open: trader.live.openCount() };
    },
    /** Whether trading is halted and why: { halted, haltReason }. */
    haltState: () => { const r = trader.risk.getState(); return { halted: !!r.halted, haltReason: r.haltReason ?? null }; },
    /**
     * The alert channels (email, Telegram) as { channel, label, configured, prefs(), sendNow(title, lines) }:
     * enough to send a message, without their tokens or passwords.
     */
    alertChannels: () => trader.alertChannels().map(c => Object.freeze({
      channel: c.channel,
      label: c.label,
      get configured() { return c.configured; },
      prefs: () => c.prefs(),
      sendNow: (title, lines) => c.sendNow(title, lines),
    })),
    /** Reset the paper statistics (they count from now on); cash, positions and trades stay. Paper only. */
    resetPaperStats: () => trader.resetPaperStats(),
    /** Start a fresh paper account (backed up first), optionally with a new starting cash `{ amount }`. Real money and a halt are not touched. */
    freshPaperAccount: (opts) => trader.freshPaperAccount(opts),
    /** Start the paper money of one currency or both again, `{ USD: 5000 }` / `{ EUR: 4000 }` / both (backed up first); `{ rate }` = account money for one unit of the other currency, needed only to open its cash. Real money and a halt are not touched. */
    resetPaperCash: (amounts, opts) => trader.resetPaperCash(amounts, opts),
    /** The two paper cashes [{ ccy, cash, equity, rate }], or null with one (src/executor/wallet.js). Paper only, like the next three. */
    paperWallets: () => trader.paperWallets(),
    /** Move paper cash into the other currency (`into` true) or back: { into, amount, rate }, amount in the currency it leaves. */
    movePaperCash: (opts) => trader.movePaperCash(opts),
    /** Back to one paper cash at this rate. */
    closePaperWallet: (rate) => trader.closePaperWallet(rate),
    /** A newer rate: account money for one unit of the second cash's currency. */
    setPaperWalletRate: (rate) => trader.setPaperWalletRate(rate),
    /** One line with the account value, as at the end of the alerts. */
    accountLine: () => trader.accountLine(),
    /** True for an asset of a currency that is switched off (src/currencies.js): do not show anything about it. */
    isHidden: (id) => trader.isHidden(id),
    /** The watched assets (copies of the asset objects). */
    assets: () => structuredClone(trader.assets),
    /** One asset's latest state: { asset, lastPrice, lastSignal, timeframe, error } or null. */
    assetState: (id) => {
      const st = trader.state[id];
      return st ? structuredClone({ asset: st.asset, lastPrice: st.lastPrice, lastSignal: st.lastSignal, timeframe: st.timeframe, error: st.error ?? null }) : null;
    },
    /** All the real-money trades, also of a currency that is switched off (the tax report must be complete) (buys and sells, newest last), copies: { side, symbol, price, qty, fee, pnl, reason, time }. */
    realTrades: () => structuredClone(trader.live.trades),
    /**
     * One asset's closing prices since `since` (ms), oldest first, at most `max` (evenly thinned): [{ t, price }] copies,
     * with the strategy's fast and slow lines at that candle as `fast` / `slow` when it has them.
     */
    priceHistory: (id, since = 0, max = 400) => {
      const list = (trader.state[id]?.priceHistory || []).filter((p) => p.time >= since);
      const step = Math.max(1, Math.ceil(list.length / max));
      return list.filter((_, i) => i % step === 0 || i === list.length - 1).map((p) => ({
        t: p.time, price: p.price, ...(p.smaFast != null ? { fast: p.smaFast } : {}), ...(p.smaSlow != null ? { slow: p.smaSlow } : {}),
      }));
    },
    /** 'long' | 'short' | 'both': what the plugins allow this asset (real money is always 'long'). */
    directionOf: (id) => trader.directionOf(id),
    /** True when this asset trades with real money. */
    isLive: (id) => trader.live.isLive(id),
    /** Open positions, paper and real money, each with `live` and its latest price `last` (copies). */
    openPositions: () => {
      const out = [];
      for (const p of Object.values(trader.executor.positions)) out.push({ ...p, live: false, last: trader.state[p.symbol]?.lastPrice || trader.executor.lastPrices[p.symbol] || p.entry });
      for (const p of Object.values(trader.live.positions)) out.push({ ...p, live: true, last: trader.state[p.symbol]?.lastPrice || p.entry });
      return structuredClone(out);
    },
    /** Orders waiting for your approval: [{ symbol, side, price }]. */
    pendingApprovals: () => [...trader.pending.values()].map(p => ({ symbol: p.symbol, side: p.side, price: p.price })),
    /** The account value now (paper). */
    equity: () => trader.executor.getEquity(),
    /** The risk state, read only: { halted, haltReason, peakEquity, dayStartEquity, timezone }. */
    riskState: () => structuredClone(trader.risk.getState()),
    /** The account-wide limits in use, read only. */
    portfolioLimits: () => structuredClone(trader.portfolioLimits()),
    /** The news view of an asset ({ key, score, block }) when the news filter is on, else null. */
    /** True when the news filter is switched on (NEWS_ENABLED). */
    newsEnabled: () => !!trader.news?.enabled,
    newsFor: (asset) => (trader.news?.enabled ? trader.news.assess(asset) : null), // a fresh object each call

    /** Close one position now (paper, or a real-money sell through the live desk). */
    closePosition: (id) => trader.closePosition(id),
    /** Close everything and halt new buys (the dashboard's panic button). */
    panic: () => trader.panic(),
    /** Change the mode: 'auto' | 'approve' | 'signals' (checked by the settings). */
    setMode: (behavior) => { updateSettings({ behavior }); trader.applySettings(); },

    /** Every asset's strategy choice and the strategy options (signals included), copies: { strategies, strategyOptions }. */
    strategySetup: () => trader.strategySetup(),
    /**
     * Put a whole strategy setup from strategySetup() in place (a strategy profile). Changes only which strategy
     * each asset follows and its values; the live desk's caps, the exchange stop and the risk limits stay as they are.
     */
    applyStrategySetup: (setup) => trader.applyStrategySetup(structuredClone(setup)),

    /** Call fn after every dashboard update (prices, trades...). Returns a function that stops it. */
    onUpdate: (fn) => trader.onUpdate(fn),
    /** Ask the core to save the state soon (after a value given to api.saved changed). */
    saveSoon: () => trader.saveSoon(),
  });
}
