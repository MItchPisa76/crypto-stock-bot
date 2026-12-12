/**
 * Loads the broker venues (each module registers itself in registry.js and adds its card to the
 * Configuration section (Settings tab)). Imported by assets.js, so every venue is known before an asset id is parsed.
 */
import './ibkr/index.js';
import './saxo/index.js';
import './webull/index.js';

export { getVenue, brokerVenues } from './registry.js';
