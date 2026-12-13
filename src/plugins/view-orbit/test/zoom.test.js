import test from 'node:test'
import assert from 'node:assert/strict'
import { FULL, FRAME, SIZE, ASPECT, MAX_ZOOM, clampView, zoomAt, panView, zoomOf, isZoomed, viewBoxOf, zoomText, toDrawing } from '../ui/zoom.js'

// the frame: the 600 x 600 orbit centred in a 1000 x 600 rectangle (x from -200 to 800)
test('the frame is as high as the orbit and wider, centred on it', () => {
  assert.equal(FRAME.height, SIZE)
  assert.equal(FRAME.width, SIZE * ASPECT)
  assert.equal(FRAME.x + FRAME.width / 2, 300, 'the orbit centre is the frame centre')
  assert.deepEqual(FULL, { x: -200, y: 0, size: 1000 })
  assert.equal(viewBoxOf(FULL), '-200 0 1000 600')
})

test('zoom in keeps the point under the mouse in place, and stays inside the frame', () => {
  const v = zoomAt(FULL, 2, 150, 150)
  assert.deepEqual(v, { x: -25, y: 75, size: 500 })
  // the point 150,150 sits at the same share of the view before and after
  assert.equal((150 - v.x) / v.size, (150 - FRAME.x) / FRAME.width)
  assert.equal((150 - v.y) / (v.size / ASPECT), 150 / FRAME.height)
  assert.equal(zoomOf(v), 2)
  assert.equal(viewBoxOf(v), '-25 75 500 300')
  assert.equal(zoomText(v), '2×')
  const corner = zoomAt(FULL, 2, 800, 600)
  assert.deepEqual(corner, { x: 300, y: 300, size: 500 })
})

test('a zoomed view is a rectangle of the frame shape, not a square', () => {
  for (let v = FULL, i = 0; i < 6; i++, v = zoomAt(v, 1.5, 420, 210)) {
    const [, , w, h] = viewBoxOf(v).split(' ').map(Number)
    assert.ok(Math.abs(w / h - ASPECT) < 1e-9, `zoom ${zoomText(v)}: ${w} x ${h}`)
  }
})

test('zoom has limits: the whole frame at most, a sixth at least', () => {
  assert.deepEqual(zoomAt(FULL, 0.5), FULL, 'cannot zoom out past the whole frame')
  assert.equal(isZoomed(FULL), false)
  let v = FULL
  for (let i = 0; i < 20; i++) v = zoomAt(v, 1.5)
  assert.ok(Math.abs(zoomOf(v) - MAX_ZOOM) < 1e-9)
  assert.ok(Math.abs(v.x + v.size / 2 - 300) < 1e-9, 'buttons zoom on the centre')
  assert.ok(Math.abs(v.y + v.size / ASPECT / 2 - 300) < 1e-9)
  assert.deepEqual(clampView({ x: -500, y: 900, size: 9999 }), FULL)
  assert.deepEqual(clampView(null), FULL)
})

test('pan moves the view but never past the edge', () => {
  const v = zoomAt(FULL, 2) // 50 150, 500 x 300
  assert.deepEqual(v, { x: 50, y: 150, size: 500 })
  assert.deepEqual(panView(v, 50, -20), { x: 100, y: 130, size: 500 })
  assert.deepEqual(panView(v, 1000, -1000), { x: 300, y: 0, size: 500 })
  assert.deepEqual(panView(v, -1000, 1000), { x: -200, y: 300, size: 500 })
  assert.deepEqual(panView(FULL, 40, 40), FULL, 'nothing to move at full view')
})

test('a mouse position becomes a drawing point', () => {
  const rect = { left: 10, top: 20, width: 300 } // 300 px wide = 1000 drawing units: 10/3 per pixel
  assert.deepEqual(toDrawing(rect, 160, 110, FULL), { x: 300, y: 300 })
  assert.deepEqual(toDrawing(rect, 10, 20, { x: 100, y: 100, size: 200 }), { x: 100, y: 100 })
})
