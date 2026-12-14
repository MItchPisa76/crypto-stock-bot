/**
 * asset-ratings plugin: favorites, 0-5 stars and an optional note per asset (ratings.js), shown under each row of
 * the assets list (the dashboard place 'asset-rating', ui/). The ratings are in the status (`ratings`), so other
 * dashboard parts can read them without importing this plugin. Saved in data/asset-ratings.json (memory in demo).
 */
import { RatingsStore, RATINGS_FILE } from './ratings.js';

export default function register(api) {
  api.panel({ id: 'asset-rating', label: 'Rating' });
  const store = new RatingsStore({ file: api.config.demo ? null : RATINGS_FILE });

  api.status('ratings', () => store.all());

  api.route('get', '/asset-ratings', (req, res) => res.json({ ratings: store.all() }));

  // {"id": "binance:BTC/USDT", "favorite": true, "stars": 4, "note": "steady trend"}: any of the three
  api.route('post', '/asset-ratings', (req, res) => {
    try {
      const { id, favorite, stars, note } = req.body || {};
      res.json({ success: true, rating: store.set(id, { favorite, stars, note }) });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });
}
