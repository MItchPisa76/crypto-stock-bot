# Writing a strategy

A strategy decides when to buy and when to sell one asset. Everything else (position size, stop-loss,
take-profit, trailing stop, risk limits, fees, real-money safety) stays in the core and is the same for
every strategy. Each strategy is a plugin in `src/plugins/strategy-<id>/`, so you can switch it off on the
Plugins tab, and the backtester uses exactly the same code.

## Start from the template

```bash
npm run strategy:new -- my-idea
```

This makes `src/plugins/strategy-my-idea/` with a working example (buy above a moving average, sell below):

| File | What to change |
|---|---|
| `my-idea.js` | `DEFAULTS` and the rule: `myIdeaSignal(closes, p, { inPosition })` returns `'buy'`, `'sell'` or `'hold'` |
| `index.js` | `OPTIONS` (what people may change), `label`, `description`, `warmup`, the chart `lines` |
| `test/my-idea.test.js` | cases that show your idea: made-up closes in, the expected signal out |
| `test/contract.test.js` | nothing: it runs the rules every strategy must follow |
| `plugin.json` | the description shown on the Plugins tab |

Then run its tests (`node --test src/plugins/strategy-<id>/test/`), try it with `npm run backtest -- --synthetic --strategy my-idea` (or real history:
`npm run backtest -- --asset binance:BTC/USDT --tf 1h --strategy my-idea`), restart the bot and choose it
for an asset under the chart (its defaults for every asset are on the Strategies tab). **Compare strategies** in Backtest results puts it next to the others.

## The rules (checked by `checkStrategyContract` in `src/strategy/contract.js`)

- `signal` reads only the closes it is given (oldest first, up to the last closed candle) and `p`. It returns
  `'buy'`, `'sell'` or `'hold'`, the same answer for the same closes, and never changes the array.
- `inPosition: true` means a position is open: only `'sell'` or `'hold'` matter then. The bot is long only.
- A strategy that trades by the clock (such as `strategy-bias`) may also read `ctx.time` (the candle's close time),
  `ctx.asset` (for its market's time zone and calendar), `ctx.openedAt` (when the position opened, else null) and
  `ctx.side` (`'long'`, or `'short'` when the short plugin asks about a short). With the same closes and the same
  `ctx` it must give the same answer. The other strategies ignore these fields.
- Every key of `DEFAULTS` has an entry in `OPTIONS`, and every default passes its own option's limits.
  Option types: `int`, `number` (with `min`, `max`, `step`), `choice` (`choices: [{ value, label }]`), `bool`.
- `warmup(p)` is a whole number of candles: the bot reads at least that many before trusting a signal.
- `lines(closes, p)` returns `{ smaFast, smaSlow, rsi }` (numbers or null) for the chart; `lineLabels(p)` their names.
- `register(api)` calls only `api.addStrategy(id, STRATEGY)`: the backtester loads strategy plugins without
  the rest of the plugin API. A strategy plugin imports only the core (`src/strategy/tools.js`,
  `technicalindicators`) and its own files, never another plugin.
- `order` (optional) places it in lists; the built-ins use 1 to 3, new ones default to 100.

## Asking Claude Code for a strategy

Describe the idea in plain words, for example: *"Make a strategy that buys when the price closes above the
upper Bollinger band and sells when it closes back below the middle band; options: period and width."*
Claude Code should run `npm run strategy:new -- <id>`, change the rule, options and tests, run its own tests
and a backtest, and update the plugin table in `docs/plugins.md` and the README if the strategy is bundled.
A backtest that looks good on one asset and period is not proof: compare it on several assets, the most
recent third (Compare strategies shows it) and with `npm run walkforward`.
