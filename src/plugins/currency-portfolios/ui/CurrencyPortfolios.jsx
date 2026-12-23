/**
 * The Portfolio view split by currency: a card for dollars, one for euro and one for all the others, paper and
 * real money apart. A click on a card keeps only its rows in the positions table under it (`onOnly`).
 */
import { accountCurrency, currencySign, money, pct, quoteOf, signedMoney, tone } from '../../../../client/src/format.js'
import { ledgerRows } from '../../../../client/src/ledger.js'
import { currencyOf, groupOf, keepFor, ratesNeeded, splitByCurrency } from './split.js'
import { useRates } from './useRates.js'
import './currency.css'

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

function Card({ group, picked, cash, onPick }) {
  const empty = !group.lines.length
  return (
    <button type="button" className={`ccy__card ccy__card--${group.id}`} aria-pressed={picked} disabled={empty} onClick={onPick}
      title={empty ? undefined : picked ? 'Show all the positions again' : 'Show only these positions in the table'}>
      <span className="ccy__head">
        <strong>{group.label}</strong>
        {group.share !== null && <span className="ccy__share">{pct(group.share * 100, 0)}</span>}
      </span>
      {empty ? <span className="ccy__note">No positions or trades</span>
        : group.lines.map((l) => <Line key={l.ccy} line={l} named={group.id === 'other'} />)}
      {cash && <span className="ccy__note">Paper cash: {cash}</span>}
    </button>
  )
}

/** The bar with each currency's part of the open positions. */
function ShareBar({ groups }) {
  if (!groups.some((g) => g.share > 0)) return null
  const text = groups.filter((g) => g.share > 0).map((g) => `${g.label} ${pct(g.share * 100, 0)}`).join(', ')
  return (
    <div className="ccy__bar" role="img" aria-label={`Open positions: ${text}`}>
      {groups.map((g) => g.share > 0 && <span key={g.id} className={`ccy__part ccy__part--${g.id}`} style={{ width: `${g.share * 100}%` }} />)}
    </div>
  )
}

export default function CurrencyPortfolios({ status, trades, only, onOnly }) {
  const last = Object.fromEntries((status.symbols || []).map((s) => [s.symbol, s.lastPrice]))
  const rows = ledgerRows(status.positions || [], trades || [], last)
  const needed = ratesNeeded(rows, quoteOf)
  const answer = useRates(needed)
  // the paper cash of each card: one cash in the account's currency, or two (status.wallets, paper-wallets plugin)
  const cashOf = Object.fromEntries((status.wallets || [{ ccy: accountCurrency(), cash: status.cash }]).map((w) => [groupOf(w.ccy), `${money(w.cash)} ${currencySign(w.ccy)}`]))
  // paper always (it has the cash); real money only once there is some
  const kinds = [false, true].filter((live) => !live || rows.some((r) => r.live))
  const missing = answer ? needed.filter((c) => !answer.rates[c]) : []

  return (
    <section className="ccy" aria-label="Portfolio by currency">
      {kinds.map((live) => {
        const groups = splitByCurrency(rows.filter((r) => r.live === live), quoteOf, answer?.rates)
        return (
          <div key={String(live)}>
            {kinds.length > 1 && <h3 className="ccy__title">{live ? 'Real money' : 'Paper'}</h3>}
            <ShareBar groups={groups} />
            <div className="ccy__cards">
              {groups.map((g) => {
                const id = `${live ? 'real' : 'paper'}-${g.id}`
                const label = `${g.label}${kinds.length > 1 ? (live ? ', real money' : ', paper') : ''}`
                const picked = only?.id === id
                return (
                  <Card key={id} group={g} picked={picked} cash={live ? null : cashOf[g.id]}
                    onPick={() => onOnly(picked ? null : { id, label, keep: keepFor(g.id, live, quoteOf) })} />
                )
              })}
            </div>
          </div>
        )
      })}
      <p className="group__hint ccy__hint">
        By the currency each asset is priced in; dollar stablecoins count as dollars. Results are after fees.
        {missing.length > 0 && ` ${missing.includes('USD') ? 'No shares' : 'Shares leave these out'}, the euro rate is missing for ${missing.join(', ')}${answer.error ? ` (${answer.error})` : ''}.`}
      </p>
    </section>
  )
}
