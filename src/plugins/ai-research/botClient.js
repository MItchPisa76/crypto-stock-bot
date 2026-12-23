/**
 * The bot's /api/ai/ routes seen from outside (the research script and the MCP server use it): any bot, or one
 * account behind the accounts gateway, with its AI key. Reads, backtests and the AI's own test profile, like the routes.
 */

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param url    the bot's address, e.g. https://bot.example.com or http://localhost:3000
 * @param key    the AI key (Settings dialog of the ai-research plugin)
 * @param fetch  replaced in tests
 */
export function botClient({ url, key, fetch = globalThis.fetch, sleep = wait, pollMs = 15_000, maxWaitMs = 15 * 60_000 }) {
  if (!url) throw new Error('No bot address: set BOT_URL (e.g. http://localhost:3000) or pass --url.');
  if (!key) throw new Error('No AI key: make one in the ai-research plugin\'s Settings dialog (Plugins tab) and set BOT_AI_KEY or pass --key.');
  const base = String(url).replace(/\/+$/, '');

  async function call(method, path, body) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* not JSON: e.g. a sign-in page */ }
    if (!res.ok || data?.success === false) {
      const why = data?.message || (data ? `HTTP ${res.status}` : `HTTP ${res.status}, not an answer of the bot's AI routes: check the address`);
      throw new Error(`${method} ${path}: ${why}`);
    }
    if (!data) throw new Error(`${method} ${path}: the bot did not answer with JSON: check the address`);
    return data;
  }

  return {
    account: () => call('GET', '/api/ai/account'),
    strategies: () => call('GET', '/api/ai/strategies'),
    trades: ({ asset = null, limit = 100 } = {}) => call('GET', `/api/ai/trades?${new URLSearchParams({ ...(asset ? { asset } : {}), limit: String(limit) })}`),
    profile: () => call('GET', '/api/ai/profile'),
    /** Save values in the AI's own test profile "AI tests" (never the profile in use): { changes, reset }. */
    saveProfile: (body) => call('POST', '/api/ai/profile', body),
    backtestJob: (id) => call('GET', `/api/ai/backtest/${encodeURIComponent(id)}`),

    /** Run a backtest and wait for its result (the bot answers "running" after 25 s; then this asks again). */
    async backtest(request) {
      let job = await call('POST', '/api/ai/backtest', request);
      const until = Date.now() + maxWaitMs;
      while (job.status === 'running') {
        if (Date.now() > until) throw new Error(`Backtest ${job.id} still running after ${Math.round(maxWaitMs / 60_000)} minutes`);
        await sleep(pollMs);
        job = await call('GET', `/api/ai/backtest/${encodeURIComponent(job.id)}`);
      }
      if (job.status === 'failed') throw new Error(job.error || 'Backtest failed');
      return job.result;
    },
  };
}
