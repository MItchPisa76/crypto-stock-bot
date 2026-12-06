import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { dateTime, splitId } from '../format.js'

const EVENT_TEXT = {
  earnings: 'Earnings', guidance: 'Guidance', merger_acquisition: 'Merger or acquisition', regulation: 'Regulation',
  lawsuit: 'Lawsuit', security_breach: 'Hack or exploit', delisting: 'Delisting', bankruptcy: 'Bankruptcy', fraud: 'Fraud',
  macro: 'Economy', central_bank: 'Central bank', token_unlock: 'Token unlock', listing: 'Listing', partnership: 'Partnership',
  product: 'Product', analyst_rating: 'Analyst rating', outage: 'Outage', other: 'Other',
}

const signed = (v, d = 2) => (v === null || v === undefined ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`)
const tone = (v) => (v > 0.15 ? 'gain' : v < -0.15 ? 'loss' : '')
const ago = (now, t) => {
  const m = Math.round((now - t) / 60000)
  return m < 1 ? 'just now' : m < 90 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : dateTime(t)
}

function Setup({ news }) {
  return (
    <div className="news__setup">
      <p>News is off. To turn it on, add these to your .env file and restart:</p>
      <pre className="snippet">{`NEWS_ENABLED=true
ALPACA_API_KEY=...           # stock and crypto news (the same keys as for stock prices)
ALPACA_SECRET_KEY=...
NEWS_FILTER=true             # optional: block buys on bad news
ANTHROPIC_API_KEY=...        # optional: score headlines with Claude instead of the built-in keyword rules`}</pre>
      {news?.demo === false && <p className="group__hint">In demo mode, NEWS_ENABLED=true shows made-up headlines without any keys.</p>}
    </div>
  )
}

const SCORERS = [
  ['auto', 'Automatic'],
  ['claude', 'Claude'],
  ['keywords', 'Keyword rules (free)'],
]

/** Who scores the headlines: Claude is an option, the keyword rules need nothing. */
function ScorerChoice({ scorer, demo, busy, onChange }) {
  const using = scorer.name === 'claude' ? `Claude (${scorer.model})` : 'the built-in keyword rules'
  return (
    <p className="group__hint">
      <label>Score headlines with{' '}
        <select className="news__select" value={scorer.choice || 'auto'} disabled={busy} onChange={(e) => onChange(e.target.value)}>
          {SCORERS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </label>
      {' '}Automatic uses Claude when ANTHROPIC_API_KEY is set, otherwise the built-in keyword rules, which need no key.
      {demo
        ? ' Demo: these headlines are made up and come with their scores.'
        : ` Now using ${using}.${scorer.name === 'keywords' ? ' The rules read words, not meaning, so scores are rougher than Claude\'s; they cost nothing.' : ''}${scorer.name === 'keywords' && !scorer.claudeConfigured ? ' Add ANTHROPIC_API_KEY to your .env file to use Claude.' : ''} After a change, recent headlines are scored again.`}
    </p>
  )
}

/** Headlines with their scores per asset, the per-asset news score, and the buys the filter blocked. */
export default function NewsPanel({ symbols, busy, now, onFilter, onLimits }) {
  const [news, setNews] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(null)
  const [only, setOnly] = useState('')

  const load = useCallback(async () => {
    try { setNews(await api.get('/api/news')); setError(null) } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t) }, [load])

  if (error) return <p className="loss" role="alert">{error}</p>
  if (!news) return <p className="group__hint">Loading…</p>
  if (!news.enabled) return <Setup news={news} />

  const t = news.thresholds
  const typeOf = Object.fromEntries((symbols || []).map((s) => [s.symbol, s.type]))
  const rows = news.assets.filter((a) => a.key)
  const headlines = only ? news.headlines.filter((h) => h.scores[only] !== undefined) : news.headlines
  const problems = [
    news.sources.alpaca.error && `Stock news: ${news.sources.alpaca.error.message}`,
    news.sources.alpacaCrypto?.error && `Crypto news: ${news.sources.alpacaCrypto.error.message}`,
    news.scorer.error && `Scoring: ${news.scorer.error.message}`,
  ].filter(Boolean)
  const missing = [
    !news.demo && rows.some((a) => typeOf[a.id] === 'stock' || typeOf[a.id] === 'crypto') && !news.sources.alpaca.configured && 'ALPACA_API_KEY and ALPACA_SECRET_KEY for stock and crypto news',
    !news.demo && news.scorer.name === 'claude' && !news.scorer.configured && 'ANTHROPIC_API_KEY to score headlines with Claude (or choose the keyword rules)',
  ].filter(Boolean)

  return (
    <div className="news">
      <div className="news__head">
        <label className="check">
          <input type="checkbox" checked={!!t.filter} disabled={busy} onChange={(e) => onFilter(e.target.checked).then(load)} />
          <span><strong>Block buys on bad news</strong>{t.filter ? '' : ' (off: news is shown only)'}</span>
        </label>
        <button
          className="btn btn--small" disabled={refreshing || busy}
          onClick={async () => { setRefreshing(true); try { const r = await api.post('/api/news/refresh'); setNews(r.news) } catch (e) { setError(e.message) } finally { setRefreshing(false) } }}
        >{refreshing ? 'Refreshing…' : 'Refresh now'}</button>
      </div>
      <p className="group__hint">
        A buy is blocked when an asset's news score is below{' '}
        <input className="news__num" type="number" step="0.05" min="-1" max="1" defaultValue={t.minScore} key={`s${t.minScore}`} aria-label="Lowest news score"
          onBlur={(e) => Number(e.target.value) !== t.minScore && onLimits({ minScore: Number(e.target.value) }).then(load)} />
        {' '}or a high-risk event (earnings, a rate decision, a hack, a delisting…) is within{' '}
        <input className="news__num" type="number" step="1" min="0" max="168" defaultValue={t.highRiskHours} key={`h${t.highRiskHours}`} aria-label="Hours around a high-risk event"
          onBlur={(e) => Number(e.target.value) !== t.highRiskHours && onLimits({ highRiskHours: Number(e.target.value) }).then(load)} />
        {' '}hours. The score averages each headline's sentiment for that asset (from −1 to +1), weighted by relevance; a headline counts half after {t.halfLifeHours} hours and not at all after {t.lookbackHours}. Sells are never blocked.
      </p>
      <ScorerChoice scorer={news.scorer} demo={news.demo} busy={busy} onChange={(scorer) => onLimits({ scorer }).then(load)} />
      {missing.length > 0 && <p className="loss" role="note" style={{ fontSize: 13 }}>Missing in your .env file: {missing.join('; ')}.</p>}
      {problems.map((p) => <p key={p} className="loss" role="alert" style={{ fontSize: 13, margin: '0 0 6px' }}>{p}</p>)}

      <table className="table news__scores">
        <thead><tr><th>Asset</th><th>News score</th><th>Headlines</th><th>Buys now</th></tr></thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id} className={only === a.key ? 'is-selected' : ''}>
              <td><button className="linklike" onClick={() => setOnly(only === a.key ? '' : a.key)} aria-pressed={only === a.key}>{splitId(a.id).symbol}</button></td>
              <td className={tone(a.score)}>{a.score === null ? 'No news' : signed(a.score)}</td>
              <td>{a.count}</td>
              <td className={a.block ? 'loss' : ''}>{a.block ? (t.filter ? `Blocked: ${a.block}` : `Would be blocked: ${a.block}`) : 'Allowed'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {news.blocked.length > 0 && (
        <>
          <h3 className="group__title">Blocked buys</h3>
          <ul className="news__blocked">
            {news.blocked.slice(0, 15).map((b, i) => (
              <li key={`${b.at}-${i}`}><span className="news__when">{ago(now, b.at)}</span> {splitId(b.symbol).symbol}{b.live ? ' (real money)' : ''}: {b.reason}</li>
            ))}
          </ul>
        </>
      )}

      <h3 className="group__title">Headlines{only ? ` for ${only}` : ''}{only && <button className="btn btn--small btn--quiet" onClick={() => setOnly('')}>Show all</button>}</h3>
      {!headlines.length && <p className="group__hint">No headlines yet{news.lastRefreshAt ? '' : ': the first refresh runs a few seconds after the start'}.</p>}
      <ul className="news__list">
        {headlines.map((h) => (
          <li key={h.id}>
            <div className="news__title">{h.url ? <a href={h.url} target="_blank" rel="noreferrer">{h.headline}</a> : h.headline}</div>
            <div className="news__meta">
              <span>{ago(now, h.publishedAt)}{h.publisher ? `, ${h.publisher}` : ''}</span>
              {Object.entries(h.scores).map(([k, s]) => (
                <span key={k} className="news__chip">
                  {k}: {s ? <><span className={tone(s.sentiment)}>{signed(s.sentiment)}</span>, relevance {Math.round(s.relevance * 100)}%, {EVENT_TEXT[s.event] || s.event}{s.eventAt ? ` on ${dateTime(s.eventAt)}` : ''}</> : 'not scored yet'}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
