// Which settings (Configuration service) belong to which Connections row, and which services have no row yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serviceForConnection, servicesWithoutRow, keysRecap, NOT_CONNECTIONS } from '../client/src/connectionSettings.js';

const f = (env, set, required = false) => ({ env, set, required });
const SERVICES = [
  { id: 'crypto:binance', group: 'crypto', platform: { venue: 'binance' }, fields: [f('BINANCE_API_KEY', false)] },
  { id: 'crypto:kraken', group: 'crypto', platform: { venue: 'kraken' }, fields: [f('KRAKEN_API_KEY', true)] },
  { id: 'alpaca', platform: { venue: 'alpaca' }, fields: [f('ALPACA_API_KEY', true, true), f('ALPACA_SECRET_KEY', true, true)] },
  { id: 'etoro', platform: { venue: 'etoro' }, fields: [f('ETORO_API_KEY', true, true), f('ETORO_USER_KEY', false, true)] },
  { id: 'email', fields: [f('SMTP_USER', false, true)] },
  { id: 'telegram', fields: [f('TELEGRAM_BOT_TOKEN', true, true), f('TELEGRAM_CHAT_ID', false)] },
  { id: 'anthropic', fields: [f('ANTHROPIC_API_KEY', false, true)] },
  { id: 'dashboard', fields: [f('DASHBOARD_TOKEN', false)] },
];

test('each connection row finds its service: market and real-money rows by platform, alerts by id', () => {
  assert.equal(serviceForConnection('market:binance', SERVICES).id, 'crypto:binance');
  assert.equal(serviceForConnection('live:binance', SERVICES).id, 'crypto:binance');
  assert.equal(serviceForConnection('market:alpaca', SERVICES).id, 'alpaca');
  assert.equal(serviceForConnection('market:etoro', SERVICES).id, 'etoro');
  assert.equal(serviceForConnection('alerts:telegram', SERVICES).id, 'telegram');
  assert.equal(serviceForConnection('alerts:email', SERVICES).id, 'email');
  assert.equal(serviceForConnection('market:oanda', SERVICES), null, 'no service: no Settings button');
  assert.equal(serviceForConnection('weird', SERVICES), null);
  // a platform given as a plain name (before the server adds the switch) still matches
  assert.equal(serviceForConnection('market:ibkr', [{ id: 'ibkr', platform: 'ibkr', fields: [] }]).id, 'ibkr');
});

test('services without a row: everything not used now, never the dashboard password', () => {
  const rows = [{ id: 'market:binance' }, { id: 'live:binance' }, { id: 'market:etoro' }, { id: 'alerts:telegram' }];
  assert.deepEqual(servicesWithoutRow(SERVICES, rows).map((s) => s.id), ['crypto:kraken', 'alpaca', 'email', 'anthropic']);
  assert.ok(NOT_CONNECTIONS.includes('dashboard'));
  assert.deepEqual(servicesWithoutRow([], rows), [], 'settings not loaded yet: nothing listed');
});

test('keys recap: set, partly set, required ones missing, not set up', () => {
  assert.equal(keysRecap(SERVICES[2]), 'Keys set');
  assert.equal(keysRecap(SERVICES[3]), '1 of 2 set, required ones missing');
  assert.equal(keysRecap(SERVICES[6]), 'Not set up');
  assert.equal(keysRecap(SERVICES[5]), '1 of 2 set');
  assert.equal(keysRecap({ fields: [] }), null);
});
