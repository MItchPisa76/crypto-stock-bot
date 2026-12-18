import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryOf, rateFor, CATEGORIES, SOURCES, OPEN_POINTS, DEFAULT_RATES } from '../rules.js';

test('category from the asset type, a setting wins', () => {
  assert.equal(categoryOf({ id: 'binance:BTC/USDT', symbol: 'BTC/USDT', type: 'crypto' }), 'crypto');
  assert.equal(categoryOf({ id: 'kraken:EURC/USD', symbol: 'EURC/USD', type: 'crypto' }), 'emt');
  assert.equal(categoryOf({ id: 'etoro:cfd:SPX500', type: 'cfd' }), 'cfd');
  assert.equal(categoryOf({ id: 'oanda:EUR_USD', type: 'forex' }), 'forex');
  assert.equal(categoryOf({ id: 'alpaca:AAPL', type: 'stock' }), 'stock');
  assert.equal(categoryOf({ id: 'alpaca:SPY', type: 'stock' }, { 'alpaca:SPY': 'etf' }), 'etf');
  assert.equal(categoryOf({ id: 'alpaca:SPY', type: 'stock' }, { 'alpaca:SPY': 'nonsense' }), 'stock');
});

test('rates by year: crypto 26% up to 2025, 33% from 2026, none before 2023', () => {
  assert.equal(rateFor('crypto', 2024), 26);
  assert.equal(rateFor('crypto', 2025), 26);
  assert.equal(rateFor('crypto', 2026), 33);
  assert.equal(rateFor('crypto', 2030), 33);
  assert.equal(rateFor('crypto', 2022), null);
  assert.equal(rateFor('diversi', 2026), 26);
  assert.equal(rateFor('capitale', 2026), 26);
  assert.equal(rateFor('emt', 2026), 26);
  assert.equal(rateFor('crypto', 2027, { ...DEFAULT_RATES, crypto: { 2026: 33, 2027: 30 } }), 30);
});

test('every category and open point names a source that exists', () => {
  for (const c of Object.values(CATEGORIES)) assert.ok(SOURCES[c.source], c.label);
  for (const p of OPEN_POINTS) assert.ok(SOURCES[p.source], p.id);
  for (const s of Object.values(SOURCES)) assert.match(s.url, /^https:\/\//);
});
