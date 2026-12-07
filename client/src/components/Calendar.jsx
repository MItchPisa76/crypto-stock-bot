import { useEffect, useMemo, useState } from 'react'
import { api } from '../api.js'
import { clock, dateTime, splitId } from '../format.js'

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEK = [1, 2, 3, 4, 5, 6, 0]
const EVENT_NAMES = { FOMC: 'Fed (FOMC)', ECB: 'ECB decision', CPI: 'US inflation (CPI)', NFP: 'US jobs report' }

const inMinutes = (ms) => {
  const m = Math.round(ms / 60000)
  if (m < 1) return 'now'
  if (m < 90) return `in ${m} min`
  if (m < 48 * 60) return `in ${Math.round(m / 60)} h`
  return `in ${Math.round(m / 1440)} days`
}
const weekdayTime = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
const shortDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString([], { day: 'numeric', month: 'short' })

/** Market open or closed, the next holiday, and the next important events for your assets. */
export function TodayStrip({ calendar, now }) {
  const t = calendar?.today
  if (!t) return null
  return (
    <section className="today" aria-label="Today">
      <strong className="today__title">Today</strong>
      {t.markets.map((m) => (
        <span key={m.mic} className="today__item" title={m.nextHoliday && !m.nextHoliday.verified ? `Dates after ${m.verifiedTo} come from the holiday rules and have not been checked against the exchange yet.` : undefined}>
          <span className={`dot ${m.open ? 'dot--on' : 'dot--off'}`} aria-hidden="true" />
          <b>{m.name}</b>{' '}
          {m.open ? `open, closes ${clock(m.closesAt)}${m.early ? ' (half day)' : ''}` : m.opensAt ? `closed, opens ${weekdayTime(m.opensAt)}` : 'closed'}
          {m.nextHoliday && <span className="today__sub"> · next: {shortDate(m.nextHoliday.date)} {m.nextHoliday.name}{m.nextHoliday.status === 'early' ? ` (closes ${m.nextHoliday.close})` : ''}</span>}
        </span>
      ))}
      {t.crypto && <span className="today__item"><span className="dot dot--on" aria-hidden="true" /><b>Crypto</b> open all the time</span>}
      {t.events.map((e) => (
        <span key={`${e.type}-${e.time}-${e.symbol || ''}`} className={`today__item ${e.time - now < 3 * 3_600_000 ? 'today__item--soon' : ''}`}>
          {e.name} {e.dateOnly ? `on ${dateTime(e.time)}` : inMinutes(e.time - now)}
        </span>
      ))}
      {!t.eventsLoaded && <span className="today__item today__sub">No economic calendar loaded for today</span>}
    </section>
  )
}

/** "Blocked: FOMC in 40 minutes" / "Smaller (50%): Saturday" for a signal. */
export function calendarText(c) {
  if (!c?.text) return null
  return c.text.replace(/^blocked: /, 'Blocked: ').replace(/^size (\d+)%: /, 'Smaller ($1%): ')
}

function Mode({ rule, onChange, disabled }) {
  return (
    <div className="calrule__mode">
      <div className="seg seg--small" role="radiogroup" aria-label="What the rule does">
        {[['off', 'Off'], ['block', 'No new buys'], ['scale', 'Smaller buys']].map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={rule.mode === v} disabled={disabled} onClick={() => onChange({ mode: v })}>{label}</button>
        ))}
      </div>
      {rule.mode === 'scale' && (
        <label className="calrule__size">size <input type="number" min={1} max={99} step={1} value={Math.round(rule.scale * 100)} disabled={disabled} onChange={(e) => onChange({ scale: Number(e.target.value) / 100 })} />% of normal</label>
      )}
    </div>
  )
}

const num = (v, set, { min, max, w = 56 } = {}) => (
  <input type="number" min={min} max={max} value={v} style={{ width: w }} onChange={(e) => set(Number(e.target.value))} />
)
const zoneSel = (v, set) => (
  <select value={v} onChange={(e) => set(e.target.value)}><option value="local">your time</option><option value="market">the market's time</option></select>
)

/** One sentence per rule, with its inputs. */
function RuleText({ name, r, set, isStock }) {
  switch (name) {
    case 'weekdays': return (
      <>On{' '}
        <span className="calrule__days">{WEEK.map((d) => (
          <button key={d} type="button" className={`chip chip--btn ${r.days.includes(d) ? 'chip--on' : ''}`} aria-pressed={r.days.includes(d)} onClick={() => set({ days: r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d] })}>{DAY_SHORT[d]}</button>
        ))}</span>{' '}in {zoneSel(r.zone, (zone) => set({ zone }))}</>
    )
    case 'hours': return (
      <><select value={r.act} onChange={(e) => set({ act: e.target.value })}><option value="inside">Between</option><option value="outside">Outside</option></select>{' '}
        <input type="time" value={r.from} onChange={(e) => set({ from: e.target.value })} /> and <input type="time" value={r.to} onChange={(e) => set({ to: e.target.value })} />, {zoneSel(r.zone, (zone) => set({ zone }))}</>
    )
    case 'firstMinutes': return <>More than {num(r.minutes, (minutes) => set({ minutes }), { min: 5, max: 600, w: 64 })} minutes after the stock market opens{!isStock && ' (stocks only)'}</>
    case 'turnOfMonth': return (
      <><select value={r.act} onChange={(e) => set({ act: e.target.value })}><option value="outside">Outside</option><option value="inside">Inside</option></select>{' '}
        the turn of the month: the last {num(r.before, (before) => set({ before }), { min: 0, max: 10, w: 48 })} and first {num(r.after, (after) => set({ after }), { min: 0, max: 10, w: 48 })} trading days</>
    )
    case 'preHoliday': return <>The last {num(r.days, (days) => set({ days }), { min: 1, max: 5, w: 48 })} trading day(s) before a market holiday{!isStock && ' (crypto has no holidays)'}</>
    case 'halfDays': return <>Half days, when the market closes early</>
    case 'macro': return (
      <>From {num(r.before, (before) => set({ before }), { min: 0, max: 1440, w: 64 })} minutes before to {num(r.after, (after) => set({ after }), { min: 0, max: 1440, w: 64 })} minutes after{' '}
        <span className="calrule__days">{Object.keys(EVENT_NAMES).map((k) => (
          <button key={k} type="button" className={`chip chip--btn ${r.types.includes(k) ? 'chip--on' : ''}`} aria-pressed={r.types.includes(k)} onClick={() => set({ types: r.types.includes(k) ? r.types.filter((x) => x !== k) : [...r.types, k] })}>{EVENT_NAMES[k]}</button>
        ))}</span></>
    )
    case 'earnings': return <>From {num(r.daysBefore, (daysBefore) => set({ daysBefore }), { min: 0, max: 10, w: 48 })} trading days before the company's earnings until the day itself{!isStock && ' (stocks only)'}</>
    default: return null
  }
}

const RULE_ORDER = ['weekdays', 'hours', 'firstMinutes', 'turnOfMonth', 'preHoliday', 'halfDays', 'macro', 'earnings']

/** Calendar tab: the rules (all assets or this one), recent decisions and the event files. */
export function CalendarPanel({ status, symbol, pair, busy, onToast }) {
  const [settings, setSettings] = useState(null)
  useEffect(() => { api.get('/api/settings').then(setSettings).catch(() => {}) }, [])
  const onSave = async (calendar) => {
    try {
      const r = await api.post('/api/settings', { calendar })
      setSettings(r.settings)
      onToast({ text: 'Calendar rules saved' })
    } catch (e) { onToast({ text: e.message, error: true }) }
  }
  const cal = settings?.calendar
  const [scope, setScope] = useState('all')
  const own = cal?.assets?.[symbol] || {}
  const base = useMemo(() => {
    if (!cal) return null
    if (scope === 'all') return cal.global
    return Object.fromEntries(Object.keys(cal.global).map((n) => [n, own[n] || cal.global[n]]))
  }, [cal, scope, symbol]) // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState(base)
  const [mine, setMine] = useState({}) // asset scope: which rules this asset sets itself
  useEffect(() => { setDraft(base); setMine(Object.fromEntries(Object.keys(own).map((k) => [k, true]))) }, [base]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!cal || !draft) return <p className="group__hint">Loading…</p>
  const asset = status.symbols.find((s) => s.symbol === symbol)
  const isStock = asset?.type === 'stock'
  const set = (name) => (patch) => { setDraft({ ...draft, [name]: { ...draft[name], ...patch } }); if (scope === 'asset') setMine({ ...mine, [name]: true }) }
  const changed = JSON.stringify(draft) !== JSON.stringify(base) || (scope === 'asset' && JSON.stringify(Object.keys(mine).filter((k) => mine[k]).sort()) !== JSON.stringify(Object.keys(own).sort()))
  const save = () => {
    if (scope === 'all') return onSave({ global: draft })
    const keep = Object.fromEntries(Object.keys(draft).filter((k) => mine[k]).map((k) => [k, draft[k]]))
    return onSave({ assets: { [symbol]: Object.keys(keep).length ? keep : null } })
  }
  const info = status.calendar
  const ev = info?.events
  return (
    <div className="calpanel">
      <div className="group">
        <h3 className="group__title">Calendar and event rules</h3>
        <p className="group__hint">Rules that hold back new buys at certain times. They never stop a sale, a stop-loss or a take-profit. All rules are off until you turn them on. Real-money buys can be blocked but are never made smaller. Times use {info?.timezone || 'your time zone'}.</p>
        <div className="seg seg--small" role="radiogroup" aria-label="Which assets">
          <button type="button" role="radio" aria-checked={scope === 'all'} onClick={() => setScope('all')}>All assets</button>
          <button type="button" role="radio" aria-checked={scope === 'asset'} onClick={() => setScope('asset')}>Only {pair}</button>
        </div>
        {scope === 'asset' && <p className="group__hint">Rules marked "own rule" apply to {pair} instead of the rule for all assets.</p>}
        <div className="calrules">
          {RULE_ORDER.map((name) => (
            <div className="calrule" key={name}>
              <div className="calrule__text"><RuleText name={name} r={draft[name]} set={set(name)} isStock={isStock} /></div>
              <Mode rule={draft[name]} onChange={set(name)} disabled={busy} />
              {scope === 'asset' && (
                <label className="calrule__own"><input type="checkbox" checked={!!mine[name]} onChange={(e) => { setMine({ ...mine, [name]: e.target.checked }); if (!e.target.checked) setDraft({ ...draft, [name]: cal.global[name] }) }} /> own rule</label>
              )}
            </div>
          ))}
          <div className="calrule">
            <div className="calrule__text">
              <label><input type="checkbox" checked={draft.afterEvent.breakoutOnly} onChange={(e) => set('afterEvent')({ breakoutOnly: e.target.checked })} /> After an event (one of the above, or earnings), allow only breakout buys for</label>{' '}
              {num(draft.afterEvent.hours, (hours) => set('afterEvent')({ hours }), { min: 1, max: 168, w: 56 })} hours
            </div>
            {scope === 'asset' && <label className="calrule__own"><input type="checkbox" checked={!!mine.afterEvent} onChange={(e) => setMine({ ...mine, afterEvent: e.target.checked })} /> own rule</label>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn btn--solid" disabled={busy || !changed} onClick={save}>Save rules</button>
          {changed && <button className="btn" onClick={() => { setDraft(base); setMine(Object.fromEntries(Object.keys(own).map((k) => [k, true]))) }}>Undo changes</button>}
        </div>
      </div>

      <div className="group">
        <h3 className="group__title">Recent decisions</h3>
        {info?.log?.length ? (
          <ul className="callog">
            {info.log.map((x, i) => (
              <li key={i}><span className={`chip ${x.kind === 'blocked' ? 'chip--loss' : 'chip--warn'}`}>{x.kind === 'blocked' ? 'Blocked' : 'Smaller'}</span> {splitId(x.symbol).symbol} {dateTime(x.at)}: {x.text.replace(/^(blocked|size \d+%): /, '')}{x.live ? ' (real money)' : ''}</li>
            ))}
          </ul>
        ) : <p className="group__hint">No buy has been blocked or made smaller yet.</p>}
      </div>

      <div className="group">
        <h3 className="group__title">Economic and earnings calendars</h3>
        {ev?.demo ? (
          <p className="group__hint">Demo: the events shown are made up.</p>
        ) : (
          <>
            <p className="group__hint">The bot reads every .csv and .ics file in <code>{ev?.folder || 'data/events'}</code>. Use the official calendars (Fed, ECB, BLS) and say which period a file is complete for; the README shows the format. Earnings dates for US stocks also come from Finnhub when FINNHUB_API_KEY is set.</p>
            <p className="group__hint">{ev?.macroCovered ? `Economic events loaded for today (${ev.macroCount} events in ${ev.sources.join(', ')}).` : 'No economic calendar covers today: the event rules do nothing until you add one.'}</p>
            {ev?.earningsMissing?.length > 0 && <p className="group__hint">No earnings dates for {ev.earningsMissing.join(', ')}: the earnings rule does nothing for {ev.earningsMissing.length === 1 ? 'it' : 'them'}.</p>}
          </>
        )}
        {ev?.problems?.length > 0 && <ul className="notes">{ev.problems.slice(-6).map((p, i) => <li key={i}>{p}</li>)}</ul>}
        {!ev?.demo && <button className="btn btn--small" disabled={busy} onClick={() => api.post('/api/calendar/reload').then(() => onToast({ text: 'Event files read again' })).catch((e) => onToast({ text: e.message, error: true }))}>Read the files again</button>}
      </div>
    </div>
  )
}
