/**
 * Position signals: what happens to an open position when the strategy says sell (or buy again) while it is
 * held, or when a watch fires at a candle close (the trend turns, a sharp drop...). The rules are a plugin
 * (src/plugins/signals, registered with api.addSignals); the core only asks and carries out the answer, the same
 * way in the live bot (paper and real money, src/trader.js) and the backtester (src/backtest/engine.js).
 *
 * Without the plugin a sell signal sells and nothing else happens (the behaviour before signals existed).
 *
 * A signal set is { options, defaults, decide(ctx), checkOwn(values) }:
 *   options / defaults  added to every strategy's options (src/strategy/registry.js optionsOf / defaultsOf), so
 *                       each strategy has its own default reaction per signal, per asset too, and backtests use them
 *   decide(ctx)         ctx = { event: 'sell' | 'buy' | 'candle', position, price, closes, tfMs, breakEven, params, own, now }
 *                       returns { action: 'sell' | 'hold' | 'stop', stop, reason, signal } or null (nothing to do)
 *   checkOwn(values)    a position's own reactions ({ key: value }): the clean values, or throws a plain message
 *
 * Safety stays here: an answer can only sell, keep, or move the stop closer to the price (the executor and the
 * live desk refuse anything else). The stop-loss, take-profit, trailing stop and real-money caps always stay.
 */

let current = null; // the registered signal set (one: the signals plugin)

/** Add the signal set (from plugin `plugin`). Registering the same set again does nothing (the bot loads plugins twice). */
export function registerSignals(def, plugin = null) {
  if (current?.def === def) return;
  for (const k of ['options', 'defaults', 'decide', 'checkOwn']) if (!def?.[k]) throw new Error(`signals${plugin ? ` from ${plugin}` : ''} need ${k}`);
  if (current) throw new Error(`signals are already added by ${current.plugin}`);
  current = { def, plugin };
}

/** For tests: forget the registered set. */
export function clearSignals() { current = null; }

export const hasSignals = () => current !== null;
export const signalOptions = () => current?.def.options || [];
export const signalDefaults = () => current?.def.defaults || {};

/**
 * The answer for one event. Without a signal set: 'sell' sells, the rest does nothing.
 * A rule that throws: the same as without the set, with `note` saying why.
 */
export function reactToSignal(ctx) {
  const plain = ctx.event === 'sell' ? { action: 'sell' } : null;
  if (!current) return plain;
  try {
    return current.def.decide(ctx) ?? (ctx.event === 'sell' ? { action: 'sell' } : null);
  } catch (err) {
    return plain && { ...plain, note: `signals failed (${err.message})` };
  }
}

/** A position's own reactions, checked: {} without a signal set (nothing to keep). */
export function checkOwnSignals(values) {
  const v = values && typeof values === 'object' ? values : {};
  if (!current) {
    if (Object.keys(v).length) throw new Error('Switch on the signals plugin to give a position its own reactions');
    return {};
  }
  return current.def.checkOwn(v);
}

/** A position's own reactions as saved: `signals`, plus the older `signalExit` field (positions saved before). */
export const ownSignalsOf = (pos) => ({ ...(pos?.signalExit ? { signalExit: pos.signalExit } : {}), ...(pos?.signals || {}) });

const OFF_VALUES = new Set(['off', 'ignore']);
const valueText = (o, v) => (o.type === 'bool' ? (v ? 'on' : 'off') : o.type === 'choice' ? o.choices?.find((c) => c.value === v)?.label ?? String(v) : String(v));

/**
 * The position signals a run used with these strategy values, in words (display only: the comparison shows them
 * so it is clear each strategy ran with its own signal settings): [{ signal, text }], one per signal that is
 * switched on, e.g. { signal: 'Sharp drop', text: 'On a sharp drop: Sell, Drop of 0.5, Drop: within 60' }.
 * The first option of a signal's group is its switch; 'off' / 'ignore' = left out. [] without a signal set.
 */
export function signalSettings(values = {}) {
  const groups = new Map();
  for (const o of signalOptions()) if (o.group) (groups.get(o.group) || groups.set(o.group, []).get(o.group)).push(o);
  const all = { ...signalDefaults(), ...values };
  const out = [];
  for (const [signal, opts] of groups) {
    if (OFF_VALUES.has(all[opts[0].key])) continue;
    out.push({ signal, text: opts.map((o) => (o.type === 'choice' || o.type === 'bool' ? `${o.label}: ${valueText(o, all[o.key])}` : `${o.label} ${valueText(o, all[o.key])}`)).join(', ') });
  }
  return out;
}
