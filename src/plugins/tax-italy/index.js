/**
 * tax-italy plugin: Italian taxes on the bot's trades, for a private person resident in Italy who declares
 * them on their own (regime dichiarativo). Display only: it reads closed trades through the trader handle and
 * never places, changes or blocks an order.
 *
 * Shows in: the Taxes tab (GET /api/taxes), the status field "taxItaly" (this year's estimate) and its
 * Settings dialog on the Plugins tab (settings section "taxItaly").
 * Foreign-currency trades are valued at the ECB rates (rateBook.js): downloaded when a trade needs one (at the
 * start, every 6 hours, when the Taxes tab is read, or POST /api/taxes/rates), only while "downloadRates" is on.
 * Year-end duties (duties.js): IVAFE / IVCA and the quadro RW lines of the bot's real holdings (holdings.js) and
 * of the holdings entered by hand; the 31 December prices come from the platforms' daily candles (prices.js,
 * never in demo mode). GET /api/taxes/export?year=&part=trades|holdings = the year as a CSV file.
 */
import config from '../../config.js';
import { defaults, validate, restore } from './settings.js';
import { realLots, paperLots } from './lots.js';
import { yearReport, yearsOf } from './year.js';
import { romeYear } from './currency.js';
import { RW_CODES, FOREIGN_TAX, PLATFORM_COUNTRIES, DEFAULT_DUTY_RATES, PAYMENT_CODES } from './rules.js';
import { CATEGORIES, BASKETS, SOURCES, OPEN_POINTS, RULES_CHECKED } from './rules.js';
import { RateBook, RATES_FILE } from './rateBook.js';
import { applyCarry } from './carry.js';
import { realHoldings } from './holdings.js';
import { dutiesReport } from './duties.js';
import { PriceBook, PRICES_FILE } from './prices.js';
import { tradesCsv, holdingsCsv } from './export.js';
import { romeDay } from './currency.js';
import { fetchClosedCandles } from '../../exchange/data.js';

const CHECK_EVERY_MS = 6 * 60 * 60_000;

export default function register(api, {
  book = new RateBook({ file: api.config?.demo ? null : RATES_FILE }),
  priceBook = new PriceBook({ file: api.config?.demo ? null : PRICES_FILE, fetchCandles: fetchClosedCandles }),
} = {}) {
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

  const holdingsNow = () => {
    if (!trader) return [];
    const assets = Object.fromEntries(trader.assets().map((a) => [a.id, a]));
    return realHoldings(trader.realTrades(), { assets, categories: current().categories });
  };
  /** The year-end duties of one year (real money only: the paper account holds nothing abroad). */
  const duties = (year) => dutiesReport(holdingsNow(), year, {
    today: romeDay(Date.now()),
    prices: (id, day) => priceBook.lookup(id, day),
    monthRates: (ccy, day, opts) => book.monthAverage(ccy, day, opts),
    livePrice: (id) => trader?.assetState(id)?.lastPrice ?? null,
    settings: current(),
  });
  /** The duties' needs for the years with a holding: prices to download, rates to download. */
  const dutyNeeds = () => {
    const years = new Set(holdingsNow().flatMap((h) => {
      const to = romeYear(h.sellAt ?? Date.now());
      return Array.from({ length: to - romeYear(h.buyAt) + 1 }, (_, i) => romeYear(h.buyAt) + i);
    }));
    const excluded = [...years].flatMap((y) => duties(y).excluded);
    return { prices: excluded.flatMap((e) => e.needs?.prices || []), rates: excluded.flatMap((e) => e.needs?.rates || []) };
  };
  const updatePrices = () => {
    if (api.config?.demo || !trader) return Promise.resolve({ updated: false, error: null });
    const ids = Object.fromEntries(trader.assets().map((a) => [a.id, a]));
    return priceBook.update(dutyNeeds().prices, (id) => ids[id] || null);
  };

  /** The rates the trades and the year-end values wait for (real money, and paper while it is shown). */
  const needs = () => [
    ...[...lotsFor('real'), ...(current().includePaper ? lotsFor('paper') : [])].flatMap((l) => l.rateNeeds || []),
    ...dutyNeeds().rates,
  ];
  /** Why nothing is downloaded: the switch is off, or demo mode (no network). null = downloads allowed. */
  const noDownload = () => (api.config?.demo ? 'Demo mode: the ECB rates are not downloaded' : !current().downloadRates ? 'Downloading the ECB rates is off in the plugin\'s Settings' : null);
  /** Download the missing rates (in the background unless awaited). */
  const updateRates = (force = false) => (noDownload() ? Promise.resolve({ updated: false, error: null }) : book.update(needs(), { force }));
  const ratesView = () => ({ ...book.view(), off: noDownload() });

  api.onTrader((t) => {
    trader = t;
    const check = () => { updatePrices().then(() => updateRates()).catch(() => {}); };
    check();
    setInterval(check, CHECK_EVERY_MS).unref?.();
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
    // A trade or a holding waiting for a price or a rate: fetched in the background, shown at the next read.
    updatePrices().then(() => updateRates()).catch(() => {});
    const r = report(money, year);
    res.json({
      exchangeRates: ratesView(),
      ...r,
      duties: money === 'real' ? { ...duties(r.report.year), pricesError: priceBook.error, pricesOff: api.config?.demo ? 'Demo mode: the year-end prices are not downloaded' : null } : null, includePaper: current().includePaper, assets, categoriesSet: current().categories,
      rules: { checked: RULES_CHECKED, categories: CATEGORIES, baskets: BASKETS, sources: SOURCES, openPoints: OPEN_POINTS, foreignTax: FOREIGN_TAX, rwCodes: RW_CODES, platformCountries: PLATFORM_COUNTRIES, dutyRates: DEFAULT_DUTY_RATES, paymentCodes: PAYMENT_CODES },
    });
  });

  // The year as a CSV file, for an adviser: part=trades (the sales) or holdings (quadro RW, IVAFE, IVCA).
  api.route('get', '/taxes/export', (req, res) => {
    const money = req.query.money === 'paper' ? 'paper' : 'real';
    const part = req.query.part === 'holdings' ? 'holdings' : 'trades';
    if (money === 'paper' && (part === 'holdings' || !current().includePaper)) return res.status(400).json({ error: part === 'holdings' ? 'The holdings are real money only' : 'Paper trades are off: switch on "Also show paper trades" in the plugin\'s Settings' });
    const year = /^\d{4}$/.test(String(req.query.year || '')) ? Number(req.query.year) : romeYear(Date.now());
    const body = part === 'holdings' ? holdingsCsv(duties(year)) : tradesCsv(report(money, year).report);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="taxes-${year}-${part}${money === 'paper' ? '-paper' : ''}.csv"`);
    res.send(`\ufeff${body}`); // the mark lets a spreadsheet read the accents as UTF-8
  });

  // "Update the rates now" on the Taxes tab: waits for the download.
  api.route('post', '/taxes/rates', async (req, res) => {
    if (noDownload()) return res.status(400).json({ error: noDownload(), exchangeRates: ratesView() });
    await updatePrices().catch(() => {});
    const { updated, error } = await updateRates(true);
    res.status(error ? 502 : 200).json({ updated, error, exchangeRates: ratesView() });
  });

  // This year's real-money estimate, for the Plugins tab's "Now:" line.
  api.status('taxItaly', () => {
    const r = report('real').report;
    return { year: r.year, tax: r.tax, trades: r.lots.length, excluded: r.excluded.length, duties: duties(r.year).total };
  });

  if (api.tab) api.tab({ id: 'taxes', label: 'Taxes', order: 60 });
}
