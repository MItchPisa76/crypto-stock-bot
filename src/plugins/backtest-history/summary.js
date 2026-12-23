/**
 * The short texts of a saved comparison: which options a strategy ran with (only those that differ from its
 * defaults) and the stops and costs of the run. Pure functions, so they are easy to test.
 */

const pctText = (v) => `${+(v * 100).toFixed(3)}%`;

/** One option's value in words: a choice by its label, a switch as on / off, a number as it is. */
export function valueText(option, value) {
  if (option.type === 'bool') return value ? 'on' : 'off';
  if (option.type === 'choice') return option.choices?.find((c) => c.value === value)?.label ?? String(value);
  return String(value);
}

/**
 * "Fast average 12, Sharp drop: Sell, Drop 0.5" for the options whose value differs from the default; 'defaults'
 * when none does. An option in a group (a position signal) whose switch is off is left out: it does nothing.
 */
export function optionsText(values = {}, options = [], defaults = {}) {
  const switchOf = new Map();
  for (const o of options) if (o.group && !switchOf.has(o.group)) switchOf.set(o.group, o);
  const parts = [];
  for (const o of options) {
    const v = values[o.key];
    if (v === undefined || v === defaults[o.key]) continue;
    const sw = o.group ? switchOf.get(o.group) : null;
    if (sw && sw !== o && values[sw.key] === 'off') continue;
    parts.push(o.type === 'choice' || o.type === 'bool' ? `${o.label}: ${valueText(o, v)}` : `${o.label} ${valueText(o, v)}`);
  }
  return parts.length ? parts.join(', ') : 'defaults';
}

/** "stop 2%, take-profit 4%, fee 0.1%, slippage 0.05%" (fractions in, 0.02 = 2%). */
export function riskText(r = {}) {
  const parts = [];
  parts.push(r.stopAtrMult > 0 ? `stop ${r.stopAtrMult} ATR` : `stop ${pctText(r.stopLossPct ?? 0)}`);
  parts.push(r.takeProfitPct > 0 ? `take-profit ${pctText(r.takeProfitPct)}` : 'no take-profit');
  if (r.trailingStopPct > 0) parts.push(`trailing ${pctText(r.trailingStopPct)}`);
  if (r.takeProfitRunPct > 0) parts.push(`run past the take-profit, sell on ${pctText(r.takeProfitRunPct)} drop`);
  if (r.feePct !== undefined) parts.push(`fee ${pctText(r.feePct)}`);
  if (r.spreadPct > 0) parts.push(`spread ${pctText(r.spreadPct)}`);
  if (r.slippagePct !== undefined) parts.push(`slippage ${pctText(r.slippagePct)}`);
  return parts.join(', ');
}

/**
 * The saved form of one comparison (the 'backtest' event): no equity curves, a text per strategy for its options.
 * `describe(name)` = { options, defaults } of a strategy, or null when it is not loaded (its values are then listed as
 * 'unknown strategy').
 */
export function entryFrom(e, describe) {
  const num = (v) => (Number.isFinite(v) ? v : null);
  return {
    id: String(e.at),
    at: e.at,
    asset: e.asset,
    timeframe: e.timeframe,
    days: e.days ?? null,
    from: e.from ?? null,
    to: e.to ?? null,
    candles: e.candles ?? null,
    current: e.current ?? null,
    best: e.best ?? null,
    risk: riskText(e.risk),
    buyHoldPct: num(e.buyHoldReturnPct),
    rows: (e.rows || []).map((r) => {
      const d = describe(r.name);
      return {
        name: r.name,
        label: r.label,
        options: d ? optionsText(r.options, d.options, d.defaults) : 'unknown strategy',
        returnPct: num(r.metrics?.totalReturnPct),
        recentPct: num(r.recent?.totalReturnPct),
        drawdownPct: num(r.metrics?.maxDrawdownPct),
        trades: r.metrics?.trades ?? 0,
        winRatePct: num(r.metrics?.winRatePct),
        sharpe: num(r.metrics?.sharpe),
        signals: r.signals || {},
      };
    }),
  };
}
