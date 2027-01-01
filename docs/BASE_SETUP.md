# Base setup (strategies × assets)

Built from real backtests on this bot (fees + slippage, next-bar fills).  
**File:** `bot.config.base-setup.json` — copy to `bot.config.json` or merge the `overrides` you need.

```bash
cp bot.config.base-setup.json bot.config.json
```

## Ranked findings (tested windows)

| Priority | Asset | TF | Strategy | Evidence |
|----------|--------|-----|----------|----------|
| 1 | ETH/* (EUR or USDT) | 1h | **regime-momentum** | +1.88% (1y), +1.09% (2y), best Sharpe with ≥5 trades |
| 2 | SOL/USDT | 1h | **regime-momentum** (stricter ER) | +1.24% (1y), +1.20% (2y) |
| 3 | BTC/* | 1h | **hold** | Active rules underperformed; Regime least damaging if forced |
| — | ETH daily / 4h | — | **hold** | Regime often sparse; do not force |

**Avoid as default:** plain crossover, breakout, buy-dips, bias-window, squeeze on 15m–1h ETH/SOL — large losses after costs in these windows.

Walk-forward (ETH Regime, train 180d / test 60d, defaults): OOS **+2.54%** over ~1.5y, max DD **0.31%**, 4 trades — positive but underpowered. Most folds fell back to defaults because min-trades was 10.

## Default strategy base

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

**SOL:** `rmMinEr` 0.32, `rmBand` 0.3, `rmMinMom` 0.8, stop 4%, TP 8%, trail 3%.

### hold (BTC default)
No strategy knobs. Risk: stop ~5%, trailing ~4%, take-profit off.

### crossover / breakout / dip / trend-pullback / squeeze
Selective bases in `bot.config.base-setup.json` (not preferred on these pairs after costs).

### bias window
Only after a Bias study; not for blind live use.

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
| behavior | approve |

## Walk-forward for Regime

The backtester now includes a default grid for `regime-momentum` (and trend-pullback / squeeze). Because Regime trades rarely, use a lower min-trades:

```bash
npm run backtest -- --walkforward --strategy regime-momentum \
  --asset bitstamp:ETH/EUR --tf 1h --days 730 \
  --train 180 --test 60 --min-trades 2
```

Custom grid example:

```bash
npm run backtest -- --walkforward --strategy regime-momentum \
  --asset bitstamp:ETH/EUR --tf 1h --days 730 \
  --train 180 --test 60 --min-trades 2 \
  --grid "rmMinEr=0.22,0.28,0.34;rmTrend=40,55,70;rmExitBuffer=0.15,0.25,0.40;stopLossPct=0.025,0.04"
```

## Caveats

- Sparse trades → statistically weak; paper first.
- Past windows are not a guarantee.
- Keep `behavior: "approve"` until paper equity tracks the compares.
