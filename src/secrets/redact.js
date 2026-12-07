/**
 * Hides known secret values wherever text leaves the bot: log lines, API responses, the status stream.
 * Every secret the bot knows (saved or from .env) is registered here; registered values are replaced
 * by "[hidden]". Short values (under 6 characters) are not registered: they would hide ordinary words.
 */
const values = new Set();
let pattern = null;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function rebuild() {
  const list = [...values].sort((a, b) => b.length - a.length).map(escape);
  pattern = list.length ? new RegExp(list.join('|'), 'g') : null;
}

export function registerSecret(value) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (v.length < 6 || values.has(v)) return;
  values.add(v);
  // also the URL-encoded form (tokens inside URLs, e.g. Telegram's /bot<token>/)
  const enc = encodeURIComponent(v);
  if (enc !== v) values.add(enc);
  rebuild();
}

export function forgetSecret(value) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (values.delete(v)) {
    values.delete(encodeURIComponent(v));
    rebuild();
  }
}

export function redact(text) {
  if (pattern === null || text === null || text === undefined) return text;
  return String(text).replace(pattern, '[hidden]');
}

/** For tests. */
export function clearSecrets() {
  values.clear();
  pattern = null;
}
