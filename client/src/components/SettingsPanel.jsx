import { useEffect, useRef, useState } from 'react'
import { currencySign, money, moneyIn, pct, signedUsd, splitId, usd, venueName } from '../format.js'
import { Dialog } from './Controls.jsx'
import PaperBuyAmount from './PaperBuyAmount.jsx'

const BEHAVIOR_CHOICES = [
  { value: 'auto', name: 'Trade automatically', desc: 'The bot places orders on its own as soon as a signal appears (real ones for assets switched to real money).' },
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
    : asset.risk.commission?.min ? `At least ${asset.risk.commission.min} per order, in the asset's currency` : 'No commission'
  if (!sell || !(sell.secPct > 0 || sell.tafPerShare > 0)) return base
  return `${base}. Sells also pay the SEC fee of ${pct(sell.secPct * 100, 5)} and the FINRA fee of ${sell.tafPerShare} $ per share (at most ${sell.tafMax} $), each rounded up to the cent.`
}

const RISK_ROWS = [
  { key: 'riskPerTradePct', name: 'Risk per trade', hint: 'Share of your account you can lose if the stop-loss is hit. It sets the position size.', step: 0.0005, fmt: (v) => pct(v * 100, 2) },
  { key: 'stopLossPct', name: 'Stop-loss distance', hint: 'Sell automatically when price falls this far below your entry.', step: 0.001, fmt: (v) => pct(v * 100, 1) },
  { key: 'stopAtrMult', name: 'Stop-loss from price swings', hint: 'Sets the stop-loss distance from how much the price usually moves per candle (the average true range over 14 candles): wider when prices swing more, closer when calm. Zero uses the fixed distance above. Real-money positions always use the fixed distance.', step: 0.5, fmt: (v) => (v ? `${v}x the usual move` : 'Off') },
  { key: 'takeProfitPct', name: 'Take-profit distance', hint: 'Sell automatically when price rises this far above your entry. Zero turns it off.', step: 0.001, fmt: (v) => (v ? pct(v * 100, 1) : 'Off') },
  { key: 'takeProfitRunPct', name: 'Let it run past the take-profit', hint: 'When the price reaches the take-profit, keep the position while it goes on rising and sell at the first drop of this size from the highest price since (never below the take-profit). Zero sells right at the take-profit. Real-money positions too: there the stop on the exchange is raised to the same level (at most every 30 seconds), so the profit stays protected if the bot stops.', step: 0.001, fmt: (v) => (v ? `Sell on a ${pct(v * 100, 1)} drop` : 'Off') },
  { key: 'trailingStopPct', name: 'Trailing stop', hint: 'Follows the highest price and sells if price drops this far from it. Zero turns it off.', step: 0.001, fmt: (v) => (v ? pct(v * 100, 1) : 'Off') },
  { key: 'maxPositionPct', name: 'Largest position', hint: 'Most of your account one position may use.', step: 0.01, fmt: (v) => pct(v * 100, 0) },
  { key: 'maxGroupExposurePct', name: 'Most in one market', hint: 'All open crypto positions together may use at most this share of your account, and the same for stocks and for forex. Coins tend to rise and fall together, so this limits how much one market move can cost. 100% turns it off.', step: 0.05, fmt: (v) => (v >= 1 ? 'Off' : pct(v * 100, 0)) },
  { key: 'maxOpenPositions', name: 'Open positions at once', hint: 'The bot will not open more than this many.', step: 1, fmt: (v) => String(v) },
  { key: 'maxDailyLossPct', name: 'Daily loss limit', hint: 'Blocks new buys for the rest of the day once your account is down this much. The day starts at midnight in your time zone.', step: 0.005, fmt: (v) => (v ? pct(v * 100, 1) : 'Off') },
  { key: 'maxDrawdownPct', name: 'Drawdown limit', hint: 'Blocks trading until you resume, once your account is this far below its peak. Resuming measures again from the account value at that moment.', step: 0.01, fmt: (v) => (v ? pct(v * 100, 0) : 'Off') },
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

/** Paper / real-money switch for the selected asset. */
function RealMoney({ status, symbol, onLive }) {
  const live = status.live
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  if (!live) return null
  const quote = symbol?.includes('/') ? symbol.split('/')[1] : 'USD'
  const pos = (status.positions || []).find((p) => p.symbol === status.symbol && p.live)
  const error = live.errors?.[status.symbol]
  const where = live.sandbox ? 'the exchange test account (no real money)' : 'real money'

  return (
    <div className="realmoney">
      <h3 className="group__title">Real money</h3>
      {live.on ? (
        <p className="realmoney__state" style={{ color: 'var(--loss)', margin: 0 }}>{symbol} trades with {where}.</p>
      ) : (
        <p className="realmoney__state" style={{ margin: 0 }}>{symbol} trades on paper.</p>
      )}
      {!live.on && live.blocked && <p className="group__hint" style={{ margin: 0 }}>{live.blocked}</p>}
      <ul>
        <li>Each buy spends at most {money(live.maxOrder, 0)} {currencySign(quote)}, even if the risk settings would size it larger.</li>
        <li>Right after a buy, a stop-loss order is placed on the exchange, so it works even when the bot is off. If it cannot be placed, the bot sells again.</li>
        <li>The take-profit and the trailing stop only work while the bot runs.</li>
        <li>At most {live.maxPositions} real {live.maxPositions === 1 ? 'position' : 'positions'} at once. New real buys stop for the day after {usd(live.maxDailyLoss, 0)} of losses (today: {signedUsd(live.todayRealized || 0)}).</li>
        <li>No leverage: real trades always use your own money only.</li>
      </ul>
      {error && <p className="form-error" role="alert" style={{ margin: 0 }}>Last real order failed: {error.message}</p>}
      <div>
        {live.on ? (
          <button className="btn btn--small" disabled={!!pos} title={pos ? 'Close the real position first' : ''} onClick={() => onLive(false)}>Back to paper</button>
        ) : (
          <button className="btn btn--small" style={{ borderColor: 'var(--loss)', color: 'var(--loss)' }} disabled={!!live.blocked} onClick={() => { setTyped(''); setConfirming(true) }}>Switch to real money</button>
        )}
      </div>

      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`Trade ${symbol} with ${live.sandbox ? 'the exchange test account' : 'real money'}?`}
        actions={
          <>
            <button className="btn" onClick={() => setConfirming(false)}>Cancel</button>
            <button
              className="btn btn--solid" style={{ background: 'var(--loss)', borderColor: 'var(--loss)' }}
              disabled={typed.trim().toUpperCase() !== symbol?.toUpperCase()}
              onClick={() => { setConfirming(false); onLive(true, status.symbol) }}
            >Use {live.sandbox ? 'test account' : 'real money'}</button>
          </>
        }
      >
        <p style={{ marginTop: 0 }}>
          {live.sandbox
            ? 'The bot will send real orders to the exchange test account. No real money moves.'
            : 'The bot will place real orders with your money on the exchange. Losses are real and cannot be undone.'}
          {' '}Each buy spends at most {money(live.maxOrder, 0)} {currencySign(quote)}{status.behavior === 'auto' ? ', and the bot trades automatically.' : status.behavior === 'approve' ? ', and every buy and sell still waits for your approval.' : ', but the bot only shows alerts until you change how it acts.'}
        </p>
        <label className="field" style={{ display: 'grid', gap: 6 }}>
          <span>Type {symbol} to confirm</span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={symbol} autoComplete="off" spellCheck="false" autoFocus />
        </label>
      </Dialog>
    </div>
  )
}

export const STRATEGY_CHOICES = [
  { value: 'crossover', name: 'Follow the trend', desc: 'Buys when the short average crosses above the long one and sells on the cross back. Does well in long trends, loses a little in sideways markets.' },
  { value: 'breakout', name: 'Breakout', desc: 'Buys when the price closes above its recent high and sells when it falls below its recent low. Catches big moves, but many breakouts fail.' },
  { value: 'dip', name: 'Buy dips', desc: 'In an uptrend, buys after a sharp short drop and sells on the bounce. Wins often with small gains, but a crash can hurt.' },
]

/** The strategy's plain name (the built-ins), or its id for a strategy added by another plugin. */
const strategyLabel = (name) => STRATEGY_CHOICES.find((c) => c.value === name)?.name || name

const LIMITED_BY = {
  risk: null,
  cap: 'the largest position setting is reached first',
  cash: 'there is not enough cash for more',
  group: 'the most-in-one-market limit is reached first',
  order: 'the amount per paper buy chosen above is reached first',
}

const MARKET = { crypto: 'Crypto', stock: 'Stock', forex: 'Forex', cfd: 'CFD' }

/** What the next paper buy of the shown asset would be, and why. */
function NextBuy({ sizing }) {
  if (!sizing) return null
  const sym = splitId(sizing.symbol).symbol
  const g = sizing.group
  const market = g && g.limit < 1
    ? ` ${MARKET[sizing.type] || sizing.type} positions use ${pct(g.used * 100, 0)} of the account now (limit ${pct(g.limit * 100, 0)}).`
    : ''
  if (!(sizing.qty > 0)) {
    const skip = { group: 'the most-in-one-market limit is already reached', cash: 'there is no cash left' }[sizing.limitedBy] || 'nothing is left to buy with'
    return <p className="sizing" role="note">A buy of {sym} now would be skipped: {skip}.{market}</p>
  }
  const why = LIMITED_BY[sizing.limitedBy]
  const stop = `${pct(sizing.stopPct * 100, 1)} below the buy price${sizing.stopSource === 'atr' ? ', set from the recent price swings' : ''}`
  return (
    <p className="sizing" role="note">
      A buy of {sym} now would be about {moneyIn(sizing.amount ?? sizing.value, sizing.symbol, 0)} ({pct(sizing.valuePct * 100, 0)} of the account{sizing.leverage > 1 ? `, at ${sizing.leverage}x` : ''}), with the stop {stop}.{' '}
      {why
        ? <>If the stop is hit you lose about <strong>{pct(sizing.riskPct * 100, 2)}</strong> of the account including fees, less than the {pct(sizing.intendedRiskPct * 100, 2)} risk per trade, because {why}.</>
        : <>If the stop is hit you lose about <strong>{pct(sizing.riskPct * 100, 2)}</strong> of the account, fees and slippage included.</>}
      {market}
    </p>
  )
}

function StrategyRows({ name, s }) {
  if (name === 'breakout') {
    return (
      <>
        <dt>Buy above</dt><dd>The highest close of the last {s.breakoutEntry ?? 20} candles</dd>
        <dt>Sell below</dt><dd>The lowest close of the last {s.breakoutExit ?? 10} candles</dd>
        <dt>Trend filter</dt><dd>{s.breakoutTrend ? `Only buy above the ${s.breakoutTrend}-candle trend` : 'Off'}</dd>
      </>
    )
  }
  if (name === 'dip') {
    return (
      <>
        <dt>Only buy in an uptrend</dt><dd>Price above the {s.dipTrend ?? 200}-candle trend</dd>
        <dt>Buy when</dt><dd>{s.dipRsiPeriod ?? 2}-candle RSI is {s.dipBuyBelow ?? 10} or lower</dd>
        <dt>Sell when</dt><dd>RSI reaches {s.dipSellAbove ?? 70}, or the price closes above its {s.dipExitPeriod ?? 5}-candle average</dd>
      </>
    )
  }
  if (name !== 'crossover') return null // a strategy from another plugin: its options are on the Strategies tab
  return (
    <>
      <dt>Averages</dt><dd>{(s.type || 'sma').toUpperCase()}, fast {s.fastPeriod} and slow {s.slowPeriod}</dd>
      <dt>Buy</dt><dd>{(s.entryWindow ?? 5) > 1 ? `While the fast average is above the slow one, up to ${s.entryWindow ?? 5} candles after it crossed` : 'Only on the candle where the fast average crosses above the slow one'}</dd>
      <dt>Skip weak crosses</dt><dd>{s.minGap > 0 ? `The averages must be at least ${s.minGap}x the usual candle move apart` : 'Off'}</dd>
      <dt>Trend filter</dt><dd>{s.trendPeriod ? `Only buy above the ${s.trendPeriod}-candle trend` : 'Off'}</dd>
      <dt>Skip buys when RSI is above</dt><dd>{s.rsiBuyMax < 100 ? s.rsiBuyMax : 'Off'}</dd>
      <dt>Sell when RSI reaches</dt><dd>{s.rsiExit > 0 ? s.rsiExit : 'Off'}</dd>
      <dt>Sell when the fast average is below the slow one</dt><dd>{s.exitOnCross ? 'Yes' : 'No, only stops and targets'}</dd>
    </>
  )
}

export default function SettingsPanel({ status, config, asset, busy, onToast, onBehavior, onLeverage, onRisk, onBuyAmount, onLive, onStrategies, onPlugins }) {
  const overrides = status.riskOverrides || {}
  const defaults = config?.riskDefaults || {}
  const limits = status.riskLimits || {}
  const ceiling = status.leverageCeiling || 1
  const strat = asset?.strategy
  const stratName = status.strategy?.name || strat?.name || 'crossover'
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
            <p className="group__hint">
              {strategyLabel(stratName)}, on {venueName(venue)} {status.timeframe || asset.timeframe} candles (change the size above the chart).
              Choose the strategy and its options for {symbol} under the chart.{onStrategies && <> The defaults for every asset are on the <button type="button" className="linkbtn" onClick={onStrategies}>Strategies tab</button>.</>}
            </p>
            <dl className="params">
              <StrategyRows name={stratName} s={strat} />
              <dt>Trading fee</dt><dd>{feeText(asset)}</dd>
              <dt>Spread</dt><dd>{asset.risk.spreadPct > 0 ? `${pct(asset.risk.spreadPct * 100, 3)} now, half on each buy and sell` : asset.feeSource === 'spread' ? 'Is the fee above' : 'Not known now'}</dd>
              <dt>Price slippage</dt><dd>{pct((asset.risk.slippagePct || 0) * 100, 3)} per fill</dd>
              <dt>Wait after closing</dt><dd>{strat.cooldownCandles ? `${strat.cooldownCandles} candles` : 'No wait'}</dd>
            </dl>
          </>
        )}
      </div>

      <div className="group">
        {asset && onLive && <RealMoney status={status} symbol={symbol} onLive={onLive} />}
        <PaperBuyAmount value={status.paperBuyAmount} standard={status.live?.maxOrder} currencyOff={status.currencyOff} onChange={onBuyAmount} />
        <NextBuy sizing={status.sizing} />
        <h3 className="group__title">Risk limits</h3>
        <p className="group__hint">Changes apply to new positions and take effect right away. They override your config file until you reset them.</p>
        {status.risk?.timezone && <p className="group__hint">Your time zone: {status.risk.timezone}. Set TIMEZONE in your .env file to change it.</p>}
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
        {onPlugins && (
          <p className="group__hint">
            Alerts, the daily summary, the market close and the paper account reset are plugins: their settings are on the{' '}
            <button type="button" className="linklike" onClick={onPlugins}>Plugins tab</button>.
          </p>
        )}
      </div>
    </div>
  )
}
