/**
 * Dashboard parts of the tax-italy plugin, found by client/src/pluginUi.js: its Settings dialog on the Plugins tab
 * (rates, the open points, the year-end duties part DutySettings.jsx, the category of each asset) and the Taxes
 * tab (TaxesTab.jsx with DutiesPanel.jsx).
 */
import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { money } from '../../../../client/src/format.js'
import BacktestTax from './BacktestTax.jsx'
import TaxesTab from './TaxesTab.jsx'
import DutySettings from './DutySettings.jsx'
import './taxes.css'

const RATES = [
  { id: 'diversi', label: 'Stocks, ETCs, CFDs, forex' },
  { id: 'etfGains', label: 'ETF gains' },
  { id: 'emt', label: 'Euro stablecoins' },
]
const LOSS_BASKETS = [
  { id: 'diversi', label: 'Financial (stocks, ETCs, ETFs, CFDs, forex)' },
  { id: 'crypto', label: 'Crypto-assets' },
  { id: 'emt', label: 'Euro stablecoins' },
]

/** Losses declared in earlier returns (before the bot, or other brokers): a list saved as a whole. */
function EarlierLosses({ list, busy, onSave }) {
  const [draft, setDraft] = useState({ basket: 'diversi', year: new Date().getFullYear() - 1, amount: '' })
  const add = () => {
    const amount = Number(draft.amount)
    if (!(amount > 0)) return
    onSave([...list, { basket: draft.basket, year: Number(draft.year), amount }], `Earlier loss added: ${money(amount)} € from ${draft.year}`)
    setDraft({ ...draft, amount: '' })
  }
  return (
    <>
      <h4 className="group__title">Losses from earlier returns</h4>
      <p className="group__hint">Losses you declared in the return of their year (quadro RT) and have not used yet, for example from another broker. They reduce the bot's gains of the same kind for 4 years after their year, the oldest first. Enter each loss as declared, less any part you already used against gains made outside the bot.</p>
      <div className="taxes__losses">
        {list.map((l, i) => [
          <span key={`b${i}`}>{LOSS_BASKETS.find((b) => b.id === l.basket)?.label}</span>,
          <span key={`y${i}`}>{l.year}</span>,
          <span key={`a${i}`}>{money(l.amount)} €</span>,
          <button key={`r${i}`} className="btn btn--small btn--quiet" disabled={busy} onClick={() => onSave(list.filter((_, j) => j !== i), 'Earlier loss removed')}>Remove</button>,
        ])}
        <select aria-label="Kind of loss" value={draft.basket} disabled={busy} onChange={(e) => setDraft({ ...draft, basket: e.target.value })}>
          {LOSS_BASKETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
        <input aria-label="Year of the loss" type="number" min="2000" max="2100" step="1" value={draft.year} disabled={busy} style={{ width: 80 }} onChange={(e) => setDraft({ ...draft, year: e.target.value })} />
        <input aria-label="Amount in euro" type="number" min="0" step="0.01" placeholder="€" value={draft.amount} disabled={busy} style={{ width: 100 }} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
        <button className="btn btn--small" disabled={busy || !(Number(draft.amount) > 0)} onClick={add}>Add</button>
      </div>
    </>
  )
}

const SWITCHES = [
  { id: 'includePaper', label: 'Also show paper trades on the Taxes tab, as a what-if' },
  { id: 'downloadRates', label: 'Download the ECB euro exchange rates for trades in other currencies (from the ECB website)' },
  { id: 'stablecoinSwapTaxable', label: 'A crypto sold for USDT or USDC counts as a taxable sale (the careful reading; not settled)' },
  { id: 'cryptoLossesOffsetOthers', label: 'Crypto losses and the other financial gains offset each other (not settled: off counts on nothing)' },
  { id: 'ivafeOnContracts', label: 'Count CFDs and forex positions for IVAFE (not settled: off leaves them out)' },
]

function Settings({ busy, onToast }) {
  const [s, setS] = useState(null)
  const [info, setInfo] = useState(null)
  useEffect(() => {
    let alive = true
    api.get('/api/settings').then((r) => { if (alive) setS(r.taxItaly || null) }).catch(() => {})
    api.get('/api/taxes').then((r) => { if (alive) setInfo(r) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (!s) return null
  const save = async (patch, text) => {
    try {
      const r = await api.post('/api/settings', { taxItaly: patch })
      setS(r.settings?.taxItaly || s)
      onToast?.({ text })
    } catch (e) { onToast?.({ text: e.message, error: true }) }
  }
  const rateInput = (value, onSave) => (
    <input type="number" min="0" max="60" step="0.5" defaultValue={value} disabled={busy} style={{ width: 70 }}
      onBlur={(e) => { const v = Number(e.target.value); if (v !== value) onSave(v) }} />
  )
  return (
    <>
      <h3 className="group__title">Italian taxes</h3>
      <p className="group__hint">
        For a private person resident in Italy who declares the trades on their own (regime dichiarativo). The rates follow the law checked on {info?.rules.checked || '…'};
        change them here when the law changes. The figures are an estimate to check with an adviser.
      </p>
      {SWITCHES.map((w) => (
        <label key={w.id} className="check">
          <input type="checkbox" checked={s[w.id]} disabled={busy} onChange={(e) => save({ [w.id]: e.target.checked }, `${w.label}: ${e.target.checked ? 'on' : 'off'}`)} />
          <span>{w.label}</span>
        </label>
      ))}
      <h4 className="group__title">Rates (%)</h4>
      <div className="taxes__rates">
        {RATES.map((r) => [<span key={r.id}>{r.label}</span>, <span key={`${r.id}-v`}>{rateInput(s.rates[r.id], (v) => save({ rates: { [r.id]: v } }, `${r.label}: ${v}%`))}</span>])}
        {Object.entries(s.rates.crypto).map(([y, v]) => [<span key={y}>Crypto from {y}</span>, <span key={`${y}-v`}>{rateInput(v, (n) => save({ rates: { crypto: { [y]: n } } }, `Crypto from ${y}: ${n}%`))}</span>])}
      </div>
      <EarlierLosses list={s.earlierLosses || []} busy={busy} onSave={(list, text) => save({ earlierLosses: list }, text)} />
      <DutySettings s={s} info={info} busy={busy} save={save} />
      <h4 className="group__title">Category of each asset</h4>
      <p className="group__hint">Guessed from the asset's type. ETFs and ETCs look like stocks to the bot: set them here.</p>
      <div className="taxes__cats">
        {(info?.assets || []).map((a) => [
          <span key={a.id}>{a.id}</span>,
          <select key={`${a.id}-c`} value={s.categories[a.id] || ''} disabled={busy}
            onChange={(e) => save({ categories: { [a.id]: e.target.value || null } }, `${a.id}: ${e.target.value ? info.rules.categories[e.target.value].label : 'from its type'}`)}>
            <option value="">From its type</option>
            {Object.entries(info.rules.categories).map(([id, c]) => <option key={id} value={id}>{c.label}</option>)}
          </select>,
        ])}
      </div>
    </>
  )
}

/** "Now:" line on the Plugins tab: this year's real-money estimate. */
const recap = ({ status }) => {
  const t = status?.taxItaly
  if (!t) return null
  return `${t.year}: ${t.trades} real ${t.trades === 1 ? 'trade' : 'trades'} counted, estimated tax ${money(t.tax)} €${t.excluded ? `, ${t.excluded} not counted` : ''}${t.duties ? `, year-end duties ${money(t.duties)} €` : ''}${Number.isFinite(t.afterTax) ? `, profit after tax ${money(t.afterTax)} €` : ''}`
}

export default { settings: Settings, recap, tabs: { taxes: TaxesTab }, panels: { 'backtest-result': BacktestTax } }
