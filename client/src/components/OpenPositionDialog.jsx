import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { Dialog } from './Controls.jsx'
import { WaitNote } from './WaitNote.jsx'
import { priceIn, splitId, usd as money, venueName } from '../format.js'

const pctText = (v) => (v ? String(Math.round(v * 10000) / 100) : '0')

/**
 * Open a paper position by hand at the latest price. Defaults come from the bot: the size it would pick
 * and the asset's stop-loss, take-profit and trailing stop.
 */
export default function OpenPositionDialog({ open, onClose, onOpened, symbols, initial }) {
  const [id, setId] = useState(initial)
  const [info, setInfo] = useState(null)
  const [value, setValue] = useState('')
  const [stop, setStop] = useState('')
  const [target, setTarget] = useState('')
  const [trail, setTrail] = useState('')
  const [lev, setLev] = useState(null) // null: the dashboard's leverage
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (open) { setId(initial); setError(''); setLev(null) } }, [open, initial])
  useEffect(() => {
    if (!open || !id) return
    let live = true
    setInfo(null)
    setLev(null)
    api.get(`/api/open?symbol=${encodeURIComponent(id)}`).then((d) => {
      if (!live) return
      setInfo(d)
      setValue(d.suggestedValue ? String(Math.floor(d.suggestedValue)) : '')
      setStop(pctText(d.stopLossPct))
      setTarget(pctText(d.takeProfitPct))
      setTrail(pctText(d.trailingStopPct))
    }).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [open, id])
  // another leverage: new cash limit and liquidation price (the amount and stops you typed are kept)
  useEffect(() => {
    if (!open || !id || lev === null) return
    let live = true
    api.get(`/api/open?symbol=${encodeURIComponent(id)}&leverage=${lev}`).then((d) => live && setInfo(d)).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [open, id, lev])
  const ceiling = info?.leverageCeiling || 1
  const levels = [1, 2, 3, 5, 10].filter((l) => l <= ceiling)
  if (!levels.includes(ceiling) && ceiling > 1) levels.push(ceiling)
  const leverage = info?.leverage || 1

  const v = Number(value)
  const stopPct = Number(stop) / 100
  const ready = info?.ok && v > 0 && Number.isFinite(stopPct)
  const qty = ready ? v / info.price : 0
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
        symbol: id, value: v, stopLossPct: stopPct, takeProfitPct: Number(target) / 100, trailingStopPct: Number(trail) / 100, leverage,
      })
      onOpened(`Bought ${splitId(id).symbol} for ${money(v)}${leverage > 1 ? ` at ${leverage}x` : ''}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const name = splitId(id || '').symbol
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Open a position"
      actions={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn--solid" onClick={submit} disabled={!ready || tooBig || saving}>{saving ? 'Buying' : ready ? `Buy ${name} for ${money(v)}` : 'Buy'}</button>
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
              Paper trade at the latest price, {priceIn(info.price, id)}. Cash available {money(info.cash)}.
            </p>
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
            {ready && !tooBig && (
              <p className="group__hint" style={{ margin: 0 }}>
                Buys about {qty.toPrecision(4)} {name.split('/')[0]} (fee about {money(fee)}).{' '}
                {leverage > 1 && `Uses ${money(margin)} of your cash as margin; the rest is borrowed. If the price falls to ${priceIn(info.liquidationPrice, id)} the position is closed and the margin is lost. `}
                {stopPct > 0
                  ? `If the stop-loss is hit you lose about ${money(lossAtStop)} (${((lossAtStop / info.equity) * 100).toFixed(1)}% of the account).`
                  : 'No stop-loss: nothing limits the loss on this position.'}
                {' '}0 turns a stop or target off. The bot then looks after it like its own: stops, target and its strategy's sell signal can close it.
              </p>
            )}
            {liqFirst && !tooBig && <p className="cfg__warning" role="note">At {leverage}x the position would be liquidated before {stopPct > 0 ? 'the stop-loss is reached' : 'anything else stops it'}: use a stop-loss under {((1 / leverage - 0.005) * 100).toFixed(1)}% or less leverage.</p>}
            {tooBig && <p className="form-error" role="alert">Not enough cash: at most {money(info.maxValue)}{leverage > 1 ? ` at ${leverage}x` : ''}.</p>}
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </Dialog>
  )
}
