import { useState } from 'react'
import { EquityCurve } from './Charts.jsx'
import { day, money, pct, price, tone, REASONS } from '../format.js'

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
          ['Final value', `$${money(m.finalEquity)}`],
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

function Single({ r }) {
  return (
    <>
      <Notes items={r.metrics.warnings} />
      <Metrics m={r.metrics} />
      <EquityCurve points={r.equityCurve} startingEquity={r.metrics.startingEquity} />
      <div className="tablewrap">
        <table>
          <thead><tr><th>Closed</th><th className="num">Bought at</th><th className="num">Sold at</th><th className="num">Profit</th><th>Ended by</th></tr></thead>
          <tbody>
            {[...r.trades].reverse().slice(0, 60).map((t, i) => (
              <tr key={i}>
                <td>{day(t.exitTime)}</td>
                <td className="num">{price(t.entryPrice)}</td>
                <td className="num">{price(t.exitPrice)}</td>
                <td className={`num ${tone(t.pnl)}`}>{money(t.pnl)} ({pct(t.pnlPct, 1, true)})</td>
                <td>{REASONS[t.reason] || t.reason}</td>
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

export default function BacktestPanel() {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)

  const load = async (file) => {
    setError('')
    try {
      const data = JSON.parse(await file.text())
      if (!['single', 'walkforward', 'optimize'].includes(data.mode)) throw new Error('This file was not made by the backtester.')
      setResult({ ...data, name: file.name })
    } catch (e) {
      setResult(null)
      setError(e.message || 'Could not read this file.')
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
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
    </div>
  )
}
