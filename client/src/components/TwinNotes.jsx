/**
 * Paper vs real money for one real trade (live-twin plugin; status field "liveTwin"): what its paper twin did and
 * why the two differ. Nothing without the plugin or for a paper trade.
 */
export default function TwinNotes({ pair }) {
  if (!pair) return null
  if (pair.gone) return <div className="twin"><strong>Paper vs real money</strong><p className="group__hint">Closed while the bot was off: the exit was not compared.</p></div>
  return (
    <div className="twin">
      <strong>Paper vs real money</strong>
      {pair.findings?.length
        ? <ul className="twin__list">{pair.findings.map((f) => <li key={f.kind}>{f.text}</li>)}</ul>
        : <p className="group__hint">{pair.status === 'open' ? 'So far it matches its paper twin within the limits.' : 'It matched its paper twin within the limits.'}</p>}
    </div>
  )
}

/** The twin pairs by their Portfolio row key (ledger.js keys). */
export const twinsByKey = (status) => Object.fromEntries((status?.liveTwin?.pairs || []).map((p) => [p.key, p]))
