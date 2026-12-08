/**
 * The narrow part of the trader a plugin may use (api.onTrader). Plugins get this, never the trader itself,
 * so they cannot reach the live desk, the risk limits or the secrets. Everything it returns is a copy.
 */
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

    /** The paper account, read only: { startingEquity, stats, statsSince, trades, positions, lastPrices }. */
    paperAccount: () => {
      const ex = trader.executor;
      return structuredClone({ startingEquity: ex.startingEquity, stats: ex.getStats(), statsSince: ex.statsSince, trades: ex.trades, positions: Object.values(ex.positions), lastPrices: ex.lastPrices });
    },
    /** Account-value points { t, v, lo, hi } between two times (the long history). */
    equityPoints: (from, to) => structuredClone(trader.history.range(from, to, 100_000)),
    /** A short real-money summary: { sandbox, assets, todayRealized, open }. No orders, keys or limits. */
    realMoneySummary: () => {
      const live = trader.live.status();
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
    /** Start a fresh paper account (backed up first). Real money and a halt are not touched. */
    freshPaperAccount: () => trader.freshPaperAccount(),
    /** One line with the account value, as at the end of the alerts. */
    accountLine: () => trader.accountLine(),
    /** Ask the core to save the state soon (after a value given to api.saved changed). */
    saveSoon: () => trader.saveSoon(),
  });
}
