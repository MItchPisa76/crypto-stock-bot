import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { Dialog } from './Controls.jsx'
import { WaitNote } from './WaitNote.jsx'
import { priceIn, splitId, usd as money, venueName } from '../format.js'

const pctText = (v) => (v ? String(Math.round(v * 10000) / 100) : '0')

/**
 * Open a paper position by hand at the latest price. Defaults come from the bot: the size it would pick
 * and the asset's stop-loss, take-profit and trailing stop. With the trade-cfd plugin it can also sell short
 * (and use leverage on stocks); the server says what is allowed (canShort, canLeverage).
 * previews: plugin panels for this form (the view-orbit plugin's orbit preview); each gets `draft`, the form's values
 * (plus `livePrice`, the asset's latest price from the live updates, and `canShort`).
 */
// what a sell signal does to the position (the strategy option "On a sell signal", src/strategy/exitChoice.js)
const EXIT_LABELS = [['sell', 'Sell'], ['fees', 'Sell once the fees are covered'], ['tighten', 'Tighten the stop'], ['ignore', 'Ignore it']]
const exitLabel = (v) => (EXIT_LABELS.find(([k]) => k === v)?.[1] || 'Sell').toLowerCase()

export default function OpenPositionDialog({ open, onClose, onOpened, symbols, initial, previews = [] }) {
  const [id, setId] = useState(initial)
  const [info, setInfo] = useState(null)
  const [value, setValue] = useState('')
  const [stop, setStop] = useState('')
  const [target, setTarget] = useState('')
  const [trail, setTrail] = useState('')
  const [lev, setLev] = useState(null) // null: the dashboard's leverage
  const [side, setSide] = useState(null) // null: what the plugin chose for this asset ('short' starts on short), else 'long' / 'short'
  const [exitChoice, setExitChoice] = useState('') // '' = the strategy's "On a sell signal" option
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (open) { setId(initial); setError(''); setLev(null); setSide(null); setExitChoice('') } }, [open, initial])
  useEffect(() => {
    if (!open || !id) return
    let live = true
    setInfo(null)
    setLev(null)
    setSide(null)
    api.get(`/api/open?symbol=${encodeURIComponent(id)}`).then((d) => {
      if (!live) return
      setInfo(d)
      if (d.canShort && d.direction === 'short') setSide('short') // the plugin trades this asset short: start there (asks again for the short's numbers)
      setValue(d.suggestedValue ? String(Math.floor(d.suggestedValue)) : '')
      setStop(pctText(d.stopLossPct))
      setTarget(pctText(d.takeProfitPct))
      setTrail(pctText(d.trailingStopPct))
    }).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [open, id])
  const short = side === null ? !!info?.canShort && info?.direction === 'short' : side === 'short' && !!info?.canShort
  // another leverage or direction: new cash limit and liquidation price (the amount and stops you typed are kept)
  useEffect(() => {
    if (!open || !id || (lev === null && side === null)) return
    let live = true
    const q = `${lev === null ? '' : `&leverage=${lev}`}${short ? '&short=true' : ''}`
    api.get(`/api/open?symbol=${encodeURIComponent(id)}${q}`).then((d) => live && setInfo(d)).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [open, id, lev, side]) // eslint-disable-line react-hooks/exhaustive-deps
  const ceiling = info?.leverageCeiling || 1
  const levels = [1, 2, 3, 5, 10].filter((l) => l <= ceiling)
  if (!levels.includes(ceiling) && ceiling > 1) levels.push(ceiling)
  const leverage = info?.leverage || 1

  // the live price from the dashboard's live updates (the form's own price is from when it asked the server);
  // the buy itself always fills at the bot's latest price. Liquidation scales with the price at the same leverage.
  const now = symbols.find((s) => s.symbol === id)?.lastPrice || info?.price
  const liquidation = info?.liquidationPrice && info?.price ? info.liquidationPrice * (now / info.price) : null

  const v = Number(value)
  const stopPct = Number(stop) / 100
  const ready = info?.ok && v > 0 && Number.isFinite(stopPct) && !(short && Number(target) >= 100)
  const qty = ready ? v / now : 0
  const fee = ready ? v * info.feePct : 0
  const lossAtStop = ready ? v * stopPct + 2 * fee : 0
  const tooBig = ready && v > info.maxValue
  const margin = ready ? v / leverage : 0
  const liqFirst = ready && leverage > 1 && (stopPct <= 0 || stopPct >= 1 / leverage - 0.005)

  const submit = async (e) => {
    e?.preventDefault()
    if (!ready || tooBig) return
    setSaving(true)
    setError('')
    try {
      await api.post('/api/open', {
        symbol: id, value: v, stopLossPct: stopPct, takeProfitPct: Number(target) / 100, trailingStopPct: Number(trail) / 100, leverage, short,
        ...(exitChoice ? { signalExit: exitChoice } : {}),
      })
      onOpened(`${short ? 'Sold short' : 'Bought'} ${splitId(id).symbol} for ${money(v)}${leverage > 1 ? ` at ${leverage}x` : ''}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const name = splitId(id || '').symbol
  const verb = short ? 'Sell short' : 'Buy'
  const liqLine = short
    ? `Uses ${money(margin)} of your cash as margin. If the price rises to ${priceIn(liquidation, id)} the position is closed and the margin is lost. `
    : `Uses ${money(margin)} of your cash as margin; the rest is borrowed. If the price falls to ${priceIn(liquidation, id)} the position is closed and the margin is lost. `
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Open a position"
      actions={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn--solid" onClick={submit} disabled={!ready || tooBig || saving}>{saving ? (short ? 'Selling' : 'Buying') : ready ? `${verb} ${name} for ${money(v)}` : verb}</button>
        </>
      }
    >
      <form className="addasset" onSubmit={submit}>
        <label className="field">
          <span>Asset</span>
          <select value={id} onChange={(e) => setId(e.target.value)}>
            {symbols.map((s) => <option key={s.symbol} value={s.symbol}>{splitId(s.symbol).symbol} ({venueName(splitId(s.symbol).venue)})</option>)}
          </select>
        </label>

        {!info && !error && <WaitNote key={id} what="the latest price" source={venueName(splitId(id).venue)} />}
        {info && !info.ok && <p className="form-error" role="alert">{info.reason}</p>}
        {info?.ok && (
          <>
            <p className="group__hint" style={{ margin: 0 }}>
              Paper trade at the latest price, {priceIn(now, id)} (updates live). Cash available {money(info.cash)}.
            </p>
            <div className="field">
              <span>Direction</span>
              {info.canShort ? (
                <div className="seg" role="radiogroup" aria-label="Direction">
                  <button type="button" role="radio" aria-checked={!short} onClick={() => setSide('long')}>Buy (long)</button>
                  <button type="button" role="radio" aria-checked={short} onClick={() => setSide('short')}>Sell short</button>
                </div>
              ) : (
                <span className="group__hint">Buy (long). Switch on the trade-cfd plugin (Plugins tab) to sell short as well.</span>
              )}
              {short && <span className="group__hint">A short sells first and buys back later: it gains when the price falls. The stop-loss and trailing stop sit above the price, the take-profit below it.</span>}
            </div>
            <div className="field">
              <span>Leverage</span>
              {info.canLeverage && levels.length > 1 ? (
                <div className="seg" role="radiogroup" aria-label="Leverage">
                  {levels.map((l) => (
                    <button key={l} type="button" role="radio" aria-checked={leverage === l} onClick={() => setLev(l)}>{l}x</button>
                  ))}
                </div>
              ) : (
                <span className="group__hint">
                  1x.{' '}
                  {info.canLeverage
                    ? 'The most leverage allowed is 1x: raise MAX_LEVERAGE_CEILING in .env to choose more.'
                    : 'Stocks are bought without leverage. Switch on the trade-cfd plugin (Plugins tab) to trade them like a CFD, with leverage.'}
                </span>
              )}
            </div>
            <label className="field">
              <span>Position value in dollars{info.suggestedValue ? ` (the bot would buy ${money(info.suggestedValue)}${leverage > 1 ? ' at 1x' : ''})` : ''}</span>
              <input type="number" min="1" step="1" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
            </label>
            <div className="openpos__row">
              <label className="field">
                <span>Stop-loss %</span>
                <input type="number" min="0" max="50" step="0.1" value={stop} onChange={(e) => setStop(e.target.value)} />
              </label>
              <label className="field">
                <span>Take-profit %</span>
                <input type="number" min="0" max="500" step="0.1" value={target} onChange={(e) => setTarget(e.target.value)} />
              </label>
              <label className="field">
                <span>Trailing stop %</span>
                <input type="number" min="0" max="50" step="0.1" value={trail} onChange={(e) => setTrail(e.target.value)} />
              </label>
            </div>
            <label className="field" style={{ maxWidth: 420 }}>
              <span>When a {short ? 'buy (cover)' : 'sell'} signal comes</span>
              <select value={exitChoice} onChange={(e) => setExitChoice(e.target.value)}>
                <option value="">As the strategy says ({exitLabel(info.signalExit)})</option>
                {EXIT_LABELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <small className="group__hint">Kept with this position. The stop-loss, take-profit and trailing stop always stay.</small>
            </label>
            {previews.map((p) => (
              <p.Component
                key={p.id + p.label}
                draft={{
                  assetId: id, price: info.price, short, leverage, value: v || 0, canShort: !!info.canShort,
                  livePrice: now, // moves with the live updates; price stays the one the form got (the preview's middle ring)
                  stopPct: Math.max(0, stopPct || 0), takeProfitPct: Math.max(0, Number(target) / 100 || 0),
                  trailPct: Math.max(0, Number(trail) / 100 || 0), feePct: info.feePct || 0, liquidationPrice: info.liquidationPrice || null,
                }}
              />
            ))}
            {ready && !tooBig && (
              <p className="group__hint" style={{ margin: 0 }}>
                {short ? 'Sells' : 'Buys'} about {qty.toPrecision(4)} {name.split('/')[0]} (fee about {money(fee)}).{' '}
                {short && stopPct > 0 && `Stop-loss at ${priceIn(now * (1 + stopPct), id)}${Number(target) > 0 ? `, take-profit at ${priceIn(now * (1 - Number(target) / 100), id)}` : ''}. `}
                {(leverage > 1 || (short && liquidation)) && liqLine}
                {stopPct > 0
                  ? `If the stop-loss is hit you lose about ${money(lossAtStop)} (${((lossAtStop / info.equity) * 100).toFixed(1)}% of the account).`
                  : `No stop-loss: nothing limits the loss on this position${short ? ' (a short can lose more than its value if the price keeps rising)' : ''}.`}
                {' '}0 turns a stop or target off. The bot then looks after it like its own: stops, target and its strategy's {short ? 'buy' : 'sell'} signal can close it.
              </p>
            )}
            {liqFirst && !tooBig && <p className="cfg__warning" role="note">At {leverage}x the position would be liquidated before {stopPct > 0 ? 'the stop-loss is reached' : 'anything else stops it'}: use a stop-loss under {((1 / leverage - 0.005) * 100).toFixed(1)}% or less leverage.</p>}
            {short && Number(target) >= 100 && <p className="cfg__warning" role="note">A short cannot gain more than 100%: the price cannot fall below zero. Use a take-profit under 100%.</p>}
            {tooBig && <p className="form-error" role="alert">Not enough cash: at most {money(info.maxValue)}{leverage > 1 ? ` at ${leverage}x` : ''}.</p>}
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </Dialog>
  )
}
