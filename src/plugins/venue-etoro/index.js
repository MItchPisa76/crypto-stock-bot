import { EtoroVenue } from './venue.js';
import { etoroCard } from './card.js';
import { testEtoro } from './check.js';
import { EtoroBroker } from './broker.js';
import { CHECKS_FILE, DemoChecks } from './demoChecks.js';

/**
 * eToro as a platform (a venue plugin): see venue.js for prices, broker.js for orders through the core live desk,
 * check.js for the Test connection button.
 * Removing or disabling this plugin removes eToro; saved etoro:* assets stay in the list but are not watched.
 */
export default function register(api) {
  // demo mode keeps the record in memory, so made-up prices never unlock real money
  const checks = new DemoChecks({ file: api.config?.demo ? null : CHECKS_FILE });
  const venue = new EtoroVenue({ makeBroker: (opts) => new EtoroBroker(opts), checks });
  venue.test = () => testEtoro(venue);
  api.addVenue(venue);
  api.configCard(etoroCard(venue));
}
