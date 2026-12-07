/** Terminal tables for the calendar and event filter tools (npm run backtest -- --filters / --calendar-report). */

const f2 = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? 'n/a' : Number(v).toFixed(d));
const date = (ts) => new Date(ts).toISOString().slice(0, 10);
const pad = (s, n, left = false) => (left ? String(s).padStart(n) : String(s).padEnd(n));

function metricsRow(label, m, extra = '') {
  if (!m) return `${pad(label, 46)} ${pad('no trades', 10, true)}`;
  return `${pad(label, 46)} ${pad(f2(m.totalReturnPct), 9, true)} ${pad(f2(m.maxDrawdownPct), 8, true)} ${pad(m.trades, 7, true)} ${pad(f2(m.winRatePct, 1), 7, true)} ${pad(f2(m.sharpe), 7, true)}  ${extra}`;
}
const HEADER = `${pad('', 46)} ${pad('return%', 9, true)} ${pad('maxDD%', 8, true)} ${pad('trades', 7, true)} ${pad('win%', 7, true)} ${pad('Sharpe', 7, true)}  verdict`;

export function printFilterStudy(study) {
  console.log(`\n=== ${study.asset}: with and without each filter (${date(study.from)} -> ${date(study.to)}, ${study.candles} candles) ===`);
  for (const row of study.rows) {
    console.log(`\n${row.label}`);
    console.log(HEADER);
    console.log(metricsRow('No filter', row.plain));
    if (row.halted) console.log(`! the risk manager halted trading in the plain run (${row.halted}): later windows have no trades`);
    for (const v of row.variants) {
      console.log(metricsRow(`${v.label}`.slice(0, 46), v.metrics, `${v.verdict}${v.blocked ? ` (${v.blocked} entries blocked)` : ''}${v.scaled ? ` (${v.scaled} made smaller)` : ''}`));
      console.log(`${pad('', 48)}${v.text}`);
      if (v.missing) console.log(`${pad('', 48)}! ${v.missing.text}`);
    }
  }
}

export function printFilterWalkForward(wf) {
  console.log(`\n--- ${wf.asset} ${wf.strategy}: walk-forward, out-of-sample only (${wf.folds.length} test windows) ---`);
  if (!wf.folds.length) return console.log('Not enough history for one training + test window.');
  for (const f of wf.folds) console.log(`  ${date(f.from)} -> ${date(f.to)}  chose: ${pad(f.chosenLabel, 50)} return ${pad(f2(f.oos?.totalReturnPct), 7, true)}%  (no filter ${f2(f.oosPlain?.totalReturnPct)}%)`);
  console.log(HEADER.replace('verdict', ''));
  console.log(metricsRow('Chosen filter, unseen windows', wf.oos));
  console.log(metricsRow('No filter, same windows', wf.oosPlain));
  console.log(`  Chosen: ${Object.entries(wf.choices).map(([k, n]) => `${k} x${n}`).join(', ')}`);
}

export function printPooled(pooled) {
  console.log('\n=== Overall: all assets together ===');
  for (const p of pooled) {
    console.log(`${pad(p.strategy, 10)} ${pad(p.label.slice(0, 50), 50)} ${pad(p.verdict, 16)} Sharpe change ${f2(p.avgSharpeChange)} | ${p.assets} asset(s), ${p.trades} trades`);
    console.log(`${pad('', 11)}${p.text}`);
  }
}

export function printSeasonality(s) {
  console.log(`\n=== ${s.asset}: average return and volatility (${s.days} days; market time ${s.marketTz}, your time ${s.tz}) ===`);
  const table = (title, rows) => {
    if (!rows || !rows.length) return;
    console.log(`\n${title}`);
    console.log(`${pad('', 26)} ${pad('n', 6, true)} ${pad('avg %', 9, true)} ${pad('vol %', 9, true)}`);
    for (const r of rows) console.log(`${pad(r.key, 26)} ${pad(r.n, 6, true)} ${pad(f2(r.meanPct, 3), 9, true)} ${pad(f2(r.volPct, 3), 9, true)}${r.few ? '  too few to tell' : ''}`);
  };
  table('By weekday (market time), day returns', s.weekdayMarket);
  table('By weekday (your time), day returns', s.weekdayLocal);
  table('By hour (your time), candle returns', s.hour);
  table('Around the month end (trading days)', s.monthEnd);
  if (s.holidays) table('Around holidays', s.holidays); else console.log('\nAround holidays: no holiday calendar for this asset (crypto has no holidays)');
  if (s.events) table('Around events', s.events); else console.log('\nAround events: no event file loaded (--events <file>)');
  console.log(`\n${s.note}`);
}
