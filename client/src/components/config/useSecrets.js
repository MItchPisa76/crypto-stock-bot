import { useCallback, useEffect, useState } from 'react'
import { api, setToken } from '../../api.js'

/**
 * The saved keys (GET /api/secrets) and what you can do with them: save, remove, test, the paper / real money
 * switch, broker logins and actions. Used by the Configuration section of the Settings tab and the Settings dialogs of the Connections tab.
 * `toast(text, isError)` shows the result.
 */
export function useSecrets(toast) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tests, setTests] = useState({})

  const load = useCallback(async () => {
    try { setData(await api.get('/api/secrets')); setError(null) } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  // only real-money keys wait for the master password (src/secrets/keyRing.js); the others can be saved any time
  const canSave = !!data?.canSave
  const realLocked = !data || data.state !== 'unlocked'
  const locked = !canSave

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

  /** The props a ServiceCard needs for service `s`. */
  const cardProps = (s) => ({
    s, locked, realLocked, demo: data?.demo, test: tests[s.id], actionResult: tests[`${s.id}#action`],
    onSave: save, onRemove: remove, onTest: test, onSwitch: switchPlatform, onLogin: login, onLogout: logout, onAction: runAction,
  })

  return { data, error, load, locked, cardProps }
}
