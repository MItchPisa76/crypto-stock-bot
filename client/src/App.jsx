import { useState, useEffect } from 'react'
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area
} from 'recharts'
import './App.css'

function App() {
  const [status, setStatus] = useState(null)
  const [trades, setTrades] = useState([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const evtSource = new EventSource('/api/events')

    evtSource.onmessage = (event) => {
      const msg = JSON.parse(event.data)
      if (msg.type === 'status') {
        setStatus(msg.data)
      }
    }

    const fetchTrades = () => {
      fetch('/api/trades')
        .then(r => r.json())
        .then(setTrades)
        .catch(console.error)
    }

    fetchTrades()
    const interval = setInterval(fetchTrades, 10000)

    return () => {
      evtSource.close()
      clearInterval(interval)
    }
  }, [])

  const startBot = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/start', { method: 'POST' })
      const data = await res.json()
      if (!data.success) alert(data.message)
    } catch (err) {
      alert('Error starting bot')
    }
    setLoading(false)
  }

  const stopBot = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/stop', { method: 'POST' })
      const data = await res.json()
      if (!data.success) alert(data.message)
    } catch (err) {
      alert('Error stopping bot')
    }
    setLoading(false)
  }

  const formatTime = (ts) => {
    if (!ts) return ''
    const d = new Date(ts)
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  if (!status) {
    return (
      <div className="loading">
        <div className="spinner"></div>
        <p>Connecting to bot...</p>
      </div>
    )
  }

  const priceData = (status.priceHistory || []).map(p => ({
    time: formatTime(p.time),
    price: p.price
  }))

  const equityData = (status.equityHistory || []).map(e => ({
    time: formatTime(e.time),
    equity: e.equity
  }))

  return (
    <div className="app">
      <header>
        <div className="logo">
          <span className="logo-icon">◈</span>
          <h1>Crypto Stock Bot</h1>
        </div>
        <div className={`status-badge ${status.running ? 'running' : 'stopped'}`}>
          {status.running ? '● RUNNING' : '○ STOPPED'}
        </div>
      </header>

      <main>
        {/* Stats Grid */}
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-label">Equity</div>
            <div className="stat-value equity">${status.equity?.toFixed(2) || '0.00'}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Cash</div>
            <div className="stat-value">${status.cash?.toFixed(2) || '0.00'}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Last Price</div>
            <div className="stat-value">{status.lastPrice?.toFixed(2) || '—'}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Signal</div>
            <div className={`stat-value signal ${status.lastSignal}`}>
              {status.lastSignal?.toUpperCase() || 'HOLD'}
            </div>
          </div>
        </div>

        {/* Charts */}
        <div className="charts-row">
          <div className="panel chart-panel">
            <h2>Price Chart — {status.symbol}</h2>
            <div className="chart-container">
              {priceData.length > 1 ? (
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart data={priceData}>
                    <defs>
                      <linearGradient id="priceGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.3}/>
                        <stop offset="95%" stopColor="#38bdf8" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <XAxis 
                      dataKey="time" 
                      tick={{ fill: '#64748b', fontSize: 11 }} 
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis 
                      domain={['auto', 'auto']} 
                      tick={{ fill: '#64748b', fontSize: 11 }} 
                      axisLine={false}
                      tickLine={false}
                      width={70}
                    />
                    <Tooltip 
                      contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                      labelStyle={{ color: '#94a3b8' }}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="price" 
                      stroke="#38bdf8" 
                      fill="url(#priceGradient)" 
                      strokeWidth={2}
                      dot={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="chart-empty">Waiting for price data...</div>
              )}
            </div>
          </div>

          <div className="panel chart-panel">
            <h2>Equity Curve</h2>
            <div className="chart-container">
              {equityData.length > 1 ? (
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart data={equityData}>
                    <defs>
                      <linearGradient id="equityGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#34d399" stopOpacity={0.3}/>
                        <stop offset="95%" stopColor="#34d399" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <XAxis 
                      dataKey="time" 
                      tick={{ fill: '#64748b', fontSize: 11 }} 
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis 
                      domain={['auto', 'auto']} 
                      tick={{ fill: '#64748b', fontSize: 11 }} 
                      axisLine={false}
                      tickLine={false}
                      width={70}
                    />
                    <Tooltip 
                      contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                      labelStyle={{ color: '#94a3b8' }}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="equity" 
                      stroke="#34d399" 
                      fill="url(#equityGradient)" 
                      strokeWidth={2}
                      dot={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="chart-empty">Start the bot to see equity</div>
              )}
            </div>
          </div>
        </div>

        {/* Info + Controls */}
        <div className="panel-row">
          <div className="panel">
            <h2>Bot Status</h2>
            <div className="info-grid">
              <div><span>Symbol</span><strong>{status.symbol}</strong></div>
              <div><span>Timeframe</span><strong>{status.timeframe}</strong></div>
              <div><span>Mode</span><strong>{status.mode?.toUpperCase()}</strong></div>
              <div><span>Connected</span>
                <strong className={status.connected ? 'green' : 'red'}>
                  {status.connected ? 'Yes' : 'No'}
                </strong>
              </div>
              <div><span>Uptime</span><strong>{status.uptime || 0}s</strong></div>
              <div><span>Total Trades</span><strong>{status.totalTrades || 0}</strong></div>
              <div><span>Open Positions</span><strong>{status.openPositions || 0}</strong></div>
            </div>
          </div>

          <div className="panel controls">
            <h2>Controls</h2>
            <div className="buttons">
              <button 
                className="btn start" 
                onClick={startBot} 
                disabled={status.running || loading}
              >
                Start Bot
              </button>
              <button 
                className="btn stop" 
                onClick={stopBot} 
                disabled={!status.running || loading}
              >
                Stop Bot
              </button>
            </div>
            <p className="hint">
              The bot runs in <strong>paper mode</strong> by default. No real money is used.
            </p>
          </div>
        </div>

        {/* Trades Table */}
        <div className="panel">
          <h2>Recent Trades</h2>
          {trades.length === 0 ? (
            <p className="empty">No trades yet</p>
          ) : (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Side</th>
                    <th>Price</th>
                    <th>Qty</th>
                    <th>PnL</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.slice(-10).reverse().map((t, i) => (
                    <tr key={i}>
                      <td className={t.side}>{t.side?.toUpperCase()}</td>
                      <td>{t.price?.toFixed(2)}</td>
                      <td>{t.qty?.toFixed(6)}</td>
                      <td className={t.pnl >= 0 ? 'green' : 'red'}>
                        {t.pnl !== undefined ? `${t.pnl >= 0 ? '+' : ''}${t.pnl.toFixed(2)}` : '—'}
                      </td>
                      <td>{t.time ? new Date(t.time).toLocaleString() : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      <footer>
        Local Paper Trading Dashboard • {status.symbol} • {new Date().toLocaleDateString()}
      </footer>
    </div>
  )
}

export default App
