# Plugins

The bot is moving to a small core plus plugins: the core does the essential work (assets and feeds,
strategies, paper executor, risk, settings and state, the server shell, secrets, logging) and every extra
feature is a plugin you can switch off. This page explains how plugins are found and switched on, what a
plugin folder holds, and every call of the plugin API with an example.

The diagram of the core, the plugin manager and every plugin is in [ARCHITECTURE.md](../ARCHITECTURE.md): a new,
removed or renamed plugin gets its box, `click` line and table row there in the same commit; then `npm run prompts` gives it its prompt in [prompts.md](prompts.md).

> **Status.** The loader, the API, `GET /api/plugins` and plugin routes work now. The features (alerts,
> news, calendar, venues, ...) still live in the core and move into plugins one pull request at a time; the
> table at the end says which API calls the core already uses.

## Switching plugins on and off

Each plugin says in its `plugin.json` whether it is on by default. You can change that, from weakest to
strongest:

1. `enabledByDefault` in the plugin's own `plugin.json`
2. `plugins.json` in the bot folder (optional, not in git, so `/reset` and `git pull` never clash with it):
   ```json
   { "news": false, "my-plugin": true }
   ```
   The dashboard's **Plugins** tab writes this file for you: one switch per plugin, grouped in sections by the plugin's `group` (Strategies, Connections, Alerts and messages, Display, Trading, Other). Each row also has a recap of the plugin's settings and a **Settings** button with its form in a dialog: a plugin brings both in its own `ui/index.jsx` (`export default { settings, recap }`, e.g. `market-close`, `paper-reset`, `stop-display`, `trade-cfd`, `notify-email`, `notify-telegram`, `daily-summary`, the chart plugins). The form gets `status`, `busy` and `onToast` and saves through the HTTP API itself. The alert plugins share a few parts from the core, `client/src/components/plugins/alertParts.jsx` (alert choices, footer, `useAct` = busy while saving + toast) and `alertText.js` (recap words), since plugins never import each other.
3. `.env`: `PLUGINS_DISABLED=news,ibkr` and `PLUGINS_ENABLED=my-plugin`

Restart the bot after a change. A plugin that is off is not even imported. These never stop the bot,
each gives one line in the log instead:

- a name in `plugins.json` or `.env` without a folder in `src/plugins/`
- a plugin whose `needs` are not on
- a `plugin.json` that is not valid JSON
- a plugin whose `register()` throws (what it registered before throwing is removed again)

`GET /api/plugins` lists what is loaded, what each plugin adds and its dashboard tabs, and what is off with
the reason. Its `available` list has every plugin found, for the Plugins tab: `{ name, version, description,
needs, enabledByDefault, group, loaded, saved, env, next, nextReason }` (`loaded` = running now, `saved` = the
`plugins.json` choice or null, `env` = `'enabled'`/`'disabled'` when `.env` decides, `next` = on after the
next start). `POST /api/plugins/:name { "enabled": true|false }` (dashboard token) saves the choice in
`plugins.json` (`src/core/plugins/choices.js`, tests in `test/plugins_choices.test.js`); it applies at the next start, and `.env` still wins.

## A plugin folder

```
src/plugins/hello/
  plugin.json        name, version, description, group, needs, settings, enabledByDefault
  index.js           export default function register(api) { ... }
  ...                its own code
  test/*.test.js     its own tests (npm test runs them; no network, no real keys)
```

`plugin.json`:

```json
{
  "name": "hello",
  "version": "1.0.0",
  "description": "Says hello on /api/hello",
  "group": "other",
  "needs": [],
  "settings": { "greeting": "the text /api/hello answers" },
  "enabledByDefault": true
}
```

- `name` must equal the folder name (lowercase letters, digits and `-`).
- `group` is the section of the Plugins tab: `strategies`, `connections`, `alerts`, `display`, `trading` or `other` (`GROUPS` in `src/core/plugins/loader.js`; missing or unknown = `other`).
- `needs` lists other plugins that must be on; they load first.
- `currency` (optional, `USD` or `EUR`) makes the plugin the switch of that currency: while the user has it off, the core does not load, show or trade anything priced in it, and its paper money waits until it is on again (`src/currencies.js`). A plugin that shows a currency by itself asks `api.currenciesOff()` (`['EUR']`), or `trader.isHidden(id)` for data it keeps about an asset.
- `settings` describes the plugin's settings in words, for people (the values come from `api.setting`).

Rules for plugin code: a plugin imports only the core (`src/...` outside `src/plugins/`) and its own folder,
never another plugin; plugins talk through `api.on` / `api.emit`. The core never imports a plugin (a test
checks this). A plugin that saves a file puts it in the data folder with `dataPath('name.json')` from
`src/dataDir.js` (`data/`, or `DATA_DIR`), never a fixed `data/...` path.

Run one plugin's tests: `node --test src/plugins/hello/test/*.test.js`.

## The plugin API

`register(api)` receives one frozen object. `api.name`, `api.config` (read-only) and `api.logger` (hides
secrets in every line) are there too.

### addVenue(venue)
An exchange, broker or data source. The venue object is the one documented at the top of
`src/brokers/registry.js` (parse, candles, clock, search, instrument, fees, liveKeys, liveBroker, demo...).
```js
api.addVenue({ id: 'mybroker', name: 'My broker', type: 'stock', parse: (rest) => ({ symbol: rest, key: rest }), candles: async () => [], clock: async () => ({ isOpen: true, nextOpen: null }) });
```
Real orders always go through the core's live desk, with its caps, the exchange stop after every buy and
the reconcile loop: a venue only supplies the broker adapter (`liveBroker`).
A venue may add `marketList()` -> `{ assets, volume, note? }` (rows in the format of `src/markets/index.js`): the add dialog
then shows the full list for it, like Alpaca's (`GET /api/markets/<venue>`, kept about an hour), instead of the search;
in demo mode `venue.demo.list` is used. A venue may give `quotes(assets)` (Map of id -> `{ bid, ask, delayed }`, for the spread) and `priceSource(asset)` (`{ kind, text, note }`, where its prices come from). A venue may say `refreshFloorMs`, the fastest it may be polled per asset (default 3000; eToro 1000, its reads paced one a second for all its assets). A venue may add `liveVeto(sandbox)` -> a reason text or null: the live desk shows it on the platform switch and
refuses real money while it is set (a veto only: it never lifts the core's own checks). `assetVeto(asset)` is the same for one
asset (eToro: stocks in euro are paper only). A venue that offers real CFDs and
shorts says `liveCfd: true`; the core then also asks `liveVeto(sandbox, { cfd: true })`, and allows them only with
`LIVE_CFD=true` (`liveDesk.cfdBlockedReason`). Its broker then has `canShort`, `openShort` and `cover` (`src/brokers/interface.js`).
A broker may add `carryFee` to its `order()` answer for an open stop: the fees charged so far on that position (eToro's
overnight fees); the desk keeps it on the position for the dashboard only.
`parse` may return `type: 'crypto'` for a coin (no market hours, crypto risk group) or `type: 'cfd'` with `market`
('index' | 'commodity' | 'forex') for a CFD market (its own risk group, leverage, holiday calendar only for 'forex' = 'FX';
the core refuses real money for it); anything else is a stock. The venue's `clock` decides when a CFD market is open.
Put a venue plugin in the `connections` group. If the plugin is off, saved assets of that venue are kept in the
asset list but not loaded, and the bot starts as usual. Example: `src/plugins/venue-etoro/` (its `broker.js` is the
adapter `liveBroker` returns; the desk still decides every order).

### addStrategy(id, strategy)
A strategy, in a plugin with `"group": "strategies"` (the built-in ones: `strategy-crossover`, `strategy-breakout`,
`strategy-dip`). `signal(closes, p, { inPosition, side, time, asset, openedAt })` reads closing prices and returns `'buy'`, `'sell'` or
`'hold'` (`time` = the candle's close time, `asset`, `openedAt` = when the position opened, `side` = 'long' or
'short': only strategies that trade by the clock read them); `p` is `defaults` with the user's values on top. `options` lists what people may change (one entry per
key of `defaults`: `{ key, label, hint, type: 'int'|'number'|'choice'|'bool', min, max, step, choices }`, checked by
`src/strategy/options.js`); `order` places it in lists (default 100); `finalExit: true` = its sell is always carried out, without the "On a sell signal" reaction (strategy-bias). Strategy plugins are also loaded on their own
by `src/strategy/index.js` for the backtester, with an `api` that has only `addStrategy` and `addSignals`, so their `register()`
must call nothing else. Each one's test calls `checkStrategyContract(id, STRATEGY)` from `src/strategy/contract.js`. Start a new one with `npm run strategy:new -- my-idea` ([docs/strategies.md](strategies.md)).
```js
api.addStrategy('always-hold', {
  label: 'Always hold', description: 'Never buys.', defaults: { patience: 3 },
  options: [{ key: 'patience', label: 'Patience', type: 'int', min: 1, max: 10 }],
  signal: () => 'hold', warmup: () => 1,
  lines: () => ({ smaFast: null, smaSlow: null, rsi: null }), lineLabels: () => [],
});
```

### addSignals(set)
The position signals (one plugin only: `signals`, group `strategies`, so the backtester loads it too). `set` is
`{ options, defaults, decide(ctx), checkOwn(values) }`: the options and defaults join every strategy's
(an option may carry `section`, `group` and `groupHint`: the options form folds them into a panel, one box per group);
`decide({ event: 'sell'|'buy'|'candle', position, price, closes, tfMs, breakEven, params, own, now })` returns
`{ action: 'sell'|'hold'|'stop', stop, reason, signal, label }` or nothing (`label` = the signal's plain name; the
backtester keeps `label` and `reason` on the trade it ended as `signal` / `signalNote`). The core (trader and backtester) carries it out;
a `stop` only ever moves closer to the price, so a set can keep or sell a position but never loosen its stops. A
throw counts as no plugin (a sell signal sells). `checkOwn` cleans a position's own reactions (`POST /api/open`
`signals`, `POST /api/positions/signals`).

### beforeEntry(fn, { order })
Called before each buy, after the risk, news and calendar checks (also when you approve a buy, and again
when the paper size is computed). `ctx` is `{ id, asset, price, time, realMoney, backtest }`. Return nothing
(no opinion) or
`{ allow, scale, reasons, notes }`. Any `allow: false` blocks the buy; otherwise the smallest `scale` wins.
A hook can only refuse or shrink a buy (scale is kept between 0 and 1) and exits never pass through it.
A hook that throws does nothing for that buy and leaves a note. Lower `order` runs first (default 100).
```js
api.beforeEntry(({ asset }) => (asset.endsWith('DOGE/USDT') ? { allow: false, reasons: ['no memecoins'] } : undefined), { order: 50 });
```

### direction(fn)
While at least one plugin registers it, the **Open a position** form offers **Sell short** too (paper; `canShort` in `GET /api/open`, `short: true` in `POST /api/open`). Which way an asset may trade: `fn(asset)` returns `'long'`, `'short'` or `'both'` (anything else, or an error, = long). The first hook with a valid answer wins. For an asset that trades real money the core answers long unless every lock for real shorts is open (`LIVE_CFD=true`, a platform with `liveCfd`, its veto `liveVeto(sandbox, { cfd: true })`: `src/live/liveDesk.js` `cfdBlockedReason` / `allowsShort`); a plugin cannot open that lock. A short opens where the strategy would sell a long and covers where it would buy (`src/strategy/direction.js`); the stop, take-profit, trailing stop and liquidation are mirrored in the core executor.
```js
api.direction((asset) => (asset.id === 'binance:BTC/USDT' ? 'both' : 'long'));
```

### leverage(fn)
Allow leverage on an asset that has none without plugins (stocks): `fn(asset)` returns `true`. Only for paper positions opened by hand on the **Open a position** form, and never above `MAX_LEVERAGE_CEILING`. A hook that throws allows nothing.
```js
api.leverage((asset) => asset.type === 'stock');
```

### liveOrder(fn)
Told about each real-money order the bot places from a signal, read only: `fn(event)` with `phase` `'placed'`
(before the order goes out), `'filled'` (`result` = the real position for a buy, the sell trade for a sell) or
`'failed'` (`error`), plus `id`, `side`, `signalPrice`, `at` and `plan` = what paper would have assumed for the same
order (`stopLossPct`, `takeProfitPct`, `trailingStopPct`, `takeProfitRunPct`, `feePct`, `slippagePct`). Each call gets
a copy, and a watcher that throws is logged and skipped: the order itself cannot be changed or stopped from here.
Exits the live desk makes on its own (exchange stop, take-profit, manual close) are in the handle's `realTrades()`.
```js
api.liveOrder((e) => { if (e.phase === 'filled') api.logger.info(`${e.id} filled ${e.result.entry ?? e.result.price} vs signal ${e.signalPrice}`); });
```

### afterExit(fn)
Told about each sell; it cannot change it.

### on(event, fn) / emit(event, data)
Events: `candle`, `signal`, `order`, `trade`, `position`, `alert`, and `backtest` (sent by the core after each
**Compare strategies**: `{ at, asset, timeframe, days, current, from, to, candles, best, risk, rows, benchmark, notes }`,
each row with its `options` = the values it ran with and `signals` = trades ended per signal), and `strategy-profile`
(between plugins: `ai-research` sends `{ action: 'get' | 'put', name, setup, reply }`, `strategy-profiles` answers
through `reply` and never fills or switches the profile in use; no answer = that plugin is off). `on` returns a function
that stops listening. A listener that throws is logged and skipped.
```js
api.on('trade', (t) => api.logger.info(`trade ${t.symbol} ${t.side}`));
```

### route(method, path, handler, { token })
An Express route under `/api`. Writes (anything but GET) need the dashboard token unless `{ token: false }`;
after a write the core sends the dashboard a fresh status.
```js
api.route('get', '/hello', (req, res) => res.json({ hello: 'world' }));
```

### setting(section, { defaults, validate, view, restore })
A section of the runtime settings: it appears in `GET /api/settings`, is changed with
`POST /api/settings { "<section>": {...} }` and is saved with the other settings. `validate(patch, current)`
returns the new value or throws a readable error. The section name is letters and digits (`marketClose`).
It returns a function that gives the current value. A saved section whose plugin is off stays in the saved
file unchanged, so turning the plugin back on brings it back. `restore(saved, defaults)` (optional) rebuilds
the value from the saved file; without it the saved value goes through `validate`.
```js
const current = api.setting('hello', { defaults: { greeting: 'hi' }, validate: (patch, cur) => ({ ...cur, greeting: String(patch.greeting ?? cur.greeting) }) });
current().greeting; // 'hi'
```

### onTrader(fn)
Called once the trader is built, with a narrow handle (`src/core/traderHandle.js`): `running()`,
`demo()`, `paperPositions()`, `closePaper(id, reason)`, and read-only copies for reports: `paperAccount()`,
`equityPoints(from, to)`, `priceHistory(id, since, max)` (an asset's closing prices, with the strategy's lines as `fast` / `slow` when known), `realMoneySummary()` (no orders, keys or limits), `realTrades()` (the real-money trades, copies), `haltState()`, `alertChannels()`
(send a message, no tokens) and `saveSoon()`. For chat commands: `assets()`, `assetState(id)`, `isLive(id)`, `directionOf(id)` (long / short / both, read only),
`openPositions()` (paper and real, read only), `pendingApprovals()`, `equity()`, `riskState()`,
`portfolioLimits()`, `newsEnabled()`, `newsFor(asset)`, `onUpdate(fn)` (after every dashboard update), and three actions the connected Telegram chat could always
do: `closePosition(id)`, `panic()` (close everything and halt) and `setMode(behavior)`. They only sell, halt or
change how signals are handled; every real-money sale still goes through the core's live desk and its limits. For strategy profiles: `strategySetup()` (every asset's strategy choice and the strategy options, signals included, copies) and `applyStrategySetup(setup)` (puts such a setup in place at once; the assets that change re-read their history, like a strategy switch, and the old setup comes back if one fails; the caps, the exchange stop and the risk limits are not touched). For the two paper cashes: `paperWallets()`, `movePaperCash({ into, amount, rate })`, `closePaperWallet(rate)` and `setPaperWalletRate(rate)` (paper only; with two, `paperAccount()` gives the trades in account money and its open positions `accountFx`). It never gives access to real-money positions, the live
desk, the risk limits or the secrets. `fn` may return a function the core calls on shutdown.
```js
api.onTrader((trader) => {
  const timer = setInterval(() => { if (trader.running()) { /* ... */ } }, 30_000);
  timer.unref();
  return () => clearInterval(timer);
});
```

### configCard(service)
Settings for keys and passwords (the **Settings** dialog of its row on the Connections tab), in the service format of
`src/secrets/catalog.js`. Values are stored encrypted by the core and hidden in logs and responses.
The card joins the dashboard when the plugin loads (and is absent while the plugin is off): on the platform's connection row, or under **Not in use yet** while nothing uses it. A venue's card is matched to its rows by `platform` (= the venue id).

### tab({ id, label, order }) / panel({ id, label, order })
A dashboard tab or panel; the dashboard shows it only while the plugin is on. The tab's content is the plugin's own
dashboard code in `src/plugins/<name>/ui/index.jsx`, whose default export names a component per tab id:

```jsx
// src/plugins/<name>/ui/index.jsx (an example; the `signals` plugin has one: its Signals tab)
function StatsTab({ status, selected, onSelect, onShowPosition, onOpenPosition }) { /* ... */ }
export default { tabs: { stats: StatsTab } }
```

The dashboard finds these files when it is built (`client/src/pluginUi.js`, `import.meta.glob`; the joins with `GET /api/plugins` are in `client/src/pluginParts.js`), lists the tabs after its
own ones in `order`, and passes each tab `status`, `selected`, `onSelect(id)`, `onShowPosition(id)`,
`onOpenPosition(id)`, `trades` = closed trades (`format.js` `pairTrades`), `onOpenTab(id)` (opens another tab,
e.g. `'strategies'`), `busy` and `onToast`. Plugin dashboard code may import the dashboard's helpers from
`client/src/` and React; its CSS sits next to it (`ui/orbit.css`). A tab whose plugin is off is not shown, and a
saved choice of that tab falls back to Settings. Rebuild the dashboard (`npm start` does) after adding one.

### panel({ id, label, order }) in a dashboard place
A panel shows in a named place of the dashboard; `id` is the place. Its code is `panels: { <place>: Component }` in
`ui/index.jsx`. The places: `brand` (in the top bar, before the dashboard's name; it gets `status` and `version` = the dashboard's version; `about`), `top-bar` (in the top bar, after the connections pill; it gets `status`; `accounts`), `settings-section` (a section of its own on the Settings tab, before Configuration, titled by its `label`; it gets `status` and `onToast`; `accounts`), `app` (mounted once at the top of the page, draws nothing by itself; it gets `status` and `onApplied()` (draws the page again, e.g. after core `format.js` `setDisplayFormat`); `display`), `portfolio-chart` (a chart in the Portfolio view's switch, next to **Account value**, named by its `label`; it gets `status`, `selected`, `onSelect(id)`, `onShowPosition(id)` (the position's dialog), `onShowInChart(id)` (the asset's chart), `onOpenPosition(id)`; `view-orbit`'s Orbit), `portfolio-top` (at the top of the Portfolio view, above the chart; it gets `status`, `trades` = closed trades (`format.js` `pairTrades`), `only` and `onOnly({ label, keep(row), keepAsset(id) } | null)` (other fields, such as its own `ids`, are given back in `only`): the positions table then shows only the rows `keep` accepts, with `label` in its title, and the assets list and the `portfolio-chart` charts only the assets `keepAsset` accepts; `currencies` = the `portfolio-currency` panels; `currency-portfolios`), `portfolio-currency` (a card in that split; the component has `currency` (such as `'EUR'`) and `color` set on it, gets `group`, `picked`, `usable`, `cash`, `onPick()` and draws core `components/CurrencyCard.jsx`; `currency-dollar`, `currency-euro`), `portfolio-trade` (see `trade-history`), `backtest-history` (under the Backtest tab's comparison; it gets `latest` = the comparison shown, or null), `backtest-result` (right under the Backtest tab's comparison, only while a comparison is shown; it gets `latest` = that comparison, whose rows and `benchmark` carry `closed` = `[{ time, pnl }]`, one per sale; first used by `tax-italy`), `asset-rating` (under each asset's row in the assets list, hidden while **Select** is on; it gets `assetId`, `status` and `onToast`; `asset-ratings`), `strategy-fold` (with one, the asset's strategy in the assets list becomes a fold-down under its row, the parts mounted only while it is open, hidden while **Select** is on; they get `assetId`, `strategy` = `{ name, label }`, `status`, `trades` = closed trades (`format.js` `pairTrades`) and `onToast`; without one the strategy stays plain text; `signals`), `board-view` (a whole board view, like Portfolio: a button named by its `label` under **Portfolio** in the assets list shows it on the board; picking an asset keeps it shown; it gets `status`, `selected`, `onSelect(id)`, `charts` = the chart tools (`api.chart`, each `{ id, label, Component, Legend }`), `chartProps` = what they need for the shown asset, `portfolioCharts` = the `portfolio-chart` panels, `onShowPosition`, `onShowInChart` (leaves the view), `onOpenPosition`, `onStrategies`, `onBacktest` (open those tabs), `busy`, `onToast`; no built-in plugin uses it yet), `asset-top` (at the top of the asset view, under its header and above the chart switch; it gets `assetId`, `pair`, `status`, `busy`, `onToast` and `onNews()` (opens the News tab); `asset-news`, `price-costs`), `asset-positions` (at the bottom of the asset view, under its strategy; it gets `assetId`, `pair`, `status`, `trades` = closed trades (`format.js` `pairTrades`), `busy`, `trailingMark`, `onInspect(row)`, `onClose(row)`, `entryParts` = the `ledger-entry` panels to pass to `LedgerTable`; `asset-positions`), `ledger-entry` (under the entry price of each row of the positions table `LedgerTable`, Portfolio view and `asset-positions`; it gets `row` = a `ledger.js` `ledgerRows` row; `entry-euro`) and `open-position`, the Open a position form: the component gets `draft` =
`{ assetId, price, short, leverage, value, stopPct, takeProfitPct, trailPct, feePct, liquidationPrice }` (fractions,
0.02 = 2%), new on every change of the form. `view-orbit` uses it for its orbit preview:

```js
api.panel({ id: 'open-position', label: 'Orbit preview' }); // index.js
export default { panels: { 'open-position': OpenPreview, 'portfolio-chart': PortfolioOrbit } } // ui/index.jsx
```

### chart({ id, label, order })
A chart tool for the asset shown above the tabs. Its dashboard code is `charts: { <id>: { Component, Legend } }` in
`ui/index.jsx` (`Legend` is optional and sits in the row above the chart, next to the chart switch):

```jsx
// src/plugins/chart-line/ui/index.jsx
export default { charts: { line: { Component: LineChart, Legend: LineLegend } } }
```

Both get `status`, `symbol` (the shown asset id), `position` (its open position or null), `markers` (its buys and
sells), `fastLabel` and `slowLabel` (the strategy's two line names). With two or more chart tools loaded the
dashboard shows a row of buttons above the chart to switch between them (the choice is kept in the browser, shared
through `client/src/chartChoice.js`); with one it names it and links to the Plugins tab; with none it says where to switch one on.

### Dashboard settings and recap (any plugin with `ui/`)
`ui/index.jsx` may also export `settings` (a React component shown in the plugin's **Settings** dialog on the Plugins
tab; it gets `status`, `busy` and `onToast`) and `recap(data)` (the plugin row's "Now:" line, or null). The core
forms in `client/src/components/plugins/` come first. The chart plugins use them for their own choices (which chart is
shown, which tools it draws) through the shared form `client/src/components/charts/ChartSettings.jsx`; choices kept in
the browser use `useSharedLocal` from `client/src/hooks.js`, so the dialog and the chart's buttons stay in step.

`ui/index.jsx` may also export `colors`: the theme colors it draws with, `[{ var: '--gain', label: 'Gain: …' }]`
(the plugins keep them in `ui/colors.js`). Its **Settings** dialog then gets a **Colors** part (a color picker each,
**Theme** to put one back, **Reset colors**; `client/src/components/plugins/PluginColors.jsx`), also when the plugin has
no other settings. A changed color replaces that variable only inside the plugin's own parts: put
`style={usePluginColors('<name>', COLORS)}` (`client/src/usePluginColors.js`) on their root elements. Kept in this
browser (`bot-colors` = `{ <plugin>: { <var>: '#rrggbb' } }`, checked by `client/src/pluginColors.js`). Used by
`view-orbit`, `chart-line`, `chart-candles`, `trade-history` and `bias-study`.

### notifier(id, { notify(event, text), status() })
An alert channel. The `email` notifier (from `notify-email`) is the trader's email channel: trades,
approvals, alerts-only signals and the daily summary go to it.

### connection(fn)
Lines for the Connections view: `fn()` returns `[{ id, label, ok, detail }]`.

### status(key, fn)
A field of `GET /api/status` (and the live updates): `fn()` returns a JSON value. A failing one is left out.

### saved(key, { get, set })
A small value kept in `data/state.json` under its own top-level key; `set(value)` is called at start when the
file has one. Core fields always win over a plugin value with the same key.

### chatCommand(name, { description, confirm, run })
A Telegram command from the connected chat (`'reset_stats'` = `/reset_stats`), listed in /help and the "/" menu.
`run(trader, arg)` returns the reply text, with the narrow trader handle. With `confirm(trader, arg)` returning
a question, the command runs only after /confirm within 60 seconds. Built-in commands always win: a plugin
cannot replace /stop_all or the others.
```js
api.chatCommand('hello', { description: 'say hello', run: (trader) => `Hello. ${trader.accountLine()}` });
```

### chatCommands()
The Telegram commands all loaded plugins added (used by `notify-telegram`, which answers the chat).

### chatInfo(fn)
An extra line in Telegram's `/info` for one position: `fn(position)` gets a copy of the position and returns
a line of text, or null for none. A failing `fn` is skipped.
```js
api.chatInfo((p) => (p.trailingStopPct ? `Trailing ${p.trailingStopPct * 100}%` : null));
```

### chatInfoLines()
The `/info` lines all loaded plugins added (used by `notify-telegram`).

### command(name, { description, run })
A command line command.
```js
api.command('hello', { description: 'say hello', run: () => console.log('hello') });
```

## Example: a whole plugin

`src/plugins/hello/index.js`:
```js
export default function register(api) {
  let trades = 0;
  api.on('trade', () => { trades += 1; });
  api.route('get', '/hello', (req, res) => res.json({ hello: api.name, trades }));
}
```
`test/fixtures/plugins/hello/` is a working example used by the loader tests.

A real one: `src/plugins/market-close/` (a settings section, an entry check, a timer through `onTrader`, its
own tests).

## Plugins in this repository

| Plugin | On by default | What it adds |
|---|---|---|
| strategy-crossover, strategy-breakout, strategy-dip, strategy-trend-pullback, strategy-squeeze, strategy-bias, strategy-hold | yes | the strategies (Strategies section); with all of them off the assets only watch prices. strategy-bias trades a time window (`finalExit`: its window end always sells); strategy-hold buys when flat and never sells on a signal (no options; after a stop the re-entry rule keeps it out until a restart) |
| signals | yes | position signals (Strategies section; `api.addSignals`, src/strategy/signals.js): reactions of an open position to the strategy's sell, a buy while holding (the strategy would buy if flat), a trend turning, a sharp drop, overbought, no progress, a trailing stop once the profit covers the fees, optionally narrowing toward the take-profit (`feesTrailNarrow` / `feesTrailEndPct`, `trailDistance`) (the last six off by default); the core keeps which signal moved a stop (`stopBy`) and counts every answer on the position (`signalLog`, copied to the closing trade as `signalStats`, src/strategy/tradeSignals.js) or sold a paper position (trade `signal` / `signalNote`) for the Portfolio table; options of every strategy (its Settings dialog: each signal with its description, per strategy), a position may set its own; off = a sell signal always sells; panel `strategy-fold`: the signals tree with each signal's reaction for the asset and its closed-trade stats (`ui/StrategyFold.jsx`, `ui/foldStats.js`) |
| accounts | yes | user accounts with Google sign-in: `npm run accounts` (`cli.js`; or `MMM.sh accounts [main|<PR>|lastPR]`, which also pulls, installs and builds; a busy port = plain message) starts the gateway (`gateway.js`: without `CF_ACCESS_TEAM_DOMAIN` / `CF_ACCESS_AUD` it signs people in with Google itself when `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are set (`google.js` `GoogleSignIn`: sign-in page `/auth/sign-in` with **Sign in with Google** / **Register a new account** (`register=1`: the account is made after Google, via `register(email)`), `/auth/google/login` -> Google -> `/auth/google/callback`, state and nonce in a signed cookie, ID token checked (`checkIdToken`: issuer, audience, expiry, nonce, verified email), session cookie `bot_session` for 7 days signed by `session.js` with `accounts/session.key`, `/auth/sign-out`; `gateway.js` takes either sign-in as `auth`, `cloudflareAuth` for Cloudflare; `proxy.js` `withoutSession` keeps the cookie from the bots; the top bar's Sign out from status `account.signOut` = `ACCOUNT_SIGN_OUT`), else it starts the normal bot (`scripts/run.js`); a request needs a Cloudflare Access token for an email that is not blocked (`accountList.js` `isAllowed`: `ACCOUNTS_DENY` wins, `ACCOUNTS_ALLOWED` optional; `book.js` `AccountBook`: `look` on each visit, a signed-in email without an account gets the **Register a new account** page (`pages.js`), whose form (POST `/auth/register`, Origin = the public address) calls `find` = account and bot made (`addAccount`), at most `ACCOUNTS_MAX`, default 20) (`access.js` `AccessChecker`, RS256 keys from the team's certs address) and the public Origin, then `proxy.js` streams it to that account's bot), one bot per email (`bots.js` `BotRunner`, started again when it stops; an account without `.env` gets a starter one, `starterEnv.js`: `.env.example` all commented out, the gateway section left out; `accountList.js`: folders and ports in `accounts/accounts.json`, `botEnv` = own `DATA_DIR` and `ENV_FILE`, 127.0.0.1, no gateway keys, `LIVE_TRADING=false` unless in `ACCOUNTS_LIVE`), settings `settings.js` (`CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `ACCOUNTS_PUBLIC_URL` (one address, or several comma-separated with the main one first: `addresses.js` `addressFor` answers each request on the listed address of its Host header, else the main one, so Origin checks, Google's `redirect_uri` and the cookies' Secure flag follow the address the browser opened, and the sign-in comes back there), `ACCOUNTS_TLS_CERT` / `ACCOUNTS_TLS_KEY` (optional, both or neither: `tls.js` `makeServer` = the gateway answers in HTTPS itself, a plain http request on the same port gets a 308 to the same page in https (`redirectToHttps`), files read again every 12 h by `reloadTls`, a failed read keeps the current certificate), `ACCOUNTS_DENY`, `ACCOUNTS_ALLOWED`, `ACCOUNTS_MAX`); inside a bot `GET /api/account` = `{ email }` (`ACCOUNT_EMAIL`, null otherwise), status field `account` `{ email }` only then, and the panel `top-bar` = the email and **Sign out** (`/cdn-cgi/access/logout`, `ui/AccountChip.jsx`, `ui/account.js`); `GET /api/account` then also gives `signIn` (google / cloudflare), `realMoney` and `folder` (`index.js` `accountInfo`), shown by the panel `settings-section` **Account** (`ui/AccountSettings.jsx`, `ui/accountText.js`) with **Cancel account**: a form POST `/auth/cancel` with the email typed again (`confirm`), handled by the gateway (Origin = the public address; `book.js` `cancel`: off `accounts.json`, no new account for that email until it is done (`refused: 'leaving'`, 409); `bots.js` `stop` = SIGTERM, SIGKILL after 15 s, not started again; `setAside.js` moves `accounts/<id>` to `accounts/cancelled/<id>-<time>`; Google session cookie cleared by `endSession`); with the gateway's own Google sign-in, **Public access (paper only)** (`ACCOUNTS_PUBLIC`, on unless `false`): form POST `/auth/public` (with `back` = the page asked for, where it lands after) -> `guests.js` `GuestBook.start` (at most `ACCOUNTS_PUBLIC_MAX` 5, ports from `ACCOUNTS_PUBLIC_FIRST_PORT` 3201) = a fresh bot whose `DATA_DIR` is in memory (`guestRoot`), env `guestEnv` (no `.env`, `LIVE_TRADING=false`, `ACCOUNT_GUEST=true`, `notify-telegram` / `notify-email` off, `PLUGINS_LOCKED=true` = core refuses `POST /api/plugins/:name`, `LOG_FILES=off` = core logger writes no `logs/`), signed browser-session cookie `bot_guest` (12 h at most, dropped by `proxy.js` `withoutSession`), `visit` counts open requests, `sweep` stops it after `ACCOUNTS_PUBLIC_IDLE_MINUTES` (15) without one, `/auth/public/end` = End session; its folder is deleted when it exits; in the bot `accountInfo` / status `account` = `{ guest: true, signOut }`, the top bar says Public access + End session, the Account section explains it, and the panel `app` `ui/GuestStart.jsx` keeps the setup in the browser (`ui/guestSetup.js`: `snapshotOf` from the status, `GET /api/settings`, `GET /api/strategies` every 15 s and when the tab is hidden; `restoreSteps` = the core asset, strategy, options and settings requests, once per bot start (`bot-guest-ready` = its `startedAt`)), then a welcome dialog with the `paper-reset` form (core `components/plugins/PluginSettings.jsx`); `/auth/cookies` = the cookie policy (`pages.js` `cookiesHtml`), linked from the sign-in pages and the Account section |
| market-close | yes | sells paper positions before their market closes; no new paper buys in those minutes; settings dialog on the Plugins tab |
| daily-summary | yes | end-of-day summary by email and Telegram, its settings dialog on the Plugins tab, `/api/daily-summary` |
| strategy-profiles | yes | named strategy profiles for the same account and connections: each keeps every asset's strategy choice and the strategy options, position signals included (`profiles.js` `ProfileBook`, at most 20, names up to 40 characters, saved key `strategyProfiles`, status field `strategyProfiles` `{ active, names }`); `GET /api/strategy-profiles`, `POST /api/strategy-profiles/create` `{ name, from: 'current' \| 'defaults' }`, `/switch` `{ name }`, `/rename` `{ name, to }`, `/delete` `{ name }` (not the one in use); a switch = handle `applyStrategySetup`, the setup in use is kept in the profile you leave; picker in the top bar (panel `top-bar`, asks first) and the list in its Plugins-tab Settings dialog; bus event `strategy-profile` `{ action: 'get' \| 'put', name, setup, reply }` lets another plugin (ai-research) read or fill a profile that is not in use, never switch |
| paper-reset | yes | Reset statistics / Start a fresh paper account with a chosen starting cash, or reset by currency: dollars, euro or both (its dialog on the Plugins tab, `/reset_stats`, `/fresh_account`); paper only |
| notify-telegram | yes | Telegram alerts, profit alerts with a Close button, chat commands and /reset (under `npm start` the update runs in its terminal; `/reset main` / `/reset lastPR` / `/reset 96` = `MMM.sh start main` / start the newest pull request / `start 96`, output kept in the same terminal); its settings dialog on the Plugins tab |
| notify-email | yes | email alerts (SMTP), its settings dialog on the Plugins tab, `POST /api/email/test` |
| trade-cfd | no | long and short (CFD-style) in paper and backtests, and Sell short plus leverage for stocks on the Open a position form: direction for every asset and per asset (settings section `cfd`, `CFD_DIRECTION`), its settings dialog on the Plugins tab; real money stays long. The core shows shorts in the dashboard (chart markers and falling stop line, Entry / Exit columns, the Orbit mirrored) and `activeStop` gives a short's real stop (the stop-display plugin uses it). The CFD markets themselves (indices, commodities, currencies) come from venues (`venue-etoro`: `etoro:cfd:SPX500`) |
| chart-line | yes | the line chart under the asset (`api.chart` + `ui/`): price, the strategy's lines, buys and sells, stop / take-profit, RSI, where the trailing stop started (tool **Trailing stop**, core `client/src/components/charts/TrailingMark.jsx`), each switchable (row above the chart and its Settings dialog); other chart plugins join the chart switch |
| trade-history | yes | in the Portfolio view, a click on a closed trade draws its price from a little before the open to a little after the close, with the buy and sell prices (`api.panel` `portfolio-trade` + `ui/`); the prices from `GET /api/trade-history` (`history.js`: the bot's memory, else the exchange read only, else memory with a note) |
| bias-study | yes | the **Bias** view in the chart switch (`api.chart` `bias`, order 4): average change per hour, weekday and hour, trading day of the month or month in market time, cumulative curves of the whole history and of 2-4 sub-periods, correlation and unstable slots, the bias strategy's window and the best one, and a walk-forward test of that window on unseen data with a verdict (`study.js`, `windows.js`, `walk.js`, `report.js`; `GET /api/bias` in `worker.js`, answers kept 10 minutes; reads `directionOf` from the trader handle); `npm run bias` (`cli.js`). Read only |
| backtest-history | yes | keeps every **Compare strategies** run (event `backtest`) with its date and time and, per strategy, the result and a short text of its options (only those changed from the defaults, plus stops and costs); a table under the comparison with filters, order and delete (`api.panel` `backtest-history` + `ui/`); `data/backtest-history.json`, 200 runs at most, memory only in demo; `GET /api/backtest-history`, `POST /api/backtest-history/delete {ids}` / `{all: true}` |
| asset-ratings | yes | favorites and stars in the assets list: a heart, 0–5 stars and an optional note on why under each asset (panel `asset-rating`), saved in `data/asset-ratings.json` (memory in demo), status field `ratings` (other dashboard parts read it from there), `GET` / `POST /api/asset-ratings {id, favorite, stars, note}` |
| asset-positions | yes | at the bottom of the asset view, the shown asset's open position and closed trades in the core positions table (`LedgerTable` `asset` prop: that asset only, no Asset filter); Inspect and Close as in the Portfolio view; dashboard only (panel `asset-positions`) |
| entry-euro | yes | in the positions table, the entry value in euro (size x entry price) under each entry price: in euro already as it is, a euro paper account at the rate of its own buy, else the ECB rate of the opening day (core `src/brokers/ecb.js`, kept in memory; demo = a fixed rate); display only (panel `ledger-entry`, route `GET /api/entry-euro?ccy=&from=`) |
| currency-portfolios | yes | at the top of the Portfolio view, positions and results split into a card per currency plugin (`currency-dollar`, `currency-euro`) and one for the other currencies, with each one's share of the open positions (compared in euro at the latest ECB rate); the cards picked (one, several, All or None) decide which assets the table, the Orbit and the assets list show; display only (panel `portfolio-top`, route `GET /api/currency-portfolios/rates?ccys=`) |
| currency-dollar | yes | switches dollars (and dollar stablecoins) on or off in the whole bot through `"currency": "USD"` in its `plugin.json`; on, it adds the dollar card of `currency-portfolios` (panel `portfolio-currency`). Off: see `currency` under plugin.json |
| currency-euro | yes | the same for euro (`"currency": "EUR"`) |
| paper-wallets | yes | two paper cashes, dollars and euro: moves paper money between them at the latest ECB rate (handle `movePaperCash`, `closePaperWallet`) and gives the core newer rates (`setPaperWalletRate`); the cash and the buying rules are in the core `src/executor/wallet.js`; panel `portfolio-top` and Settings dialog, `GET /api/paper-wallets`, `POST /api/paper-wallets/move` `{ into, amount }`, `POST /api/paper-wallets/close`; paper only, nothing changes until money is moved |
| ai-research | yes | an AI (Gemini, Claude) reads this account and backtests strategy values through `/api/ai/` with a key made in its Settings dialog (shown once, saved as a hash; no key = off); never a change to what the bot runs and never an order: it may fill only its own strategy profile "AI tests" (`GET` / `POST /api/ai/profile`, through the bus event `strategy-profile` to `strategy-profiles`; refused while that profile is in use); `GET /api/ai/account` (mode, settings, each asset's strategy, option and signal values, risk), `/strategies`, `/trades`, `POST /api/ai/backtest` (a job, answer within 25 s); `npm run ai-research` (Gemini round after round) and `npm run ai-mcp` (MCP tools); inside the accounts gateway the key names the account, so the gateway passes it to that bot without a sign-in. Guide: [ai-research.md](ai-research.md) |
| asset-news | yes | at the top of the asset view, the shown asset's latest news headlines with their score, Show / Hide and how many (kept in the browser); reads the core `GET /api/news`, needs the news feed; dashboard only (panel `asset-top`) |
| price-costs | yes | at the top of the asset view: buy and sell price now, spread, fee per order, the cost of a round trip and where the prices come from (panel `asset-top`; reads the status `symbols[]` `quote`, `costs`, `priceSource`) |
| display | yes | how the dashboard looks in this browser: text size, compact rows, number format (1,234.56 / 1.234,56 / 1 234,56) and clock (24 / 12 hours); the defaults change nothing; part in place `app` + `ui/`, choices in localStorage `bot-display` |
| about | yes | MItch's logo (`ui/mitch-logo.svg`) before the dashboard's name (panel `brand`) and as the browser tab's icon; a click opens the About panel: version, what the bot trades with now, running since, license, project page (`ui/aboutText.js`); dashboard only |
| chart-candles | yes | the candle chart next to it in the chart switch (`api.chart` + `ui/`): red / green candles, Bollinger bands, trend channel, EMA 20 / 50, MACD, volume, where the trailing stop started (tool **Trailing stop**), each with an on/off button; auto zoom of the price scale and zoom / move by hand |
| view-orbit | yes | the Orbit chart of the Portfolio view (`api.panel` `portfolio-chart` + `ui/`; no tab; an amber ring on a position whose trailing stop is on (tool **Trailing stop**); Fast / Slow average buttons draw the strategy's two lines as their own orbits (named like the strategy's lines, in the Portfolio view the names all assets share (`status.symbols[].lines`) else Fast line / Slow line, each position's own in its card; under an asset with zoom and Pause in the chart switch row as the chart's `Legend`); zoom + / − / Fit, wheel (only over a position or an asset) and drag, orbits widen into ellipses when zoomed in (`stretchOf`): `ui/zoom.js` (the shown part of the drawing = the SVG viewBox: the 600 x 600 orbit centred in a wider 5 : 3 frame that fills the panel; a zoomed view keeps that shape) and `ui/useZoom.js`): open positions as planets on four rings (stop, buy price, fees covered, take-profit; placed in proportion: stop to buy price, then buy price to take-profit; the fees ring bends to each position's own break-even (`feeRadius`, `feeRingAt`): far out for big fees, next to the buy ring for 0% fees or none known; green in profit, amber in profit before the fees are covered, red at a loss), watched assets around the middle ring at their price when the view was shown; the same orbit for the shown asset alone in the chart switch (`api.chart` `orbit`, order 3, `oneAsset`); its `ui` `settings` (how to read it, Lightning, Tail, Speed) and `recap`; the past prices behind the tails (`onTrader` + `GET /api/orbit/tails`, handle `priceHistory`); in the Portfolio view tails (price and averages) on open positions only, watched assets' tails in the chart-switch Orbit; and the orbit preview in the Open a position form (`api.panel` `open-position`, the same four fixed rings with their prices, `ui/preview.js`); the last signal in the card and in a gray asset's hover text (`ui/lastSignal.js`: the newest of `status.symbols[].signalSeen`, the position's `openedBy` and its `signalLog`); its geometry `ui/orbit.js` is tested in its `test/` |
| live-twin | no | paper vs real money: a paper twin of each real-money trade (a real short gets a paper short, `pair.short`, compared mirrored; its own paper account, opened at the signal price with the paper slippage, fee, stop and targets, fed the same prices; the core `PaperExecutor` with a quiet `logger`), compared per unit (`compare.js`); a trade that differs more than the limits (settings section `liveTwin` `{ pricePct, feePts, pnlPts, alert }`) is marked **Paper ≠ real** in the Portfolio table and Inspect says why (slippage or a late fill, fee rate, stop gap, an exit only one made, a failed real order). Status field `liveTwin`, `GET /api/live-twin`, saved key `liveTwin`, optional alert per flagged trade. Display only |
| tax-italy | no | Italian taxes for a resident who declares on their own (regime dichiarativo): `rules.js` (categories, baskets, rates by year, sources, open points; checked on `RULES_CHECKED`), `currency.js` (trade currency, Italian tax day and year), `lots.js` (real sales paired with their buy, gain in euro at the buy-day / sell-day rates, both fees as costs; a real short (`short: true`) = one lot, sold at the open and bought back at the close, taxed in the closing year, `short` on the lot and the holding, `realSalesNow` buys an open short back; paper sales as a what-if; `buyRate` / `sellRate` = `{ rate, day, asked }`, a lot without a rate gets `missing` + `rateNeeds`), `ecb.js` (ECB Data Portal address `ecbUrl`, CSV reader `parseEcbCsv` by column name, euro per unit = 1 / ECB rate, `fetchEcbRates`: 404 = no rates), `rateBook.js` (`RateBook`: `data/tax-italy-rates.json`, memory only in demo; `lookup` = the day's rate or the nearest earlier day within `LOOKBACK_DAYS` 10 (TUIR art. 9 c. 2), none past the downloaded days or today before the ECB publishes; `update(needs)` downloads only what lots wait for, from 10 days before the first to today, at most every 10 minutes unless forced), `carry.js` (`applyCarry(reports, earlier)`: years in order, a basket's net loss reduces the same basket's gains of the next `CARRY_YEARS` 4 years, oldest first, never in its own year; a year with no rate (crypto before 2023) carries nothing, with a note; `CARRY_BASKETS` diversi / crypto / emt, ETF gains never; baskets get `used` / `taxable` / tax recomputed, the report `lossesLeft` `{ basket, from, left, until }` and `expired`; the plugin builds every year from the first trade or earlier loss up to the one asked), `holdings.js` (`realHoldings`: one holding per real buy, ended by its sale or open; `partInYear`: the days held in a year, Italian days, both ends counted, an open holding in the running year counted to 31 December as an estimate), `prices.js` (`PriceBook`: the 31 December close = the last daily candle starting on that day or in the 10 days before, from core `exchange/data.js` `fetchClosedCandles` read only; found prices saved in `data/tax-italy-prices.json`, memory only and nothing downloaded in demo mode; a failed try again after 10 minutes), `duties.js` (as the Agenzia delle Entrate's Redditi PF 2026 instructions, Fascicolo 2, quadro RW: `platformOf` = setting > `PLATFORM_COUNTRIES`; `botLines`: column 7 = the buy or the last 31 December, column 8 = the sale, today's price in the running year, or 31 December, in euro at the monthly average rate of the month (`rateBook.js` `monthAverage`: the mean of the month's ECB quotes, only once the month is over, `partial` for the running year; a month is asked for by its first and last day (`monthNeeds`; today while it runs), so a download that stopped mid-month is completed); duty = rate x column 8 x days / days in the year: IVAFE `dutyRates.ivafe` 0.2%, `ivafeHaven` 0.4% for a platform marked `haven` from 2024, crypto tax `ivca` 0.2% from 2023; code by category (`rwKindOf`: shares 2, ETFs / ETCs 4, CFDs / forex 9 = monitoring only, no IVAFE, unless `ivafeOnContracts`, crypto 21); a platform marked `italian` left out; a missing price or rate = not counted with `needs`; `manualLines`: holdings entered by hand x share; current accounts with the same label = one bank: average balances x share added up, over 5,000 € each pays `accountFlat` 34.20 € x share x days and its column 8 is that total; out of quadro RW when all accounts' highest values stay at 15,000 € or less and no IVAFE is due; `dutiesReport`: totals, `pay` (nothing when a duty's year total is `MIN_PAYMENT` 12 € or less), `rw` lines), `export.js` (CSV for an adviser: `;` between fields, decimal comma, UTF-8 mark, text starting with = + - @ gets a ' so a spreadsheet never runs it; `tradesCsv` the sales (last columns: tax share, after tax), `holdingsCsv` the RW lines), `afterTax.js` (profit after tax: `taxShares(report)` = each counted sale's `taxShare` (its basket's tax shared among the basket's winning sales by their gains, the last one takes the rounding, so the parts add up to the tax; null without a rate), `taxSaved` on a losing sale (its loss x the rate, at most the basket's gains that year), `afterTax`; `yearAfterTax(report, { duties })` = `{ profit, incomeTax, duties, taxes, afterTax, taxPct, counted, notCounted }` with the duties to pay (after the 12 € rule); `openEstimate(before, after)` = the running year's report with the open positions sold now minus without (`extraTax`, so this year's losses and those carried in count), the sales from `realSalesNow` (each open real buy at the last price, sell fee at the buy fee's rate, rate of today or the latest day before) / `paperSalesNow` (paper `pnl` after both fees, no slippage), marked `estimate: true` by `lots.js`; their rates, buy day and today, are downloaded like the trades'; a paper position in another currency keeps its entry exchange rate), `backtestTax.js` (taxes in a strategy comparison, pure so the dashboard part runs it in the browser on the comparison shown: `runTax(closed, category, settings)` = the core comparison's `closed` sales as lots of the asset's category, one `yearReport` per Italian tax year from the first sale to the last, `applyCarry` year by year (losses carried 4 years within the test) -> `{ profit, tax, afterTax, years: [{ year, net, tax, used, noRate }], lossLeft, noRate }`; `comparisonAfterTax(latest, category, settings)` = every row and the `benchmark`, sorted by profit after tax, `firstBefore` / `firstAfter`, null without `closed` lists (an older file); the test's money taken as euro, the tax taken off at the end, year-end duties left out), `year.js` (`lotBasket`; `yearReport`: netted per basket, ETF gains apart, crypto apart unless `cryptoLossesOffsetOthers`, tax at the year's rate, losses to carry forward, trades not counted with the reason); settings section `taxItaly` `{ includePaper, categories, rates, cryptoLossesOffsetOthers, stablecoinSwapTaxable, downloadRates, earlierLosses, ivafeOnContracts, dutyRates, platforms, holdings, rwCodes }` (`downloadRates` on by default; `ivafeOnContracts` off; `dutyRates` `{ ivafe, ivafeHaven, ivca, accountFlat }`; `platforms` `{ venue: { country, italian, haven } }`; `holdings` = `[{ kind: account | product | crypto, year, label, country, startValue, endValue, days, sharePct, haven, averageBalance, maxValue }]` holdings outside the bot, the whole list per save; `rwCodes` `{ account, stock, fund, contract, product, crypto }` codes changed for a later year, or null; `earlierLosses` = `[{ basket, year, amount }]` losses declared in earlier returns, real money only, the whole list per save, a year after the current one refused), status field `taxItaly` (with `afterTax`), `GET /api/taxes` (with `afterTax` = `{ year, sales, open }` (`open` only in the running year), `exchangeRates`: source, downloaded ranges, error, `off` = why not downloaded), `duties` = the year's IVAFE / IVCA and quadro RW lines (real money), `GET /api/taxes/export?year=&money=&part=trades|holdings` (a CSV file), `POST /api/taxes/rates` (download now, the 31 December prices too; refused in demo mode or while off), rates checked at the start and every 6 hours, the **Taxes** tab (`api.tab`, only where the api has tabs; the After tax block `ui/AfterTaxPanel.jsx` (helpers `ui/afterTaxText.js`) and the Tax share / After tax columns of the counted sales; the held-abroad part `ui/DutiesPanel.jsx` with the two CSV downloads, sent with the dashboard token; the panel `backtest-result` under the comparison = `ui/BacktestTax.jsx` (the asset's category from `GET /api/taxes` `assets` and `categoriesSet`, the settings from `GET /api/settings`; words in `ui/backtestText.js`: `pctText`, `yearsText`, `firstNote`); the Settings part `ui/DutySettings.jsx`: platforms (country, Italian intermediary, tax haven), holdings outside the bot, duty rates, quadro RW codes; pure helpers `ui/dutyText.js`). Display only |
| stop-display | yes | the stop the bot really sells at now (trailing / raised): rising line on the chart, current stop in the Portfolio table and properties, "Sells now at" in Telegram /info; each switchable in its settings dialog; display only |

## Which calls the core uses already

| Call | Used by the core since |
|---|---|
| route, `GET /api/plugins` | now |
| addVenue, addStrategy, addSignals | now (addStrategy by the strategy plugins; addSignals by `signals`; addVenue first by `venue-etoro`) |
| configCard | now (first used by `venue-etoro`) |
| beforeEntry, setting, onTrader | now (first used by `market-close`) |
| notifier, setting `restore` | now (first used by `notify-email`) |
| status, saved | now (first used by `daily-summary`) |
| chatCommand | now (Telegram commands of plugins) |
| chatInfo | now (first used by `stop-display`) |
| direction, leverage | now (first used by `trade-cfd`) |
| liveOrder | now (first used by `live-twin`) |
| tab (with `ui/index.jsx`) | now (first used by `view-orbit`, which moved to the panel `portfolio-chart`) |
| panel `portfolio-chart` (with `ui/index.jsx`) | now (first used by `view-orbit`) |
| chart (with `ui/index.jsx`) | now (first used by `chart-line`) |
| panel `open-position` (with `ui/index.jsx`) | now (first used by `view-orbit`) |
| panel `portfolio-trade` (with `ui/index.jsx`) | now (first used by `trade-history`; gets `trade` = a closed row of `client/src/ledger.js` and `onBack`) |
| panel `backtest-history`, event `backtest` | now (first used by `backtest-history`) |
| panel `backtest-result` | now (first used by `tax-italy`) |
| afterExit, on/emit, connection, command | registered now; the core starts calling them in the pull request that moves the first feature using each |
