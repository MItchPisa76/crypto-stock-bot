/**
 * The signals plugin: reactions of an open position to signals. Group "strategies", so the backtester and its
 * workers load it with the strategies; there api only has addSignals (src/strategy/loadPlugins.js), so the
 * dashboard tab and the fold-down under each asset's strategy (place 'strategy-fold') are added only when the
 * server's full api is there.
 */
import { SIGNALS } from './signals.js';

export default function register(api) {
  api.addSignals(SIGNALS);
  if (api.tab) api.tab({ id: 'signals', label: 'Signals', order: 50 });
  if (api.panel) api.panel({ id: 'strategy-fold', label: 'Signals' });
}
