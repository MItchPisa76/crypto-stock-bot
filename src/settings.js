import config from './config.js';
import { STRATEGY_NAMES } from './strategy/index.js';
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

function clampLeverage(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(Math.max(1, n), config.risk.leverageCeiling);
}

// Telegram profit alerts with a Close button (src/notify/moveAlerts.js):
//  gainLoss: red when a position falls below -lossPct, green when it rises above +gainPct
//  recover:  red below -lossPct, green when it is back above -lossPct
//  account:  the account value since the start of the day, red / green as gainLoss; the button closes everything
export const MOVE_MODES = ['gainLoss', 'recover', 'account'];
export const MOVE_LIMITS = [0.0001, 0.5]; // 0.01% to 50%
const MOVE_DEFAULTS = { on: true, mode: 'gainLoss', lossPct: 0.001, gainPct: 0.001 };

/**
 * Runtime-changeable settings (from the dashboard / API).
 * Leverage is always clamped to [1, leverageCeiling].
 * `riskOverrides` take priority over env/file/per-asset values for NEW positions.
 */
const settings = {
  behavior: BEHAVIORS.includes(config.behavior) ? config.behavior : 'approve',
  leverage: clampLeverage(config.risk.leverage),
  riskOverrides: {},
  refreshSeconds: null, // null = use REFRESH_SECONDS / per-asset value
  timeframes: {}, // asset id -> candle size chosen in the dashboard
  strategies: {}, // asset id -> strategy name chosen in the dashboard
  email: { on: config.email.on, events: EMAIL_EVENTS.filter(e => config.email.events.includes(e)), daily: config.daily.on },
  telegram: { on: config.telegram.on, events: EMAIL_EVENTS.filter(e => config.telegram.events.includes(e)), chatId: null, daily: config.daily.on, moves: { ...MOVE_DEFAULTS } },
  daily: { time: config.daily.time }, // end-of-day summary time (HH:MM in DAILY_SUMMARY_TZ)
  news: { filter: config.news.filter, minScore: config.news.minScore, highRiskHours: config.news.highRiskHours, scorer: config.news.scorer },
  calendar: { global: normalizeRules({}), assets: {} }, // calendar and event rules (all off by default)
};

// Sections added by plugins (api.setting): section -> { value, defaults, validate, view }. A saved section whose
// plugin is not loaded is kept as it was, so switching the plugin back on restores it.
const pluginSections = new Map();
let savedPluginValues = {};

/** Add a plugin's settings section (called at start-up for each api.setting). */
export function registerSettingsSection(section, { defaults, validate, view = (v) => v }) {
  if (section in settings || pluginSections.has(section)) throw new Error(`Settings section "${section}" already exists`);
  pluginSections.set(section, { value: structuredClone(defaults), defaults, validate, view });
  if (savedPluginValues[section] !== undefined) tryRestoreSection(section, savedPluginValues[section]);
}

/** Current value of a plugin's section (a copy). */
export function getPluginSetting(section) {
  const s = pluginSections.get(section);
  return s ? structuredClone(s.value) : undefined;
}

function tryRestoreSection(section, saved) {
  const s = pluginSections.get(section);
  try { s.value = s.validate(saved, structuredClone(s.value)); } catch { /* stale value: keep the defaults */ }
}

// news filter values that can be changed in the dashboard
const NEWS_LIMITS = { minScore: [-1, 1], highRiskHours: [0, 168] };

export function getSettings() {
  return {
    behavior: settings.behavior,
    leverage: settings.leverage,
    riskOverrides: { ...settings.riskOverrides },
    refreshSeconds: settings.refreshSeconds ?? config.refreshSeconds,
    refreshOptions: REFRESH_OPTIONS,
    timeframeOptions: TIMEFRAME_OPTIONS,
    timeframes: { ...settings.timeframes },
    strategies: { ...settings.strategies },
    strategyNames: STRATEGY_NAMES,
    email: { on: settings.email.on, events: [...settings.email.events], daily: settings.email.daily },
    telegram: { on: settings.telegram.on, events: [...settings.telegram.events], chatId: settings.telegram.chatId, daily: settings.telegram.daily, moves: { ...settings.telegram.moves } },
    moveModes: MOVE_MODES,
    daily: { ...settings.daily },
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

/** Strategy chosen in the dashboard for one asset, or null. */
export function getStrategyOverride(id) {
  return settings.strategies[id] ?? null;
}

export function setStrategyOverride(id, name) {
  if (name === null || name === undefined) { delete settings.strategies[id]; return null; }
  if (!STRATEGY_NAMES.includes(name)) throw new Error(`Strategy must be one of: ${STRATEGY_NAMES.join(', ')}`);
  settings.strategies[id] = name;
  return name;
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
  if (patch.refreshSeconds !== undefined) {
    if (patch.refreshSeconds === null) settings.refreshSeconds = null;
    else {
      const n = Number(patch.refreshSeconds);
      if (!Number.isFinite(n) || n < REFRESH_MIN || n > REFRESH_MAX) throw new Error(`refreshSeconds must be between ${REFRESH_MIN} and ${REFRESH_MAX}`);
      settings.refreshSeconds = n;
    }
  }
  for (const ch of ['email', 'telegram']) {
    const e = patch[ch];
    if (e === undefined) continue;
    if (e === null || typeof e !== 'object') throw new Error(`${ch} must be an object`);
    if (e.on !== undefined) settings[ch].on = !!e.on;
    if (e.daily !== undefined) settings[ch].daily = !!e.daily;
    if (e.events !== undefined) {
      if (!Array.isArray(e.events) || e.events.some(x => !EMAIL_EVENTS.includes(x))) throw new Error(`${ch}.events must be a list of: ${EMAIL_EVENTS.join(', ')}`);
      settings[ch].events = EMAIL_EVENTS.filter(x => e.events.includes(x));
    }
    if (ch === 'telegram' && e.chatId !== undefined) {
      if (e.chatId !== null && !/^(-?\d{1,20}|@\w{4,64})$/.test(String(e.chatId))) throw new Error('telegram.chatId must be a chat number or @channel');
      settings.telegram.chatId = e.chatId === null ? null : String(e.chatId);
    }
    if (ch === 'telegram' && e.moves !== undefined) {
      const m = e.moves;
      if (m === null || typeof m !== 'object') throw new Error('telegram.moves must be an object');
      const next = { ...settings.telegram.moves };
      if (m.on !== undefined) next.on = !!m.on;
      if (m.mode !== undefined) {
        if (!MOVE_MODES.includes(m.mode)) throw new Error(`telegram.moves.mode must be one of: ${MOVE_MODES.join(', ')}`);
        next.mode = m.mode;
      }
      for (const k of ['lossPct', 'gainPct']) {
        if (m[k] === undefined) continue;
        const v = m[k] === null ? MOVE_DEFAULTS[k] : Number(m[k]);
        if (!Number.isFinite(v) || v < MOVE_LIMITS[0] || v > MOVE_LIMITS[1]) throw new Error(`telegram.moves.${k} must be between ${MOVE_LIMITS[0] * 100}% and ${MOVE_LIMITS[1] * 100}% (as a fraction, e.g. 0.001 = 0.1%)`);
        next[k] = v;
      }
      settings.telegram.moves = next;
    }
  }
  if (patch.daily !== undefined) {
    const d = patch.daily;
    if (d === null || typeof d !== 'object') throw new Error('daily must be an object');
    if (d.time !== undefined) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(d.time))) throw new Error('daily.time must be HH:MM (00:00 to 23:59)');
      settings.daily.time = String(d.time);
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
  return { behavior: settings.behavior, leverage: settings.leverage, riskOverrides: { ...settings.riskOverrides }, refreshSeconds: settings.refreshSeconds, timeframes: { ...settings.timeframes }, strategies: { ...settings.strategies }, email: { ...settings.email, events: [...settings.email.events] }, telegram: { ...settings.telegram, events: [...settings.telegram.events], moves: { ...settings.telegram.moves } }, daily: { ...settings.daily }, news: { ...settings.news }, calendar: copyCalendar(), ...pluginSnapshot() };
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
  if (s.refreshSeconds !== undefined) tryApply({ refreshSeconds: s.refreshSeconds });
  for (const [k, v] of Object.entries(s.riskOverrides || {})) tryApply({ risk: { [k]: v } });
  for (const [id, tf] of Object.entries(s.timeframes || {})) if (typeof tf === 'string') settings.timeframes[id] = tf;
  for (const [id, n] of Object.entries(s.strategies || {})) if (STRATEGY_NAMES.includes(n)) settings.strategies[id] = n;
  for (const ch of ['email', 'telegram']) {
    const e = s[ch];
    if (!e) continue;
    tryApply({ [ch]: { on: e.on, daily: e.daily, events: Array.isArray(e.events) ? e.events.filter(x => EMAIL_EVENTS.includes(x)) : undefined } });
    if (ch === 'telegram' && e.chatId) tryApply({ telegram: { chatId: e.chatId } });
    if (ch === 'telegram' && e.moves) tryApply({ telegram: { moves: e.moves } });
  }
  if (s.daily?.time) tryApply({ daily: { time: s.daily.time } });
  if (s.calendar?.global) tryApply({ calendar: { global: s.calendar.global } });
  for (const [id, r] of Object.entries(s.calendar?.assets || {})) tryApply({ calendar: { assets: { [id]: r } } });
  // anything else is a plugin's section: applied if its plugin is loaded, otherwise kept for later
  const core = new Set(['behavior', 'leverage', 'riskOverrides', 'refreshSeconds', 'timeframes', 'strategies', 'email', 'telegram', 'daily', 'news', 'calendar']);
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
