/**
 * The Italian rules the plugin follows, for a private person resident in Italy in the regime dichiarativo
 * (foreign platforms: the person declares and pays). Every number here has its source in SOURCES; the points
 * not settled are in OPEN_POINTS and shown on the Taxes tab. Checked on RULES_CHECKED: the law changes, so
 * the rates are settings too (settings.js) and can be corrected without touching the code.
 */
export const RULES_CHECKED = '2026-12-19';

/** Where each rule comes from (shown on the Taxes tab). */
export const SOURCES = {
  tuir67: { label: 'TUIR art. 67 (redditi diversi: shares, derivatives and CFDs, forex, crypto-assets)', url: 'https://agenziaentrate.gov.it/portale/documents/20143/298850/Circolare+n19E+del+27+giugno+2014_Cir19e+del+27+06+14.pdf/429c76f6-6236-4071-79ae-65af4aadd134' },
  tuir68: { label: 'TUIR art. 68 c. 5 and c. 9-bis (losses offset gains of the same kind, carried forward 4 years if declared in the return of their year)', url: 'https://fiscomania.com/minusvalenze-finanziarie-recupero-compensazione/' },
  crypto2026: { label: 'L. 207/2024 art. 1 c. 24 (crypto 33% from 1 January 2026, no €2,000 tax-free amount), confirmed by L. 199/2025', url: 'https://www.fiscooggi.it/portale/-/legge-di-bilancio-2025-3-gli-interventi-sulle-cripto-attivit%C3%A0' },
  emt: { label: 'L. 199/2025 c. 28 (euro e-money tokens 26%)', url: 'https://www.agendadigitale.eu/documenti/cripto-attivita-cosa-cambia-nel-2026-per-tasse-e-monitoraggio-fiscale/' },
  circ30: { label: 'Agenzia delle Entrate, circolare 30/E of 27 October 2023 (crypto-assets, CFDs)', url: 'https://www.dirittobancario.it/wp-content/uploads/2023/10/Circolare-Agenzia-delle-Entrate-27-ottobre-2023-n.-30-E.pdf' },
  etf: { label: 'ETF gains are redditi di capitale, ETF losses redditi diversi: they do not offset each other', url: 'https://www.justetf.com/it/news/etf/la-fiscalita-degli-etf-in-italia.html' },
  tuir9: { label: 'TUIR art. 9 c. 2: an amount in a foreign currency at the exchange rate of its day, or else of the nearest earlier day', url: 'https://www.normattiva.it/uri-res/N2Ls?urn:nir:presidente.repubblica:decreto:1986-12-22;917~art9' },
  ecb: { label: 'ECB euro reference rates (published on TARGET working days around 16:00 CET; Banca d\'Italia uses the same rates for these currencies)', url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html' },
  fx: { label: 'Foreign-currency trades: cost at the exchange rate of the buy day, proceeds at the rate of the sell day', url: 'https://fiscoinvestimenti.it/plusvalenza-titoli-esteri-2026-quadro-rt/' },
  ivafe: { label: 'DL 201/2011 art. 19 c. 18-20 (IVAFE: financial assets held abroad, 2 per mille of the value at the end of the year or of the holding, in proportion to the days and the share; current accounts a flat 34.20 euro when the average balance is over 5,000 euro)', url: 'https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2011-12-06;201~art19' },
  ivafeHaven: { label: 'L. 213/2023 (budget law 2024): IVAFE 4 per mille for financial assets in states and territories with a privileged tax regime, from 2024', url: 'https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2023-12-30;213' },
  ivca: { label: 'L. 197/2022 art. 1 (budget law 2023): tax on crypto-assets (IVCA) 2 per mille of their value, from 2023; crypto-assets in quadro RW', url: 'https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2022-12-29;197' },
  rw: { label: 'DL 167/1990 art. 4 (quadro RW: foreign investments and crypto-assets declared each year; accounts and deposits whose highest value in the year stays under 15,000 euro are left out of the monitoring, not of IVAFE)', url: 'https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:1990-06-28;167~art4' },
  rwInstructions: { label: 'Agenzia delle Entrate, Redditi PF 2026, Fascicolo 2, quadro RW (pages 48-54 and the code table on page 66): codes, columns, IVAFE and crypto tax, monthly average exchange rates, the 12 euro minimum, payment codes', url: 'https://www.agenziaentrate.gov.it/portale/documents/d/guest/pf2_istruzioni_2026' },
  usTax: { label: 'US-Italy tax treaty art. 13: gains from selling shares are taxed only where the seller lives, so the US takes nothing from an Italian resident\'s trading gains (dividends are another matter)', url: 'https://www.irs.gov/businesses/international-businesses/italy-tax-treaty-documents' },
  stablecoin: { label: 'Crypto sold for a dollar stablecoin: treated as taxable by the careful reading; not settled', url: 'https://blog.moneyviz.it/usdt-fiscalmente-rilevante/' },
};

/**
 * Tax categories. basket = which gains and losses are netted together: 'diversi' (redditi diversi at the
 * general rate), 'crypto' (crypto-assets at the crypto rate of the year), 'emt' (euro e-money tokens),
 * 'capitale' (ETF gains: taxed on their own, losses cannot reduce them). form = where it goes in the return.
 */
export const CATEGORIES = {
  stock: { label: 'Stocks', basket: 'diversi', form: 'quadro RT (26% section)', source: 'tuir67' },
  etc: { label: 'ETCs and ETNs', basket: 'diversi', form: 'quadro RT (26% section)', source: 'tuir67' },
  etf: { label: 'ETFs', basket: 'diversi', gainBasket: 'capitale', form: 'gains: quadro RM; losses: quadro RT', source: 'etf' },
  cfd: { label: 'CFDs', basket: 'diversi', form: 'quadro RT (26% section)', source: 'circ30' },
  forex: { label: 'Forex (CFDs / rolling spot)', basket: 'diversi', form: 'quadro RT (26% section)', source: 'tuir67' },
  crypto: { label: 'Crypto-assets', basket: 'crypto', form: 'quadro RT (crypto-assets section)', source: 'crypto2026' },
  emt: { label: 'Euro stablecoins (e-money tokens)', basket: 'emt', form: 'quadro RT (crypto-assets section)', source: 'emt' },
};

export const BASKETS = {
  diversi: { label: 'Financial gains (redditi diversi)' },
  crypto: { label: 'Crypto-assets' },
  emt: { label: 'Euro stablecoins' },
  capitale: { label: 'ETF gains (redditi di capitale)' },
};

/** Default rates in %. Crypto by year: before 2023 a different regime applied (not handled here). */
export const DEFAULT_RATES = { diversi: 26, etfGains: 26, emt: 26, crypto: { 2023: 26, 2024: 26, 2025: 26, 2026: 33 } };
export const FIRST_CRYPTO_YEAR = 2023;

/** Euro e-money tokens seen as the base of a crypto pair (EURC/USDT...): category emt. */
const EURO_TOKENS = new Set(['EURC', 'EURI', 'EURCV', 'EURE', 'EUROC']);

/** The tax category of an asset: the setting for it if any, else from its type. */
export function categoryOf(asset, overrides = {}) {
  if (CATEGORIES[overrides?.[asset?.id]]) return overrides[asset.id];
  if (asset?.type === 'crypto') return EURO_TOKENS.has(String(asset.symbol || '').split('/')[0].toUpperCase()) ? 'emt' : 'crypto';
  if (asset?.type === 'cfd') return 'cfd';
  if (asset?.type === 'forex') return 'forex';
  return 'stock'; // stocks, and anything unknown: set ETFs and ETCs by hand
}

/** The rate in % for a basket in a year; crypto: the last year listed at or before it. null = not handled. */
export function rateFor(basket, year, rates = DEFAULT_RATES) {
  if (basket === 'diversi') return rates.diversi;
  if (basket === 'capitale') return rates.etfGains;
  if (basket === 'emt') return rates.emt;
  if (basket === 'crypto') {
    if (year < FIRST_CRYPTO_YEAR) return null;
    const years = Object.keys(rates.crypto).map(Number).filter((y) => y <= year).sort((a, b) => b - a);
    return years.length ? rates.crypto[years[0]] : null;
  }
  return null;
}

/**
 * Year-end duties on what is held abroad, rates in % of the value (0.2 = 2 per mille). accountFlat: euro a year
 * for a foreign current account whose average balance is over accountMinAverage. Settings can change them.
 */
export const DEFAULT_DUTY_RATES = { ivafe: 0.2, ivafeHaven: 0.4, ivca: 0.2, accountFlat: 34.2 };
export const ACCOUNT_MIN_AVERAGE = 5000; // euro: no flat IVAFE at or under it (all accounts at one bank together)
export const RW_MONITOR_MIN = 15000; // euro: accounts and deposits never above it are left out of the monitoring
export const FIRST_HAVEN_YEAR = 2024; // the 4 per mille rate applies from this year
export const FIRST_IVCA_YEAR = 2023;

/**
 * Which duty each tax category pays when held at a foreign platform. 'contract' = CFDs and forex positions:
 * they go in quadro RW for the monitoring (derivatives made abroad, code 9), but whether IVAFE applies is not
 * settled (open point), so their IVAFE counts only with the setting ivafeOnContracts.
 */
export const DUTY_OF = { stock: 'ivafe', etc: 'ivafe', etf: 'ivafe', cfd: 'contract', forex: 'contract', crypto: 'ivca', emt: 'ivca' };

/**
 * The quadro RW codes (Redditi PF 2026, Fascicolo 2, "Tabella codici investimenti all'estero e attività estere
 * di natura finanziaria"): column 3 = the kind of holding, column 1 = 1 for ownership. Settings can correct them
 * for a later year. kinds: account 1 (current accounts and deposits), stock 2 (shares of non-resident
 * companies), fund 4 (certificates and fund units issued abroad: ETFs, ETCs), contract 9 (derivatives and
 * other financial contracts made abroad: CFDs, forex), product 20 (a securities account abroad, for holdings
 * entered by hand), crypto 21 (crypto-assets).
 */
export const RW_CODES = {
  checked: true,
  possession: 1,
  kinds: { account: 1, stock: 2, fund: 4, contract: 9, product: 20, crypto: 21 },
};
const KIND_OF_CATEGORY = { stock: 'stock', etf: 'fund', etc: 'fund', cfd: 'contract', forex: 'contract', crypto: 'crypto', emt: 'crypto' };
export const rwKindOf = (category) => KIND_OF_CATEGORY[category] || 'stock';

/** A year's IVAFE or crypto tax of 12 euro or less is not paid (instructions, rows RW6 and RW8). */
export const MIN_PAYMENT = 12;
/** F24 codes: IVAFE 4043; crypto tax 1727 (balance), 1728 and 1729 (first and second advance). */
export const PAYMENT_CODES = { ivafe: '4043', ivca: '1727', ivcaAdvances: ['1728', '1729'] };

/**
 * The platforms the bot trades on, with the country of the company that holds the account for a resident of
 * Italy (column 4 of RW wants the Agenzia's country code: the tab names the country, the code is looked up in
 * the instructions' list; not needed for crypto-assets). '' = not known: set it in Settings. All are foreign intermediaries, so the person
 * pays IVAFE / IVCA; a platform marked italian in Settings (it pays the stamp duty for you) is left out.
 */
export const PLATFORM_COUNTRIES = {
  alpaca: 'United States', ibkr: 'Ireland', saxo: 'Denmark', etoro: 'Cyprus', kraken: 'Ireland',
  binance: '', webull: '', oanda: '', coinbase: 'Ireland', bitstamp: 'Luxembourg',
};

/** What the plugin can say about tax paid abroad: shown on the Taxes tab. */
export const FOREIGN_TAX = [
  { id: 'gains', text: 'Trading gains are taxed only in Italy: the platforms\' countries take no tax on them from an Italian resident, so there is no foreign tax to credit.', source: 'usTax' },
  { id: 'dividends', text: 'Dividends are not handled: a US dividend is taxed in the US (15% with the W-8BEN form) and again in Italy, with a credit. Ask the platform for its yearly statement.', source: 'usTax' },
];

/** Points the sources do not settle: shown on the Taxes tab next to the figures they touch. */
export const OPEN_POINTS = [
  { id: 'cryptoOffset', text: 'Whether crypto losses and the other financial gains (stocks, CFDs) offset each other. Off by default, so the estimate does not count on it.', source: 'circ30' },
  { id: 'cryptoCfd', text: 'Whether a CFD on a crypto-asset is taxed as a CFD (26%) or as a crypto-asset (33% from 2026). The plugin uses the CFD rate; set the asset to crypto to use the other.', source: 'circ30' },
  { id: 'stablecoin', text: 'Whether selling a crypto for USDT or USDC is a taxable sale. On by default (the careful reading).', source: 'stablecoin' },
  { id: 'emtCarry', text: 'How losses on euro stablecoins (e-money tokens) are carried forward under the 2026 rules. The plugin keeps them in their own basket for 4 years, like crypto losses.', source: 'emt' },
  { id: 'contractsIvafe', text: 'Whether CFDs and forex positions pay IVAFE. They are listed in quadro RW for the monitoring (derivatives made abroad, code 9) with no IVAFE by default; the setting "Count CFDs and forex for IVAFE" counts it at the value of the position.', source: 'rwInstructions' },
  { id: 'brokerCash', text: 'Whether the cash left on a broker account pays 2 per mille like the products, or the flat 34.20 euro of a current account. The bot does not know the cash: add it under "Holdings outside the bot".', source: 'ivafe' },
  { id: 'monthlyRate', text: 'Quadro RW wants foreign-currency values at the monthly average rates of the Agenzia\'s provvedimento. The plugin works them out as the mean of the ECB daily rates of the month, the way those averages are made: compare with the provvedimento for the year.', source: 'rwInstructions' },
  { id: 'cashAccount', text: 'Accounts with the same name in "Holdings outside the bot" are taken as accounts at one bank: their average balances, each times your share, are added up for the 5,000 euro test.', source: 'rwInstructions' },
  { id: 'holdingDays', text: 'Days held count the day of the buy and the day of the sale, at most the days of the year. Several holdings of one kind and country may be put on one quadro RW line, with the days as an average weighted by value: the plugin lists one line per holding.', source: 'rwInstructions' },
  { id: 'costMethod', text: 'Which cost method applies when a position is added to (weighted average or LIFO). The bot holds one position per asset and never adds to it, so its trades are not affected.', source: 'tuir68' },
];
