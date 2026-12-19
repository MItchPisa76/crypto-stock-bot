/**
 * The year-end duties part of the plugin's Settings dialog: the platforms (country, Italian intermediary, tax
 * haven), the holdings outside the bot, the duty rates and the quadro RW codes. Each change is saved at once
 * (POST /api/settings, section taxItaly) through `save(patch, toastText)` from ui/index.jsx.
 */
import { useState } from 'react'
import { money } from '../../../../client/src/format.js'
import { holdingFrom } from './dutyText.js'

const KINDS = [
  { id: 'account', label: 'Current account (cash)' },
  { id: 'product', label: 'Stocks, ETFs, bonds' },
  { id: 'crypto', label: 'Crypto-assets' },
]
const kindLabel = (id) => KINDS.find((k) => k.id === id)?.label || id
const CODE_KINDS = [
  { id: 'account', label: 'Current accounts and deposits' },
  { id: 'stock', label: 'Shares' },
  { id: 'fund', label: 'ETFs and ETCs (fund units, certificates)' },
  { id: 'contract', label: 'CFDs and forex (derivatives)' },
  { id: 'product', label: 'Securities account (entered by hand)' },
  { id: 'crypto', label: 'Crypto-assets' },
]

/** A number box saved when it loses focus, only when changed. */
function NumberBox({ value, busy, onSave, max, step = '0.01', width = 80, label }) {
  return (
    <input aria-label={label} type="number" min="0" max={max} step={step} defaultValue={value ?? ''} disabled={busy} style={{ width }}
      onBlur={(e) => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== value) onSave(v) }} />
  )
}

/** The platforms of the assets, and any already set: country, Italian intermediary, tax haven. */
function Platforms({ s, info, busy, save }) {
  const known = info?.rules.platformCountries || {}
  const venues = [...new Set([...(info?.assets || []).map((a) => a.id.split(':')[0]), ...Object.keys(s.platforms)])].sort()
  if (!venues.length) return null
  const set = (venue, patch, text) => save({ platforms: { [venue]: { ...s.platforms[venue], ...patch } } }, text)
  return (
    <>
      <h4 className="group__title">Platforms</h4>
      <p className="group__hint">The country of the company that holds your account, for quadro RW. A platform that is an Italian intermediary charges the stamp duty itself: it is left out of IVAFE and the crypto tax. A tax haven pays IVAFE at the higher rate.</p>
      <div className="taxes__platforms">
        {venues.map((v) => {
          const p = s.platforms[v] || {}
          return [
            <span key={`${v}-n`}>{v}</span>,
            <input key={`${v}-c`} aria-label={`Country of ${v}`} type="text" maxLength={60} placeholder={known[v] || 'country'} defaultValue={p.country ?? ''} disabled={busy} style={{ width: 140 }}
              onBlur={(e) => { const c = e.target.value.trim(); if (c !== (p.country ?? '')) set(v, { country: c }, `${v}: country ${c || 'as known'}`) }} />,
            <label key={`${v}-i`} className="check"><input type="checkbox" checked={!!p.italian} disabled={busy} onChange={(e) => set(v, { italian: e.target.checked }, `${v}: Italian intermediary ${e.target.checked ? 'on' : 'off'}`)} /><span>Italian intermediary</span></label>,
            <label key={`${v}-h`} className="check"><input type="checkbox" checked={!!p.haven} disabled={busy} onChange={(e) => set(v, { haven: e.target.checked }, `${v}: tax haven ${e.target.checked ? 'on' : 'off'}`)} /><span>Tax haven</span></label>,
          ]
        })}
      </div>
    </>
  )
}

const EMPTY = { kind: 'account', year: new Date().getFullYear() - 1, label: '', country: '', startValue: '', endValue: '', days: '365', sharePct: '100', averageBalance: '', maxValue: '' }

/** Holdings outside the bot, per year: cash on accounts abroad, other products, crypto in other wallets. */
function Holdings({ list, busy, onSave }) {
  const [d, setD] = useState(EMPTY)
  const h = holdingFrom(d)
  const field = (k, label, props = {}) => (
    <input aria-label={label} placeholder={label} value={d[k]} disabled={busy} onChange={(e) => setD({ ...d, [k]: e.target.value })} {...props} />
  )
  return (
    <>
      <h4 className="group__title">Holdings outside the bot</h4>
      <p className="group__hint">
        The bot only knows its own trades. Add here, for each year, what else you held abroad: the cash on a broker or bank account, other shares or funds, crypto in other wallets.
        Values in euro (a foreign currency at the monthly average rate of the month: December for 31 December), days held that year, and your share if it is held jointly. For a current account also the average balance and the highest value in the year: accounts with the same name count as one bank, and the flat IVAFE applies when their average balances, each times your share, add up to more than 5,000 €; accounts that never went over 15,000 € together and owe no IVAFE stay out of quadro RW.
      </p>
      <div className="taxes__holdings">
        {list.map((x, i) => (
          <div key={`${x.year}-${x.label}-${i}`} className="taxes__holding">
            <span>{x.year} · {kindLabel(x.kind)} · {x.label}{x.country ? ` (${x.country})` : ''}: {money(x.startValue)} € → {money(x.endValue)} €, {x.days} days{x.sharePct !== 100 ? `, ${x.sharePct}%` : ''}{x.kind === 'account' ? `, average ${money(x.averageBalance)} €` : ''}</span>
            <button className="btn btn--small btn--quiet" disabled={busy} onClick={() => onSave(list.filter((_, j) => j !== i), `Removed: ${x.label}`)}>Remove</button>
          </div>
        ))}
      </div>
      <div className="taxes__holdingform">
        <select aria-label="Kind of holding" value={d.kind} disabled={busy} onChange={(e) => setD({ ...d, kind: e.target.value })}>
          {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
        {field('year', 'Year of the holding', { type: 'number', min: 2000, max: 2100, style: { width: 80 } })}
        {field('label', 'Name, e.g. the bank', { maxLength: 60, style: { width: 160 } })}
        {field('country', 'Country', { maxLength: 60, style: { width: 110 } })}
        {field('startValue', 'Value at the start €', { type: 'number', min: 0, step: '0.01', style: { width: 130 } })}
        {field('endValue', 'Value at the end €', { type: 'number', min: 0, step: '0.01', style: { width: 130 } })}
        {field('days', 'Days held', { type: 'number', min: 1, max: 366, style: { width: 90 } })}
        {field('sharePct', 'Your share %', { type: 'number', min: 0.01, max: 100, step: '0.01', style: { width: 100 } })}
        {d.kind === 'account' && field('averageBalance', 'Average balance €', { type: 'number', min: 0, step: '0.01', style: { width: 130 } })}
        {d.kind === 'account' && field('maxValue', 'Highest value €', { type: 'number', min: 0, step: '0.01', style: { width: 120 } })}
        <button className="btn btn--small" disabled={busy || !h} onClick={() => { onSave([...list, h], `Added: ${h.label}`); setD({ ...EMPTY, kind: d.kind, year: d.year }) }}>Add</button>
      </div>
    </>
  )
}

const DUTY_RATES = [
  { id: 'ivafe', label: 'IVAFE (%)', max: 5 },
  { id: 'ivafeHaven', label: 'IVAFE in a tax haven (%)', max: 5 },
  { id: 'ivca', label: 'Crypto tax IVCA (%)', max: 5 },
  { id: 'accountFlat', label: 'Current account, flat (€ a year)', max: 1000 },
]

/** The duty rates and the quadro RW codes: corrected here when the law or the instructions change. */
function RatesAndCodes({ s, info, busy, save }) {
  const codes = info?.rules.rwCodes
  return (
    <>
      <h4 className="group__title">Rates of the year-end duties</h4>
      <div className="taxes__rates">
        {DUTY_RATES.map((r) => [
          <span key={r.id}>{r.label}</span>,
          <span key={`${r.id}-v`}><NumberBox label={r.label} value={s.dutyRates[r.id]} max={r.max} busy={busy} onSave={(v) => v !== null && save({ dutyRates: { [r.id]: v } }, `${r.label}: ${v}`)} /></span>,
        ])}
      </div>
      {codes && (
        <>
          <h4 className="group__title">Quadro RW codes</h4>
          <p className="group__hint">The codes of the kind of holding in quadro RW (column 3), from the instructions of Redditi PF 2026. Change them only if a later year's instructions change them.</p>
          <div className="taxes__rates">
            {CODE_KINDS.map((k) => [
              <span key={k.id}>{k.label}</span>,
              <span key={`${k.id}-v`}><NumberBox label={`Code for ${k.label}`} value={s.rwCodes?.[k.id] ?? codes.kinds[k.id]} step="1" max={99} width={60} busy={busy}
                onSave={(v) => Number.isInteger(v) && save({ rwCodes: { ...codes.kinds, ...(s.rwCodes || {}), [k.id]: v } }, `Quadro RW code for ${k.label}: ${v}`)} /></span>,
            ])}
          </div>
          {s.rwCodes && <button className="btn btn--small btn--quiet" disabled={busy} onClick={() => save({ rwCodes: null }, 'Quadro RW codes: the built-in ones')}>Use the built-in codes</button>}
        </>
      )}
    </>
  )
}

export default function DutySettings({ s, info, busy, save }) {
  return (
    <>
      <h3 className="group__title">Held abroad: IVAFE, crypto tax and quadro RW</h3>
      <Platforms s={s} info={info} busy={busy} save={save} />
      <Holdings list={s.holdings || []} busy={busy} onSave={(list, text) => save({ holdings: list }, text)} />
      <RatesAndCodes s={s} info={info} busy={busy} save={save} />
    </>
  )
}
