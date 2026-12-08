import { EtoroVenue } from './venue.js';
import { etoroCard } from './card.js';
import { testEtoro } from './check.js';

/**
 * eToro as a platform (a venue plugin): see venue.js for prices, check.js for the Test connection button.
 * Removing or disabling this plugin removes eToro; saved etoro:* assets then fail to load like any unknown venue.
 */
export default function register(api) {
  const venue = new EtoroVenue();
  venue.test = () => testEtoro(venue);
  api.addVenue(venue);
  api.configCard(etoroCard(venue));
}
