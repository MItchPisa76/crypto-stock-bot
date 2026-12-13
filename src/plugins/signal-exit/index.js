/**
 * signal-exit plugin: what a strategy's sell signal does to a paper position (sell, only once the fees are covered,
 * tighten the stop, or ignore it). The core asks it through api.exitSignal and keeps the stop rules (it only ever
 * tightens a stop); real money always sells on the signal. A position opened by hand carries its own choice
 * (signalExit, from the Open a position form); the bot's own positions use the setting.
 */
import { DEFAULTS, validate, decide } from './settings.js';

export default function register(api) {
  const current = api.setting('signalExit', { defaults: { ...DEFAULTS }, validate });
  api.exitSignal((ctx) => decide(ctx, current()));
  api.panel({ id: 'open-position-fields', label: 'Sell signal' });
}
