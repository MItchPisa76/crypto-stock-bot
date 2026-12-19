// The 31 December prices: the last daily candle that starts on that day or in the 10 days before; kept in a file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PriceBook } from '../prices.js';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-19T12:00:00Z');
const asset = { id: 'alpaca:AAPL' };
const candle = (day, close, hour = 5) => ({ timestamp: Date.parse(`${day}T0${hour}:00:00Z`), close });

test('the close of the day\'s candle, also when the platform stamps it later that morning', async () => {
  const asked = [];
  const book = new PriceBook({ file: null, now: () => NOW, fetchCandles: async (a, tf, opts) => { asked.push({ tf, ...opts }); return [candle('2025-12-30', 10), candle('2025-12-31', 11), candle('2026-01-01', 12, 0)]; } });
  assert.deepEqual(book.lookup('alpaca:AAPL', '2025-12-31'), { price: null, why: 'not downloaded yet' });
  await book.update([{ id: 'alpaca:AAPL', day: '2025-12-31' }], () => asset);
  assert.deepEqual(book.lookup('alpaca:AAPL', '2025-12-31'), { price: 11, day: '2025-12-31' });
  assert.equal(asked[0].tf, '1d');
  assert.equal(asked[0].since, Date.parse('2026-01-01T00:00:00Z') - 11 * DAY);
});

test('a market closed on 31 December: the last day before it; none in 10 days = a reason, tried again later', async () => {
  let candles = [candle('2025-12-29', 9)];
  let now = NOW;
  const book = new PriceBook({ file: null, now: () => now, fetchCandles: async () => candles });
  await book.update([{ id: 'a', day: '2025-12-31' }], () => asset);
  assert.deepEqual(book.lookup('a', '2025-12-31'), { price: 9, day: '2025-12-29' });
  candles = [];
  await book.update([{ id: 'b', day: '2025-12-31' }], () => asset);
  assert.match(book.lookup('b', '2025-12-31').why, /no daily candle/);
  candles = [candle('2025-12-31', 5)];
  await book.update([{ id: 'b', day: '2025-12-31' }], () => asset);
  assert.equal(book.lookup('b', '2025-12-31').price, null, 'not again within 10 minutes');
  now += 11 * 60_000;
  await book.update([{ id: 'b', day: '2025-12-31' }], () => asset);
  assert.equal(book.lookup('b', '2025-12-31').price, 5);
});

test('a day not ended, an asset gone, a failed download: reasons, never a price', async () => {
  const book = new PriceBook({ file: null, now: () => NOW, fetchCandles: async () => { throw new Error('offline'); } });
  assert.match(book.lookup('a', '2026-12-31').why, /not ended/);
  await book.update([{ id: 'gone', day: '2025-12-31' }], () => null);
  assert.match(book.lookup('gone', '2025-12-31').why, /no longer in the list/);
  const r = await book.update([{ id: 'a', day: '2025-12-31' }], () => asset);
  assert.equal(r.error, 'offline');
  assert.match(book.lookup('a', '2025-12-31').why, /download failed: offline/);
});

test('found prices are kept in the file and read back', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tax-prices-')), 'p.json');
  const book = new PriceBook({ file, now: () => NOW, fetchCandles: async () => [candle('2025-12-31', 11)] });
  await book.update([{ id: 'a', day: '2025-12-31' }], () => asset);
  const again = new PriceBook({ file, now: () => NOW, fetchCandles: async () => { throw new Error('not asked'); } });
  assert.equal(again.lookup('a', '2025-12-31').price, 11);
});
