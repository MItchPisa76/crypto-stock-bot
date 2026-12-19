/**
 * tax-italy plugin: Italian taxes on the bot's trades, for a private person resident in Italy who declares
 * them on their own (regime dichiarativo). Display only: it reads closed trades through the trader handle and
 * never places, changes or blocks an order.
 *
 * Shows in: the Taxes tab (GET /api/taxes), the status field "taxItaly" (this year's estimate) and its
 * Settings dialog on the Plugins tab (settings section "taxItaly").
 * Foreign-currency trades are valued at the ECB rates (rateBook.js): downloaded when a trade needs one (at the
 * start, every 6 hours, when the Taxes tab is read, or POST /api/taxes/rates), only while "downloadRates" is on.
 */
import config from '../../config.js';
import { defaults, validate, restore } from './settings.js';
import { realLots, paperLots } from './lots.js';
import { yearReport, yearsOf } from './year.js';
import { romeYear } from './currency.js';
import { CATEGORIES, BASKETS, SOURCES, OPEN_POINTS, RULES_CHECKED } from './rules.js';
import { RateBook, RATES_FILE } from './rateBook.js';
import { applyCarry } from './carry.js';

const CHECK_EVERY_MS = 6 * 60 * 60_000;

export default function register(api, { book = new RateBook({ file: api.config?.demo ? null : RATES_FILE }) } = {}) {
  const current = api.setting('taxItaly', { defaults: defaults(), validate, restore });
  const rates = (ccy, day) => book.lookup(ccy, day);
  let trader = null;

  const lotsFor = (money) => {
    if (!trader) return [];
    const s = current();
    const assets = Object.fromEntries(trader.assets().map((a) => [a.id, a]));
    if (money === 'paper') return paperLots(trader.paperAccount().trades, { assets, categories: s.categories, accountCcy: config.account.currency, rates });
    return realLots(trader.realTrades(), { assets, categories: s.categories, rates });
  };

  /** The rates the trades wait for (real money, and paper while it is shown). */
  const needs = () => [...lotsFor('real'), ...(current().includePaper ? lotsFor('paper') : [])].flatMap((l) => l.rateNeeds || []);
  /** Why nothing is downloaded: the switch is off, or demo mode (no network). null = downloads allowed. */
  const noDownload = () => (api.config?.demo ? 'Demo mode: the ECB rates are not downloaded' : !current().downloadRates ? 'Downloading the ECB rates is off in the plugin\'s Settings' : null);
  /** Download the missing rates (in the background unless awaited). */
  const updateRates = (force = false) => (noDownload() ? Promise.resolve({ updated: false, error: null }) : book.update(needs(), { force }));
  const ratesView = () => ({ ...book.view(), off: noDownload() });

  api.onTrader((t) => {
    trader = t;
    updateRates().catch(() => {});
    setInterval(() => updateRates().catch(() => {}), CHECK_EVERY_MS).unref?.();
  });

  /**
   * One year with the losses carried in from the years before it: every year from the first with a trade (or
   * an earlier loss, real money only) up to that one, netted in order (carry.js).
   */
  const report = (money, year) => {
    const lots = lotsFor(money);
    const years = yearsOf(lots);
    const y = Number.isInteger(year) ? year : romeYear(Date.now());
    const earlier = money === 'real' ? current().earlierLosses : [];
    const first = Math.min(y, ...years, ...earlier.map((l) => l.year + 1));
    const reports = [];
    for (let yr = first; yr <= y; yr++) reports.push(yearReport(lots, yr, current()));
    return { money, years: years.includes(y) ? years : [y, ...years].sort((a, b) => b - a), report: applyCarry(reports, earlier) };
  };

  api.route('get', '/taxes', (req, res) => {
    const money = req.query.money === 'paper' ? 'paper' : 'real';
    if (money === 'paper' && !current().includePaper) return res.status(400).json({ error: 'Paper trades are off: switch on "Also show paper trades" in the plugin\'s Settings' });
    const year = /^\d{4}$/.test(String(req.query.year || '')) ? Number(req.query.year) : undefined;
    const assets = trader ? trader.assets().map((a) => ({ id: a.id, type: a.type })) : [];
    updateRates().catch(() => {}); // a trade waiting for a rate: fetched in the background, shown at the next read
    res.json({
      exchangeRates: ratesView(),
      ...report(money, year), includePaper: current().includePaper, assets, categoriesSet: current().categories,
      rules: { checked: RULES_CHECKED, categories: CATEGORIES, baskets: BASKETS, sources: SOURCES, openPoints: OPEN_POINTS },
    });
  });

  // "Update the rates now" on the Taxes tab: waits for the download.
  api.route('post', '/taxes/rates', async (req, res) => {
    if (noDownload()) return res.status(400).json({ error: noDownload(), exchangeRates: ratesView() });
    const { updated, error } = await updateRates(true);
    res.status(error ? 502 : 200).json({ updated, error, exchangeRates: ratesView() });
  });

  // This year's real-money estimate, for the Plugins tab's "Now:" line.
  api.status('taxItaly', () => {
    const r = report('real').report;
    return { year: r.year, tax: r.tax, trades: r.lots.length, excluded: r.excluded.length };
  });

  if (api.tab) api.tab({ id: 'taxes', label: 'Taxes', order: 60 });
}
