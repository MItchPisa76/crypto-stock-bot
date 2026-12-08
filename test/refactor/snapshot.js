// Helpers for the refactor checks (core + plugins): compare today's output with a saved snapshot.
// UPDATE_SNAPSHOTS=1 npm test writes the snapshots again; do that only when a change in output was asked for.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const DIR = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'fixtures', 'refactor');

/** The structure of a value: keys and value types, arrays by the union of their items' structures. */
export function shapeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) {
    if (!v.length) return [];
    const merged = {};
    let plain = null;
    for (const item of v) {
      const s = shapeOf(item);
      if (s && typeof s === 'object' && !Array.isArray(s)) Object.assign(merged, s);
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
