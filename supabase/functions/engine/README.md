# `engine` — Kalshi demo monitoring + paper-trading Edge Function

Canonical source: `supabase/functions/engine/index.ts` (Deno/TypeScript).
`bundle.js` is the esbuild bundle (`--format=esm --target=es2022`) — the deployed function body is a
15-line launcher that fetches `bundle.js` from the public repo at a pinned commit and imports it via a
`data:application/javascript;base64,…` URL (remote TypeScript imports are rejected by the runtime).

## Routes (after `/functions/v1/engine`)

| Route | Auth | What it does |
|---|---|---|
| `GET /status` | public | health; `key_imported`, `supabase.reachable`, `engine_secret_set` |
| `GET /snapshot` | public | aggregated site payload read from Postgres (topics → events → markets, alerts, sim trades, demo snapshot, resolutions, engine runs) |
| `GET /market?ticker=` | public | live Kalshi demo market proxy |
| `GET /orderbook?ticker=&depth=` | public | live orderbook + best bid/ask summary |
| `GET /candles?ticker=&series=&interval=1\|60\|1440&hours=` | public | live candlesticks |
| `GET /trades?ticker=` | public | recent public trades |
| `GET /ticks?ticker=&hours=` | public | stored engine ticks |
| `GET /account` | signed (server) | balance, positions, fills, orders, settlements |
| `GET /tick?public=1` (throttled) or `?key=<ENGINE_SECRET>` | key for force | one monitoring tick: poll tracked markets, store sparse ticks, detect ±$0.10 swings vs stored baseline, score, open paper trades, manage exits/settlements, gated demo orders, save demo snapshot, write `engine_run` |
| `GET /catalog?public=1` or `?key=<ENGINE_SECRET>[&force=1]` | key for force | staged catalog: init (one topic per call) → scan series markets/events → rank events by est. $ → select tracked |
| `POST /trade?key=` | key | place a demo order (V2 `POST /portfolio/events/orders`) and record it in `demo_order` |
| `POST /cancel?key=` | key | cancel a demo order (V2 `DELETE /portfolio/events/orders/{id}?market_ticker=…`) |
| `GET /probe?key=&method=&path=` | key | signed proxy probe |

`ENGINE_SECRET` is a Supabase secret (never in git). Public routes are throttled by DB locks in
`engine_config` (`catalog_lock`, `engine_lock`) so many browsers can call them safely.

## Config (`engine_config` table)

| key | meaning |
|---|---|
| `model` | `alert_threshold` 0.10 · `edge_min` 0.05 · `roi_min` 0.25 · `k_revert` 0.6 · `k_cont` 0.4 · `vol_confirm_contracts` 100 |
| `sim_rules` | 10 contracts per paper trade · take profit 0.08 · stop loss 0.06 · max hold 48 h · max 40 open |
| `sim_bankroll` | paper cash/equity (starts 10000) |
| `real_trading` | `enabled` · `max_per_day` 2 · `contracts` 5 · `min_roi` 0.25 · `min_edge` 0.05 · `max_spread` 0.06 · `min_price` 0.05 · `max_price` 0.90 |
| `tracking` | `max_events_per_topic` · `max_markets_per_event` · `series_per_topic` |
| `engine_state` | catalog phase (`cat2`) and legacy sweep state |
| `engine_lock` / `catalog_lock` | throttle locks with `until` timestamps |
| `demo_snapshot` | last signed account snapshot |

## Re-deploy after merging to `main`

1. `npx esbuild supabase/functions/engine/index.ts --format=esm --target=es2022 --outfile=supabase/functions/engine/bundle.js`
2. Commit + push to `main`; copy the new commit SHA.
3. Update the `engine` function body with the launcher below (pinned to the new SHA) via the Supabase connector (`update_edge_function`, slug `engine`, `verify_jwt: false`).

```ts
const SRC = 'https://raw.githubusercontent.com/itchywonton558-del/Zencoryx1/<NEW_COMMIT_SHA>/supabase/functions/engine/bundle.js';
let failed = false;
try {
  const res = await fetch(SRC);
  if (!res.ok) throw new Error('fetch ' + res.status);
  const code = await res.text();
  await import('data:application/javascript;base64,' + btoa(code));
} catch (e) {
  failed = true;
  const raw = String((e && (e as any).stack) || e).slice(0, 1500);
  Deno.serve(() => new Response(JSON.stringify({ ok: false, import_error: raw }), { status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } }));
}
if (failed) { await new Promise((r) => setTimeout(r, 50)); }
```

Secrets used: `KALSHI_KEY_ID`, `KALSHI_PRIVATE_KEY_PEM` (or `KALSHI_PRIVATE_KEY`), `KALSHI_BASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, `ENGINE_SECRET` — all set on the Supabase project, none in git.

## Official references

- Environments: https://docs.kalshi.com/getting_started/api_environments
- Signing: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
- Create order V2: https://docs.kalshi.com/api-reference/orders/create-order-v2
- Cancel order V2: https://docs.kalshi.com/api-reference/orders/cancel-order-v2
- Markets: https://docs.kalshi.com/api-reference/market/get-markets
- Orderbook: https://docs.kalshi.com/api-reference/market/get-market-orderbook
- Candlesticks: https://docs.kalshi.com/api-reference/market/get-market-candlesticks
- Balance: https://docs.kalshi.com/api-reference/portfolio/get-balance
- Positions: https://docs.kalshi.com/api-reference/portfolio/get-positions
- Fills: https://docs.kalshi.com/api-reference/portfolio/get-fills
- Orders: https://docs.kalshi.com/api-reference/orders/get-orders
- Settlements: https://docs.kalshi.com/api-reference/portfolio/get-settlements
