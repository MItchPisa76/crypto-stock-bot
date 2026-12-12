/**
 * Compare a real-money trade with its paper twin and say why they differ. Pure: a pair in, a list of findings out.
 * Prices and results are compared per unit (in %), because real orders are sized from the real-money maximum order
 * and paper ones from the risk settings: the sizes differ on purpose and are not flagged.
 *
 * pair = { id, signalPrice, plan: { stopLossPct, feePct, slippagePct }, delayMs,
 *          real: { entry, qty, fee, exit?, exitFee?, exitReason?, pnl? },
 *          paper: { entry, qty, fee, stop, exit?, exitFee?, exitReason?, pnl? } }
 * Returns [{ kind, text }] (empty = they match within the limits).
 */
const pctDiff = (a, b) => ((a - b) / b) * 100;
const rate = (fee, qty, price) => (qty > 0 && price > 0 ? (fee / (qty * price)) * 100 : null);
const p2 = (v) => `${Math.abs(v).toFixed(2)}%`;
const px = (v) => (v >= 100 ? v.toFixed(2) : String(Number(v.toPrecision(6))));

const REASON = {
  'stop-loss': 'its stop-loss', 'trailing-stop': 'its trailing stop', 'take-profit': 'its take-profit', 'take-profit-run': 'the drop after its take-profit',
  signal: 'a sell signal', manual: 'a manual close', 'still-open': 'nothing yet (still open)', panic: 'Close everything', outside: 'a sale outside the bot',
}
const reasonText = (r) => REASON[r] || r || 'unknown';

/** The fee findings of one side of the trade ('buy' or 'sell'). */
function feeFinding(side, realFee, qty, price, plan, tol) {
  const r = rate(realFee, qty, price);
  const p = plan.feePct * 100;
  if (r === null || Math.abs(r - p) <= tol.feePts) return null;
  const why = r === 0
    ? 'the exchange reported no fee: it may be paid in another coin (such as BNB) or not reported by this exchange'
    : `the bot assumes ${p.toFixed(3)}% for this asset: set its fee to about ${r.toFixed(3)}% (your fee tier, a discount or the spread) so paper matches`;
  return { kind: `fee-${side}`, text: `Fee on the ${side}: the exchange charged ${r.toFixed(3)}%, paper ${p.toFixed(3)}%; ${why}.` };
}

export function comparePair(pair, tol) {
  const out = [];
  const { real, paper, plan } = pair;
  if (pair.failed) return [{ kind: 'failed', text: `Paper would have bought at ${px(pair.signalPrice)}, but the real order failed: ${pair.failed}.` }];

  // entry: the real fill against the paper fill (the signal price plus the paper slippage)
  const entry = pctDiff(real.entry, paper.entry);
  if (Math.abs(entry) > tol.pricePct) {
    const late = pair.delayMs > 2000 ? ` The order filled ${(pair.delayMs / 1000).toFixed(1)} s after the signal: the price moved while it waited.` : '';
    const why = entry > 0
      ? `paper assumes ${(plan.slippagePct * 100).toFixed(3)}% slippage (SLIPPAGE_PCT); the spread or the slippage at the exchange was bigger.${late}`
      : `the price moved your way between the signal and the fill.${late}`;
    out.push({ kind: 'entry', text: `Entry: bought at ${px(real.entry)}, ${p2(entry)} ${entry > 0 ? 'higher' : 'lower'} than paper (${px(paper.entry)}; signal ${px(pair.signalPrice)}): ${why}` });
  }
  const buyFee = feeFinding('buy', real.fee, real.qty, real.entry, plan, tol);
  if (buyFee) out.push(buyFee);

  // exit: only once both are closed (or one closed and the other still holding)
  const realDone = real.exitReason != null;
  const paperDone = paper.exitReason != null && paper.exitReason !== 'still-open';
  if (realDone && paper.exitReason === 'still-open') {
    const stops = real.exitReason === 'stop-loss' ? ` The real stop was ${px(real.stop)} (from the real fill), the paper stop ${px(paper.stop)} (from the paper fill): ${real.stop > paper.stop ? 'the real one was higher, because the real fill was higher' : 'a short spike at the exchange that the bot\'s prices did not show'}.` : '';
    out.push({ kind: 'exit-reason', text: `Exit: the real trade ended by ${reasonText(real.exitReason)} at ${px(real.exit)}; paper would still hold it.${stops}` });
  } else if (!realDone && paperDone) {
    out.push({ kind: 'exit-reason', text: `Exit: paper sold by ${reasonText(paper.exitReason)} at ${px(paper.exit)}, but the real position is still open. ${paper.exitReason === 'stop-loss' ? 'The bot\'s prices reached the paper stop; the exchange stop sits elsewhere (from the real fill) or the exchange price did not get there.' : 'The real exit rules use the real fill price, so their levels differ from the paper ones.'}` });
  } else if (realDone && paperDone) {
    if (real.exitReason !== paper.exitReason) {
      out.push({ kind: 'exit-reason', text: `Exit: the real trade ended by ${reasonText(real.exitReason)}, paper by ${reasonText(paper.exitReason)}: their stop and target levels come from different fill prices, or the exchange saw a price the bot's feed did not.` });
    }
    const exit = pctDiff(real.exit, paper.exit);
    if (Math.abs(exit) > tol.pricePct) {
      const why = real.exitReason === 'stop-loss' && exit < 0
        ? 'an exchange stop turns into a market order when it is hit, and in a fast move or a gap it fills under its price'
        : exit < 0 ? 'the spread or the slippage at the exchange was bigger than the paper slippage, or the price moved before the fill' : 'the price moved your way before the fill';
      out.push({ kind: 'exit', text: `Exit price: sold at ${px(real.exit)}, ${p2(exit)} ${exit < 0 ? 'lower' : 'higher'} than paper (${px(paper.exit)}): ${why}.` });
    }
    const sellFee = feeFinding('sell', real.exitFee, real.qty, real.exit, plan, tol);
    if (sellFee) out.push(sellFee);
    const rp = (real.pnl / (real.qty * real.entry)) * 100;
    const pp = (paper.pnl / (paper.qty * paper.entry)) * 100;
    if (Math.abs(rp - pp) > tol.pnlPts) {
      out.push({ kind: 'result', text: `Result: real ${rp >= 0 ? '+' : ''}${rp.toFixed(2)}%, paper ${pp >= 0 ? '+' : ''}${pp.toFixed(2)}% (per unit, after fees)${out.length ? ': see the points above' : ''}.` });
    }
  }
  return out;
}
