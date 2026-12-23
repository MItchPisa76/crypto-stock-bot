import { Fragment } from 'react'
import { Dialog } from './Controls.jsx'
import TwinNotes from './TwinNotes.jsx'
import { PositionSignals } from './SignalReactions.jsx'
import { dateTime, pct, priceIn, signedIn, splitId, tone, usd, dirSign } from '../format.js'
import { activeStop, STOP_KIND_SHORT } from '../stops.js'
import SignalWhy from './SignalWhy.jsx'
import OpenClose from './OpenClose.jsx'
import TradeSignals from './TradeSignals.jsx'
import { costRows } from '../costs.js'
import { openedText } from '../tradeSignals.js'
import { carryFeeOf, carryFeeText, sellFeeEstimate } from '../ledger.js'
import { trailingOf, trailingText } from '../trailing.js'

/** The properties of one open position (from a click in the Orbit view), with Close and Show in chart. */
export default function PositionDialog({ position: p, now, open, busy, onClose, onClosePosition, onShow, currentStop = false, trailingMark = false, twin = null, onToast }) {
  if (!p) return <Dialog open={false} onClose={onClose} title="" actions={null} />
  const { symbol, venue } = splitId(p.symbol)
  const pnl = now ? (now - p.entry) * p.qty * dirSign(p) : null
  const change = now ? ((now - p.entry) / p.entry) * 100 * (p.leverage || 1) * dirSign(p) : null
  const price = (v) => (v ? priceIn(v, p.symbol) : 'Off')
  const sellFee = now ? sellFeeEstimate(p, now) : null // a real position: at the buy fee's rate
  const carryFee = carryFeeOf(p) // real eToro CFDs and shorts: the overnight fees so far
  const net = pnl === null ? null : pnl - (p.entryFee || 0) - (carryFee || 0) - (sellFee || 0)
  const rows = [
    ['Money', p.live ? 'Real money' : 'Paper'],
    ...(p.short ? [['Direction', 'Short: sold first, gains when the price falls']] : []), // trade-cfd plugin
    ['Opened', p.openedAt ? dateTime(p.openedAt) : '–'],
    ['Opened by', <OpenClose what={openedText(p.openedBy, p.short)} />], // positions from before: –
    ['Size', p.qty.toFixed(p.qty < 1 ? 5 : 3)],
    [p.short ? 'Sold at' : 'Bought at', priceIn(p.entry, p.symbol)],
    ['Now', price(now)],
    ['Trade profit', <span key="pnl" className={tone(pnl)}>{signedIn(pnl, p.symbol)} ({pct(change, 2, true)})</span>],
    ['Buy fee', p.entryFee === undefined ? '–' : `${usd(p.entryFee)} paid`],
    ...(carryFee !== null ? [['Overnight fees', carryFeeText(carryFee, usd)]] : []),
    ['Sell fee', sellFee === null ? '–' : `about ${usd(sellFee)} to sell now`],
    ...costRows({ buy: p.costs, sell: p.exitCosts, symbol: p.symbol, fees: (p.entryFee || 0) + (sellFee || 0), live: !!p.live, ccy: p.ccy, open: true }),
    ['Net profit if sold now', <strong key="net" className={tone(net)}>{signedIn(net, p.symbol)}</strong>],
    ['Fees covered at', p.breakEven ? priceIn(p.breakEven, p.symbol) : '–'],
    ['Stop-loss', price(p.stop)],
    ...(p.stopBy ? [['Stop moved by', <SignalWhy signal={p.stopBy.signal} note={p.stopBy.note} inline />]] : []),
    ['Take-profit', price(p.takeProfit)],
    ...(currentStop && activeStop(p) && activeStop(p).kind !== 'stop-loss' ? [[p.short ? 'Buys back now at' : 'Sells now at', `${priceIn(activeStop(p).price, p.symbol)} (${STOP_KIND_SHORT[activeStop(p).kind]})`]] : []), // stop-display plugin
    ['Trailing stop', p.trailingStopPct ? pct(p.trailingStopPct * 100, 1) : 'Off'],
    ...(trailingMark && trailingOf(p) ? [['Trailing stop on', trailingText(p).replace('Trailing stop on since', 'since')]] : []), // stop-display plugin
    ['Let the profit run', !p.takeProfitRunPct ? 'Off' : p.short
      ? `buy back on a ${pct(p.takeProfitRunPct * 100, 1)} rise${p.runLow ? `, low so far ${priceIn(p.runLow, p.symbol)}` : ''}`
      : `sell on a ${pct(p.takeProfitRunPct * 100, 1)} drop${p.runHigh ? `, high so far ${priceIn(p.runHigh, p.symbol)}` : ''}`],
    [p.short ? 'Highest since the entry' : 'Highest since the buy', price(p.highest)],
    [p.short ? 'Lowest since the entry' : 'Lowest since the buy', price(p.lowest)],
    ['Leverage', `${p.leverage || 1}x${p.liquidation ? `, liquidated near ${priceIn(p.liquidation, p.symbol)}` : ''}`],
  ]
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${symbol} on ${venue}`}
      actions={
        <>
          <button className="btn btn--quiet" onClick={onClose}>Done</button>
          <button className="btn" onClick={onShow}>Show in chart</button>
          <button className="btn btn--loss" disabled={busy} onClick={onClosePosition}>Close position</button>
        </>
      }
    >
      <dl className="params">
        {rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}
      </dl>
      <TradeSignals stats={p.signalLog} title="Signals so far" />
      <TwinNotes pair={twin} />
      {/* signals plugin: its own reactions, changed here (nothing when the plugin is off) */}
      <PositionSignals symbol={p.symbol} own={{ ...(p.signalExit ? { signalExit: p.signalExit } : {}), ...(p.signals || {}) }} onToast={onToast} />
    </Dialog>
  )
}
