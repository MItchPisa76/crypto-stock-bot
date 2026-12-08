/**
 * The "telegram" settings section: { on, events, chatId, daily, moves }, defaults from .env (config.telegram,
 * config.daily). `moves` = the profit alerts with a Close button (moveAlerts.js):
 *  gainLoss: red when a position falls below -lossPct, green when it rises above +gainPct
 *  recover:  red below -lossPct, green when it is back above -lossPct
 *  account:  the account value since the start of the day, red / green as gainLoss; the button closes everything
 */
import config from '../../config.js';
import { MOVE_MODES } from '../../settings.js';
import { ALERT_EVENTS } from '../../notify/base.js';

export const MOVE_LIMITS = [0.0001, 0.5]; // 0.01% to 50%
const MOVE_DEFAULTS = { on: true, mode: 'gainLoss', lossPct: 0.001, gainPct: 0.001 };

export const defaults = () => ({
  on: config.telegram.on,
  events: ALERT_EVENTS.filter(e => config.telegram.events.includes(e)),
  chatId: null,
  daily: config.daily.on,
  moves: { ...MOVE_DEFAULTS },
});

/** A change from the dashboard / API: checked, or a readable error. */
export function validate(patch, current) {
  if (patch === null || typeof patch !== 'object') throw new Error('telegram must be an object');
  const next = { ...current, events: [...current.events], moves: { ...current.moves } };
  if (patch.on !== undefined) next.on = !!patch.on;
  if (patch.daily !== undefined) next.daily = !!patch.daily;
  if (patch.events !== undefined) {
    if (!Array.isArray(patch.events) || patch.events.some(x => !ALERT_EVENTS.includes(x))) throw new Error(`telegram.events must be a list of: ${ALERT_EVENTS.join(', ')}`);
    next.events = ALERT_EVENTS.filter(x => patch.events.includes(x));
  }
  if (patch.chatId !== undefined) {
    if (patch.chatId !== null && !/^(-?\d{1,20}|@\w{4,64})$/.test(String(patch.chatId))) throw new Error('telegram.chatId must be a chat number or @channel');
    next.chatId = patch.chatId === null ? null : String(patch.chatId);
  }
  if (patch.moves !== undefined) next.moves = validateMoves(patch.moves, next.moves);
  return next;
}

function validateMoves(m, current) {
  if (m === null || typeof m !== 'object') throw new Error('telegram.moves must be an object');
  const next = { ...current };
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
  return next;
}

/** A saved value from data/state.json: each part on its own, so one stale part does not drop the others. */
export function restore(saved, current) {
  let next = current;
  const tryApply = (patch) => { try { next = validate(patch, next); } catch { /* stale value: keep the current one */ } };
  tryApply({ on: saved.on, daily: saved.daily, events: Array.isArray(saved.events) ? saved.events.filter(x => ALERT_EVENTS.includes(x)) : undefined });
  if (saved.chatId) tryApply({ chatId: saved.chatId });
  if (saved.moves) tryApply({ moves: saved.moves });
  return next;
}
