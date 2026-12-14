/**
 * Dashboard part of the asset-ratings plugin, found by client/src/pluginUi.js: the rating row under each asset of
 * the assets list (place 'asset-rating' in Watchlist.jsx).
 */
import RatingRow from './RatingRow.jsx'

export default {
  panels: { 'asset-rating': RatingRow },
}
