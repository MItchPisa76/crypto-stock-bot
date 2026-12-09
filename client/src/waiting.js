/**
 * The text shown while the dashboard waits for data from a server (market list, price history, a price).
 * Pure, so it is tested in test/waiting.test.js; the component is components/WaitNote.jsx.
 */
export const SLOW_AFTER_S = 5 // from here on the note explains why it can take long

export function waitingText(what, source, seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0))
  const head = `Waiting for ${what} from ${source || 'the server'}`
  if (s < SLOW_AFTER_S) return `${head}…`
  return `${head}: ${s} s so far. Some servers allow only a few requests a minute, so this can take up to a minute.`
}
