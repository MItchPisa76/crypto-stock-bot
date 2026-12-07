const f2 = (v, d = 2) => (v === null || v === undefined ? 'n/a' : v === Infinity ? 'inf' : Number(v).toFixed(d));
const pct = (v, d = 2) => (v === null || v === undefined ? 'n/a' : `${Number(v).toFixed(d)}%`);
const date = (ts) => new Date(ts).toISOString().slice(0, 10);

export function printMetrics(m, title = 'RESULTS') {
  const rows = [
    ['Period', `${f2(m.years, 2)} years, ${m.candles} candles`],
    ['Start -> final equity', `${f2(m.startingEquity)} $ -> ${f2(m.finalEquity)} $`],
    ['Total return', pct(m.totalReturnPct)],
    ['Buy & hold', pct(m.buyHoldReturnPct)],
    ['CAGR', pct(m.cagrPct)],
    ['Max drawdown', `${pct(m.maxDrawdownPct)}   (buy & hold ${pct(m.buyHoldMaxDrawdownPct)})`],
    ['Sharpe / Sortino / Calmar', `${f2(m.sharpe)} / ${f2(m.sortino)} / ${f2(m.calmar)}`],
    ['Trades', `${m.trades}   win rate ${pct(m.winRatePct, 1)}   time in market ${pct(m.exposurePct, 1)}`],
    ['Profit factor', f2(m.profitFactor)],
    ['Avg trade / win / loss', `${f2(m.avgTrade)} $ / ${f2(m.avgWin)} $ / ${f2(m.avgLoss)} $   (avg ${pct(m.avgTradePct)})`],
    ['Exits', Object.entries(m.exitReasons).map(([k, v]) => `${k}:${v}`).join('  ') || '-'],
  ];
  console.log(`\n========== ${title} ==========`);
  for (const [k, v] of rows) console.log(`${k.padEnd(26)} ${v}`);
  m.warnings.forEach(w => console.log(`! ${w}`));
  console.log('='.repeat(24 + title.length) + '\n');
}

export function printRanking(ranked, top = 10) {
  console.log(`\nTop ${Math.min(top, ranked.length)} of ${ranked.length} parameter sets (IN-SAMPLE - likely overfitted, validate with --walkforward):`);
  console.log('score    return%   maxDD%  trades  params');
  for (const r of ranked.slice(0, top)) {
    console.log(`${f2(r.score).padStart(6)} ${f2(r.metrics.totalReturnPct).padStart(9)} ${f2(r.metrics.maxDrawdownPct).padStart(8)} ${String(r.metrics.trades).padStart(6)}   ${JSON.stringify(r.params)}`);
  }
}

export function printWalkForward({ folds, summary }) {
  console.log('\nWalk-forward folds (parameters are chosen on TRAIN, results measured on the unseen TEST window):');
  console.log('#  test window              IS ret%   OOS ret%  OOS DD%  trades  chosen parameters');
  for (const f of folds) {
    console.log(
      `${String(f.index + 1).padEnd(2)} ${date(f.testFrom)}..${date(f.testTo)}  ` +
      `${f2(f.inSample?.totalReturnPct).padStart(8)} ${f2(f.outOfSample.totalReturnPct).padStart(10)} ` +
      `${f2(f.outOfSample.maxDrawdownPct).padStart(8)} ${String(f.outOfSample.trades).padStart(6)}   ` +
      `${f.fallback ? '(defaults) ' : ''}${JSON.stringify(f.params)}`
    );
  }
  printMetrics(summary.metrics, 'OUT-OF-SAMPLE (all folds chained)');
  console.log(`Folds: ${summary.folds}   profitable folds: ${pct(summary.profitableFoldsPct, 0)}   ` +
    `avg in-sample ${pct(summary.avgInSampleReturnPct)} vs out-of-sample ${pct(summary.avgOutOfSampleReturnPct)}`);
  summary.warnings.filter(w => !summary.metrics.warnings.includes(w)).forEach(w => console.log(`! ${w}`));
}

/** Walk-forward out-of-sample results with and without the news filter, side by side. */
export function printNewsComparison({ folds, summary, summaryNews }) {
  if (!summaryNews) return;
  console.log('\nNews filter on the same unseen test windows (same parameters; news never used to pick them):');
  console.log('#  test window              without: ret%  DD%  trades   with news: ret%  DD%  trades  buys blocked');
  for (const f of folds) {
    const a = f.outOfSample;
    const b = f.outOfSampleNews;
    console.log(`${String(f.index + 1).padEnd(2)} ${date(f.testFrom)}..${date(f.testTo)}  ${f2(a.totalReturnPct).padStart(13)} ${f2(a.maxDrawdownPct).padStart(5)} ${String(a.trades).padStart(6)}   ${f2(b.totalReturnPct).padStart(15)} ${f2(b.maxDrawdownPct).padStart(5)} ${String(b.trades).padStart(6)} ${String(f.newsBlocks).padStart(12)}`);
  }
  const row = (label, m) => console.log(`${label.padEnd(18)} ${f2(m.totalReturnPct).padStart(8)} ${f2(m.maxDrawdownPct).padStart(8)} ${f2(m.sharpe).padStart(7)} ${String(m.trades).padStart(6)} ${f2(m.winRatePct, 0).padStart(5)}`);
  console.log('\nAll folds chained    return%   maxDD%  sharpe  trades  win%');
  row('without news', summary.metrics);
  row('with news filter', summaryNews.metrics);
  const d = summaryNews.metrics.totalReturnPct - summary.metrics.totalReturnPct;
  console.log(`News filter: ${d >= 0 ? '+' : ''}${f2(d)} points of return, ${folds.reduce((s, f) => s + (f.newsBlocks || 0), 0)} buy decisions blocked.`);
  if (summary.metrics.trades < 30) console.log('! few trades: the difference may be luck');
}

export function printCompare(c) {
  console.log(`\nStrategies on the same data (${date(c.from)} -> ${date(c.to)}, ${c.candles} candles; recent = since ${date(c.recentFrom)}):`);
  console.log('strategy           return%   recent%   maxDD%  trades  win%   sharpe');
  for (const r of c.rows) {
    const m = r.metrics;
    console.log(`${(r.label + (r.name === c.best ? ' *' : '')).padEnd(17)} ${f2(m.totalReturnPct).padStart(8)} ${f2(r.recent.totalReturnPct).padStart(9)} ${f2(m.maxDrawdownPct).padStart(8)} ${String(m.trades).padStart(6)} ${f2(m.winRatePct, 0).padStart(5)} ${f2(m.sharpe).padStart(8)}`);
  }
  console.log(`${'Buy and hold'.padEnd(17)} ${f2(c.buyHoldReturnPct).padStart(8)}`);
  if (c.best) console.log('* best risk-adjusted (Sharpe) among the profitable ones with at least 5 trades');
  c.notes.forEach(n => console.log(`! ${n}`));
}
