import { useEffect, useRef, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import PluginSettings from '../../../../client/src/components/plugins/PluginSettings.jsx'
import { SETUP_KEY, READY_KEY, isGuest, snapshotOf, parseSetup, restoreSteps, restoreText } from './guestSetup.js'
import { COOKIES_URL } from './account.js'

const SAVE_EVERY_MS = 15_000

const read = (key) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key, value) => { try { localStorage.setItem(key, value) } catch { /* private mode: this page only */ } }

/**
 * Place 'app', only in a public bot (Public access, paper only). The server keeps nothing of it, so the
 * browser does: once per public bot the setup saved here (assets, strategies, signal values, main settings)
 * is loaded into it, then a welcome dialog shows the paper-reset plugin's form to pick the starting money.
 * While the page is open the setup is saved again every 15 s and when the tab is hidden.
 */
export default function GuestStart({ status }) {
  const guest = isGuest(status)
  const bot = status?.startedAt ? String(status.startedAt) : '' // a new public bot = a new start time
  const [ready, setReady] = useState(false)
  const [welcome, setWelcome] = useState(false)
  const [note, setNote] = useState('')
  const statusRef = useRef(status)
  statusRef.current = status

  // once per public bot: load the saved setup, then welcome
  useEffect(() => {
    if (!guest || !bot) return
    if (read(READY_KEY) === bot) { setReady(true); return }
    let gone = false
    ;(async () => {
      const setup = parseSetup(read(SETUP_KEY))
      if (setup) {
        let failed = 0
        for (const [path, body] of restoreSteps(setup, (statusRef.current?.symbols || []).map((s) => s.symbol))) {
          try { await api.post(path, body) } catch { failed++ } // one at a time: each changes the asset list
        }
        if (!gone) setNote(restoreText(setup, failed))
      }
      if (gone) return
      write(READY_KEY, bot)
      setReady(true)
      setWelcome(true)
    })()
    return () => { gone = true }
  }, [guest, bot])

  // keep the setup in this browser (only after the saved one was loaded, so a fresh bot never overwrites it)
  useEffect(() => {
    if (!guest || !ready) return
    const save = async () => {
      try {
        const [settings, strategies] = await Promise.all([api.get('/api/settings'), api.get('/api/strategies')])
        write(SETUP_KEY, JSON.stringify(snapshotOf({ status: statusRef.current, settings, strategies })))
      } catch { /* the bot is busy or gone: the last saved setup stays */ }
    }
    save()
    const timer = setInterval(save, SAVE_EVERY_MS)
    const hidden = () => { if (document.visibilityState === 'hidden') save() }
    document.addEventListener('visibilitychange', hidden)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', hidden) }
  }, [guest, ready])

  if (!guest) return null
  return (
    <Dialog
      open={welcome}
      onClose={() => setWelcome(false)}
      title="Public access: paper only"
      actions={<button type="button" className="btn btn--solid" onClick={() => setWelcome(false)}>Continue</button>}
    >
      <p>
        This is a fresh paper account. No real money can be used here, and nothing is kept on the server: the account,
        positions and trades are deleted when you end the session or some minutes after you close the tab.
        Your assets, strategies and signal values stay in this browser for the next visit.
      </p>
      {note && <p className="group__hint">{note}</p>}
      <PluginSettings name="paper-reset" status={status} busy={false} onToast={(t) => setNote(t?.text || '')} />
      <p className="group__hint"><a href={COOKIES_URL}>Cookie policy</a></p>
    </Dialog>
  )
}
