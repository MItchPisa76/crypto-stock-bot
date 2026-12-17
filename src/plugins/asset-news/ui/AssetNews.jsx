/**
 * The shown asset's news at the top of the asset view (place 'asset-top'): a head line with the news score and a
 * Show / Hide button, and while shown the newest headlines with this asset's score. Reads the core GET /api/news
 * only while shown, again when the asset or its news count changes and every minute.
 * The choices (shown, how many) are kept in this browser and shared with the Settings dialog (useSharedLocal).
 */
import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { useSharedLocal } from '../../../../client/src/hooks.js'
import { dateTime } from '../../../../client/src/format.js'
import { PREFS_KEY, agoText, assetNews, headText, normalizePrefs, summaryOf } from './pick.js'
import './news.css'

const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const toneOf = (v) => (v > 0.15 ? 'gain' : v < -0.15 ? 'loss' : '')

export default function AssetNews({ assetId, pair, status, onNews }) {
  const [raw, setRaw] = useSharedLocal(PREFS_KEY, '{}')
  const prefs = normalizePrefs(raw)
  const [news, setNews] = useState(null)
  const [error, setError] = useState(null)
  const enabled = !!status?.news?.enabled
  const count = status?.news?.scores?.[assetId]?.count ?? 0

  useEffect(() => {
    if (!enabled || !prefs.shown) return undefined
    let gone = false
    const load = () => api.get('/api/news')
      .then((d) => { if (!gone) { setNews(d); setError(null) } })
      .catch((e) => { if (!gone) setError(e.message) })
    load()
    const t = setInterval(load, 60_000)
    return () => { gone = true; clearInterval(t) }
  }, [enabled, prefs.shown, assetId, count])

  const toggle = () => setRaw(JSON.stringify({ ...prefs, shown: !prefs.shown }))
  const button = <button type="button" className="linklike" onClick={toggle} aria-expanded={prefs.shown}>{prefs.shown ? 'Hide' : 'Show'}</button>

  if (!enabled) {
    return prefs.shown ? (
      <div className="anews anews--off">
        <span>News about {pair}: the news feed is off. <button type="button" className="linklike" onClick={onNews}>How to turn it on</button></span>
        {button}
      </div>
    ) : null
  }

  const n = news && prefs.shown ? assetNews(news, assetId, prefs.limit) : null
  const head = n || summaryOf(status.news.scores, assetId) // hidden or still loading: the score from the status
  const now = Date.now()
  return (
    <section className="anews" aria-label={`News about ${pair}`}>
      <div className="anews__head">
        <span className="anews__title">News about {pair}</span>
        <span className="anews__sum">{headText(head)}</span>
        {head.block && <span className="chip chip--loss" title="The news filter holds back new buys of this asset">Buys blocked</span>}
        <span className="anews__tools">
          {prefs.shown && <button type="button" className="linklike" onClick={onNews}>All news</button>}
          {button}
        </span>
      </div>
      {prefs.shown && error && <p className="loss anews__note" role="alert">{error}</p>}
      {prefs.shown && !n && !error && <p className="anews__note">Loading the news…</p>}
      {prefs.shown && n && n.items.length > 0 && (
        <ul className="anews__list">
          {n.items.map((h) => (
            <li key={h.id}>
              <span className="anews__headline">{h.url ? <a href={h.url} target="_blank" rel="noreferrer">{h.headline}</a> : h.headline}</span>
              <span className="anews__meta">
                {agoText(now, h.publishedAt) || dateTime(h.publishedAt)}{h.publisher ? `, ${h.publisher}` : ''}
                {h.score ? <> · <span className={toneOf(h.score.sentiment)}>{signed(h.score.sentiment)}</span></> : ' · not scored yet'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
