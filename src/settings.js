import config from './config.js';

const BEHAVIORS = ['auto', 'approve', 'signals'];

/**
 * Runtime-changeable settings (from the dashboard / API).
 * Leverage is always clamped to [1, leverageCeiling].
 */
const settings = {
  behavior: BEHAVIORS.includes(config.behavior) ? config.behavior : 'approve',
  leverage: clampLeverage(config.risk.leverage),
};

function clampLeverage(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(Math.max(1, n), config.risk.leverageCeiling);
}

export function getSettings() {
  return { ...settings, leverageCeiling: config.risk.leverageCeiling, behaviors: BEHAVIORS };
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
  return getSettings();
}

export { settings };
