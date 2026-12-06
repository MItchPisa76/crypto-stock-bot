import { EVENT_TYPES } from './assess.js';

/**
 * Scores headlines without any API: word lists for sentiment, the event type from key phrases,
 * relevance from whether the headline names the asset, and the date of a scheduled event when the
 * headline gives one ("on Jan 30", "Thursday", "tomorrow"). Free, instant and repeatable, but much
 * cruder than Claude: it reads words, not meaning ("fails to beat" still counts "beat" a little).
 * Same interface as ClaudeScorer: configured, score(pairs) -> Map, status().
 */

// [pattern, weight]: positive weights are good for a long position, negative bad
const WORDS = [
  [/\b(beats?|tops?|exceeds?|surpass(es)?)\b.{0,30}\b(estimates?|expectations?|forecasts?|views?)\b/, 2],
  [/\b(misses|missed|miss|falls? short|below)\b.{0,30}\b(estimates?|expectations?|forecasts?|views?)\b/, -2],
  [/\b(fails?|failed) to\b/, -1.5],
  [/\braises?\b.{0,20}\b(guidance|outlook|forecast|dividend)\b/, 2],
  [/\b(cuts?|lowers?|slashes|withdraws?)\b.{0,20}\b(guidance|outlook|forecast|dividend)\b/, -2],
  [/\b(record high|all[- ]time high|record (profit|revenue|sales))\b/, 2],
  [/\b(soar\w*|surg\w*|skyrocket\w*|rall(y|ies|ied)|jump\w*|spik\w*)\b/, 1.5],
  [/\b(gains?|rises?|rising|climbs?|advances?|rebounds?|up \d)/, 1],
  [/\b(plung\w*|plummet\w*|crash\w*|collaps\w*|tank(s|ed)?|nosediv\w*)\b/, -2],
  [/\b(falls?|fell|drops?|dropped|slid(es)?|slump\w*|tumbl\w*|sinks?|sank|declin\w*|down \d)/, -1],
  [/\b(sell-?off|selloff|rout|panic)\b/, -1.5],
  [/\bupgrade[sd]?\b|\boutperform\b|\boverweight\b|\bbuy rating\b/, 1.5],
  [/\bdowngrade[sd]?\b|\bunderperform\b|\bunderweight\b|\bsell rating\b/, -1.5],
  [/\b(strong|robust|solid|better[- ]than[- ]expected|upbeat|bullish|optimis\w*)\b/, 1],
  [/\b(weak|soft|disappoint\w*|worse[- ]than[- ]expected|gloomy|bearish|pessimis\w*|concerns?|fears?|worr\w*)\b/, -1],
  [/\b(profit|earnings|revenue|sales) (rises?|grows?|jumps?|climbs?|increases?)\b/, 1.5],
  [/\b(loss|losses|deficit)\b|\b(profit|earnings|revenue|sales) (falls?|drops?|declines?|shrinks?)\b/, -1.5],
  [/\b(approv(al|es|ed)|green ?light\w*|wins?|won|awarded|secures?)\b/, 1.5],
  [/\b(reject\w*|denied|denies|blocks?|blocked)\b/, -1.5],
  [/\b(buybacks?|share repurchase|dividend (hike|increase))\b/, 1.5],
  [/\b(partner(s|ship)?|teams up|collaborat\w*|adopt\w*|integrat\w*|expands?|expansion)\b/, 0.8],
  [/\b(inflows?)\b/, 1], [/\b(outflows?)\b/, -1],
  [/\b(launch\w*|unveil\w*|debut\w*)\b/, 0.5],
  [/\b(lawsuit|sues|sued|class action|subpoena|charged|charges|indict\w*|probe|investigat\w*)\b/, -1.5],
  [/\b(fraud|ponzi|scam|embezzl\w*|manipulat\w*|misled|irregularit\w*)\b/, -2.5],
  [/\b(hack\w*|exploit\w*|breach\w*|drained|stolen|heist|attack\w*)\b/, -2.5],
  [/\b(bankrupt\w*|chapter 11|insolven\w*|default(s|ed)?|liquidat\w*)\b/, -2.5],
  [/\bdelist\w*/, -2.5],
  [/\b(ban(s|ned)?|crackdown|sanction\w*|fines?|fined|penalt\w*)\b/, -1.5],
  [/\b(layoffs?|lays? off|job cuts|recall\w*|halt\w*|paus(e|es|ed)|suspend\w*|outage|resign\w*|steps? down)\b/, -1.2],
  [/\b(short sellers?|short report)\b/, -1.5],
];

// first match wins, so the specific types come first
const EVENTS = [
  ['security_breach', /\b(hack(s|ed|ers?)?|exploit(s|ed)?|breach(es|ed)?|drained|stolen|heist)\b/],
  ['bankruptcy', /\b(bankrupt\w*|chapter 11|insolven\w*|liquidation)\b/],
  ['fraud', /\b(fraud\w*|ponzi|embezzl\w*|accounting irregularit\w*|scam)\b/],
  ['delisting', /\bdelist\w*/],
  ['central_bank', /\b(fed|fomc|federal reserve|ecb|bank of (england|japan|canada)|central bank|rate (cut|hike|decision)s?|interest rates?|powell|lagarde)\b/],
  ['token_unlock', /\b(token )?unlock(s|ed)?\b/],
  ['earnings', /\b(earnings|quarterly (results|report)|q[1-4] (results|earnings|revenue|profit|sales)|eps|(first|second|third|fourth)[- ]quarter (results|profit|revenue|earnings))\b/],
  ['guidance', /\b(guidance|outlook|forecasts?)\b/],
  ['lawsuit', /\b(lawsuit|sues|sued|class action|court|judge|jury|settlement)\b/],
  ['merger_acquisition', /\b(acquir(e|es|ed|ing)|acquisition|merger|merges?|takeover|buyout|to buy)\b/],
  ['regulation', /\b(sec|cftc|ftc|doj|regulat\w*|ban(s|ned)?|approv(al|es|ed)|antitrust|probe|investigat\w*|subpoena|licen[cs]e|lawmakers?|bill|congress)\b/],
  ['listing', /\b(lists|listing|to list|listed on|joins? (the )?s&p)\b/],
  ['outage', /\b(outage|disruption|downtime|halts? (withdrawals|trading|deposits)|(withdrawals|trading|deposits) (halted|paused|suspended))\b/],
  ['analyst_rating', /\b(upgrade[sd]?|downgrade[sd]?|price target|initiat\w* coverage|outperform|underperform|overweight|underweight|analysts?)\b/],
  ['partnership', /\b(partner(s|ship)?|collaborat\w*|teams up|alliance)\b/],
  ['product', /\b(launch\w*|unveil\w*|introduc\w*|rolls? out|releases?|new (product|model|chip|phone|feature))\b/],
  ['macro', /\b(inflation|cpi|ppi|jobs report|payrolls|gdp|unemployment|recession|tariffs?|retail sales)\b/],
];

// events that are usually announced ahead with a date
const SCHEDULED = new Set(['earnings', 'central_bank', 'token_unlock', 'guidance', 'macro', 'listing', 'delisting']);

// coin names, so "Bitcoin rallies" is about BTC even without the ticker
const COINS = {
  BTC: ['bitcoin'], ETH: ['ethereum', 'ether'], SOL: ['solana'], XRP: ['xrp', 'ripple'], ADA: ['cardano'],
  DOGE: ['dogecoin'], BNB: ['bnb', 'binance coin'], AVAX: ['avalanche'], DOT: ['polkadot'], LINK: ['chainlink'],
  LTC: ['litecoin'], MATIC: ['polygon'], POL: ['polygon'], TRX: ['tron'], SHIB: ['shiba inu'], TON: ['toncoin'],
  ATOM: ['cosmos'], XLM: ['stellar'], BCH: ['bitcoin cash'], UNI: ['uniswap'], NEAR: ['near protocol'],
  APT: ['aptos'], ARB: ['arbitrum'], OP: ['optimism'], SUI: ['sui'], PEPE: ['pepe'], USDT: ['tether'], USDC: ['usd coin'],
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_MS = 86_400_000;
const round = (v) => Math.round(v * 100) / 100;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Sum of word weights in a text. */
function wordScore(text) {
  let sum = 0;
  for (const [re, w] of WORDS) if (re.test(text)) sum += w;
  return sum;
}

/** How much a text is about `key`: its ticker ($AAPL, AAPL) or, for a coin, its name. */
function mentions(text, raw, key, assetType) {
  if (new RegExp(`(^|[^A-Za-z0-9])\\$?${esc(key)}([^A-Za-z0-9]|$)`).test(raw)) return true; // tickers are matched in capitals
  return assetType === 'crypto' && (COINS[key] || []).some(n => new RegExp(`\\b${esc(n)}\\b`).test(text));
}

/** Date of a scheduled event named in the text, from the publication time; null when none. Noon UTC (the hour is rarely given). */
export function eventDate(text, publishedAt) {
  const pub = new Date(publishedAt);
  const noon = (y, m, d) => Date.UTC(y, m, d, 12);
  const md = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? (\d{1,2})(st|nd|rd|th)?\b/);
  if (md) {
    const m = MONTHS.indexOf(md[1].slice(0, 3));
    const d = Number(md[2]);
    if (d >= 1 && d <= 31) {
      let t = noon(pub.getUTCFullYear(), m, d);
      if (t < publishedAt - 60 * DAY_MS) t = noon(pub.getUTCFullYear() + 1, m, d); // "Jan 5" written in December
      return t;
    }
  }
  if (/\btomorrow\b/.test(text)) return noon(pub.getUTCFullYear(), pub.getUTCMonth(), pub.getUTCDate() + 1);
  if (/\b(today|tonight|later today|this (morning|afternoon|evening))\b/.test(text)) return noon(pub.getUTCFullYear(), pub.getUTCMonth(), pub.getUTCDate());
  const wd = text.match(/\b(?:on|this|next|before|after|ahead of) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (wd) {
    const ahead = ((DAYS.indexOf(wd[1]) - pub.getUTCDay() + 7) % 7) || 7;
    return noon(pub.getUTCFullYear(), pub.getUTCMonth(), pub.getUTCDate() + ahead);
  }
  return null;
}

/** Score one (headline, asset) pair. */
export function keywordScore({ key, assetType = 'stock', headline, summary = '', publishedAt, keyCount = 1 }) {
  const h = String(headline || '');
  const s = String(summary || '');
  const hl = h.toLowerCase();
  const sl = s.toLowerCase();
  const sentiment = round(Math.tanh((wordScore(hl) + 0.5 * wordScore(sl)) / 3));
  // tagged by the news source for this asset; more if the headline names it, less if it is one of many
  const relevance = mentions(hl, h, key, assetType) ? 0.9
    : mentions(sl, s, key, assetType) ? 0.6
      : keyCount <= 1 ? 0.5 : keyCount <= 3 ? 0.35 : 0.2;
  const event = (EVENTS.find(([, re]) => re.test(hl)) || EVENTS.find(([, re]) => re.test(sl)) || ['other'])[0];
  const eventAt = SCHEDULED.has(event) ? eventDate(hl, publishedAt) : null;
  return { sentiment, relevance, event: EVENT_TYPES.includes(event) ? event : 'other', eventAt };
}

export class KeywordScorer {
  constructor() {
    this.name = 'keywords';
    this.model = 'built-in keyword rules';
    this.usage = { requests: 0, scored: 0 };
    this.lastError = null;
  }

  get configured() { return true; }
  get paid() { return false; }

  async score(pairs) {
    const out = new Map();
    for (const p of pairs) out.set(p.ref, { ...keywordScore(p), by: this.name });
    this.usage.requests++;
    this.usage.scored += out.size;
    return out;
  }

  status() {
    return { name: this.name, configured: true, model: this.model, usage: { ...this.usage }, lastError: null };
  }
}
