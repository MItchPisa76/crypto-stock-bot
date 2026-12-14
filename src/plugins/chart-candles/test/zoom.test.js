import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_ZOOM, ZOOM_MAX, ZOOM_MIN, fitRange, isFitted, offScale, panBy, scaleValues, viewRange, zoomBy } from '../ui/zoom.js';
import { autoZoomOf, toolsRecap, normalizePrefs } from '../ui/prefs.js';

// Bitcoin near 40 000 moving by about 50, with a stop 2 % under and a target 4 % over.
const data = [
  { price: 40000, high: 40030, low: 39980 },
  { price: 40040, high: 40060, low: 39990 },
  { price: 40020, high: 40050, low: 40000 },
];
const extras = [39200, 41600];

test('auto zoom fits the candles only, so a move of 50 on 40 000 fills the chart', () => {
  const auto = fitRange(scaleValues({ data, useHighLow: true, extras, autoZoom: true }));
  assert.ok(auto.min > 39970 && auto.min < 39980, `min ${auto.min}`);
  assert.ok(auto.max > 40060 && auto.max < 40070, `max ${auto.max}`);
  const all = fitRange(scaleValues({ data, useHighLow: true, extras, autoZoom: false }));
  assert.ok(all.min < 39200 && all.max > 41600, 'off: the stop and target are inside, as before');
  // candles off: the closes only
  const closes = fitRange(scaleValues({ data, useHighLow: false, extras, autoZoom: true }));
  assert.ok(closes.min > 39990 && closes.max < 40050);
});

test('a flat series still gets a band, and nothing to fit gives null', () => {
  const r = fitRange([100, 100, 100]);
  assert.ok(r.min < 100 && r.max > 100);
  assert.equal(fitRange([NaN, undefined]), null);
  assert.equal(viewRange(null, NO_ZOOM), null);
});

test('zoom keeps the middle, pan moves by a part of what is shown, both stay in their limits', () => {
  const fit = { min: 100, max: 200 };
  assert.deepEqual(viewRange(fit, NO_ZOOM), fit);
  assert.deepEqual(viewRange(fit, zoomBy(NO_ZOOM, 2)), { min: 125, max: 175 });
  assert.equal(zoomBy(NO_ZOOM, 1000).zoom, ZOOM_MAX);
  assert.equal(zoomBy(NO_ZOOM, 0.0001).zoom, ZOOM_MIN);
  // zoomed 2x (50 shown), a pan of 0.1 moves 5 up
  const v = panBy(zoomBy(NO_ZOOM, 2), 0.1);
  assert.deepEqual(viewRange(fit, v), { min: 130, max: 180 });
  assert.equal(isFitted(NO_ZOOM), true);
  assert.equal(isFitted(v), false);
});

test('a price past the edge is marked above or below', () => {
  const range = { min: 10, max: 20 };
  assert.equal(offScale(25, range), 'above');
  assert.equal(offScale(5, range), 'below');
  assert.equal(offScale(15, range), null);
});

test('auto zoom is on unless switched off, and the recap says how the scale is fitted', () => {
  assert.equal(autoZoomOf(null), true);
  assert.equal(autoZoomOf('{"autoZoom":false}'), false);
  assert.equal(autoZoomOf('not json'), true);
  assert.equal(autoZoomOf('{"autoZoom":"no"}'), true);
  const prefs = normalizePrefs(null);
  assert.equal(toolsRecap(prefs, true), 'Draws Candles, Bollinger, MACD, Trailing stop; auto zoom (this browser)');
  assert.equal(toolsRecap(prefs, false), 'Draws Candles, Bollinger, MACD, Trailing stop; scale fits everything (this browser)');
  // the tools' saved text keeps only the tools; autoZoom sits next to them without changing them
  assert.deepEqual(normalizePrefs('{"autoZoom":false}'), prefs);
});
