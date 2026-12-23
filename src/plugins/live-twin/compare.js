/**
 * Compare a real-money trade with its paper twin and say why they differ. Pure: a pair in, a list of findings out.
 * Prices and results are compared per unit (in %), because real orders are sized from the real-money maximum order
 * and paper ones from the risk settings: the sizes differ on purpose and are not flagged.
 *
 * A short (pair.short) is mirrored: it sells first and buys back, so a higher entry and a lower exit are in its favour.
 *
 * pair = { id, short?, signalPrice, plan: { stopLossPct, feePct, slippagePct }, delayMs,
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
const reasonText = (r, short = false) => (short && r === 'signal' ? 'a buy signal' : REASON[r] || r || 'unknown');

/** The fee findings of one side of the trade ('buy' or 'sell' = entry or exit; `label` = how the text names it). */
function feeFinding(side, realFee, qty, price, plan, tol, label = side) {
  const r = rate(realFee, qty, price);
  const p = plan.feePct * 100;
  if (r === null || Math.abs(r - p) <= tol.feePts) return null;
  const why = r === 0
    ? 'the exchange reported no fee: it may be paid in another coin (such as BNB) or not reported by this exchange'
    : `the bot assumes ${p.toFixed(3)}% for this asset: set its fee to about ${r.toFixed(3)}% (your fee tier, a discount or the spread) so paper matches`;
  return { kind: `fee-${side}`, text: `Fee on the ${label}: the exchange charged ${r.toFixed(3)}%, paper ${p.toFixed(3)}%; ${why}.` };
}

export function comparePair(pair, tol) {
  const out = [];
  const { real, paper, plan } = pair;
  const short = pair.short === true;
  // words for each side: a long buys then sells, a short sells first and buys back
  const w = short
    ? { opened: 'sold short at', closed: 'bought back at', paperClosed: 'bought back', entry: 'sale', exit: 'buy-back', still: 'still be short' }
    : { opened: 'bought at', closed: 'sold at', paperClosed: 'sold', entry: 'buy', exit: 'sell', still: 'still hold it' };
  if (pair.failed) return [{ kind: 'failed', text: `Paper would have ${w.opened} ${px(pair.signalPrice)}, but the real order failed: ${pair.failed}.` }];

  // entry: the real fill against the paper fill (the signal price plus the paper slippage)
  const entry = pctDiff(real.entry, paper.entry);
  if (Math.abs(entry) > tol.pricePct) {
    const late = pair.delayMs > 2000 ? ` The order filled ${(pair.delayMs / 1000).toFixed(1)} s after the signal: the price moved while it waited.` : '';
    const worse = short ? entry < 0 : entry > 0;
    const why = worse
      ? `paper assumes ${(plan.slippagePct * 100).toFixed(3)}% for the spread and slippage (SLIPPAGE_PCT); the spread or the slippage at the exchange was bigger.${late}`
      : `the price moved your way between the signal and the fill.${late}`;
    out.push({ kind: 'entry', text: `Entry: ${w.opened} ${px(real.entry)}, ${p2(entry)} ${entry > 0 ? 'higher' : 'lower'} than paper (${px(paper.entry)}; signal ${px(pair.signalPrice)}): ${why}` });
  }
  const buyFee = feeFinding('buy', real.fee, real.qty, real.entry, plan, tol, w.entry);
  if (buyFee) out.push(buyFee);

  // exit: only once both are closed (or one closed and the other still holding)
  const realDone = real.exitReason != null;
  const paperDone = paper.exitReason != null && paper.exitReason !== 'still-open';
  if (realDone && paper.exitReason === 'still-open') {
    const closer = short ? real.stop < paper.stop : real.stop > paper.stop; // the real stop sat closer to the price
    const word = real.stop > paper.stop ? 'higher' : 'lower';
    const stops = real.exitReason === 'stop-loss' ? ` The real stop was ${px(real.stop)} (from the real fill), the paper stop ${px(paper.stop)} (from the paper fill): ${closer ? `the real one was ${word}, because the real fill was ${word}` : 'a short spike at the exchange that the bot\'s prices did not show'}.` : '';
    out.push({ kind: 'exit-reason', text: `Exit: the real trade ended by ${reasonText(real.exitReason, short)} at ${px(real.exit)}; paper would ${w.still}.${stops}` });
  } else if (!realDone && paperDone) {
    out.push({ kind: 'exit-reason', text: `Exit: paper ${w.paperClosed} by ${reasonText(paper.exitReason, short)} at ${px(paper.exit)}, but the real position is still open. ${paper.exitReason === 'stop-loss' ? 'The bot\'s prices reached the paper stop; the exchange stop sits elsewhere (from the real fill) or the exchange price did not get there.' : 'The real exit rules use the real fill price, so their levels differ from the paper ones.'}` });
  } else if (realDone && paperDone) {
    if (real.exitReason !== paper.exitReason) {
      out.push({ kind: 'exit-reason', text: `Exit: the real trade ended by ${reasonText(real.exitReason, short)}, paper by ${reasonText(paper.exitReason, short)}: their stop and target levels come from different fill prices, or the exchange saw a price the bot's feed did not.` });
    }
    const exit = pctDiff(real.exit, paper.exit);
    if (Math.abs(exit) > tol.pricePct) {
      const worse = short ? exit > 0 : exit < 0;
      const why = real.exitReason === 'stop-loss' && worse
        ? `an exchange stop turns into a market order when it is hit, and in a fast move or a gap it fills ${short ? 'over' : 'under'} its price`
        : worse ? 'the spread or the slippage at the exchange was bigger than the paper slippage, or the price moved before the fill' : 'the price moved your way before the fill';
      out.push({ kind: 'exit', text: `Exit price: ${w.closed} ${px(real.exit)}, ${p2(exit)} ${exit < 0 ? 'lower' : 'higher'} than paper (${px(paper.exit)}): ${why}.` });
    }
    const sellFee = feeFinding('sell', real.exitFee, real.qty, real.exit, plan, tol, w.exit);
    if (sellFee) out.push(sellFee);
    const rp = (real.pnl / (real.qty * real.entry)) * 100;
    const pp = (paper.pnl / (paper.qty * paper.entry)) * 100;
    if (Math.abs(rp - pp) > tol.pnlPts) {
      out.push({ kind: 'result', text: `Result: real ${rp >= 0 ? '+' : ''}${rp.toFixed(2)}%, paper ${pp >= 0 ? '+' : ''}${pp.toFixed(2)}% (per unit, after fees)${out.length ? ': see the points above' : ''}.` });
    }
  }
  return out;
}
