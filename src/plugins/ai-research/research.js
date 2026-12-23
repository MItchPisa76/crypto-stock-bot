/**
 * The research loop (npm run ai-research): an AI proposes strategy values for one asset, the bot backtests
 * them (its /api/ai/ routes), the results go back to the AI, round after round. Nothing the bot runs is changed:
 * the report lists the best values found; with saveProfile the best one goes into the AI's own test profile
 * "AI tests", which the owner may switch to (paper) in the top bar.
 *
 * Ranking (scoreOf): Sharpe ratio on the whole period, only for results with at least MIN_TRADES trades that
 * also made money in the recent third (the latest part of the history, a check against overfitting).
 */

export const MIN_TRADES = 20;

export const SYSTEM = `You are a careful quantitative researcher helping tune a long-only paper-trading bot.
You propose strategy option values to backtest on one asset; the bot runs them and tells you the results.
Rules:
- Use only strategies and option keys from the catalog, inside their min/max and choices. Signal options (position signals) work with every strategy; each signal group has an on/off option first.
- risk may set stopLossPct, stopAtrMult, takeProfitPct, trailingStopPct, takeProfitRunPct (fractions: 0.02 = 2%).
- Change a few values at a time and learn from the results; do not repeat a tried set.
- Prefer results with many trades that also hold up in the recent third and beat buy and hold; avoid overfitting.
Answer only with JSON: {"candidates": [{"strategy": "<name>", "values": {...}, "risk": {...}, "why": "<one sentence>"}], "note": "<what you learned so far>", "done": false}
Set "done": true with no candidates when more tests are unlikely to help.`;

const r2 = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

/** The few numbers of a result row an AI and a person compare. */
export function brief(m = {}) {
  return { returnPct: r2(m.totalReturnPct), maxDrawdownPct: r2(m.maxDrawdownPct), sharpe: r2(m.sharpe), profitFactor: r2(m.profitFactor), trades: m.trades ?? 0, winRatePct: r2(m.winRatePct) };
}

/** Higher is better; -Infinity = not good enough to rank (too few trades, or lost money recently). */
export function scoreOf(entry) {
  if (!entry?.full || entry.error) return -Infinity;
  if ((entry.full.trades ?? 0) < MIN_TRADES) return -Infinity;
  if (!(entry.recent?.returnPct > 0) || !(entry.full.returnPct > 0)) return -Infinity;
  return entry.full.sharpe ?? -Infinity;
}

/** The candidates of an AI answer, cleaned: at most `max`, each { strategy, values, risk, why }. */
export function candidatesOf(answer, max) {
  const list = Array.isArray(answer?.candidates) ? answer.candidates : [];
  return list.slice(0, max).filter((c) => c && typeof c === 'object').map((c) => ({
    strategy: String(c.strategy || ''),
    values: c.values && typeof c.values === 'object' ? c.values : {},
    risk: c.risk && typeof c.risk === 'object' ? c.risk : {},
    why: String(c.why || '').slice(0, 300),
  }));
}

/** The catalog cut down to what the AI needs: the chosen strategy (or all), and the signals. */
export function catalogFor(catalog, strategy) {
  const strategies = (catalog.strategies || []).filter((s) => !strategy || s.name === strategy).map(({ assets, ...s }) => s);
  return { strategies, signals: catalog.signals };
}

/** The prompt of one round: the asset, what it uses now, the catalog and everything tried so far. */
export function roundPrompt({ asset, catalog, baseline, tried, trades, round, rounds, perRound }) {
  return JSON.stringify({
    task: `Round ${round} of ${rounds}: propose up to ${perRound} new candidates to backtest on ${asset.id}.`,
    asset: { id: asset.id, type: asset.type, timeframe: asset.timeframe, strategyNow: asset.strategy, valuesNow: asset.values, riskNow: asset.risk },
    baseline,
    recentTrades: trades,
    tried,
    catalog,
  });
}

/**
 * Run the research.
 * @param bot     botClient(...)
 * @param llm     makeLlm(...)
 * @param log     (line) => void
 */
export async function runResearch({ bot, llm, asset: assetId, strategy = null, days = 365, rounds = 5, perRound = 3, saveProfile = false, log = () => {} }) {
  const account = await bot.account();
  const asset = account.assets.find((a) => a.id === assetId);
  if (!asset) throw new Error(`Unknown asset "${assetId}". This account has: ${account.assets.map((a) => a.id).join(', ') || 'no assets'}`);
  const catalog = catalogFor(await bot.strategies(), strategy);
  if (!catalog.strategies.length) throw new Error(`Unknown strategy "${strategy}"`);
  const trades = (await bot.trades({ asset: assetId, limit: 30 })).trades;

  log(`Baseline: ${assetId}, ${days} days, ${strategy || 'every strategy'} with the values in use now`);
  const base = await bot.backtest({ asset: assetId, days, strategy: strategy || 'all' });
  const baseline = {
    timeframe: base.timeframe, candles: base.candles,
    rows: base.rows.map((r) => ({ strategy: r.name, full: brief(r.metrics), recent: brief(r.recent), exits: r.metrics.exitReasons })),
    buyAndHold: base.buyAndHold ? { full: brief(base.buyAndHold.metrics), recent: brief(base.buyAndHold.recent) } : null,
  };
  for (const r of baseline.rows) log(`  ${r.strategy}: ${line(r)}`);

  const tried = [];
  let note = '';
  for (let round = 1; round <= rounds; round++) {
    let answer;
    try {
      answer = await llm.ask(SYSTEM, roundPrompt({ asset, catalog, baseline, tried, trades, round, rounds, perRound }));
    } catch (err) {
      if (!tried.length) throw err; // nothing found yet: the error is the whole answer
      // e.g. the free tier's request limit: keep what the earlier rounds found instead of losing it
      note = `Stopped at round ${round}: ${err.message}`;
      log(note);
      break;
    }
    note = String(answer?.note || note);
    const candidates = candidatesOf(answer, perRound);
    if (answer?.done || !candidates.length) { log(`Round ${round}: the AI has nothing more to try.${note ? ` ${note}` : ''}`); break; }
    for (const c of candidates) {
      const entry = { round, ...c };
      try {
        const res = await bot.backtest({ asset: assetId, days, strategy: c.strategy, values: c.values, risk: c.risk });
        const row = res.rows[0];
        Object.assign(entry, { full: brief(row.metrics), recent: brief(row.recent), exits: row.metrics.exitReasons });
      } catch (err) {
        entry.error = err.message; // goes back to the AI, which can correct itself
      }
      tried.push(entry);
      log(`Round ${round}: ${c.strategy} ${JSON.stringify(c.values)}${Object.keys(c.risk).length ? ` risk ${JSON.stringify(c.risk)}` : ''} -> ${entry.error ? `error: ${entry.error}` : line(entry)}`);
    }
  }

  const best = tried.filter((t) => scoreOf(t) > -Infinity).sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, 3);
  let saved = null;
  if (saveProfile && best[0]) {
    // only the strategy and its option values: stops and targets (risk) are account settings, not part of a profile
    await bot.saveProfile({ changes: { assets: { [assetId]: { strategy: best[0].strategy, values: best[0].values } } } });
    saved = `The best values were saved for ${assetId} in the strategy profile "AI tests" (not in use: switch to it in the top bar to try it).${Object.keys(best[0].risk).length ? ' Its stop and target values are not part of a profile: set them on the Settings tab if you want them.' : ''}`;
    log(saved);
  }
  return {
    at: new Date().toISOString(),
    asset: assetId, days, strategy, provider: llm.provider, model: llm.model,
    baseline, tried, best, note, saved,
    notes: [
      `Ranked by Sharpe ratio among results with at least ${MIN_TRADES} trades that made money both on the whole period and in the recent third.`,
      'Nothing the bot runs was changed. To use values, switch to the "AI tests" profile (with --save-profile) or set them on the Strategies tab.',
      'Values tuned on one history can fail on the next: check them with npm run walkforward before trusting them.',
    ],
  };
}

/** One result in a line, for the terminal. */
export function line(e) {
  const f = e.full || {};
  const r = e.recent || {};
  return `return ${f.returnPct}% (recent ${r.returnPct}%), drawdown ${f.maxDrawdownPct}%, Sharpe ${f.sharpe}, ${f.trades} trades`;
}
