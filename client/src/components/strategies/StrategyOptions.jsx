import { useEffect, useState } from 'react'

/** The value shown for an option, in plain words. */
export function optionText(o, v) {
  if (v === undefined || v === null) return '–'
  if (o.type === 'bool') return v ? 'On' : 'Off'
  if (o.type === 'choice') return o.choices.find((c) => c.value === v)?.label || String(v)
  return String(v)
}

/**
 * A form for one strategy's options, drawn from its option list (key, label, hint, type, min, max, step,
 * choices). `base` = the values used when nothing is set here, `own` = the values set here. Saving sends
 * only the options that differ from `base`; "Back to default" sends none.
 */
export default function StrategyOptions({ options, base, own, busy, saveLabel, onSave, resetLabel = 'Back to default' }) {
  const [draft, setDraft] = useState({ ...base, ...own })
  useEffect(() => { setDraft({ ...base, ...own }) }, [JSON.stringify(base), JSON.stringify(own)]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!options.length) return <p className="group__hint">This strategy has no options.</p>
  const read = (o, raw) => (o.type === 'bool' ? raw : o.type === 'choice' ? raw : raw === '' ? '' : Number(raw))
  const changed = Object.fromEntries(options.filter((o) => draft[o.key] !== base[o.key]).map((o) => [o.key, draft[o.key]]))
  const dirty = JSON.stringify(changed) !== JSON.stringify(Object.fromEntries(Object.entries(own).filter(([k, v]) => v !== base[k])))

  return (
    <form className="stratopts" onSubmit={(e) => { e.preventDefault(); onSave(changed) }}>
      <div className="stratopts__grid">
        {options.map((o) => {
          const v = draft[o.key]
          const differs = v !== base[o.key]
          return (
            <label key={o.key} className="field">
              <span>{o.label}{differs && <span className="stratopts__was"> (default {optionText(o, base[o.key])})</span>}</span>
              {o.type === 'bool' ? (
                <span className="check"><input type="checkbox" checked={!!v} disabled={busy} onChange={(e) => setDraft({ ...draft, [o.key]: read(o, e.target.checked) })} /><span>{v ? 'On' : 'Off'}</span></span>
              ) : o.type === 'choice' ? (
                <select value={v} disabled={busy} onChange={(e) => setDraft({ ...draft, [o.key]: read(o, e.target.value) })}>
                  {o.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              ) : (
                <input type="number" inputMode="decimal" min={o.min} max={o.max} step={o.step ?? (o.type === 'int' ? 1 : 'any')} value={v ?? ''} disabled={busy}
                  onChange={(e) => setDraft({ ...draft, [o.key]: read(o, e.target.value) })} />
              )}
              {o.hint && <small>{o.hint}</small>}
            </label>
          )
        })}
      </div>
      <div className="stratopts__actions">
        <button type="submit" className="btn btn--solid btn--small" disabled={busy || !dirty}>{saveLabel}</button>
        <button type="button" className="btn btn--small" disabled={busy || !Object.keys(own).length} onClick={() => onSave({})}>{resetLabel}</button>
      </div>
    </form>
  )
}
