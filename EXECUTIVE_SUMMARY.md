# Zencoryx1 — Kalshi Demo Executive Summary

**Date:** 2026-12-14  
**Environment:** Kalshi **DEMO** only (`https://demo-api.kalshi.co/trade-api/v2` / recommended `https://external-api.demo.kalshi.co/trade-api/v2`)  
**Active branch:** `arena/95bbe5e6-zencoryx1` (Arena-managed)

## What this is
A GitHub Pages static site + optional signed backend for a Kalshi demo trading desk focused on 5 topics only: **Gas Prices, Elections, Culture, Crypto, Golf**. The dashboard defaults to **SIMULATED** (deterministic, labeled) mode and includes a **LIVE** mode that fetches real Kalshi demo market data when a browser/backend can reach the Kalshi demo API.

## Delivered
- **Dashboard** (`docs/dashboard.html`): topic tabs (5 topics + all), event list sorted by 24h contract volume (`volume_24h_fp`), price chart (30s/5m/1h window), orderbook/liquidity table, two scrolling alert chats (all events + high-ROI watchlist), swing alerts for >= $0.10, resolution table, paper-trade/strategy controls, demo-account panel, demo-order form (backend-gated).
- **SIMULATED engine** (`docs/assets/sim.js`): deterministic seeded prices/volume/orderbook/resolutions, 4 strategies (momentum/mean-reversion/value/liquidity-fade), paper P&L, localStorage persistence.
- **LIVE data path** (`docs/assets/app.js`): fetches `GET /markets?status=open&limit=200`, filters to 5 topics, renders real fields (price/volume/OI/status), fetches `GET /markets/{ticker}/orderbook`. No fabricated live values; missing fields blank. Runtime-unverified from sandbox (egress blocks kalshi.co/vercel.app).
- **Backend** (`server/index.js`, `server/server.js`, `server/server.mjs`): signed Kalshi proxy, CORS, demo-only base URL guard, portfolio reads, demo order route mapped to **Create Order V2** `POST /portfolio/events/orders` (gated by `KALSHI_ALLOW_DEMO_ORDERS=1`).
- **Site/docs**: landing, dashboard, topics, portfolio, strategies, connections, verification, flagged-for-review, limitations, executive summary. GitHub Pages workflow publishes `docs/`.

## Verified official Kalshi references (2026-12-14)
- API environments (demo/prod REST+WS): https://docs.kalshi.com/getting_started/api_environments
- Auth/signing: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
- Get Markets: https://docs.kalshi.com/api-reference/market/get-markets
- Get Market Orderbook: https://docs.kalshi.com/api-reference/market/get-market-orderbook
- Get Balance: https://docs.kalshi.com/api-reference/portfolio/get-balance
- Create Order V2: https://docs.kalshi.com/api-reference/orders/create-order-v2

## Key caveats (manual review required)
- **Exposed demo key must be rotated** (F-01). The key pasted in chat was not committed.
- **Live mode not runtime-verified from sandbox** (F-10). Verify in browser/Vercel.
- **"Highest dollar amount" interpreted as 24h contract volume** (`volume_24h_fp`) (F-09).
- **Topic keyword classifier** may miss/misclassify real markets (F-11).
- **Demo orders not executed/tested** against live demo (F-13). Requires rotated key + backend env + explicit enable.
- **Swing "cause" links are context only**, not verified causation (F-05/F-14).
- **Simulated fills != exchange fills** (F-04).

| Item | Value | Official source |
|---|---|---|
| REST base (demo, recommended) | `https://external-api.demo.kalshi.co/trade-api/v2` | https://docs.kalshi.com/getting_started/api_environments |
| REST base (demo, also supported) | `https://demo-api.kalshi.co/trade-api/v2` | https://docs.kalshi.com/getting_started/api_environments |
| WebSocket (demo, recommended) | `wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2` | https://docs.kalshi.com/getting_started/api_environments |
| WebSocket (demo, also supported) | `wss://demo-api.kalshi.co/trade-api/ws/v2` | https://docs.kalshi.com/getting_started/api_environments |
| Auth | Ed25519 (recommended) or RSA-PSS/SHA-256; headers `KALSHI-ACCESS-KEY`, `KALSHI-ACCESS-TIMESTAMP` (ms, ±30s), `KALSHI-ACCESS-SIGNATURE` (base64 of `timestamp+METHOD+path`, path **without** query string) | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests |
| Key ID (from prompt) | `<redacted-key-id>` (public identifier; safe to reference) | User prompt 2026-12-14 |
| Private key | **Never committed.** Supplied via env vars only. **⚠️ Rotate immediately** — it was pasted in chat (see Flagged for Review). | — |

> **Why a backend proxy?** Kalshi authenticated calls require Ed25519 signing with the private key, which must never ship to the browser. The static GitHub Pages dashboard therefore (a) tries the public demo REST API directly from the browser for market data, (b) uses the signed Node/Vercel backend (`server/`, `api/`) for balance/positions/orders when deployed, and (c) falls back to a clearly-labeled **SIMULATED** live feed so the dashboard is always live and interactive. See `LIMITATIONS.md`.

## Connected-tools suite (all validated 2026-12-14)

GitHub (repo + Pages + PR via `gh`) · Vercel · Supabase · Linear (team X24) · Notion · Google Docs · Google Sheets · Google Drive — each with a limitations entry in `LIMITATIONS.md` and a status row on `docs/connections.html`. Mirrors created: Linear project + issues, Notion executive-summary page, Google Doc + Sheet with the verified tables, Supabase schema for portfolio persistence, Vercel deployment for the API proxy. IDs are logged in `COORDINATION.md`.

## Key numbers (live — see dashboard for current values)

The dashboard computes these live from the feed; static snapshots are in `data/`:

- Swing threshold: **$0.10** (either direction) — alerts fire on `|Δprice| ≥ 0.10`.
- High-ROI filter: `edge = modelProb − marketPrice`; `ROI = edge / marketPrice`; shown only when `ROI ≥ 25%` and `edge ≥ $0.05` (configurable in the UI).
- Chart windows: **30s / 5m / 1h** (seconds / minutes / hours) selectable; Y axis always $0–$1 contract price.
- Starting simulated bankroll: **$10,000** (demo; mirrors Kalshi demo account behavior).

## What to do next (suggestions — also on the site)

1. **Rotate the exposed API key** and store the new private key only in Vercel/Supabase env vars.
2. Deploy the backend (`server/`) to Vercel, set `KALSHI_KEY_ID` + `KALSHI_PRIVATE_KEY`, and point the dashboard at it (`?api=<backend-url>`).
3. Add Supabase persistence (schema in `supabase/schema.sql`) so alerts/trades survive reloads and are queryable.
4. Wire the Kalshi WebSocket (`ticker` + `trade` channels) through the backend for sub-second updates; add catalyst detection (news/RSS timestamps aligned to swing markers).
5. Backtest strategies on resolved history before trusting any ROI signal; simulated fills ignore fees/slippage unless configured.

## Risks & irregularities (non-blocking, for manual review)

- Private key pasted in the prompt → **rotate now** (Flagged for Review #F-01).
- Sandbox cannot reach `kalshi.co` directly → live Kalshi verification must happen from the browser/Vercel; dashboard labels SIMULATED vs LIVE honestly.
- Browser CORS for Kalshi public REST is **unverified** from this environment → proxy path is the reliable route.
- Simulated fills are not exchange fills → portfolio P&L is for strategy comparison only until routed to the demo account.

Full detail: `VERIFICATION.md` (line-by-line), `LIMITATIONS.md`, `docs/flagged.html`.

---

## Addendum — session arena-1293bff5 (2026-12-14): live demo data is now real and self-updating

- **What changed:** a scheduled GitHub Actions collector (`scripts/kalshi/collect.mjs`, `.github/workflows/kalshi-live.yml`) pulls the PUBLIC Kalshi demo REST API every 15 minutes and commits a slim JSON snapshot (`docs/kalshi-live/data/`); a static live desk under `docs/kalshi-live/` renders it and also live-polls the demo API from the browser every 15 s while open.
- **What the live demo data shows (2026-12-14T23:42Z, deeper 45-page sweep):** 7,912 open events / 39,590 markets classified into the five topics — elections 7,500 events · crypto 188 · culture 205 · golf 17 · **gas 2** (AAA national average gas price + WTI $90 — gas is the thinnest demo topic; the topic page shows exactly those rows, or an honest empty state if a sweep finds none). Estimated traded dollars (volume × last): elections ≈ $317.6M, culture ≈ $3.49M, crypto ≈ $742k, golf ≈ $51k, gas ≈ $40.
- **CORS measured, not assumed:** public GETs echo `access-control-allow-origin` for the Pages origin (6/6 HTTP 200); the signed `KALSHI-ACCESS-*` headers are not in the preflight allow-list → signed/account calls stay server-side; this site never signs and never places orders.
- **Alerting & simulation:** swing alerts ≥ $0.10 (last price or two-sided quote midpoint) feed two scrolling chats (all events · high-ROI heuristic picks); four paper strategies open at the quoted ask and settle at YES/NO resolution; portfolio page shows equity, open/closed trades and P&L by strategy × topic. First live run opened 3 `resolution-hold` paper positions (favourites ≥ $0.70 closing within 7 days).
- **Flagged for review:** F-01 key rotation (user action), gas-topic gap, heuristic-not-model, fees excluded, candidate news only, demo-only liquidity, no browser-side signing — full list on `docs/kalshi-live/flagged.html` and in `COORDINATION.md`.

## Addendum — live desk session, commit series `desk/*` (2026-12-14)

**What changed.** The site now has one desk that reads the real Kalshi API. A Supabase Edge Function (`supabase/functions/kalshi`) signs requests with the demo Ed25519 key and exposes a small JSON surface; `docs/desk/` renders it.

**Proof it is live** (all re-runnable):
- `/selftest` → 6/6 probes 200, every one signed; demo balance returned `257000` cents.
- `/universe?env=prod` → 17,952 series scanned, 20 series chosen, **872 open markets**: elections 90, culture 131, crypto 400, gas prices 251, golf 0 (verified: all PGA series settled 2026-12-13).
- `node scripts/desk-harness.mjs` → 14/14 UI assertions, including a $0.12 swing reaching both chat channels.

**Decisions a trader can act on.** Market data is production (public, read-only) because the demo environment only seeds a handful of markets; the account, paper strategies and order strip are demo. Swings are measured on the quoted mid, not on last trade. The “model” chat is an activity-weighted ranking with a documented threshold (0.70), not a probability.

**Still open.** Order placement is untested end to end (F-02), candlesticks unobserved live (F-03), positions/fills field names unconfirmed because the demo account is flat (F-05), and the pasted API key still needs rotation (F-01). Golf has no open markets until the next PGA event (F-04). Details and sources: `docs/review-desk.html`.

## Connected tools
Vercel, Supabase, Linear, Notion, Google Docs/Sheets/Drive connectors validated (read). GitHub used for repo/PR/deploy. See `COORDINATION.md` and `docs/connections.html`.

## Final integration addendum — `arena-df1da94c` (2026-12-14)

The newer `main` tree contains several parallel dashboard variants, including a collector-backed live desk under `docs/kalshi-live/`. This final pass adds one canonical [`findings.html`](findings.html) index and a time-stamped official demo API snapshot in [`data/verified_snapshot.csv`](data/verified_snapshot.csv), links them from the root and docs landings, and enforces source-or-unverified coverage on static table rows. Official sources: https://docs.kalshi.com/welcome · https://demo-api.kalshi.co/trade-api/v2/markets/KXDEMOFUTHOURLY-26DEC15H00-UP · https://github.com/itchywonton558-del/Zencoryx1/blob/main/COORDINATION.md.

Current suite state: Vercel production deployment READY (static mirror), Supabase ACTIVE_HEALTHY with strategies and additional `live_*` tables, Linear/Notion/Google mirrors verified, Google Slides credential validated but unused. `KALSHI_ALLOW_DEMO_ORDERS=0` and a restrictive `ALLOWED_ORIGIN` were set. Authenticated balance/positions/orders remain blank and unverified; the pasted demo key must be rotated. Full checks and irregularities: [`VERIFICATION.md`](VERIFICATION.md), [`LIMITATIONS.md`](LIMITATIONS.md), [`flagged-review.html`](flagged-review.html).

---

## 2026-12-15 Addendum — session `arena-b16a898d` (`arena/b16a898d-zencoryx1`)

- **Live API confirmed active:** `GET https://external-api.demo.kalshi.co/trade-api/v2/exchange/status` returned `exchange_active: true`, `trading_active: true` (5 shards). Re-checked 9 markets across Gas, Elections, Culture, Crypto, and Golf directly against the official demo REST API (`review-2026-12-15.html`).
- **Two finalized `yes` resolutions recorded:** `KXBTC15M-26DEC141830-30` (`settlement_ts: 2026-12-14T23:54:55.403603Z`, `volume_fp: 7484.49`) and `KXDEMOFUTHOURLY-26DEC15H00-UP` (`settlement_ts: 2026-12-15T00:01:38.095679Z`). Recovered previously blank `KXPGATOUR-MAST27-RMCI` volume (`4456.31`, resolving `F-010` in `pages/flagged.html`). Verified `KXAAAGASM-26DEC31-3.30` `-$0.13` swing (`0.4000 → 0.2700`, `volume_24h_fp: 121028.76`).
- **Defects fixed:** `scripts/check-links.js` now respects `<base href>` (fixing 26 false positives so `npm run check` passes); 6 broken 404 `docs.kalshi.com` URL patterns fixed across 12 files; unclosed `</code>` tag fixed in `flagged.html`; `F-02` vs `F-10` contradiction resolved in `data/flagged.json`; `KXBTC15M-26DEC141830-30` `eventTicker` typo fixed in `data/markets_snapshot.json`.
- **Connected apps & auth (2026-12-15):** `list_connector_tools` returned `unsupported` for `github` (`git`/`gh` CLI used) and `disconnected` for `vercel`, `supabase`, `linear`, `notion`, `google_docs`, and `google_sheets`. This prompt supplied only the API key ID (`<redacted-key-id>`) and type (`Ed25519`) with no private key, so no authenticated calls or demo orders were executed. Historical 2026-12-14 external IDs remain logged in `COORDINATION.md` and were not re-verified today.
- **Canonical review page:** [`review-2026-12-15.html`](review-2026-12-15.html) (also linked from [`index.html`](index.html) and [`flagged.html`](flagged.html)).

## Session `2f3c8485` executive addendum (2026-12-15)

- **Scope:** Full line-by-line audit of Kalshi Ed25519 request signers, Create Order (V2) payloads, official `docs.kalshi.com` links, topic classifier/gas series sweep, HTML link checking, and connected-app states.
- **Key fixes landed:**
  1. **Critical signing bug fixed in 4 server/CI signers** (`server/kalshi-server.mjs`, `api/portfolio.js`, `api/a9-signing.js`, `tools/sync_portfolio.mjs`): all four signed relative paths without `/trade-api/v2` (and two omitted query-string stripping), which causes `401 Unauthorized` on every signed call per [API Environments](https://docs.kalshi.com/getting_started/api_environments). Verified offline with throwaway Ed25519 keys via `scripts/test-signers.mjs`.
  2. **Create Order (V2) compliance fixed in 2 files:** `api/a9-order.js` now validates V2 `side` (`bid`|`ask`) instead of `yes`|`no`; `server/kalshi_client.py` migrated from removed V1 `POST /portfolio/orders` (`410 Gone`) to V2 `POST /portfolio/events/orders` per [Create Order (V2)](https://docs.kalshi.com/api-reference/orders/create-order-v2).
  3. **17 broken `docs.kalshi.com` links fixed** (`get_started/api_environments`, plural `api-reference/markets/*`, `api-reference/series/get-series-list`, `api-reference/orders/create-order`).
  4. **Gas coverage & classifier tightened:** `scripts/kalshi/collect.mjs` now sweeps verified active demo gas/diesel series (`KXAAAGASM`, `KXAAAGASD`, `KXAAAGASW`, `KXAAAGASMINTX`, `KXDIESELMINY`, `KXDIESELMAXY`, `KXDIESELYE`, `KXWHENWTIHIT`); `scripts/kalshi/lib.mjs` maps official `Social` category to Culture and adds word boundaries to prevent substring false positives.
  5. **Link checker fixed:** `scripts/check-links.js` now honors `<base href="...">`, resolving 26 false-positive failures on `reports/a9a54808/a9_landing.html`.
- **Current snapshot status (preserved from `main`):** `verified/index.html` (`verified/data.json`, 2026-12-15T04:37Z, partial 60-page / 12,000-event demo sweep) shows **gas 229**, **elections 18,584**, **culture 8,612**, **crypto 1,395**, and **golf 307** open markets, each linking to its official demo API record. Live collector desk remains at `docs/kalshi-live/index.html` and source-linked audit site at `audit/index.html`.
- **Connectors this session (`list_connector_tools`):** `github` = `unsupported` (`git`/`gh` CLI used); `vercel`, `supabase`, `linear`, `notion`, `google_docs`, `google_sheets` = `disconnected`. No private key was supplied in this prompt (only the key ID, redacted, and key type `Ed25519`), so authenticated demo reads/orders were not executed; rotate the key before any authenticated run.

## Line-by-line audit & remediation addendum — `arena-db71dd17` (2026-12-15)

- **Verified official docs & link fixes:** replaced 6 confirmed-404 `docs.kalshi.com` URL patterns (13 occurrences across 12 files) with verified canonical URLs (`getting_started/api_environments`, `api-reference/market/...`, `api-reference/orders/create-order-v2`) and enforced via CI guard in `.github/workflows/pages.yml`.
- **Signing & Create Order V2 fixes:** corrected missing `/trade-api/v2` signing prefix in `api/a9-signing.js`, `api/portfolio.js`, and `server/kalshi-server.mjs` (plus query-string stripping and RSA-PSS detection); added optional `market_ticker` shard auto-routing on V2 `DELETE`; reconciled `api/a9-order.js` and `server/kalshi_client.py` to strict V2 `bid`/`ask` fixed-point `POST /portfolio/events/orders` (env/dry-run gated, matching both `server/kalshi.test.js` and `scripts/test-signers.mjs`); fixed `server/server.js:87` `hit.tServeTime` typo.
- **Topic accuracy & gas/golf coverage:** eliminated substring false positives (`KXETHIOPIA`, `KXSOLO`, `KXVEGAS`, `KXNETH`) in `scripts/kalshi/lib.mjs` and `app.js`, and merged verified live demo gas/diesel/golf series (`KXAAAGAS*`, `KXDIESEL*`, `KXWHENWTIHIT`, `KXPGAR1LEAD`) into `scripts/kalshi/collect.mjs`.
- **CI & link checker:** updated `scripts/check-links.js` to resolve `<base href="...">`, and wired `node server/kalshi.test.js`, `node scripts/check-links.js`, `python3 -m py_compile server/kalshi_client.py`, and the dead-URL `git grep` guard into `.github/workflows/pages.yml`.
- **Connectors this session:** `github` connector `unsupported` (`git`/`gh` CLI used); `vercel`, `supabase`, `linear`, `notion`, `google_docs`, `google_sheets` `disconnected`. Prior sessions' external IDs remain preserved historically; none were modified in this session.
- **Credentials & live trading:** only a demo API Key ID (`<redacted-key-id>`) was supplied (not committed; no private key supplied). No authenticated demo reads or trades were executed. Rotate the key at https://demo.kalshi.co/account/profile if needed.
- **Open manual-review items:** Vercel PR statuses confirmed Hobby build rate-limit (`https://vercel.com/vercx?upgradeToPro=build-rate-limit`), not a code error; `kalshi-live.yml` resumed with commit `f81136c` (`2026-12-15T04:51Z`); review demo data irregularities recorded in `LIMITATIONS.md` (`KXMAXSHARDINGTEST` in `Crypto`, non-standard demo categories, >500M demo election volumes).

---

## Addendum — Strategy Hypothesis Lab, 7-Axis Robustness Critique & Live Connector Audit (2026-12-15, session `arena-86e6862d`)

- **Strategy Hypothesis Lab (`scripts/kalshi/strategy-lab.mjs` + `docs/kalshi-live/strategy-lab.html`):** built a causal, deterministic, zero-look-ahead backtest and 7-axis adversarial stress engine comparing 4 legacy baselines (`H0–H3`) against 3 falsifiable, fee-aware, liquidity-filtered challengers (`H4–H6`) on the real `data/live/` snapshot (run 19 `2026-12-15T07:10Z`: `930` observations across `111` markets, `166.2h` span, `99` settled demo resolutions, `69` alerts, `42` orderbooks).
- **Verified Official Fee Schedule (July 7, 2026 PDF):** taker `round_up(M × 0.07 × C × P × (1−P))`, maker `round_up(M × 0.0175 × C × P × (1−P))` (centicent `$0.0001` rounding; verified fee-free override `KXBTCY`, maker+taker `KXAAAGASM`, `KXBTCMAX125`, `KXBTCMAX150` from `https://kalshi.com/fee-schedule` and `https://kalshi.com/docs/kalshi-fee-schedule.pdf`).
- **Key Empirical Findings (No Overclaiming):**
  - **Zero strategies earn a `ROBUST` verdict** on current demo data. Do not deploy real capital on these signals until prospective two-sided ticks reach `N≥30` independent closed trades per hypothesis.
  - **61% of legacy High-ROI alerts are suspect (`25/41`, run 19):** 23/69 stored alerts are `illiquid_flicker`, 5/69 are `wide_spread`, and 2/69 are `one_sided`; 39/69 are two-sided with spread ≤ `$0.08`.
  - **Challenger `H4-liquid-reversion-tp` vs `H6-liquid-momentum-tp` (out-of-sample progression run 18→19):** `H4` (`PROMISING_LOW_N`): N=5→7 closed, **+$0.85 → +$3.20 net** after $1.80 closed taker fees (80%-power N≈161 trades, placebo `p=0.1443`, HHI `0.18`). `H6` (`REJECTED`): N=5→7 closed on identical timestamps, **−$6.75 → −$11.98 net** (placebo `p=0.8507`).
  - **Live Paper Portfolio Retroactive Fee & Concentration Audit (run 19):** gross realized `−$10.90` → net `−$11.73` (`$0.83` centicent verified-override taker fee drag; `$0.86` conservative cent-rounded `M=1` in `strategy-audit.mjs`); 12/44 open positions carry mirage warnings; `resolution-hold` holds 8/12 (66.7%) open slots in `KXBTCD-26DEC1517` (10/12 = 83.3% crypto, HHI `0.50`, N<sub>eff</sub> `2.0`); `swing-reversion`/`momentum` hold 6/12 (50%) open slots in `KXRT-AVE` (HHI `0.3333`, N<sub>eff</sub> `3.0`).
- **Execution Safety Tool (`tools/demo_smoke_trade.mjs`):** opt-in dry-run-by-default Ed25519 demo balance/positions/fills reader + capped ≤$5 Create Order V2 smoke script (env vars only; never logs/commits keys; F-01 key rotation still required).
- **Connected-App & Deployment Audit (2026-12-15):** `vercel` connector `enabled` (`vercx`, Hobby) — `zencoryx-kalshi-demo` (`prj_93Yj4VUtFFaewUarf72GsCJvTVgC`) and `zencoryx1-kalshi-relay` (`prj_ut1316S7aFYpMF6b2HD1olMnaEVS`) production deploys remain on stale commit `49ec60f` (PR #41), serving hardcoded `authConfigured:false` rather than `main`'s F-45-01 env-backed fail-closed gate; `zencoryx-kalshi-api` (`prj_AjIfiW8neVxWwgKSBxqpcm34EXyR`) prod errored on `49ec60f` before `backend/` existed. `github` connector `unsupported` (`git`/`gh` CLI active); `supabase`, `linear`, `notion`, `google_docs`, `google_sheets` `disconnected`.
- **UI & Hygiene Fixes:** added `docs/kalshi-live/strategy-lab.html` + `strategy-lab.js`, flicker/spread badges in alert chats (`app.js`), merged cleanly with parallel PRs #63–#69 (run 19 `c904d31`, `strategy-audit.mjs`, `research/stress/`, `research/delay/`, security fixes), added `F-23`–`F-26`, wired `strategy-lab.mjs` + `strategy-lab.test.mjs` into `kalshi-live.yml`, `pages.yml`, and `commit-gate.py`.

## Addendum — Pre-registered Strategy Testing & Demo Forward-Test Loop (2026-12-15, session `arena/c5c019e5`)

- **Pre-registered hypothesis test (`data/strategy-lab/HYPOTHESIS.md` + `scripts/strategy/**`):** three hypotheses (H1 swing mean-reversion, H2 swing momentum, H3 execution-quality filter) were written down with fixed falsification criteria **before** the first run, then scored by a parametrized causal replay whose default path is cross-checked against `lib/desk-backtest.mjs` (`tests/lab-strategy.test.mjs`, 12 tests). Robustness battery: seeded permutation null (coin-flipped sides), percentile bootstrap CI on per-trade P&L, 4-fold walk-forward + walk-forward **promotion gate**, quote-slip and 1.5×/2× fee stress, and the Bailey–López de Prado Deflated Sharpe (<https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551>).
- **Honest verdicts on the recorded dataset (889 observations / 111 markets with history / 99 recorded resolutions):** H1 **NOT SUPPORTED** (−$7.37, 14 trades, permutation p≈0.37), H2 **NOT SUPPORTED** (−$44.13, 22 trades, p≈0.995), H3 **NOT TESTABLE** (0 trades passed the documented filter — book-size fields are sparse in the snapshot). **No parameter cell passed the walk-forward gate**, so nothing was promoted to live forward testing on in-sample strength. This converges independently with session `arena-86e6862d` ("0 robust; H4 promising-low-N") and `arena-47f52aa7` ("0/6 pass the 6-gate bar"): on current demo data, **no strategy is shown to be profitable**, and the site says so.
- **Automated demo forward-test loop (`scripts/kalshi/demo-trade.mjs` + `.github/workflows/kalshi-demo-trading.yml`):** Ed25519 signing per the official quick start (<https://docs.kalshi.com/getting_started/quick_start_authenticated_requests>); orders via **Create Order (V2)** `POST /trade-api/v2/portfolio/events/orders` with `side: bid|ask` fixed-point strings (<https://docs.kalshi.com/api-reference/orders/create-order-v2>, legacy V1 endpoint is 410 and never used); account sync via Get Balance / Get Positions / Get Orders (schemas verified against the official reference). Hard-coded demo host (production unreachable), 2 orders × 2 contracts per run, price/spread bounds, append-only redacted ledger, automated PEM-hygiene gate. Runs every 30 min + on push to `main`; degrades to dry-run when secrets are absent.
- **Known blocker (manual review item):** this session's GitHub token cannot create Actions secrets (`gh secret set` → HTTP 403 "Resource not accessible by integration"; also recorded by `arena-86e6862d`). The loop is therefore in **dry-run** (intents recorded, no orders submitted) until `KALSHI_DEMO_KEY_ID` and `KALSHI_DEMO_PRIVATE_KEY` are added under GitHub → Settings → Secrets → Actions — a one-time manual step; everything after that is automated with no manual input.
- **Site additions:** `docs/kalshi-live/strategy-testing.html` (pre-registered lab; deliberately distinct from the companion H0–H6 `strategy-lab.html` owned by `arena-86e6862d`) and `docs/kalshi-live/demo-account.html` (actual demo-account sync + forward-test ledger + paper-vs-actual comparison), both source-linked row by row.
- **Connected tools (2026-12-15):** `vercel` **enabled** (projects `zencoryx1-kalshi-relay`, `zencoryx-kalshi-demo`, `zencoryx-kalshi-api`; production drift and the Hobby `429 api-deployments-flood` quota are tracked by parallel sessions; this session did not add deploy pressure); `github` `unsupported` (`git`/`gh` CLI used); `supabase`, `linear`, `notion`, `google_docs`, `google_sheets` `disconnected`.

**Update (2026-12-15T08:02Z, session `arena/c5c019e5` close-out):** the automated loop is verified end-to-end — the `Kalshi demo forward-test trader` workflow ran on the PR #108 merge push (run `49493481914`, success), refreshed the lab on the enlarged dataset (1,522 observations), appended its forward-test intents to the ledger, and committed automatically. Current auto-refreshed verdicts: **H1 NOT ROBUST** (fade turned positive in-sample: +$4.25 / 23 trades / permutation p≈0.080, but the bootstrap CI still includes 0 and the pre-registered gates correctly withhold support), **H2 NOT SUPPORTED** (−$71.66, p≈0.975 — momentum is convincingly negative), **H3 NOT TESTABLE**. Verdicts regenerate every cycle on the live page; the walk-forward gate decides if/when anything is promoted to live forward testing. Integration: PR #108 (merged) + PR #110 (check fix, merged); `Validate Dashboard` green on `main`; `pages-build-deployment` success; both new pages verified live at <https://itchywonton558-del.github.io/Zencoryx1/docs/kalshi-live/strategy-testing.html> and <https://itchywonton558-del.github.io/Zencoryx1/docs/kalshi-live/demo-account.html>.
## Addendum — Live demo-account read path & bounded order route (2026-12-15, session `1ee6eb68`)

- **Public sanitized account summary (`GET /api/account/summary`, `server/index.js`):** signs Kalshi demo Get Balance / Get Positions / Get Orders server-side (key lives only in Vercel env), then projects a **fixed schema** — cash, portfolio value, position tickers/counts/exposure/P&L/fees, order statuses — with `user_id`, `subaccount_number`, `order_id`, `fill_id`, `client_order_id`, `trade_id` and raw upstream payloads excluded by construction. Cached 60 s; signed calls paced ~1.1 s apart for the basic-tier read budget. Flagged for review as **F-32** with the full field list. Official schemas: <https://docs.kalshi.com/api-reference/portfolio/get-balance> · <https://docs.kalshi.com/api-reference/portfolio/get-positions> · <https://docs.kalshi.com/api-reference/orders/get-orders>.
- **Dashboard integration:** `docs/kalshi-live/demo-account.html` gained a live section that fetches the summary from `zencoryx1-kalshi-relay.vercel.app` (then `zencoryx-kalshi-demo.vercel.app`), renders LIVE values with per-row official-doc links, and on failure shows the verbatim endpoint error instead of inventing values — the committed dry-run snapshot (`data/live/demo-account.json`) remains the fallback source of truth.
- **Bounded demo order route hardening:** `POST /api/orders` now enforces integer contracts **1–10**, price **0.01–0.99**, `client_order_id` `[A-Za-z0-9_-]{1,64}`, and normalizes to official V2 fixed-point strings (`"1.00"`, `"0.2600"`) — after the fail-closed desk gate. `KALSHI_DEMO_*` env aliases are accepted and a host-only `KALSHI_BASE_URL` is normalized to `/trade-api/v2` so the relay project's existing env shape works unchanged. Offline coverage: `tests/desk-account-summary.test.mjs` (6/6, stubbed fetch, throwaway key).
- **Verification loop:** `.github/workflows/demo-account-verify.yml` runs the offline tests plus public probes of relay health / summary / demo-exec health and the paused demo host, emitting results as API-readable annotations (Actions log blobs are unreachable from the sandbox). Pre-merge probe (run `49497853280`): relay `/api/health` **200** (public, no SSO), `/api/account/summary` and `/api/demo-exec` Express **404** (routes land with this PR), `zencoryx-kalshi-demo` **503 `DEPLOYMENT_PAUSED`** — all recorded in **F-33**.
- **Scope coordination:** the automated-execution task was claimed first by session `6c13b7ea` (PR #105, merged: `api/demo-exec.js` desk-token-gated executor + `data/demo-trades` journal); this session did **not** build a competing executor. Vercel writes to `zencoryx-kalshi-demo` were dropped in favor of the relay host (auto-deploys `main`, env already provisioned) to avoid the F-21/F-45-01 owners' pause-and-quota remediation.

## Addendum — Snapshot integrity audit (2026-12-15, session `597ed386`)

- **What was done:** offline, requirement-by-requirement audit of the committed 2026-12-15T18:22:59Z Kalshi-demo snapshot (`docs/kalshi-live/data/*.json`, collector run on GitHub Actions; sandbox cannot reach `*.kalshi.co`, TLS verified failing): 18 checks — demo API-base pin, five-topic scope, ≥$0.10 inclusive alert threshold both directions, alert delta/direction arithmetic, high-ROI heuristic recomputation (edge ≥ $0.05 and ROI ≥ 25%), catalyst "NOT established" labels, YES/NO resolutions with settlement consistency, order-book level validity, tick ordering/range, watch-market scope, strategy/trade categorization, portfolio equity arithmetic, demo-output PEM hygiene, snapshot freshness. New artifacts: `scripts/kalshi/audit-live.mjs`, `tests/session-597ed386-audit.test.mjs` (independent recomputation), `data/live/audit-597ed386.json` (+ site mirror), `docs/kalshi-live/session-597ed386.html`.
- **Result:** **17 pass / 1 flag / 0 fail.** 160 alerts (min |Δ| = 0.10 exactly, 0 below threshold); 74 high-ROI alerts recomputed exactly; 102 resolutions (32 yes / 70 no); 895 watch markets in-scope; 20 order books valid; paper portfolio equity **$39,973.30** on a $40,000 start (realized +$4.00, unrealized −$30.70, fees excluded per snapshot; 48 open / 9 closed). **No strategy is claimed profitable** — prior robustness verdicts stand (e.g. `b6623c9f` NO_STRATEGY_PROVEN_PROFITABLE).
- **Fixed:** baseline `npm run check` failure — `tests/research-dashboard.test.mjs` #4 waited for a "No forward" empty state that committed `paper.json` no longer produces (forward fade/momentum paper rows now render). This session first fixed it by accepting either rendered ledger form (equity-verified locally, suite 4/4); session `5a3413a9` concurrently fixed the same test via deterministic payload override. On merge of `main` (PRs #121/#122) the override variant was adopted (both keep the ~5s wait bound and the paper-vs-account assertions); re-verified with the full suite after the merge. Post-merge re-audits (18:25:42Z run 62, then 18:31:39Z run 65): same 17 pass / 1 flag / 0 fail throughout — latest: alerts 167, high-ROI 77, resolutions 103 (32 yes / 71 no), paper equity $39,972.90 (open value $278.60, unrealized −$31.10); `data/live/audit-597ed386.json` regenerated on the merged snapshot. Engine selftest 22 checks and lab suites 22/22 also pass offline.
- **Flagged (F-597-01):** crude-oil series (`KXWTIMAX`, `KXWTI`, `KXBRENTD`, `KXWTIMIN`) appear inside the kalshi-live gas topic because `scripts/kalshi/lib.mjs:32` regex-maps WTI/crude/Brent into "gas", while the research desk strictly excludes oil. Owner decision recorded (Linear X24-26); history not rewritten. Sources: <https://docs.kalshi.com/api-reference/events/get-events> · <https://docs.kalshi.com/getting_started/api_environments>.
- **Connectors (all enabled this session):** Linear project update + issues X24-25 (F-01 key rotation, owner action) and X24-26 (F-597-01); Google Sheets "Trades & Strategies Log" appended the 9 closed paper trades + audit rows (`Trades Log!A3:H13`); Google Docs exec-summary addendum created (`1u6zfX1OnomyNESax75-zTpuSB_2Ng8m2n-rrQuAbnKM`); Notion exec-summary page appended; Supabase `feaxzaenefobyfiuyyur` read-only ACTIVE_HEALTHY (4 edge functions, 8 migrations); Vercel relay production READY on `1c23443` (`dpl_2RMLaVArp7TGPDHYEccZowVkjmby`). No Vercel/Supabase settings changed; no duplicate demo-order executor built (existing `scripts/kalshi/demo-trade.mjs` loop stays dry-run — `gh secret list` HTTP 403, F-01 rotation pending).
---

## Session 5a3413a9 addendum (2026-12-15)

**Full-suite audit + dashboard acceptance.** All 8 connected apps validated enabled simultaneously for the first time (Vercel, Supabase, Linear, Notion, Google Docs/Sheets/Drive/Slides). Live desk snapshot 2026-12-15T08:51:22Z: 9,910 events / 89,910 markets scanned; 895 watched; 112 swing alerts ≥ $0.10 (54 high-ROI heuristic); 102 resolutions (32 YES / 70 NO); paper portfolio $39,945.50 (48 open / 9 closed, SIMULATED). Strategy Lab re-run (1,680 ticks): H1 −$28.41 NOT SUPPORTED, H2 −$72.79 NOT SUPPORTED, H3 NOT TESTABLE (0 trades). Robustness: insufficient-sample (n=9, Wilson [12.1%, 64.6%]). Dashboard acceptance: 11/12 PASS, 1 PARTIAL (authenticated demo-account path unconfigured, F-34). `npm run check`: 241 documents, 3,147 links, 0 broken; 1 pre-existing research-test failure (F-35, reproduced on clean main). Session site: `docs/session-5a3413a9/`. Demo only; no real money. Sources: [Kalshi demo env](https://docs.kalshi.com/getting_started/demo_env), [API environments](https://docs.kalshi.com/getting_started/api_environments).

## Addendum — Session `5f99f85b` (2026-12-15): refresh, verification & connector audit

- **Refresh:** collector run [49614112682](https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49614112682) succeeded; snapshot `2026-12-15T18:22:59Z` committed as [1c23443](https://github.com/itchywonton558-del/Zencoryx1/commit/1c23443) (previous snapshot about 9.5 h older). Counts: 10,063 events, 116,065 markets, 895 watch, 160 alerts (74 high-ROI), 102 resolutions. Source: [data/live/meta.json](data/live/meta.json).
- **Paper portfolio (simulated, not Kalshi account orders):** equity $39,973.30; realized +$4.00; unrealized −$30.70; 9 closed trades, 3 wins / 6 losses. Source: [data/live/portfolio.json](data/live/portfolio.json).
- **Robustness:** verdict `insufficient-sample` (n = 9; minimum 30 for any claim; breakeven not cleared). No profitability claim is made. Source: [data/live/robustness.json](data/live/robustness.json).
- **Strategy lab (offline re-run, seed 42):** H1 and H2 NOT SUPPORTED, H3 NOT TESTABLE, zero promotion candidates. Source: [data/strategy-lab/report.json](data/strategy-lab/report.json).
- **Checks:** `npm run check` passes (exit 0). The research-dashboard test is stable on `main` (efaa3d51); this session made no test change (flag F-S5-02). Kalshi demo REST is unreachable from the build sandbox (HTTP 000), so live reads run only in GitHub Actions (flag F-S5-03).
- **Connectors:** Vercel, Supabase (`zencoryx-kalshi-demo`, ACTIVE_HEALTHY), Notion, Linear, Google Sheets, Google Docs, Google Drive and Google Slides validated successfully. GitHub connector lookup is `unsupported`, so `git`/`gh` are used. No connector writes were made this session (flag F-S5-07).
- **Open flags (do not block merge):** F-S5-04 scheduled collector cron never fires; F-S5-05 demo account still dry-run (owner must set `KALSHI_DEMO_*` secrets); F-S5-06 exposed key rotation still pending (F-01). Details: [session status page](docs/kalshi-live/session-5f99f85b.html) and [Flagged for review](docs/kalshi-live/flagged.html).

## Addendum — Session `dc730210` (2026-12-15): demo forward-test runner fails closed (issue #118)

- **What changed:** `scripts/kalshi/demo-trade.mjs` now enforces the limits it declares: order submission is blocked unless all three account reads (balance, positions, orders — cursor-paginated) succeed, open positions **and** resting orders leave room under `maxOpenDemoPositions`, the daily order cap has room, the signal is ≤ 900 s old, and a two-sided order book snapshot ≤ 120 s old shows executable depth ≥ the order size; one lane per ticker per run (opposing lane recorded as skipped). Any order POST needs **both** `--place` and `KALSHI_ALLOW_DEMO_ORDERS=1`. Sources: [Get Positions](https://docs.kalshi.com/api-reference/portfolio/get-positions) · [Get Orders](https://docs.kalshi.com/api-reference/orders/get-orders) · [Get Market Order Book](https://docs.kalshi.com/api-reference/market/get-market-orderbook) · [Create Order V2](https://docs.kalshi.com/api-reference/orders/create-order-v2).
- **Workflow:** `.github/workflows/kalshi-demo-trading.yml` is now manual-dispatch only (schedule removed), `place_orders` defaults to `false`, and credentials/flag are gated on repo variables `KALSHI_DEMO_KEY_ROTATED=1` and `KALSHI_DEMO_EXECUTION=1`.
- **Live read evidence (read-only, 18:24Z):** relay `GET /api/account/summary` returned 200 with cash `$2,567.3326`, portfolio value `$2.00`, 3 positions (`KXBTCY-27JAN0100-B32500/-B37500/-B42500`, 5 YES each), 4 orders (3 executed, 1 canceled) — the earlier relay 404 (F-33 observation) is resolved for the read path. The committed `data/live/demo-account.json` is still `mode: dry-run` and the 8 ledger rows are all dry-run; the three executed orders are **not attributable** to the ledger (flagged F-DC-3, left blank, not inferred).
- **Dry-run proof:** executing the hardened runner with `--dry-run` on the committed 18:29Z snapshot yielded **0 intents** and 166 recorded block reasons (`quote-stale`/`orderbook-missing`). No order was placed; nothing in `data/live/**` was modified.
- **Verification:** `node --test tests/demo-runner-safety.test.mjs tests/lab-demo-trade.test.mjs` 27/27; `npm run check` exit 0 (39/39 + 24/24 tests, link check 0 broken). Report: [docs/session-dc730210/index.html](docs/session-dc730210/index.html).
- **Unchanged verdicts:** no strategy has demonstrated a profitable edge on recorded demo data (H1/H2 NOT SUPPORTED, H3 NOT TESTABLE); robustness sample n = 9 < 30. This change only makes the forward test safe to run.
- **Flags:** F-01 demo private-key rotation still open (owner action); F-DC-4 Actions secrets/variables unreadable with the integration token; F-DC-5 opposing lanes across runs still share one netted book.
## Addendum — Full connector-suite audit & final integration (2026-12-15, session `e312263b`)

- **First session with all 8 connectors enabled** (vercel, supabase, linear, notion, google_docs, google_sheets, google_slides, google_drive; github via `git`/`gh`). Live records created: Linear issue **X24-30** (<https://linear.app/x2412/issue/X24-30>), Notion audit page `437f5ba3-4326-8120-b2f5-c7df38ad4858`, Google Doc `1S2PXfxZ8NPDhoIxTSOZupX7TlRFDSw18Du5hs3fPumE`, Google Sheet `1bfrrFPKQGKjfhVMZwTTNDSJK22BFoSZh0UzojUFQmRo` (Verification / Connector audit / Open flags — 130 cells). Detail: <https://itchywonton558-del.github.io/Zencoryx1/docs/session-e312263b/connectors.html>.
- **Baseline is green:** `npm run check` exits 0 (terminal 39/39, research 24/24) after PR #117 (session `efaa3d51`) fixed the stale research portfolio empty-state test with fixture overrides; this session's takeover closed as already-resolved with no duplicate edits.
- **Supabase degraded:** `list_projects` → HTTP 502 (provider-side; **F-E312-01**), while `validate_credential` and `list_organizations` succeeded — project inventory left blank and flagged, not inferred. Vercel relay verified production READY at `1c23443` (Hobby; git auto-deploy disabled on the project) — read-only, no settings changed.
- **Carried forward unchanged:** no strategy yet shown profitable on recorded demo data (3 labs converge); automated demo loop stays dry-run until the two `KALSHI_DEMO_*` Actions secrets exist (R-25/F-33); rotate the exposed demo key (F-01).


## Addendum — Session `81426333` (2026-12-15): Supabase z7 live-desk pipeline repaired (root cause)

- **Finding:** the Supabase-backed live desk (`desk-api` Edge Function, project `feaxzaenefobyfiuyyur`) was dead in production. Every 5-minute discovery run failed with PostgREST PGRST204 — `Could not find the 'market_count' column of 'z7_events'` — because the collector's published leader rows carry `market_count` (present in `docs/terminal/data/live-markets.json`) while `z7_events` never had that column. Measured 18:25–18:34Z: `z7_events`/`z7_markets`/`z7_ticks`/`z7_swings`/`z7_sim_trades` all 0 rows, `z7_jobs.discover` 226 failed runs with `last_success_at` null, `quotes` reporting `tracked: 0, need_discovery: true`, pg_cron jobs active.
- **Fix (live):** additive migration `supabase/migrations/20261215_z7_events_market_count.sql` applied via the Supabase connector as migration `20261215183137` (nullable `z7_events.market_count integer`); `eventRow()` in `backend/edge/desk-api-entry.mjs` now always emits `market_count`, with regenerated `supabase/functions/desk-api/index.ts` + `bundle.js`; regression test `tests/session-81426333-market-count.test.mjs` (3/3).
- **Verified after fix:** 18:35Z discover run succeeded (`persisted_events` 25, `persisted_markets` 653, `quote_ticker_count` 69, `complete_scan` true); at 18:39Z `z7_events` 25, `z7_markets` 653, `z7_swing_state` 69, `z7_ticks` 713 and rising ~every 15 s; first live alert `KXECCOMPACT-30` (+$0.98, `official_previous_trade`, 18:37:15Z); public `/desk-api/snapshot` returns the 25 ranked in-scope events and 69 quote-tracked markets with `private_routes_locked: true`.
- **Overlap:** session `5bd3d9b0` (claimed 18:29:46Z) performed the F-30/F-31 redeploy (gated `desk-api` v18, `kalshi` v13, `DESK_ACCESS_TOKEN`, `DESK_DEMO_TRADING_ENABLED=false`); this session dropped that step and only recorded the post-deploy probe state.
- **No strategy profitability claim.** `z7_sim_trades` and `z7_demo_orders` were 0 at 18:39Z; whether paper trades open on future model-liked swings is not yet observed. Report: [docs/kalshi-live/session-81426333.html](docs/kalshi-live/session-81426333.html). Flag row F-814-01 (Resolved) on [flagged.html](docs/kalshi-live/flagged.html).
