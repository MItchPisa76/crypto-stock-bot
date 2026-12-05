import { useEffect, useRef, useState } from 'react'
import { pct, splitId, venueName } from '../format.js'

const BEHAVIOR_CHOICES = [
  { value: 'auto', name: 'Trade automatically', desc: 'The bot places paper orders on its own as soon as a signal appears.' },
  { value: 'approve', name: 'Ask me first', desc: 'Each buy or sell waits for your approval. Stops and targets still close positions without asking.' },
  { value: 'signals', name: 'Alerts only', desc: 'The bot never trades. You only see the signals.' },
]

const FEE_SOURCES = {
  override: 'your setting',
  config: 'your setting',
  exchange: 'reported by the exchange',
  spread: 'half the live spread, no commission',
  table: 'typical rate for this exchange',
  default: 'default rate',
}

function feeText(asset) {
  const fee = asset.risk.feePct || 0
  const sell = asset.risk.sellFees
  const base = fee > 0
    ? `${pct(fee * 100, 3)} per buy and per sell (${FEE_SOURCES[asset.feeSource] || asset.feeSource})`
    : 'No commission'
  if (!sell || !(sell.secPct > 0 || sell.tafPerShare > 0)) return base
  return `${base}. Sells also pay the SEC fee of ${pct(sell.secPct * 100, 5)} and the FINRA fee of $${sell.tafPerShare} per share (at most $${sell.tafMax}), each rounded up to the cent.`
}

const RISK_ROWS = [
  { key: 'riskPerTradePct', name: 'Risk per trade', hint: 'Share of your account you can lose if the stop-loss is hit. It sets the position size.', step: 0.0005, fmt: (v) => pct(v * 100, 2) },
  { key: 'stopLossPct', name: 'Stop-loss distance', hint: 'Sell automatically when price falls this far below your entry.', step: 0.001, fmt: (v) => pct(v * 100, 1) },
  { key: 'takeProfitPct', name: 'Take-profit distance', hint: 'Sell automatically when price rises this far above your entry. Zero turns it off.', step: 0.001, fmt: (v) => (v ? pct(v * 100, 1) : 'Off') },
  { key: 'trailingStopPct', name: 'Trailing stop', hint: 'Follows the highest price and sells if price drops this far from it. Zero turns it off.', step: 0.001, fmt: (v) => (v ? pct(v * 100, 1) : 'Off') },
  { key: 'maxPositionPct', name: 'Largest position', hint: 'Most of your account one position may use.', step: 0.01, fmt: (v) => pct(v * 100, 0) },
  { key: 'maxOpenPositions', name: 'Open positions at once', hint: 'The bot will not open more than this many.', step: 1, fmt: (v) => String(v) },
  { key: 'maxDailyLossPct', name: 'Daily loss limit', hint: 'Blocks new buys for the rest of the day once your account is down this much.', step: 0.005, fmt: (v) => (v ? pct(v * 100, 1) : 'Off') },
  { key: 'maxDrawdownPct', name: 'Drawdown limit', hint: 'Blocks trading until you resume, once your account is this far below its peak.', step: 0.01, fmt: (v) => (v ? pct(v * 100, 0) : 'Off') },
]

function Slider({ row, value, defaultValue, limits, overridden, onCommit, onReset }) {
  const [local, setLocal] = useState(value)
  const timer = useRef(null)
  useEffect(() => setLocal(value), [value])
  const [min, max] = limits || [0, 1]
  return (
    <div className="slider">
      <div className="slider__top">
        <label className="slider__name" htmlFor={`r-${row.key}`}>{row.name}</label>
        <span className="slider__value">{row.fmt(local)}</span>
      </div>
      <input
        id={`r-${row.key}`}
        type="range"
        min={min}
        max={max}
        step={row.step}
        value={local}
        aria-describedby={`h-${row.key}`}
        onChange={(e) => {
          const v = Number(e.target.value)
          setLocal(v)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => onCommit(row.key, v), 350)
        }}
      />
      <div className="slider__hint" id={`h-${row.key}`}>{row.hint}</div>
      <div className="slider__foot">
        <span>Default {row.fmt(defaultValue)}</span>
        {overridden && <button className="btn btn--small btn--quiet" onClick={() => onReset(row.key)}>Reset to default</button>}
      </div>
    </div>
  )
}

export default function SettingsPanel({ status, config, asset, onBehavior, onLeverage, onRisk }) {
  const overrides = status.riskOverrides || {}
  const defaults = config?.riskDefaults || {}
  const limits = status.riskLimits || {}
  const ceiling = status.leverageCeiling || 1
  const strat = asset?.strategy
  const { venue, symbol } = asset ? splitId(asset.id) : {}

  return (
    <div className="settings">
      <div className="group">
        <h3 className="group__title">How the bot acts</h3>
        <div className="choice" role="radiogroup" aria-label="How the bot acts">
          {BEHAVIOR_CHOICES.map((c) => (
            <label key={c.value}>
              <input type="radio" name="behavior" checked={status.behavior === c.value} onChange={() => onBehavior(c.value)} />
              <span className="choice__name">{c.name}</span>
              <span className="choice__desc">{c.desc}</span>
            </label>
          ))}
        </div>

        <h3 className="group__title">Leverage</h3>
        <p className="group__hint">
          {ceiling > 1
            ? `Multiplies both gains and losses. A position is closed by the exchange if price falls roughly 1 divided by the leverage. The highest you can pick is ${ceiling}x. Stocks always use 1x.`
            : 'Leverage is capped at 1x in this setup.'}
        </p>
        {ceiling > 1 && (
          <input
            type="range" min={1} max={ceiling} step={1} value={status.leverage}
            aria-label="Leverage" onChange={(e) => onLeverage(Number(e.target.value))}
            style={{ accentColor: 'var(--ink)' }}
          />
        )}
        <div className="slider__value">{status.leverage}x</div>

        {asset && (
          <>
            <h3 className="group__title">{symbol} strategy</h3>
            <p className="group__hint">{venueName(venue)}, {asset.timeframe} candles (change the size above the chart). Change the rest in bot.config.json or your .env file, then restart.</p>
            <dl className="params">
              <dt>Averages</dt><dd>{strat.type.toUpperCase()}, fast {strat.fastPeriod} and slow {strat.slowPeriod}</dd>
              <dt>Trend filter</dt><dd>{strat.trendPeriod ? `Only buy above the ${strat.trendPeriod}-candle trend` : 'Off'}</dd>
              <dt>Skip buys when RSI is above</dt><dd>{strat.rsiBuyMax < 100 ? strat.rsiBuyMax : 'Off'}</dd>
              <dt>Sell when RSI reaches</dt><dd>{strat.rsiExit > 0 ? strat.rsiExit : 'Off'}</dd>
              <dt>Sell on the bearish cross</dt><dd>{strat.exitOnCross ? 'Yes' : 'No, only stops and targets'}</dd>
              <dt>Trading fee</dt><dd>{feeText(asset)}</dd>
              <dt>Price slippage</dt><dd>{pct((asset.risk.slippagePct || 0) * 100, 3)} per fill</dd>
              <dt>Wait after closing</dt><dd>{strat.cooldownCandles ? `${strat.cooldownCandles} candles` : 'No wait'}</dd>
            </dl>
          </>
        )}
      </div>

      <div className="group">
        <h3 className="group__title">Risk limits</h3>
        <p className="group__hint">Changes apply to new positions and take effect right away. They override your config file until you reset them.</p>
        {RISK_ROWS.map((row) => {
          const def = defaults[row.key]
          if (def === undefined) return null
          const val = overrides[row.key] ?? def
          return (
            <Slider
              key={row.key}
              row={row}
              value={val}
              defaultValue={def}
              limits={limits[row.key]}
              overridden={overrides[row.key] !== undefined}
              onCommit={(k, v) => onRisk({ [k]: v })}
              onReset={(k) => onRisk({ [k]: null })}
            />
          )
        })}
      </div>
    </div>
  )
}
