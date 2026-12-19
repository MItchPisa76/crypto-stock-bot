// LIVE_CFD (since 2.10.0): real CFDs and real shorts stay off unless the .env file switches them on.
import test from 'node:test';
import assert from 'node:assert/strict';

test('LIVE_CFD is off by default, on with true, off again with false', async () => {
  delete process.env.LIVE_CFD;
  const off = await import('../src/config.js?live-cfd-off');
  assert.equal(off.default.live.cfd, false);
  process.env.LIVE_CFD = 'true';
  const on = await import('../src/config.js?live-cfd-on');
  assert.equal(on.default.live.cfd, true);
  process.env.LIVE_CFD = 'false';
  const other = await import('../src/config.js?live-cfd-other');
  assert.equal(other.default.live.cfd, false);
  delete process.env.LIVE_CFD;
});
