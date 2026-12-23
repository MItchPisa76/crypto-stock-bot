/**
 * The Portfolio view split by currency: a card for dollars, one for euro and one for all the others, paper and
 * real money apart. The cards picked (one, several, All or None) decide which assets the Portfolio view, its table and
 * the assets list show (`onOnly`).
 */
import { accountCurrency, currencySign, money, pct, quoteOf, signedMoney, tone } from '../../../../client/src/format.js'
import { ledgerRows } from '../../../../client/src/ledger.js'
import { currencyOf, groupOf, pickCard, ratesNeeded, selectionOf, splitByCurrency } from './split.js'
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

function Card({ group, picked, cash, usable, onPick }) {
  const empty = !group.lines.length
  return (
    <button type="button" className={`ccy__card ccy__card--${group.id}`} aria-pressed={picked} disabled={!usable} onClick={onPick}>
      <span className="ccy__head">
        <strong><span className="ccy__check" aria-hidden="true">{picked ? '✓' : ''}</span>{group.label}</strong>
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
  const cards = kinds.flatMap((live) => splitByCurrency(rows.filter((r) => r.live === live), quoteOf, answer?.rates).map((group) => ({
    id: `${live ? 'real' : 'paper'}-${group.id}`, group: group.id, live, data: group,
    label: `${group.label}${kinds.length > 1 ? (live ? ' (real money)' : ' (paper)') : ''}`,
    // a card can be picked when it has positions or trades, or (paper) when an asset of the list has its currency
    usable: group.lines.length > 0 || (!live && (status.symbols || []).some((s) => groupOf(currencyOf(quoteOf(s.symbol))) === group.id)),
  })))
  const all = cards.filter((c) => c.usable).map((c) => c.id)
  const picked = only?.ids ?? null
  const pick = (ids) => onOnly(selectionOf(ids, cards, quoteOf))
  const missing = answer ? needed.filter((c) => !answer.rates[c]) : []

  return (
    <section className="ccy" aria-label="Portfolio by currency">
      <div className="ccy__pick" role="group" aria-label="Currencies shown">
        <span>Show</span>
        <button type="button" className="btn btn--small" aria-pressed={!picked} onClick={() => pick(null)}>All</button>
        <button type="button" className="btn btn--small" aria-pressed={picked?.length === 0} onClick={() => pick([])}>None</button>
        <span className="ccy__note">or click the currencies you want, one or more</span>
      </div>
      {kinds.map((live) => {
        const mine = cards.filter((c) => c.live === live)
        return (
          <div key={String(live)}>
            {kinds.length > 1 && <h3 className="ccy__title">{live ? 'Real money' : 'Paper'}</h3>}
            <ShareBar groups={mine.map((c) => c.data)} />
            <div className="ccy__cards">
              {mine.map((c) => (
                <Card key={c.id} group={c.data} usable={c.usable} picked={c.usable && (!picked || picked.includes(c.id))}
                  cash={live ? null : cashOf[c.group]} onPick={() => pick(pickCard(picked, c.id, all))} />
              ))}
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
