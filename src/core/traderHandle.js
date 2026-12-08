/**
 * The narrow part of the trader a plugin may use (api.onTrader). Plugins get this, never the trader itself,
 * so they cannot reach the live desk, the risk limits or the secrets.
 */
export function traderHandle(trader) {
  return Object.freeze({
    /** True while the bot is trading. */
    running: () => trader.running,
    /** Open paper positions: [{ id, asset, qty, entry, openedAt }]. Real-money positions are not listed. */
    paperPositions: () => Object.values(trader.executor.positions).map(p => ({
      id: p.symbol, asset: trader.state[p.symbol]?.asset || null, qty: p.qty, entry: p.entry, openedAt: p.openedAt,
    })),
    /** Close a paper position at the latest price with this reason (shown in the trades list). */
    closePaper: (id, reason) => trader.closePaper(id, reason),
  });
}
