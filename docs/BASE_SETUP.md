# Base setup (strategies × assets)

Built from real backtests on this bot (fees + slippage, next-bar fills).  
**File:** `bot.config.base-setup.json` — copy to `bot.config.json` or merge the `overrides` you need.

```bash
cp bot.config.base-setup.json bot.config.json
```

## Ranked findings (tested window)

| Priority | Asset | TF | Strategy | Why |
|----------|--------|-----|----------|-----|
| 1 | ETH/* (EUR or USDT) | 1h | **regime-momentum** | Only active strategy that stayed positive on Bitstamp ETH/EUR 1h (1y +2y) with small DD |
| 2 | ETH/* | 15m | **regime-momentum** | Best active; buy&hold still competitive |
| 3 | BTC/* | 1h | **hold** | Active rules underperformed; Regime least damaging if you must trade |
| 4 | SOL/USDT | 1h | **regime-momentum** (stricter ER) | Same idea as ETH, higher chop filter / wider risk |
| — | ETH daily / 4h | — | **hold** (or sparse squeeze/crossover) | Regime often 0 trades; do not force |

**Avoid as default on these periods:** plain crossover, breakout, buy-dips, bias-window, squeeze on 15m–1h ETH — typically large losses after costs.

## Default strategy base (when that strategy is selected)

These are the selective defaults written into the top-level `strategy` block so *any* asset that switches to that strategy starts safer than stock plugin defaults.

### regime-momentum (primary)
| Param | Value | Role |
|-------|-------|------|
| rmErPeriod | 24 | Efficiency window |
| rmMinEr | 0.28 | Chop filter (selective) |
| rmTrend / rmSlope | 55 / 10 | Trend + slope |
| rmBand | 0.20% | Distance past slow EMA |
| rmFast / rmRsi / rmDip | 14 / 9 / 38 | Pullback timing |
| rmLookback | 6 | Recent dip |
| rmMomPeriod / rmMinMom | 12 / 0.6% | Momentum confirm |
| rmExitBuffer | 0.25% | Softer trend-break exit |

**SOL:** `rmMinEr` 0.32, `rmBand` 0.3, `rmMinMom` 0.8, wider stops.

### hold (BTC default)
No strategy knobs. Risk only: stop ~5%, trailing ~4%, take-profit off (let trend run).

### crossover (Follow the trend) — selective base, not preferred
| Param | Value |
|-------|-------|
| type | ema |
| fast / slow | 9 / 34 |
| trendPeriod | 100 |
| rsiBuyMax | 70 |
| entryWindow | 3 |
| minGap | 0.5 |
| cooldownCandles | 3 |

### breakout — selective base
| Param | Value |
|-------|-------|
| breakoutEntry / Exit | 40 / 15 |
| breakoutTrend | 50 |

### buy dips
| Param | Value |
|-------|-------|
| dipTrend | 100 |
| dipRsiPeriod | 2 |
| dipBuyBelow / SellAbove | 10 / 70 |
| dipExitPeriod | 5 |

### trend-pullback — aligned closer to Regime
| Param | Value |
|-------|-------|
| tpTrend / tpSlope | 55 / 10 |
| tpMinEr | 0.22 |
| tpErPeriod | 24 |
| tpFast / tpRsi / tpDip | 14 / 9 / 38 |
| tpLookback | 6 |

### squeeze breakout
| Param | Value |
|-------|-------|
| sqPeriod / width | 20 / 2 |
| sqHistory / Quiet / Recent | 120 / 60 / 5 |
| sqTrend | 55 |

### bias window
Defaults only until you run a Bias study: hour 12→18 UTC long, max hold 12h. **Do not use live without calendar research.**

## Shared risk base

| Setting | Value |
|---------|-------|
| riskPerTradePct | 1% |
| maxPositionPct | 25% |
| stopLossPct | 3% (ETH) / 4–5% (SOL/BTC) |
| takeProfitPct | 6% (ETH) / 0 on BTC hold |
| trailingStopPct | 2.5% (ETH) / 3–4% (SOL/BTC) |
| maxDrawdownPct | 10% |
| maxOpenPositions | 3 |
| behavior | approve (paper-first) |

## How overrides interact

Priority (weak → strong): plugin code defaults → top-level `strategy` in this file → per-asset `overrides[id].strategy` → dashboard saved values.

Dashboard strategy *name* per asset is stored in runtime state (`strategies` map), not only in `bot.config.json`. After copying the file:

1. Restart the bot  
2. On each asset, pick the strategy named in the table (or rely on override `strategy.name` where supported)  
3. Re-run compare:

```bash
npm run backtest -- --compare --asset bitstamp:ETH/EUR --tf 1h --days 365
npm run backtest -- --compare --asset bitstamp:BTC/EUR --tf 1h --days 365
npm run backtest -- --compare --asset okx:SOL/USDT --tf 1h --days 365
```

## Caveats

- These defaults are **not** walk-forward optimized per asset except ETH/EUR Regime tuning.  
- BTC **hold** beat active strategies in the tested 1h window.  
- Past performance is not a guarantee; keep `behavior: "approve"` until paper results match.  
- Refresh this file after multi-asset compares on OKX/Kraken/Coinbase.
