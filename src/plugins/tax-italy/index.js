/**
 * tax-italy plugin: Italian taxes on the bot's trades, for a private person resident in Italy who declares
 * them on their own (regime dichiarativo). Display only: it reads closed trades through the trader handle and
 * never places, changes or blocks an order.
 *
 * Shows in: the Taxes tab (GET /api/taxes), the status field "taxItaly" (this year's estimate) and its
 * Settings dialog on the Plugins tab (settings section "taxItaly").
 */
import config from '../../config.js';
import { defaults, validate, restore } from './settings.js';
import { realLots, paperLots } from './lots.js';
import { yearReport, yearsOf } from './year.js';
import { romeYear } from './currency.js';
import { CATEGORIES, BASKETS, SOURCES, OPEN_POINTS, RULES_CHECKED } from './rules.js';

/** Exchange rates to euro: none yet (step 2 adds the ECB rates), so only euro trades get a figure. */
const noRates = () => null;

export default function register(api) {
  const current = api.setting('taxItaly', { defaults: defaults(), validate, restore });
  let trader = null;
  api.onTrader((t) => { trader = t; });

  const lotsFor = (money) => {
    if (!trader) return [];
    const s = current();
    const assets = Object.fromEntries(trader.assets().map((a) => [a.id, a]));
    if (money === 'paper') return paperLots(trader.paperAccount().trades, { assets, categories: s.categories, accountCcy: config.account.currency, rates: noRates });
    return realLots(trader.realTrades(), { assets, categories: s.categories, rates: noRates });
  };

  const report = (money, year) => {
    const lots = lotsFor(money);
    const years = yearsOf(lots);
    const y = Number.isInteger(year) ? year : romeYear(Date.now());
    return { money, years: years.includes(y) ? years : [y, ...years].sort((a, b) => b - a), report: yearReport(lots, y, current()) };
  };

  api.route('get', '/taxes', (req, res) => {
    const money = req.query.money === 'paper' ? 'paper' : 'real';
    if (money === 'paper' && !current().includePaper) return res.status(400).json({ error: 'Paper trades are off: switch on "Also show paper trades" in the plugin\'s Settings' });
    const year = /^\d{4}$/.test(String(req.query.year || '')) ? Number(req.query.year) : undefined;
    const assets = trader ? trader.assets().map((a) => ({ id: a.id, type: a.type })) : [];
    res.json({
      ...report(money, year), includePaper: current().includePaper, assets, categoriesSet: current().categories,
      rules: { checked: RULES_CHECKED, categories: CATEGORIES, baskets: BASKETS, sources: SOURCES, openPoints: OPEN_POINTS },
    });
  });

  // This year's real-money estimate, for the Plugins tab's "Now:" line.
  api.status('taxItaly', () => {
    const r = report('real').report;
    return { year: r.year, tax: r.tax, trades: r.lots.length, excluded: r.excluded.length };
  });

  if (api.tab) api.tab({ id: 'taxes', label: 'Taxes', order: 60 });
}
