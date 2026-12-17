/** The bias report as plain text for the terminal (npm run bias). Pure: returns lines. */
import { KIND_LABELS } from './report.js';

const pct = (x, d = 3) => (x === null || x === undefined ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(d)} %`);
const day = (t) => (t ? new Date(t).toISOString().slice(0, 10) : '?');
const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);
const WHY = { few: 'too few', sign: 'sign changes' };

export function reportLines({ asset, timeframe, study, suggested, walk, notes = [], warnings = [], strategy = null }) {
  const out = [];
  out.push(`Bias study: ${asset} on ${timeframe} candles, ${KIND_LABELS[study.kind]} (${study.tz} time)`);
  out.push(`${day(study.from)} to ${day(study.to)}, ${study.observations} observations, ${study.parts.length} sub-periods`);
  out.push('');
  const partHead = study.parts.map((p, i) => lpad(`part ${i + 1}`, 11)).join('');
  out.push(`${pad('Slot', 22)}${lpad('Average', 11)}${lpad('Count', 7)}${lpad('Total', 11)}${partHead}  Stable`);
  study.slots.forEach((s, i) => {
    const parts = study.parts.map((p) => lpad(pct(p.slots[i].mean), 11)).join('');
    out.push(`${pad(s.label, 22)}${lpad(pct(s.mean), 11)}${lpad(s.n, 7)}${lpad(pct(s.cumulative, 2), 11)}${parts}  ${s.unstable ? `no (${WHY[s.why]})` : 'yes'}`);
  });
  out.push('');
  out.push(`Sub-periods agree: correlation ${study.correlation === null ? '—' : study.correlation.toFixed(2)}, ${study.sameSign} of ${study.slots.length} slots keep their sign, ${study.unstable} unstable.`);
  out.push(suggested ? `Best window on the whole history: ${suggested.side} ${suggested.label} (${pct(suggested.total)} on average).` : 'No window moves the way this asset may trade.');
  if (strategy?.window) out.push(`The bias strategy's window now: ${strategy.window.side} ${strategy.window.label}${strategy.inUse ? '' : ' (this asset uses another strategy)'}.`);
  if (walk) {
    out.push('');
    out.push('Walk-forward (window chosen on each training period, results only on the period after it):');
    for (const t of walk.tests) out.push(`  ${day(t.from)} to ${day(t.to)}  ${pad(t.window ? `${t.side} ${t.window}` : 'no window', 44)} ${lpad(t.trades, 4)} trades  ${pct(t.returnPct, 2)}`);
    out.push(`  ${walk.trades} trades, ${pct(walk.avgTradePct)} a trade before fees and slippage, ${pct(walk.avgNetTradePct)} after; one round trip costs ${pct(walk.costPct)}.`);
    out.push(`  Verdict: ${walk.verdict}. ${walk.text}`);
    for (const w of walk.warnings) out.push(`  Warning: ${w}`);
  }
  for (const n of [...warnings, ...notes]) out.push(`Note: ${n}`);
  return out;
}
