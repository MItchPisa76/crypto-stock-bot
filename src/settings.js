import config from './config.js';
import { STRATEGY_NAMES } from './strategy/index.js';
import { snapshotStrategyOptions, restoreStrategyOptions } from './strategy/userOptions.js';
import { normalizeRules, rulesFor, RULE_NAMES } from './calendar/rules.js';

const BEHAVIORS = ['auto', 'approve', 'signals'];
const EMAIL_EVENTS = ['signal', 'approval', 'trade'];
const REFRESH_OPTIONS = [1, 2, 5, 15, 30, 60];
// Candle sizes offered per asset type (an exchange may still refuse one, e.g. Coinbase has no 4h)
const TIMEFRAME_OPTIONS = {
  crypto: ['1m', '5m', '15m', '30m', '1h', '4h', '1d'],
  stock: ['1m', '5m', '15m', '30m', '1h', '1d'],
  forex: ['1m', '5m', '15m', '30m', '1h', '4h', '1d'],
};
const REFRESH_MIN = 1;
const REFRESH_MAX = 300;

// Risk values that can be tuned while the bot runs, with allowed ranges.
const RISK_LIMITS = {
  stopLossPct: [0.002, 0.5],
  takeProfitPct: [0, 2],
  trailingStopPct: [0, 0.5],
  takeProfitRunPct: [0, 0.2],
  riskPerTradePct: [0.0005, 0.05],
  maxPositionPct: [0.01, 1],
  maxOpenPositions: [1, 50],
  maxDailyLossPct: [0, 0.5],
  maxDrawdownPct: [0, 0.9],
  maxGroupExposurePct: [0.05, 1],
  stopAtrMult: [0, 10],
};

// Most one paper buy may be worth when the user picks an amount (0 = no amount: the risk limits decide)
const PAPER_BUY_LIMITS = [1, 1_000_000];

function clampLeverage(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(Math.max(1, n), config.risk.leverageCeiling);
}

// the modes of the Telegram profit alerts (notify-telegram plugin); listed in GET /api/settings as moveModes
export const MOVE_MODES = ['gainLoss', 'recover', 'account'];

/**
 * Runtime-changeable settings (from the dashboard / API).
 * Leverage is always clamped to [1, leverageCeiling].
 * `riskOverrides` take priority over env/file/per-asset values for NEW positions.
 */
const settings = {
  behavior: BEHAVIORS.includes(config.behavior) ? config.behavior : 'approve',
  leverage: clampLeverage(config.risk.leverage),
  riskOverrides: {},
  paperBuyAmount: null, // most one paper buy spends, in the asset's currency; null = LIVE_MAX_ORDER, 0 = only the risk limits
  refreshSeconds: null, // null = use REFRESH_SECONDS / per-asset value
  timeframes: {}, // asset id -> candle size chosen in the dashboard
  strategies: {}, // asset id -> strategy name chosen in the dashboard
  news: { filter: config.news.filter, minScore: config.news.minScore, highRiskHours: config.news.highRiskHours, scorer: config.news.scorer },
  calendar: { global: normalizeRules({}), assets: {} }, // calendar and event rules (all off by default)
};

// Sections added by plugins (api.setting): section -> { value, defaults, validate, view }. A saved section whose
// plugin is not loaded is kept as it was, so switching the plugin back on restores it.
const pluginSections = new Map();
let savedPluginValues = {};

/** Add a plugin's settings section (called at start-up for each api.setting). */
export function registerSettingsSection(section, { defaults, validate, view = (v) => v, restore = validate }) {
  if (section in settings || pluginSections.has(section)) throw new Error(`Settings section "${section}" already exists`);
  pluginSections.set(section, { value: structuredClone(defaults), defaults, validate, view, restore });
  if (savedPluginValues[section] !== undefined) tryRestoreSection(section, savedPluginValues[section]);
}

/** Current value of a plugin's section (a copy). */
export function getPluginSetting(section) {
  const s = pluginSections.get(section);
  return s ? structuredClone(s.value) : undefined;
}

function tryRestoreSection(section, saved) {
  const s = pluginSections.get(section);
  try { s.value = s.restore(saved, structuredClone(s.value)); } catch { /* stale value: keep the defaults */ }
}

// news filter values that can be changed in the dashboard
const NEWS_LIMITS = { minScore: [-1, 1], highRiskHours: [0, 168] };

export function getSettings() {
  return {
    behavior: settings.behavior,
    leverage: settings.leverage,
    riskOverrides: { ...settings.riskOverrides },
    paperBuyAmount: settings.paperBuyAmount,
    refreshSeconds: settings.refreshSeconds ?? config.refreshSeconds,
    refreshOptions: REFRESH_OPTIONS,
    timeframeOptions: TIMEFRAME_OPTIONS,
    timeframes: { ...settings.timeframes },
    strategies: { ...settings.strategies },
    strategyNames: STRATEGY_NAMES,
    moveModes: MOVE_MODES,
    news: { ...settings.news },
    newsLimits: NEWS_LIMITS,
    calendar: copyCalendar(),
    emailEvents: EMAIL_EVENTS,
    leverageCeiling: config.risk.leverageCeiling,
    behaviors: BEHAVIORS,
    riskLimits: RISK_LIMITS,
    ...Object.fromEntries([...pluginSections].map(([k, s]) => [k, s.view(structuredClone(s.value))])),
  };
}

/** Runtime refresh override in seconds, or null when the user has not changed it. */
export function getRefreshOverride() {
  return settings.refreshSeconds;
}

/** Candle size chosen in the dashboard for one asset, or null. */
export function getTimeframeOverride(id) {
  return settings.timeframes[id] ?? null;
}

/** Set (or with null, clear) an asset's candle size. Throws on a size not offered for its type. */
export function setTimeframeOverride(asset, tf) {
  if (tf === null || tf === undefined) { delete settings.timeframes[asset.id]; return null; }
  const options = TIMEFRAME_OPTIONS[asset.type] || TIMEFRAME_OPTIONS.crypto;
  if (!options.includes(tf)) throw new Error(`Candle size must be one of: ${options.join(', ')}`);
  settings.timeframes[asset.id] = tf;
  return tf;
}

// Saved per-asset choices of strategies that are not loaded (their plugin is off): not used, but saved
// again unchanged, so they come back when the plugin is switched on.
const STRATEGY_ID = /^[a-z][a-z0-9-]{0,39}$/;
let parkedStrategies = {};

/** Strategy chosen in the dashboard for one asset, or null. */
export function getStrategyOverride(id) {
  return settings.strategies[id] ?? null;
}

export function setStrategyOverride(id, name) {
  delete parkedStrategies[id]; // a new choice replaces a parked one
  if (name === null || name === undefined) { delete settings.strategies[id]; return null; }
  if (!STRATEGY_NAMES.includes(name)) throw new Error(`Strategy must be one of: ${STRATEGY_NAMES.join(', ')}`);
  settings.strategies[id] = name;
  return name;
}

/** Every asset's strategy chosen in the dashboard, parked ones included (a copy): { assetId: name }. */
export function snapshotStrategyChoices() {
  return { ...parkedStrategies, ...settings.strategies };
}

/**
 * Replace every asset's strategy choice at once (a strategy profile being switched on). A name whose plugin is
 * off is parked, like at start; anything else is dropped.
 */
export function replaceStrategyChoices(choices = {}) {
  settings.strategies = {};
  parkedStrategies = {};
  addStrategyChoices(choices);
}

// saved choices: a loaded strategy is used, the name of one whose plugin is off is parked
function addStrategyChoices(choices) {
  for (const [id, n] of Object.entries(choices || {})) {
    if (STRATEGY_NAMES.includes(n)) settings.strategies[id] = n;
    else if (typeof n === 'string' && STRATEGY_ID.test(n)) parkedStrategies[id] = n; // its plugin may be off now
  }
}

export function getRiskOverrides() {
  return { ...settings.riskOverrides };
}

export function updateSettings(patch = {}) {
  // plugin sections: check them all first, apply them at the end
  const nextPlugin = [];
  for (const [k, s] of pluginSections) {
    if (patch[k] === undefined) continue;
    if (patch[k] === null || typeof patch[k] !== 'object') throw new Error(`${k} must be an object`);
    nextPlugin.push([s, s.validate(patch[k], structuredClone(s.value))]);
  }
  if (patch.behavior !== undefined) {
    if (!BEHAVIORS.includes(patch.behavior)) {
      throw new Error(`behavior must be one of: ${BEHAVIORS.join(', ')}`);
    }
    settings.behavior = patch.behavior;
  }
  if (patch.leverage !== undefined) {
    settings.leverage = clampLeverage(patch.leverage);
  }
  if (patch.paperBuyAmount !== undefined) {
    const v = patch.paperBuyAmount;
    const [min, max] = PAPER_BUY_LIMITS;
    if (v !== null && v !== 0 && !(typeof v === 'number' && v >= min && v <= max)) throw new Error(`paperBuyAmount must be between ${min} and ${max}, 0 (the risk limits decide) or null (the default)`);
    settings.paperBuyAmount = v;
  }
  if (patch.refreshSeconds !== undefined) {
    if (patch.refreshSeconds === null) settings.refreshSeconds = null;
    else {
      const n = Number(patch.refreshSeconds);
      if (!Number.isFinite(n) || n < REFRESH_MIN || n > REFRESH_MAX) throw new Error(`refreshSeconds must be between ${REFRESH_MIN} and ${REFRESH_MAX}`);
      settings.refreshSeconds = n;
    }
  }
  if (patch.news !== undefined) {
    const n = patch.news;
    if (n === null || typeof n !== 'object') throw new Error('news must be an object');
    if (n.filter !== undefined) settings.news.filter = !!n.filter;
    if (n.scorer !== undefined) {
      const v = n.scorer === null ? config.news.scorer : n.scorer;
      if (!['auto', 'claude', 'keywords'].includes(v)) throw new Error('news.scorer must be auto, claude or keywords');
      settings.news.scorer = v;
    }
    for (const key of Object.keys(NEWS_LIMITS)) {
      if (n[key] === undefined) continue;
      const v = n[key] === null ? config.news[key] : Number(n[key]);
      const [min, max] = NEWS_LIMITS[key];
      if (!Number.isFinite(v) || v < min || v > max) throw new Error(`news.${key} must be between ${min} and ${max}`);
      settings.news[key] = v;
    }
  }
  if (patch.calendar !== undefined) {
    const c = patch.calendar;
    if (c === null || typeof c !== 'object') throw new Error('calendar must be an object');
    // check everything first, then apply: a bad rule changes nothing
    const global = c.global !== undefined ? normalizeRules(c.global || {}) : null;
    const assets = {};
    if (c.assets !== undefined) {
      if (c.assets === null || typeof c.assets !== 'object') throw new Error('calendar.assets must be an object');
      for (const [id, r] of Object.entries(c.assets)) {
        if (!/^[\w.-]+:[\w./@:-]+$/.test(id)) throw new Error(`calendar.assets: "${String(id).slice(0, 40)}" is not an asset id`);
        if (r === null) { assets[id] = null; continue; }
        if (typeof r !== 'object') throw new Error('calendar.assets values must be objects');
        const full = normalizeRules(r); // keep only the rules this asset sets; the rest follow the global ones
        assets[id] = Object.fromEntries(RULE_NAMES.filter(n => r[n] !== undefined).map(n => [n, full[n]]));
      }
    }
    if (global) settings.calendar.global = global;
    for (const [id, r] of Object.entries(assets)) {
      if (r === null) delete settings.calendar.assets[id];
      else settings.calendar.assets[id] = r;
    }
  }
  if (patch.risk !== undefined) {
    if (patch.risk === null || typeof patch.risk !== 'object') throw new Error('risk must be an object');
    for (const [key, value] of Object.entries(patch.risk)) {
      if (!RISK_LIMITS[key]) throw new Error(`Unknown risk setting "${key}". Allowed: ${Object.keys(RISK_LIMITS).join(', ')}`);
      if (value === null) { delete settings.riskOverrides[key]; continue; } // null = back to default
      const n = Number(value);
      const [min, max] = RISK_LIMITS[key];
      if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${key} must be between ${min} and ${max}`);
      settings.riskOverrides[key] = n;
    }
  }
  for (const [sec, v] of nextPlugin) sec.value = v;
  return getSettings();
}

/** The values the user changed, for saving across restarts. */
export function snapshotSettings() {
  const options = snapshotStrategyOptions(); // saved only once someone changed a strategy option
  const strategyOptions = Object.keys(options.defaults).length || Object.keys(options.assets).length ? { strategyOptions: options } : {};
  return { ...strategyOptions, behavior: settings.behavior, leverage: settings.leverage, riskOverrides: { ...settings.riskOverrides }, paperBuyAmount: settings.paperBuyAmount, refreshSeconds: settings.refreshSeconds, timeframes: { ...settings.timeframes }, strategies: { ...parkedStrategies, ...settings.strategies }, news: { ...settings.news }, calendar: copyCalendar(), ...pluginSnapshot() };
}

/** Plugin sections to save: the loaded ones, plus saved ones whose plugin is off now (kept unchanged). */
function pluginSnapshot() {
  const out = structuredClone(savedPluginValues);
  for (const [k, s] of pluginSections) out[k] = structuredClone(s.value);
  return out;
}

/** Re-apply saved settings; anything no longer valid (e.g. a lower leverage ceiling) is clamped or dropped. */
export function restoreSettings(s = {}) {
  const tryApply = (patch) => { try { updateSettings(patch); } catch { /* ignore stale value */ } };
  if (s.behavior !== undefined) tryApply({ behavior: s.behavior });
  if (s.leverage !== undefined) tryApply({ leverage: s.leverage });
  if (s.paperBuyAmount !== undefined) tryApply({ paperBuyAmount: s.paperBuyAmount });
  if (s.refreshSeconds !== undefined) tryApply({ refreshSeconds: s.refreshSeconds });
  for (const [k, v] of Object.entries(s.riskOverrides || {})) tryApply({ risk: { [k]: v } });
  for (const [id, tf] of Object.entries(s.timeframes || {})) if (typeof tf === 'string') settings.timeframes[id] = tf;
  parkedStrategies = {};
  addStrategyChoices(s.strategies);
  restoreStrategyOptions(s.strategyOptions);
  if (s.calendar?.global) tryApply({ calendar: { global: s.calendar.global } });
  for (const [id, r] of Object.entries(s.calendar?.assets || {})) tryApply({ calendar: { assets: { [id]: r } } });
  // anything else is a plugin's section: applied if its plugin is loaded, otherwise kept for later
  const core = new Set(['behavior', 'leverage', 'riskOverrides', 'paperBuyAmount', 'refreshSeconds', 'timeframes', 'strategies', 'strategyOptions', 'news', 'calendar']);
  savedPluginValues = Object.fromEntries(Object.entries(s).filter(([k, v]) => !core.has(k) && v && typeof v === 'object'));
  for (const k of Object.keys(savedPluginValues)) if (pluginSections.has(k)) tryRestoreSection(k, savedPluginValues[k]);
  if (s.news) tryApply({ news: { filter: s.news.filter, minScore: s.news.minScore, highRiskHours: s.news.highRiskHours, ...(s.news.scorer ? { scorer: s.news.scorer } : {}) } });
}

function copyCalendar() {
  return JSON.parse(JSON.stringify(settings.calendar));
}

/** Calendar rules for one asset: the global rules, with this asset's own rules replacing them where set. */
export function getCalendarRules(id) {
  return rulesFor(settings.calendar, id);
}

export { settings };
