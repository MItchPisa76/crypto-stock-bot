import { useEffect, useRef, useState } from 'react'
import { currencySign, dateTime, money, pct, signedUsd, splitId, usd, venueName } from '../format.js'
import { Dialog } from './Controls.jsx'
import MarketClose from './MarketClose.jsx'
import PaperReset from './PaperReset.jsx'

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
    : 'No commission'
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

const LIMITED_BY = {
  risk: null,
  cap: 'the largest position setting is reached first',
  cash: 'there is not enough cash for more',
  group: 'the most-in-one-market limit is reached first',
}

const MARKET = { crypto: 'Crypto', stock: 'Stock', forex: 'Forex' }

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
      A buy of {sym} now would be about {usd(sizing.value, 0)} ({pct(sizing.valuePct * 100, 0)} of the account{sizing.leverage > 1 ? `, at ${sizing.leverage}x` : ''}), with the stop {stop}.{' '}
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

const EMAIL_CHOICES = [
  { value: 'trade', name: 'Buys and sells', desc: 'Every position opened or closed, including stop-loss, take-profit and trailing stop.' },
  { value: 'approval', name: 'Orders waiting for you', desc: 'In "Ask first" mode, when a buy or sell needs your approval.' },
  { value: 'signal', name: 'Signals', desc: 'In "Alerts only" mode, when the strategy would buy or sell.' },
]

function AlertEvents({ name, prefs, busy, onChange }) {
  const toggle = (ev) => onChange({ events: prefs.events.includes(ev) ? prefs.events.filter((e) => e !== ev) : [...prefs.events, ev] })
  return (
    <div className={`choice ${prefs.on ? '' : 'choice--off'}`} role="group" aria-label={`${name}: send me`}>
      {EMAIL_CHOICES.map((c) => (
        <label key={c.value}>
          <input type="checkbox" disabled={busy || !prefs.on} checked={prefs.events.includes(c.value)} onChange={() => toggle(c.value)} />
          <span className="choice__name">{c.name}</span>
          <span className="choice__desc">{c.desc}</span>
        </label>
      ))}
    </div>
  )
}

function AlertFooter({ prefs, what, grouping }) {
  return (
    <>
      <p className="group__hint">
        {grouping} at most {prefs.maxPerHour} {what} an hour.
        {prefs.lastSentAt ? ` Last one sent ${dateTime(prefs.lastSentAt)}.` : ''}
      </p>
      {prefs.lastError && <p className="loss" role="alert" style={{ fontSize: 13, margin: '0 0 8px' }}>The last one failed: {prefs.lastError.message}</p>}
    </>
  )
}

const MOVE_CHOICES = [
  { value: 'gainLoss', name: 'Losing or winning (recommended)', hint: (l, g) => `A red message when a position falls below −${l}%, a green one when it rises above +${g}%.` },
  { value: 'recover', name: 'Losing, then back', hint: (l) => `A red message when a position falls below −${l}%, a green one when it climbs back above −${l}%.` },
  { value: 'account', name: 'Whole account today', hint: (l, g) => `A red message when the account is down more than ${l}% since the start of the day, a green one when it is up more than ${g}%. The button closes every position, after you confirm.` },
]
const pctText = (v) => String(Number((v * 100).toFixed(3)))

function PctInput({ id, label, value, busy, onSave }) {
  const [text, setText] = useState(pctText(value))
  useEffect(() => { setText(pctText(value)) }, [value])
  const save = () => {
    const n = Number(String(text).replace(',', '.'))
    if (!Number.isFinite(n) || n < 0.01 || n > 50) { setText(pctText(value)); return }
    if (Math.abs(n / 100 - value) > 1e-9) onSave(n / 100)
  }
  return (
    <label htmlFor={id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
      <span>{label}</span>
      <input id={id} type="number" step="0.05" min="0.01" max="50" value={text} disabled={busy} style={{ width: 72 }}
        onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      <span>%</span>
    </label>
  )
}

function ProfitAlerts({ moves, busy, onTelegram }) {
  const set = (patch) => onTelegram({ moves: patch })
  const choice = MOVE_CHOICES.find(c => c.value === moves.mode) || MOVE_CHOICES[0]
  const l = pctText(moves.lossPct); const g = pctText(moves.gainPct)
  return (
    <div style={{ margin: '4px 0 12px' }}>
      <label className="check">
        <input type="checkbox" checked={moves.on} disabled={busy} onChange={(e) => set({ on: e.target.checked })} />
        <span>Profit alerts with a Close button</span>
      </label>
      {moves.on && (
        <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', margin: '6px 0' }}>
            <label htmlFor="moves-mode" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <span>Alert when</span>
              <select id="moves-mode" value={moves.mode} disabled={busy} onChange={(e) => set({ mode: e.target.value })}>
                {MOVE_CHOICES.map(c => <option key={c.value} value={c.value}>{c.name}</option>)}
              </select>
            </label>
            <PctInput id="moves-loss" label="Red below −" value={moves.lossPct} busy={busy} onSave={(v) => set({ lossPct: v })} />
            {moves.mode !== 'recover' && <PctInput id="moves-gain" label="Green above +" value={moves.gainPct} busy={busy} onSave={(v) => set({ gainPct: v })} />}
          </div>
          <p className="group__hint">
            {choice.hint(l, g)} Each message comes once when the line is crossed, before fees, and has a button that closes {moves.mode === 'account' ? 'everything' : 'that position'} (real-money positions too).
            {moves.active ? '' : ' Turn on the Telegram messages above to receive them.'}
            {moves.last ? ` Last one ${dateTime(moves.last.at)}.` : ''}
          </p>
        </>
      )}
    </div>
  )
}

function TelegramAlerts({ telegram, busy, onTelegram, onTelegramConnect, onTelegramTest }) {
  if (!telegram) return null
  if (!telegram.hasToken) {
    return (
      <>
        <h3 className="group__title">Telegram alerts</h3>
        <p className="group__hint">
          Get the same alerts as messages in Telegram. In Telegram, open @BotFather, send /newbot and follow the steps.
          Add the token it gives you to your .env file and restart, then come back here to connect.
        </p>
        <pre className="snippet">{'TELEGRAM_BOT_TOKEN=123456789:AAH...'}</pre>
      </>
    )
  }
  if (!telegram.configured) {
    return (
      <>
        <h3 className="group__title">Telegram alerts</h3>
        <p className="group__hint">Almost done. Open your bot in Telegram and send it any message (for example /start). Then press Connect.</p>
        <button className="btn btn--small btn--solid" disabled={busy} onClick={onTelegramConnect}>Connect</button>
        {telegram.lastError && <p className="loss" role="alert" style={{ fontSize: 13, margin: '8px 0 0' }}>{telegram.lastError.message}</p>}
      </>
    )
  }
  return (
    <>
      <h3 className="group__title">Telegram alerts</h3>
      <label className="check">
        <input type="checkbox" checked={telegram.on} disabled={busy} onChange={(e) => onTelegram({ on: e.target.checked })} />
        <span>Message me in Telegram <span style={{ color: 'var(--ink-2)' }}>(chat {telegram.chatId})</span></span>
      </label>
      <AlertEvents name="Telegram" prefs={telegram} busy={busy} onChange={onTelegram} />
      <AlertFooter prefs={telegram} what="messages" grouping="Alerts a few seconds apart arrive in one message," />
      {telegram.moves && <ProfitAlerts moves={telegram.moves} busy={busy} onTelegram={onTelegram} />}
      {telegram.commands?.enabled && (
        <p className="group__hint">
          You can also control the bot from this chat: /list shows every asset, then /info BTC, /stop BTC, /stop_all, /mode and /settings. Send /help for the list.
          Messages from other chats are ignored.
        </p>
      )}
      {telegram.commands?.lastError && <p className="loss" role="alert" style={{ fontSize: 13, margin: '0 0 8px' }}>Commands are not working right now: {telegram.commands.lastError.message}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn--small" disabled={busy} onClick={onTelegramTest}>Send a test message</button>
        {!telegram.chatFromEnv && <button className="btn btn--small btn--quiet" disabled={busy} onClick={() => onTelegram({ chatId: null })}>Disconnect this chat</button>}
      </div>
    </>
  )
}

function DailySummary({ daily, busy, onDaily, onDailyChannel, onDailyPreview, onDailySend }) {
  const [time, setTime] = useState(daily?.time || '23:55')
  const [preview, setPreview] = useState(null)
  useEffect(() => { if (daily?.time) setTime(daily.time) }, [daily?.time])
  if (!daily) return null
  const ch = daily.channels || {}
  const any = Object.values(ch).some((c) => c.configured)
  const row = (key, name) => {
    const c = ch[key] || {}
    return (
      <label className="check" key={key}>
        <input type="checkbox" disabled={busy || !c.configured || !c.on} checked={!!c.daily && c.configured && c.on} onChange={(e) => onDailyChannel(key, e.target.checked)} />
        <span>{name}{!c.configured ? <span style={{ color: 'var(--ink-2)' }}> (set it up above first)</span> : !c.on ? <span style={{ color: 'var(--ink-2)' }}> (switched off above)</span> : ''}</span>
      </label>
    )
  }
  return (
    <>
      <h3 className="group__title">Daily summary</h3>
      <p className="group__hint">
        One message at the end of each day: the account value and the day's change, today's trades with the best and worst, and the open positions.
        {any ? '' : ' Set up email or Telegram above to receive it.'}
      </p>
      {ch.email && row('email', 'By email')}
      {ch.telegram && row('telegram', 'In Telegram')}
      <div className="daily__time">
        <label htmlFor="daily-time">Send at</label>
        <input
          id="daily-time" type="time" value={time} disabled={busy}
          onChange={(e) => setTime(e.target.value)}
          onBlur={() => time && time !== daily.time && onDaily({ time })}
        />
        <span className="group__hint" style={{ margin: 0 }}>{daily.tz} time{daily.lastDay ? `. Last sent for ${daily.lastDay}` : ''}</span>
      </div>
      {daily.lastError && <p className="loss" role="alert" style={{ fontSize: 13, margin: '0 0 8px' }}>The last summary failed: {daily.lastError.message}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn--small" disabled={busy} onClick={async () => setPreview(preview ? null : await onDailyPreview())}>{preview ? 'Hide preview' : 'Preview today'}</button>
        <button className="btn btn--small" disabled={busy || !any} onClick={onDailySend}>Send now</button>
      </div>
      {preview && <pre className="snippet" style={{ marginTop: 10 }}>{preview}</pre>}
    </>
  )
}

function EmailAlerts({ email, busy, onEmail, onTestEmail }) {
  if (!email) return null
  if (!email.configured) {
    return (
      <>
        <h3 className="group__title">Email alerts</h3>
        <p className="group__hint">
          Get an email when the bot buys or sells, or needs your approval. Not set up yet: add these lines to your .env file and restart.
          For Gmail, the password is an app password (Google account, Security, 2-Step Verification, App passwords), not your normal one.
        </p>
        <pre className="snippet">{'SMTP_USER=you@gmail.com\nSMTP_PASS=abcd efgh ijkl mnop\nEMAIL_TO=you@gmail.com'}</pre>
      </>
    )
  }
  return (
    <>
      <h3 className="group__title">Email alerts</h3>
      <label className="check">
        <input type="checkbox" checked={email.on} disabled={busy} onChange={(e) => onEmail({ on: e.target.checked })} />
        <span>Email me at <strong>{email.to}</strong></span>
      </label>
      <AlertEvents name="Email" prefs={email} busy={busy} onChange={onEmail} />
      <AlertFooter prefs={email} what="emails" grouping="Alerts a few seconds apart arrive in one email," />
      <button className="btn btn--small" disabled={busy} onClick={onTestEmail}>Send a test email</button>
    </>
  )
}

export default function SettingsPanel({ status, config, asset, busy, onToast, onBehavior, onLeverage, onRisk, onLive, onStrategy, onEmail, onTestEmail, onTelegram, onTelegramConnect, onTelegramTest, onDaily, onDailyChannel, onDailyPreview, onDailySend }) {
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
            <p className="group__hint">Applies to {symbol} only. An open position stays and is closed by the new strategy's rules or its stops. Compare them on past prices in the Backtest results tab.</p>
            {onStrategy && (
              <div className="choice" role="radiogroup" aria-label={`${symbol} strategy`}>
                {STRATEGY_CHOICES.map((c) => (
                  <label key={c.value}>
                    <input type="radio" name="strategy" disabled={busy} checked={stratName === c.value} onChange={() => onStrategy(c.value)} />
                    <span className="choice__name">{c.name}</span>
                    <span className="choice__desc">{c.desc}</span>
                  </label>
                ))}
              </div>
            )}
            <p className="group__hint">{venueName(venue)}, {status.timeframe || asset.timeframe} candles (change the size above the chart). Change the numbers below in bot.config.json or your .env file, then restart.</p>
            <dl className="params">
              <StrategyRows name={stratName} s={strat} />
              <dt>Trading fee</dt><dd>{feeText(asset)}</dd>
              <dt>Price slippage</dt><dd>{pct((asset.risk.slippagePct || 0) * 100, 3)} per fill</dd>
              <dt>Wait after closing</dt><dd>{strat.cooldownCandles ? `${strat.cooldownCandles} candles` : 'No wait'}</dd>
            </dl>
          </>
        )}
      </div>

      <div className="group">
        {asset && onLive && <RealMoney status={status} symbol={symbol} onLive={onLive} />}
        <h3 className="group__title">Risk limits</h3>
        <p className="group__hint">Changes apply to new positions and take effect right away. They override your config file until you reset them.</p>
        <NextBuy sizing={status.sizing} />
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
        <MarketClose busy={busy} onToast={onToast} />
        {onEmail && <EmailAlerts email={status.email} busy={busy} onEmail={onEmail} onTestEmail={onTestEmail} />}
        {onTelegram && <TelegramAlerts telegram={status.telegram} busy={busy} onTelegram={onTelegram} onTelegramConnect={onTelegramConnect} onTelegramTest={onTelegramTest} />}
        {onDaily && <DailySummary daily={status.daily} busy={busy} onDaily={onDaily} onDailyChannel={onDailyChannel} onDailyPreview={onDailyPreview} onDailySend={onDailySend} />}
        <PaperReset status={status} busy={busy} onToast={onToast} />
      </div>
    </div>
  )
}
