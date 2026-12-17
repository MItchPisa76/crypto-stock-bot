/**
 * The bias study (after Andrea Unger, "I sistemi bias"): the average price change in each time slot (hour of the
 * day, hour of the week, trading day of the month, month of the year), the cumulative curve across the slots and
 * the number of observations, on the whole history and on sub-periods (default: first and second half).
 * A slot is unstable when it has too few observations or changes sign between sub-periods.
 * Slots are in the market's own time (core src/calendar/slots.js).
 */
import { marketOf, slotOf, slotsOf, slotLabel } from '../../calendar/slots.js';
import { dayKey } from '../../utils/tz.js';

export const MIN_OBS = 30; // fewer observations than this in a slot = too few to trust
export const INTRADAY = ['hour', 'week']; // these need candles shorter than a day

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

/**
 * The observations of one slot kind: [{ t, slot, r }] with r = the change in % over that slot.
 * hour / week: each candle's change from the previous close; monthDay: each trading day's change;
 * month: each month's change (close of the month against the close of the month before).
 */
export function observations(candles, kind, market) {
  const out = [];
  if (INTRADAY.includes(kind)) {
    for (let i = 1; i < candles.length; i++) {
      const slot = slotOf(candles[i].timestamp, kind, market);
      out.push({ t: candles[i].timestamp, slot, r: (candles[i].close / candles[i - 1].close - 1) * 100 });
    }
    return out;
  }
  // daily (or monthly) closes in market time: the last close of each day (month)
  const keyOf = kind === 'month' ? (t) => dayKey(t, market.tz).slice(0, 7) : (t) => dayKey(t, market.tz);
  const periods = [];
  for (const c of candles) {
    const k = keyOf(c.timestamp);
    if (periods.length && periods[periods.length - 1].k === k) periods[periods.length - 1].close = c.close;
    else periods.push({ k, t: c.timestamp, close: c.close });
  }
  for (let i = 1; i < periods.length; i++) {
    const slot = slotOf(periods[i].t, kind, market);
    if (slot === null) continue; // a day the market is closed
    out.push({ t: periods[i].t, slot, r: (periods[i].close / periods[i - 1].close - 1) * 100 });
  }
  return out;
}

/** Per slot: { slot, label, mean, n } in slot order, and the cumulative curve (running sum of the means). */
export function bySlot(obs, kind) {
  const groups = new Map(slotsOf(kind).map((s) => [s, []]));
  for (const o of obs) groups.get(o.slot)?.push(o.r);
  let sum = 0;
  const slots = [];
  for (const [slot, rs] of groups) {
    const m = mean(rs);
    sum += m ?? 0;
    slots.push({ slot, label: slotLabel(kind, slot), mean: m, n: rs.length, cumulative: sum });
  }
  return slots;
}

/** Pearson correlation of two lists (pairs where both are numbers); null with fewer than 3 pairs or no spread. */
export function correlation(a, b) {
  const pairs = a.map((x, i) => [x, b[i]]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (pairs.length < 3) return null;
  const mx = mean(pairs.map((p) => p[0]));
  const my = mean(pairs.map((p) => p[1]));
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** The observations cut into `parts` periods of equal length in time. */
export function splitByTime(obs, parts) {
  if (!obs.length) return Array.from({ length: parts }, () => []);
  const from = obs[0].t;
  const span = obs[obs.length - 1].t - from + 1;
  const out = Array.from({ length: parts }, () => []);
  for (const o of obs) out[Math.min(parts - 1, Math.floor(((o.t - from) / span) * parts))].push(o);
  return out;
}

/**
 * The whole study for one asset and one slot kind.
 * @param candles oldest first   @param asset { id, type, ... }   @param kind 'hour' | 'week' | 'monthDay' | 'month'
 * @returns { kind, tz, from, to, observations, minObs, slots: [{ slot, label, mean, n, cumulative, unstable, why }],
 *            parts: [{ from, to, slots }], correlation, sameSign, unstable }
 */
export function biasStudy(candles, { asset, kind = 'hour', parts = 2, minObs = MIN_OBS, timeframeMs = 3_600_000 } = {}) {
  if (INTRADAY.includes(kind) && timeframeMs >= 86_400_000) throw new Error('Hours need candles shorter than a day: pick 1h or smaller candles.');
  const market = marketOf(asset);
  const obs = observations(candles, kind, market);
  const all = bySlot(obs, kind);
  const pieces = splitByTime(obs, Math.max(2, parts)).map((o) => ({ from: o[0]?.t ?? null, to: o.at(-1)?.t ?? null, slots: bySlot(o, kind) }));
  // correlation of the slot averages between neighbouring sub-periods, averaged
  const cors = [];
  for (let i = 1; i < pieces.length; i++) cors.push(correlation(pieces[i - 1].slots.map((s) => s.mean), pieces[i].slots.map((s) => s.mean)));
  const known = cors.filter((c) => c !== null);
  let sameSign = 0;
  const slots = all.map((s, i) => {
    const signs = pieces.map((p) => Math.sign(p.slots[i].mean ?? 0));
    const keeps = signs.every((x) => x !== 0 && x === signs[0]);
    if (keeps) sameSign++;
    const why = s.n < minObs || pieces.some((p) => p.slots[i].n < minObs / pieces.length) ? 'few' : !keeps ? 'sign' : null;
    return { ...s, unstable: why !== null, why };
  });
  return {
    kind, tz: market.tz, asset: asset?.id ?? null,
    from: obs[0]?.t ?? null, to: obs.at(-1)?.t ?? null, observations: obs.length, minObs,
    slots, parts: pieces,
    correlation: known.length ? known.reduce((s, x) => s + x, 0) / known.length : null,
    sameSign, unstable: slots.filter((s) => s.unstable).length,
  };
}
