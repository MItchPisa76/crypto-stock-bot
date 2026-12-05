import test from 'node:test';
import assert from 'node:assert/strict';
import { regulatorySellFee } from '../src/fees.js';
import { parseAsset, getAssetParams } from '../src/assets.js';
import PaperExecutor from '../src/executor/paper.js';

const RATES = { secPct: 0.0000206, tafPerShare: 0.000195, tafMax: 9.79 };

test('regulatory sell fee: SEC on value, FINRA per share, rounded up to the cent', () => {
  // 100 shares at $200: SEC 20000 * 0.0000206 = 0.412 -> 0.42; TAF 100 * 0.000195 = 0.0195 -> 0.02
  assert.equal(regulatorySellFee(100, 200, RATES), 0.44);
  // tiny trade: one-cent minimum on each
  assert.equal(regulatorySellFee(1, 10, RATES), 0.02);
  // FINRA cap
  const big = regulatorySellFee(1_000_000, 1, RATES);
  assert.equal(big, 20.6 + 9.79);
  assert.equal(regulatorySellFee(0, 100, RATES), 0);
  assert.equal(regulatorySellFee(10, 100, { secPct: 0, tafPerShare: 0 }), 0);
});

test('stocks carry sell fees, crypto does not', () => {
  const s = getAssetParams(parseAsset('alpaca:AAPL'));
  assert.ok(s.risk.sellFees.secPct > 0 && s.risk.sellFees.tafPerShare > 0);
  assert.equal(getAssetParams(parseAsset('kraken:ETH/USD')).risk.sellFees, null);
});

test('paper executor charges regulatory fees on the sell only', () => {
  const ex = new PaperExecutor(100_000, { feePct: 0, slippagePct: 0 });
  ex.open('alpaca:AAPL', 200, { qty: 100, feePct: 0, sellFees: RATES });
  assert.equal(ex.cash, 100_000 - 20_000);
  const t = ex.close('alpaca:AAPL', 200, 'signal');
  assert.equal(t.fee, 0.44);
  assert.ok(Math.abs(t.pnl + 0.44) < 1e-9);
  assert.ok(Math.abs(ex.cash - (100_000 - 0.44)) < 1e-9);
});
