// How many open positions and closed trades an asset has (the panel's heading). No React, so the tests can import it.

/** { open, closed } for asset `id`: `positions` from the status, `trades` = closed trades (format.js pairTrades). */
export function countsOf(id, positions = [], trades = []) {
  return {
    open: positions.filter((p) => p.symbol === id).length,
    closed: trades.filter((t) => t.symbol === id).length,
  }
}
