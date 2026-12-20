/**
 * The Orbit plugin's Settings dialog on the Plugins tab: how to read the view, and its Lightning, Trail and Speed
 * choices (saved in this browser, usePrefs.js). The view itself only keeps Pause.
 */
import { AVERAGES, DEFAULT_SPEED_MODE, REFRESH_STEPS, LIGHTNING_DEFAULTS, SPEED_DEFAULTS, SPEED_LIMITS, TRAIL_MAX, candleTurn, trailMs, turnMsFor, refreshTurn } from './orbit.js'
import { useOrbitPrefs } from './usePrefs.js'

const turnText = (s) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`)

/** Speed: by default one step per refresh, REFRESH_STEPS per turn (the top bar's Refresh choice); or one candle (the longest candle size on the orbit); or a custom speed. */
function SpeedPanel({ prefs, onChange, mode, onMode, candle, refreshMs }) {
  const byCandles = mode === 'candles' && candle
  const byRefresh = mode === 'refresh' && refreshMs
  const refreshText = turnText(Math.round(refreshMs / 100) / 10)
  return (
    <details className="orbit__custom" open>
      <summary>Speed: {byCandles ? `one turn per ${candle.timeframe} candle` : byRefresh ? `one step per refresh (${refreshText}), ${REFRESH_STEPS} steps per turn` : `one turn in ${turnText(prefs.turnSeconds)}`}</summary>
      <div className="orbit__customgrid">
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input type="radio" name="orbit-speed" checked={mode === 'refresh'} onChange={() => onMode('refresh')} />
          Match the refresh: one step at each price update (a closed market: every one and a half refreshes){refreshMs ? ` (every ${refreshText}, the Refresh choice in the top bar)` : ''}, {REFRESH_STEPS} steps per turn{refreshMs ? ` (one turn in ${turnText(Math.round(refreshMs * REFRESH_STEPS / 1000))})` : ''}
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input type="radio" name="orbit-speed" checked={mode === 'candles'} onChange={() => onMode('candles')} />
          Match the candles: one turn lasts one candle{candle ? ` (${candle.timeframe}, the longest candle size here)` : ' (no candle size known yet)'}
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input type="radio" name="orbit-speed" checked={mode === 'custom'} onChange={() => onMode('custom')} />
          Custom speed
        </label>
        {mode === 'custom' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>Slower
            <input type="range" min={-SPEED_LIMITS[1]} max={-SPEED_LIMITS[0]} step="15" value={-prefs.turnSeconds} onChange={(e) => onChange({ turnSeconds: -Number(e.target.value) })} aria-label="Speed of the orbit (seconds per turn)" style={{ accentColor: 'var(--ink)' }} />
            Faster
            <span>one turn in {turnText(prefs.turnSeconds)}</span>
          </label>
        )}
        <div><button type="button" className="btn btn--small btn--quiet" onClick={() => { onMode(DEFAULT_SPEED_MODE); onChange(SPEED_DEFAULTS) }}>Back to default</button></div>
      </div>
    </details>
  )
}

/** Fast / slow average: the strategy's two lines of each asset drawn as their own fading tails (no dot). */
function AveragesPanel({ prefs, onChange }) {
  const on = AVERAGES.filter(([k]) => prefs[k]).map(([, label]) => label.toLowerCase())
  return (
    <details className="orbit__custom" open>
      <summary>Average orbits: {on.length ? on.join(' and ') : 'off'}</summary>
      <div className="orbit__customgrid">
        {AVERAGES.map(([key, label]) => (
          <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={prefs[key]} onChange={(e) => onChange({ ...prefs, [key]: e.target.checked })} />
            <i className={`orbit__swatch orbit__swatch--${key}`} aria-hidden="true" />{label}
          </label>
        ))}
        <p className="group__hint" style={{ margin: 0 }}>Each asset's {AVERAGES.map(([, l]) => l.toLowerCase()).join(' and ')} of its strategy (the two lines of the line chart) drawn as their own fading tails, on the same scale as its price: the head of the tail is the value now, the rest its past over the same time as the price tail. When the price planet is outside a line, the price is above that average. Also switchable above the orbit.</p>
      </div>
    </details>
  )
}

function TrailPanel({ prefs, onChange, turnMs }) {
  return (
    <details className="orbit__custom" open>
      <summary>Tail of the assets you watch: {prefs.length ? `${prefs.length}°` : 'off'}</summary>
      <div className="orbit__customgrid">
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>Length
          <input type="range" min="0" max={TRAIL_MAX} step="15" value={prefs.length} onChange={(e) => onChange({ length: Number(e.target.value) })} aria-label="Trail length in degrees of the orbit" />
          <span>{prefs.length ? `${prefs.length}° of the orbit (${Math.round(trailMs(prefs.length, turnMs) / 1000)} s)` : 'Off'}</span>
        </label>
        <span className="group__hint" style={{ margin: 0 }}>Used in the Orbit under an asset; the Portfolio view shows tails on open positions only.</span>
        <div><button type="button" className="btn btn--small btn--quiet" onClick={() => onChange({ length: 90 })}>Back to default</button></div>
        <p className="group__hint" style={{ margin: 0 }}>An open position's tail always covers its whole life, from when it opened (squeezed into most of a turn when longer). In the Open a position form the tail starts when the form opens.</p>
      </div>
    </details>
  )
}

/** "Lightning" panel: your own colors, shape, size and duration, saved in this browser. */
function LightningPanel({ prefs, onChange }) {
  const set = (patch) => onChange({ ...prefs, ...patch })
  const row = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }
  return (
    <details className="orbit__custom" open>
      <summary>Lightning: {prefs.on ? 'on' : 'off'}</summary>
      <div className="orbit__customgrid">
        <label className="check"><input type="checkbox" checked={prefs.on} onChange={(e) => set({ on: e.target.checked })} /> Show a lightning at each refresh</label>
        <label style={row}>Shape
          <select value={prefs.style} onChange={(e) => set({ style: e.target.value })}>
            <option value="both">Bolt and ring</option>
            <option value="bolt">Bolt only</option>
            <option value="ring">Ring only</option>
          </select>
        </label>
        <label style={row}>On
          <select value={prefs.which} onChange={(e) => set({ which: e.target.value })}>
            <option value="all">Every asset</option>
            <option value="open">Open positions only</option>
          </select>
        </label>
        <label style={row}>Price up <input type="color" value={prefs.up} onChange={(e) => set({ up: e.target.value })} aria-label="Color when the price goes up" /></label>
        <label style={row}>Price down <input type="color" value={prefs.down} onChange={(e) => set({ down: e.target.value })} aria-label="Color when the price goes down" /></label>
        <label style={row}>Size
          <input type="range" min="0.5" max="2" step="0.1" value={prefs.size} onChange={(e) => set({ size: Number(e.target.value) })} />
          <span>{Math.round(prefs.size * 100)}%</span>
        </label>
        <label style={row}>Lasts
          <input type="range" min="200" max="3000" step="100" value={prefs.duration} onChange={(e) => set({ duration: Number(e.target.value) })} />
          <span>{(prefs.duration / 1000).toFixed(1)} s</span>
        </label>
        <div><button type="button" className="btn btn--small btn--quiet" onClick={() => onChange(LIGHTNING_DEFAULTS)}>Back to default</button></div>
      </div>
    </details>
  )
}
export default function OrbitSettings({ status }) {
  const p = useOrbitPrefs()
  const symbols = status?.symbols || []
  const candle = candleTurn(symbols, new Set((status?.positions || []).map((x) => x.symbol)))
  const refreshMs = refreshTurn(status?.refreshSeconds)
  const turnMs = turnMsFor(p.mode, { candle, refreshMs, turnSeconds: p.speed.turnSeconds })
  return (
    <div className="orbit__settings">
      <div className="orbit__panels">
        <LightningPanel prefs={p.lightning} onChange={p.setLightning} />
        <AveragesPanel prefs={p.averages} onChange={p.setAverages} />
        <TrailPanel prefs={p.trail} turnMs={turnMs} onChange={p.setTrail} />
        <SpeedPanel prefs={p.speed} onChange={p.setSpeed} mode={p.mode} onMode={p.setMode} candle={candle} refreshMs={refreshMs} />
      </div>
      <h3 className="group__title">How to read it</h3>
      <p className="group__hint">
        Four rings: from the inside, the stop-loss the bot really uses now (red; a trailing stop follows the price up), the buy price (the middle ring), Fees covered (amber: the gain pays the buy and sell fees) and the take-profit (green, outside). Each position sits between the two rings around its price, in proportion. The amber ring bends to each position: far out when its fees are big, right next to the buy ring when it pays almost none (like oil at 0%). When a stop has climbed above the buy price, a short red mark on the position's line shows where it sits. With no open position only the middle ring is drawn.
      </p>
      <p className="group__hint">
        The positions share the circle at equal distances and all turn together: one small step at each refresh (the Refresh choice in the top bar), 60 steps per turn, unless you pick one candle or a custom speed below. An amber (orange) planet is in profit, but the gain does not cover the fees yet. A bigger planet has a longer estimated time to its take-profit or stop-loss.
      </p>
      <p className="group__hint">
        Each body leaves a tail of its past prices, placed on the same rings and turning with it: an open position's from when it opened, an asset you only watch (in the Orbit under an asset; the Portfolio view shows tails on open positions only) for the tail angle above (above its gray dot = it was higher then, inside = lower). Point at a planet for its time to the target or stop, its highest and lowest price since the buy and its trend (only its tail stays visible meanwhile); click it for all its properties. Click a gray asset to open a new position. Assets you only watch are gray and start on the middle ring at their price when the view was shown: outside = higher now, inside = lower. A short (sold first) is drawn the same way: it moves out towards its take-profit when the price falls and in towards its stop when the price rises.
      </p>
    </div>
  )
}
