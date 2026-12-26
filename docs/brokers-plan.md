# Plan: Interactive Brokers, Saxo and Webull, plus a Configuration tab

This plan was written before the code. Every endpoint, field and flow below was read from the
official documentation on 2026-12-07; the pages are cited. Anything not verified is marked
**UNVERIFIED** and is either left configurable or cut from scope instead of guessed.

## 1. What exists today

- Prices: `src/feeds/pollingFeed.js` polls `fetchClosedCandles` (`src/exchange/data.js`), which
  picks ccxt, Alpaca (`src/exchange/stocks.js`) or OANDA by `asset.type`. Stocks are only polled
  while the Alpaca clock says the market is open.
- Paper account: `src/executor/paper.js`, in one currency (dollars), fees as a share of the trade
  value plus US regulatory sell fees.
- Real money: `src/live/liveDesk.js` drives a broker object (`src/live/brokers.js`: `CryptoBroker`,
  `AlpacaBroker`) through `check, buy, sell, placeStop, cancel, order, held, freeCash, minCost,
  quoteOf, marketOpen`. Its rules: `LIVE_TRADING=true`, per-asset switch, `LIVE_MAX_ORDER`,
  `LIVE_MAX_POSITIONS`, `LIVE_MAX_DAILY_LOSS`, a stop order on the exchange after every buy (sold
  again if it cannot be placed), a reconcile loop every 30 s and the panic button.

## 2. One broker interface

`src/brokers/interface.js` documents it and `assertBroker()` checks an object implements it
(used by the tests for every broker, fakes included).

```
Market data (no keys for trading needed where the broker allows)
  candles(asset, timeframe, { limit, since })  -> [{ timestamp, open, high, low, close, volume }]  oldest first
  lastPrice(asset)                             -> { price, delayed: boolean }
  clock(asset)                                 -> { isOpen, nextOpen|null }
  search(text)                                 -> [{ spec, symbol, exchange, currency, name }]
  lookup(asset)                                -> { symbol, exchange, currency, ...broker ids }
  account()                                    -> { currency, cash, totalValue, fx: { [ccy]: rateToAccount } }
  testConnection()                             -> { ok, detail }        read-only
Trading (the methods LiveDesk already calls)
  check, buy(symbol, cost, refPrice), sell(symbol, qty), placeStop(symbol, qty, stop),
  cancel(symbol, id), order(symbol, id), held(symbol), freeCash(symbol), minCost(symbol, price),
  quoteOf(symbol), marketOpen(symbol), openOrders()
```

LiveDesk is not changed in its rules. It only gets the three venues in `getBroker`, their key
names in `hasLiveKeys`/`liveKeyNames`, and Webull's extra confirmation (section 6).

## 3. Asset ids

| Id | Meaning |
|---|---|
| `ibkr:AAPL` | IBKR, SMART routing, USD |
| `ibkr:SAP@IBIS` | IBKR, exchange code `IBIS`, currency read from the contract details |
| `ibkr:SAP@IBIS/EUR` | same, currency written out (needed when the symbol trades in several currencies on that exchange) |
| `saxo:AAPL:xnas` | Saxo's own symbol format (`Symbol` in `/ref/v1/instruments`, e.g. `GEN:xcse`); currency from the instrument |
| `webull:AAPL` | Webull US stock, USD |

The text after `@` is the broker's own exchange code. `XETRA` is the exchange's public name; IBKR's
code for it is `IBIS` (verified: "Xetra (IBIS)" on https://www.interactivebrokers.ie/en/pricing/commissions-stocks.php).
The instrument search fills in the code for any other exchange.
When an asset is added from the dashboard search, the full id (with currency) is saved.

## 4. Currencies

- New setting `ACCOUNT_CURRENCY` (`USD` default, `EUR` supported): the paper account, the
  account value and every account total are kept in it.
- Prices stay in the instrument currency on the chart, tables and alerts.
- A position in another currency is converted at the broker's rate when it opens and when it is
  valued or closed: IBKR `$LEDGER` / account values, Saxo `InstrumentToAccountConversionRate`
  (precheck), Webull is USD only. If no rate is known, buys of that asset are refused with a
  plain reason rather than assuming 1:1.
- The FX conversion cost is added to the fee shown for that asset (`IBKR_FX_FEE_PCT`,
  `SAXO_FX_FEE_PCT`; see fees below).
- Real money does not convert currencies: a real IBKR buy of a USD stock needs USD cash in the
  IBKR account (`$LEDGER:USD`), otherwise it is refused with "convert EUR to USD in IBKR first".
  Saxo converts on its side and reports the rate; that is used.

## 5. Interactive Brokers (TWS API through IB Gateway or TWS)

Library: **@stoqey/ib 1.6.15** (MIT, published 2026-11-10 per the npm registry, `engines: node >=18`,
loads and runs on Node 22.23 here). It is a port of IBKR's official Java client 10.32.01 and offers
`IBApiNext` with promise/observable calls (`getHistoricalData`, `getContractDetails`,
`getMatchingSymbols`, `placeNewOrder`, `getAllOpenOrders`, `getAccountSummary`). Its README notes
it does not implement IBKR's newer Protobuf protocol. Sources: https://github.com/stoqey/ib,
https://registry.npmjs.org/@stoqey/ib. The alternative, IBKR's Client Portal Web API, needs a
separate gateway login and is not what was asked.

Verified (https://interactivebrokers.github.io/tws-api/, IBKR's static TWS API reference; it says
the IBKR Campus pages are now the primary docs, which render only in a browser):
- Ports: TWS live 7496, paper 7497 (`initial_setup.html`); IB Gateway live 4001, paper 4002
  (stoqey README and its typings; **UNVERIFIED** on an IBKR page). Client id distinguishes up to
  32 clients; a used id drops the connection (`connection.html`).
- Daily restart: TWS/IBGW are designed to restart daily; with auto-restart they run Sunday to
  Sunday, then need a new login (`initial_setup.html`). Codes 1100 (lost), 1101 (restored, data
  lost: resubscribe), 1102 (restored, data kept), 2110, 504 not connected, 502 cannot connect
  (`message_codes.html`). The adapter reconnects with backoff and resubscribes after 1101.
- Pacing: 50 messages/s (code 100); historical data: no identical request within 15 s, no 6+
  requests for the same contract within 2 s, at most 60 requests in 10 minutes, at most 50 open
  (`historical_limitations.html`). The adapter keeps one queue with at least 10.5 s between
  historical requests, caches bars per candle and takes the live price from streaming market data.
- Market data types 1 live, 2 frozen, 3 delayed, 4 delayed frozen; requesting 3 returns live data
  when subscribed and 15–20 min delayed data otherwise (`market_data_type.html`). Codes 354 / 10090
  / 10186 / 10197 explain missing subscriptions; the price is flagged "delayed" in the dashboard.
- Contracts: `SMART` plus `primaryExch` (`basic_contracts.html`); `reqContractDetails` gives
  `tradingHours`, `liquidHours`, `timeZoneId` (`contract_details.html`); the `liquidHours` format
  (`20180323:0930-20180323:1600;...`, older `20090507:0700-1830,1830-2330;20090508:CLOSED`) is on
  `classIBApi_1_1ContractDetails.html` and drives the market clock; `reqMatchingSymbols`
  returns up to 16 matches, one call per second at most (`matching_symbols.html`).
- Orders: `MKT` and `STP` with `auxPrice` (`basic_orders.html`), `GTC`. **Fractional orders cannot be
  placed via the API** (codes 10243, 10248), so IBKR buys whole shares only.
- Account: `reqAccountSummary` tags (`NetLiquidation`, `TotalCashValue`, `AvailableFunds`...) and
  `$LEDGER` / `$LEDGER:EUR` per currency with `CashBalance` (`account_summary.html`).
- Currency rate: the IDEALPRO `CASH` contract (`basic_contracts.html`, "FX Pairs"), mid of bid/ask.
- Commissions (Germany, same page): fixed SmartRouting 0.05% min EUR 3.00; tiered 0.05% min EUR 1.25,
  max EUR 29.00. US: fixed USD 0.005/share min USD 1.00, tiered USD 0.0035 min USD 0.35, both at most
  1% of the trade value. Third-party exchange and clearing fees on tiered are not modelled.
- Commissions (https://www.interactivebrokers.ie/en/pricing/commissions-stocks.php): US Fixed
  USD 0.005/share, min USD 1.00; Austria example 0.05% of trade value, min EUR 1.25 (tiered);
  FX spot 0.20 bps, min USD 2.00 (https://www.interactivebrokers.com/en/pricing/commissions-spot-currencies.php).
  Defaults use these; Germany and other markets are configurable (**UNVERIFIED** per exchange).
  Real fills use the commission IBKR reports (`commissionReport`).
- **UNVERIFIED**: anything specific to the IBKR Ireland entity (API and paper accounts are assumed
  the same as other entities; the user's account will tell).

## 6. Saxo (OpenAPI)

Verified (https://www.developer.saxo/openapi/learn/...):
- Environments (`/environments`): SIM REST `https://gateway.saxobank.com/sim/openapi`, auth
  `https://sim.logonvalidation.net`; LIVE REST `https://gateway.saxobank.com/openapi`, auth
  `https://live.logonvalidation.net`. App keys differ per environment. 24-hour tokens from the
  portal work in SIM only.
- OAuth code grant (`/oauth-authorization-code-grant`): `GET {auth}/authorize?response_type=code&client_id&state&redirect_uri`;
  `POST {auth}/token` with HTTP Basic `client_id:client_secret`, form `grant_type=authorization_code&code&redirect_uri`;
  response `access_token, expires_in (1200), token_type, refresh_token, refresh_token_expires_in (2400)`;
  refresh with `grant_type=refresh_token&refresh_token&redirect_uri`. The redirect is
  `http://localhost:<PORT>/api/saxo/callback`, `state` is random and checked.
- Rate limits (`/rate-limiting`): 120 requests/min per session per service group, 1 order/s,
  429 when exceeded, headers `X-RateLimit-<dimension>-Remaining/-Reset`; identical order requests
  within 15 s are refused with 409 unless `x-request-id` differs.
- Reference (https://www.developer.saxo/openapi/referencedocs/...): `/ref/v1/instruments?Keywords&AssetTypes=Stock`
  (`Identifier` = Uic, `Symbol`, `CurrencyCode`, `ExchangeId`, `Description`);
  `/ref/v1/instruments/details/{Uic}/{AssetType}` (`AmountDecimals`, `MinimumTradeSize`, `TickSize`, `SupportedOrderTypes`);
  `/trade/v1/infoprices?Uic&AssetType&FieldGroups=Quote,PriceInfoDetails,InstrumentPriceDetails`
  (`Quote.Bid/Ask/Mid/DelayedByMinutes`, `PriceInfoDetails.LastTraded`, `InstrumentPriceDetails.IsMarketOpen`);
  `/chart/v3/charts?Uic&AssetType&Horizon&Count&Mode&Time` (`Data[].Time/Open/High/Low/Close/Volume`, `ChartInfo.DelayedByMinutes`, Horizon in minutes);
  `/port/v1/accounts/me` (`AccountKey`, `Currency`, `FractionalOrderEnabled`); `/port/v1/balances/me`
  (`CashAvailableForTrading`, `TotalValue`, `Currency`); `/port/v1/positions/me`;
  `POST /trade/v2/orders` (`AccountKey, Uic, AssetType, BuySell, Amount, OrderType Market|StopIfTraded, OrderPrice, OrderDuration{DurationType DayOrder|GoodTillCancel}, ManualOrder`);
  `POST /trade/v2/orders/precheck` with `FieldGroups: ["Costs"]` (`Cost.Commission`, `EstimatedTotalCost`, `InstrumentToAccountConversionRate`);
  `DELETE /trade/v2/orders/{OrderIds}?AccountKey`; `/port/v1/orders/me` (open orders only);
  `/cs/v1/audit/orderactivities?OrderId&EntryType=Last` (`Status` Placed/Fill/FinalFill/Cancelled/Expired..., `FilledAmount`, `AveragePrice`) for finished orders.
- `ManualOrder` is documented as "whether order is placed automatically or manually"; the bot sends `false`.
- Amount is in shares for stocks (`AmountType` CurrencyAmount is "only supported on MutualFunds"),
  so Saxo buys whole shares. Fractional trading (`FractionalOrderEnabled`) is cut from scope.
- Streaming is not used at first: prices are polled within the limits above.
- Paper fees: Saxo's commission and currency conversion prices depend on the account tier and market and
  were not verified from a Saxo price page, so they are settings (`SAXO_COMMISSION_PCT` 0.0008,
  `SAXO_COMMISSION_MIN` 2, `SAXO_FX_FEE_PCT` 0.0025), shown as estimates. Real orders record the
  `Cost.Commission` of the precheck. **UNVERIFIED defaults.**
- Login routes: `POST /api/oauth/saxo/login` (token, Origin, rate limit) returns the authorize address;
  `GET /api/oauth/saxo/callback` checks the one-time `state` (10 minutes), stores the tokens encrypted
  and shows a plain page without them; `POST /api/oauth/saxo/logout`.
- Tokens are kept only in the encrypted secrets file, refreshed 60 s before expiry with one
  refresh at a time; a failed refresh asks for a new login in the Configuration tab.

## 7. Webull (OpenAPI, HTTP)

Verified (https://developer.webull.com/apis/docs/..., markdown versions listed in
https://developer.webull.com/apis/llms.txt):
- Markets: US stocks/ETFs only, account currency USD (`about-open-api`, `reference/account-balance`).
- Hosts (`sdk`): production `api.webull.com`, test `api.sandbox.webull.com`.
- **A sandbox does exist**, contrary to the brief: "PaperTrade (sandbox) Trading API application is
  approved automatically" with resettable sandbox accounts and 15-minute delayed data
  (`authentication/IndividualApplicationAPI`, `market-data-api/overview`). Production credentials
  do not work in the sandbox and vice versa. The bot supports it as Webull's test mode.
- Signing (`authentication/signature`): headers `x-app-key, x-timestamp (YYYY-MM-DDThh:mm:ssZ),
  x-signature, x-signature-algorithm HMAC-SHA256, x-signature-version 1.0, x-signature-nonce,
  x-version v3`; sorted `query + signing headers + host`, `path&str1[&UPPER(SHA256(body))]`,
  URL-encoded, `base64(HMAC-SHA256(app_secret + "&", ...))`. The page's worked example is a test.
  The reference pages also list an `x-app-secret` header; the signature page says the secret is
  never sent. The bot never sends it.
- 2FA token (`authentication/token`): if enabled, `POST /auth/tokens/create`, approve in the app
  within 5 minutes, then send `x-access-token`; invalid after 15 days unused. Stored encrypted.
- Endpoints: `GET /trading/accounts/list`, `GET /trading/assets/balances/get?account_id`,
  `GET /trading/assets/positions/list?account_id`, `GET /trading/instruments/stocks/profiles/list?category=US_STOCK&symbols`,
  `GET /market-data/stocks/snapshots/list?symbols&category`, `POST /market-data/stocks/bars/list`
  (`timespan M1..M240/D`, `count` ≤ 1200), `POST /trading/orders/place` (`account_id, new_orders[{client_order_id,
  combo_type NORMAL, symbol, instrument_type EQUITY, market US, order_type MARKET|STOP_LOSS, side,
  quantity, entrust_type QTY, time_in_force DAY|GTC, stop_price, support_trading_session CORE}]`),
  `POST /trading/orders/cancel`, `GET /trading/orders/get?account_id&client_order_id`
  (`status PENDING|SUBMITTED|CANCELLED|FILLED|FAILED|PARTIAL_FILLED`, `filled_quantity`, `filled_price`, `commission`, `fees`),
  `GET /trading/orders/open-orders/list`.
- Rate limits (`rate-limits`): per app key and endpoint, e.g. snapshots 300/60 s (sandbox 30/60 s); 429 when exceeded.
- Real-time US quotes need a separate OpenAPI market data subscription (`market-data-api/overview`).
- Webull accepts fractional quantities, but stop orders on fractional quantities are not documented,
  so the bot buys whole shares (keeps the exchange stop reliable).
- **UNVERIFIED / likely blocking for an account in Italy**: the SDK README lists a "Webull EU" broker,
  but `developer.webull.eu` was not readable and every page read describes the US entity. The host
  is configurable (`WEBULL_HOST`); nothing EU-specific is assumed.
- Real money on Webull needs typing `WEBULL REAL MONEY` in the switch dialog, and the dashboard
  warns to start with the smallest amount.
- Token API (`reference/create-token`, `reference/check-token`): `POST /auth/tokens/create` (no body) and
  `POST /auth/tokens/check {token}` return `{token, expires_at, status PENDING|NORMAL|INVALID|EXPIRED}`.
  The card has "Create 2FA token" buttons; the token is saved encrypted and sent as `x-access-token`.
- Market hours: the trade calendar endpoint is part of the broker (sell-side) API, not the individual
  one, so the bot uses the regular US session 9:30-16:00 New York, Monday to Friday. **Exchange holidays
  are not known**: on a holiday a market order is refused by Webull and the bot reports it.
- The signature code is tested against the worked example on the signature page
  (`WmKFpDtQMSUhCYjmgA66EX5dQo+pS4qOwu3Kl0tb6KU=`).
- Paper fees: commission per order is a setting (`WEBULL_COMMISSION_PER_ORDER`, default 0, **not verified**
  from a Webull price page); the US SEC/TAF sell fees already modelled for dollar stocks apply.
  Real fills record `commission.actual_commission` plus `fees[].actual_value`.
- Webull has no currency conversion API: with `ACCOUNT_CURRENCY=EUR` the USD rate comes from IBKR or Saxo
  when one of them is used; without a rate, buys are refused.

## 8. Configuration tab and secrets

- Storage: `data/secrets.enc.json`, AES-256-GCM, key from **scrypt** (Node's built-in `crypto`,
  N=2^15, r=8, p=1) on a master password, random salt and IV, a header authenticated as AAD so
  any change to the file is detected. The master password is entered on the dashboard's Unlock card
  after each start (no terminal prompt) and only the derived key stays in memory.
- OS keychain considered and not used: `keytar` is no longer published (last release 2022-02),
  `@napi-rs/keyring` is maintained (2026-10) but needs a native build and a desktop keyring
  service, which headless Linux and this cloud setup do not have. One portable path is safer.
- Priority: saved value > `.env` > not set, shown per field. `.env` keeps working.
- The API never returns a saved secret: only `{ set, source, hint }` (last 4 characters for values
  of 12+ characters). A redaction layer in the logger replaces any known secret value.
- Writes need `DASHBOARD_TOKEN` when one is set; saving secrets is refused when `HOST` is not a
  loopback address and no token is set; `Origin` must be the dashboard's own; writes are limited
  to 30 a minute, unlock attempts to 5 a minute.
- `LIVE_TRADING` is not in the tab. Saving never turns on real money.
- "Export to .env" needs the typed confirmation `EXPORT` and warns that it writes plain text.

## 9. Out of scope (and why)

- Fractional shares on IBKR (API refuses them) and Saxo (stocks are traded in whole shares via `Amount`).
- Automatic currency conversion orders for real money (IBKR `IDEALPRO` orders were not part of the
  verified pages; the bot refuses instead).
- Saxo streaming and Webull MQTT streaming (polling is within the documented limits).
- Webull EU (not verifiable, see above).

## 10. eToro (public API, plugin `venue-etoro`)

Sources: eToro's developer guides (`llms-full.txt` from the eToro API portal, read December 2026) and the eToro
API skill file (mcp.public-api.etoro.com/skill). The API reference pages themselves could not be opened from
the build machine, so the points below marked **unverified** come from examples, not from a schema.

Verified in the guides:
- Base `https://public-api.etoro.com`; reads on `/api/v1`, order execution on `/api/v2`.
- Headers `x-api-key`, `x-user-key`, `x-request-id` (a new UUID per request). Demo and real use separate key pairs.
- Limits per user key over one minute: 60 reads, 20 writes; 429 with `Retry-After`.
- `GET /api/v1/me` (profile, scopes, `realCid`, `demoCid`). Its spec (route catalog, December 2026) accepts any one of
  `etoro-public:real:read`, `demo:read`, `real:write`, `demo:write`, `user-info:read`; `market-data:read` is a separate
  grant, so a key with prices only gets 403 here. The Test connection says which permission the key lacks.
- `GET /api/v1/market-data/search` with `internalSymbolFull` or `searchText`, a required `fields` list
  (`instrumentId,internalSymbolFull,displayname`), `pageSize`; answer under `results`.
- `GET /api/v1/market-data/instruments/rates?instrumentIds=`.
- The full list (from the route catalog of eToro's MCP server, API v1.459.0): `GET /api/v1/market-data/instruments` with
  `instrumentTypeIds` (also `exchangeIds`, `instrumentIds`), answer `instrumentDisplayDatas[{ instrumentID, instrumentDisplayName,
  instrumentTypeID, exchangeID, symbolFull, isInternalInstrument, ... }]`, used first. The search route returned an empty list on a
  user's account without a search filter, so it is only the fallback: `GET /api/v1/market-data/search` pages with
  `pageSize` / `pageNumber`, `sort` (`-popularityUniques7Day`), answer `{ page, pageSize, totalItems, items }`, item fields such as
  `instrumentTypeID`, `internalExchangeName`, `isHiddenFromClient`, `isDelisted`, `isBuyEnabled`, `currentRate`;
  `GET /api/v1/market-data/instrument-types` -> `instrumentTypes[{ instrumentTypeID, instrumentTypeDescription }]`.
  Market-data reads share one quota of 120 a minute.
- `GET /api/v2/market-data/instruments?symbols=` (also `instrumentsIds`, `type`, `exchangeId`, `pageSize`, `pageToken`):
  `{ results: [{ instrumentId, displayName, type, symbol, exchangeId }], pagination }`. Used when the search does not find a
  symbol: on a user's account the search missed BATL and COOT, which the full list has.
- `GET /api/v1/market-data/instruments/{id}/history/candles/{asc|desc}/{interval}/{count ≤ 1000}`, e.g. `.../desc/OneDay/30`.
- Portfolio: demo `/api/v1/trading/info/demo/portfolio`, real `/api/v1/trading/info/portfolio`;
  P&L: demo `/api/v1/trading/info/demo/pnl`, real `/api/v1/trading/info/real/pnl`.
- Orders: demo `POST /api/v2/trading/execution/demo/orders`, real `POST /api/v2/trading/execution/orders`, body
  `{ action: 'open', transaction: 'buy', instrumentId, orderType: 'mkt', amount, leverage: 1, stopLossRate }`; the order runs
  in the background and the answer carries `orderId` / `referenceId`.
- Stop-loss of a position: `PATCH /api/v2/trading/[demo/]positions/{positionId}` with `stopLossRate`, answer 202.

Unverified for the list: the type names (matched as stocks / ETF / crypto, and indices / commodities / currencies for the CFD markets) and the largest page size (the bot asks for 1000).
Unverified for the CFD markets: eToro's symbols for them (`SPX500`, `NSDQ100`, `DJ30`, `GOLD`, `SILVER`, `OIL`, `EUROOIL` (eToro writes EuroOIL), `NATGAS`, `COPPER`, `PLATINUM`, `PALLADIUM`, from eToro's site; `CFD_MARKETS` in `ids.js`) and that they are priced in dollars; a symbol eToro spells differently is simply not listed. Their trading hours (taken as Sunday 17:00 to Friday 17:00 New York).

Unverified (the bot reads them carefully and stops when an answer does not fit, see `replies.js`):
- The exact fields of the rates, candles and portfolio answers (examples disagree: `lastExecution` / `lastPrice`,
  `data.candles` / grouped `candles[].candles`, `positions` / `clientPortfolio.positions`, `instrumentID` / `instrumentId`).
- Candle intervals other than `OneDay` (`OneMinute` ... `FourHours` are tried; a refusal says to use `1d`).
- The balance fields of the P&L answer (`availableBalance`, `credit`).
- The close route (`POST /api/v1/trading/execution/[demo/]market-close-orders/positions/{positionId}`) and its answer.
- Fees: 1 or 2 $ per stock order by country and exchange (the bot takes 1; the exact amount for Italy was not confirmed on eToro's own page), nothing on ETFs, 1% on crypto: eToro's published prices, used as a paper estimate.
- Bid and ask: `GET /api/v1/market-data/instruments/rates` as documented, not yet seen with a real key; whether eToro's candles are bid or middle prices is not documented (the paper fills take them as the price between the two).
- Whether a new position appears in the portfolio within 30 s of a market order (the bot waits that long, then reports it
  and does not assume a fill; the stop-loss is sent with the order, so a late fill still has it, but the bot does not follow
  that position: it must be closed on eToro by hand).
- How precisely eToro stores a stop-loss rate (the bot sends 8 significant digits and accepts a read-back within 0.1%, as eToro may round it to the instrument's precision).
- The demo route to cancel an order (`DELETE /api/v2/trading/execution/demo/orders/{orderId}`, the documented real route with
  `/demo`); a refusal is ignored, and the error still says to check eToro.
- The trade history route on the demo account (used for the close rate; else the stop rate or the current price).

Because of these, eToro real money is locked (`demoChecks.js`) until, on the user's own machine, a Test connection on
the demo keys has recognised every answer and one demo trade has gone through buy, stop read back and close.

### Stocks in euro (December 2026)

eToro puts the exchange at the end of the symbol. Seen on eToro's own market pages, priced in EUR: `ENEL.MI`, and `AMZN.EUR` (source of its
price: Xetra). Pages with these endings also exist for `MC.PA`, `ASML.NV`, `SAN.MC`, `KBC.BR`, `EDP.LSB`, `NOKIA.HE`. The `.EUR` ones are US companies
(Apple, Alphabet, Meta, Microsoft, Amazon, Tesla, NVIDIA, Palantir, AMD, Broadcom at launch). Hours from eToro's market hours page: the
same for all these exchanges within minutes. The API has no currency field (rates have a `conversionRate` to dollars), so the bot takes it from the ending
(`euroMarkets.js`). Conversion fee: 0.75% between a local currency account and dollars (eToro's conversion fees page).

Unverified: that the API spells the symbols as the pages do; that every instrument with these endings is in euro (some ETFs could be in
dollars); the hours and the commission of the `.EUR` stocks; whether the 0.75% also applies to a dollar account buying in euro (the bot counts it).
Paper only: `orders` takes the amount in dollars, and the live desk counts in the asset's currency.

Not done: stocks on exchanges in other currencies (London, Zurich, Nordics), forex and CFDs (leverage, short), the WebSocket
stream (message formats differ between guides), OAuth (keys only).

### 10.1 Real CFDs and shorts (route specs read December 2026, catalogue API v1.473.0)

Read from the route specs of eToro's MCP catalogue (`get-route-spec`, no keys needed): `createTradingExecutionDemoOrders`
/ `createTradingExecutionOrders`, `createTradingExecutionDemoMarketCloseOrdersPositionsByPositionId`, `updateDemoPosition`,
`getTradingInfoDemoPortfolio`, `getTradingInfoTradeDemoHistory`, `getInstrumentEligibilityDemo` / `getInstrumentEligibility`.

Verified in the specs:
- Open order (`POST /api/v2/trading/execution/[demo/]orders`): `transaction` is `buy` (long) or `sellShort` (short); `sell` and
  `buyToCover` are listed but refused for now, so positions are closed with the close route. `stopLossRate` is required for
  `sellShort`, for leverage above 1 and for a trailing stop. `leverage` defaults to 1. Exactly one of `symbol` / `instrumentId`
  and one of `amount` / `units` / `contracts`. `settlementType` (`cfd`, `real`, `realFutures`, `marginTrade`) is optional on v2.
  A 200 only means accepted; the result is read with `GET /api/v2/trading/info/[demo/]orders:lookup` (`status.id` 3 filled,
  4 rejected with `errorCode` / `errorMessage`, 1 / 2 / 11 / 12 still in flight; `positionExecutions` lists the positions).
  Writes share 20 a minute.
- Close (`POST /api/v1/trading/execution/[demo/]market-close-orders/positions/{positionId}`): the same route for long and short
  positions; no `UnitsToDeduct` = the whole position; a 200 only means submitted (`orderForClose.orderID`, then
  `GET /api/v1/trading/info/[demo/]close-orders/{orderId}`).
- Stop of a position (`PATCH /api/v2/trading/[demo/]positions/{positionId}`): `stopLossRate`, `stopLossType`, `clearStopLoss`
  (usually not allowed on leveraged positions). The portfolio describes a stop as "worse than the current price": below it for a
  long, above it for a short. Moving a stop deeper than the instrument's maximum moves money from the balance into the margin
  (the bot only ever moves a stop closer, never deeper).
- Portfolio positions carry `isBuy` (false = short), `leverage`, `settlementTypeID`, `stopLossRate`, `isTslEnabled`, `totalFees`
  (overnight fees and dividends in dollars, negative = refund) and `totalExternalFees` (other fees, overnight not included).
- Trade history: `isBuy`, `positionId`, `netProfit` and `fees` (fees not included in `netProfit`).
- Eligibility (`POST /api/v2/trading/info/[demo/]eligibility`, body `{ instrumentIds }` or `{ symbols }`, 20 a minute, "call it
  once and reuse"): per instrument `allowOpenPosition`, `allowClosePosition`, `minPositionExposure`, and `leverageConfigs[]` per
  `settlementType` and `direction` (`long` / `short`) with `leverageValues`, `minPositionAmount`, `allowEditStopLoss`,
  `minStopLossPercentage` / `maxStopLossPercentage` (a share of the position's margin: at 1x the margin is the whole amount, so
  it is the distance from the price). The example answer (an AAPL CFD) allows stops from 5% to 50%, wider than the bot's default
  2% stop-loss.

What this means for real CFD and short orders (built in 2.10.0: `src/live/liveDesk.js`, `eligibility.js`, `broker.js`, `demoChecks.js`; real shorts in the `live-twin` and `tax-italy` plugins too):
- A short opens with `sellShort` and always carries its stop; it closes like a long.
- Before a real CFD or short order the bot reads the instrument's eligibility (kept for the session). No direction at 1x,
  `allowOpenPosition` false, an amount under `minPositionAmount`, or a stop outside `minStopLossPercentage` …
  `maxStopLossPercentage` = the order is refused with a plain reason and nothing is sent. The bot never widens a stop to fit.
- A trailing stop that would come closer than the minimum keeps the exchange stop at the closest allowed level; the bot still
  sells at market itself at its own trailing level, as it does for every real position (`liveDesk.onPrice`).
- Overnight fees (`totalFees`) are read back when a position closes, so real results include them; paper has none. While a
  CFD or short is open, `order()` on its stop also returns them as `carryFee` (the live desk keeps it as the position's
  `carryFee`, shown in the dashboard only). A position closed by eToro's own stop reports, as its close fee, the fees
  last read while it was open (up to 30 s old; the trade history row is not read for fees, its fields are unverified).

Still unverified for these: the exact values eToro gives for each CFD market and for shorts (only the example above), whether
`orders:lookup` is on `/api/v2` for the demo account as named, and the short's close rate in the trade history. The demo checks
(`demoChecks.js`) will require a demo short and a demo CFD round trip before real money, for the same reason as the long one.
