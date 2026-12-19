/**
 * Taxes in a strategy comparison (tax step 6): each strategy's sales (the comparison's `closed` lists, one
 * { time, pnl } per sale) taxed with the same rules as real trades: netted per tax year (Italian calendar),
 * losses carried forward 4 years within the test (carry.js), each year at its own rate (year.js).
 * Pure, so the Taxes plugin's dashboard part runs it in the browser on the comparison shown (also one loaded
 * from a file).
 * Kept simple on purpose: the test's money is taken as euro (tax is a share, so only exchange-rate moves are
 * left out), the tax is taken off at the end (trading in the test is not changed), and the year-end duties
 * (IVAFE, crypto tax) are left out.
 */
import { yearReport } from './year.js';
import { applyCarry } from './carry.js';
import { romeYear } from './currency.js';

const round2 = (v) => Math.round(v * 100) / 100;

/**
 * One run's sales taxed: { profit, tax, afterTax, years: [{ year, net, tax, used, noRate }], lossLeft, noRate }.
 * closed: [{ time, pnl }]; category: the asset's tax category (rules.js CATEGORIES); settings: the plugin's.
 * noRate = years with a basket that has no rate (crypto before 2023): their tax is not counted.
 */
export function runTax(closed, category, settings) {
  const lots = (closed || []).filter((t) => Number.isFinite(t.time) && Number.isFinite(t.pnl))
    .map((t, i) => ({ id: `sale-${i}`, category, gainEur: t.pnl, closedAt: t.time }));
  const profit = round2(lots.reduce((s, l) => s + l.gainEur, 0));
  if (!lots.length) return { profit: 0, tax: 0, afterTax: 0, years: [], lossLeft: 0, noRate: [] };
  const first = romeYear(Math.min(...lots.map((l) => l.closedAt)));
  const last = romeYear(Math.max(...lots.map((l) => l.closedAt)));
  const reports = [];
  const years = [];
  let report = null;
  for (let y = first; y <= last; y++) {
    reports.push(yearReport(lots, y, settings));
    report = applyCarry(reports); // that year, with the losses carried in from the years before it
    years.push({
      year: y,
      net: round2(report.lots.reduce((s, l) => s + l.gainEur, 0)),
      tax: report.tax,
      used: round2(report.baskets.reduce((s, b) => s + (b.used || []).reduce((t, u) => t + u.amount, 0), 0)),
      noRate: report.baskets.some((b) => b.rate === null),
    });
  }
  const lossLeft = round2((report.lossesLeft || []).reduce((s, l) => s + l.left, 0));
  const tax = round2(years.reduce((s, y) => s + (y.tax || 0), 0));
  return { profit, tax, afterTax: round2(profit - tax), years, lossLeft, noRate: years.filter((y) => y.noRate).map((y) => y.year) };
}

/**
 * The comparison after tax: { rows: [{ name, label, trades, profit, tax, afterTax, returnPct, afterTaxPct, years,
 * lossLeft }], benchmark (same, or null), firstBefore, firstAfter (names: the first by profit before / after tax) } or null when the comparison has no
 * sales lists (made before they were kept). Rows are in the order of their return after tax, best first.
 */
export function comparisonAfterTax(latest, category, settings) {
  const rows = latest?.rows || [];
  if (!rows.length || rows.some((r) => !Array.isArray(r.closed))) return null;
  const one = (r) => {
    const start = r.metrics?.startingEquity || 10_000;
    const t = runTax(r.closed, category, settings);
    return {
      name: r.name, label: r.label, trades: r.closed.length, ...t,
      returnPct: round2(t.profit / start * 100), afterTaxPct: round2(t.afterTax / start * 100),
    };
  };
  const taxed = rows.map(one);
  const byBefore = [...taxed].sort((a, b) => b.profit - a.profit);
  const byAfter = [...taxed].sort((a, b) => b.afterTax - a.afterTax);
  const firstBefore = byBefore[0]?.name ?? null;
  const firstAfter = byAfter[0]?.name ?? null;
  const benchmark = Array.isArray(latest.benchmark?.closed) ? one(latest.benchmark) : null;
  return { rows: byAfter, benchmark, firstBefore, firstAfter };
}
