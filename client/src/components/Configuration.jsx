import { useCallback, useEffect, useState } from 'react'
import { api, setToken } from '../api.js'
import { Dialog } from './Controls.jsx'

const SOURCE_TEXT = { saved: 'Saved here', env: 'From .env', unset: 'Not set' }
const SOURCE_CHIP = { saved: 'chip--gain', env: '', unset: 'chip--warn' }

/** One setting: status (never the secret itself), Replace / Remove, and the input while editing. */
function Field({ f, locked, onSave, onRemove }) {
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
function Logins({ s, locked, demo, onLogin, onLogout }) {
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
            : <button className="btn btn--small" disabled={locked || demo || !l.appKeys} title={!l.appKeys ? 'Save the app key and secret first' : undefined} onClick={() => onLogin(s.id, env)}>Log in to {l.label}</button>}
        </div>
      ))}
    </div>
  )
}

function ServiceCard({ s, locked, demo, picker, onSave, onRemove, onTest, onSwitch, onLogin, onLogout, onAction, actionResult, test }) {
  return (
    <section className="cfg__card" aria-labelledby={`svc-${s.id}`}>
      <div className="cfg__head">
        <h3 className="group__title" id={`svc-${s.id}`}>{s.name}</h3>
        {picker}
      </div>
      <p className="group__hint">{s.about}</p>
      {s.warning && <p className="cfg__warning" role="note">{s.warning}</p>}
      {s.platform && <PlatformSwitch name={s.name.replace(/ \(.*\)$/, '')} p={s.platform} onSwitch={(on, confirm) => onSwitch(s.platform.venue, on, confirm)} />}
      {s.fields.map((f) => <Field key={f.env} f={f} locked={locked} onSave={onSave} onRemove={onRemove} />)}
      {s.oauth && <Logins s={s} locked={locked} demo={demo} onLogin={onLogin} onLogout={onLogout} />}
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

function PasswordForm({ mode, minPassword, onDone, onError }) {
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const create = mode === 'create'
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await (create ? api.post('/api/secrets/create', { password: pw, confirm: again }) : api.post('/api/secrets/unlock', { password: pw }))
      setPw(''); setAgain('')
      onDone(create ? 'Master password set. You can save keys now.' : 'Saved keys unlocked')
    } catch (err) { onError(err.message) } finally { setBusy(false) }
  }
  return (
    <form className="cfg__card cfg__lock" onSubmit={submit}>
      <h3 className="group__title">{create ? 'Choose a master password' : 'Unlock saved keys'}</h3>
      <p className="group__hint">
        {create
          ? `Keys you save here are encrypted with this password (at least ${minPassword} characters) in data/secrets.enc.json. After each start of the bot, unlock them here with this password; it is kept in memory only. If you forget it, the saved keys cannot be recovered: you would save them again.`
          : 'Your saved keys are encrypted. Until you unlock them, values from .env are used.'}
      </p>
      <label className="cfg__pw">Choose a master password
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={create ? 'new-password' : 'current-password'} />
      </label>
      {create && (
        <label className="cfg__pw">Same password again
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        </label>
      )}
      <div><button className="btn btn--solid" disabled={busy || !pw || (create && !again)}>{busy ? 'Working…' : create ? 'Set password' : 'Unlock'}</button></div>
    </form>
  )
}

export default function Configuration({ onToast }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [exchange, setExchange] = useState('crypto:binance')
  const [tests, setTests] = useState({})
  const [exporting, setExporting] = useState(false)
  const [typed, setTyped] = useState('')

  const load = useCallback(async () => {
    try { setData(await api.get('/api/secrets')); setError(null) } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  if (error) return <p className="loss">{error}</p>
  if (!data) return <p className="group__hint">Loading…</p>

  const toast = (text, isError) => onToast({ text, error: !!isError })
  const locked = data.state !== 'unlocked' || !data.canSave
  const save = async (f, value) => {
    try {
      await api.post('/api/secrets/save', { env: f.env, value })
      if (f.env === 'DASHBOARD_TOKEN') setToken(value.trim()) // this browser keeps working
      toast(f.apply === 'restart' ? `${f.label} saved. Restart the bot to use it.` : `${f.label} saved`)
      await load()
    } catch (e) { toast(e.message, true); throw e }
  }
  const remove = async (f) => {
    try { await api.post('/api/secrets/remove', { env: f.env }); toast(`${f.label} removed`); await load() } catch (e) { toast(e.message, true) }
  }
  const test = async (id) => {
    setTests((t) => ({ ...t, [id]: { busy: true } }))
    try {
      const r = await api.post('/api/secrets/test', { service: id })
      setTests((t) => ({ ...t, [id]: r }))
    } catch (e) { setTests((t) => ({ ...t, [id]: { ok: false, detail: e.message } })) }
  }
  const switchPlatform = async (venue, on, confirm) => {
    try {
      await api.post('/api/platforms/live', { venue, on, confirm })
      toast(on ? 'Platform switched to real money' : 'Platform switched to paper')
      await load()
    } catch (e) { toast(e.message, true) }
  }
  const login = async (id, env) => {
    try {
      const r = await api.post(`/api/oauth/${id}/login`, { env })
      if (!/^https:\/\//.test(r.url)) throw new Error('Unexpected login address')
      window.location.assign(r.url) // the broker's login page; it sends the browser back to the redirect address
    } catch (e) { toast(e.message, true) }
  }
  const logout = async (id, env) => {
    try { await api.post(`/api/oauth/${id}/logout`, { env }); toast('Logged out'); await load() } catch (e) { toast(e.message, true) }
  }
  const runAction = async (service, action) => {
    setTests((t) => ({ ...t, [`${service}#action`]: { busy: true } }))
    try {
      const r = await api.post('/api/secrets/action', { service, action })
      setTests((t) => ({ ...t, [`${service}#action`]: r }))
      await load()
    } catch (e) { setTests((t) => ({ ...t, [`${service}#action`]: { ok: false, detail: e.message } })) }
  }
  const doExport = async () => {
    try {
      const r = await api.post('/api/secrets/export', { confirm: typed })
      toast(`${r.names.length} value${r.names.length === 1 ? '' : 's'} written to ${r.file}`)
      setExporting(false); setTyped('')
    } catch (e) { toast(e.message, true) }
  }

  const crypto = data.services.filter((s) => s.group === 'crypto')
  const others = data.services.filter((s) => s.group !== 'crypto')
  const chosen = crypto.find((s) => s.id === exchange) || crypto[0]
  const card = (s, picker) => (
    <ServiceCard key={s.id} s={s} locked={locked} demo={data.demo} picker={picker} test={tests[s.id]} onSave={save} onRemove={remove} onTest={test} onSwitch={switchPlatform} onLogin={login} onLogout={logout} onAction={runAction} actionResult={tests[`${s.id}#action`]} />
  )

  return (
    <div className="cfg">
      <div className="cfg__intro">
        <p className="group__hint">
          Keys and passwords for each service. Saved values are never shown again: you see where each one comes from and its last 4 characters.
          Values saved here beat the same names in .env. Saving never starts real trading: LIVE_TRADING stays a setting in .env that needs a restart.
        </p>
        {data.demo && <p className="cfg__warning" role="note">Demo mode: values are kept in memory only, nothing is written to disk and tests make no real connection.</p>}
        {data.remote && !data.canSave && <p className="cfg__warning" role="alert">The dashboard is reachable from other computers and has no DASHBOARD_TOKEN, so keys cannot be saved here. Set DASHBOARD_TOKEN in .env and restart.</p>}
        {data.restartNeeded.length > 0 && <p className="cfg__warning" role="status">Restart the bot to use the new values of: {data.restartNeeded.join(', ')}.</p>}
      </div>

      {data.state === 'none' && data.canSave && <PasswordForm mode="create" minPassword={data.minPassword} onDone={(t) => { toast(t); load() }} onError={(t) => toast(t, true)} />}
      {data.state === 'locked' && <PasswordForm mode="unlock" minPassword={data.minPassword} onDone={(t) => { toast(t); load() }} onError={(t) => toast(t, true)} />}

      <div className="cfg__grid">
        {others.map((s) => card(s))}
        {chosen && card({ ...chosen, name: 'Crypto exchanges' }, (
          <select aria-label="Exchange" value={chosen.id} onChange={(e) => setExchange(e.target.value)}>
            {crypto.map((s) => <option key={s.id} value={s.id}>{s.name}{s.fields.some((f) => f.set) ? ' (set)' : ''}</option>)}
          </select>
        ))}
      </div>

      {!data.memoryOnly && data.state === 'unlocked' && (
        <section className="cfg__card">
          <h3 className="group__title">Export to .env</h3>
          <p className="group__hint">Writes every saved value into the .env file as plain text, replacing the same names there. Anyone who can read that file sees your keys.</p>
          <div><button className="btn" disabled={!data.canSave} onClick={() => setExporting(true)}>Export to .env…</button></div>
        </section>
      )}

      <Dialog
        open={exporting}
        onClose={() => { setExporting(false); setTyped('') }}
        title="Write your keys to .env as plain text?"
        actions={
          <>
            <button className="btn" onClick={() => { setExporting(false); setTyped('') }}>Cancel</button>
            <button className="btn btn--solid" disabled={typed !== 'EXPORT'} onClick={doExport}>Export</button>
          </>
        }
      >
        <p className="loss"><strong>Warning:</strong> .env is not encrypted. Anyone or any program that can read the bot&apos;s folder can then read these keys. Never commit or share it.</p>
        <p>Type <strong>EXPORT</strong> to confirm.</p>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type EXPORT" autoComplete="off" />
      </Dialog>
    </div>
  )
}
