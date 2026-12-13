import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-eqh-${process.pid}.json`);

const { EquityHistory } = await import('../src/equityHistory.js');
const { default: Trader, historyFileFor } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');

const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1);

test('one point per minute with low and high; older minutes roll into hours; very old points are dropped', () => {
  let now = T0;
  const h = new EquityHistory({ minuteDays: 1, maxDays: 3, now: () => now });
  h.record(100, T0); h.record(90, T0 + 10_000); h.record(105, T0 + 20_000); h.record(101, T0 + 30_000);
  assert.deepEqual(h.minutes, [{ t: T0, v: 101, lo: 90, hi: 105 }]);
  h.record(102, T0 + MIN);
  assert.equal(h.minutes.length, 2);
  h.record(50, T0 - MIN); // clock went back: ignored
  assert.equal(h.minutes.length, 2);

  for (let t = T0 + 2 * MIN; t <= T0 + 2 * DAY; t += 10 * MIN) h.record(100 + (t - T0) / DAY, t);
  const lastT = h.minutes[h.minutes.length - 1].t;
  assert.ok(h.minutes.every(p => p.t >= lastT - DAY));
  assert.ok(h.minutes[0].t < lastT - DAY + MIN);
  assert.equal(h.hours[0].t, T0);
  assert.equal(h.hours[0].lo, 90);
  assert.equal(h.hours[0].hi, 105);

  now = T0 + 5 * DAY;
  h.record(200, now);
  assert.ok(h.hours.every(p => p.t >= now - 3 * DAY), 'older than maxDays dropped');
  assert.equal(h.bounds().last, now);
});

test('range: only the asked window (plus one point each side), thinned to the asked size with low/high kept', () => {
  const h = new EquityHistory({ now: () => T0 + DAY });
  for (let i = 0; i < 1440; i++) h.record(1000 + (i === 700 ? -300 : i === 800 ? 400 : 0) + i / 10, T0 + i * MIN);
  const win = h.range(T0 + 100 * MIN, T0 + 200 * MIN, 1000);
  assert.equal(win.length, 103);
  assert.equal(win[0].t, T0 + 99 * MIN);
  const thin = h.range(-Infinity, Infinity, 100);
  assert.ok(thin.length <= 102, `got ${thin.length}`);
  assert.equal(Math.min(...thin.map(p => p.lo)), 700 + 70); // the dip survives thinning
  assert.equal(Math.max(...thin.map(p => p.hi)), 1400 + 80);
  assert.equal(thin[thin.length - 1].v, h.minutes[h.minutes.length - 1].v);
});

test('saved to its own file at most once a minute, loaded back, imports the old short history', () => {
  const file = path.join(os.tmpdir(), `eqh-${process.pid}.json`);
  let now = T0;
  const h = new EquityHistory({ file, now: () => now });
  h.importPoints([{ time: T0 - 5 * MIN, equity: 10_000 }, { time: T0 - MIN, equity: 10_050 }]);
  assert.equal(h.minutes.length, 2);
  h.saveIfDue();
  assert.ok(fs.existsSync(file));
  h.record(10_100, T0 + 1000);
  now += 30_000; h.saveIfDue();
  assert.equal(new EquityHistory({ file }).minutes.length, 2, 'not written again within a minute');
  now += 31_000; h.saveIfDue();
  const back = new EquityHistory({ file });
  assert.equal(back.minutes.length, 3);
  back.importPoints([{ time: T0, equity: 1 }]); // only into an empty history
  assert.equal(back.minutes.length, 3);
  const copy = back.backup();
  assert.ok(copy && fs.existsSync(copy));
  fs.unlinkSync(copy); fs.unlinkSync(file);
});

test('trader records every price update and saves the history next to the state file', async (ctx) => {
  const stateFile = path.join(os.tmpdir(), `state-eqh-${process.pid}.json`);
  assert.equal(historyFileFor(stateFile), stateFile.replace('.json', '.history.json'));
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true, persist: true, stateFile });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  try {
    const id = 'binance:BTC/USDT';
    t.handleTick(id, t.state[id].lastPrice * 1.01);
    assert.ok(t.history.minutes.length >= 1);
    assert.equal(t.getStatus(id).historyBounds.count, t.history.minutes.length);
  } finally {
    t.shutdown();
  }
  assert.ok(fs.existsSync(historyFileFor(stateFile)));
  for (const f of [stateFile, historyFileFor(stateFile)]) fs.rmSync(f, { force: true });
});
