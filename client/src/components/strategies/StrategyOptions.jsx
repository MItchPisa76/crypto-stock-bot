import { useEffect, useState } from 'react'
import { changedCount, groupIsOff, groupOptions } from '../../optionGroups.js'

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
 * The strategy's own options come first; options with a `section` (the position signals) fold into a panel
 * under them, one box per `group` (optionGroups.js), so the form stays short. `grouped={false}` = one plain grid.
 * `onReset` / `canReset` replace what the reset button does and when it works (default: `onSave({})` while `own` has values).
 */
export default function StrategyOptions({ options, base, own, busy, saveLabel, onSave, resetLabel = 'Back to default', grouped = true, onReset = null, canReset = null }) {
  const [draft, setDraft] = useState({ ...base, ...own })
  useEffect(() => { setDraft({ ...base, ...own }) }, [JSON.stringify(base), JSON.stringify(own)]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!options.length) return <p className="group__hint">This strategy has no options.</p>
  const read = (o, raw) => (o.type === 'bool' ? raw : o.type === 'choice' ? raw : raw === '' ? '' : Number(raw))
  const changed = Object.fromEntries(options.filter((o) => draft[o.key] !== base[o.key]).map((o) => [o.key, draft[o.key]]))
  const dirty = JSON.stringify(changed) !== JSON.stringify(Object.fromEntries(Object.entries(own).filter(([k, v]) => v !== base[k])))

  const set = (o, raw) => setDraft({ ...draft, [o.key]: read(o, raw) })
  const { plain, sections } = grouped ? groupOptions(options) : { plain: options, sections: [] }
  const fields = (list, idle = false) => (
    <div className="stratopts__grid">
      {list.map((o, i) => (
        <OptionField key={o.key} o={o} v={draft[o.key]} was={base[o.key]} busy={busy} idle={idle && i > 0} onChange={(raw) => set(o, raw)} />
      ))}
    </div>
  )

  return (
    <form className="stratopts" onSubmit={(e) => { e.preventDefault(); onSave(changed) }}>
      {plain.length > 0 && sections.length > 0 && <h5 className="stratopts__head">Strategy rules</h5>}
      {plain.length > 0 && fields(plain)}
      {sections.map((sec) => {
        const all = sec.groups.flatMap((g) => g.options)
        const n = changedCount(all, draft, base)
        const on = sec.groups.filter((g) => !groupIsOff(g, draft) && draft[g.options[0].key] !== 'ignore').length
        return (
          <details key={sec.name} className="stratopts__section">
            <summary>
              <span className="stratopts__section-name">{sec.name}</span>
              <span className="group__hint"> {on} of {sec.groups.length} acting{n > 0 && <>, <span className="stratopts__was">{n} changed</span></>}</span>
            </summary>
            <div className="stratopts__groups">
              {sec.groups.map((g) => {
                const off = groupIsOff(g, draft)
                const first = g.options[0]
                return (
                  <fieldset key={g.name} className={`stratopts__group${off ? ' stratopts__group--off' : ''}`}>
                    <legend>{g.name} <span className="chip">{optionText(first, draft[first.key])}</span></legend>
                    {g.hint && <p className="group__hint">{g.hint}</p>}
                    {fields(g.options, off)}
                  </fieldset>
                )
              })}
            </div>
          </details>
        )
      })}
      <div className="stratopts__actions">
        <button type="submit" className="btn btn--solid btn--small" disabled={busy || !dirty}>{saveLabel}</button>
        <button type="button" className="btn btn--small" disabled={busy || !(canReset ?? Object.keys(own).length > 0)} onClick={() => (onReset ? onReset() : onSave({}))}>{resetLabel}</button>
      </div>
    </form>
  )
}

/** One option: a checkbox, a list or a number, with its default when it differs. `idle` = not used now (dimmed). */
function OptionField({ o, v, was, busy, idle, onChange }) {
  return (
    <label className={`field${idle ? ' field--idle' : ''}`}>
      <span>{o.label}{v !== was && <span className="stratopts__was"> (default {optionText(o, was)})</span>}</span>
      {o.type === 'bool' ? (
        <span className="check"><input type="checkbox" checked={!!v} disabled={busy} onChange={(e) => onChange(e.target.checked)} /><span>{v ? 'On' : 'Off'}</span></span>
      ) : o.type === 'choice' ? (
        <select value={v} disabled={busy} onChange={(e) => onChange(e.target.value)}>
          {o.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      ) : (
        <input type="number" inputMode="decimal" min={o.min} max={o.max} step={o.step ?? (o.type === 'int' ? 1 : 'any')} value={v ?? ''} disabled={busy}
          onChange={(e) => onChange(e.target.value)} />
      )}
      {o.hint && <small>{idle ? 'Used only when this signal is on. ' : ''}{o.hint}</small>}
    </label>
  )
}
