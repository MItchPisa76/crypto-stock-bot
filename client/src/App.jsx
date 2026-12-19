import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, setToken } from './api.js'
import { useConfig, useLiveStatus, useLocalState, useNow, useSharedLocal, useTrades } from './hooks.js'
import { TRAILING_KEY, trailingToolOn } from './trailing.js'
import { clock, dateTime, pairTrades, priceIn, registerCurrencies, setAccountCurrency, splitId, usd, venueName } from './format.js'
import TopBar from './components/TopBar.jsx'
import Watchlist from './components/Watchlist.jsx'
import Summary from './components/Summary.jsx'
import Tickets from './components/Tickets.jsx'
import Portfolio from './components/Portfolio.jsx'
import TradeDialog from './components/TradeDialog.jsx'
import { twinsByKey } from './components/TwinNotes.jsx'
import SettingsPanel, { STRATEGY_CHOICES } from './components/SettingsPanel.jsx'
import BacktestPanel from './components/BacktestPanel.jsx'
import StrategiesPanel from './components/StrategiesPanel.jsx'
import AssetStrategy from './components/strategies/AssetStrategy.jsx'
import { Dialog, Toast, TokenDialog } from './components/Controls.jsx'
import AddAssetDialog from './components/AddAssetDialog.jsx'
import OpenPositionDialog from './components/OpenPositionDialog.jsx'
import PositionDialog from './components/PositionDialog.jsx'
import Connections, { opensAt } from './components/Connections.jsx'
import { assetHealth, connectionProblem } from './marketState.js'
import NewsPanel from './components/NewsPanel.jsx'
import { CalendarPanel, TodayStrip, calendarText } from './components/Calendar.jsx'
import Configuration from './components/Configuration.jsx'
import { useChartChoice } from './chartChoice.js'
import { usePluginParts } from './pluginUi.js'
import { boardOf } from './pluginParts.js'
import PluginsPanel from './components/PluginsPanel.jsx'
import { applyStrategy, applyText, keepKnown } from './assetSelection.js'

// Injected by Vite from the root package.json at build time.
const UI_VERSION = __APP_VERSION__

// the theme button cycles light -> warm -> dark
const NEXT_THEME = { light: 'warm', warm: 'dark', dark: 'light' }

// tabs that were joined into others: a saved choice or a shortcut with the old id opens the new place
// (the Portfolio tab became the Portfolio view above the asset list: openTab('portfolio') shows that view)
const OLD_TABS = { positions: 'settings', account: 'settings', trades: 'settings', portfolio: 'settings', configuration: 'settings' }
const PORTFOLIO_TABS = ['portfolio', 'positions', 'account', 'trades']
// shortcuts that open a tab and scroll to a section inside it, not to the tab row
const SECTIONS = { configuration: 'section-configuration' }

const TABS = [
  { id: 'settings', label: 'Settings' },
  { id: 'strategies', label: 'Strategies' },
  { id: 'news', label: 'News' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'connections', label: 'Connections' },
  { id: 'backtest', label: 'Backtest results' },
  { id: 'plugins', label: 'Plugins' },
]

export default function App() {
  const [selected, setSelected] = useLocalState('bot-asset', '')
  // assets selected in the asset list (Select), shared with the Strategies tab; memory only
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState([])
  const stopPicking = () => { setPicking(false); setPicked([]) }
  const [savedTab, setSavedTab] = useLocalState('bot-tab', 'settings')
  // what the board shows: 'asset' (the chosen asset's chart) or 'portfolio' (account value + positions history)
  const [view, setView] = useLocalState('bot-view', 'asset')
  const portfolio = view === 'portfolio'
  const tab = OLD_TABS[savedTab] || savedTab
  const setTab = useCallback((id) => setSavedTab(OLD_TABS[id] || id), [setSavedTab])
  // the tabs sit under the chart: show the tab, then scroll to it
  const openTab = useCallback((name) => {
    if (PORTFOLIO_TABS.includes(name)) { setView('portfolio'); window.scrollTo({ top: 0, behavior: 'smooth' }); return }
    const id = OLD_TABS[name] || name
    setTab(id)
    const go = (behavior) => {
      const row = SECTIONS[name] ? document.getElementById(SECTIONS[name]) : document.getElementById(`tab-${id}`)?.closest('.tabs')
      if (!row) return
      const bar = document.querySelector('.topbar')
      const covered = bar && getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight : 0 // the top bar wraps to 1-3 rows
      const top = row.getBoundingClientRect().top + window.scrollY - covered - 12
      if (Math.abs(top - window.scrollY) > 4) window.scrollTo({ top, behavior })
    }
    requestAnimationFrame(() => go('smooth'))
    setTimeout(() => go('auto'), 900) // the tab may load and move things meanwhile
  }, [setTab, setView])
  // tabs that plugins add (Orbit...), after the core tabs; a saved tab of a plugin that is now off falls back to Settings
  const { tabs: extraTabs, charts, panels } = usePluginParts()
  // a plugin part in place 'app' (display) may change how numbers are written: draw the page again when it does
  const [, setRedraw] = useState(0)
  const redraw = useCallback(() => setRedraw((n) => n + 1), [])
  const [trailingTool] = useSharedLocal(TRAILING_KEY, 'on') // the Portfolio view's Trailing stop tool, also used by the position dialog
  // chart tools from plugins (chart-line...): the chosen one, else the first
  // plugin board views (place 'board-view'): a button under Portfolio each; view = 'board:<label>' while one is shown
  const boards = (panels || []).filter((p) => p.id === 'board-view')
  const board = boardOf(view, boards)
  const [chartId, setChartId] = useChartChoice()
  const chart = charts?.find((c) => c.id === chartId) || charts?.[0] || null
  const allTabs = [...TABS, ...(extraTabs || [])]
  const pluginTab = extraTabs?.find((t) => t.id === tab)
  useEffect(() => { if (extraTabs && !allTabs.some((t) => t.id === tab)) setTab('settings') }, [extraTabs, tab]) // eslint-disable-line react-hooks/exhaustive-deps
  const [theme, setTheme] = useLocalState('bot-theme', '')
  const [restoredSeen, setRestoredSeen] = useLocalState('bot-restored-seen', 0)
  const { status, online } = useLiveStatus(selected || undefined)
  const assetKey = status?.symbols?.map((s) => `${s.symbol}@${s.timeframe}`).join(',') || ''
  const config = useConfig(assetKey)
  if (config) { setAccountCurrency(config.accountCurrency); registerCurrencies(config.assets) }
  const rawTrades = useTrades((status?.totalTrades || 0) + (status?.live?.trades || 0))
  const now = useNow(1000)

  const [toast, setToast] = useState(null)
  const [busy, setBusy] = useState(false)
  const [tokenOpen, setTokenOpen] = useState(false)
  const [confirmAuto, setConfirmAuto] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [buyOpen, setBuyOpen] = useState(false)
  const [buyFor, setBuyFor] = useState(null) // asset picked in the Orbit view for a new position
  const [showPos, setShowPos] = useState(null) // asset id whose position properties are open
  const [showTrade, setShowTrade] = useState(null) // a closed trade whose details are open (Portfolio view)
  const [removing, setRemoving] = useState(false)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    const open = () => setTokenOpen(true)
    window.addEventListener('auth-required', open)
    return () => window.removeEventListener('auth-required', open)
  }, [])

  useEffect(() => {
    if (!toast) return undefined
    const id = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(id)
  }, [toast])

  useEffect(() => {
    const dark = theme === 'dark' || (theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.setAttribute('data-theme', theme || (dark ? 'dark' : 'light'))
  }, [theme])

  const act = useCallback(async (doneText, fn) => {
    setBusy(true)
    try {
      await fn()
      if (doneText) setToast({ text: doneText })
    } catch (e) {
      setToast({ text: e.message, error: true })
    } finally {
      setBusy(false)
    }
  }, [])

  const trades = useMemo(() => pairTrades(rawTrades), [rawTrades])
  const symbol = status?.symbol
  const asset = config?.assets?.find((a) => a.id === symbol)
  const selectedRow = status?.symbols?.find((s) => s.symbol === symbol)
  const health = assetHealth(status?.connections, symbol) // market closed / connection problem for the board
  const problem = connectionProblem(health)
  const position = status?.positions?.find((p) => p.symbol === symbol) || null
  const markers = useMemo(
    () => rawTrades.filter((t) => t.symbol === symbol).slice(-60).map((t) => ({ side: t.side, price: t.price, time: t.time, pnl: t.pnl, short: !!t.short })),
    [rawTrades, symbol],
  )

  // the plugins' settings dialogs (Plugins tab) save through these
  const pluginActions = {
    onEmail: (patch) => act(patch.on === false ? 'Email alerts off' : patch.on ? 'Email alerts on' : null, () => api.post('/api/settings', { email: patch })),
    onTestEmail: () => act(`Test email sent to ${status.email?.to}`, () => api.post('/api/email/test')),
    onTelegram: (patch) => act(patch.chatId === null ? 'Telegram chat disconnected' : patch.on === false ? 'Telegram alerts off' : patch.on ? 'Telegram alerts on' : null, () => api.post('/api/settings', { telegram: patch })),
    onTelegramConnect: () => act(null, async () => { const r = await api.post('/api/telegram/connect'); setToast({ text: `Connected to ${r.name} in Telegram` }) }),
    onTelegramTest: () => act('Test message sent to Telegram', () => api.post('/api/telegram/test')),
    onDaily: (patch) => act(`Daily summary at ${patch.time}`, () => api.post('/api/settings', { daily: patch })),
    onDailyChannel: (ch, on) => act(`Daily summary ${on ? 'on' : 'off'} ${ch === 'email' ? 'by email' : 'in Telegram'}`, () => api.post('/api/settings', { [ch]: { daily: on } })),
    onDailyPreview: async () => { try { return (await api.get('/api/daily-summary')).text } catch (e) { setToast({ text: e.message, error: true }); return null } },
    onDailySend: () => act(null, async () => { const r = await api.post('/api/daily-summary/send'); setToast({ text: `Daily summary sent ${r.sent.map((c) => (c === 'email' ? 'by email' : 'to Telegram')).join(' and ')}` }) }),
  }

  if (!status) {
    return (
      <div className="splash" role="status">
        <div>
          <strong>MitchMoneyMaker</strong>
          {online === false ? 'Looking for the bot on this computer. Start it with npm start.' : 'Loading the latest numbers.'}
        </div>
      </div>
    )
  }

  const setBehavior = (value) => {
    if (value === 'auto' && status.behavior !== 'auto') setConfirmAuto(true)
    else act(`Now set to ${value === 'approve' ? 'ask first' : 'alerts only'}`, () => api.post('/api/settings', { behavior: value }))
  }
  const { venue, symbol: pair } = splitId(symbol)
  const updatedAt = status.symbols.find((s) => s.symbol === symbol)?.updatedAt
  const updatedAgo = updatedAt ? Math.max(0, Math.round((now - updatedAt) / 1000)) : null
  const [fastLabel, slowLabel] = status.strategy?.lines || ['Fast average', 'Slow average']
  const strategyLabel = status.strategy?.label
  // a position's dialog, and the Open a position form for one asset (plugin tabs and charts may call them)
  const showPosition = (id) => { setSelected(id); setShowPos(id) }
  // show an asset on the board (leaves the Portfolio view; a plugin board view stays and shows that asset)
  const selectAsset = (id) => { setSelected(id); if (!board) setView('asset') }
  // show an asset in its own chart above and scroll up to it
  const showInChart = (id) => { setSelected(id); setView('asset'); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openPositionFor = (id) => { setSelected(id); setBuyFor(id); setBuyOpen(true) }
  // one strategy for several assets picked in the asset list, one after the other
  const applyToSelected = (ids, name, label) => act(null, async () => {
    const result = await applyStrategy(ids, name, (id, n) => api.post('/api/assets/strategy', { id, name: n }))
    setToast({ text: applyText(result, label), error: result.failed.length > 0 })
  })
  const setStrategy = (name) => act(`${pair} now uses ${STRATEGY_CHOICES.find((c) => c.value === name)?.name.toLowerCase() || name}`, () => api.post('/api/assets/strategy', { id: status.symbol, name }))

  return (
    <div className="desk">
      {/* plugin parts for the whole page (place 'app': the display plugin's text size, rows and number format) */}
      {(panels || []).filter((p) => p.id === 'app').map((p) => <p.Component key={p.label} status={status} onApplied={redraw} />)}
      <TopBar
        version={UI_VERSION}
        serverVersion={config?.version}
        status={status}
        online={online}
        config={config}
        theme={document.documentElement.getAttribute('data-theme')}
        busy={busy}
        onTheme={() => setTheme(NEXT_THEME[document.documentElement.getAttribute('data-theme')] || 'warm')}
        onStart={() => act('Bot started', () => api.post('/api/start'))}
        onStop={() => act('Bot stopped', () => api.post('/api/stop'))}
        onPanic={() => act('All positions closed. Trading is halted.', () => api.post('/api/panic'))}
        onBehavior={setBehavior}
        onLeverage={(l) => act(`Leverage set to ${l}x`, () => api.post('/api/settings', { leverage: l }))}
        onRefresh={(s) => act(`Refreshing every ${s} seconds`, () => api.post('/api/settings', { refreshSeconds: s }))}
        onToken={() => setTokenOpen(true)}
        onConnections={() => openTab('connections')}
        onConfiguration={() => openTab('configuration')}
        parts={(panels || []).filter((p) => p.id === 'top-bar')}
      />

      <div className="body">
        <Watchlist symbols={status.symbols} positions={status.positions} selected={portfolio ? null : symbol} onSelect={selectAsset} onAdd={() => setAddOpen(true)}
          busy={busy} onApplyStrategy={applyToSelected} onStrategies={() => openTab('strategies')}
          picking={picking} onPicking={(on) => (on ? setPicking(true) : stopPicking())} picked={picked} onPicked={setPicked}
          portfolio={portfolio} onPortfolio={() => setView('portfolio')} openPositions={status.openPositions}
          boards={boards.map((b) => ({ label: b.label, current: board === b, onShow: () => setView(`board:${b.label}`) }))}
          rowParts={(panels || []).filter((p) => p.id === 'asset-rating')}
          foldParts={(panels || []).filter((p) => p.id === 'strategy-fold')} trades={trades} status={status} onToast={setToast} />

        <main className="main">
          {status.risk?.halted && (
            <div className="banner" role="alert">
              <span>Trading is halted ({status.risk.haltReason === 'daily-loss' ? 'daily loss limit reached' : status.risk.haltReason === 'max-drawdown' ? 'drawdown limit reached' : 'stopped by you'}). New buys are blocked.</span>
              <button className="btn btn--small" onClick={() => act('Trading resumed', () => api.post('/api/resume'))}>Resume trading</button>
            </div>
          )}
          {status.restored && restoredSeen !== status.restored.savedAt && (
            <div className="banner banner--info" role="status">
              <span>
                {status.restored.newAccount
                  ? `Your starting equity changed from ${usd(status.restored.newAccount.from, 0)} to ${usd(status.restored.newAccount.to, 0)}, so the paper account started over. Your settings were kept${status.restored.newAccount.backedUp ? ' and the old account is backed up in the data folder' : ''}.`
                  : <>Picked up where you left off on {dateTime(status.restored.savedAt)}: {status.restored.positions} open {status.restored.positions === 1 ? 'position' : 'positions'} and {status.restored.trades} {status.restored.trades === 1 ? 'trade' : 'trades'} restored.</>}
                {status.restored.wasRunning ? ' The bot was running, so it started again.' : ''}
              </span>
              <button className="btn btn--small" onClick={() => setRestoredSeen(status.restored.savedAt)}>Got it</button>
            </div>
          )}
          {status.demo && (
            <div className="banner banner--warn">
              This is made-up market data so you can try the dashboard. Nothing here comes from a real exchange.
            </div>
          )}

          <TodayStrip calendar={status.calendar} now={now} />

          <Summary status={status} onHistory={() => openTab('portfolio')} />

          <Tickets
            pending={status.pending || []}
            symbols={status.symbols}
            now={now}
            onApprove={(p) => act(`Approved ${p.side} ${splitId(p.symbol).symbol}`, () => api.post(`/api/pending/${p.id}/approve`))}
            onReject={(p) => act(`Skipped ${p.side} ${splitId(p.symbol).symbol}`, () => api.post(`/api/pending/${p.id}/reject`))}
          />

          {portfolio && (
            <section className="board" aria-labelledby="portfolio-title">
              <div className="board__head">
                <h2 className="board__title" id="portfolio-title">Portfolio</h2>
              </div>
              <Portfolio
                status={status} rawTrades={rawTrades} trades={trades} busy={busy}
                tradeChart={(panels || []).find((p) => p.id === 'portfolio-trade') || null}
                charts={(panels || []).filter((p) => p.id === 'portfolio-chart')}
                chartProps={{ selected: symbol, onSelect: selectAsset, onShowPosition: showPosition, onShowInChart: showInChart, onOpenPosition: openPositionFor }}
                onOpenPosition={() => setBuyOpen(true)}
                onInspect={(r) => (r.kind === 'open' ? setShowPos(r.symbol) : setShowTrade(r.trade))}
                onClose={(r) => act(`Closed ${r.asset}`, () => api.post('/api/close', { symbol: r.symbol }))}
                onShow={(r) => showInChart(r.symbol)}
              />
            </section>
          )}

          {board && (
            <section className="board" aria-labelledby="board-view-title">
              <div className="board__head"><h2 className="board__title" id="board-view-title">{board.label}</h2></div>
              {/* a plugin's own board: it gets the shown asset's chart props, the chart tools and the Portfolio charts */}
              <board.Component
                status={status} selected={symbol} onSelect={selectAsset} busy={busy} onToast={setToast}
                charts={charts || []} portfolioCharts={(panels || []).filter((p) => p.id === 'portfolio-chart')}
                chartProps={{ status, symbol, position, markers, fastLabel, slowLabel, onShowPosition: showPosition, onOpenPosition: openPositionFor }}
                onShowPosition={showPosition} onShowInChart={showInChart} onOpenPosition={openPositionFor}
                onStrategies={() => openTab('strategies')} onBacktest={() => openTab('backtest')}
              />
            </section>
          )}

          {!portfolio && !board && <section className="board" aria-label={`${pair} chart`}>
            <div className="board__head">
              <h2 className="board__title">{pair}</h2>
              {status.live?.on && <span className="chip chip--real">{status.live.sandbox ? 'Exchange test account' : 'Real money'}</span>}
              <span className="board__price">{priceIn(status.lastPrice, status.symbol)}</span>
              {health?.state === 'closed' && (
                <span className="chip chip--closed" title="The exchange is closed: the price is the last one before the close, and no new buys happen until it opens.">
                  Market closed{health.nextOpen ? `, opens ${opensAt(health.nextOpen)}` : ''}
                </span>
              )}
              <span style={{ color: 'var(--ink-2)', fontSize: 13 }}>{venueName(venue)}, {status.timeframe} candles{strategyLabel ? `, ${strategyLabel.toLowerCase()}` : ''}</span>
              {status.timeframeOptions && (
                <div className="seg seg--small" role="radiogroup" aria-label="Candle size">
                  {status.timeframeOptions.map((tf) => (
                    <button
                      key={tf} type="button" role="radio" aria-checked={status.timeframe === tf} disabled={busy}
                      title={`Use ${tf} candles for ${pair}`}
                      onClick={() => status.timeframe !== tf && act(`${pair} now uses ${tf} candles`, () => api.post('/api/assets/timeframe', { id: status.symbol, timeframe: tf }))}
                    >{tf}</button>
                  ))}
                </div>
              )}
              {updatedAgo !== null && <span className="board__age" title="Time since the last price update">Updated {updatedAgo < 2 ? 'just now' : `${updatedAgo}s ago`}</span>}
              {/* one position per asset: the button shows only while this asset has none */}
              {!position && <button className="btn btn--small" disabled={busy} onClick={() => openPositionFor(symbol)}>Open a position</button>}
              <button className="btn btn--small btn--quiet" onClick={() => setRemoving(true)}>Remove from list</button>
            </div>
            {/* plugin parts at the top of the asset view, under its header (place 'asset-top': its news) */}
            {(panels || []).filter((p) => p.id === 'asset-top').map((p) => (
              <p.Component key={p.label} assetId={symbol} pair={pair} status={status} busy={busy} onToast={setToast} onNews={() => openTab('news')} />
            ))}
            {/* the chart switch (Line / Candles...) and the shown chart's legend or tool buttons, in one row above it */}
            {chart && (
              <div className="chartbar">
                {charts.length > 1 ? (
                  <div className="seg chartbar__switch" role="radiogroup" aria-label="Chart">
                    {charts.map((c) => (
                      <button key={c.id} type="button" role="radio" aria-checked={chart.id === c.id} onClick={() => setChartId(c.id)} title={`Show the ${c.label.toLowerCase()} (settings: Plugins tab)`}>{c.label}</button>
                    ))}
                  </div>
                ) : (
                  <span className="chartbar__one">{chart.label} <button type="button" className="linklike" onClick={() => openTab('plugins')}>More charts</button></span>
                )}
                {chart.Legend && <chart.Legend status={status} symbol={symbol} position={position} markers={markers} fastLabel={fastLabel} slowLabel={slowLabel} />}
              </div>
            )}
            {problem && (
              <p className="calnote calnote--error" role="alert">
                {problem} <button type="button" className="linklike" onClick={() => openTab('connections')}>See connections</button>
              </p>
            )}
            {calendarText(selectedRow?.calendar) && (
              <p className={`calnote ${selectedRow.calendar.allow ? 'calnote--small' : ''}`} role="status">Last buy signal ({clock(selectedRow.calendar.at)}): {calendarText(selectedRow.calendar)}</p>
            )}
            {chart && <chart.Component status={status} symbol={symbol} position={position} markers={markers} fastLabel={fastLabel} slowLabel={slowLabel} onShowPosition={showPosition} onOpenPosition={openPositionFor} />}
            {charts && !charts.length && <p className="group__hint">No chart: switch on a chart plugin (such as Line chart) on the Plugins tab and restart the bot.</p>}
            <AssetStrategy assetId={symbol} pair={pair} current={status.strategy?.name} busy={busy} onToast={setToast} onStrategies={() => openTab('strategies')} onBacktest={() => openTab('backtest')} />
            {/* plugin parts at the bottom of the asset view (place 'asset-positions': its open and closed positions) */}
            {(panels || []).filter((p) => p.id === 'asset-positions').map((p) => (
              <p.Component key={p.label} assetId={symbol} pair={pair} status={status} trades={trades} busy={busy}
                trailingMark={trailingToolOn(trailingTool)}
                onInspect={(r) => (r.kind === 'open' ? setShowPos(r.symbol) : setShowTrade(r.trade))}
                onClose={(r) => act(`Closed ${r.asset}`, () => api.post('/api/close', { symbol: r.symbol }))} />
            ))}
          </section>}

          <section>
            <div className="tabs" role="tablist" aria-label="Details">
              {allTabs.map((t) => (
                <button key={t.id} className="tab" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} onClick={() => setTab(t.id)}>
                  {t.label}{t.id === 'connections' && status.connections?.problems ? ` (${status.connections.problems})` : ''}{t.id === 'news' && status.news?.enabled && Object.values(status.news.scores || {}).some((x) => x?.block) ? ' (!)' : ''}
                </button>
              ))}
            </div>
            <div className="tabpanel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
              {pluginTab && (
                <pluginTab.Component
                  status={status} selected={symbol} onSelect={selectAsset} busy={busy} onToast={setToast}
                  onShowPosition={showPosition} onOpenPosition={openPositionFor} trades={trades} onOpenTab={openTab}
                />
              )}
              {tab === 'settings' && (
                <SettingsPanel
                  status={status}
                  config={config}
                  asset={asset}
                  busy={busy}
                  onToast={setToast}
                  onBehavior={setBehavior}
                  onStrategies={() => setTab('strategies')}
                  onPlugins={() => setTab('plugins')}
                  onLeverage={(l) => act(null, () => api.post('/api/settings', { leverage: l }))}
                  onRisk={(patch) => act(null, () => api.post('/api/settings', { risk: patch }))}
                  onLive={(on, confirm) => act(on ? `${pair} now trades with ${status.live?.sandbox ? 'the exchange test account' : 'real money'}` : `${pair} is back on paper`, () => api.post('/api/live', { id: status.symbol, on, confirm }))}
                />
              )}
              {tab === 'settings' && (panels || []).filter((p) => p.id === 'settings-section').map((p) => (
                // a plugin's own section of the Settings tab (place 'settings-section'), before Configuration
                <section className="settings__section" key={p.label} aria-label={p.label}>
                  <h3 className="settings__section-title">{p.label}</h3>
                  <p.Component status={status} onToast={setToast} />
                </section>
              ))}
              {tab === 'settings' && (
                <section className="settings__section" id="section-configuration" aria-labelledby="section-configuration-title">
                  <h3 className="settings__section-title" id="section-configuration-title">Configuration</h3>
                  <Configuration onToast={setToast} onConnections={() => openTab('connections')} />
                </section>
              )}
              {tab === 'news' && (
                <NewsPanel
                  symbols={status.symbols} busy={busy} now={now}
                  onFilter={(on) => act(on ? 'Buys are now blocked on bad news' : 'News filter off: news is shown only', () => api.post('/api/settings', { news: { filter: on } }))}
                  onLimits={(patch) => act(patch.scorer ? 'Scoring changed: recent headlines are scored again' : 'News filter updated', () => api.post('/api/settings', { news: patch }))}
                />
              )}
              {tab === 'connections' && (
                <Connections
                  connections={status.connections} now={now} busy={checking} onToast={setToast}
                  onCheck={async () => {
                    setChecking(true)
                    try {
                      const r = await api.post('/api/connections/check')
                      const bad = r.services.filter((s) => s.check && !s.check.ok).length
                      setToast(bad ? { text: `${bad} ${bad === 1 ? 'server' : 'servers'} did not answer`, error: true } : { text: 'Every server answered' })
                    } catch (e) { setToast({ text: e.message, error: true }) } finally { setChecking(false) }
                  }}
                />
              )}
              {tab === 'calendar' && <CalendarPanel status={status} symbol={symbol} pair={pair} busy={busy} onToast={setToast} />}
              {tab === 'strategies' && <StrategiesPanel busy={busy} onToast={setToast} onPlugins={() => setTab('plugins')}
                selectedIds={picking ? keepKnown(picked, status.symbols.map((s) => s.symbol)) : []} onStopSelecting={stopPicking} />}
              {tab === 'plugins' && <PluginsPanel status={status} busy={busy} onToast={setToast} actions={pluginActions} />}
              {tab === 'backtest' && <BacktestPanel asset={symbol} pair={pair} timeframe={status.timeframe} current={status.strategy?.name} busy={busy} onUse={setStrategy} history={(panels || []).filter((p) => p.id === 'backtest-history')} results={(panels || []).filter((p) => p.id === 'backtest-result')} />}
            </div>
          </section>
        </main>
      </div>

      <Dialog
        open={confirmAuto}
        onClose={() => setConfirmAuto(false)}
        title="Let the bot trade on its own?"
        actions={
          <>
            <button className="btn" onClick={() => setConfirmAuto(false)}>Keep asking me</button>
            <button
              className="btn btn--solid"
              onClick={() => { setConfirmAuto(false); act('Now trading automatically', () => api.post('/api/settings', { behavior: 'auto' })) }}
            >
              Trade automatically
            </button>
          </>
        }
      >
        <p>The bot will place paper orders as soon as a signal appears, without waiting for you. Stops, targets and your daily loss limit stay active.</p>
      </Dialog>

      <OpenPositionDialog
        previews={(panels || []).filter((p) => p.id === 'open-position')}
        open={buyOpen}
        onClose={() => { setBuyOpen(false); setBuyFor(null) }}
        symbols={status.symbols}
        initial={buyFor || status.symbol}
        onOpened={(text) => { setBuyOpen(false); setBuyFor(null); setToast({ text }) }}
      />

      <PositionDialog
        open={!!showPos && !!(status.positions || []).find((p) => p.symbol === showPos)}
        position={(status.positions || []).find((p) => p.symbol === showPos)}
        now={status.symbols.find((s) => s.symbol === showPos)?.lastPrice}
        busy={busy}
        currentStop={!!status.stopDisplay?.table}
        trailingMark={trailingToolOn(trailingTool)}
        twin={showPos ? twinsByKey(status)[`open|${showPos}`] : null}
        onToast={setToast}
        onClose={() => setShowPos(null)}
        onShow={() => { const id = showPos; setShowPos(null); showInChart(id) }}
        onClosePosition={() => { const id = showPos; setShowPos(null); act(`Closed ${splitId(id).symbol}`, () => api.post('/api/close', { symbol: id })) }}
      />

      <TradeDialog
        open={!!showTrade} trade={showTrade}
        twin={showTrade ? twinsByKey(status)[`${showTrade.symbol}|${showTrade.exitAt ?? showTrade.exitTime}`] : null}
        onClose={() => setShowTrade(null)}
        onShow={() => { const id = showTrade.symbol; setShowTrade(null); showInChart(id) }}
      />

      <AddAssetDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        existing={status.symbols.map((s) => s.symbol)}
        onAdded={(a, n = 1) => { setAddOpen(false); selectAsset(a.id); setToast({ text: n > 1 ? `${n} assets added` : `${a.symbol} added` }) }}
      />

      <Dialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={`Remove ${pair} from your list?`}
        actions={
          <>
            <button className="btn" onClick={() => setRemoving(false)}>Keep it</button>
            <button
              className="btn btn--solid"
              onClick={() => {
                setRemoving(false)
                act(`${pair} removed`, async () => {
                  await api.post('/api/assets/remove', { id: symbol })
                  setSelected('')
                })
              }}
            >
              Remove
            </button>
          </>
        }
      >
        <p>The bot stops watching it. Past trades stay in your history. An open position has to be closed first.</p>
      </Dialog>

      <TokenDialog
        open={tokenOpen}
        onClose={() => setTokenOpen(false)}
        onSave={(t) => { setToken(t); setTokenOpen(false); setToast({ text: 'Token saved' }) }}
      />
      <Toast toast={toast} />
    </div>
  )
}
