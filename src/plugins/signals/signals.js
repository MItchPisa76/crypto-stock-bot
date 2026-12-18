/**
 * The rules: what each signal does to an open position (src/strategy/signals.js asks, the core carries it out).
 * Pure functions of the data passed in, so the live bot and the backtester answer the same way.
 * A short is mirrored: a move against it is a rise, its stop tightens down from above.
 */
import { RSI } from 'technicalindicators';
import { checkValue } from '../../strategy/options.js';
import { lastOf } from '../../strategy/tools.js';
import { DEFAULTS, OPTIONS, REACTION_KEYS, SIGNAL_LIST } from './options.js';

const BY_KEY = new Map(OPTIONS.map((o) => [o.key, o]));
const LABELS = new Map(SIGNAL_LIST.map((sig) => [sig.id, sig.label]));
/** An answer with its signal's plain name (shown in backtest results). */
const named = (answer) => answer && { ...answer, label: LABELS.get(answer.signal) || answer.signal };

/**
 * The fees trail's distance in %: `startPct` at the break-even, shrinking in proportion as the price moves toward
 * the take-profit, `endPct` at it and beyond (never wider than startPct). Without a take-profit past the
 * break-even: startPct. A short mirrored (its take-profit is below).
 */
export function trailDistance(startPct, endPct, { price, breakEven, takeProfit, short = false }) {
  const end = Math.min(endPct, startPct);
  const span = short ? breakEven - takeProfit : takeProfit - breakEven;
  if (!(takeProfit > 0) || !(span > 0)) return startPct;
  const done = Math.max(0, Math.min(1, (short ? breakEven - price : price - breakEven) / span));
  return startPct - done * (startPct - end);
}

/** A reaction carried out: { action, stop, reason, signal } or null (nothing to do now). */
export function react(choice, { price, short = false, breakEven = null, tightenPct = DEFAULTS.tightenPct, trailPct = DEFAULTS.feesTrailPct, narrow = null, reason, signal, event }) {
  const asSell = event === 'sell'; // the strategy's own sell: "keep it" is an answer too
  if (choice === 'sell') return { action: 'sell', reason, signal };
  if (choice === 'fees') {
    const covered = !(breakEven > 0) || (short ? price <= breakEven : price >= breakEven); // unknown break-even: sell
    if (covered) return { action: 'sell', reason: `${reason}, fees covered`, signal };
    return asSell ? { action: 'hold', reason: `fees not covered yet (at ${breakEven.toPrecision(6)})`, signal } : null;
  }
  if (choice === 'tighten') {
    const pct = (tightenPct > 0 ? tightenPct : DEFAULTS.tightenPct) / 100;
    return { action: 'stop', stop: price * (short ? 1 + pct : 1 - pct), reason: `${reason}: stop tightened to ${(pct * 100).toFixed(2)}% from the price`, signal };
  }
  if (choice === 'breakEven') {
    if (!(breakEven > 0)) return null;
    return { action: 'stop', stop: breakEven, reason: `${reason}: stop moved to where the fees are covered`, signal };
  }
  if (choice === 'trail') {
    const covered = breakEven > 0 && (short ? price <= breakEven : price >= breakEven); // unknown break-even: nothing
    if (!covered) return null;
    const start = trailPct > 0 ? trailPct : DEFAULTS.feesTrailPct;
    const pct = (narrow ? trailDistance(start, narrow.endPct, { price, breakEven, takeProfit: narrow.takeProfit, short }) : start) / 100;
    const nearer = narrow && pct * 100 < start - 1e-9 ? ', narrowed near the take-profit' : '';
    return { action: 'stop', stop: price * (short ? 1 + pct : 1 - pct), reason: `${reason}: trailing stop ${(pct * 100).toFixed(2)}% from the price${nearer}`, signal, trail: true }; // trail: the core marks when it started
  }
  return asSell ? { action: 'hold', reason: 'sell signals are ignored', signal } : null; // ignore / off
}

/** % move over the last `minutes` up to `price`, in the position's favour (negative = against it); null without enough candles. */
export function moveOver(closes, price, minutes, tfMs, short = false) {
  if (!(tfMs > 0) || !closes?.length) return null;
  const n = Math.max(1, Math.round((minutes * 60000) / tfMs));
  const ref = closes[closes.length - 1 - n];
  if (!(ref > 0)) return null;
  return ((price - ref) / ref) * 100 * (short ? -1 : 1);
}

// the watches checked at each candle close, in this order; each returns why it fired, or null (the reaction
// itself may still do nothing: the fees trail acts only once the fees are covered)
const WATCHES = [
  { signal: 'drop', key: 'sharpDrop', fires: (c, v) => { const m = moveOver(c.closes, c.price, v.dropMinutes, c.tfMs, c.short); return m !== null && m <= -v.dropPct ? `sharp ${c.short ? 'rise' : 'drop'} of ${Math.abs(m).toFixed(2)}% in ${v.dropMinutes} min` : null; } },
  { signal: 'trend', key: 'trendDown', fires: (c, v) => { const m = moveOver(c.closes, c.price, v.trendMinutes, c.tfMs, c.short); return m !== null && m <= -v.trendPct ? `trend turned ${c.short ? 'up' : 'down'}: ${m.toFixed(2)}% in ${v.trendMinutes} min` : null; } },
  { signal: 'overbought', key: 'overbought', fires: (c, v) => {
    const rsi = lastOf(RSI, v.obPeriod, c.closes);
    if (rsi === null) return null;
    if (c.short) return rsi < 100 - v.obRsi ? `oversold: RSI ${rsi.toFixed(1)}` : null;
    return rsi > v.obRsi ? `overbought: RSI ${rsi.toFixed(1)}` : null;
  } },
  { signal: 'stall', key: 'noProgress', fires: (c, v) => {
    const p = c.position;
    if (!(p.openedAt > 0) || !(p.entry > 0) || !(c.now - p.openedAt >= v.stallHours * 3600000)) return null;
    const move = (Math.abs(c.price - p.entry) / p.entry) * 100;
    return move < v.stallPct ? `no progress: ${move.toFixed(2)}% after ${v.stallHours} h` : null;
  } },
  // last: it answers at every candle close while the fees are covered, so the selling watches above go first
  { signal: 'feesCovered', key: 'feesTrail', fires: () => 'profit covers the fees' },
];

/** The values in force for a position: its own reactions, else the strategy's (params), else the defaults. */
export function valuesFor(params = {}, own = {}) {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) {
    const pick = REACTION_KEYS.includes(k) && own[k] !== undefined ? own[k] : params[k];
    out[k] = pick !== undefined && pick !== null ? pick : DEFAULTS[k];
  }
  return out;
}

/** The decision for one event (see src/strategy/signals.js for ctx), with the signal's `label`. */
export function decide(ctx) {
  return named(decideRaw(ctx));
}

function decideRaw({ event, position, price, closes = [], tfMs = 0, breakEven = null, params = {}, own = {}, now = Date.now() }) {
  const v = valuesFor(params, own);
  const short = !!position?.short;
  const narrow = v.feesTrailNarrow === true ? { endPct: v.feesTrailEndPct, takeProfit: position?.takeProfit ?? null } : null;
  const base = { price, short, breakEven, tightenPct: v.tightenPct, trailPct: v.feesTrailPct, narrow, event };
  if (event === 'sell') return react(v.signalExit, { ...base, reason: 'sell signal', signal: 'sell' });
  if (event === 'buy') return v.buyAgain === 'breakEven' ? react('breakEven', { ...base, reason: 'buy signal while holding', signal: 'buy' }) : null;
  const ctx = { closes, price, tfMs, short, position, now };
  for (const w of WATCHES) {
    if (v[w.key] === 'off') continue;
    const why = w.fires(ctx, v);
    const answer = why && react(v[w.key], { ...base, reason: why, signal: w.signal });
    if (answer) return answer;
  }
  return null;
}

/** A position's own reactions checked: only reaction keys; an empty value means "as the strategy says". */
export function checkOwn(values = {}) {
  const out = {};
  for (const [k, value] of Object.entries(values)) {
    if (!REACTION_KEYS.includes(k)) throw new Error(`"${k}" is not a reaction a position can set`);
    if (value === '' || value === null || value === undefined) continue;
    out[k] = checkValue(BY_KEY.get(k), value);
  }
  return out;
}

export const SIGNALS = Object.freeze({ options: OPTIONS, defaults: DEFAULTS, decide, checkOwn });
