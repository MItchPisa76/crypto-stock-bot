/**
 * The eToro card in the Configuration section of the Settings tab (keys are kept in the encrypted secrets store).
 * Keys come from eToro: Settings, Trading, API Key Management. The demo and real accounts have separate keys.
 */
const KEYS_LINK = 'https://api-portal.etoro.com';

export function etoroCard(venue) {
  return {
    id: 'etoro',
    platform: 'etoro',
    name: 'eToro',
    about: 'US stocks, ETFs and crypto through the eToro public API. The demo keys give prices, paper trading and orders on your eToro demo account. Real money needs its own keys.',
    warning: venue.warning,
    test: true,
    fields: [
      { env: 'ETORO_API_KEY', label: 'Demo API key (public key)', hint: 'eToro: Settings, Trading, API Key Management, a key for the demo (virtual) account.', link: KEYS_LINK, required: true, secret: true, apply: 'now' },
      { env: 'ETORO_USER_KEY', label: 'Demo user key (private key)', hint: 'The long user key shown with the demo API key.', link: KEYS_LINK, required: true, secret: true, apply: 'now' },
      { env: 'ETORO_FEE_PCT', kind: 'decimal', label: 'Paper fee per trade', hint: 'Optional, as a fraction (0.01 = 1%). Replaces eToro\'s own fees: 1 $ per stock order, 1% for crypto (an estimate).', secret: false, apply: 'restart' },
      { env: 'ETORO_STOCK_COMMISSION', kind: 'decimal', label: 'Stock commission per order, in dollars', hint: 'Optional: 1 is used. eToro charges 1 or 2 $ on each buy and each sell of a stock, by country and exchange; ETFs pay none (put 0 if you only trade ETFs).', secret: false, link: 'https://www.etoro.com/trading/fees/', apply: 'restart' },
      { env: 'ETORO_MIN_ORDER', kind: 'decimal', label: 'Smallest order', hint: 'Optional, in dollars: eToro\'s smallest position. Default 10.', secret: false, apply: 'now' },
      { env: 'ETORO_LIVE_API_KEY', label: 'Real-money API key (public key)', hint: 'Needed for real money only: a key for the real account (needs a verified eToro account).', link: KEYS_LINK, secret: true, apply: 'now' },
      { env: 'ETORO_LIVE_USER_KEY', label: 'Real-money user key (private key)', hint: 'The user key shown with the real-money API key.', link: KEYS_LINK, secret: true, apply: 'now' },
    ],
  };
}
