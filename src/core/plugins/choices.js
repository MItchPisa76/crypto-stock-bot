/**
 * The Plugins tab: every plugin found, whether it is loaded now, and what the next start will do; and
 * the on/off switch, saved in plugins.json. A change applies at the next start (a plugin is imported
 * only at start-up). PLUGINS_ENABLED / PLUGINS_DISABLED in .env still win over plugins.json.
 */
import fs from 'node:fs';
import { CHOICES_FILE, PLUGINS_DIR, discoverPlugins, planPlugins, readChoices } from './loader.js';

const list = (text) => String(text || '').split(',').map(s => s.trim()).filter(Boolean);

/** What .env says about a plugin: 'enabled', 'disabled' or null (same order as readChoices: disabled wins). */
function envChoice(name, env) {
  if (list(env.PLUGINS_DISABLED).includes(name)) return 'disabled';
  if (list(env.PLUGINS_ENABLED).includes(name)) return 'enabled';
  return null;
}

/** The choices saved in plugins.json only (no .env): { name: true|false }. A broken file reads as empty. */
function savedChoices(file) {
  return readChoices({ file, env: {} });
}

/**
 * Every plugin found, for the Plugins tab:
 * [{ name, version, description, needs, enabledByDefault, group, loaded, saved, env, next, nextReason }]
 *   loaded      running now
 *   saved       true | false from plugins.json, or null (the plugin's default)
 *   env         'enabled' | 'disabled' | null: PLUGINS_ENABLED / PLUGINS_DISABLED, which win over plugins.json
 *   next        on after the next start; nextReason says why not ('disabled', 'needs x')
 */
export function pluginList({ loaded = [], dir = PLUGINS_DIR, file = CHOICES_FILE, env = process.env } = {}) {
  const found = discoverPlugins(dir);
  const saved = savedChoices(file);
  const { on, off } = planPlugins(found, readChoices({ file, env }));
  const onNames = new Set(on.map(p => p.name));
  return found.map(p => ({
    name: p.name,
    version: p.version,
    description: p.description,
    needs: p.needs,
    enabledByDefault: p.enabledByDefault,
    group: p.group,
    ...(p.currency ? { currency: p.currency } : {}), // off = that currency is off in the whole bot (src/currencies.js)
    loaded: loaded.includes(p.name),
    saved: typeof saved[p.name] === 'boolean' ? saved[p.name] : null,
    env: envChoice(p.name, env),
    next: onNames.has(p.name),
    nextReason: onNames.has(p.name) ? null : (off.find(o => o.name === p.name)?.reason || 'disabled'),
  }));
}

/**
 * Switch a plugin on or off in plugins.json (the other entries are kept). Throws with a plain message
 * for an unknown name or a non-boolean. Returns the plugin's row of pluginList after the change.
 */
export function saveChoice(name, enabled, { loaded = [], dir = PLUGINS_DIR, file = CHOICES_FILE, env = process.env } = {}) {
  if (typeof enabled !== 'boolean') throw new Error('"enabled" must be true or false');
  if (!discoverPlugins(dir).some(p => p.name === name)) throw new Error(`There is no plugin called "${name}"`);
  let current = {};
  if (fs.existsSync(file)) {
    try { current = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { current = {}; } // a broken file is replaced
    if (typeof current !== 'object' || Array.isArray(current)) current = {};
  }
  current[name] = enabled;
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(current, null, 2)}\n`);
  fs.renameSync(tmp, file); // never a half-written file
  return pluginList({ loaded, dir, file, env }).find(p => p.name === name);
}
