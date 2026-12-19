import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { EquityCurve } from './Charts.jsx'
import FilterTest from './FilterTest.jsx'
import { day, localNumber, pct, priceIn, signedIn, tone, usd, REASONS } from '../format.js'
import { closedText, signalRows, signalsSummary, strategySold } from '../tradeSignals.js'

const n2 = (v) => (v === null || v === undefined ? '–' : v === Infinity ? 'No losses' : Number(v).toFixed(2))

function Metrics({ m }) {
  const rows = (list) => list.map(([k, v, t]) => (
    <div className="row" key={k}><span>{k}</span><span className={t || ''}>{v}</span></div>
  ))
  return (
    <div className="metrics">
      <section>
        <h3>Return</h3>
        {rows([
          ['Total return', pct(m.totalReturnPct, 1, true), tone(m.totalReturnPct)],
          ['Buy and hold', pct(m.buyHoldReturnPct, 1, true)],
          ['Per year', pct(m.cagrPct, 1, true)],
          ['Final value', usd(m.finalEquity)],
        ])}
      </section>
      <section>
        <h3>Risk</h3>
        {rows([
          ['Worst drop', pct(m.maxDrawdownPct, 1), 'loss'],
          ['Buy and hold worst drop', pct(m.buyHoldMaxDrawdownPct, 1)],
          ['Sharpe ratio', n2(m.sharpe)],
          ['Sortino ratio', n2(m.sortino)],
        ])}
      </section>
      <section>
        <h3>Trades</h3>
        {rows([
          ['Trades', m.trades],
          ['Won', pct(m.winRatePct, 0)],
          ['Profit factor', n2(m.profitFactor)],
          ['Time in the market', pct(m.exposurePct, 0)],
        ])}
      </section>
    </div>
  )
}

function Notes({ items }) {
  if (!items?.length) return null
  return <ul className="notes">{items.map((w, i) => <li key={i}>{w}</li>)}</ul>
}

function FoldBars({ folds }) {
  const max = Math.max(1, ...folds.map((f) => Math.abs(f.outOfSample.totalReturnPct)))
  return (
    <div className="bars" role="img" aria-label="Out-of-sample return of each test window">
      {folds.map((f) => {
        const r = f.outOfSample.totalReturnPct
        const h = (Math.abs(r) / max) * 100
        return (
          <div className="bars__col" key={f.index} title={`${day(f.testFrom)} to ${day(f.testTo)}: ${pct(r, 1, true)}`}>
            <div className="bars__up">{r >= 0 && <div className="bars__bar" style={{ height: `${h}%`, background: 'var(--gain)' }} />}</div>
            <div className="bars__down">{r < 0 && <div className="bars__bar" style={{ height: `${h}%`, background: 'var(--loss)' }} />}</div>
          </div>
        )
      })}
    </div>
  )
}

/** Counts the trades of a backtest by the signal that ended them. */
const signalCounts = (trades) => {
  const out = {}
  for (const t of trades || []) if (t.signal) out[t.signal] = (out[t.signal] || 0) + 1
  return out
}

/** How many trades each position signal (signals plugin) ended: `counts` = { signal name: trades }. */
function SignalCount({ counts }) {
  const parts = Object.entries(counts || {}).map(([name, n]) => `${name}: ${n}`)
  if (!parts.length) return <p className="group__hint">No trade was ended by a signal: stops, targets and the end of the test ended them.</p>
  return <p className="group__hint">Trades ended by each signal (sold by it, or the stop it moved was hit): {parts.join(', ')}.</p>
}

/** The position signals a strategy ran with (comparison rows: `signalsUsed` = [{ signal, text }]); nothing for older results. */
function SignalsUsed({ used }) {
  if (!Array.isArray(used)) return null
  if (!used.length) return <p className="group__hint">Position signals: none switched on for this strategy.</p>
  return (
    <div className="group__hint">
      Position signals this strategy ran with:
      <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{used.map((u) => <li key={u.signal} title={u.signal}>{u.text}</li>)}</ul>
    </div>
  )
}

function Single({ r }) {
  return (
    <>
      <Notes items={r.metrics.warnings} />
      <Metrics m={r.metrics} />
      <EquityCurve points={r.equityCurve} startingEquity={r.metrics.startingEquity} />
      <SignalCount counts={r.signals || signalCounts(r.trades)} />
      <div className="tablewrap">
        <table>
          <thead><tr><th>Closed</th><th className="num">Bought at</th><th className="num">Sold at</th><th className="num">Profit</th><th>Ended by</th><th title="The position signals that answered while it was open">Signals during the trade</th></tr></thead>
          <tbody>
            {[...r.trades].reverse().slice(0, 60).map((t, i) => (
              <tr key={i}>
                <td>{day(t.exitTime)}</td>
                <td className="num">{priceIn(t.entryPrice, r.asset)}</td>
                <td className="num">{priceIn(t.exitPrice, r.asset)}</td>
                <td className={`num ${tone(t.pnl)}`}>{signedIn(t.pnl, r.asset)} ({pct(t.pnlPct, 1, true)})</td>
                <td>{closedText(t)?.text ?? (REASONS[t.reason] || t.reason)}{t.signalNote && !strategySold(t) && <span className="bt-why"> · {t.signalNote}</span>}</td>
                <td title={signalRows(t.signalStats).map((x) => `${x.label}: ${x.text}`).join('\n') || undefined}>{signalsSummary(t.signalStats) ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function WalkForward({ r }) {
  const s = r.summary
  return (
    <>
      <p className="group__hint">Each window picked its settings on past data, then was measured on the days right after, which it had never seen. These are the numbers that matter.</p>
      <Notes items={s.warnings} />
      <Metrics m={s.metrics} />
      <div className="row"><span>Windows that made money</span><span>{pct(s.profitableFoldsPct, 0)} of {s.folds}</span></div>
      <div className="row"><span>Average return, practice data versus unseen data</span><span>{pct(s.avgInSampleReturnPct, 1, true)} versus {pct(s.avgOutOfSampleReturnPct, 1, true)}</span></div>
      <FoldBars folds={r.folds} />
      <div className="tablewrap">
        <table>
          <thead><tr><th>Unseen period</th><th className="num">Practice return</th><th className="num">Unseen return</th><th className="num">Worst drop</th><th className="num">Trades</th><th>Settings picked</th></tr></thead>
          <tbody>
            {r.folds.map((f) => (
              <tr key={f.index}>
                <td>{day(f.testFrom)} to {day(f.testTo)}</td>
                <td className="num">{pct(f.inSample?.totalReturnPct, 1, true)}</td>
                <td className={`num ${tone(f.outOfSample.totalReturnPct)}`}>{pct(f.outOfSample.totalReturnPct, 1, true)}</td>
                <td className="num">{pct(f.outOfSample.maxDrawdownPct, 1)}</td>
                <td className="num">{f.outOfSample.trades}</td>
                <td>{f.fallback ? 'Defaults, ' : ''}{Object.entries(f.params).map(([k, v]) => `${k} ${v}`).join(', ') || 'Defaults'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Ranking({ r }) {
  return (
    <>
      <ul className="notes"><li>These results are tested on the same data the settings were picked from, so they look better than real life. Run a walk-forward test before trusting any of them.</li></ul>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Settings</th><th className="num">Return</th><th className="num">Worst drop</th><th className="num">Trades</th><th className="num">Score</th></tr></thead>
          <tbody>
            {r.ranked.slice(0, 25).map((x, i) => (
              <tr key={i}>
                <td>{Object.entries(x.params).map(([k, v]) => `${k} ${v}`).join(', ')}</td>
                <td className={`num ${tone(x.metrics.totalReturnPct)}`}>{pct(x.metrics.totalReturnPct, 1, true)}</td>
                <td className="num">{pct(x.metrics.maxDrawdownPct, 1)}</td>
                <td className="num">{x.metrics.trades}</td>
                <td className="num">{n2(x.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

const PERIODS = [
  { days: 90, label: '3 months' },
  { days: 365, label: '1 year' },
  { days: 730, label: '2 years' },
]

function Compare({ r, current, busy, onUse }) {
  const [pick, setPick] = useState(r.best || r.rows[0]?.name)
  useEffect(() => setPick(r.best || r.rows[0]?.name), [r])
  const all = r.benchmark ? [...r.rows, r.benchmark] : r.rows
  const row = all.find((x) => x.name === pick) || r.rows[0]
  const isBench = row?.name === r.benchmark?.name
  return (
    <>
      <p className="group__hint">
        {r.asset ? `${r.asset}, ${r.timeframe} candles, ` : ''}{day(r.from)} to {day(r.to)} ({localNumber(r.candles, undefined, 'en-US')} candles).
        Same fees, stops and position size for every strategy. "Recent third" is the result since {day(r.recentFrom)} only.
      </p>
      <Notes items={r.notes} />
      <div className="tablewrap">
        <table className="pick">
          <thead><tr><th>Strategy</th><th className="num">Return</th><th className="num">Recent third</th><th className="num">Worst drop</th><th className="num">Trades</th><th className="num">Won</th><th className="num">Sharpe</th></tr></thead>
          <tbody>
            {all.map((x) => (
              <tr key={x.name} aria-selected={x.name === row?.name} onClick={() => setPick(x.name)} tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setPick(x.name))}>
                <td>
                  {x.label}
                  {x.name === r.best && <span className="chip chip--gain" style={{ marginLeft: 8 }}>Best</span>}
                  {x.name === current && <span className="chip" style={{ marginLeft: 8 }}>In use</span>}
                  {x.name === r.benchmark?.name && <span className="chip" style={{ marginLeft: 8 }}>To beat</span>}
                </td>
                <td className={`num ${tone(x.metrics.totalReturnPct)}`}>{pct(x.metrics.totalReturnPct, 1, true)}</td>
                <td className={`num ${tone(x.recent.totalReturnPct)}`}>{pct(x.recent.totalReturnPct, 1, true)}</td>
                <td className="num">{pct(x.metrics.maxDrawdownPct, 1)}</td>
                <td className="num">{x.metrics.trades}</td>
                <td className="num">{x.name === r.benchmark?.name ? '–' : pct(x.metrics.winRatePct, 0)}</td>
                <td className="num">{n2(x.metrics.sharpe)}</td>
              </tr>
            ))}
            {!r.benchmark && <tr className="muted"><td>Buy and hold</td><td className="num">{pct(r.buyHoldReturnPct, 1, true)}</td><td colSpan={5} /></tr>}
          </tbody>
        </table>
      </div>
      {r.best && <p className="group__hint">"Best" has the highest Sharpe ratio (return for the risk taken) among strategies that made money with at least 5 trades.</p>}
      {row && (
        <>
          <div className="board__head" style={{ padding: 0 }}>
            <h3 className="group__title" style={{ margin: 0 }}>{row.label}: account value</h3>
            {onUse && r.asset && !isBench && row.name !== current && (
              <button className="btn btn--small" disabled={busy} onClick={() => onUse(row.name)}>Use {row.label.toLowerCase()} for this asset</button>
            )}
          </div>
          {isBench && <p className="group__hint" style={{ margin: 0 }}>Buying once at the start and holding to the end, with the same fee. It is not a strategy the bot runs: it is the result each strategy should beat.</p>}
          <EquityCurve points={row.equityCurve} startingEquity={row.metrics.startingEquity} />
          {!isBench && row.signals && <SignalCount counts={row.signals} />}
          {!isBench && <SignalsUsed used={row.signalsUsed} />}
        </>
      )}
    </>
  )
}

/**
 * history: plugin panels for the place 'backtest-history' (the backtest-history plugin); results: panels for the
 * place 'backtest-result', right under the comparison (the tax-italy plugin). Each gets `latest` = the comparison shown.
 */
export default function BacktestPanel({ asset, pair, timeframe, current, busy, onUse, history = [], results = [] }) {
  const [days, setDays] = useState(365)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)

  const load = async (file) => {
    setError('')
    try {
      const data = JSON.parse(await file.text())
      if (!['single', 'walkforward', 'optimize', 'compare'].includes(data.mode)) throw new Error('This file was not made by the backtester.')
      setResult({ ...data, name: file.name })
    } catch (e) {
      setResult(null)
      setError(e.message || 'Could not read this file.')
    }
  }

  const compare = async () => {
    setError('')
    setRunning(true)
    try {
      const data = await api.post('/api/compare', { id: asset, days })
      setResult({ ...data, name: `${pair} strategies` })
    } catch (e) {
      setError(e.message || 'The comparison failed.')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {asset && (
        <div className="compare">
          <div>
            <strong>Compare strategies on {pair}</strong>
            <div className="group__hint" style={{ margin: '4px 0 0' }}>Runs every strategy on past {pair} prices with {timeframe} candles. Takes a few seconds; longer if the history has to be downloaded.</div>
          </div>
          <div className="seg seg--small" role="radiogroup" aria-label="Period to test">
            {PERIODS.map((p) => (
              <button key={p.days} type="button" role="radio" aria-checked={days === p.days} onClick={() => setDays(p.days)}>{p.label}</button>
            ))}
          </div>
          <button className="btn btn--solid" disabled={running} onClick={compare}>{running ? 'Testing…' : 'Compare strategies'}</button>
        </div>
      )}
      {asset && <FilterTest asset={asset} pair={pair} />}
      <div
        className={`drop ${over ? 'drop--over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]) }}
      >
        <strong>{result ? `Showing ${result.name}` : 'Drop a backtest result here'}</strong>
        <div style={{ margin: '6px 0 10px' }}>
          or <label style={{ textDecoration: 'underline', cursor: 'pointer' }}>
            choose a file
            <input type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files[0] && load(e.target.files[0])} />
          </label>
        </div>
        {!result && (
          <code>{`npm run backtest -- --asset binance:BTC/USDT --tf 1h --days 730 --walkforward --json result.json`}</code>
        )}
        {error && <div className="loss" role="alert" style={{ marginTop: 10, fontWeight: 600 }}>{error}</div>}
      </div>
      {result?.mode === 'single' && <Single r={result} />}
      {result?.mode === 'walkforward' && <WalkForward r={result} />}
      {result?.mode === 'optimize' && <Ranking r={result} />}
      {result?.mode === 'compare' && <Compare r={result} current={result.asset === asset ? current : null} busy={busy} onUse={result.asset === asset ? onUse : null} />}
      {result?.mode === 'compare' && results.map((p) => <p.Component key={p.label} latest={result} />)}
      {history.map((p) => <p.Component key={p.id} latest={result?.mode === 'compare' ? result : null} />)}
    </div>
  )
}
