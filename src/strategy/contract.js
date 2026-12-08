/**
 * The rules every strategy must follow, as one function the strategy plugins' tests call
 * (checkStrategyContract(id, STRATEGY)). Throws a plain message at the first broken rule.
 */
import { checkOptionList, checkValue } from './options.js';

const SIGNALS = ['buy', 'sell', 'hold'];

/** Made-up closes: a seeded random walk with trends, so every strategy gets a chance to buy and sell. */
export function sampleCloses(n = 1500, seed = 1) {
  let s = seed;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const out = [100];
  for (let i = 1; i < n; i++) out.push(Math.max(1, out[i - 1] * (1 + (rand() - 0.5) * 0.03 + Math.sin(i / 90) * 0.002)));
  return out;
}

export function checkStrategyContract(id, def) {
  const fail = (m) => { throw new Error(`Strategy "${id}": ${m}`); };
  for (const k of ['label', 'description']) if (typeof def[k] !== 'string' || !def[k]) fail(`needs a ${k} text`);
  for (const k of ['signal', 'warmup', 'lines', 'lineLabels']) if (typeof def[k] !== 'function') fail(`${k} must be a function`);
  checkOptionList(id, def.options, def.defaults);
  for (const k of Object.keys(def.defaults)) if (!def.options.some((o) => o.key === k)) fail(`default ${k} has no option, so nobody can change it`);
  for (const o of def.options) checkValue(o, def.defaults[o.key]); // the defaults pass their own checks

  const p = { ...def.defaults };
  const warm = def.warmup(p);
  if (!Number.isInteger(warm) || warm < 1) fail(`warmup must be a whole number of candles, got ${warm}`);

  const closes = sampleCloses();
  const copy = closes.slice();
  const seen = new Set();
  for (let i = 1; i <= closes.length; i += 7) {
    const slice = closes.slice(0, i);
    for (const inPosition of [false, true]) {
      const s = def.signal(slice, p, { inPosition });
      if (!SIGNALS.includes(s)) fail(`signal must be buy, sell or hold, got ${s}`);
      if (def.signal(slice, p, { inPosition }) !== s) fail('the same closes must give the same signal');
      seen.add(s);
    }
  }
  if (closes.some((c, i) => c !== copy[i])) fail('signal must not change the closes it is given');
  const lines = def.lines(closes, p);
  for (const k of ['smaFast', 'smaSlow', 'rsi']) if (!(k in lines)) fail(`lines must return ${k} (a number or null)`);
  if (!Array.isArray(def.lineLabels(p))) fail('lineLabels must return a list');
  return { signals: [...seen] };
}
