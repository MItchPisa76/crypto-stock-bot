// The ECB Data Portal: the address asked and the reader of its CSV answer (fixture in the portal's column
// layout, checked against a real ECB answer on 2026-12-19; rates made up). The table keeps euro per unit = 1 / the ECB's units per euro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ecbUrl, parseEcbCsv, fetchEcbRates } from '../ecb.js';

const CSV = fs.readFileSync(new URL('./fixtures/ecb-usd-gbp.csv', import.meta.url), 'utf8');

test('the address: daily reference rates against the euro, currencies joined with +', () => {
  assert.equal(ecbUrl(['USD', 'GBP', 'USD', 'EUR'], '2026-03-20', '2026-04-07'),
    'https://data-api.ecb.europa.eu/service/data/EXR/D.GBP+USD.EUR.SP00.A?format=csvdata&startPeriod=2026-03-20&endPeriod=2026-04-07');
  assert.throws(() => ecbUrl(['EUR', 'usd; x'], '2026-01-01', '2026-01-02'), /no currency/);
});

test('the CSV: columns by name, quoted fields with commas, euro per unit', () => {
  const r = parseEcbCsv(CSV);
  assert.deepEqual(Object.keys(r).sort(), ['GBP', 'USD']);
  assert.equal(r.USD['2026-03-27'], 0.8); // 1.25 $ per euro = 0.8 € per dollar
  assert.equal(r.GBP['2026-03-27'], 1.25);
  assert.equal(Object.keys(r.USD).length, 4);
});

test('the CSV: other column order, rows that are not a rate skipped, an unknown layout refused', () => {
  const r = parseEcbCsv('TIME_PERIOD,OBS_VALUE,CURRENCY,CURRENCY_DENOM\r\n2026-01-05,2,USD,EUR\r\n2026-01-06,,USD,EUR\r\n2026-01-07,NaN,USD,EUR\r\n2026-01-08,4,USD,USD\r\n');
  assert.deepEqual(r, { USD: { '2026-01-05': 0.5 } });
  assert.deepEqual(parseEcbCsv(''), {});
  assert.throws(() => parseEcbCsv('<html>Service unavailable</html>'), /no CURRENCY, TIME_PERIOD and OBS_VALUE/);
});

test('the download: 404 = no rates in the range, other errors thrown', async () => {
  const answer = (status, body = '') => async () => ({ status, ok: status === 200, statusText: 'x', text: async () => body });
  assert.deepEqual((await fetchEcbRates({ ccys: ['USD'], from: '2026-01-03', to: '2026-01-04', fetch: answer(404) })).rates, {});
  assert.equal((await fetchEcbRates({ ccys: ['USD'], from: '2026-03-27', to: '2026-04-07', fetch: answer(200, CSV) })).rates.USD['2026-04-07'], 0.625);
  await assert.rejects(fetchEcbRates({ ccys: ['USD'], from: '2026-01-03', to: '2026-01-04', fetch: answer(500) }), /ECB answered 500/);
});
