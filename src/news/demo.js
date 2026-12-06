/**
 * Made-up, pre-scored headlines for demo mode (no keys, no network, no Claude calls).
 * They are clearly labelled as demo in the dashboard.
 */
const HOUR = 3_600_000;

const STOCK = [
  [-3, '{K} beats quarterly revenue estimates on strong services demand', 0.6, 0.9, 'earnings'],
  [-9, 'Analysts raise {K} price target after product event', 0.4, 0.7, 'analyst_rating'],
  [-20, 'Regulators open review of {K} app store rules', -0.4, 0.8, 'regulation'],
  [-30, 'Tech stocks slip as bond yields climb', -0.2, 0.3, 'macro'],
];
const CRYPTO = [
  [-2, '{K} exchange inflows rise as traders take profit', -0.3, 0.6, 'other'],
  [-7, 'Large fund adds {K} exposure, filing shows', 0.5, 0.8, 'other'],
  [-15, 'Developers ship {K} network upgrade without issues', 0.4, 0.7, 'product'],
  [-26, 'Central bank holds rates, signals patience', 0.1, 0.3, 'central_bank'],
];

// one coin gets a recent exploit story so the demo shows a blocked buy
const EXPLOIT = [-1, 'Bridge exploit drains funds linked to {K}, withdrawals paused', -0.8, 0.9, 'security_breach'];

export function demoNews(keys, typeOf, now) {
  const base = Math.floor(now / HOUR) * HOUR; // stable within the hour, so refreshes do not pile up copies
  const out = [];
  const coins = keys.filter(k => typeOf[k] === 'crypto');
  for (const k of keys) {
    const rows = typeOf[k] === 'crypto' ? [...CRYPTO, ...(k === coins[coins.length - 1] ? [EXPLOIT] : [])] : STOCK;
    rows.forEach(([h, text, sentiment, relevance, event], i) => {
      const headline = text.replace('{K}', k);
      out.push({
        source: 'demo', sourceId: `${k}-${i}-${base}`, keys: [k], headline, summary: '', url: '', publisher: 'Demo (made up)',
        publishedAt: base + h * HOUR,
        scores: { [k]: { sentiment, relevance, event, eventAt: null } },
      });
    });
  }
  return out;
}
