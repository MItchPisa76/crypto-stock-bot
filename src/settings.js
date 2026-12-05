import config from './config.js';

const BEHAVIORS = ['auto', 'approve', 'signals'];

// Risk values that can be tuned while the bot runs, with allowed ranges.
const RISK_LIMITS = {
  stopLossPct: [0.002, 0.5],
  takeProfitPct: [0, 2],
  trailingStopPct: [0, 0.5],
  riskPerTradePct: [0.0005, 0.05],
  maxPositionPct: [0.01, 1],
  maxOpenPositions: [1, 50],
  maxDailyLossPct: [0, 0.5],
  maxDrawdownPct: [0, 0.9],
};

function clampLeverage(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(Math.max(1, n), config.risk.leverageCeiling);
}

/**
 * Runtime-changeable settings (from the dashboard / API).
 * Leverage is always clamped to [1, leverageCeiling].
 * `riskOverrides` take priority over env/file/per-asset values for NEW positions.
 */
const settings = {
  behavior: BEHAVIORS.includes(config.behavior) ? config.behavior : 'approve',
  leverage: clampLeverage(config.risk.leverage),
  riskOverrides: {},
};

export function getSettings() {
  return {
    behavior: settings.behavior,
    leverage: settings.leverage,
    riskOverrides: { ...settings.riskOverrides },
    leverageCeiling: config.risk.leverageCeiling,
    behaviors: BEHAVIORS,
    riskLimits: RISK_LIMITS,
  };
}

export function getRiskOverrides() {
  return { ...settings.riskOverrides };
}

export function updateSettings(patch = {}) {
  if (patch.behavior !== undefined) {
    if (!BEHAVIORS.includes(patch.behavior)) {
      throw new Error(`behavior must be one of: ${BEHAVIORS.join(', ')}`);
    }
    settings.behavior = patch.behavior;
  }
  if (patch.leverage !== undefined) {
    settings.leverage = clampLeverage(patch.leverage);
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
  return getSettings();
}

export { settings };
