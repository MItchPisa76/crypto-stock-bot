/**
 * Strategy options: each strategy lists its options, so the core can check values and the dashboard can
 * draw a form. One option:
 *   { key, label, hint, type: 'int' | 'number' | 'choice' | 'bool', min, max, step, choices: [{ value, label }] }
 * Optional, for the form only: section (a folding panel, e.g. 'Position signals'), group (a box inside it, its first
 * option being the group's switch) and groupHint (the box's description).
 */
import { signalOptions } from './signals.js';

const TYPES = ['int', 'number', 'choice', 'bool'];

/** Throws a plain message when a strategy's option list is malformed (checked when it is registered). */
export function checkOptionList(id, options, defaults) {
  if (!Array.isArray(options)) throw new Error(`Strategy "${id}": options must be a list`);
  for (const o of options) {
    if (!o?.key || !o.label) throw new Error(`Strategy "${id}": every option needs a key and a label`);
    if (!TYPES.includes(o.type)) throw new Error(`Strategy "${id}": option ${o.key} has type "${o.type}", use ${TYPES.join(', ')}`);
    if (o.type === 'choice' && !(o.choices?.length)) throw new Error(`Strategy "${id}": option ${o.key} needs choices`);
    if (!(o.key in defaults)) throw new Error(`Strategy "${id}": option ${o.key} has no default value`);
  }
}

/** One value checked against its option; returns the clean value or throws a plain message. */
export function checkValue(o, value) {
  if (o.type === 'bool') {
    if (typeof value !== 'boolean') throw new Error(`${o.label}: must be on or off`);
    return value;
  }
  if (o.type === 'choice') {
    if (!o.choices.some((c) => c.value === value)) throw new Error(`${o.label}: must be one of ${o.choices.map((c) => c.value).join(', ')}`);
    return value;
  }
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${o.label}: must be a number`);
  if (o.type === 'int' && !Number.isInteger(n)) throw new Error(`${o.label}: must be a whole number`);
  if (o.min !== undefined && n < o.min) throw new Error(`${o.label}: at least ${o.min}`);
  if (o.max !== undefined && n > o.max) throw new Error(`${o.label}: at most ${o.max}`);
  return n;
}

/**
 * Check a set of values ({ key: value }) for a strategy; unknown keys are refused. Returns the clean values.
 * `def.options` plus the signal options (src/strategy/signals.js), which every strategy has.
 */
export function checkOptions(def, values = {}) {
  const own = def.options || [];
  const byKey = new Map([...signalOptions().filter((o) => !own.some((x) => x.key === o.key)), ...own].map((o) => [o.key, o]));
  const out = {};
  for (const [k, v] of Object.entries(values || {})) {
    const o = byKey.get(k);
    if (!o) throw new Error(`"${k}" is not an option of ${def.label}`);
    out[k] = checkValue(o, v);
  }
  return out;
}
