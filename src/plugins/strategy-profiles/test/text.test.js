// The dashboard words of the strategy-profiles plugin (ui/text.js) and its ui/index.jsx parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recap, summaryText, strategyLabel, switchQuestion } from '../ui/text.js';

test('recap: the profile in use, with the count when there are more', () => {
  assert.equal(recap({ status: { strategyProfiles: { active: 'Main', names: ['Main'] } } }), 'In use: Main');
  assert.equal(recap({ status: { strategyProfiles: { active: 'Fast', names: ['Main', 'Fast'] } } }), 'In use: Fast (2 profiles)');
  assert.equal(recap({ status: {} }), null, 'plugin off');
});

test('summary in words, strategy labels from the status', () => {
  const status = { symbols: [{ symbol: 'a', strategy: { name: 'dip', label: 'Buy the dip' } }] };
  assert.equal(strategyLabel('dip', status), 'Buy the dip');
  assert.equal(strategyLabel('other', status), 'other');
  assert.equal(summaryText({ assets: 0, strategies: [], defaults: 0, ownValues: 0 }), 'Every asset on its configured strategy, with the defaults');
  assert.equal(
    summaryText({ assets: 2, strategies: ['dip'], defaults: 1, ownValues: 3 }, status),
    '2 assets with a chosen strategy (Buy the dip), changed defaults for 1 strategy, own values on 3 assets',
  );
  assert.match(switchQuestion('Fast'), /"Fast".*open positions/);
});

test('its ui/index.jsx brings the top-bar picker, the Settings dialog and the recap', () => {
  const ui = fs.readFileSync(new URL('../ui/index.jsx', import.meta.url), 'utf8');
  assert.match(ui, /export default \{ settings: ProfilesSettings, recap, panels: \{ 'top-bar': ProfileSwitch \} \}/);
});
