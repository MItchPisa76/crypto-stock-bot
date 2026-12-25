/**
 * One card of the Portfolio view's split by currency (place 'portfolio-currency'): the figures of its currencies, its
 * share and its paper cash. A click picks it. Drawn by the currency plugins (currency-dollar, currency-euro) and by
 * currency-portfolios for the other currencies. `group` = { label, share, lines } from currency-portfolios ui/split.js,
 * `named` = write each currency's code (a card with several), `color` = its top line and its part of the bar.
 */
import { currencySign, money, pct, signedMoney, tone } from '../format.js'
import './currencyCard.css'

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`

/** The figures of one currency. */
function Line({ line, named }) {
  const sign = currencySign(line.ccy)
  return (
    <dl className="ccy__figures">
      {named && <div className="ccy__name">{line.ccy}</div>}
      <div><dt>{count(line.open, 'open position', 'open positions')}</dt><dd>{money(line.value)} {sign}</dd></div>
      {line.open > 0 && <div><dt>If sold now</dt><dd className={tone(line.openNet)}>{signedMoney(line.openNet)} {sign}</dd></div>}
      <div><dt>{count(line.closed, 'closed trade', 'closed trades')}</dt><dd className={tone(line.closedNet)}>{signedMoney(line.closedNet)} {sign}</dd></div>
      {line.unknown > 0 && <div className="ccy__note">{line.unknown} not counted yet: no price or currency rate</div>}
    </dl>
  )
}

export default function CurrencyCard({ group, color, named = false, picked, cash, usable, onPick }) {
  return (
    <button type="button" className="ccy__card" style={{ borderTopColor: color }} aria-pressed={picked} disabled={!usable} onClick={onPick}>
      <span className="ccy__head">
        <strong><span className="ccy__check" aria-hidden="true">{picked ? '✓' : ''}</span>{group.label}</strong>
        {group.share !== null && <span className="ccy__share">{pct(group.share * 100, 0)}</span>}
      </span>
      {group.lines.length ? group.lines.map((l) => <Line key={l.ccy} line={l} named={named} />)
        : <span className="ccy__note">No positions or trades</span>}
      {cash && <span className="ccy__note">Paper cash: {cash}</span>}
    </button>
  )
}
