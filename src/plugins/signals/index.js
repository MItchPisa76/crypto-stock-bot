/**
 * The signals plugin: reactions of an open position to signals. Group "strategies", so the backtester and its
 * workers load it with the strategies; there api only has addSignals (src/strategy/loadPlugins.js), so the
 * dashboard tab is added only when api.tab exists (the server's full api).
 */
import { SIGNALS } from './signals.js';

export default function register(api) {
  api.addSignals(SIGNALS);
  if (api.tab) api.tab({ id: 'signals', label: 'Signals', order: 50 });
}
