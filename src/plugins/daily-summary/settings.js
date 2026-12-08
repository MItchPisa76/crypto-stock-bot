/** The "daily" settings section: { time } (HH:MM in DAILY_SUMMARY_TZ), default from .env (config.daily.time). */
import config from '../../config.js';

export const defaults = () => ({ time: config.daily.time });

/** A change from the dashboard / API: checked, or a readable error. */
export function validate(patch, current) {
  if (patch === null || typeof patch !== 'object') throw new Error('daily must be an object');
  const next = { ...current };
  if (patch.time !== undefined) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(patch.time))) throw new Error('daily.time must be HH:MM (00:00 to 23:59)');
    next.time = String(patch.time);
  }
  return next;
}

/** A saved value from data/state.json: only the time is kept (a bad one is refused and the default stays). */
export function restore(saved, current) {
  return saved?.time ? validate({ time: saved.time }, current) : current;
}
