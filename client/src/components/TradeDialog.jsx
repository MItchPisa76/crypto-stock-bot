import { Fragment } from 'react'
import { Dialog } from './Controls.jsx'
import TwinNotes from './TwinNotes.jsx'
import SignalWhy from './SignalWhy.jsx'
import OpenClose from './OpenClose.jsx'
import TradeSignals from './TradeSignals.jsx'
import { costRows } from '../costs.js'
import { closedText, openedText } from '../tradeSignals.js'
import { dateTime, moneyIn, pct, priceIn, signedIn, splitId, tone } from '../format.js'

/** The details of one closed trade (Inspect on the Portfolio table), with Show in chart. */
/** `twin` = its comparison with a paper twin (real trades, live-twin plugin). */
export default function TradeDialog({ trade: t, twin = null, open, onClose, onShow }) {
  if (!t) return <Dialog open={false} onClose={onClose} title="" actions={null} />
  const { symbol, venue } = splitId(t.symbol)
  const gross = t.pnl === null || t.pnl === undefined ? null : t.pnl + (t.fees || 0)
  const fee = (v) => (v === null || v === undefined ? '–' : moneyIn(v, t.symbol, 2, t.ccy))
  const rows = [
    ['Money', t.live ? 'Real money' : 'Paper'],
    ...(t.short ? [['Direction', 'Short: sold first, bought back later']] : []),
    ['Opened', t.entryTime ? dateTime(t.entryTime) : '–'],
    ['Closed', dateTime(t.exitAt ?? t.exitTime)],
    ['Size', t.qty?.toFixed(t.qty < 1 ? 5 : 3) ?? '–'],
    [t.short ? 'Sold at' : 'Bought at', priceIn(t.entry, t.symbol)],
    [t.short ? 'Bought back at' : 'Sold at', priceIn(t.exit, t.symbol)],
    // the saved pnl is already after both fees: the trade's own profit is pnl + fees
    ['Trade profit', <span key="gross" className={tone(gross)}>{signedIn(gross, t.symbol, t.ccy)} ({pct(t.pnlPct * (t.leverage || 1), 2, true)})</span>],
    ['Buy fee', fee(t.buyFee)],
    ['Sell fee', fee(t.sellFee)],
    ['Fees in all', moneyIn(t.fees ?? 0, t.symbol, 2, t.ccy)],
    ...costRows({ buy: t.buyCosts, sell: t.sellCosts, symbol: t.symbol, fees: t.fees, live: !!t.live, ccy: t.ccy }), // already inside the two prices
    ['Net profit', <strong key="net" className={tone(t.pnl)}>{signedIn(t.pnl, t.symbol, t.ccy)}</strong>],
    ['Leverage', `${t.leverage || 1}x`],
    ['Opened by', <OpenClose what={openedText(t.openedBy, t.short)} />], // how it was opened (trades from before: –)
    // what ended it, and the position signal that sold it or moved the stop it hit
    ['Closed by', <><OpenClose what={closedText(t)} /><SignalWhy signal={t.signal} note={t.signalNote} inline /></>],
  ]
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${symbol} on ${venue}, closed trade`}
      actions={
        <>
          <button className="btn btn--quiet" onClick={onClose}>Done</button>
          <button className="btn" onClick={onShow}>Show in chart</button>
        </>
      }
    >
      <dl className="params">
        {rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}
      </dl>
      <TradeSignals stats={t.signalStats} />
      <TwinNotes pair={twin} />
    </Dialog>
  )
}
