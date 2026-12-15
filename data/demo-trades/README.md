# data/demo-trades — authenticated demo-account execution record (session 6c13b7ea)

Actual orders placed on the **Kalshi demo account** through the gated Vercel
function `api/demo-exec.js`, tracked separately from the engine's in-repo
simulation (`data/live/portfolio.json`, `mode: "sim"`).

| File | What it holds | Written by |
|---|---|---|
| `plan.json` | Deterministic trade plan (candidates + skips) generated from committed public snapshots | `node scripts/demo-trader/plan.mjs` |
| `journal.json` | Every executed demo order with fill state, categorization (strategy/topic/hypothesis), and source links | capture step after `api/demo-exec.js` runs (function response, verbatim) |
| `snapshots/*.json` | Account snapshots (balance/positions/fills/orders) captured from the demo account at each execution run | capture step (function response, verbatim) |

Rules (enforced in `api/demo-exec.js` and `scripts/demo-trader/`):

- No credential material is ever stored here. The Ed25519 key lives only in
  Vercel environment variables.
- Orders are capped: ≤ 10 contracts and ≤ $5 notional per order, ≤ 20 orders per
  invocation. Execute actions require `ALLOW_DEMO_TRADES=true`, `execute=1`, and
  the desk gate token.
- Values are copied verbatim from API responses; anything the API does not
  return stays `null` and is flagged — never inferred.
- Every journal row carries `kalshiUrl` / `apiUrl` source links.

Official sources:

- [Quick Start: Authenticated Requests](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests)
- [Create Order (V2)](https://docs.kalshi.com/api-reference/orders/create-order-v2)
- [API Environments and Endpoints](https://docs.kalshi.com/getting_started/api_environments)
