// Orbit view geometry (no React here, so the tests can import it).
import { activeStop } from '../../../../client/src/stops.js'
//
// Every open position sits on the same scale, whatever its prices:
//   inner ring  = its stop-loss
//   middle ring = its buy price
//   outer ring  = its take-profit
// The price is placed linearly between the rings, so a position halfway between its buy price and its
// take-profit is halfway between the middle and the outer ring. Past the take-profit (when the bot lets
// the profit run) it moves out into the band beyond the outer ring; below the stop-loss, into the band
// inside the inner ring.

// Four fixed rings for every open position: stop-loss, buy price, fees covered, take-profit. A position's price is
// placed in proportion between the two rings around it, so every position reads on the same scale.
export const RINGS = { core: 40, stop: 62, buy: 120, fees: 165, target: 270, max: 292, min: 48 } // buy ring small (requested twice): more room between buy and take-profit

// the stop the bot really sells at now: shared with the chart and the tables (client/src/stops.js)
export { activeStop }

/**
 * A short (trade-cfd plugin) is drawn as its mirror image around its entry price, so the rings keep their
 * meaning: inside = towards the stop (above the price for a short), outside = towards the take-profit (below).
 * mirrorPrice flips one price; geo gives the position's levels in that mirrored, long-like form (the stop is
 * the one the bot really uses now, worked out on the real short first). A long comes back unchanged.
 */
export const mirrorPrice = (p, v) => (p?.short && v > 0 && p.entry > 0 ? 2 * p.entry - v : v)

export function geo(p) {
  if (!p?.short) return p
  const m = (v) => mirrorPrice(p, v)
  const s = activeStop(p)
  return {
    entry: p.entry, stop: s ? m(s.price) : null, takeProfit: m(p.takeProfit), breakEven: m(p.breakEven),
    highest: m(p.lowest), lowest: m(p.highest),
    trailingStopPct: 0, runHigh: null, ran: p.runLow > 0, // the run level is already in `stop`
  }
}

/**
 * Where to draw a stop that has climbed to or above the buy price (profit protected): its radius on the
 * position's spoke, or null while the stop is below the buy price (then it is the inner ring itself).
 */
export function raisedStopRadius(p) {
  const g = geo(p)
  const s = activeStop(g)
  return s && g.entry > 0 && s.price >= g.entry ? longRadius(g, s.price) : null
}

/**
 * Stop-loss and take-profit used for the scale; missing ones are made symmetric around the buy price.
 * The inner ring is the stop the bot really uses now (activeStop) while it is below the buy price.
 */
export function bounds(p) {
  p = geo(p)
  const entry = p.entry
  const s = activeStop(p)
  const stop = s && s.price < entry ? s.price : null
  const target = p.takeProfit > entry ? p.takeProfit : null
  const below = stop ? entry - stop : target ? target - entry : entry * 0.02
  const above = target ? target - entry : below
  return { stop: entry - below, target: entry + above, hasStop: !!stop, hasTarget: !!target }
}

/** Radius for a price on the shared scale (a short: mirrored, see geo). */
export function radiusFor(p, last) {
  return longRadius(geo(p), mirrorPrice(p, last))
}

/** The fees-covered price of a position (break-even) when it lies between its buy price and take-profit, else null. */
function feeLevel(p) {
  const { target } = bounds(p)
  return p.breakEven > p.entry && p.breakEven < target ? p.breakEven : null
}

// in proportion between two prices -> between two radii
const between = (v, lo, hi, rLo, rHi) => rLo + ((v - lo) / (hi - lo)) * (rHi - rLo)

function longRadius(p, last) {
  if (!(p?.entry > 0) || !(last > 0)) return RINGS.buy
  const { stop, target } = bounds(p)
  // above the buy price: in proportion up to the take-profit, so the fees-covered price shows how big the
  // fees are (0% fees = right next to the buy ring); the amber ring bends to it on each spoke (feeRingAt)
  const r = last < p.entry ? between(last, stop, p.entry, RINGS.stop, RINGS.buy) : between(last, p.entry, target, RINGS.buy, RINGS.target)
  return Math.min(RINGS.max, Math.max(RINGS.min, r))
}

/** Where the price is, in words. */
export function zoneOf(p, last) {
  if (!(last > 0)) return 'no price yet'
  last = mirrorPrice(p, last)
  p = geo(p)
  const { stop, target, hasStop, hasTarget } = bounds(p)
  if (hasTarget && last >= target) return 'past the take-profit'
  const s = activeStop(p)
  if (s && last <= s.price) return 'at the stop-loss'
  const share = last >= p.entry ? (last - p.entry) / (target - p.entry) : (p.entry - last) / (p.entry - stop)
  const pctTxt = `${Math.round(Math.min(1, share) * 100)}%`
  return last >= p.entry ? `${pctTxt} of the way to the take-profit` : `${pctTxt} of the way to the stop-loss`
}

/** Point on a circle; angle in turns (0 = top, clockwise). stretch > 1 widens the circle into an ellipse (zoom). */
export function point(r, turns, c = 300, stretch = 1) {
  const a = turns * 2 * Math.PI
  return { x: c + r * stretch * Math.sin(a), y: c - r * Math.cos(a) }
}

// Lightning on each refresh: green when the price rose since the previous refresh, red when it fell,
// the same meaning as the 🟢 / 🔴 Telegram profit alerts. No change keeps the last direction.
// Colors: a green and a red close to those emoji (fixed, so they look the same in every theme).
export const BOLT_COLORS = { up: '#3fae49', down: '#e0383e' }
export const FLASH_MS = 800

/** 'up' | 'down' | null (no price yet and no earlier direction). */
export function trendOf(prev, now, last = null) {
  if (!(prev > 0) || !(now > 0) || now === prev) return last
  return now > prev ? 'up' : 'down'
}

/** Flash strength 1 -> 0 over `duration` ms; without motion it stays at a steady 0.85. */
export function flashLevel(age, still = false, duration = FLASH_MS) {
  if (still) return 0.85
  if (!(age >= 0) || age >= duration) return 0
  return 1 - age / duration
}

// Your own lightning (Orbit tab, "Lightning" panel), kept in the browser.
export const LIGHTNING_STYLES = ['both', 'bolt', 'ring']
export const LIGHTNING_WHICH = ['all', 'open']
export const LIGHTNING_DEFAULTS = { on: true, style: 'both', up: BOLT_COLORS.up, down: BOLT_COLORS.down, size: 1, duration: FLASH_MS, which: 'all' }
const clampNum = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Number(v))) : d)
const color = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v).toLowerCase() : d)

/** Saved preferences (JSON text or object, possibly old or broken) -> a complete, valid set. */
export function normalizeLightning(raw) {
  let o = raw
  if (typeof raw === 'string') { try { o = JSON.parse(raw) } catch { o = {} } }
  if (!o || typeof o !== 'object') o = {}
  const d = LIGHTNING_DEFAULTS
  return {
    on: typeof o.on === 'boolean' ? o.on : d.on,
    style: LIGHTNING_STYLES.includes(o.style) ? o.style : d.style,
    up: color(o.up, d.up),
    down: color(o.down, d.down),
    size: clampNum(o.size, 0.5, 2, d.size),
    duration: Math.round(clampNum(o.duration, 200, 3000, d.duration)),
    which: LIGHTNING_WHICH.includes(o.which) ? o.which : d.which,
  }
}

// Trail: the path each position really travelled (angle and distance), as long as you choose.
// Length in degrees of the orbit: 0 = no trail, 360 = one full turn (as long as one turn takes at the chosen speed).
export const TRAIL_DEFAULTS = { length: 90 }
export const TRAIL_MAX = 360
export function normalizeTrail(raw) {
  let o = raw
  if (typeof raw === 'string') { try { o = JSON.parse(raw) } catch { o = {} } }
  if (!o || typeof o !== 'object') o = {}
  const n = Number(o.length)
  return { length: Number.isFinite(n) && o.length !== null && o.length !== '' ? Math.round(Math.min(TRAIL_MAX, Math.max(0, n))) : TRAIL_DEFAULTS.length }
}

/** How long a trail of `deg` degrees lasts, for one turn every `turnMs`. */
export const trailMs = (deg, turnMs) => (deg / 360) * turnMs

// ---- tails: the price path behind each body ----
// An open position's tail covers its whole life (since it opened); an asset you only watch covers the time of
// the trail angle option. Times map to angles as the orbit turns (one turn per turnMs), squeezed into
// TAIL_MAX_DEG when longer, so a tail never wraps over itself. Stepping with the refresh, the tails stay where
// the planets left them instead (fixedPolar), and the prices from before the view opened read like a line chart,
// one step per candle (stepIndexAt): only the last TAIL_MAX_DEG of the path is drawn.
export const TAIL_MAX_DEG = 330

/** Degrees per millisecond for a tail that covers `spanMs`. 0 when there is nothing to draw. */
export function tailScale(spanMs, turnMs, maxDeg = TAIL_MAX_DEG) {
  if (!(spanMs > 0) || !(turnMs > 0)) return 0
  return Math.min(360 / turnMs, maxDeg / spanMs)
}

/** Price points from the server (candle closes) and from the live updates, oldest first, from `since` on. */
export function mergeSeries(a = [], b = [], since = 0) {
  const byT = new Map()
  for (const p of [...a, ...b]) if (p && p.t >= since && p.price > 0) byT.set(p.t, p)
  return [...byT.values()].sort((x, y) => x.t - y.t)
}

/**
 * The tail of one body as points { x, y }, oldest first, ending at the body. The body sits at `turns` (0 = top)
 * and the orbit turns clockwise, so the past lies counter-clockwise behind it. radiusOf(price) places each price;
 * headR = the body's radius now (the tail ends exactly on it).
 */
export function tailPoints(series, { now, since, turnMs, turns, radiusOf, headR, c = 300, stretch = 1, angleAt, spanDeg }) {
  const pts = series.filter((p) => p.t >= since && p.t < now)
  // each point as { r, turns }; then the gaps are filled in small steps along the circle (prices are minutes
  // apart, and a straight line between two far points would cut across the orbit)
  const polar = angleAt ? fixedPolar(pts, { turns, radiusOf, angleAt, spanDeg }) : turningPolar(pts, { now, since, turnMs, turns, radiusOf })
  if (!polar.length) return []
  polar.push({ r: headR, a: turns })
  const out = [point(polar[0].r, polar[0].a, c, stretch)]
  for (let i = 1; i < polar.length; i++) {
    const from = polar[i - 1]
    const to = polar[i]
    const steps = Math.max(1, Math.ceil(Math.abs(to.a - from.a) * 360 / TAIL_STEP_DEG))
    for (let j = 1; j <= steps; j++) {
      const f = j / steps
      out.push(point(from.r + (to.r - from.r) * f, from.a + (to.a - from.a) * f, c, stretch))
    }
  }
  return out
}

/** Tail points that turn with the planet: time maps to angle behind it, squeezed into TAIL_MAX_DEG. */
function turningPolar(pts, { now, since, turnMs, turns, radiusOf }) {
  const k = tailScale(now - since, turnMs)
  if (!k) return []
  return pts.map((p) => ({ r: radiusOf(p.price), a: turns - ((now - p.t) * k) / 360 }))
}

/**
 * Tail points that stay where they are (stepping): angleAt(t) = the angle, in turns, the planet had at that time.
 * Only the last `spanDeg` (at most TAIL_MAX_DEG) behind the planet, and nothing ahead of it (the planet is still gliding there).
 */
function fixedPolar(pts, { turns, radiusOf, angleAt, spanDeg = TAIL_MAX_DEG }) {
  const out = []
  for (const p of pts) {
    const a = angleAt(p.t)
    if (a === null || a > turns || a < turns - Math.min(spanDeg, TAIL_MAX_DEG) / 360) continue
    out.push({ r: radiusOf(p.price), a })
  }
  return out
}

/** The largest angle between two drawn points of a tail (degrees). */
export const TAIL_STEP_DEG = 3

/**
 * Where a price of an asset you only watch sits: the middle ring is its price when the view was shown (`start`),
 * so the live price and the past prices are above (outside) or below (inside) it, scaled so the biggest move
 * (at least 0.5%) uses most of the room between the middle and stop rings.
 */
export function idleRadius(price, start, maxMove) {
  if (!(price > 0) || !(start > 0)) return RINGS.buy
  const room = (RINGS.buy - RINGS.stop) * 0.7
  return RINGS.buy + ((price - start) / start / Math.max(maxMove, 0.005)) * room
}

/** The biggest move (as a fraction) between a start price and any price of a series. */
export const maxMove = (series, current) => Math.max(0, ...series.map((p) => Math.abs(p.price - current) / current))

/** Split a trail into pieces, oldest first, each with an opacity that grows towards the planet. */
export function trailPieces(list, pieces = 12, maxOpacity = 0.6) {
  if (list.length < 2) return []
  const out = []
  const step = Math.max(1, Math.ceil((list.length - 1) / pieces))
  for (let i = 0, k = 0; i < list.length - 1; i += step, k++) {
    const pts = list.slice(i, Math.min(list.length, i + step + 1))
    out.push({ d: `M${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')}`, opacity: 0 })
  }
  out.forEach((p, k) => { p.opacity = +(maxOpacity * ((k + 1) / out.length)).toFixed(3) })
  return out
}

/**
 * Estimated time until the price reaches the take-profit (rising) or the stop-loss (falling), at the pace of
 * the recent trend (price per minute). Returns { target: 'take-profit' | 'stop-loss', minutes } or null
 * (no trend, no movement, nothing in that direction, or more than a week away).
 */
export function etaTo(p, last, perMin) {
  if (!(last > 0) || !Number.isFinite(perMin) || perMin === 0) return null
  if (p.short) { last = mirrorPrice(p, last); perMin = -perMin; p = geo(p) } // a falling price brings a short towards its take-profit
  let target = null
  let gap = 0
  if (perMin > 0 && p.takeProfit > last && !p.runHigh && !p.ran) { target = 'take-profit'; gap = p.takeProfit - last }
  else if (perMin < 0) {
    const s = activeStop(p) // the stop the bot really sells at, trailing or raised included
    if (s && s.price < last) { target = 'stop-loss'; gap = last - s.price }
  }
  if (!target) return null
  const minutes = gap / Math.abs(perMin)
  return minutes <= 7 * 24 * 60 ? { target, minutes } : null
}

/** "under a minute", "about 25 min", "about 3 h 10 min", "about 2 days". */
export function durationText(minutes) {
  if (!(minutes >= 0)) return ''
  if (minutes < 1) return 'under a minute'
  if (minutes < 60) return `about ${Math.round(minutes)} min`
  if (minutes < 48 * 60) { const h = Math.floor(minutes / 60); const m = Math.round(minutes % 60); return `about ${h} h${m ? ` ${m} min` : ''}` }
  return `about ${Math.round(minutes / 1440)} days`
}

/** The short ETA line under a planet's name: "Take-profit in ~12 min", "Stop in ~2 h 5 min". */
export const etaLabel = (eta) => `${eta.target === 'take-profit' ? 'Take-profit' : 'Stop'} in ${durationText(eta.minutes).replace(/^about /, '~')}`

/**
 * Fixed angle (0..1 turn) of a position, from its id: the same every time, so a position keeps its place
 * when others open or close. All positions turn together, so their phases never change.
 */
export function phaseOf(id) {
  let h = 2166136261
  for (const ch of String(id)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) }
  return (h >>> 0) / 4294967296
}

/**
 * Where each open position sits on the circle (0..1 turn): equal distances for all of them, in the order of
 * their ids, so 3 positions are a third of a turn apart. All turn together with one shared spin.
 */
export function spacedPhases(ids) {
  const sorted = [...ids].sort()
  return Object.fromEntries(sorted.map((id, i) => [id, i / sorted.length]))
}

/**
 * A planet's color: 'loss' below the buy price, 'fees' in profit but not yet past the break-even (the gain
 * does not cover the buy and sell fees yet: amber, like the Fees covered ring), 'gain' past it. null without a price.
 */
export function toneOf(p, last) {
  if (!(last > 0) || !(p.entry > 0)) return null
  last = mirrorPrice(p, last)
  p = geo(p)
  if (last < p.entry) return 'loss'
  return p.breakEven > 0 && last < p.breakEven ? 'fees' : 'gain'
}

/** The positions whose trail is drawn: all of them, or only the one under the mouse while pointing at it. */
export function trailsShown(open, hover) {
  return hover ? open.filter((p) => p.symbol === hover) : open
}

/** Planet size from its ETA: the longer to its take-profit or stop-loss, the bigger. No ETA = the usual size. */
export const BODY = { normal: 9, min: 6, max: 16 }
export function bodyRadius(etaMinutes) {
  if (typeof etaMinutes !== 'number' || !(etaMinutes >= 0)) return BODY.normal
  // 1 min -> about 6.6, 1 h -> about 10.5, 1 day -> about 15, then capped
  return Math.min(BODY.max, Math.max(BODY.min, BODY.min + 2.8 * Math.log10(1 + etaMinutes)))
}

/** '5m' | '1h' | '1d' -> milliseconds, null for anything else (same sizes as the bot's src/utils/time.js). */
export function candleMs(tf) {
  const m = /^(\d+)([mhd])$/.exec(String(tf))
  return m && Number(m[1]) > 0 ? Number(m[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2]] : null
}

/**
 * Speed by default: one full turn lasts one candle of the longest candle size on the orbit (the open positions'
 * assets, else every watched asset). -> { ms, timeframe }, or null when no asset has a known size.
 */
export function candleTurn(symbols = [], openIds = new Set()) {
  const pool = symbols.some((s) => openIds.has(s.symbol)) ? symbols.filter((s) => openIds.has(s.symbol)) : symbols
  let best = null
  for (const s of pool) {
    const ms = candleMs(s.timeframe)
    if (ms && (!best || ms > best.ms)) best = { ms, timeframe: s.timeframe }
  }
  return best
}
export const SPEED_MODES = ['candles', 'refresh', 'custom'] // kept in the browser as bot-orbit-speed-mode
// the default (nothing saved, or anything unknown): one step per refresh, the dashboard's Refresh choice
export const DEFAULT_SPEED_MODE = 'refresh'
export const speedMode = (raw) => (SPEED_MODES.includes(raw) ? raw : DEFAULT_SPEED_MODE)

/**
 * Speed "match the refresh": the planets take one step at each refresh, the dashboard's Refresh choice in the top
 * bar (status.refreshSeconds), REFRESH_STEPS steps per turn. -> the refresh in ms, or null when it is not a positive number.
 */
export function refreshTurn(seconds) {
  const n = Number(seconds)
  return Number.isFinite(n) && n > 0 ? n * 1000 : null
}

// "match the refresh": one step per refresh, this many steps per turn (like a clock's second hand: with
// Refresh 5 s one turn takes 5 minutes); each step glides over STEP_GLIDE_MS, then the planets stand still
export const REFRESH_STEPS = 60
export const STEP_GLIDE_MS = 400
// with no new prices (a closed market: a stock at the weekend) a step still comes after this many refreshes,
// so those assets keep turning; a bit over one, so a price that comes a little late still takes its own step
export const QUIET_STEPS_AFTER = 1.5

/**
 * Whether the next step is due, matching the refresh: new prices (`changed`) at least about one refresh
 * (`refreshMs`) after the last step, or no new prices for QUIET_STEPS_AFTER refreshes. `sinceMs` = time since the last step.
 */
export function stepDue(changed, sinceMs, refreshMs) {
  const every = refreshMs || 0
  if (changed && sinceMs >= every * 0.9) return true
  return every > 0 && sinceMs >= every * QUIET_STEPS_AFTER
}

/** How long one turn lasts for the chosen speed mode: candles / refresh fall back to the custom speed while unknown. */
export function turnMsFor(mode, { candle, refreshMs, turnSeconds }) {
  if (mode === 'candles' && candle) return candle.ms
  if (mode === 'refresh' && refreshMs) return refreshMs * REFRESH_STEPS
  return turnSeconds * 1000
}

/**
 * The spin while stepping, in turns: step n is the latest new set of prices; it is taken in its first `glideMs`
 * (eased, `sinceMs` = time since it came), then the planets stand still until the next one.
 */
export function glideTurns(n, sinceMs, { steps = REFRESH_STEPS, glideMs = STEP_GLIDE_MS } = {}) {
  const k = glideMs > 0 ? Math.min(1, Math.max(0, sinceMs / glideMs)) : 1
  return (n - 1 + (1 - (1 - k) ** 3)) / steps // the step from n - 1 to n, done once k reaches 1
}

/**
 * Where a time falls among the steps, as a step number, so a tail point stays where it is while the planet moves
 * on (the tail does not turn). `steps` = { start, base, times }: start = when the view opened (step 0),
 * times[i] = when step base + i came (fractional between two steps). Before the view opened the tail reads like a
 * line chart: one step per earlier price, oldest furthest back. `history` = the earlier prices' times, oldest
 * first, all before `start`. null = older than the steps still kept (past the tail).
 */
export function stepIndexAt(t, { start, base = 0, times = [] }, history = []) {
  if (t < start) return -(history.length - firstAtOrAfter(history, t))
  if (!times.length || t < times[0]) return null
  let i = 0
  while (i + 1 < times.length && times[i + 1] <= t) i++
  const next = times[i + 1]
  return base + i + (next ? (t - times[i]) / (next - times[i]) : 0)
}

/** The first index whose value is >= t in a list in ascending order (its length when none). */
function firstAtOrAfter(list, t) {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid] < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** How many steps of time a tail covers behind its planet when stepping: TAIL_MAX_DEG of the orbit. */
export const TAIL_STEPS = Math.floor((TAIL_MAX_DEG / 360) * REFRESH_STEPS)

// Custom speed: how long one full turn takes, in seconds (Orbit tab, "Speed" panel, kept in the browser).
export const SPEED_DEFAULTS = { turnSeconds: 180 }
export const SPEED_LIMITS = [30, 900]
export function normalizeSpeed(raw) {
  let o = raw
  if (typeof raw === 'string') { try { o = JSON.parse(raw) } catch { o = {} } }
  if (!o || typeof o !== 'object') o = {}
  const n = Number(o.turnSeconds)
  const ok = Number.isFinite(n) && o.turnSeconds !== null && o.turnSeconds !== ''
  return { turnSeconds: ok ? Math.round(Math.min(SPEED_LIMITS[1], Math.max(SPEED_LIMITS[0], n))) : SPEED_DEFAULTS.turnSeconds }
}

/**
 * Where a position's "Fees covered" price (break-even: the gain pays the buy and sell fees, slippage included)
 * sits on its spoke: in proportion between the buy ring and the take-profit, so small fees = close to the buy
 * ring; null when there is none (no break-even, e.g. real money, or one past the take-profit).
 */
export function feeRadius(p) {
  const g = geo(p)
  const fee = feeLevel(g)
  return fee ? longRadius(g, fee) : null
}

/** The same points grouped into shared rings (radii closer than 3 px merged): [{ r, symbols }], smallest first. */
export function feeRings(positions) {
  const out = []
  for (const p of positions) {
    const r = feeRadius(p)
    if (r === null) continue
    const near = out.find(x => Math.abs(x.r - r) < 3)
    if (near) near.symbols.push(p.symbol)
    else out.push({ r, symbols: [p.symbol] })
  }
  return out.sort((a, b) => a.r - b.r)
}

/**
 * The "Fees covered" ring, bent to match each position: on a position's spoke it sits where that position's
 * fees are covered (feeRadius: far out for big fees, next to the buy ring for none), or on the buy ring when
 * the position has no fees-covered price (no fees known, e.g. real money).
 * spokes = [{ a, r }] (angle in turns, radius); between two neighbouring spokes the radius eases from one to the
 * other, so with every position alike the ring stays a plain circle. Returns the radius at angle `turn`.
 */
export function feeRingAt(spokes, turn) {
  if (!spokes.length) return RINGS.fees
  const list = spokes.map((s) => ({ a: ((s.a % 1) + 1) % 1, r: s.r })).sort((x, y) => x.a - y.a)
  if (list.length === 1) return list[0].r
  const t = ((turn % 1) + 1) % 1
  let i = list.length - 1 // the last spoke at or before t; none = the last one, from the turn before
  list.forEach((s, k) => { if (s.a <= t) i = k })
  const from = list[i]
  const to = list[(i + 1) % list.length]
  const gap = ((to.a - from.a) % 1 + 1) % 1 || 1
  const f = (((t - from.a) % 1 + 1) % 1) / gap
  return from.r + (to.r - from.r) * (1 - Math.cos(Math.PI * f)) / 2
}

/** The spokes for feeRingAt: each open position's angle and fees-covered radius. */
export const feeSpokes = (positions, angleOf) => positions.map((p) => ({ a: angleOf(p.symbol), r: feeRadius(p) ?? RINGS.buy }))

/** The bent ring as an SVG path (`steps` points round the circle, zoom stretch like point()). */
export function feeRingPath(spokes, { c = 300, stretch = 1, steps = 180 } = {}) {
  const pts = []
  for (let k = 0; k < steps; k++) {
    const q = point(feeRingAt(spokes, k / steps), k / steps, c, stretch)
    pts.push(`${k ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`)
  }
  return `${pts.join(' ')} Z`
}

/** The status cut down to one asset (the orbit in the chart switch): its watched entry and its open position, if any. */
export function oneAsset(status, id) {
  return {
    symbols: (status?.symbols || []).filter((s) => s.symbol === id),
    positions: (status?.positions || []).filter((p) => p.symbol === id),
  }
}

// The strategy's fast and slow lines (its averages) as their own orbits next to the price: on/off in the chart's
// bar and the Settings dialog, kept in the browser (usePrefs.js). Both off by default.
export const AVERAGES = [['fast', 'Fast average'], ['slow', 'Slow average']]

/** The two lines' names: the strategy's own (the same as on the line chart) when given, else Fast average / Slow average. */
export function averageLabels(fastLabel, slowLabel) {
  const own = { fast: fastLabel, slow: slowLabel }
  return Object.fromEntries(AVERAGES.map(([key, label]) => [key, own[key] || label]))
}

/** The buttons' names when the assets on the orbit use different lines (each asset's own names are in its card). */
export const MIXED_LINES = { fast: 'Fast line', slow: 'Slow line' }

/**
 * One pair of button names for several assets (`symbols[].lines` = each asset's own, from the status): the names
 * they all share, else MIXED_LINES; with no names known, Fast average / Slow average.
 */
export function sharedLineLabels(symbols = []) {
  const known = symbols.map((s) => s.lines).filter((l) => Array.isArray(l) && l[0] && l[1])
  if (!known.length) return averageLabels()
  const [fast, slow] = known[0]
  return known.every((l) => l[0] === fast && l[1] === slow) ? averageLabels(fast, slow) : { ...MIXED_LINES }
}
/** The Trailing stop tool (a ring around a planet whose trailing stop is on): saved true / false, on unless switched off. */
export function normalizeTrailMark(raw) {
  let v = raw
  if (typeof raw === 'string') { try { v = JSON.parse(raw || 'true') } catch { v = true } }
  return v !== false
}

export function normalizeAverages(raw) {
  let o = raw
  if (typeof raw === 'string') { try { o = JSON.parse(raw || '{}') } catch { o = {} } }
  if (!o || typeof o !== 'object') o = {}
  return { fast: o.fast === true, slow: o.slow === true }
}

/**
 * One line of the strategy from the server's points ({ t, price, fast, slow }) as [{ t, price }] from `since` on.
 * A line changes once per candle, so it starts with the value it had at `since` (the last one before, moved to
 * `since`): a window shorter than a candle still has its line.
 */
export function lineSeries(points = [], key, since = 0) {
  const all = (points || []).filter((p) => p[key] > 0).map((p) => ({ t: p.t, price: p[key] }))
  const before = all.filter((p) => p.t < since).at(-1)
  return [...(before ? [{ t: since, price: before.price }] : []), ...all.filter((p) => p.t >= since)]
}

/**
 * An average's orbit: its past values drawn like the price tail (same time scale and price scale), ending at its
 * latest value. Returns { points, head } (head = where the latest value sits) or null without values.
 */
export function averagePath(series, { now, since, turnMs, turns, radiusOf, c = 300, stretch = 1, angleAt, spanDeg }) {
  const latest = series[series.length - 1]
  if (!latest) return null
  const headR = radiusOf(latest.price)
  return { points: tailPoints(series.slice(0, -1), { now, since, turnMs, turns, radiusOf, headR, c, stretch, angleAt, spanDeg }), head: point(headR, turns, c, stretch) }
}
