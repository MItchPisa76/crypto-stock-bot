import { Sparkline } from './Charts.jsx'
import { currencySign, money, pct, signedUsd, tone, usd } from '../format.js'

function Meter({ label, used, limit, hint }) {
  const ratio = limit > 0 ? Math.min(1, Math.max(0, used / limit)) : 0
  const level = ratio > 0.8 ? 'high' : ratio > 0.5 ? 'mid' : ''
  return (
    <div className="meter">
      <div className="meter__top">
        <span>{label}</span>
        <span>{limit > 0 ? `${pct(used * 100, 1)} of ${pct(limit * 100, 0)} allowed` : 'No limit set'}</span>
      </div>
      <div className="meter__track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} aria-valuetext={hint}>
        <div className={`meter__bar ${level ? `meter__bar--${level}` : ''}`} style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  )
}

export default function Summary({ status, onHistory }) {
  const start = status.startingEquity || 0
  const change = start ? ((status.equity - start) / start) * 100 : 0
  const risk = status.risk || {}
  const dayLoss = risk.dayStartEquity ? Math.max(0, (risk.dayStartEquity - status.equity) / risk.dayStartEquity) : 0
  const dd = risk.peakEquity ? Math.max(0, (risk.peakEquity - status.equity) / risk.peakEquity) : 0

  return (
    <section className="summary" aria-label="Account summary">
      <div>
        <div className="equity__label">
          Account value
          <span className="equity__cash" title="Money not in any position: what a new buy can use">
            Cash {status.wallets ? status.wallets.map((w) => `${money(w.cash)} ${currencySign(w.ccy)}`).join(' + ') : usd(status.cash)}{status.equity > 0 ? ` (${pct((status.cash / status.equity) * 100, 0)} of the account)` : ''}
          </span>
        </div>
        <div className="equity__value">{usd(status.equity)}</div>
        <div className={`equity__change ${tone(change)}`}>
          {signedUsd(status.equity - start)} ({pct(change, 2, true)}) since the bot started
        </div>
        <div className="stats">
          <div><div className="stat__label">Realized profit</div><div className={`stat__value ${tone(status.realizedPnl)}`}>{signedUsd(status.realizedPnl)}</div></div>
          <div><div className="stat__label">Fees paid</div><div className="stat__value" title="Commissions paid to the exchange on every buy and sell">{usd(status.feesPaid || 0)}</div></div>
          <div><div className="stat__label">Win rate</div><div className="stat__value">{status.totalTrades ? pct(status.winRatePct, 0) : '–'}</div></div>
          <div><div className="stat__label">Open positions</div><div className="stat__value">{status.openPositions} of {status.limits?.maxOpenPositions ?? '–'}</div></div>
        </div>
      </div>
      <div className="meters">
        {onHistory ? (
          <button type="button" className="spark--btn" onClick={onHistory} title="Open the full account value history">
            <Sparkline values={(status.equityHistory || []).map((p) => p.equity)} label="Account value over time" />
            <div className="spark__more">See full history</div>
          </button>
        ) : <Sparkline values={(status.equityHistory || []).map((p) => p.equity)} label="Account value over time" />}
        <Meter label="Today's loss" used={dayLoss} limit={status.limits?.maxDailyLossPct} hint="Share of the daily loss limit already used" />
        <Meter label="Drop from the peak" used={dd} limit={status.limits?.maxDrawdownPct} hint="Share of the drawdown limit already used" />
      </div>
    </section>
  )
}
