/**
 * The Portfolio view split by currency: a card for each currency that has its own plugin (`currencies` = the panels of
 * the place 'portfolio-currency': currency-dollar, currency-euro) and one for all the others, paper and real money apart. The cards picked (one, several, All or None) decide which assets the Portfolio view, its table and
 * the assets list show (`onOnly`).
 */
import CurrencyCard from '../../../../client/src/components/CurrencyCard.jsx'
import { accountCurrency, currencySign, money, pct, quoteOf } from '../../../../client/src/format.js'
import { ledgerRows } from '../../../../client/src/ledger.js'
import { cashByGroup, currencyOf, groupOf, groupsFor, pickCard, ratesNeeded, selectionOf, splitByCurrency } from './split.js'
import { useRates } from './useRates.js'
import './currency.css'

const OTHER_COLOR = 'var(--ink-3)'

/** The bar with each currency's part of the open positions. */
function ShareBar({ groups }) {
  if (!groups.some((g) => g.share > 0)) return null
  const text = groups.filter((g) => g.share > 0).map((g) => `${g.label} ${pct(g.share * 100, 0)}`).join(', ')
  return (
    <div className="ccy__bar" role="img" aria-label={`Open positions: ${text}`}>
      {groups.map((g) => g.share > 0 && <span key={g.id} className="ccy__part" style={{ width: `${g.share * 100}%`, background: g.color ?? OTHER_COLOR }} />)}
    </div>
  )
}

export default function CurrencyPortfolios({ status, trades, only, onOnly, currencies = [] }) {
  const groups = groupsFor(currencies.map((c) => ({ id: c.Component.currency, label: c.label, color: c.Component.color, Card: c.Component })))
  const last = Object.fromEntries((status.symbols || []).map((s) => [s.symbol, s.lastPrice]))
  const rows = ledgerRows(status.positions || [], trades || [], last)
  const needed = ratesNeeded(rows, quoteOf)
  const answer = useRates(needed)
  // the paper cash of each card: one cash in the account's currency, or two (status.wallets, paper-wallets plugin)
  const cashOf = cashByGroup(status.wallets || [{ ccy: accountCurrency(), cash: status.cash }], groups, (w) => `${money(w.cash)} ${currencySign(w.ccy)}`)
  // paper always (it has the cash); real money only once there is some
  const kinds = [false, true].filter((live) => !live || rows.some((r) => r.live))
  const cards = kinds.flatMap((live) => splitByCurrency(rows.filter((r) => r.live === live), groups, quoteOf, answer?.rates).map((group) => ({
    id: `${live ? 'real' : 'paper'}-${group.id}`, group: group.id, live, data: group,
    label: `${group.label}${kinds.length > 1 ? (live ? ' (real money)' : ' (paper)') : ''}`,
    // a card can be picked when it has positions or trades, or (paper) when an asset of the list has its currency
    usable: group.lines.length > 0 || (!live && (status.symbols || []).some((s) => groupOf(currencyOf(quoteOf(s.symbol)), groups) === group.id)),
  })))
  const all = cards.filter((c) => c.usable).map((c) => c.id)
  const picked = only?.ids ?? null
  const pick = (ids) => onOnly(selectionOf(ids, cards, groups, quoteOf))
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
              {mine.map((c) => {
                const props = {
                  group: c.data, usable: c.usable, picked: c.usable && (!picked || picked.includes(c.id)),
                  cash: live ? null : cashOf[c.group], onPick: () => pick(pickCard(picked, c.id, all)),
                }
                return c.data.Card ? <c.data.Card key={c.id} {...props} /> : <CurrencyCard key={c.id} {...props} named color={OTHER_COLOR} />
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
