import test from 'node:test'
import assert from 'node:assert/strict'
import { FULL, SIZE, MAX_ZOOM, clampView, zoomAt, panView, zoomOf, isZoomed, viewBoxOf, zoomText, toDrawing } from '../ui/zoom.js'

test('zoom in keeps the point under the mouse in place, and stays inside the drawing', () => {
  const v = zoomAt(FULL, 2, 150, 150)
  assert.deepEqual(v, { x: 75, y: 75, size: 300 })
  // the point 150,150 sits at the same share of the view before and after
  assert.equal((150 - v.x) / v.size, 150 / SIZE)
  assert.equal(zoomOf(v), 2)
  assert.equal(viewBoxOf(v), '75 75 300 300')
  assert.equal(zoomText(v), '2×')
  const corner = zoomAt(FULL, 2, 600, 600)
  assert.deepEqual(corner, { x: 300, y: 300, size: 300 })
})

test('zoom has limits: the whole drawing at most, a sixth at least', () => {
  assert.deepEqual(zoomAt(FULL, 0.5), FULL, 'cannot zoom out past the whole drawing')
  assert.equal(isZoomed(FULL), false)
  let v = FULL
  for (let i = 0; i < 20; i++) v = zoomAt(v, 1.5)
  assert.equal(zoomOf(v), MAX_ZOOM)
  assert.equal(v.x + v.size / 2, 300, 'buttons zoom on the centre')
  assert.deepEqual(clampView({ x: -50, y: 900, size: 9999 }), FULL)
  assert.deepEqual(clampView(null), FULL)
})

test('pan moves the view but never past the edge', () => {
  const v = zoomAt(FULL, 2) // 150 150 300
  assert.deepEqual(panView(v, 50, -20), { x: 200, y: 130, size: 300 })
  assert.deepEqual(panView(v, 1000, -1000), { x: 300, y: 0, size: 300 })
  assert.deepEqual(panView(FULL, 40, 40), FULL, 'nothing to move at full view')
})

test('a mouse position becomes a drawing point', () => {
  const rect = { left: 10, top: 20, width: 300 }
  assert.deepEqual(toDrawing(rect, 160, 170, FULL), { x: 300, y: 300 })
  assert.deepEqual(toDrawing(rect, 10, 20, { x: 100, y: 100, size: 200 }), { x: 100, y: 100 })
})
