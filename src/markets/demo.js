import { cryptoRows, forexLoader } from './index.js';

/**
 * Made-up market lists for demo mode (no network): spot pairs in several quote currencies with 24 h volumes,
 * a few leveraged tokens and one inactive pair so the dialog's filters have something to hide.
 */
const COINS = [
  ['BTC', 'Bitcoin', 90000, 30], ['ETH', 'Ethereum', 3300, 18], ['SOL', 'Solana', 190, 9], ['XRP', 'XRP', 2.2, 8], ['BNB', 'BNB', 680, 4],
  ['DOGE', 'Dogecoin', 0.35, 5], ['ADA', 'Cardano', 0.9, 3], ['TRX', 'TRON', 0.25, 1.5], ['AVAX', 'Avalanche', 38, 1.4], ['LINK', 'Chainlink', 21, 1.3],
  ['DOT', 'Polkadot', 6.8, 0.7], ['LTC', 'Litecoin', 105, 0.9], ['BCH', 'Bitcoin Cash', 450, 0.6], ['NEAR', 'NEAR Protocol', 5.1, 0.5], ['UNI', 'Uniswap', 12, 0.45],
  ['ATOM', 'Cosmos', 6.5, 0.3], ['APT', 'Aptos', 9, 0.28], ['ARB', 'Arbitrum', 0.75, 0.35], ['OP', 'Optimism', 1.9, 0.22], ['PEPE', 'Pepe', 0.00002, 1.1],
  ['SHIB', 'Shiba Inu', 0.000022, 0.4], ['SUI', 'Sui', 4.1, 1], ['TON', 'Toncoin', 5.5, 0.25], ['XLM', 'Stellar', 0.4, 0.3], ['FIL', 'Filecoin', 5, 0.15],
  ['AAVE', 'Aave', 330, 0.33], ['INJ', 'Injective', 24, 0.12], ['RNDR', 'Render', 7, 0.14], ['ALGO', 'Algorand', 0.4, 0.09], ['ETC', 'Ethereum Classic', 27, 0.11],
  ['HBAR', 'Hedera', 0.28, 0.2], ['ICP', 'Internet Computer', 10, 0.08], ['JUP', 'Jupiter', 0.9, 0.1], ['WIF', 'dogwifhat', 2.4, 0.3], ['SEI', 'Sei', 0.45, 0.07],
];
const USD_VENUES = new Set(['coinbase', 'kraken']);

export function demoCryptoList(venue) {
  const quotes = USD_VENUES.has(venue) ? ['USD', 'EUR', 'USDC', 'BTC'] : ['USDT', 'USDC', 'EUR', 'BTC'];
  const markets = {};
  const tickers = {};
  const currencies = {};
  const fee = USD_VENUES.has(venue) ? (venue === 'coinbase' ? 0.012 : 0.004) : 0.001;
  const spot = (base, quote, active = true) => {
    const s = `${base}/${quote}`;
    const minCost = quote === 'BTC' ? 0.0001 : quote === 'EUR' ? 5 : venue === 'kraken' ? 0.5 : 5;
    markets[s] = { symbol: s, base, quote, spot: true, type: 'spot', active, taker: fee, maker: fee * 0.6, limits: { cost: { min: minCost }, amount: { min: null } } };
    return s;
  };
  COINS.forEach(([base, name, price, bn], i) => {
    currencies[base] = { name };
    quotes.forEach((quote, qi) => {
      if (base === 'BTC' && quote === 'BTC') return;
      if (qi >= 2 && i % (qi + 1)) return; // fewer pairs in EUR and BTC, like real exchanges
      const s = spot(base, quote);
      const px = quote === 'EUR' ? price * 0.93 : quote === 'BTC' ? price / 90000 : price;
      const share = [1, 0.25, 0.05, 0.08][qi];
      const chg = ((i * 37 + qi * 11) % 140) / 10 - 6; // -6 % .. +8 %, fixed per pair
      tickers[s] = { symbol: s, last: px, percentage: chg, high: px * (1 + Math.abs(chg) / 100 + 0.01), low: px * (1 - 0.02), quoteVolume: bn * 1e9 * share * (USD_VENUES.has(venue) ? 0.2 : 1) * (quote === 'EUR' ? 0.93 : quote === 'BTC' ? 1 / 90000 : 1) };
    });
  });
  if (!USD_VENUES.has(venue)) {
    for (const b of ['BTCUP', 'BTCDOWN', 'ETH3L']) { const s = spot(b, 'USDT'); tickers[s] = { symbol: s, last: 10, quoteVolume: 2e6 }; }
    spot('LUNA', 'USDT', false);
  }
  tickers['EUR/USDT'] = { symbol: 'EUR/USDT', last: 1.075 };
  tickers['BTC/USDT'] ||= tickers['BTC/USD'];
  return { assets: cryptoRows(venue, markets, tickers, currencies), volume: true, note: 'Demo: a made-up list of markets.' };
}

const STOCKS = [
  ['AAPL', 'Apple Inc.', 'NASDAQ'], ['MSFT', 'Microsoft Corporation', 'NASDAQ'], ['NVDA', 'NVIDIA Corporation', 'NASDAQ'], ['AMZN', 'Amazon.com, Inc.', 'NASDAQ'],
  ['GOOGL', 'Alphabet Inc. Class A', 'NASDAQ'], ['META', 'Meta Platforms, Inc.', 'NASDAQ'], ['TSLA', 'Tesla, Inc.', 'NASDAQ'], ['BRK.B', 'Berkshire Hathaway Inc. Class B', 'NYSE'],
  ['JPM', 'JPMorgan Chase & Co.', 'NYSE'], ['V', 'Visa Inc.', 'NYSE'], ['JNJ', 'Johnson & Johnson', 'NYSE'], ['WMT', 'Walmart Inc.', 'NYSE'],
  ['XOM', 'Exxon Mobil Corporation', 'NYSE'], ['MA', 'Mastercard Incorporated', 'NYSE'], ['PG', 'Procter & Gamble Company', 'NYSE'], ['HD', 'Home Depot, Inc.', 'NYSE'],
  ['KO', 'Coca-Cola Company', 'NYSE'], ['PEP', 'PepsiCo, Inc.', 'NASDAQ'], ['COST', 'Costco Wholesale Corporation', 'NASDAQ'], ['NFLX', 'Netflix, Inc.', 'NASDAQ'],
  ['AMD', 'Advanced Micro Devices, Inc.', 'NASDAQ'], ['INTC', 'Intel Corporation', 'NASDAQ'], ['DIS', 'Walt Disney Company', 'NYSE'], ['BA', 'Boeing Company', 'NYSE'],
  ['NKE', 'NIKE, Inc.', 'NYSE'], ['MCD', "McDonald's Corporation", 'NYSE'], ['CRM', 'Salesforce, Inc.', 'NYSE'], ['ORCL', 'Oracle Corporation', 'NYSE'],
  ['ADBE', 'Adobe Inc.', 'NASDAQ'], ['PYPL', 'PayPal Holdings, Inc.', 'NASDAQ'], ['UBER', 'Uber Technologies, Inc.', 'NYSE'], ['PLTR', 'Palantir Technologies Inc.', 'NASDAQ'],
  ['SPY', 'SPDR S&P 500 ETF Trust', 'ARCA'], ['QQQ', 'Invesco QQQ Trust', 'NASDAQ'], ['IWM', 'iShares Russell 2000 ETF', 'ARCA'], ['VTI', 'Vanguard Total Stock Market ETF', 'ARCA'],
];
export function demoStockList() {
  return {
    assets: STOCKS.map(([symbol, name, exchange], i) => ({ id: `alpaca:${symbol}`, symbol, base: symbol, quote: 'USD', type: 'stock', name, exchange, fractionable: i % 7 !== 3, volume24h: null, volumeUsd: null, active: true })),
    volume: false,
    note: 'Demo: a made-up list of US stocks.',
  };
}

export function demoLoaders(cryptoVenues) {
  const out = { alpaca: async () => demoStockList(), oanda: forexLoader() };
  for (const v of cryptoVenues) out[v] = async () => demoCryptoList(v);
  return out;
}
