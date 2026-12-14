// Zoomed in, the orbits widen into ellipses (stretchOf, point / tailPoints with stretch) and the wheel keeps the
// spot under the mouse in place (zoomKeeping); the SVG crops to fill its box, so browser zoom enlarges it
// (pxPerUnit, toDrawing); and the speed that follows the dashboard's Refresh choice (refreshTurn, turnMsFor).
import test from 'node:test'
import assert from 'node:assert/strict'
import { FULL, FRAME, ASPECT, zoomAt, stretchOf, zoomKeeping, pxPerUnit, toDrawing, clampView } from '../ui/zoom.js'
import { point, tailPoints, refreshTurn, turnMsFor, speedMode, SPEED_MODES } from '../ui/orbit.js'

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps

test('stretchOf: 1 at the full view, ASPECT from 2x zoom on, in between on the way', () => {
  assert.equal(stretchOf(FULL), 1)
  const two = zoomAt(FULL, 2, 300, 300)
  assert.ok(near(stretchOf(two), ASPECT))
  assert.ok(near(stretchOf(zoomAt(FULL, 4, 300, 300)), ASPECT), 'never wider than the frame\'s shape')
  const s = stretchOf(zoomAt(FULL, 1.5, 300, 300))
  assert.ok(s > 1 && s < ASPECT, `${s}`)
})

test('point with a stretch: only x widens, around the centre', () => {
  assert.deepEqual(point(100, 0, 300, 2), { x: 300, y: 200 }, 'top: unchanged')
  const right = point(100, 0.25, 300, 2)
  assert.ok(near(right.x, 500) && near(right.y, 300), 'right: twice as far')
  const tail = tailPoints([{ t: 0, price: 1 }, { t: 500, price: 1 }], { now: 1000, since: 0, turnMs: 4000, turns: 0.25, radiusOf: () => 100, headR: 100, stretch: 2 })
  assert.ok(tail.length > 0)
  for (const p of tail) assert.ok(near(((p.x - 300) / 2) ** 2 + (p.y - 300) ** 2, 100 ** 2, 1e-6), 'every tail point on the ellipse')
})

test('zoomKeeping: the spot under the mouse stays on the same pixel while the orbits widen', () => {
  const rect = { left: 0, top: 0, width: 1000, height: 600 }
  const view = zoomAt(FULL, 1.5, 400, 300)
  // a planet on the ring at the mouse: drawn at x = 300 + r * stretch
  const r = 80
  const before = { x: 300 + r * stretchOf(view), y: 300 }
  const next = zoomKeeping(view, 1.2, before.x, before.y)
  const after = { x: 300 + r * stretchOf(next), y: 300 }
  const px = (v, p) => (p.x - clampView(v).x) * pxPerUnit(rect, v)
  assert.ok(near(px(view, before), px(next, after), 1e-6), `${px(view, before)} vs ${px(next, after)}`)
  // at full stretch nothing more widens: the same as zoomAt
  const wide = zoomAt(FULL, 3, 300, 300)
  assert.deepEqual(zoomKeeping(wide, 1.2, 350, 300), zoomAt(wide, 1.2, 350, 300))
})

test('pxPerUnit / toDrawing: a box of another shape shows the whole frame, centred; a bigger box (browser zoom) scales up', () => {
  const wide = { left: 0, top: 0, width: 1500, height: 600 } // wider than 5:3: the frame fits its height, room on both sides
  const s = pxPerUnit(wide, FULL)
  assert.ok(near(s, 600 / FRAME.height))
  const centre = toDrawing(wide, 750, 300, FULL)
  assert.ok(near(centre.x, 300) && near(centre.y, 300), 'the centre stays the centre')
  const big = { left: 0, top: 0, width: 1500, height: 900 }
  assert.ok(pxPerUnit(big, FULL) > pxPerUnit({ left: 0, top: 0, width: 1000, height: 600 }, FULL))
  assert.ok(near(pxPerUnit({ width: 1000 }, FULL), 1000 / FRAME.width), 'a box without a height has the frame\'s shape')
})

test('speed: one step per refresh (60 per turn), from the dashboard\'s Refresh choice; else the custom speed', () => {
  assert.deepEqual(SPEED_MODES, ['candles', 'refresh', 'custom'])
  assert.equal(speedMode('refresh'), 'refresh')
  assert.equal(refreshTurn(5), 5000)
  assert.equal(refreshTurn('2'), 2000)
  for (const bad of [0, -1, null, undefined, 'x']) assert.equal(refreshTurn(bad), null, String(bad))
  const candle = { ms: 3_600_000, timeframe: '1h' }
  assert.equal(turnMsFor('candles', { candle, refreshMs: 5000, turnSeconds: 180 }), 3_600_000)
  assert.equal(turnMsFor('refresh', { candle, refreshMs: 5000, turnSeconds: 180 }), 300_000)
  assert.equal(turnMsFor('custom', { candle, refreshMs: 5000, turnSeconds: 180 }), 180_000)
  assert.equal(turnMsFor('refresh', { candle, refreshMs: null, turnSeconds: 180 }), 180_000, 'refresh unknown: the custom speed')
  assert.equal(turnMsFor('candles', { candle: null, refreshMs: 5000, turnSeconds: 90 }), 90_000, 'no candle size: the custom speed')
})
