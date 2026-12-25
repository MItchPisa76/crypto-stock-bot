import { useEffect, useState } from 'react'
import { money } from '../format.js'

/**
 * How much each paper buy spends (setting `paperBuyAmount`): null = the same as the real-money maximum
 * (`standard`, LIVE_MAX_ORDER), a number = the user's amount, 0 = no amount, the risk limits decide.
 */
export default function PaperBuyAmount({ value = null, standard = 50, currencyOff = null, onChange }) {
  const mode = value === null ? 'standard' : value === 0 ? 'risk' : 'amount'
  const [picked, setPicked] = useState(mode) // the choice shown: "My amount" is saved only with its Save button
  const [text, setText] = useState(String(value || standard))
  useEffect(() => { setPicked(mode); if (value) setText(String(value)) }, [mode, value])

  const amount = Number(text.replace(',', '.'))
  const valid = amount >= 1 && amount <= 1_000_000
  const pick = (next) => {
    setPicked(next)
    if (next === 'standard') onChange(null)
    if (next === 'risk') onChange(0)
  }
  const choices = [
    { id: 'standard', name: `Same as real money: ${money(standard, 0)}`, desc: 'The most one real buy may spend (LIVE_MAX_ORDER in your .env file), so paper and real results compare.' },
    { id: 'amount', name: 'My amount', desc: 'Every paper buy spends this much.' },
    { id: 'risk', name: 'As much as the risk limits allow', desc: 'Each buy is sized from the risk per trade and the largest position below. Usually much larger.' },
  ]

  return (
    <>
      <h3 className="group__title">Amount per paper buy</h3>
      <p className="group__hint">
        In the currency of each asset{currencyOff ? '' : ': 100 means 100 € for BTC/EUR and 100 $ for BTC/USDT'}. The risk limits and the free cash can still make a buy smaller.
        Stocks bought in whole shares are skipped when one share costs more. Real buys always keep their own maximum of {money(standard, 0)}.
      </p>
      <div className="choice" role="radiogroup" aria-label="Amount per paper buy">
        {choices.map((c) => (
          <label key={c.id}>
            <input type="radio" name="paper-buy" checked={picked === c.id} onChange={() => pick(c.id)} />
            <span className="choice__name">{c.name}</span>
            <span className="choice__desc">{c.desc}</span>
          </label>
        ))}
      </div>
      {picked === 'amount' && (
        <form className="buyamount" onSubmit={(e) => { e.preventDefault(); if (valid) onChange(amount) }}>
          <input type="text" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} aria-label="Amount for each paper buy" />
          <button className="btn btn--small btn--solid" disabled={!valid || amount === value}>Save</button>
          {!valid && <span className="form-error">Type a number from 1 to 1,000,000.</span>}
        </form>
      )}
    </>
  )
}
