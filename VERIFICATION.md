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

## Session arena/e1658781 (2026-12-14) — additional verification

| # | Check | Method | Result |
|---|---|---|---|
| S1 | JS syntax (docs + server + api entry) | `node --check docs/assets/sim.js docs/assets/app.js server/index.js api/index.js` | ✅ Passed |
| S2 | Kalshi signing unit test | `node server/kalshi.test.js` | ✅ Passed (signature verifies, query string stripped) |
| S3 | Internal link crawl (recursive docs/) | Python HTMLParser over `docs/**/*.html` | ✅ Passed (all local href/src resolve) |
| S4 | Kalshi official endpoints/auth | Fetched docs.kalshi.com pages (api_environments, quick_start_authenticated_requests, api_keys) | ✅ Verified endpoints + signing scheme match user-provided values |
| S5 | Vercel connector | `list_projects` (vercx team) | ✅ Found `zencoryx-kalshi-demo` (prj_93Yj4VUtFFaewUarf72GsCJvTVgC), production READY. Env vars set this session (KALSHI_KEY_ID encrypted, KALSHI_BASE_URL plain, KALSHI_PRIVATE_KEY sensitive). Values not logged. |
| S6 | Supabase connector | `list_projects`, `list_migrations` | ✅ `zencoryx-kalshi-demo` (feaxzaenefobyfiuyyur) ACTIVE_HEALTHY; migrations present. |
| S7 | Linear connector | `get_teams/get_projects/get_issues/create_issue` | ✅ Team X24 confirmed; issue X24-13 created (https://linear.app/x2412/issue/X24-13/session-arenae1658781-integration-review-connector-verification). |
| S8 | Notion connector | `search` | ✅ Existing Zencoryx Kalshi Demo pages found (no duplicate). |
| S9 | Google Docs/Sheets/Drive connectors | `search_spreadsheets`, `list_files` | ✅ Existing Zencoryx docs/sheets found (no duplicate). |
| S10 | Live Kalshi market/account calls | Attempted from sandbox | ⚠️ NOT possible — sandbox egress allowlist blocks kalshi.co (only github/npm/pypi). No prices/orders/balances fetched from sandbox. |
| S11 | Vercel serverless routing | Code review | ✅ Fixed vercel.json to route `/api/*` to `/api/index.js` (was `/server/index.js`, not a function path). Redeploy needed. |
| S12 | Dashboard spec coverage | Code review | ✅ Highest-$-volume ranking, 5 topics, ≥$0.10 swing alerts, 2 scrolling chats (all + high-ROI), seconds/minutes/hours chart, order book/liquidity, simulated trades (4 strategies), demo-account panel + gated order form, resolutions Yes/No, catalyst source links. Live mode maps real Kalshi demo markets when backend reachable. |

---

## Run 2026-12-14 — live desk (session `arena/1a467607`)

| Check | Command | Result |
|---|---|---|
| Proxy health | `curl .../functions/v1/kalshi/health` | 200 · `keyConfigured: true` · `signingKeyImported: true` · demo orders gate on |
| Signed probes | `curl .../functions/v1/kalshi/selftest` | 6/6 → exchange status, markets, market, order book, balance, positions (all `signed: true`) |
| Demo balance | selftest sample | `balance_cents: 257000` |
| Topic universe | `curl .../functions/v1/kalshi/universe?env=prod` | 17,952 series scanned · 872 open · elections 90 / culture 131 / crypto 400 / gas 251 / golf 0 · `fetch_errors: []` |
| UI behaviour | `node scripts/desk-harness.mjs` | 14/14 assertions incl. $0.12 swing → both chats, derived asks, resolutions |
| Order placement | not run | **unverified — F-02** |
| Candlesticks live | not run | **unverified — F-03** |

No value on the desk is typed in by hand: every number is a field from a Kalshi response or an arithmetic statement about those fields. Blanks stay blank and are listed in `docs/review-desk.html`.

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

## Final integration verification — `arena-df1da94c` (2026-12-14)

| Check | Result | Official source |
|---|---|---|
| Official Kalshi docs fetched line by line | Environments, auth/API keys, markets, order book, candlesticks, events, balance, Create Order V2, WebSocket connection verified | https://docs.kalshi.com/welcome |
| Public demo API snapshot | `KXDEMOFUTHOURLY-26DEC15H00-UP` market and order-book responses fetched at 2026-12-14T23:29:02Z; copied to `data/verified_snapshot.csv` | https://demo-api.kalshi.co/trade-api/v2/markets/KXDEMOFUTHOURLY-26DEC15H00-UP · https://demo-api.kalshi.co/trade-api/v2/markets/KXDEMOFUTHOURLY-26DEC15H00-UP/orderbook |
| Connected tools | Vercel production READY, Supabase ACTIVE_HEALTHY, Linear/Notion/Google mirrors verified, Slides credential validated | https://vercel.com/docs · https://supabase.com/docs · https://linear.app/docs · https://developers.google.com/workspace |
| Local checks | `npm run check` passed; 42 JS files syntax-checked; 91 HTML docs / 946 relative links checked, 0 broken; 91 HTML docs parsed; static table audit 0 uncovered rows; secret scan clean | https://github.com/itchywonton558-del/Zencoryx1/blob/main/COORDINATION.md |
| Deployment reconciliation | Custom Pages workflow validation-only; PR #15 closed as superseded by main's V2 normalization; Vercel demo orders disabled and CORS origin set | https://docs.github.com/en/pages · https://docs.kalshi.com/api-reference/orders/create-order-v2 |
| Blank / unverified | Authenticated account values, specific news causality, live WS stream behavior, production market values, ROI predictive validity | https://docs.kalshi.com/api-reference/portfolio/get-balance · https://docs.kalshi.com/api-reference/events/get-events · https://docs.kalshi.com/websockets/websocket-connection |

## Final PR / merge / Pages record — 2026-12-15 UTC

| Check | Result | Official source |
|---|---|---|
| PR #35 | Merged 2026-12-15T00:01:14Z; merge commit `d9dff7aa675453fe554c9bb2014d643e4f127e4c` | https://github.com/itchywonton558-del/Zencoryx1/pull/35 |
| Repository validation after merge | `Validate Dashboard` run 49425061467 SUCCESS; `Desk live verification` run 49425061251 SUCCESS | https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49425061467 · https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49425061251 |
| GitHub Pages deploy | `pages build and deployment` run 49425059850 SUCCESS; Pages API `status=built`, `source=main:/` | https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49425059850 · https://docs.github.com/en/pages |
| Live content fetch | Root landing, `findings.html`, and `/docs/index.html` served final content with cache-busting queries | https://itchywonton558-del.github.io/Zencoryx1/ · https://itchywonton558-del.github.io/Zencoryx1/findings.html |
| Non-blocking external checks | Three Vercel preview statuses failed with the same Hobby build-rate-limit URL, not a site build error; documented on PR #35 before merge | https://vercel.com/docs |

---

## 2026-12-15 Line-by-line audit & live re-checks — session `arena-b16a898d`

| Check | Result | Official source |
|---|---|---|
| Demo exchange status | `exchange_active: true`, `trading_active: true`, 5 shards | https://external-api.demo.kalshi.co/trade-api/v2/exchange/status |
| Broken 404 docs URLs fixed | Fixed `/get_started/api_environments` (8 files), `/api-reference/markets/*` (2 files), `/api-reference/series/get-series-list` (1 file), `/api-reference/orders/create-order` (1 file); replacements verified HTTP 200 via `fetch_page` | https://docs.kalshi.com/getting_started/api_environments · https://docs.kalshi.com/api-reference/market/get-markets · https://docs.kalshi.com/api-reference/market/get-series-list · https://docs.kalshi.com/api-reference/orders/create-order-v2 |
| `scripts/check-links.js` `<base href>` fix | Resolved 26 false-positive broken links on `reports/a9a54808/a9_landing.html`; `npm run check` now exits 0 | https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/base |
| `flagged.html` & `data/flagged.json` fixes | Fixed unclosed `<code>gh</code CLI` tag; resolved F-02 vs F-10 contradiction; added F-11 (2026-12-15 disconnected connectors) | https://docs.github.com/en/rest/actions/secrets |
| `KXPGATOUR-MAST27-RMCI` recovered (F-010) | `volume_fp: 4456.31`, `volume_24h_fp: 0.00`, `open_interest_fp: 4124.41`, `yes_bid: 0.0860`, `yes_ask: 0.0890` | https://external-api.demo.kalshi.co/trade-api/v2/markets/KXPGATOUR-MAST27-RMCI |
| `KXBTC15M-26DEC141830-30` finalized | `status: finalized`, `result: yes`, `settlement_ts: 2026-12-14T23:54:55.403603Z`, `volume_fp: 7484.49`; fixed `eventTicker` typo (`KXBTC15M-26DEC141830`) | https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTC15M-26DEC141830-30 |
| `KXDEMOFUTHOURLY-26DEC15H00-UP` finalized | `status: finalized`, `result: yes`, `settlement_ts: 2026-12-15T00:01:38.095679Z`; appended row to `data/verified_snapshot.csv` (unfetched order-book cols left blank) | https://demo-api.kalshi.co/trade-api/v2/markets/KXDEMOFUTHOURLY-26DEC15H00-UP |
| `KXAAAGASM-26DEC31-3.30` swing verified | `last: 0.2700`, `prev: 0.4000` (`-$0.13`), `volume_24h_fp: 121028.76`, `volume_fp: 597564.94`; raw `**gas prices**` markdown comes verbatim from Kalshi API | https://external-api.demo.kalshi.co/trade-api/v2/markets/KXAAAGASM-26DEC31-3.30 |
| Remaining 5 re-checked markets | `KXAAAGASMINTX-26DEC31-2.10` (`vol 181.36`), `KXNEWPOPE-70-PPAR` (`last 0.5400`), `KXNEXTNATOSECGEN-99-ULEY` (`last 0.0100`), `KXCRITICSSCORE-27-ODY` (`vol 0.00`), `KXPGATOUR-MAST27-SSCH` (`last 0.1800`, `vol 49124.72`) | https://docs.kalshi.com/api-reference/market/get-market |
| Connected tools (2026-12-15) | `github: unsupported` (`git`/`gh` CLI used); `vercel`, `supabase`, `linear`, `notion`, `google_docs`, `google_sheets`: `disconnected` | https://github.com/itchywonton558-del/Zencoryx1/blob/main/review-2026-12-15.html |

## Line-by-line audit & fixes — session `2f3c8485` (2026-12-15 UTC)

| ID | Finding / verification | Fix applied | Official source |
|---|---|---|---|
| R-1a | `server/kalshi-server.mjs`, `api/portfolio.js`, `api/a9-signing.js`, and `tools/sync_portfolio.mjs` signed relative paths (e.g. `/portfolio/balance`) without `/trade-api/v2` (and `kalshi-server.mjs`/`api/portfolio.js` did not strip query strings) | All four now derive the signed path via `new URL(base + path).pathname` (and `server/kalshi-server.mjs` + `api/portfolio.js` support RSA-PSS fallback alongside Ed25519); covered by `scripts/test-signers.mjs` | https://docs.kalshi.com/getting_started/api_environments · https://docs.kalshi.com/getting_started/quick_start_authenticated_requests |
| R-1b | `api/a9-order.js` validated `side` as `yes`/`no` and forwarded it to V2 `POST /portfolio/events/orders` | Updated validation to require V2 single-book `side` (`bid`\|`ask`); tested offline in `scripts/test-signers.mjs` | https://docs.kalshi.com/api-reference/orders/create-order-v2 |
| R-1c | `server/kalshi_client.py` `order` CLI targeted removed V1 `POST /portfolio/orders` (`410 Gone`, `deprecated_v1_order_endpoint`) with V1 payload fields | Migrated to V2 `POST /portfolio/events/orders` with `build_v2_order()` (`bid`\|`ask`, fixed-point string `count`/`price`, `time_in_force`, `self_trade_prevention_type`, `client_order_id`) and `urlparse(url).path` signing | https://docs.kalshi.com/api-reference/orders/create-order-v2 · https://docs.kalshi.com/getting_started/quick_start_create_order |
| R-2 | 17 broken `docs.kalshi.com` URLs verified failing via `fetch_page`: `get_started/api_environments` (9), `api-reference/markets/*` (6), `api-reference/series/get-series-list` (1), `api-reference/orders/create-order` (1) | Replaced with verified official URLs (`getting_started/api_environments`, `api-reference/market/*`, `api-reference/orders/create-order-v2`) across workflows, scripts, HTML, and live metadata JSON | https://docs.kalshi.com/getting_started/api_environments · https://docs.kalshi.com/api-reference/market/get-markets · https://docs.kalshi.com/api-reference/market/get-market · https://docs.kalshi.com/api-reference/market/get-market-orderbook · https://docs.kalshi.com/api-reference/market/get-series-list · https://docs.kalshi.com/api-reference/orders/create-order-v2 |
| R-3 | `docs/api-verification.html` row `V-20`, `site/limitations.html`, and `docs/session-e14d2f5e6cc7/limitations.html` carried outdated V1 order endpoint notes; `scripts/kalshi/collect.mjs` gas sweep omitted active demo series (`KXAAAGASM`, `KXAAAGASD`, `KXAAAGASW`, `KXAAAGASMINTX`, `KXDIESELMINY`, `KXDIESELMAXY`, `KXDIESELYE`, `KXWHENWTIHIT`); `CATEGORY_RULES` lacked `Social` and word boundaries | Updated V1→V2 doc notes; expanded `SERIES_SWEEP.gas`; tightened `CATEGORY_RULES` & `TICKER_RULES` with word boundaries and `Social`→`culture`; added tests in `scripts/kalshi/selftest.mjs` | https://docs.kalshi.com/api-reference/orders/create-order-v2 · https://docs.kalshi.com/api-reference/events/get-events |
| R-4 | `scripts/check-links.js` reported 26 false-positive broken links on `reports/a9a54808/a9_landing.html` because it ignored `<base href="../../">` | Updated `scripts/check-links.js` to resolve relative URLs against `<base href="...">` when present and still fail on any genuinely missing target | https://developer.mozilla.org/en-US/docs/Web/HTML/Element/base |
| R-5 | Official docs re-fetched 2026-12-15: `api_environments`, `demo_env`, `quick_start_authenticated_requests`, `api_keys`, `quick_start_market_data`, `quick_start_create_order`, `quick_start_websockets`, `orderbook_responses`, `get-events`, `get-markets`, `get-market`, `get-market-orderbook`, `get-market-candlesticks`, `get-series-list`, `get-balance`, `get-positions`, `get-fills`, `create-order-v2`, `websocket-connection`, `market-ticker` | All 20 official docs verified directly; 5 bad URL variants confirmed failing (`get_started/api_environments`, `api-reference/markets/get-markets`, `api-reference/series/get-series-list`, `api-reference/orders/create-order`) | https://docs.kalshi.com/welcome |
| R-6 | Unverified / blank in this session | Live authenticated account balances, positions, fills, orders, and WebSocket streams remain unverified (private key absent; bash egress allowlist blocks `*.kalshi.co`); prior `verified/data.json` snapshot (2026-12-15T04:37Z, partial 60-page sweep, 12,000 events) preserved untouched | https://docs.kalshi.com/getting_started/demo_env |
| R-7 | Kalshi fee formula, calibration reference & live endpoint probes (`arena-86e6862d`, 2026-12-15) | Verified July 7, 2026 official fee formula (`round_up(M × 0.07 × C × P × (1−P))` taker, `0.0175` maker, centicent rounding; `KXBTCY` fee-free, `KXAAAGASM`/`KXBTCMAX125`/`KXBTCMAX150` maker+taker). Verified `external-api.demo.kalshi.co/trade-api/v2/exchange/status` 200 active (5 shards). Verified `zencoryx-kalshi-demo.vercel.app/api/health` and `zencoryx1-kalshi-relay.vercel.app/api/health` still serve stale `49ec60f` (`authConfigured:false`). Added `scripts/kalshi/strategy-lab.test.mjs` (9/9 passing) + `docs/kalshi-live/strategy-lab.html` | https://kalshi.com/docs/kalshi-fee-schedule.pdf · https://kalshi.com/fee-schedule · https://kalshi.com/research/kalshi-research-calibration.pdf · https://docs.kalshi.com/api-reference/orders/create-order-v2 |

## Verification addendum — Strategy Testing & Demo Forward-Test (2026-12-15, session `arena/c5c019e5`)

| Item | Verified against | Method | Result |
|---|---|---|---|
| Create Order (V2) path + payload (`POST /trade-api/v2/portfolio/events/orders`, `side: bid\|ask` = YES leg, fixed-point `count`/`price` strings, 201 = accepted not necessarily resting) | <https://docs.kalshi.com/api-reference/orders/create-order-v2> (fetched 2026-12-15) | `fetch_page` official reference; `tests/lab-demo-trade.test.mjs` asserts exact payload shape | verified |
| Auth headers + signing (`timestamp + METHOD + /trade-api/v2 path`, no query; Ed25519 signs message directly; ms timestamps) | <https://docs.kalshi.com/getting_started/quick_start_authenticated_requests> (fetched 2026-12-15) | signature verified offline against a throwaway Ed25519 public key (`signHeaders` tests) | verified |
| Get Orders response fields (`orders[]`: `order_id`, `client_order_id`, `book_side`, `outcome_side`, `status`, `fill_count_fp`, `remaining_count_fp`, fees) | <https://docs.kalshi.com/api-reference/orders/get-orders> (fetched 2026-12-15) | `fetch_page`; null-safe projection (missing fields stay `null`, never inferred) | verified |
| Get Balance / Get Positions semantics (balance cents; `position_fp` +YES/−NO) | <https://docs.kalshi.com/api-reference/portfolio/get-balance> · <https://docs.kalshi.com/api-reference/portfolio/get-positions> (schemas also recorded by `tools/sync_portfolio.mjs`, verified 2026-12-14) | schema comparison + run-time pass-through | verified |
| Lab replay equals canonical backtest at default parameters | `lib/desk-backtest.mjs` (repo, prior sessions) | `tests/lab-strategy.test.mjs` cross-check (trade counts, P&L, equity to 1e-9) | verified |
| Causality (resolution settles only once publicly recorded; no retroactive application) | design rule of `lib/desk-backtest.mjs` + `data/live/engine-state.json` `resolvedAt` timestamps | unit test | verified |
| Falsification criteria fixed before first run | `data/strategy-lab/HYPOTHESIS.md` (committed before first `run-lab.mjs` output) | git history order | verified |
| Strategy verdicts (H1/H2 NOT SUPPORTED, H3 NOT TESTABLE) | `data/strategy-lab/report.json` (reproducible: `node scripts/strategy/run-lab.mjs`, seed 42) | rerun reproduces identical non-timestamp content | verified |
| Site pages render and link correctly | `scripts/live-desk-harness.mjs` (20/20 pages), `npm run check` (33/33 tests, link checker 0 broken), jsdom data-render smoke | local runs on merged tree | verified |
| Actions secrets write | GitHub REST Actions secrets API | `gh secret set` → HTTP 403 `Resource not accessible by integration` | **blocked — manual step logged (R-25)** |
| Live demo order execution | — | intentionally not executed until secrets exist; dry-run ledger only | pending manual step |

Every table row on `docs/kalshi-live/strategy-testing.html` and `docs/kalshi-live/demo-account.html` carries a source link (official Kalshi docs, the official API endpoint, or the exact repo data file); unverifiable values render blank and flagged. Context links on swing rows are labeled "possible context, not a verified cause" (R-10 stands).


---

## Session 5a3413a9 verification rows (2026-12-15)

| ID | Claim | Value | Status | Source |
|---|---|---|---|---|
| V-01 | Demo API base | https://external-api.demo.kalshi.co/trade-api/v2 | verified | https://docs.kalshi.com/getting_started/api_environments |
| V-03 | Events / markets scanned | 9,910 / 89,910 | verified | https://external-api.demo.kalshi.co/trade-api/v2/events?status=open&limit=200 |
| V-05 | Alert threshold | \|Δ\| ≥ $0.10; min observed $0.10 | verified | https://github.com/itchywonton558-del/Zencoryx1/blob/main/docs/kalshi-live/data/alerts.json |
| V-07 | Resolutions | 102 (32 YES / 70 NO) | verified | https://github.com/itchywonton558-del/Zencoryx1/blob/main/docs/kalshi-live/data/resolutions.json |
| V-09 | Paper portfolio | $39,945.50; 48 open / 9 closed; SIMULATED | verified (paper only) | https://github.com/itchywonton558-del/Zencoryx1/blob/main/docs/kalshi-live/data/portfolio.json |
| V-11 | Strategy Lab | H1/H2 NOT SUPPORTED; H3 NOT TESTABLE | verified | https://github.com/itchywonton558-del/Zencoryx1/blob/main/data/strategy-lab/HYPOTHESIS.md |
| V-12 | Demo-account balance | — (blank) | unverified (F-34) | https://docs.kalshi.com/api-reference/portfolio/get-balance |
| V-14 | Link integrity | 241 docs; 3,147 links; 0 broken | verified | https://docs.github.com/en/pages |
| V-16 | Research tests | 23/24 PASS; 1 pre-existing failure | flagged (F-35) | https://github.com/itchywonton558-del/Zencoryx1/blob/main/tests/research-dashboard.test.mjs |

## Addendum — session `e312263b` (2026-12-15 UTC)

| Check | Result | Evidence |
|---|---|---|
| `npm run check` (full baseline) | **PASS, exit 0** — terminal 39/39, research 24/24 | run after rebase onto `main` `b8c2cd3` (contains PR #117) |
| `node --test tests/research-dashboard.test.mjs` | **4/4 pass** | stale empty-state wait already fixed on `main` by `33f7983` (session `efaa3d51`) — takeover closed, no duplicate fix |
| `python3 scripts/verify_site.py` | **6/6 PASS** — JS syntax ×12 files, credential hygiene (no key ID / private key in tracked files), source register 25 rows, public proxy, overall build | repo script |
| Link integrity (`scripts/check-links.js` inside `npm run check`) | **0 broken** | repo script |
| Vercel `zencoryx1-kalshi-relay` | production **READY** at commit `1c23443`; `gitProviderOptions.createDeployments: false`; Hobby plan | connector `list_projects`, 18:28Z |
| Supabase | `list_projects` → **HTTP 502** (F-E312-01); `validate_credential` ✓; `list_organizations` ✓ (`koqgajiriljkkvbqjgmc`) | connector, 18:28–18:29Z — inventory **blank + flagged**, not inferred |
| Linear / Notion / Google Docs / Google Sheets writes | issue **X24-30** created; Notion page `437f5ba3-4326-8120-b2f5-c7df38ad4858`; Doc `1S2PXfxZ8NPDhoIxTSOZupX7TlRFDSw18Du5hs3fPumE` appended; Sheet `1bfrrFPKQGKjfhVMZwTTNDSJK22BFoSZh0UzojUFQmRo` 130 cells | connector responses, 18:29–18:30Z |
| Google Slides / Google Drive | tool listing only — **no write-coverage claim** (F-E312-05) | `list_connector_tools` |

Session verification desk (source-linked requirement matrix): `docs/session-e312263b/verification.html`.


## Session 81426333 verification (2026-12-15)

| ID | Claim | Value | Status | Source |
|---|---|---|---|---|
| V-814-01 | Root cause of dead z7 pipeline | `z7_jobs.discover.last_error` = PGRST204 missing `z7_events.market_count`; 226 failed runs, `last_success_at` null (18:32Z) | verified | Supabase connector `execute_query` on `z7_jobs` |
| V-814-02 | `z7_events` had no `market_count` column | 24 columns listed, none named `market_count` (18:28Z) | verified | Supabase connector `information_schema.columns` |
| V-814-03 | Migration applied | version `20261215183137`, name `z7_events_market_count` | verified | Supabase connector `list_migrations` 18:37Z |
| V-814-04 | Discovery works again | `persisted_events` 25, `persisted_markets` 653, `quote_ticker_count` 69, `complete_scan` true, `last_success_at` 18:35:01Z | verified | Supabase connector `z7_jobs` 18:36Z |
| V-814-05 | Rows flowing | `z7_events` 25, `z7_markets` 653, `z7_swing_state` 69, `z7_ticks` 397→713 (18:37→18:39Z) | verified | Supabase connector counts |
| V-814-06 | First live alert | `z7_swings` id 1 `KXECCOMPACT-30` 0.01→0.99 (+0.98), 18:37:15Z, `official_previous_trade` | verified | Supabase connector `z7_swings` · https://external-api.demo.kalshi.co/trade-api/v2/markets/trades?ticker=KXECCOMPACT-30&limit=2 |
| V-814-07 | Public snapshot repopulated | 25 events, 69 quote-tracked markets, `private_routes_locked: true` (18:36:32Z) | verified | https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/desk-api/snapshot |
| V-814-08 | F-30/F-31 redeploy (other session) | `/desk-api/health` `private_routes_locked: true`; `/kalshi/health` `privateRoutesLocked: true`; `desk-api` v18, `kalshi` v13 | verified | function URLs · Supabase `list_edge_functions` 18:37Z |
| V-814-09 | Paper/demo orders on live swings | `z7_sim_trades` 0, `z7_demo_orders` 0; `z7_backtests` 6 rows (trade_count 0, realized_pnl 0) on 2,369 ticks at 18:52Z | partially verified (pipeline populated; no trade opened — unverified behaviour) | Supabase connector `execute_query` `z7_backtests` / `z7_ticks` 18:52Z |
| V-814-10 | Regression test | 3/3 pass | verified | tests/session-81426333-market-count.test.mjs |

## Verification addendum — dashboard audit & recomputation (2026-12-15, session `b100b613`)

| Item | Verified against | Method | Result |
|---|---|---|---|
| Demo REST base and WebSocket base | <https://docs.kalshi.com/getting_started/api_environments> (fetched 2026-12-15) | `fetch_page` official reference | Verified — demo REST `https://external-api.demo.kalshi.co/trade-api/v2` (also `https://demo-api.kalshi.co/trade-api/v2`); demo WS `wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2` (also `wss://demo-api.kalshi.co/trade-api/ws/v2`); demo and production credentials are not shared |
| Market fields and filters | <https://docs.kalshi.com/api-reference/market/get-markets> (fetched 2026-12-15) | `fetch_page`; field names cross-checked against `data/live/markets.json` | Verified — `ticker`, `event_ticker`, `title`, `status`, `result`, `yes_bid_dollars`, `yes_ask_dollars`, `last_price_dollars`, `volume_fp`, `open_interest_fp`, `notional_value_dollars`, `close_time`; `status` filter values `unopened/open/paused/closed/settled`; responses cached briefly |
| Order-book shape | <https://docs.kalshi.com/api-reference/market/get-market-orderbook> (fetched 2026-12-15) | `fetch_page`; `data/live/orderbooks.json` sample | Verified — `orderbook_fp.yes_dollars` / `no_dollars` as `[price, quantity]` pairs ascending, best bid last, no asks returned; YES ask = 1 − best NO bid; empty arrays return HTTP 200 |
| Candlestick endpoint and limits | <https://docs.kalshi.com/api-reference/market/get-market-candlesticks> (fetched 2026-12-15) | `fetch_page`; `scripts/kalshi/collect.mjs` candlestick step | Verified — `/series/{series_ticker}/markets/{ticker}/candlesticks`; `period_interval` ∈ {1, 60, 1440}; `start_ts`/`end_ts` in seconds; at most 5,000 periods per request (1-minute data ≈ 3.5 days); latest candles can lag trades by seconds |
| Snapshot counts | `data/live/meta.json` (generatedAt 1797358979, 2026-12-15T18:22:59Z) | Independent Python recomputation from the JSON arrays | Verified — 10,063 events / 116,065 markets / 895 watched / 160 alerts / 74 high-ROI / 102 resolutions / 48 open positions / 9 closed trades all match the stored counts |
| Paper portfolio arithmetic | `data/live/portfolio.json` | Recomputed sums of `openPositions`, `closedTrades`, and `byStrategy` | Verified — cash $39,694.30 + open mark $279.00 = equity $39,973.30; realized +$4.00; unrealized −$30.70; 3W/6L over 9 closed trades |
| Event leaderboard | `data/live/events.json` (8 events per topic, sorted by `est_traded_dollars`) | Recomputed top-12 ranking and per-topic maxima | Verified — top overall `KXBTCY-27JAN0100` $233,006,745.95; per-topic maxima: gas `KXWTIMAX-26DEC31` $3,028,497.97; culture `KXRT-WER` $5,905,180.89; crypto `KXBTCY-27JAN0100` $233,006,745.95; elections `KXPRESNOMD-28` $227,826,467.76; golf `KXPGATOUR-MAST27` $50,719.91 |
| Trade-type breakdown | `data/live/portfolio.json` → `closedTrades` | Recomputed groups by `side`, `basis`, `exitReason`, `base`; rendered in jsdom | Verified — 9 closed trades; side YES 5 / NO 4; basis and exit-reason groups render without gaps; no value is inferred beyond the stored fields |
| Internal links | Whole repository | `node scripts/check-links.js` | 235 documents, 3,089 relative links, **0 broken** |
| Live-desk rendering | All 20 `docs/kalshi-live/*.html` pages | `node scripts/live-desk-harness.mjs` (jsdom, stubbed fetch) | **20 pages, 0 failures**; dashboard event leaderboard renders 12 rows; portfolio trade-type breakdown renders rows |
| Full check suite | `npm run check` | Local run after `npm ci` | **24/24 tests pass**; includes signing tests, desk-gate tests, JS syntax, link check, terminal audit and research tests |
| Credential hygiene | Repository tree | Search for the supplied key identifier and private-key PEM body | **No key material in tracked files**; the supplied key is treated as exposed and is not used for any request |
| Research-dashboard test | `tests/research-dashboard.test.mjs` | `node --test` | The baseline assertion waited for the empty-state string “No forward”, but `docs/research/data/paper.json` now contains open forward positions. `main` had already fixed it with a deterministic payload override (`open('portfolio', {paper:{strategies:{}}, account:{status:'not_configured'}})`); the branch kept that variant instead of duplicating the fix. `node --test tests/research-dashboard.test.mjs` → 4/4 pass; no production code changed |
 72b93c4 (feat(desk): event-level dollar leaderboard and trade-type breakdown)
