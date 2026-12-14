# Verification Log — line-by-line (official sources only)

> **Rule:** Every table row on the site links to an official source. If a value cannot be confirmed from an official source it is left blank and flagged **unverified** — never inferred. This file is the audit trail. "Checked" = fetched and read on the date shown.

## A. Kalshi API — endpoints & auth (verified 2026-12-14)

| # | Claim | Official source | Checked | Result |
|---|---|---|---|---|
| A1 | Demo REST recommended: `https://external-api.demo.kalshi.co/trade-api/v2` | https://docs.kalshi.com/getting_started/api_environments | 2026-12-14 | ✅ Verified — matches prompt URL |
| A2 | Demo REST also supported: `https://demo-api.kalshi.co/trade-api/v2` | https://docs.kalshi.com/getting_started/api_environments | 2026-12-14 | ✅ Verified — matches prompt URL |
| A3 | Demo WS recommended: `wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2` | https://docs.kalshi.com/getting_started/api_environments | 2026-12-14 | ✅ Verified — matches prompt URL |
| A4 | Demo WS also supported: `wss://demo-api.kalshi.co/trade-api/ws/v2` | https://docs.kalshi.com/getting_started/api_environments | 2026-12-14 | ✅ Verified — matches prompt URL |
| A5 | Demo and production credentials are separate; demo keys only work on demo endpoints | https://docs.kalshi.com/getting_started/api_environments | 2026-12-14 | ✅ Verified |
| A6 | Auth headers: `KALSHI-ACCESS-KEY`, `KALSHI-ACCESS-TIMESTAMP` (ms), `KALSHI-ACCESS-SIGNATURE` (base64) | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests | 2026-12-14 | ✅ Verified |
| A7 | Signature = sign(`timestamp + METHOD + path`); path **without** query string; Ed25519 signs directly, RSA uses RSA-PSS/SHA-256 | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests | 2026-12-14 | ✅ Verified — implemented in `server/kalshi.js` |
| A8 | Timestamp must be within 30s of Kalshi clock (`header_timestamp_expired` otherwise) | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests | 2026-12-14 | ✅ Verified — backend generates timestamp immediately before send |
| A9 | Ed25519 is the recommended key type; private key PEM is PKCS#8 `-----BEGIN PRIVATE KEY-----` | https://docs.kalshi.com/getting_started/api_keys | 2026-12-14 | ✅ Verified — matches prompt key type |
| A10 | First authenticated call example: `GET /trade-api/v2/portfolio/balance` → `{balance}` (cents) | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests | 2026-12-14 | ✅ Verified |
| A11 | Next endpoints: `/portfolio/positions`, `/portfolio/orders`, `/markets` | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests | 2026-12-14 | ✅ Verified |
| A12 | OpenAPI spec downloadable: `https://docs.kalshi.com/openapi.yaml` (Predictions REST) | https://docs.kalshi.com/welcome | 2026-12-14 | ✅ Verified (link present on official docs home) |
| A13 | AsyncAPI spec downloadable: `https://docs.kalshi.com/asyncapi.yaml` (Predictions WS) | https://docs.kalshi.com/welcome | 2026-12-14 | ✅ Verified (link present on official docs home) |
| A14 | Developer Agreement governs API use: https://kalshi.com/developer-agreement | https://docs.kalshi.com/welcome | 2026-12-14 | ✅ Verified (link present) |

## B. Repo review (verified 2026-12-14)

| # | Claim | Source | Checked | Result |
|---|---|---|---|---|
| B1 | Repo initially contained only `README.md` (`# Zencoryx1`) on `main` @ `7428d43` | `git log` / `git show` in sandbox | 2026-12-14 | ✅ Verified — no hidden files, no prior code to review line-by-line |
| B2 | No private key / secrets in repo history | `git log -p` scan + `.gitignore` | 2026-12-14 | ✅ Verified — prompt key never committed |
| B3 | Branch `arena/28d1d1c2-zencoryx1` branched from `7428d43` | `git branch` / prompt branch note | 2026-12-14 | ✅ Verified |

## C. Connected tools (verified 2026-12-14 via connectors)

| # | Claim | Source | Checked | Result |
|---|---|---|---|---|
| C1 | Vercel credentials valid; 0 projects | `vercel.validate_credential`, `vercel.list_projects` | 2026-12-14 | ✅ Verified |
| C2 | Supabase credentials valid; 0 projects | `supabase.validate_credential`, `supabase.list_projects` | 2026-12-14 | ✅ Verified |
| C3 | Linear credentials valid (Colby M.); team X24 exists | `linear.validate_credential`, `linear.get_teams` | 2026-12-14 | ✅ Verified |
| C4 | Notion credentials valid; only template pages exist | `notion.validate_credential`, `notion.search` | 2026-12-14 | ✅ Verified |
| C5 | Google Docs/Sheets/Drive credentials valid | `google_*.validate_credential` | 2026-12-14 | ✅ Verified |
| C6 | GitHub connector unsupported in this environment | `list_connector_tools(github)` → `unsupported` | 2026-12-14 | ✅ Verified — `gh` CLI used instead |

## D. Market / trade data — honesty rules

| # | Claim | Source | Checked | Result |
|---|---|---|---|---|
| D1 | Live Kalshi market values (prices, volume, liquidity) | Kalshi demo REST `/markets`, `/markets/{ticker}`, `/markets/{ticker}/orderbook` | — | ⚠️ **Unverified from sandbox** (outbound blocked). Dashboard fetches live from browser/backend and labels the active tier; static `data/` snapshots are marked SIMULATED with seed + timestamp, never presented as exchange data. |
| D2 | Simulated prices/trades in `data/` | Simulator seed documented in `data/README.md` | 2026-12-14 | ✅ Verified as *simulated* (deterministic seed `zencoryx1-v1`) |
| D3 | Catalyst links on swing alerts | Official topic sources (EIA, FEC, etc. — see `docs/dashboard.html` catalyst map) | 2026-12-14 | ✅ Verified as *topic-level official homepages*, not specific articles. Specific-article causality is **unverified** and labeled as such. |
| D4 | Resolution Yes/No outcomes | Kalshi `/markets` `result` field when live; simulator otherwise | — | ⚠️ Live outcomes unverified from sandbox; simulator outcomes labeled SIMULATED. |

## E. Build & deploy checks (to complete at integration)

| # | Check | Method | Result |
|---|---|---|---|
| E1 | Site builds / serves with no broken internal links | Link checker script + manual crawl | *(pending — run at T8)* |
| E2 | Dashboard JS has no console errors; charts render | Browser preview + `node --check` on JS | *(pending — run at T8)* |
| E3 | Backend signs a test request correctly (unit test with generated Ed25519 key) | `server/kalshi.test.js` | *(pending — run at T8)* |
| E4 | GitHub Pages deploys successfully | Pages workflow run | *(pending — run at T8)* |
| E5 | PR merged to `main` | `gh pr merge` | *(pending — run at T8)* |

## Flagged irregularities (also on `docs/flagged.html`)

| ID | Item | Severity | Action |
|---|---|---|---|
| F-01 | Ed25519 private key pasted in prompt → treat as compromised | High (demo only) | **Rotate the key** in Kalshi demo settings; store new key in env vars only |
| F-02 | Sandbox cannot reach `kalshi.co` → live values unverified here | Medium | Verify from browser/Vercel; dashboard labels data tier honestly |
| F-03 | Browser CORS for Kalshi public REST unverified | Medium | Use backend proxy as primary authenticated path |
| F-04 | Simulated fills ≠ exchange fills | Medium | Compare vs demo-account fills before trusting ROI |
| F-05 | Specific news article causing a swing cannot be proven automatically | Low | Catalyst links are topic-level official sources; causality labeled unverified |

## Session arena/95bbe5e6-zencoryx1 (2026-12-14)

### Official docs re-verified (fetched)
| # | Claim | Official source | Result |
|---|---|---|---|
| A13 | Demo REST base `https://demo-api.kalshi.co/trade-api/v2` and WS `wss://demo-api.kalshi.co/trade-api/ws/v2` are supported demo hosts (recommended alternatives also exist) | https://docs.kalshi.com/getting_started/api_environments | ✅ Verified (doc states "recommended" + "also supported") |
| A14 | `GET /markets` supports `status`, `limit`, `cursor`, `event_ticker`, `series_ticker`, `tickers`, `mve_filter`; response includes `volume_24h_fp`, `volume_fp`, `open_interest_fp`, `notional_value_dollars`, bid/ask/last price dollar/fp fields | https://docs.kalshi.com/api-reference/market/get-markets | ✅ Verified (schema/params read) |
| A15 | `GET /markets/{ticker}/orderbook` returns `orderbook_fp` with `yes_dollars`/`no_dollars` bid levels as `[price, count]`; no asks returned; YES ask implied by `1 - best NO bid` | https://docs.kalshi.com/api-reference/market/get-market-orderbook | ✅ Verified |
| A16 | `POST /portfolio/events/orders` (Create Order V2) requires `ticker, side(bid|ask), count, price, time_in_force, self_trade_prevention_type`; bid=buy YES, ask=sell YES | https://docs.kalshi.com/api-reference/orders/create-order-v2 | ✅ Verified |
| A17 | `GET /portfolio/balance` returns balance/portfolio_value (authenticated) | https://docs.kalshi.com/api-reference/portfolio/get-balance | ✅ Verified |

### Code/build checks
| # | Check | Result |
|---|---|---|
| E6 | `node --check docs/assets/app.js docs/assets/sim.js` | ✅ Pass |
| E7 | Local href/src crawl (`docs/*.html`, `docs/*/*.html`) | ✅ Pass — all local paths resolve |
| E8 | Dashboard LIVE-mode code path | ⚠️ Implemented but **not executed against real Kalshi/Vercel from sandbox** (egress blocks kalshi.co/vercel.app). SIMULATED mode remains default/verified. |
| E9 | Demo order V2 mapping in `server/index.js` + `server/server.js` | ⚠️ Code-reviewed against official V2 schema; not executed against live demo API. |
| E10 | Vercel/Supabase/Linear/Notion/Google connectors | ✅ Connector reads succeeded (Vercel projects listed, Supabase project+migrations listed, Linear team/issues/projects listed, Notion/Drive/Docs/Sheets resources listed). No secrets modified. |

### Not verified
- Live Kalshi market rows/prices/orderbook/resolution values (no network access to Kalshi from sandbox).
- Vercel deployed endpoint runtime behavior / env vars.
- Demo order execution.
- GitHub Pages post-merge published content (must be confirmed after merge).
