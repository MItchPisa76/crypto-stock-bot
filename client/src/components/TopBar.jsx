import { dateTime, sinceText } from '../format.js'
import { HoldButton, Segmented } from './Controls.jsx'

const BEHAVIORS = [
  { value: 'auto', label: 'Auto', title: 'The bot places paper orders on its own' },
  { value: 'approve', label: 'Ask first', title: 'Every buy and sell waits for your approval' },
  { value: 'signals', label: 'Alerts only', title: 'The bot never trades, it only shows signals' },
]

const THEME_NAME = { light: 'Light', warm: 'Warm', dark: 'Dark' }
const NEXT = { light: 'warm', warm: 'dark', dark: 'light' }

export default function TopBar({ version, serverVersion, status, online, config, theme, onTheme, onStart, onStop, onPanic, onBehavior, onLeverage, onRefresh, onToken, onConnections, onConfiguration, busy, parts = [], brandParts = [] }) {
  const ceiling = status?.leverageCeiling || 1
  const levels = [1, 2, 3, 5, 10].filter((l) => l <= ceiling)
  if (!levels.includes(ceiling) && ceiling > 1 && ceiling < 10) levels.push(ceiling)

  return (
    <header className="topbar">
      {/* plugin parts before the name (place 'brand': the about plugin's logo) */}
      {brandParts.map((p) => <p.Component key={p.label} status={status} version={version} />)}

      {/* the name, with a small line under it: the version on the left, how long the bot has run on the right */}
      <span className="brand-block">
        <span className="brand">MitchMoneyMaker</span>
        <span className="brand-line">
          <span className="version" title={`Dashboard version ${version}, built with React`}>v{version}</span>
          {status?.startedAt && (
            <span className="version version__up" title={`The bot started ${dateTime(status.startedAt)}`}>up {sinceText(Date.now() - status.startedAt)}</span>
          )}
        </span>
      </span>
      {serverVersion && serverVersion !== version && (
        <span className="pill pill--demo" title={`The bot is v${serverVersion} but this dashboard was built for v${version}. Run npm run build.`}>
          Rebuild needed
        </span>
      )}
      <span className={`pill ${status?.demo ? 'pill--demo' : ''}`}>{status?.demo ? 'Demo data' : status?.mode === 'live' ? 'Live' : 'Paper trading'}</span>
      {status?.live?.assets?.length > 0 && (
        <span className={`pill ${status.live.sandbox ? 'pill--demo' : 'pill--real'}`} title={status.live.sandbox ? 'Real orders on the exchange test account, no real money' : 'Some assets trade with real money'}>
          {status.live.sandbox ? 'Exchange test mode' : 'Real money'}: {status.live.assets.length} {status.live.assets.length === 1 ? 'asset' : 'assets'}
        </span>
      )}
      <span className="pill" aria-live="polite">
        <span className={`dot ${online ? (status?.running ? 'dot--on' : 'dot--warn') : 'dot--off'}`} />
        {!online ? 'Reconnecting to the bot' : status?.running ? 'Bot running' : 'Bot stopped'}
      </span>
      {online && status && (
        <button
          type="button" className="pill pill--btn" onClick={onConnections}
          title="See the connection to each exchange, broker and alert service"
        >
          {status.running && status.connections ? (
            <>
              <span className={`dot ${status.connections.problems ? (status.connections.overall === 'down' ? 'dot--off' : 'dot--warn') : 'dot--on'}`} />
              {status.connections.problems ? `${status.connections.problems} connection ${status.connections.problems === 1 ? 'problem' : 'problems'}` : 'All connected'}
            </>
          ) : 'Connections'}
        </button>
      )}

      {/* plugin parts in the top bar (place 'top-bar': the signed-in account of the accounts plugin) */}
      {parts.map((p) => <p.Component key={p.label} status={status} />)}

      <span className="topbar__spacer" />

      {status && (
        <>
          <div className="control">
            <span id="behavior-label">When a signal fires</span>
            <Segmented label="When a signal fires" value={status.behavior} options={BEHAVIORS} onChange={onBehavior} />
          </div>
          {levels.length > 1 && (
            <div className="control">
              <span>Leverage</span>
              <Segmented
                label="Leverage"
                value={status.leverage}
                options={levels.map((l) => ({ value: l, label: `${l}x` }))}
                onChange={onLeverage}
              />
            </div>
          )}
          {status.refreshOptions && (
            <div className="control">
              <span>Refresh</span>
              <Segmented
                label="Refresh rate"
                value={status.refreshSeconds}
                options={status.refreshOptions.map((s) => ({ value: s, label: s < 60 ? `${s}s` : '1m', title: `Update prices and stops every ${s} seconds` }))}
                onChange={onRefresh}
              />
            </div>
          )}
          {status.running ? (
            <button className="btn" onClick={onStop} disabled={busy}>Stop bot</button>
          ) : (
            <button className="btn btn--solid" onClick={onStart} disabled={busy}>Start bot</button>
          )}
          <HoldButton onConfirm={onPanic} disabled={!status.running && !status.positions?.length}>Hold to close everything</HoldButton>
        </>
      )}
      {status && <button className="btn btn--quiet" onClick={onConfiguration} title="API keys, broker logins, alerts and paper or real money per platform">⚙ Configuration</button>}
      {config?.authRequired && <button className="btn btn--quiet" onClick={onToken}>Token</button>}
      <button className="btn iconbtn" onClick={onTheme} aria-label={`${THEME_NAME[theme] || 'Light'} theme: switch to ${THEME_NAME[NEXT[theme]] || 'warm'}`} title={`Theme: ${THEME_NAME[theme] || 'Light'}. Click for ${THEME_NAME[NEXT[theme]] || 'warm'}`}>
        {theme === 'dark' ? '☾' : theme === 'warm' ? '◐' : '☀'}
      </button>
    </header>
  )
}
