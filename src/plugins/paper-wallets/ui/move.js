/** Pure helpers of the move-money dialog (tested in ../test). */

/** The typed text as an amount above 0, or null. Spaces and a decimal comma are fine. */
export function amountOf(text) {
  const clean = String(text ?? '').replace(/\s/g, '').replace(',', '.')
  const n = /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : 0
  return n > 0 ? n : null
}

/**
 * One way of moving money from the server's view (GET /api/paper-wallets): { from, to, free, worth(amount) }.
 * `into` true = from the account's currency into the other. `free` = the cash that can move; `worth` = what it becomes.
 */
export function wayOf(view, into) {
  const [own, second] = view.wallets || [{ cash: view.cash }, { cash: 0 }]
  return into
    ? { from: view.account, to: view.other, free: own.cash, worth: (a) => a / view.rate }
    : { from: view.other, to: view.account, free: second.cash, worth: (a) => a * view.rate }
}

/** A share of the free cash for the quick picks, never above it: rounded down to cents. */
export const partOf = (free, share) => Math.floor(free * share * 100 + 1e-6) / 100

/** The exchange rate in dollars for one euro, whatever the account's currency. */
export const dollarsPerEuro = (view) => (view.account === 'EUR' ? 1 / view.rate : view.rate)
