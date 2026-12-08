/** The "email" settings section: { on, events, daily }, defaults from .env (config.email, config.daily). */
import config from '../../config.js';
import { ALERT_EVENTS } from '../../notify/base.js';

export const defaults = () => ({
  on: config.email.on,
  events: ALERT_EVENTS.filter(e => config.email.events.includes(e)),
  daily: config.daily.on,
});

/** A change from the dashboard / API: checked, or a readable error. */
export function validate(patch, current) {
  const next = { ...current, events: [...current.events] };
  if (patch.on !== undefined) next.on = !!patch.on;
  if (patch.daily !== undefined) next.daily = !!patch.daily;
  if (patch.events !== undefined) {
    if (!Array.isArray(patch.events) || patch.events.some(x => !ALERT_EVENTS.includes(x))) throw new Error(`email.events must be a list of: ${ALERT_EVENTS.join(', ')}`);
    next.events = ALERT_EVENTS.filter(x => patch.events.includes(x));
  }
  return next;
}

/** A saved value from data/state.json: events that no longer exist are dropped instead of refused. */
export function restore(saved, current) {
  return validate({ on: saved.on, daily: saved.daily, events: Array.isArray(saved.events) ? saved.events.filter(x => ALERT_EVENTS.includes(x)) : undefined }, current);
}
