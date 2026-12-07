/**
 * Loads the broker venues (each module registers itself in registry.js).
 * Imported by assets.js, so every venue is known before an asset id is parsed.
 */
export { getVenue, brokerVenues } from './registry.js';
