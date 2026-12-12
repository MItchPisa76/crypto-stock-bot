import { useState } from 'react'
import { Dialog } from '../Controls.jsx'

/**
 * One service's settings (keys, Test connection, paper / real money switch, logins, actions).
 * Shown in its Settings dialog on the Connections tab and, for the dashboard password, on the Configuration tab.
 */
const SOURCE_TEXT = { saved: 'Saved here', env: 'From .env', unset: 'Not set' }
/** Real-money keys (every name with LIVE_), the only ones behind the master password: same rule as src/secrets/keyRing.js. */
export const isRealMoneyKey = (env) => /(^|_)LIVE_/.test(String(env))
const SOURCE_CHIP = { saved: 'chip--gain', env: '', unset: 'chip--warn' }

/** One setting: status (never the secret itself), Replace / Remove, and the input while editing. */
function Field({ f, locked, waitsForUnlock, onSave, onRemove }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const id = `cfg-${f.env}`
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try { await onSave(f, value); setValue(''); setEditing(false) } finally { setBusy(false) }
  }
  const shown = f.secret ? f.masked : f.value
  return (
    <div className="cfg__field">
      <div className="cfg__label">
        <label htmlFor={id}><strong>{f.label}</strong></label>
        <span className="cfg__req">{f.required ? 'Required' : 'Optional'}</span>
        <span className={`chip ${SOURCE_CHIP[f.source]}`}>{SOURCE_TEXT[f.source]}</span>
        {shown && <code className="cfg__value">{shown}</code>}
      </div>
      {waitsForUnlock && <div className="cfg__hint">Real-money key: it needs the master password (set or unlock it on the Configuration tab) before you can change it.</div>}
      <div className="cfg__hint">
        {f.hint}{f.link && <> <a href={f.link} target="_blank" rel="noreferrer noopener">Where do I get this?</a></>}
        {f.apply === 'restart' && <span> Takes effect after a restart.</span>}
      </div>
      {editing || !f.set ? (
        <form className="cfg__edit" onSubmit={save}>
          {f.kind === 'choice' ? (
            <select id={id} value={value} onChange={(e) => setValue(e.target.value)} disabled={locked}>
              <option value="">Choose…</option>
              {f.choices.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          ) : (
            <input
              id={id}
              type={f.secret ? 'password' : f.kind === 'number' || f.kind === 'decimal' ? 'number' : 'text'}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={locked}
              placeholder={f.secret ? 'Paste the value' : ''}
            />
          )}
          <button className="btn btn--small btn--solid" disabled={locked || busy || !value.trim()}>{busy ? 'Saving…' : 'Save'}</button>
          {f.set && <button type="button" className="btn btn--small btn--quiet" onClick={() => { setEditing(false); setValue('') }}>Cancel</button>}
        </form>
      ) : (
        <div className="cfg__edit">
          <button className="btn btn--small" disabled={locked} onClick={() => setEditing(true)}>Replace</button>
          {f.source === 'saved' && <button className="btn btn--small btn--quiet" disabled={locked} onClick={() => onRemove(f)}>Remove</button>}
        </div>
      )}
    </div>
  )
}

/** Paper / Real money for one platform. Real money also needs LIVE_TRADING=true in .env and the asset switched on. */
function PlatformSwitch({ name, p, onSwitch }) {
  const [asking, setAsking] = useState(false)
  const [typed, setTyped] = useState('')
  const real = p.mode === 'real'
  const realWord = p.sandbox ? 'Exchange test account' : 'Real money'
  return (
    <div className={`cfg__platform ${real ? 'cfg__platform--real' : ''}`}>
      <div className="seg" role="radiogroup" aria-label={`${name}: paper or real money`}>
        <button type="button" role="radio" aria-checked={!real} onClick={() => real && onSwitch(false)}>Paper</button>
        <button type="button" role="radio" aria-checked={real} disabled={!real && !!p.blocked} onClick={() => !real && setAsking(true)}>{realWord}</button>
      </div>
      <div className="cfg__hint">
        {real
          ? `${name} may place real orders for assets you switch to real money. Switching back to paper stops new real buys at once; open real positions keep their stop order.`
          : p.blocked || `${name} is on paper. Real money also needs each asset switched on.`}
        {p.openReal > 0 && ` ${p.openReal} real position${p.openReal === 1 ? '' : 's'} open.`}
      </div>
      <Dialog
        open={asking}
        onClose={() => { setAsking(false); setTyped('') }}
        title={`Use real money on ${name}?`}
        actions={
          <>
            <button className="btn" onClick={() => { setAsking(false); setTyped('') }}>Cancel</button>
            <button className="btn btn--solid" disabled={typed !== p.confirm} onClick={() => { onSwitch(true, typed); setAsking(false); setTyped('') }}>Switch to {realWord.toLowerCase()}</button>
          </>
        }
      >
        <p>{p.sandbox ? 'The bot will place orders on the exchange test account.' : 'The bot will be allowed to place real orders on this platform with your money.'} Each asset still has to be switched on separately, and the limits from .env apply (LIVE_MAX_ORDER, LIVE_MAX_POSITIONS, LIVE_MAX_DAILY_LOSS).</p>
        <p>Type <strong>{p.confirm}</strong> to confirm.</p>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Confirmation text" autoComplete="off" spellCheck={false} />
      </Dialog>
    </div>
  )
}

/** Broker logins in the browser (Saxo): the redirect address to register, and Log in / Log out per environment. */
function Logins({ s, locked, realLocked, demo, onLogin, onLogout }) {
  const { redirectUri, logins } = s.oauth
  return (
    <div className="cfg__logins">
      <div className="cfg__hint">Redirect address to enter in the app on the developer portal: <code>{redirectUri}</code></div>
      {Object.entries(logins).map(([env, l]) => (
        <div className="cfg__login" key={env}>
          <span>{s.name} {l.label}</span>
          <span className={`chip ${l.loggedIn ? 'chip--gain' : 'chip--warn'}`}>{l.loggedIn ? 'Logged in' : 'Not logged in'}</span>
          {l.loggedIn
            ? <button className="btn btn--small" onClick={() => onLogout(s.id, env)}>Log out</button>
            : <button className="btn btn--small" disabled={locked || (env === 'live' && realLocked) || demo || !l.appKeys} title={!l.appKeys ? 'Save the app key and secret first' : env === 'live' && realLocked ? 'Unlock the real-money keys first' : undefined} onClick={() => onLogin(s.id, env)}>Log in to {l.label}</button>}
        </div>
      ))}
    </div>
  )
}

export function ServiceCard({ s, locked, realLocked, demo, picker, onSave, onRemove, onTest, onSwitch, onLogin, onLogout, onAction, actionResult, test }) {
  return (
    <section className="cfg__card" aria-labelledby={`svc-${s.id}`}>
      <div className="cfg__head">
        <h3 className="group__title" id={`svc-${s.id}`}>{s.name}</h3>
        {picker}
      </div>
      <p className="group__hint">{s.about}</p>
      {s.warning && <p className="cfg__warning" role="note">{s.warning}</p>}
      {s.platform && <PlatformSwitch name={s.name.replace(/ \(.*\)$/, '')} p={s.platform} onSwitch={(on, confirm) => onSwitch(s.platform.venue, on, confirm)} />}
      {s.fields.map((f) => {
        const waits = !locked && realLocked && isRealMoneyKey(f.env)
        return <Field key={f.env} f={f} locked={locked || waits} waitsForUnlock={waits} onSave={onSave} onRemove={onRemove} />
      })}
      {s.oauth && <Logins s={s} locked={locked} realLocked={realLocked} demo={demo} onLogin={onLogin} onLogout={onLogout} />}
      {s.actions?.length > 0 && (
        <div className="cfg__test">
          {s.actions.map((a) => <button key={a.id} className="btn btn--small" disabled={locked || actionResult?.busy} onClick={() => onAction(s.id, a.id)}>{a.label}</button>)}
          {actionResult && !actionResult.busy && <span className={actionResult.ok ? 'gain' : 'loss'}>{actionResult.detail}</span>}
        </div>
      )}
      {s.test && (
        <div className="cfg__test">
          <button className="btn btn--small" disabled={test?.busy} onClick={() => onTest(s.id)}>{test?.busy ? 'Testing…' : 'Test connection'}</button>
          {test && !test.busy && <span className={test.ok ? 'gain' : 'loss'} title={test.raw || undefined}>{test.detail}</span>}
        </div>
      )}
    </section>
  )
}

