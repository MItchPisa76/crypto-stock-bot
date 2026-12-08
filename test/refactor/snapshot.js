// Helpers for the refactor checks (core + plugins): compare today's output with a saved snapshot.
// UPDATE_SNAPSHOTS=1 npm test writes the snapshots again; do that only when a change in output was asked for.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const DIR = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'fixtures', 'refactor');

const isBare = (x) => x === 'null' || (Array.isArray(x) && !x.length);

/** The structure of a value: keys and value types, arrays by the union of their items' structures. */
export function shapeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) {
    if (!v.length) return [];
    const merged = {};
    let plain = null;
    for (const item of v) {
      const s = shapeOf(item);
      // a union: an item with null (or an empty list) for a key does not hide another item's fuller shape
      if (s && typeof s === 'object' && !Array.isArray(s)) {
        for (const [k, x] of Object.entries(s)) if (!(k in merged) || !isBare(x)) merged[k] = x;
      }
      else plain = s;
    }
    return [Object.keys(merged).length ? sortKeys(merged) : plain];
  }
  if (typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = shapeOf(v[k]);
    return out;
  }
  return typeof v;
}

const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));

/** Assert `value` equals the saved snapshot `name` (written on the first run or with UPDATE_SNAPSHOTS=1). */
export function matchSnapshot(name, value) {
  const file = path.join(DIR, `${name}.json`);
  const text = `${JSON.stringify(value, null, 2)}\n`;
  if (process.env.UPDATE_SNAPSHOTS === '1' || !fs.existsSync(file)) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, text);
    return;
  }
  assert.deepEqual(JSON.parse(text), JSON.parse(fs.readFileSync(file, 'utf8')), `output differs from the snapshot ${name}.json`);
}

/**
 * A market's state has three more fields while it is open (closesAt, early, sessionOpen), so a snapshot
 * taken outside trading hours would fail during them. Check those fields wherever a market is open, then
 * take them out of `v` (a copy) so the comparison is the same at any time of day.
 */
export function withoutOpenSessionFields(v) {
  if (Array.isArray(v)) return v.map(withoutOpenSessionFields);
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = withoutOpenSessionFields(x);
  if (out.open === true && 'closesAt' in out) {
    assert.equal(typeof out.closesAt, 'number', 'an open market has a closing time');
    assert.equal(typeof out.early, 'boolean', 'an open market says if it closes early');
    assert.equal(typeof out.sessionOpen, 'number', 'an open market has its opening time');
    delete out.closesAt; delete out.early; delete out.sessionOpen;
  }
  return out;
}
