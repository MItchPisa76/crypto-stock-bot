/**
 * The latest real bid and ask of each asset, so paper trades pay the spread and the dashboard can show it.
 * bid = what a seller gets now, ask = what a buyer pays now; the spread is the gap between them.
 * Filled by desk.js. OANDA forex is not here: its half spread is already charged as the fee (src/fees.js).
 */
const MAX_AGE_MS = 60 * 60_000; // an older quote says nothing about the spread now
const MAX_SPREAD = 0.1; // wider than 10% = a broken or empty order book, not a price anyone trades at

const quotes = new Map(); // asset id -> { bid, ask, at, delayed }

/** Keep a quote. `delayed` = minutes it is late (0 = real time). Returns false (and keeps nothing) when it makes no sense. */
export function learnQuote(id, { bid, ask, delayed = 0 } = {}, now = Date.now()) {
  if (!(bid > 0) || !(ask >= bid) || (ask - bid) / ((ask + bid) / 2) > MAX_SPREAD) return false;
  quotes.set(id, { bid, ask, at: now, delayed: delayed > 0 ? delayed : 0 });
  return true;
}

/** { bid, ask, spreadPct, at, delayed } (spreadPct = the gap as a fraction of the middle price), or null when not known. */
export function quoteFor(id, now = Date.now()) {
  const q = quotes.get(id);
  if (!q || now - q.at > MAX_AGE_MS) return null;
  return { ...q, spreadPct: (q.ask - q.bid) / ((q.ask + q.bid) / 2) };
}

/** The spread as a fraction of the price, or null when not known. */
export const spreadFor = (id, now) => quoteFor(id, now)?.spreadPct ?? null;

export const clearQuotes = () => quotes.clear();
