/** The strip at the top of the asset view: buy and sell price now, spread, fee, a round trip's cost, price origin. */
import { clock, moneyIn, pct, priceIn } from '../../../../client/src/format.js'
import { feeText, roundTrip } from './roundTrip.js'
import './costs.css'

// how much to trust the prices, as the chip's color
const CHIP = { official: 'chip--gain', partial: 'chip--warn', delayed: 'chip--warn', unknown: 'chip--warn', broker: '', demo: 'chip--warn' }

export default function PriceCosts({ assetId, status }) {
  const s = status?.symbols?.find((x) => x.symbol === assetId)
  if (!s?.priceSource) return null
  const { quote, costs, priceSource: source } = s
  const money = (v, d = 2) => moneyIn(v, assetId, d)
  const inFee = costs?.feeSource === 'spread' || assetId.startsWith('oanda:') // OANDA: the fee is half the spread
  const next = status.sizing?.symbol === assetId ? status.sizing.amount : 0 // the size of the bot's next buy, in the asset's own currency
  const trip = roundTrip({ value: next, price: s.lastPrice, spreadPct: quote?.spreadPct ?? null, costs })
  return (
    <section className="pcosts" aria-label="Prices and costs">
      <span className={`chip ${CHIP[source.kind] ?? ''}`} title={source.note}>{source.text}</span>
      {quote && (
        <>
          <span title="The ask: what a buyer pays now">Buy at <strong>{priceIn(quote.ask, assetId)}</strong></span>
          <span title="The bid: what a seller gets now">Sell at <strong>{priceIn(quote.bid, assetId)}</strong></span>
        </>
      )}
      <span title={quote ? `The gap between the two prices, read at ${clock(quote.at)}${quote.delayed ? `, ${quote.delayed} minutes late` : ''}. A paper trade pays half of it on the buy and half on the sell.` : undefined}>
        Spread <strong>{quote ? pct(quote.spreadPct * 100, 3) : inFee ? pct((costs?.feePct || 0) * 200, 3) : 'not known'}</strong>
        {quote?.delayed ? ' (late)' : ''}{!quote && !inFee ? ', so not counted' : ''}
      </span>
      <span title="Charged on each buy and on each sell">Fee <strong>{inFee ? 'none, half the spread each time' : feeText(costs, money, (v) => pct(v, 3))}</strong></span>
      {trip && (
        <span title={`Fees ${money(trip.fees)}, spread ${money(trip.spread)}, assumed slippage ${money(trip.slippage)}`}>
          Buying and selling {money(next)} costs about <strong>{money(trip.total)}</strong> ({pct(trip.pct, 2)})
        </span>
      )}
    </section>
  )
}
