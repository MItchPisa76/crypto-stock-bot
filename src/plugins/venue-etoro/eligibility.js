import { toNum } from '../../brokers/util.js';
import { ShapeError, arrayAt, pick } from './replies.js';

/**
 * eToro's trading limits for one market, from POST /api/v2/trading/info/[demo/]eligibility (docs/brokers-plan.md §10.1),
 * used before a real CFD or short order. Each limit is per direction and settlement type; the bot sends no settlement
 * type and trades at 1x, so an order must fit EVERY configuration of its direction that offers 1x (the strictest wins).
 * Stop distances are a share of the margin: at 1x that is the distance from the price.
 */

const lower = (v) => String(v ?? '').toLowerCase();
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The eligibility answer -> { allowOpen, minExposure, configs: [{ direction, leverages, minAmount, allowEditStop, minStopPct, maxStopPct }] } for one instrument. */
export function readEligibility(body, instrumentId) {
  const rows = arrayAt(body, ['eligibilities', 'data.eligibilities']);
  if (!rows) throw new ShapeError('eligibility');
  const row = rows.find((r) => Number(pick(r, ['instrumentId', 'instrumentID', 'InstrumentID'])) === instrumentId);
  if (!row) throw new ShapeError('eligibility');
  const list = pick(row, ['leverageConfigs', 'LeverageConfigs']);
  if (typeof row.allowOpenPosition !== 'boolean' || !Array.isArray(list)) throw new ShapeError('eligibility');
  const configs = list.map((c) => {
    if (!isObj(c)) throw new ShapeError('eligibility');
    const config = {
      direction: lower(c.direction),
      leverages: Array.isArray(c.leverageValues) ? c.leverageValues.map(Number) : null,
      minAmount: toNum(c.minPositionAmount) ?? 0,
      allowEditStop: c.allowEditStopLoss,
      minStopPct: toNum(c.minStopLossPercentage),
      maxStopPct: toNum(c.maxStopLossPercentage),
    };
    if (!['long', 'short'].includes(config.direction) || !config.leverages || typeof config.allowEditStop !== 'boolean'
      || !(config.minStopPct >= 0) || !(config.maxStopPct > 0)) throw new ShapeError('eligibility');
    return config;
  });
  return { allowOpen: row.allowOpenPosition, minExposure: toNum(row.minPositionExposure) ?? 0, configs };
}

/** The limits for a 1x order in one direction, the strictest of every matching configuration; null when eToro offers none. */
export function limitsFor(elig, short) {
  const direction = short ? 'short' : 'long';
  const hits = elig.configs.filter((c) => c.direction === direction && c.leverages.includes(1));
  if (!hits.length) return null;
  return {
    minAmount: Math.max(elig.minExposure, ...hits.map((c) => c.minAmount)),
    allowEditStop: hits.every((c) => c.allowEditStop),
    minStopPct: Math.max(...hits.map((c) => c.minStopPct)),
    maxStopPct: Math.min(...hits.map((c) => c.maxStopPct)),
  };
}

const pctText = (n) => `${Number(n.toFixed(2))}%`;

/** Why eToro would not take this order (plain words), or null. `stopPct` = the stop's distance from the price, in %. */
export function orderProblem(elig, { short, cost, stopPct, symbol }) {
  const side = short ? 'short positions' : 'buys';
  if (!elig.allowOpen) return `eToro does not allow new positions on ${symbol} for this account`;
  const lim = limitsFor(elig, short);
  if (!lim) return `eToro does not offer ${side} on ${symbol} without leverage for this account`;
  if (!lim.allowEditStop) return `eToro does not let the bot move the stop-loss of ${side} on ${symbol}`;
  if (cost < lim.minAmount) return `eToro's smallest position on ${symbol} is ${lim.minAmount} dollars (this order is ${cost.toFixed(2)})`;
  if (stopPct < lim.minStopPct - 1e-9) return `eToro needs the stop-loss of ${side} on ${symbol} at least ${pctText(lim.minStopPct)} from the price (it is ${pctText(stopPct)}): set a wider stop-loss for this asset`;
  if (stopPct > lim.maxStopPct + 1e-9) return `eToro allows the stop-loss of ${side} on ${symbol} at most ${pctText(lim.maxStopPct)} from the price (it is ${pctText(stopPct)}): set a tighter stop-loss for this asset`;
  return null;
}

/**
 * The stop rate to set when the bot moves a stop closer to the price: `asked`, unless that is closer than eToro allows,
 * then the closest allowed rate from `price`. Never past the stop in force (`current`): a stop is never moved deeper.
 */
export function allowedStop(lim, { short, price, asked, current }) {
  const closest = short ? price * (1 + lim.minStopPct / 100) : price * (1 - lim.minStopPct / 100);
  const rate = short ? Math.max(asked, closest) : Math.min(asked, closest);
  if (current > 0 && (short ? rate >= current : rate <= current)) return current;
  return rate;
}
