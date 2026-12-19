/** The starting-cash field of the paper-reset dialog: its quick picks and how the typed text is read. */

/** Quick picks under the field (in the account's currency). */
export const AMOUNT_HINTS = [1000, 2000, 5000, 10000, 20000];

/** The largest amount the field accepts; the server checks the same limit (trader MAX_PAPER_START). */
export const MAX_AMOUNT = 1_000_000_000;

/** The typed text as an amount, or null when it is not a number from 1 to MAX_AMOUNT. Spaces and a decimal comma are fine. */
export function amountOf(text) {
  const clean = String(text ?? '').replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const n = Number(clean);
  return n >= 1 && n <= MAX_AMOUNT ? n : null;
}
