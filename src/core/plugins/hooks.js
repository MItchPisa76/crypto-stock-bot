/**
 * Runs the plugins' beforeEntry hooks for one buy and combines their answers, the way the news filter and
 * the calendar rules combine today: any "no" blocks the buy, otherwise the smallest scale wins.
 *
 * A hook can only refuse or shrink a buy (scale is clamped to 0..1), never enlarge it, and exits never pass
 * through here. A hook that throws does nothing for this buy, with a note saying so (the same as a rule
 * whose data is missing).
 */
export function runBeforeEntry(hooks, ctx, { onError = () => {} } = {}) {
  const out = { allow: true, scale: 1, reasons: [], notes: [] };
  for (const h of hooks) {
    let r;
    try {
      r = h.fn(ctx);
    } catch (err) {
      onError(h.plugin, err);
      out.notes.push(`${h.plugin}: skipped (${err.message})`);
      continue;
    }
    if (!r) continue; // no opinion
    if (r.allow === false) out.allow = false;
    if (Number.isFinite(r.scale)) out.scale = Math.min(out.scale, Math.max(0, Math.min(1, r.scale)));
    if (Array.isArray(r.reasons)) out.reasons.push(...r.reasons);
    if (Array.isArray(r.notes)) out.notes.push(...r.notes);
  }
  return out;
}

/** Keep hooks sorted by their order (lower first); equal orders keep their load order. */
export function insertByOrder(list, hook) {
  const i = list.findIndex(h => h.order > hook.order);
  if (i === -1) list.push(hook);
  else list.splice(i, 0, hook);
  return list;
}
