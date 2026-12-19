/**
 * Losses carried forward (TUIR art. 68 c. 5 for redditi diversi, c. 9-bis for crypto-assets): a basket's net
 * loss of a year reduces the gains of the same basket in the next 4 years, and no later. The oldest loss is
 * used first, so none expires while a newer one is used. ETF gains (basket 'capitale') are never reduced.
 * A loss counts only if it was declared in the return of its year: the Taxes tab says so.
 */
export const CARRY_YEARS = 4;
export const CARRY_BASKETS = ['diversi', 'crypto', 'emt'];

const round2 = (v) => Math.round(v * 100) / 100;

/**
 * reports: yearReport() answers for consecutive years, oldest first. earlier: [{ basket, year, amount }] =
 * losses declared before (setting earlierLosses). Returns the last report with, on each basket:
 *   used: [{ from, amount }], taxable, tax (recomputed), and on the report: lossesLeft [{ basket, from, left,
 *   until }] (left after this year's gains; until = the last year it can be used, so until === year means it
 *   is lost after this year) and expired [{ basket, from, left }] (past its 4 years at the start of this year).
 * A loss in `earlier` is usable from the year after its own, like any other.
 */
export function applyCarry(reports, earlier = []) {
  if (!reports.length) return null;
  const pool = {}; // basket -> [{ from, left }], oldest first
  const addLoss = (basket, from, amount) => {
    if (!CARRY_BASKETS.includes(basket) || !(amount > 0)) return;
    (pool[basket] ||= []).push({ from, left: amount });
    pool[basket].sort((a, b) => a.from - b.from);
  };
  for (const l of earlier) if (l.year < reports[0].year) addLoss(l.basket, l.year, l.amount);

  let result = null;
  const notCarried = []; // notes kept until the last year's report
  for (const report of reports) {
    const year = report.year;
    for (const l of earlier) if (l.year === year) addLoss(l.basket, l.year, l.amount); // usable from the next year
    const expired = [];
    for (const [basket, list] of Object.entries(pool)) {
      pool[basket] = list.filter((e) => {
        if (year - e.from <= CARRY_YEARS) return true;
        if (e.left > 0.005) expired.push({ basket, from: e.from, left: round2(e.left) });
        return false;
      });
    }

    const baskets = report.baskets.map((b) => {
      if (!CARRY_BASKETS.includes(b.id) || !(b.net > 0)) return { ...b, used: [], taxable: b.id === 'capitale' ? b.gains : Math.max(0, b.net) };
      let gain = b.net;
      const used = [];
      for (const e of pool[b.id] || []) {
        if (gain <= 0) break;
        if (e.from >= year) continue; // a loss of this year is already in the net
        const take = Math.min(e.left, gain);
        if (take <= 0) continue;
        e.left -= take;
        gain -= take;
        used.push({ from: e.from, amount: round2(take) });
      }
      return { ...b, used, taxable: round2(gain), tax: b.rate === null ? null : round2(gain * b.rate / 100) };
    });
    for (const b of baskets) {
      if (!(b.lossToCarry > 0)) continue;
      // No rate = a regime not handled here (crypto before 2023): its loss is not carried into later years.
      if (b.rate === null) notCarried.push(`The ${b.label} loss of ${year} is not carried forward: that year's regime is not handled here.`);
      else addLoss(b.id, year, b.lossToCarry);
    }

    const lossesLeft = Object.entries(pool).flatMap(([basket, list]) => list
      .filter((e) => e.left > 0.005)
      .map((e) => ({ basket, from: e.from, left: round2(e.left), until: e.from + CARRY_YEARS })));
    result = { ...report, notes: [...(report.notes || []), ...notCarried], baskets, tax: round2(baskets.reduce((s, b) => s + (b.tax || 0), 0)), lossesLeft, expired };
  }
  return result;
}
