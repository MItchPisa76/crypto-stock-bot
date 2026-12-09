/** The plugin's settings section "cfd": { direction, assets: { assetId: direction } }, default from .env. */
export const DIRECTIONS = ['long', 'short', 'both']; // the same list as the core's src/strategy/direction.js

const ASSET_ID = /^[a-z0-9-]+:[^\s]{1,40}$/i;

export function defaultsFromEnv(env = process.env) {
  const d = String(env.CFD_DIRECTION || '').toLowerCase();
  return { direction: DIRECTIONS.includes(d) ? d : 'long', assets: {} };
}

const checkDirection = (v, what) => {
  if (!DIRECTIONS.includes(v)) throw new Error(`${what} must be one of ${DIRECTIONS.join(', ')}`);
  return v;
};

/**
 * Check a change from the dashboard / API; returns the new value or throws a readable error.
 * patch.assets merges: { id: 'short' } sets one asset, { id: null } puts it back on the default.
 */
export function validate(patch, current) {
  const next = { direction: current.direction, assets: { ...current.assets } };
  if (patch.direction !== undefined) next.direction = checkDirection(patch.direction, 'cfd.direction');
  if (patch.assets !== undefined) {
    if (!patch.assets || typeof patch.assets !== 'object' || Array.isArray(patch.assets)) throw new Error('cfd.assets must be an object { assetId: direction }');
    for (const [id, d] of Object.entries(patch.assets)) {
      if (!ASSET_ID.test(id)) throw new Error(`cfd.assets: "${id}" is not an asset id (venue:SYMBOL)`);
      if (d === null) delete next.assets[id];
      else next.assets[id] = checkDirection(d, `cfd.assets["${id}"]`);
    }
  }
  return next;
}

/** The direction of one asset: its own choice, else the default. */
export function directionOf(s, asset) {
  return s.assets?.[asset.id] || s.direction || 'long';
}
