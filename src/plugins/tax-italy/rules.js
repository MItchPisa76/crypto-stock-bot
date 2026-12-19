/**
 * The Italian rules the plugin follows, for a private person resident in Italy in the regime dichiarativo
 * (foreign platforms: the person declares and pays). Every number here has its source in SOURCES; the points
 * not settled are in OPEN_POINTS and shown on the Taxes tab. Checked on RULES_CHECKED: the law changes, so
 * the rates are settings too (settings.js) and can be corrected without touching the code.
 */
export const RULES_CHECKED = '2026-12-18';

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

/** Points the sources do not settle: shown on the Taxes tab next to the figures they touch. */
export const OPEN_POINTS = [
  { id: 'cryptoOffset', text: 'Whether crypto losses and the other financial gains (stocks, CFDs) offset each other. Off by default, so the estimate does not count on it.', source: 'circ30' },
  { id: 'cryptoCfd', text: 'Whether a CFD on a crypto-asset is taxed as a CFD (26%) or as a crypto-asset (33% from 2026). The plugin uses the CFD rate; set the asset to crypto to use the other.', source: 'circ30' },
  { id: 'stablecoin', text: 'Whether selling a crypto for USDT or USDC is a taxable sale. On by default (the careful reading).', source: 'stablecoin' },
  { id: 'emtCarry', text: 'How losses on euro stablecoins (e-money tokens) are carried forward under the 2026 rules. The plugin keeps them in their own basket for 4 years, like crypto losses.', source: 'emt' },
  { id: 'costMethod', text: 'Which cost method applies when a position is added to (weighted average or LIFO). The bot holds one position per asset and never adds to it, so its trades are not affected.', source: 'tuir68' },
];
