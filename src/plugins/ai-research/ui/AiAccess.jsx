import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import { localTime } from '../../../../client/src/format.js'
import { envLines } from './text.js'

/** Copy text to the clipboard, with a toast either way. */
async function copy(text, what, onToast) {
  try {
    await navigator.clipboard.writeText(text)
    onToast?.({ text: `${what} copied` })
  } catch {
    onToast?.({ text: `Could not copy: select the ${what.toLowerCase()} and copy it by hand`, error: true })
  }
}

/**
 * Settings dialog of the ai-research plugin (Plugins tab): the AI key (made, shown once, removed) and how to
 * connect the research script and the MCP server to this account.
 */
export default function AiAccess({ status, busy, onToast }) {
  const [view, setView] = useState(status?.aiResearch || null)
  const [key, setKey] = useState('') // shown once, right after it is made
  const [working, setWorking] = useState(false)
  const [ask, setAsk] = useState(null) // 'new' | 'remove' | null: the question before replacing or removing a key
  const origin = window.location.origin
  useEffect(() => { if (status?.aiResearch) setView(status.aiResearch) }, [status?.aiResearch])

  const act = async (path, done) => {
    setWorking(true)
    try {
      const r = await api.post(path)
      setView(r)
      done?.(r)
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    } finally {
      setWorking(false)
    }
  }
  const create = () => act('/api/ai-key/create', (r) => { setAsk(null); setKey(r.key); onToast?.({ text: 'New AI key made: copy it now, it is shown only once' }) })
  const remove = () => act('/api/ai-key/delete', () => { setAsk(null); setKey(''); onToast?.({ text: 'AI key removed: AI access is off' }) })

  return (
    <>
      <h3 className="group__title">AI key</h3>
      <p className="group__hint">
        An AI with this key can read this account (mode, each asset's strategy, options and signals, positions, trades), run backtests
        and save values in its own strategy profile <b>AI tests</b>. It cannot change what the bot runs or trade: you try its profile by
        switching to it in the top bar. Only one key at a time.
      </p>
      <p>
        {view?.hasKey
          ? `Key made ${localTime(view.createdAt)}${view.lastUsedAt ? `, last used ${localTime(view.lastUsedAt)}` : ', not used since the bot started'}.`
          : 'No key yet: AI access is off.'}
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '6px 0' }}>
        <button type="button" className="btn btn--small btn--solid" disabled={busy || working} onClick={() => (view?.hasKey ? setAsk('new') : create())}>{view?.hasKey ? 'Make a new key' : 'Make a key'}</button>
        {view?.hasKey && <button type="button" className="btn btn--small btn--loss" disabled={busy || working} onClick={() => setAsk('remove')}>Remove the key</button>}
      </div>
      <Dialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        title={ask === 'remove' ? 'Remove the AI key?' : 'Make a new AI key?'}
        actions={(
          <>
            <button type="button" className="btn btn--quiet" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className={`btn ${ask === 'remove' ? 'btn--loss' : 'btn--solid'}`} disabled={working} onClick={ask === 'remove' ? remove : create}>
              {ask === 'remove' ? 'Remove the key' : 'Make a new key'}
            </button>
          </>
        )}
      >
        <p>{ask === 'remove' ? 'Every AI using it loses access to this account.' : 'The old key stops working, so a script or MCP client using it needs the new one.'}</p>
      </Dialog>
      {key && (
        <div className="group__hint" style={{ margin: '8px 0' }}>
          <b>Your key, shown only now:</b>
          <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
            <input readOnly value={key} onFocus={(e) => e.target.select()} style={{ flex: 1, fontFamily: 'monospace' }} />
            <button type="button" className="btn btn--small" onClick={() => copy(key, 'Key', onToast)}>Copy</button>
          </div>
        </div>
      )}

      <h3 className="group__title">Gemini</h3>
      <p className="group__hint">
        On any computer with the bot's folder, put these lines in <code>.env</code> together with <code>GEMINI_API_KEY</code> (a free key from
        Google AI Studio, for your own use), then run <code>npm run ai-research -- --asset &lt;id&gt;</code>. To ask in a chat instead, add
        {' '}<code>npm run ai-mcp</code> as an MCP server in Antigravity CLI, Gemini CLI (paid key) or Claude Desktop (docs/ai-research.md).
      </p>
      <pre style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{envLines(origin, key).join('\n')}</pre>
    </>
  )
}
