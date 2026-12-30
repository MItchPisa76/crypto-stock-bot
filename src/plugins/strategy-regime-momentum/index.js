import { EMA, RSI } from 'technicalindicators';
import { lastOf } from '../../strategy/tools.js';
import { regimeMomentumSignal, DEFAULTS } from './regime-momentum.js';

/** What people can change on the Strategies tab. */
export const OPTIONS = [
  { key: 'rmErPeriod', label: 'Regime period', type: 'int', min: 5, max: 100, hint: 'Candles for the efficiency ratio (net move / path). Higher = smoother regime.' },
  { key: 'rmMinEr', label: 'Min efficiency (chop filter)', type: 'number', min: 0, max: 0.8, step: 0.02, hint: 'No new trades below this. 0 = off. 0.28+ is selective; higher = only very clean trends.' },
  { key: 'rmTrend', label: 'Trend average', type: 'int', min: 15, max: 300, hint: 'Slow EMA that defines the trend direction and exit line.' },
  { key: 'rmSlope', label: 'Trend slope over', type: 'int', min: 2, max: 50, hint: 'Slow EMA must be higher (or lower) than this many candles ago.' },
  { key: 'rmBand', label: 'Distance from trend (%)', type: 'number', min: 0, max: 5, step: 0.05, hint: 'Close must sit this far past the slow EMA; 0 = any distance.' },
  { key: 'rmFast', label: 'Fast average', type: 'int', min: 3, max: 80, hint: 'Fast EMA; the pullback is finished when the close is back past it.' },
  { key: 'rmRsi', label: 'RSI period', type: 'int', min: 3, max: 30, hint: 'RSI used to detect the pullback dip.' },
  { key: 'rmDip', label: 'Pullback RSI', type: 'number', min: 15, max: 50, step: 1, hint: 'Uptrend: RSI went under this. Downtrend: over 100 − this.' },
  { key: 'rmLookback', label: 'Pullback at most', type: 'int', min: 2, max: 30, hint: 'Candles ago the dip must have occurred.' },
  { key: 'rmMomPeriod', label: 'Momentum period', type: 'int', min: 0, max: 50, hint: 'Rate-of-change lookback in %; 0 = ignore momentum.' },
  { key: 'rmMinMom', label: 'Min momentum (%)', type: 'number', min: 0, max: 10, step: 0.1, hint: 'Minimum % move over momentum period in the trade direction; 0 = off.' },
  { key: 'rmExitBuffer', label: 'Exit buffer (%)', type: 'number', min: 0, max: 2, step: 0.05, hint: 'Close must fall this far under the slow EMA before a single candle counts as a hard trend break. Two closes under still exit.' },
];

export const STRATEGY = {
  order: 3,
  label: 'Regime momentum',
  description: 'Trades only in clear trending regimes (efficiency ratio). Buys after a controlled pullback while the trend is intact; exits when the regime weakens hard or the trend is clearly broken (two closes under the slow EMA). Selective and mirrored for shorts.',
  defaults: DEFAULTS,
  options: OPTIONS,
  signal: regimeMomentumSignal,
  warmup: (p) => Math.max(
    p.rmTrend + p.rmSlope + 1,
    p.rmErPeriod + 1,
    p.rmFast + 1,
    p.rmRsi + p.rmLookback,
    p.rmMomPeriod > 0 ? p.rmMomPeriod + 1 : 0,
  ),
  lines: (closes, p) => ({
    smaFast: lastOf(EMA, p.rmFast, closes),
    smaSlow: lastOf(EMA, p.rmTrend, closes),
    rsi: lastOf(RSI, p.rmRsi, closes),
  }),
  lineLabels: (p) => [`EMA ${p.rmFast}`, `EMA ${p.rmTrend} trend`],
};

// Only api.addStrategy here: the backtester loads strategy plugins without the rest of the plugin API.
export default function register(api) {
  api.addStrategy('regime-momentum', STRATEGY);
}
