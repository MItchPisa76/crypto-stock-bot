// The ECB reader lives in the core (src/brokers/ecb.js) so several plugins can use it; tax-italy keeps its old
// import path as a re-export of the same functions. (The reader itself is tested in tax-italy's ecb.test.js.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/brokers/ecb.js';
import * as tax from '../src/plugins/tax-italy/ecb.js';

test('tax-italy\'s ecb.js gives the very same functions as the core reader', () => {
  for (const name of ['ECB_HOST', 'ecbUrl', 'parseEcbCsv', 'fetchEcbRates']) assert.equal(tax[name], core[name], name);
});

test('the core reader refuses no currency and keeps euro per unit', () => {
  assert.throws(() => core.ecbUrl(['EUR'], '2026-01-01', '2026-01-02'), /no currency/);
  const csv = 'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE\nEXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-18,1.25\n';
  const table = core.parseEcbCsv(csv);
  assert.equal(table.USD['2026-12-18'], 0.8);
});
