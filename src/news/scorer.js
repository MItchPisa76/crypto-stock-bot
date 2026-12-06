import { EVENT_TYPES } from './assess.js';
import { KeywordScorer } from './keywords.js';

/**
 * Scores headlines with the Claude API: sentiment (-1..1) for the asset, relevance (0..1),
 * event type and the date of a scheduled event the headline names.
 *
 * One request scores a batch of (headline, asset) pairs, with a JSON schema as the output format.
 * The client comes from @anthropic-ai/sdk (loaded on first use, so the bot starts without it when
 * news is off); tests pass a fake client.
 */

const SYSTEM = `You score financial news headlines for a trading bot that only buys (long only) and holds for hours to days.

For each item you get an asset (a stock symbol or a coin) and a headline with an optional summary and its publication time. Return one score per item, with the same ref:
- sentiment: from -1 (clearly bad for this asset's price in the next days) through 0 (neutral or mixed) to +1 (clearly good). Judge the effect on THIS asset, not on the market in general.
- relevance: from 0 (not about this asset, or only names it in a list) to 1 (the headline is mainly about this asset).
- event: the one type that fits best: ${EVENT_TYPES.join(', ')}. Use "central_bank" for interest-rate decisions and central bank meetings, "security_breach" for hacks and exploits, "regulation" for laws, bans, approvals and regulator actions, "macro" for economy-wide data such as inflation or jobs.
- eventAt: if the headline names a scheduled event with a date (an earnings release, a rate decision, a token unlock), its date and time as ISO 8601 in UTC; otherwise an empty string. Use the publication time to resolve words like "tomorrow" or "Thursday".

Judge only from the text and the publication time. Do not use anything you may know about what happened after that time.`;

const SCHEMA = {
  type: 'object',
  properties: {
    scores: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ref: { type: 'string' },
          sentiment: { type: 'number' },
          relevance: { type: 'number' },
          event: { type: 'string', enum: EVENT_TYPES },
          eventAt: { type: 'string' },
        },
        required: ['ref', 'sentiment', 'relevance', 'event', 'eventAt'],
        additionalProperties: false,
      },
    },
  },
  required: ['scores'],
  additionalProperties: false,
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
const MAX_SUMMARY = 1000; // Alpaca summaries are a few sentences; longer ones are cut here

export class ClaudeScorer {
  /**
   * @param opts { model, effort }
   * @param client an Anthropic client (default: new Anthropic(), which reads ANTHROPIC_API_KEY or an `ant auth login` profile)
   */
  constructor({ model, effort = 'low', client = null }) {
    this.name = 'claude';
    this.model = model;
    this.effort = effort;
    this.client = client;
    this.usage = { requests: 0, inputTokens: 0, outputTokens: 0, scored: 0, refused: 0, failed: 0 };
    this.lastError = null;
  }

  get configured() {
    return !!this.client || !!process.env.ANTHROPIC_API_KEY || !!process.env.ANTHROPIC_AUTH_TOKEN;
  }

  get paid() { return true; }

  async #client() {
    if (!this.client) {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      this.client = new Anthropic();
    }
    return this.client;
  }

  /**
   * @param pairs [{ ref, key, assetType, headline, summary, publishedAt }]
   * Returns Map ref -> { sentiment, relevance, event, eventAt (ms|null) }. Pairs missing from the
   * answer (or a refused request) are left out, so they can be retried or skipped.
   */
  async score(pairs) {
    if (!pairs.length) return new Map();
    const client = await this.#client();
    const items = pairs.map(p => ({
      ref: p.ref,
      asset: `${p.key} (${p.assetType === 'crypto' ? 'cryptocurrency' : 'stock'})`,
      published: new Date(p.publishedAt).toISOString(),
      headline: p.headline,
      ...(p.summary ? { summary: p.summary.length > MAX_SUMMARY ? `${p.summary.slice(0, MAX_SUMMARY)}…` : p.summary } : {}),
    }));

    this.usage.requests++;
    let response;
    try {
      response = await client.beta.messages.create({
        model: this.model,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default', // a declined request is re-run on Anthropic's recommended fallback model
        output_config: { effort: this.effort, format: { type: 'json_schema', schema: SCHEMA } },
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: `Score these ${items.length} items:\n${JSON.stringify(items, null, 1)}` }],
      });
    } catch (err) {
      this.usage.failed += pairs.length;
      this.lastError = { message: describeError(err), at: Date.now() };
      throw new Error(this.lastError.message);
    }

    this.usage.inputTokens += (response.usage?.input_tokens || 0) + (response.usage?.cache_read_input_tokens || 0) + (response.usage?.cache_creation_input_tokens || 0);
    this.usage.outputTokens += response.usage?.output_tokens || 0;

    if (response.stop_reason === 'refusal') {
      this.usage.refused += pairs.length;
      this.lastError = { message: `Claude declined to score ${pairs.length} headline(s)${response.stop_details?.category ? ` (${response.stop_details.category})` : ''}`, at: Date.now() };
      return new Map();
    }
    if (response.stop_reason === 'max_tokens') {
      this.usage.failed += pairs.length;
      this.lastError = { message: 'The answer was cut off: lower NEWS_BATCH_SIZE', at: Date.now() };
      return new Map();
    }

    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      this.usage.failed += pairs.length;
      this.lastError = { message: 'Claude returned an answer that is not valid JSON', at: Date.now() };
      return new Map();
    }

    const wanted = new Set(pairs.map(p => p.ref));
    const out = new Map();
    for (const s of parsed.scores || []) {
      if (!wanted.has(s.ref) || out.has(s.ref)) continue;
      const eventAt = s.eventAt ? Date.parse(s.eventAt) : NaN;
      out.set(s.ref, {
        sentiment: clamp(s.sentiment, -1, 1),
        relevance: clamp(s.relevance, 0, 1),
        event: EVENT_TYPES.includes(s.event) ? s.event : 'other',
        eventAt: Number.isFinite(eventAt) ? eventAt : null,
        by: this.name,
      });
    }
    this.usage.scored += out.size;
    this.usage.failed += pairs.length - out.size;
    this.lastError = null;
    return out;
  }

  status() {
    return { name: this.name, configured: this.configured, model: this.model, effort: this.effort, usage: { ...this.usage }, lastError: this.lastError };
  }
}

/** Plain-language API error (typed SDK errors carry a status). */
function describeError(err) {
  const status = err?.status;
  if (status === 401) return 'Claude API key not accepted (check ANTHROPIC_API_KEY)';
  if (status === 403) return 'Claude API: this key may not use that model (check NEWS_MODEL)';
  if (status === 404) return `Claude API: model not found (check NEWS_MODEL)`;
  if (status === 429) return 'Claude API rate limit reached: scoring resumes on the next refresh';
  if (status === 529 || status >= 500) return `Claude API is busy or unavailable (${status})`;
  if (status === 400) return `Claude API refused the request: ${err.message}`;
  if (/api key|apiKey|authentication/i.test(err?.message || '')) return 'No Claude API key: set ANTHROPIC_API_KEY';
  return `Claude API error: ${err?.message || err}`;
}

export const SCORER_CHOICES = ['auto', 'claude', 'keywords'];

/**
 * Which scorer a choice means: "claude" (needs ANTHROPIC_API_KEY), "keywords" (built-in rules, free),
 * or "auto": Claude when a key is set, otherwise the keyword rules.
 */
export function pickScorer(choice, scorers) {
  if (choice === 'claude') return scorers.claude;
  if (choice === 'keywords') return scorers.keywords;
  return scorers.claude.configured ? scorers.claude : scorers.keywords;
}

/** Both scorers, for code that lets the choice change at runtime. */
export function makeScorers(opts) {
  return { claude: new ClaudeScorer({ model: opts.model, effort: opts.effort }), keywords: new KeywordScorer() };
}
