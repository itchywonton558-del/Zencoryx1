# Live verification log — session `arena-d3f63fdc` (2026-12-14)

Everything below was executed **live** against the Kalshi **demo** environment from the deployed
Supabase Edge Function `engine` (`https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/engine`)
using the signed request scheme from the official docs. Raw responses were fetched and read by the
session; nothing in this file is inferred.

Official references used for each row:

- Environments & base URLs — https://docs.kalshi.com/getting_started/api_environments
- Request signing (Ed25519, `timestamp + METHOD + path` without query) — https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
- Markets — https://docs.kalshi.com/api-reference/market/get-markets
- Orderbook — https://docs.kalshi.com/api-reference/market/get-market-orderbook
- Candlesticks — https://docs.kalshi.com/api-reference/market/get-market-candlesticks
- Trades — https://docs.kalshi.com/api-reference/market/get-trades
- Balance — https://docs.kalshi.com/api-reference/portfolio/get-balance
- Positions — https://docs.kalshi.com/api-reference/portfolio/get-positions
- Fills — https://docs.kalshi.com/api-reference/portfolio/get-fills
- Orders — https://docs.kalshi.com/api-reference/orders/get-orders
- Settlements — https://docs.kalshi.com/api-reference/portfolio/get-settlements
- Create order V2 — https://docs.kalshi.com/api-reference/orders/create-order-v2
- Cancel order V2 — https://docs.kalshi.com/api-reference/orders/cancel-order-v2

## Backend deployment (verified live)

| Item | Value | Evidence (fetched live) |
|---|---|---|
| Engine function | `engine` (ACTIVE, verify_jwt=false) at `https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/engine/status` | `/status` → `{"ok":true,"service":"zencoryx1-kalshi-engine","kalshi":{"key_configured":true,"key_imported":true},"supabase":{"reachable":true},"engine_secret_set":true}` |
| Signed key import | Ed25519 PKCS#8 imported in WebCrypto; key id shown masked `6a77cab2…` | `/status` (no secret exposed) |
| Existing proxy | `kalshi` function (`/functions/v1/kalshi/selftest`) 6/6 signed probes ok (from preview sessions) | https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/kalshi/selftest |
| Database | Supabase project `feaxzaenefobyfiuyyur` (Postgres), schema v1 applied via `create_migration` + `execute_query` (10 tables) | tables: tracked_event, tracked_market, price_tick, alert, sim_trade, demo_order, resolution, engine_run, engine_config, event_rank |

## Signed demo account (verified live 2026-12-14T23:38Z)

| Call | Result | Official source |
|---|---|---|
| `GET /portfolio/balance` (signed) | HTTP 200 · `balance: 257000` cents · `balance_dollars: "2570.0000"` · `portfolio_value: 0` | https://docs.kalshi.com/api-reference/portfolio/get-balance |
| `GET /portfolio/positions` (signed) | HTTP 200 · `market_positions: []`, `event_positions: []` (before the order) | https://docs.kalshi.com/api-reference/portfolio/get-positions |
| `GET /portfolio/fills` (signed) | HTTP 200 · `fills: []` (before the order) | https://docs.kalshi.com/api-reference/portfolio/get-fills |
| `GET /portfolio/orders` (signed) | HTTP 200 · `orders: []` (before the order) | https://docs.kalshi.com/api-reference/orders/get-orders |
| `GET /portfolio/settlements` (signed) | HTTP 200 · `settlements: []` | https://docs.kalshi.com/api-reference/portfolio/get-settlements |

## Demo order executed through the engine (verified live)

| Field | Value |
|---|---|
| Request (V2) | `POST /portfolio/events/orders` body `{ticker:"KXBTCY-27JAN0100-B42500", side:"bid", count:"5.00", price:"0.2600", time_in_force:"immediate_or_cancel", self_trade_prevention_type:"taker_at_cross", client_order_id:"zc-man-mxnwynah"}` |
| HTTP status | 201 |
| Response | `order_id: 01a276ec-14a8-77cf-9665-2446a8748ed0`, `fill_count: "5.00"`, `remaining_count: "0.00"`, `average_fill_price: "0.2600"`, `average_fee_paid: "0.0134"`, `ts_ms: 1797291513482` |
| Recorded in DB | `demo_order` id=1, status `filled`, http_status 201 |
| Post-trade balance | `balance: 256863` cents (`$2,568.63`), `portfolio_value: 130` cents (`$1.30`) — matches 5 × $0.26 = $1.30 cost + $0.0134 fee |
| Post-trade position | `market_positions[0] = {ticker:"KXBTCY-27JAN0100-B42500", position_fp:"5.00", market_exposure_dollars:"1.300000", fees_paid_dollars:"0.067400", netting_enabled:false}` |
| Post-trade fill | `fill_id 072bad59-ab39-a33d-cef8-eab620fd57cf`, `outcome_side:"yes"`, `book_side:"bid"`, `count_fp:"5.00"`, `yes_price_dollars:"0.2600"`, `no_price_dollars:"0.7400"`, `is_taker:true`, `fee_cost:"0.067400"` |
| Post-trade order | `order_id 01a276ec-…8ed0`, `status:"executed"`, `initial_count_fp:"5.00"`, `fill_count_fp:"5.00"`, `taker_fill_cost_dollars:"1.300000"`, `taker_fees_dollars:"0.067400"` |
| Source | POST https://docs.kalshi.com/api-reference/orders/create-order-v2 · market: https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTCY-27JAN0100-B42500 |

Note: `average_fee_paid` in the create-order response is reported per contract (0.0134); the account fee total
for 5 contracts is 0.0674 (`taker_fees_dollars`). Both values come straight from the API — nothing inferred.

## Catalog sweep (series-first; verified live)

| Step | Result |
|---|---|
| Series discovery (per topic, official `/series` with `category` / `tags` + `include_volume=true`) | gas: 138 series · elections: 2,882 · culture: 2,645 · crypto: 339 · golf: 134 |
| Series selected per topic (top by volume) | gas 14 · elections 16 · culture 14 · crypto 16 · golf 10 = 70 series |
| Open events discovered (`/events?series_ticker=…&status=open`) and stored | 6,252 rows in `tracked_event` |
| Open markets discovered (`/markets?series_ticker=…&status=open`) and stored | 824 rows in `tracked_market` |
| Event ranking (`event_rank`, est. $ volume = Σ volume_fp × price) | elections 17 events ($557,407,290) · crypto 66 ($225,740,620) · culture 13 ($23,078,118) · gas 12 ($989,668) · golf 6 ($50,768) |
| Tracked (top by est. $ volume) | 73 events, 398 markets — gas 65 · elections 98 · culture 78 · crypto 144 · golf 13 |

Source for every series/market/event row: its `source_url` column holds the official Kalshi demo API URL
(e.g. `https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTCY-27JAN0100-B42500`).

## Engine ticks (verified live)

| Tick | Result |
|---|---|
| Tick #1 23:33:44Z | `markets_seen: 398`, `ticks_written: 43`, `balance_cents: 257000`, `sim_equity: 10000`, `sim_open: 0` |
| Tick #2 23:39:53Z | `markets_seen: 398`, `ticks_written: 384`, `balance_cents: 256863`, `sim_equity: 10000`, `sim_open: 0` |

Alerts and paper trades open when a tracked market moves ≥ $0.10 from its stored baseline
(`engine_config.model.alert_threshold`). At the recorded ticks no such move had occurred yet in the
demo environment, so `alert`, `sim_trade` and `resolution` were empty at that time — values are left
empty rather than filled.

## Live public reads (verified live)

| Call | Result |
|---|---|
| `GET /markets?status=open&limit=1000&mve_filter=exclude` | Top of book flooded with MVE combo markets unless `mve_filter=exclude` (official parameter) — https://docs.kalshi.com/api-reference/market/get-markets |
| `GET /events?status=open&limit=2&with_nested_markets=true` | Nested `markets[]` confirmed inside events |
| `GET /markets/KXELONMARS-99/orderbook?depth=5` | `orderbook_fp.yes_dollars: [["0.0600","0.99"],["0.1000","1.00"],["0.1100","33.93"],["0.1400","2089.35"],["0.3500","57.56"]]`, `no_dollars: []` — matches https://docs.kalshi.com/api-reference/market/get-market-orderbook |
| `GET /series/KXELONMARS/markets/KXELONMARS-99/candlesticks?period_interval=1` | `candlesticks[]` with `end_period_ts`, `price.close_dollars`, `yes_bid.close_dollars`, `yes_ask.close_dollars`, `volume_fp`, `open_interest_fp` — matches https://docs.kalshi.com/api-reference/market/get-market-candlesticks |

## Irregularities logged (not silently fixed)

| ID | Item | Action for reviewer | Source |
|---|---|---|---|
| LV-01 | The Ed25519 private key pasted in the original prompt is stored only in Supabase secrets (never in git). Treat it as exposed and rotate it in the Kalshi demo settings. | Rotate key; update `KALSHI_PRIVATE_KEY_PEM` secret | https://docs.kalshi.com/getting_started/api_keys |
| LV-02 | Supabase Edge Function `engine` boots by fetching `supabase/functions/engine/bundle.js` from the public repo at launch (the file body is a 15-line launcher; the 60 KB bundle cannot be pasted inline). If the repo/branch changes the pinned commit hash, the launcher must be re-pinned. | Re-deploy the launcher with the merged `main` commit hash after PR merge | repo: `supabase/functions/engine/` |
| LV-03 | `average_fee_paid` per-contract vs total fee naming could mislead; both raw values are shown. | Confirm fee semantics in a real liquidation test | https://docs.kalshi.com/api-reference/orders/create-order-v2 |
| LV-04 | Automated demo-account orders are gated (`engine_config.real_trading`: enabled, max 2/day, 5 contracts, ROI ≥ 25%, edge ≥ $0.05, spread ≤ $0.06, price 0.05–0.90) and only fire on high-ROI alerts. Set `enabled:false` to stop them. | Monitor `demo_order` table; set `real_trading.enabled=false` to disable | https://docs.kalshi.com/api-reference/orders/create-order-v2 |
| LV-05 | "Highest-dollar live events" is estimated as Σ(volume_fp × price) per event, because the API has no single "dollar volume" field. | Treat as an estimate; raw `volume_fp`/`open_interest_fp` are shown alongside | https://docs.kalshi.com/api-reference/market/get-markets |
| LV-06 | WebSocket channels are not used; the engine polls. | Optional next step: subscribe to `orderbook_delta` / `market_lifecycle_v2` | https://docs.kalshi.com/websockets/websocket-connection |
| LV-07 | GitHub Pages is served from the legacy source `main:/` (root `index.html`); the Actions workflow only validates. `PUT /pages` returns 403 with the current token. | Repository Settings → Pages → confirm source | https://docs.github.com/rest/pages/pages |
