/**
 * The signals plugin: reactions of an open position to signals. Group "strategies", so the backtester and its
 * workers load it with the strategies; register may only call api.addSignals (src/strategy/signals.js).
 */
import { SIGNALS } from './signals.js';

export default function register(api) {
  api.addSignals(SIGNALS);
}
