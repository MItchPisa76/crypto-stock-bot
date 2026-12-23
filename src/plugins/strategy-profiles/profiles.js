/**
 * The strategy profiles: named sets of { strategies, strategyOptions } (the trader's strategySetup()), one of
 * them in use. The profile in use is not stored here while it is in use: the bot's settings are its truth, and
 * they are copied into it when another profile is switched on. Pure: no trader, no files (index.js wires it).
 */
export const FIRST_NAME = 'Main';
export const MAX_PROFILES = 20;
export const MAX_NAME = 40;

const EMPTY = () => ({ strategies: {}, strategyOptions: {} });
const copy = (o) => structuredClone(o);
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** A profile name as typed: trimmed, 1 to 40 characters, no control characters. Throws a plain message. */
export function cleanName(raw) {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!name) throw new Error('Give the profile a name.');
  if (name.length > MAX_NAME) throw new Error(`Keep the name to ${MAX_NAME} characters.`);
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new Error('The name has a character that is not allowed.');
  if (name === '__proto__') throw new Error('Choose another name.'); // would not be kept as a plain key
  return name;
}

/** Only the two parts a profile keeps, each an object ({} when missing or wrong). */
export function cleanSetup(setup) {
  return {
    strategies: isObject(setup?.strategies) ? copy(setup.strategies) : {},
    strategyOptions: isObject(setup?.strategyOptions) ? copy(setup.strategyOptions) : {},
  };
}

/** What a setup holds, in numbers: { assets (own strategy chosen), strategies (names chosen), defaults, ownValues }. */
export function summaryOf(setup) {
  const s = cleanSetup(setup);
  const opts = s.strategyOptions;
  return {
    assets: Object.keys(s.strategies).length,
    strategies: [...new Set(Object.values(s.strategies))].sort(),
    defaults: Object.keys(isObject(opts.defaults) ? opts.defaults : {}).length, // strategies with changed defaults
    ownValues: Object.keys(isObject(opts.assets) ? opts.assets : {}).length, // assets with their own values
  };
}

export class ProfileBook {
  constructor() {
    this.active = FIRST_NAME;
    this.profiles = { [FIRST_NAME]: { ...EMPTY(), savedAt: null } };
  }

  names() { return Object.keys(this.profiles); }

  /** The stored name matching `name` (case ignored), or null. */
  find(name) {
    const want = String(name ?? '').trim().toLowerCase();
    return this.names().find((n) => n.toLowerCase() === want) ?? null;
  }

  #need(name) {
    const found = this.find(name);
    if (!found) throw new Error(`There is no profile called "${name}".`);
    return found;
  }

  #free(name, except = null) {
    const clash = this.find(name);
    if (clash && clash !== except) throw new Error(`There is already a profile called "${clash}".`);
  }

  /** A new profile: a copy of `setup` (the one in use), or an empty one = every strategy with its defaults. */
  create(rawName, setup = null, at = Date.now()) {
    const name = cleanName(rawName);
    this.#free(name);
    if (this.names().length >= MAX_PROFILES) throw new Error(`Keep to ${MAX_PROFILES} profiles: delete one first.`);
    this.profiles[name] = { ...(setup ? cleanSetup(setup) : EMPTY()), savedAt: at };
    return name;
  }

  /** Put `setup` in profile `name`, made when missing; never the one in use (its truth is the bot's settings). */
  put(rawName, setup, at = Date.now()) {
    const found = this.find(rawName);
    if (!found) return this.create(rawName, setup, at);
    if (found === this.active) throw new Error(`The profile "${found}" is in use: switch to another profile first, so the bot's running setup is never changed from outside.`);
    this.profiles[found] = { ...cleanSetup(setup), savedAt: at };
    return found;
  }

  rename(rawName, rawTo) {
    const name = this.#need(rawName);
    const to = cleanName(rawTo);
    this.#free(to, name);
    // keep the order of the list
    this.profiles = Object.fromEntries(Object.entries(this.profiles).map(([k, v]) => [k === name ? to : k, v]));
    if (this.active === name) this.active = to;
    return to;
  }

  remove(rawName) {
    const name = this.#need(rawName);
    if (name === this.active) throw new Error('This profile is in use: switch to another one first.');
    delete this.profiles[name];
    return name;
  }

  /** The setup to put in place to switch to `name` (a copy). Throws for an unknown name. */
  setupOf(rawName) {
    return cleanSetup(this.profiles[this.#need(rawName)]);
  }

  /** After the switch worked: the old profile keeps `current` (the setup it had), `name` is in use. */
  switched(rawName, current, at = Date.now()) {
    const name = this.#need(rawName);
    this.profiles[this.active] = { ...cleanSetup(current), savedAt: at };
    this.active = name;
    return name;
  }

  /** The list for the dashboard; the profile in use is described from `current`. */
  list(current) {
    return this.names().map((name) => {
      const p = this.profiles[name];
      const active = name === this.active;
      return { name, active, savedAt: active ? null : p.savedAt ?? null, summary: summaryOf(active ? current : p) };
    });
  }

  snapshot() { return copy({ active: this.active, profiles: this.profiles }); }

  /** The saved value from the state file; anything that does not fit is left out, and one profile is always there. */
  restore(saved) {
    const profiles = {};
    for (const [raw, p] of Object.entries(isObject(saved?.profiles) ? saved.profiles : {})) {
      let name;
      try { name = cleanName(raw); } catch { continue; }
      if (Object.keys(profiles).some((n) => n.toLowerCase() === name.toLowerCase())) continue;
      if (Object.keys(profiles).length >= MAX_PROFILES) break;
      profiles[name] = { ...cleanSetup(p), savedAt: Number.isFinite(p?.savedAt) ? p.savedAt : null };
    }
    if (!Object.keys(profiles).length) profiles[FIRST_NAME] = { ...EMPTY(), savedAt: null };
    this.profiles = profiles;
    this.active = profiles[saved?.active] ? saved.active : Object.keys(profiles)[0];
  }
}
