import test from 'node:test';
import assert from 'node:assert/strict';
import { RINGS, radiusFor, zoneOf, bounds, point, etaLabel } from '../ui/orbit.js';

const pos = { entry: 100, stop: 98, takeProfit: 104 };

test('orbit: every position uses the same rings (stop, buy, take-profit)', () => {
  assert.equal(radiusFor(pos, 100), RINGS.buy);
  assert.equal(radiusFor(pos, 98), RINGS.stop);
  assert.equal(radiusFor(pos, 104), RINGS.target);
  assert.equal(radiusFor(pos, 102), (RINGS.buy + RINGS.target) / 2, 'halfway to the take-profit');
  assert.equal(radiusFor(pos, 99), (RINGS.buy + RINGS.stop) / 2);
  // a very different trade, same relative place, same radius
  assert.equal(radiusFor({ entry: 50000, stop: 45000, takeProfit: 70000 }, 60000), radiusFor(pos, 102));
  assert.equal(radiusFor(pos, 200), RINGS.max, 'past the take-profit: clamped outside the outer ring');
  assert.equal(radiusFor(pos, 1), RINGS.min);
  assert.equal(radiusFor(pos, null), RINGS.buy);
});

test('orbit: missing stop or take-profit is mirrored around the buy price', () => {
  assert.deepEqual(bounds({ entry: 100, stop: 95, takeProfit: null }), { stop: 95, target: 105, hasStop: true, hasTarget: false });
  assert.deepEqual(bounds({ entry: 100, stop: null, takeProfit: 110 }), { stop: 90, target: 110, hasStop: false, hasTarget: true });
  assert.deepEqual(bounds({ entry: 100 }), { stop: 98, target: 102, hasStop: false, hasTarget: false });
});

test('orbit: words and points', () => {
  assert.equal(zoneOf(pos, 103), '75% of the way to the take-profit');
  assert.equal(zoneOf(pos, 99), '50% of the way to the stop-loss');
  assert.equal(zoneOf(pos, 105), 'past the take-profit');
  assert.equal(zoneOf(pos, 97), 'at the stop-loss');
  const top = point(100, 0);
  assert.ok(Math.abs(top.x - 300) < 1e-9 && Math.abs(top.y - 200) < 1e-9);
  const right = point(100, 0.25);
  assert.ok(Math.abs(right.x - 400) < 1e-9 && Math.abs(right.y - 300) < 1e-9);
});

test('orbit lightning: direction since the last refresh, fade, Telegram-like colors', async () => {
  const { trendOf, flashLevel, BOLT_COLORS, FLASH_MS } = await import('../ui/orbit.js');
  assert.equal(trendOf(100, 101), 'up');
  assert.equal(trendOf(100, 99), 'down');
  assert.equal(trendOf(100, 100, 'down'), 'down', 'no change keeps the last direction');
  assert.equal(trendOf(undefined, 100), null, 'first refresh: nothing to compare');
  assert.equal(trendOf(100, null, 'up'), 'up');
  assert.equal(flashLevel(0), 1);
  assert.equal(flashLevel(FLASH_MS / 2), 0.5);
  assert.equal(flashLevel(FLASH_MS), 0);
  assert.equal(flashLevel(5000, true), 0.85, 'paused / reduced motion: steady');
  assert.deepEqual(Object.keys(BOLT_COLORS), ['up', 'down']);
});

test('orbit lightning settings: defaults, saved values, broken or out-of-range values', async () => {
  const { normalizeLightning, LIGHTNING_DEFAULTS, flashLevel } = await import('../ui/orbit.js');
  assert.deepEqual(normalizeLightning(''), LIGHTNING_DEFAULTS);
  assert.deepEqual(normalizeLightning('{oops'), LIGHTNING_DEFAULTS);
  assert.deepEqual(normalizeLightning(null), LIGHTNING_DEFAULTS);
  const mine = normalizeLightning(JSON.stringify({ on: false, style: 'ring', up: '#00FF00', down: '#ff00aa', size: 1.5, duration: 1500, which: 'open' }));
  assert.deepEqual(mine, { on: false, style: 'ring', up: '#00ff00', down: '#ff00aa', size: 1.5, duration: 1500, which: 'open' });
  const bad = normalizeLightning({ on: 'yes', style: 'star', up: 'red', down: '#12', size: 9, duration: 50, which: 'some' });
  assert.deepEqual(bad, { ...LIGHTNING_DEFAULTS, size: 2, duration: 200 });
  assert.equal(flashLevel(750, false, 1500), 0.5, 'the fade follows the chosen duration');
});

test('orbit trail: length setting and fading pieces', async () => {
  const { normalizeTrail, trailMs, trailPieces, TRAIL_DEFAULTS } = await import('../ui/orbit.js');
  assert.deepEqual(normalizeTrail(''), TRAIL_DEFAULTS);
  assert.deepEqual(normalizeTrail('{"length":180}'), { length: 180 });
  assert.deepEqual(normalizeTrail({ length: 999 }), { length: 360 });
  assert.deepEqual(normalizeTrail({ length: -5 }), { length: 0 });
  assert.deepEqual(normalizeTrail('{bad'), TRAIL_DEFAULTS);
  assert.equal(trailMs(90, 90_000), 22_500, 'a quarter turn of a 90 s orbit');

  assert.deepEqual(trailPieces([{ t: 0, x: 0, y: 0 }]), []);
  const pts = Array.from({ length: 25 }, (_, i) => ({ t: i, x: i, y: 0 }));
  const pieces = trailPieces(pts, 12);
  assert.ok(pieces.length <= 12 && pieces.length > 1);
  assert.ok(pieces[0].opacity < pieces.at(-1).opacity, 'fades towards the oldest end');
  assert.equal(pieces.at(-1).opacity, 0.6);
  assert.match(pieces[0].d, /^M0\.0,0\.0L1\.0,0\.0/);
});

test('orbit tails: time true to the orbit speed, squeezed past 330 degrees, ending on the body', async () => {
  const { tailScale, tailPoints, mergeSeries, idleRadius, maxMove, point, RINGS, TAIL_MAX_DEG } = await import('../ui/orbit.js');
  assert.equal(tailScale(30_000, 120_000), 360 / 120_000, 'a quarter turn of time: drawn as a quarter turn');
  assert.equal(tailScale(600_000, 120_000), TAIL_MAX_DEG / 600_000, 'five turns of time: squeezed into 330 degrees');
  assert.equal(tailScale(0, 120_000), 0);

  assert.deepEqual(mergeSeries([{ t: 1, price: 10 }, { t: 3, price: 12 }], [{ t: 2, price: 11 }, { t: 3, price: 13 }, { t: 0, price: 9 }], 1).map((p) => [p.t, p.price]),
    [[1, 10], [2, 11], [3, 13]], 'merged by time, live wins a tie, older than since dropped');

  const series = [{ t: 0, price: 100 }, { t: 30_000, price: 110 }];
  const pts = tailPoints(series, { now: 60_000, since: 0, turnMs: 240_000, turns: 0.5, radiusOf: (p) => p, headR: 120 });
  const close = (a, b) => assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, JSON.stringify([a, b]));
  const has = (q) => assert.ok(pts.some((x) => Math.abs(x.x - q.x) < 1e-9 && Math.abs(x.y - q.y) < 1e-9), JSON.stringify(q));
  close(pts[0], point(100, 0.5 - 0.25)); // a minute ago = a quarter turn behind (counter-clockwise)
  has(point(110, 0.5 - 0.125));
  close(pts.at(-1), point(120, 0.5)); // ends on the body
  // the gaps are filled along the circle: no step longer than about 3 degrees, so nothing cuts across the orbit
  for (let i = 1; i < pts.length; i++) assert.ok(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) < 120 * (3.5 * Math.PI / 180), `step ${i}`);
  assert.equal(pts.length, 1 + 15 + 15, '45 degrees per gap in 3-degree steps');
  assert.deepEqual(tailPoints([], { now: 1, since: 0, turnMs: 10, turns: 0, radiusOf: (p) => p, headR: 1 }), []);

  assert.equal(idleRadius(100, 100, 0.02), RINGS.buy, 'today\'s price sits on the buy ring');
  assert.ok(idleRadius(102, 100, 0.02) > RINGS.buy && idleRadius(98, 100, 0.02) < RINGS.buy, 'higher before = outside, lower = inside');
  assert.equal(idleRadius(102, 100, 0.02) - RINGS.buy, (RINGS.buy - RINGS.stop) * 0.7, 'the biggest move uses most of the room');
  assert.ok(idleRadius(100.1, 100, 0.001) - RINGS.buy < (RINGS.buy - RINGS.stop) * 0.2, 'tiny moves are not blown up (0.5% at least)');
  assert.equal(maxMove([{ price: 98 }, { price: 101 }], 100), 0.02);
});

test('orbit card: ETA to the take-profit or stop-loss at the current pace, durations in words', async () => {
  const { etaTo, durationText, RINGS } = await import('../ui/orbit.js');
  const p = { entry: 100, stop: 95, takeProfit: 110 };
  assert.deepEqual(etaTo(p, 105, 0.5), { target: 'take-profit', minutes: 10 });
  assert.deepEqual(etaTo(p, 100, -1), { target: 'stop-loss', minutes: 5 });
  assert.equal(etaTo(p, 105, 0), null);
  assert.equal(etaTo(p, 105, NaN), null);
  assert.equal(etaTo({ ...p, takeProfit: null }, 105, 1), null, 'rising without a take-profit');
  assert.equal(etaTo({ ...p, runHigh: 112 }, 111, 1), null, 'already past the take-profit');
  assert.equal(etaTo(p, 105, 0.0000001), null, 'more than a week away');
  assert.equal(durationText(0.5), 'under a minute');
  assert.equal(durationText(25.4), 'about 25 min');
  assert.equal(durationText(190), 'about 3 h 10 min');
  assert.equal(durationText(120), 'about 2 h');
  assert.equal(durationText(3 * 1440), 'about 3 days');
  assert.ok(RINGS.stop < 100 && RINGS.min < RINGS.stop && RINGS.core < RINGS.min, 'smaller stop-loss ring');
});

test('each position keeps a fixed phase from its id, spread over the circle', async () => {
  const { phaseOf } = await import('../ui/orbit.js');
  const ids = ['binance:BTC/USDT', 'binance:ETH/USDT', 'alpaca:AAPL', 'kraken:SOL/USD', 'oanda:EUR/USD'];
  for (const id of ids) {
    const p = phaseOf(id);
    assert.ok(p >= 0 && p < 1);
    assert.equal(phaseOf(id), p); // the same every time, whatever else is open
  }
  assert.equal(new Set(ids.map(phaseOf)).size, ids.length);
});

test('planet size grows with the ETA, within limits; no ETA keeps the usual size', async () => {
  const { bodyRadius, BODY } = await import('../ui/orbit.js');
  assert.equal(bodyRadius(null), BODY.normal);
  assert.equal(bodyRadius(undefined), BODY.normal);
  const sizes = [0, 1, 10, 60, 600, 1440, 10_080].map(bodyRadius);
  for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] >= sizes[i - 1]);
  assert.equal(sizes[0], BODY.min);
  assert.ok(sizes[sizes.length - 1] <= BODY.max);
  assert.ok(bodyRadius(600) > bodyRadius(5));
});

test('speed: one turn in 180 s by default, kept between 30 s and 15 min, broken values fall back', async () => {
  const { normalizeSpeed, SPEED_DEFAULTS } = await import('../ui/orbit.js');
  assert.deepEqual(normalizeSpeed(''), SPEED_DEFAULTS);
  assert.deepEqual(normalizeSpeed('{bad'), SPEED_DEFAULTS);
  assert.deepEqual(normalizeSpeed({ turnSeconds: null }), SPEED_DEFAULTS);
  assert.deepEqual(normalizeSpeed('{"turnSeconds":60}'), { turnSeconds: 60 });
  assert.deepEqual(normalizeSpeed({ turnSeconds: 5 }), { turnSeconds: 30 });
  assert.deepEqual(normalizeSpeed({ turnSeconds: 5000 }), { turnSeconds: 900 });
  assert.equal(SPEED_DEFAULTS.turnSeconds, 180);
});

test('fees covered: each position\'s own level between the buy price and the take-profit, by how big its fees are', async () => {
  const { feeRings, RINGS } = await import('../ui/orbit.js');
  assert.ok(RINGS.stop < 85 && RINGS.min < RINGS.stop && RINGS.core < RINGS.min);
  assert.ok(RINGS.stop < RINGS.buy && RINGS.buy < RINGS.fees && RINGS.fees < RINGS.target, 'the four rings in order');
  const a = { symbol: 'a', entry: 100, stop: 90, takeProfit: 120, breakEven: 100.2 };
  const b = { symbol: 'b', entry: 50, stop: 45, takeProfit: 60, breakEven: 50.1 };
  const c = { symbol: 'c', entry: 10, stop: 9, takeProfit: 12, breakEven: 10.5 };
  const rings = feeRings([a, b, c, { symbol: 'live', entry: 5 }]);
  const at = (p) => RINGS.buy + ((p.breakEven - p.entry) / (p.takeProfit - p.entry)) * (RINGS.target - RINGS.buy);
  assert.deepEqual(rings, [{ r: at(a), symbols: ['a', 'b'] }, { r: at(c), symbols: ['c'] }], 'same share of the way = same ring; bigger fees further out; none without a break-even');
  assert.ok(at(a) - RINGS.buy < 3, '0.2% fees of a 20% take-profit: right next to the buy ring');
});

test('a position is placed in proportion: stop to buy price, then buy price to take-profit (its fees do not stretch the scale)', async () => {
  const { radiusFor, feeRadius, RINGS } = await import('../ui/orbit.js');
  const p = { entry: 100, stop: 90, takeProfit: 120, breakEven: 101 };
  assert.equal(radiusFor(p, 90), RINGS.stop);
  assert.equal(radiusFor(p, 95), (RINGS.stop + RINGS.buy) / 2, 'halfway to the stop = halfway between the rings');
  assert.equal(radiusFor(p, 100), RINGS.buy);
  assert.equal(radiusFor(p, 110), (RINGS.buy + RINGS.target) / 2, 'halfway to the take-profit');
  assert.equal(radiusFor(p, 101), feeRadius(p), 'at its break-even = on its own fees level');
  assert.equal(feeRadius(p), RINGS.buy + (RINGS.target - RINGS.buy) / 20);
  assert.equal(radiusFor(p, 120), RINGS.target);
  // no break-even (real money): straight from the buy price to the take-profit
  assert.equal(radiusFor({ entry: 100, stop: 90, takeProfit: 120 }, 110), (RINGS.buy + RINGS.target) / 2);
  // a short, mirrored: its fees are covered below its entry
  const s = { short: true, entry: 100, stop: 110, takeProfit: 80, breakEven: 99 };
  assert.equal(radiusFor(s, 99), RINGS.buy + (RINGS.target - RINGS.buy) / 20);
  assert.equal(radiusFor(s, 105), (RINGS.stop + RINGS.buy) / 2);
});

test('paper break-even: the price where selling covers both fees and slippage', async () => {
  const { default: PaperExecutor } = await import('../../../executor/paper.js');
  const ex = new PaperExecutor(10_000, { feePct: 0.001, slippagePct: 0 });
  ex.open('x', 100, { qty: 10 });
  const be = ex.breakEven('x');
  // gross gain = fees: 10 * (P - 100) = 10 * 100 * 0.001 + 10 * P * 0.001  ->  P = 100.1 / 0.999
  assert.ok(Math.abs(be - 100.1 / 0.999) < 1e-6);
  const before = ex.cash;
  const t = ex.close('x', be, 'signal', { exact: true });
  assert.ok(Math.abs(t.pnl) < 1e-6);
  assert.ok(ex.cash > before);
  assert.equal(ex.breakEven('x'), null);
});

test('equal spacing: positions sit at equal distances in the order of their ids, whatever order they come in', async () => {
  const { spacedPhases } = await import('../ui/orbit.js');
  assert.deepEqual(spacedPhases(['c', 'a', 'b']), { a: 0, b: 1 / 3, c: 2 / 3 });
  assert.deepEqual(spacedPhases(['b', 'a']), spacedPhases(['a', 'b']));
  assert.deepEqual(spacedPhases(['x']), { x: 0 });
  assert.deepEqual(spacedPhases([]), {});
  const four = Object.values(spacedPhases(['d', 'b', 'a', 'c'])).sort();
  for (let i = 1; i < four.length; i++) assert.equal(four[i] - four[i - 1], 0.25, 'a quarter of a turn apart');
});

test('planet color: loss below the buy price, amber until the fees are covered, then gain', async () => {
  const { toneOf } = await import('../ui/orbit.js');
  const p = { entry: 100, breakEven: 100.4 };
  assert.equal(toneOf(p, 99), 'loss');
  assert.equal(toneOf(p, 100), 'fees', 'at the buy price the fees are not covered yet');
  assert.equal(toneOf(p, 100.2), 'fees');
  assert.equal(toneOf(p, 100.4), 'gain');
  assert.equal(toneOf(p, 105), 'gain');
  assert.equal(toneOf({ entry: 100 }, 100.2), 'gain', 'no break-even known: in profit is gain');
  assert.equal(toneOf(p, null), null);
  assert.equal(toneOf({ entry: 0 }, 5), null);
});

test('trail on hover: all trails normally, only the pointed position\'s trail while pointing', async () => {
  const { trailsShown } = await import('../ui/orbit.js');
  const open = [{ symbol: 'a' }, { symbol: 'b' }, { symbol: 'c' }];
  assert.deepEqual(trailsShown(open, null), open);
  assert.deepEqual(trailsShown(open, 'b'), [{ symbol: 'b' }]);
  assert.deepEqual(trailsShown(open, 'gone'), [], 'pointing at something that is not an open position: no trail');
});

test('rings: stop < buy < take-profit, with the buy ring nearer the stop than the take-profit', () => {
  assert.ok(RINGS.min < RINGS.stop && RINGS.stop < RINGS.buy && RINGS.buy < RINGS.target && RINGS.target < RINGS.max);
  assert.ok(RINGS.target - RINGS.buy > RINGS.buy - RINGS.stop, 'more room between buy and take-profit');
});

test('stop ring = the stop the bot really uses: a trailing stop below the buy price moves the scale', async () => {
  const { activeStop, radiusFor, zoneOf, bounds } = await import('../ui/orbit.js');
  const p = { entry: 100, stop: 90, takeProfit: 120, trailingStopPct: 0.05, highest: 104 }; // trailing 98.8 > fixed 90
  assert.deepEqual(activeStop(p), { price: 104 * 0.95, kind: 'trailing-stop' });
  assert.equal(bounds(p).stop, 104 * 0.95);
  assert.equal(radiusFor(p, 104 * 0.95), RINGS.stop, 'at the trailing stop = on the stop ring');
  assert.equal(zoneOf(p, 98.8), 'at the stop-loss');
  assert.equal(zoneOf(p, 99.4), '50% of the way to the stop-loss');
  assert.equal(radiusFor({ ...p, trailingStopPct: 0 }, 95), (RINGS.buy + RINGS.stop) / 2, 'without a trailing stop the fixed stop is used, as before');
});

test('a stop raised above the buy price: a mark on the position line, the buy-to-stop scale falls back', async () => {
  const { raisedStopRadius, radiusFor, bounds } = await import('../ui/orbit.js');
  const p = { entry: 100, stop: 95, takeProfit: 120, trailingStopPct: 0.05, highest: 110 }; // trailing 104.5 > buy
  assert.equal(raisedStopRadius(p), radiusFor(p, 104.5));
  assert.ok(raisedStopRadius(p) > RINGS.buy && raisedStopRadius(p) < RINGS.target, 'between the buy and take-profit rings');
  assert.equal(bounds(p).stop, 80, 'below the buy price the scale mirrors the take-profit, as without a stop');
  assert.equal(raisedStopRadius({ entry: 100, stop: 95 }), null, 'a stop below the buy price is the ring itself: no mark');
  const run = { entry: 100, stop: 95, takeProfit: 120, takeProfitRunPct: 0.05, runHigh: 130 };
  assert.equal(raisedStopRadius(run), radiusFor(run, 123.5), 'after the take-profit: the run level');
});

test('ETA to the stop counts to the stop the bot really uses', async () => {
  const { etaTo } = await import('../ui/orbit.js');
  const p = { entry: 100, stop: 90, takeProfit: 120, trailingStopPct: 0.05, highest: 110 }; // stop 104.5
  assert.deepEqual(etaTo(p, 106, -0.5), { target: 'stop-loss', minutes: 3 });
  assert.deepEqual(etaTo({ ...p, trailingStopPct: 0 }, 106, -0.5), { target: 'stop-loss', minutes: 32 }, 'fixed stop as before');
  assert.equal(etaTo(p, 104, -0.5), null, 'already at or below it: no ETA');
});

test('buy price ring is the small one (120) and the fees ring sits just outside it, well before the take-profit', async () => {
  const { feeRings } = await import('../ui/orbit.js');
  assert.equal(RINGS.buy, 120);
  const rings = feeRings([{ entry: 100, stop: 98, takeProfit: 104, breakEven: 100.4 }]);
  assert.ok(rings[0].r > RINGS.buy && rings[0].r < (RINGS.buy + RINGS.target) / 2, `fee ring at ${rings[0].r}`);
});

test('speed: one turn can last one candle of the longest size on the orbit; the default is one step per refresh', async () => {
  const { candleMs, candleTurn, speedMode } = await import('../ui/orbit.js');
  assert.equal(candleMs('5m'), 300_000);
  assert.equal(candleMs('4h'), 4 * 3_600_000);
  assert.equal(candleMs('1d'), 86_400_000);
  assert.equal(candleMs('bad'), null);
  assert.equal(candleMs('0m'), null);
  const symbols = [{ symbol: 'a', timeframe: '5m' }, { symbol: 'b', timeframe: '1h' }, { symbol: 'c', timeframe: '1d' }];
  assert.deepEqual(candleTurn(symbols), { ms: 86_400_000, timeframe: '1d' }, 'nothing open: every watched asset');
  assert.deepEqual(candleTurn(symbols, new Set(['a', 'b'])), { ms: 3_600_000, timeframe: '1h' }, 'the open positions only');
  assert.equal(candleTurn([{ symbol: 'x', timeframe: '?' }]), null);
  assert.equal(candleTurn([]), null);
  assert.equal(speedMode(''), 'refresh', 'the default: one step per refresh');
  assert.equal(speedMode('candles'), 'candles', 'a saved choice is kept');
  assert.equal(speedMode('custom'), 'custom');
  assert.equal(speedMode('weird'), 'refresh');
});

test('fees covered: where the position\'s break-even is drawn, by its size; none without one, past the take-profit or on the wrong side', async () => {
  const { feeRadius, radiusFor, RINGS } = await import('../ui/orbit.js');
  const near = { entry: 100, stop: 90, takeProfit: 120, breakEven: 100.2 }; // tiny fees, like oil at 0% (slippage only)
  const far = { entry: 10, stop: 9, takeProfit: 12, breakEven: 10.5 };
  assert.ok(Math.abs(feeRadius(near) - (RINGS.buy + 1.5)) < 1e-9, '1% of the way: next to the buy ring');
  assert.equal(feeRadius(far), RINGS.buy + (RINGS.target - RINGS.buy) / 4);
  assert.ok(feeRadius(far) > feeRadius(near), 'bigger fees, further out');
  assert.equal(radiusFor(near, 100.2), feeRadius(near), 'the price at its break-even is on its fees level');
  assert.equal(feeRadius({ entry: 5 }), null);
  assert.equal(feeRadius({ ...near, breakEven: 125 }), null, 'fees not covered before the take-profit');
  const short = { short: true, entry: 100, stop: 105, takeProfit: 90, breakEven: 99.8 };
  assert.ok(Math.abs(feeRadius(short) - (RINGS.buy + 3)) < 1e-9, 'a short mirrored: 2% of the way');
  assert.equal(radiusFor(short, 99.8), feeRadius(short));
  assert.equal(feeRadius({ ...short, breakEven: 100.2 }), null);
});

test('the orbit in the chart switch: only the shown asset and its position', async () => {
  const { oneAsset } = await import('../ui/orbit.js');
  const status = {
    symbols: [{ symbol: 'binance:BTC/USDT' }, { symbol: 'etoro:cfd:OIL' }],
    positions: [{ symbol: 'etoro:cfd:OIL', entry: 70 }, { symbol: 'binance:BTC/USDT', entry: 90000 }],
  };
  assert.deepEqual(oneAsset(status, 'etoro:cfd:OIL'), { symbols: [{ symbol: 'etoro:cfd:OIL' }], positions: [{ symbol: 'etoro:cfd:OIL', entry: 70 }] });
  assert.deepEqual(oneAsset({}, 'x'), { symbols: [], positions: [] });
});

test('etaLabel: the short ETA line under a planet\'s name', () => {
  assert.equal(etaLabel({ target: 'take-profit', minutes: 45 }), 'Take-profit in ~45 min');
  assert.equal(etaLabel({ target: 'stop-loss', minutes: 125 }), 'Stop in ~2 h 5 min');
  assert.equal(etaLabel({ target: 'stop-loss', minutes: 0.5 }), 'Stop in under a minute');
  assert.equal(etaLabel({ target: 'take-profit', minutes: 3 * 1440 }), 'Take-profit in ~3 days');
});

test('watched assets: the middle ring is the price when the view was shown; the live price moves out or in from it', async () => {
  const { idleRadius, maxMove, RINGS } = await import('../ui/orbit.js');
  const start = 100;
  const m = maxMove([{ price: 98 }, { price: 103 }], start);
  assert.equal(m, 0.03);
  assert.equal(idleRadius(100, start, m), RINGS.buy, 'unchanged since shown: on the middle ring');
  assert.ok(idleRadius(103, start, m) > RINGS.buy, 'higher now: outside');
  assert.ok(idleRadius(98, start, m) < RINGS.buy && idleRadius(98, start, m) > RINGS.stop, 'lower now: inside, never past the stop ring');
});

test('fees ring: bends to the buy ring on the spoke of a position without fees, a plain circle when all are alike', async () => {
  const { feeRingAt, feeSpokes, feeRingPath, feeRadius, RINGS } = await import('../ui/orbit.js');
  const withFees = { symbol: 'a', entry: 100, stopLoss: 98, takeProfit: 110, breakEven: 103 }; // 30% of the way: r = 165
  const level = feeRadius(withFees);
  assert.equal(level, RINGS.buy + 0.3 * (RINGS.target - RINGS.buy));
  const noFees = { symbol: 'b', entry: 100, stopLoss: 98, takeProfit: 110 }; // e.g. real money: no break-even known
  const angles = { a: 0, b: 0.5 };
  const spokes = feeSpokes([withFees, noFees], (id) => angles[id]);
  assert.deepEqual(spokes, [{ a: 0, r: level }, { a: 0.5, r: RINGS.buy }]);
  assert.equal(feeRingAt(spokes, 0), level, 'on the spoke with fees: its own level');
  assert.equal(feeRingAt(spokes, 0.5), RINGS.buy, 'on the spoke without fees: the buy ring');
  assert.ok(Math.abs(feeRingAt(spokes, 0.25) - (level + RINGS.buy) / 2) < 1e-9, 'halfway between: halfway');
  assert.ok(Math.abs(feeRingAt(spokes, 0.75) - (level + RINGS.buy) / 2) < 1e-9, 'the same on the way round');
  assert.ok(feeRingAt(spokes, 0.1) > feeRingAt(spokes, 0.4), 'eases down towards the spoke without fees');
  // the spokes turn with the planets
  const turned = feeSpokes([withFees, noFees], (id) => angles[id] + 0.3);
  assert.equal(feeRingAt(turned, 0.8), RINGS.buy);
  // all alike: a circle at their level; none open: the fees ring
  const same = feeSpokes([withFees, { ...withFees, symbol: 'c' }], (id) => (id === 'a' ? 0 : 0.5));
  for (const t of [0, 0.1, 0.33, 0.9]) assert.equal(feeRingAt(same, t), level);
  assert.equal(feeRingAt([{ a: 0.2, r: RINGS.buy }], 0.7), RINGS.buy);
  assert.equal(feeRingAt([], 0.3), RINGS.fees);
  const d = feeRingPath(spokes, { steps: 4 });
  assert.match(d, /^M300\.0 135\.0 L/);
  assert.match(d, /Z$/);
});
