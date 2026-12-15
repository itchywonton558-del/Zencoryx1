# Zencoryx Kalshi Demo Dashboard

Static GitHub Pages dashboard for tracking **Kalshi demo** markets across five topics only:
- Gas prices
- Elections
- Culture (mapped to Kalshi Entertainment category)
- Crypto
- Golf

## Where to start (the published site)

| Page | Path | What it is |
|---|---|---|
| Landing hub | [`index.html`](index.html) | Live KPIs, the five topic desks, the newest swing alerts and links to everything else |
| Live desk | [`docs/kalshi-live/dashboard.html`](docs/kalshi-live/dashboard.html) | The dashboard: dual alert chats (≥ $0.10), price chart with selectable time windows, order-book liquidity, live market table |
| Topics | [`docs/kalshi-live/topics.html`](docs/kalshi-live/topics.html) | One page per topic: gas prices, elections, culture, crypto, golf |
| Portfolio | [`docs/kalshi-live/portfolio.html`](docs/kalshi-live/portfolio.html) | Simulated equity, open/closed paper trades, P&L by strategy and topic |
| Resolutions | [`docs/kalshi-live/resolutions.html`](docs/kalshi-live/resolutions.html) | Events followed until they settle YES / NO |
| Strategy lab | [`docs/kalshi-live/strategy-lab.html`](docs/kalshi-live/strategy-lab.html) | H0–H6 verdict matrix + 7-axis robustness critique (fee-aware challengers vs legacy baselines) |
| Strategy testing | [`docs/kalshi-live/strategy-testing.html`](docs/kalshi-live/strategy-testing.html) | Pre-registered H1–H3 hypotheses with pass/fail falsification gates, walk-forward, bootstrap, permutation, DSR |
| Demo account | [`docs/kalshi-live/demo-account.html`](docs/kalshi-live/demo-account.html) | Actual demo-account sync + forward-test order ledger, paper-vs-actual comparison |
| Sources & verification | [`docs/kalshi-live/sources.html`](docs/kalshi-live/sources.html) | The official page behind every field used |
| Flagged for review | [`docs/kalshi-live/flagged.html`](docs/kalshi-live/flagged.html) | Every unverified value, limitation and irregularity, with source links |
| Strategy lab & account audit (94307ecf) | [`docs/session-94307ecf/index.html`](docs/session-94307ecf/index.html) | Source-linked paper evidence, strategy robustness, separate demo-account tracking and flagged review |
| Make it more live | [`docs/kalshi-live/suggestions.html`](docs/kalshi-live/suggestions.html) | Prioritised interactivity proposals, labelled implemented / possible / blocked |

## How the live data is produced
- The `Kalshi demo live collector` workflow (`.github/workflows/kalshi-live.yml`) runs `scripts/kalshi/collect.mjs` against the **public, unauthenticated** demo REST API — no key, no signing, no orders.
- Engine state (price baselines, tick history, alerts, paper positions, resolutions) is committed as `data/live/engine-state.json`, so a cache miss or a new branch cannot reset the swing baselines and silence the alert feed.
- Hourly **official candlesticks** (7 days) for the top watch markets give the chart real history and produce candle-derived ≥ $0.10 alerts, tagged `official candle history`.
- Refresh on demand: `gh workflow run kalshi-live.yml` · Render check: `node scripts/live-desk-harness.mjs` · Link check: `node scripts/check-links.js`.

## Strategy testing & demo forward-test
- `data/strategy-lab/HYPOTHESIS.md` pre-registers the hypotheses and their falsification criteria; `node scripts/strategy/run-lab.mjs` replays the recorded dataset (causal, cross-checked against `lib/desk-backtest.mjs`) and writes `data/strategy-lab/*` — bootstrap CIs, permutation nulls, walk-forward folds, cost/fee stress, Deflated Sharpe.
- Current verdicts are **negative / not testable** — no strategy is shown to be profitable on recorded demo data, and nothing is promoted to live trading on in-sample strength (walk-forward gate only).
- `scripts/kalshi/demo-trade.mjs` + `.github/workflows/kalshi-demo-trading.yml` run the automated forward test on the Kalshi **demo** account (mock funds) via Create Order (V2) with strict risk caps and a redacted append-only ledger (`data/live/demo-trades.json`, `data/live/demo-account.json`). It runs dry-run until the two `KALSHI_DEMO_*` Actions secrets are configured (see `LIMITATIONS.md`).
- Tests: `node --test tests/lab-strategy.test.mjs tests/lab-demo-trade.test.mjs`.

### Separate strategy lab and optional demo-account workflow
- Offline paper reconciliation and artificial fixtures: `node scripts/session-94307ecf/run.mjs --offline`. The fixture is synthetic, not market evidence.
- Rebuild and check the seven-page site: `node scripts/session-94307ecf/build-site.mjs` and `node scripts/session-94307ecf/check-site.mjs`. Unit tests: `node --test tests/session-94307ecf-strategy-lab.test.mjs`.
- The main-branch GitHub workflow reads fresh `KALSHI_DEMO_KEY_ID` and `KALSHI_DEMO_PRIVATE_KEY` secrets only; the disclosed key is blocked. The workflow can be forced read-only with `STRATEGY_LAB_DEMO_EXECUTION=0`. It uses one-contract IOC orders, at most three attempts per UTC day, and blocks new writes while an uncertain order remains unresolved. No credential is stored in the repository or browser.
- Account balance, positions and fills are separate from paper P&L. Missing account evidence is left blank; no profitability claim is made.

## What it includes
- Live browser polling of Kalshi demo public market data (`https://external-api.demo.kalshi.co/trade-api/v2`)
- Verified snapshot fallback (`data/markets_snapshot.json`)
- Swing alerts for price moves >= $0.10 (all events + high-ROI filtered feed)
- Paper-trade simulation and strategy analytics (local browser state)
- Resolution tracking (yes/no when available)
- Price chart, liquidity/orderbook snapshot, and source-linked tables
- Verification + flagged-for-review pages

## Important
- **Demo environment only** (mock funds). Not financial advice.
- No API keys or private keys are stored in this repo.
- Every table row includes an official source link. Unconfirmed values are left blank and flagged.

## Official sources
- https://docs.kalshi.com/getting_started/api_environments
- https://docs.kalshi.com/getting_started/demo_env
- https://docs.kalshi.com/getting_started/quick_start_market_data
- https://docs.kalshi.com/getting_started/api_keys
- https://docs.kalshi.com/api-reference

## Local preview
Serve the folder with any static server, e.g.:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/`.

## Refresh snapshot
From a network that can reach the Kalshi demo API:

```bash
python3 scripts/fetch_snapshot.py > data/markets_snapshot.json
```

## Docs
- `docs/EXECUTIVE_SUMMARY.md`
- `docs/CONNECTOR_LIMITATIONS.md`
- `pages/sources.html` (verification)
- `pages/flagged.html` (manual review)

---

## Other integrated work on `main` (preserved)

# Kalshi Demo Market Monitor

Focused dashboard for Kalshi demo markets in gas prices, elections, culture, crypto, and golf. The repository now includes the previously integrated GitHub Pages site under `docs/` and a live-capable, API-backed dashboard source at the repository root (`index.html`, `app.js`, `style.css`) with topic pages, order book, candlestick view, price-alert feed, a proposed Supabase schema, and a read-only Node service.

## Executive summary

The existing Pages site and its simulated/paper-trading views are clearly marked simulated; they are not Kalshi market observations, account positions, real fills, or verified P&L. The root dashboard source polls the Kalshi demo REST API via the optional Node proxy, classifies events by keyword, requests market data/orderbook/candlesticks, and detects observed quote changes of at least $0.10. Alerts persist only in browser local storage. No live WebSocket, event-causality attribution, model ROI ranking, order placement, portfolio reconciliation or resolution ingestion is active. Do not use any values or strategies as investment advice.

Kalshi documentation was checked for environment URLs and Ed25519 signing. The request included a private signing key; it was not copied into the repository, and must be revoked/rotated before use. The workspace cannot reach Kalshi hosts, so the current API response schema and market data are not verified from this session. The UI leaves unavailable values blank and surfaces feed errors.

## Root dashboard preview / API service

Run a static server from repo root to preview the root interface. Without a backend it reports unavailable data. The optional API proxy:

```sh
KALSHI_API_KEY_ID='your-demo-key-id' \
KALSHI_PRIVATE_KEY_PEM="$(cat /secure/location/kalshi-demo.pem)" \
PORT=8080 node server/server.mjs
```

Keep the PEM only in server-side secret storage. The proxy defaults to `https://external-api.demo.kalshi.co` and allows GETs only for market/event routes. It does not expose portfolio or write routes. Add authentication, rate-limiting and a strict `ALLOWED_ORIGIN` before internet deployment; this is a prototype service, not hardened production code.

## Pages deployment

Current GitHub Pages workflow publishes `docs/` on `main`; repository Pages status was `built` on 2026-12-14 at `https://itchywonton558-del.github.io/Zencoryx1/`. Existing pages and their clear simulated labels are maintained. The root live-capable dashboard source is copied to the published `docs/live/` subdirectory and linked from the landing navigation; it requires a same-origin proxy to populate API data. The optional Node backend itself is not published by Pages; Pages is static and cannot run Node.

## Source and review documents

- [Official source register](docs/SOURCES.md)
- [Connected-tools capability / limitation log](docs/INTEGRATIONS.md)
- [Flagged for Review](pages/flagged-review.html) (root dashboard source)
- [Integrated site review findings](docs/flagged.html)
- [Existing limitations](LIMITATIONS.md)
- [Verification log](VERIFICATION.md)

## Known limitations

- No real API feed is deployed; upstream routes and response shapes remain to be checked in an authorized demo environment.
- Polling at 10 seconds can miss intermediate price moves and is not a substitute for WebSocket streaming.
- Alert history/baseline is browser-local. No persistent event/price stream is set up.
- Keyword categories can be wrong; volume sorting uses reported contract volume, not dollar liquidity.
- Model watchlist is a manual category filter, not an ROI model.
- No trading, portfolio, resolution or P&L integration is active. Existing simulator content is explicitly simulated.
- No external Vercel, Supabase, Linear, Notion, or Google resource was configured/modified by this session. Supabase schema is a proposal only.
- The shared private key was exposed in the prompt; rotate/revoke it.

See [COORDINATION.md](COORDINATION.md) for parallel task status and notes.


## Session arena-7fdb913a additions (2026-12-14, PR #11)
Parallel-session integration: this session's dashboard variant is preserved at `docs/dashboard-zen.html` + `docs/portfolio-zen.html` (`docs/assets/app-zen.js`), topic-locked pages at `docs/topics/*.html`, a second signed proxy at `server/server.js` (env-gated demo orders via Create Order V2), applied Supabase migration in `supabase/migrations/`, page builders + link checker in `scripts/`, and review pages `docs/limitations.html` + `docs/sources.html`. The canonical live site remains main's `/docs` integration (GitHub Pages workflow). Rotate the pasted demo key before any authenticated use; no keys are committed.

## Session arena/5c6fe56f — live desk (2026-12-14)

- **Root desk**: `index.html` + `app.js` + `style.css` poll the Kalshi **demo** public REST (`https://external-api.demo.kalshi.co/trade-api/v2`, alt `demo-api.kalshi.co`) from your browser (or same-origin `/api/kalshi` proxy on Vercel). Five topics only — gas prices, elections, culture, crypto, golf — grouped, highest-dollar first.
- **Alerts**: two scrolling chats (all events; model-selected). Fires on poll-to-poll |Δ| ≥ $0.10; basis printed on each alert. ROI watchlist score is an unvalidated heuristic (F-04).
- **Chart**: seconds (live ticks) / minutes / hours (1-min & 60-min candlesticks per official docs); order book with contracts + $ liquidity per level (YES/NO bids only).
- **Resolutions**: recorded only from the API `result` field; paper strategies (momentum-10, fade-10, volume-leader, manual) with per-strategy/per-topic P&L; CSV export for the Google Sheet.
- **Pages**: `gas.html`, `elections.html`, `culture.html`, `crypto.html`, `golf.html`, `executive-summary.html`, `flagged-review.html`. The parallel sessions' `docs/` site (PRs #3–#14) is preserved on `main`.
- **Server bridges** (env-gated, keys never in browser/repo): `api/kalshi.js` public proxy, `api/sync.js` Supabase bridge, `api/portfolio.js` + `server/kalshi-server.mjs` authenticated demo signer. **Rotate the pasted key first** (Linear X24-2).
- **Suite**: Supabase `zencoryx-kalshi-demo` (kalshi_* tables, strategies seeded), Linear project with X24-2/X24-5..X24-12, Notion + Google Doc addenda, Sheets headers. Details + honest limits: `flagged-review.html`, `docs/CONNECTIONS.md`.
- **Not verified from the build sandbox** (kalshi.co TLS blocked): live prices/balances (F-06). The desk shows an honest error instead of fabricated data.

---

## Session `arena-1293bff5` — live Kalshi demo data pipeline + static live desk (2026-12-14)

Additive build; nothing above was replaced. New paths: `scripts/kalshi/**`, `.github/workflows/kalshi-live.yml`, `data/live/**` (slim snapshots), `docs/kalshi-live/**` (the live site), Supabase `live_*` tables.

- **Live data without a backend.** A scheduled GitHub Actions workflow (`Kalshi demo live collector`, every 15 min) calls the PUBLIC Kalshi **demo** REST API (no API key): `/exchange/status`, `/events?status=open&with_nested_markets=true` (paged), a targeted series sweep for golf/crypto/gas, `/markets?tickers=` refresh to catch settlements, and `/markets/{ticker}/orderbook?depth=10` for alert + top-dollar markets. A live run at 2026-12-14T23:39Z classified the open-event inventory into the five topics; the deeper 45-page sweep (9,000 events) classified **7,912 open events / 39,590 markets** (elections 7,500 · crypto 188 · culture 205 · golf 17 · **gas 2** — gas is the thinnest demo topic: an AAA national average gas price event and a WTI $90 event). Topic pages always show exactly what the sweep classified, or an honest empty state.
- **Live in the browser too.** The collector records a CORS probe (`docs/kalshi-live/data/cors-probe.json`): public GETs return `access-control-allow-origin` echoing the Pages origin (6/6 reads, HTTP 200), while the signed `KALSHI-ACCESS-*` headers are NOT in the preflight allow-list. So the static site live-polls the demo API every 15 s directly and shows an honest "live poll blocked" badge if a visitor's network blocks it.
- **Alerting (≥ $0.10 either direction).** Deterministic detector on last price and on two-sided quote midpoint (`scripts/kalshi/lib.mjs`), stored by the collector and mirrored live in the browser. Two scrolling chats on the dashboard: **All events** and **High-ROI model picks** (transparent reversion heuristic: edge ≥ $0.05 AND ROI ≥ 25% — not a trained model).
- **Simulated trading (paper only).** Four strategies (`swing-reversion`, `model-high-roi`, `momentum`, `resolution-hold`), $10,000 paper cash each, 10 contracts per trade, held to YES/NO resolution; portfolio, by-strategy, open/closed trades, and P&L by strategy × topic on `docs/kalshi-live/portfolio.html`.
- **Chart + liquidity.** Canvas price chart with selectable X windows (60s · 5m · 15m · 1h · 4h · 24h · 7d), Y = YES price in cents, alert markers with the dollar move; order-book depth panel from the official bids-only shape (yes ask = 1 − best no bid).
- **Tests.** `node scripts/kalshi/selftest.mjs` (20 offline checks), mock-exchange end-to-end run (alerts → trades → settlement), jsdom render of all 15 pages in offline-fallback and live-poll modes, `node scripts/check-links.js` (0 broken).
- **Not used:** the pasted Ed25519 key (treat as exposed — rotate; F-01) and any signed/portfolio/order endpoint. No real or demo-account orders are placed.
- Live site: `docs/kalshi-live/index.html` (published with the rest of `docs/`).

## Live desk (this session, 2026-12-14)

`docs/desk/` is the working desk and the only UI that reads Kalshi directly.

- **Backend**: `supabase/functions/kalshi` — a public, CORS-open Supabase Edge Function (Deno) that signs Kalshi calls with Ed25519. The private key lives only in Supabase secrets; it is never sent to the browser and is not in this repo. `api/[...route].js` is a Node mirror for Vercel, kept as a fallback.
- **Routes**: `/health`, `/selftest`, `/universe` (series discovery + per-topic market set), `/markets`, `/market`, `/orderbook`, `/candles`, `/series`, `/events`, `/portfolio` (demo only), `POST /order` (demo only, gated by `KALSHI_ALLOW_DEMO_ORDERS=1`).
- **Environments**: market data defaults to **production, public and read-only**; the demo account is used for balance, positions and orders. The order strip refuses to send while the feed is on production prices.
- **Verified**: `curl https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/kalshi/selftest` → 6/6 signed probes 200; universe build 2026-12-14T23:22Z found 872 open markets across the five topics (golf 0 because every PGA series was between events — see the review log).
- **Test**: `node scripts/desk-harness.mjs` runs the page in jsdom against fixtures copied from real payloads (14 assertions, all passing).
- **Review log**: `docs/review-desk.html` lists every verified claim with its official Kalshi source and every open item (F-01…F-14).

## Session arena/1ce6e992 — verified-field live dashboard (2026-12-14)

Adds a second, schema-verified live dashboard alongside the existing desks (all preserved):

- **Pages**: `dashboard.html` (dual scrolling chats for ≥$0.10 swings, price chart with 5m/15m/1h/6h/24h ranges + official candlestick seeding, liquidity depth via `orderbook_fp`, resolution tracker with settlement-source links, paper trading with 3 strategies + equity curve, CI-synced portfolio panel), plus `analysis.html`, `verification.html` (row-per-row official source links), `flagged.html` (F-01…F-10), and my `executive-summary.html`.
- **Field names verified against official docs** (2026-12-14): `last_price_dollars`, `volume_24h_fp`, `orderbook_fp.yes_dollars/no_dollars` (bids only; `YES ask = 1 − best NO bid` per official reciprocal rule), `/events` (titles + `series_ticker` + `settlement_sources`), candlesticks `period_interval=1|60|1440`, `position_fp` sign = YES/NO, balance `*_dollars` fields. Verification rows V-14…V-20 in `data/sources.json`.
- **CI**: `cors-probe.yml` measures REST CORS + signed preflight + anonymous WS handshake → `data/cors-probe.json` (evidence for F-01/F-03/F-09); `sync.yml` signs portfolio reads server-side and skips gracefully when secrets are unset (F-10); `pages.yml` validates both dashboard file sets + `docs/` links, then deploys the repo root.
- **New flags**: F-08 (keyword topic classification), F-09 (WS handshake needs auth headers browsers can't send → REST polling), F-10 (secrets admin 403 with this session's token; demo key material not in this session's context — admin must `gh secret set KALSHI_DEMO_KEY_ID` / `KALSHI_DEMO_PRIVATE_KEY`).
- **Category subpages**: landing now links `gas.html`, `elections.html`, `culture.html`, `crypto.html`, `golf.html` directly.

## Final integration reconciliation — `arena-df1da94c` (2026-12-14)

Additive final pass on the newer multi-dashboard `main` tree. [`findings.html`](findings.html) is a single source-linked findings index; [`data/verified_snapshot.csv`](data/verified_snapshot.csv) records one official public demo market/order-book response fetched at 2026-12-14T23:29:02Z. The root landing and `/docs/` landing now link to those findings. Every static HTML table row either has an official source link or an explicit `unverified / project observation` label, without changing column counts.

- Official Kalshi sources: https://docs.kalshi.com/welcome · https://docs.kalshi.com/getting_started/api_environments · https://docs.kalshi.com/getting_started/quick_start_authenticated_requests · https://docs.kalshi.com/api-reference/market/get-markets · https://docs.kalshi.com/api-reference/market/get-market-orderbook · https://docs.kalshi.com/api-reference/orders/create-order-v2 · https://docs.kalshi.com/websockets/websocket-connection.
- Live snapshot source: https://demo-api.kalshi.co/trade-api/v2/markets/KXDEMOFUTHOURLY-26DEC15H00-UP and its `/orderbook`.
- Verification: `npm run check` passed; `scripts/check-js.js` checked 42 JavaScript files; `scripts/check-links.js` checked 91 HTML documents / 946 relative links with zero broken links; all 91 HTML documents parse; static table audit reports zero uncovered rows; secret scan found no exposed key ID or private-key body.
- Deployment/security: the custom Pages workflow is validation-only, so legacy `main:/` is the single publisher. Vercel `KALSHI_ALLOW_DEMO_ORDERS` was set to `0` and `ALLOWED_ORIGIN` to `https://itchywonton558-del.github.io`. PR #15 is closed as superseded because `main` already normalizes orders to Create Order V2 and reads `orderbook_fp`; its official-route concerns are covered.
- Open review items: rotate the exposed demo key; verify signed account reads/orders; reconcile Supabase migration drift; backtest the ROI heuristic; add a signed WebSocket relay; do not treat news-search links as proven causes.


---

## Final integration audit site (`arena/60f8c973-zencoryx1`)

A clean, source-linked static audit site is published at [`audit/index.html`](audit/index.html). It contains the canonical landing page, dashboard, five category subpages, executive summary, official source register, connected-tool limitations, line-by-line verification log, and a clearly labeled Flagged for Review page. It uses `data/verified-snapshot.json` and is checked by `python3 scripts/verify_audit_site.py`. The latest live desk remains available under `docs/kalshi-live/`.

## 2026-12-15 verification & bugfix pass (`arena/b16a898d-zencoryx1`)

See [`review-2026-12-15.html`](review-2026-12-15.html) for the latest line-by-line repository review: fixed `scripts/check-links.js` `<base href>` handling (0 broken links across all 149+ HTML documents), replaced 6 broken 404 `docs.kalshi.com` URL patterns across 12 files, fixed an unclosed `</code>` tag in `flagged.html`, resolved the `F-02` vs `F-10` contradiction in `data/flagged.json`, recovered `KXPGATOUR-MAST27-RMCI` volume (`4456.31`, resolving `F-010`), recorded finalized `yes` settlements for `KXBTC15M-26DEC141830-30` and `KXDEMOFUTHOURLY-26DEC15H00-UP`, and logged the 2026-12-15 disconnected connector states (`vercel`, `supabase`, `linear`, `notion`, `google_docs`, `google_sheets`) and missing Ed25519 private key.

## Stale-claim takeover + verification pass (`arena/423a02c4-zencoryx1`, 2026-12-15)

Session `arena-7c04567a` stopped committing at 2026-12-15T00:38Z with T9/T10/T11 still `in progress` and no open PR; under the 60-minute rule its scope was taken over by `arena/423a02c4` and merged from branch `arena/7c04567a-zencoryx1` (conflicts resolved in `COORDINATION.md` and the two `meta.json` snapshots — newer snapshot kept, verified `docs.kalshi.com/getting_started/` URL restored after `get_started/` returned 404).

- **Terminal workspace now in the tree:** [`docs/terminal/index.html`](docs/terminal/index.html) — sourced trader workspace with topic subpages (gas/elections/culture/crypto/golf), portfolio, strategies, resolutions, verification and flagged pages; linked from [`docs/index.html`](docs/index.html). Static data under `docs/terminal/data/`.
- **Backend API (not deployed):** `backend/**` Vercel serverless functions (`api/markets|events|candles|orderbook|health.js`), Edge bundle entry `backend/edge/desk-api-entry.mjs`, read-only signing adapter `backend/lib/kalshi.mjs`. Deployment is unverified — flagged, not asserted.
- **Desk library + tests:** `lib/desk-*.mjs` with 28/28 passing `node --test tests/desk-*.test.mjs`.
- **Verification run on the combined tree (2026-12-15):** `node --check` on every JS/MJS file (62 files via `scripts/check-js.js`, 0 failures); all JSON parses; `scripts/kalshi/selftest.mjs` 20/20; `server/kalshi.test.js` PASS (Ed25519 verify + query-string stripping); `scripts/check-links.js` 164 documents / 2,105 relative links / 0 broken; `python3 scripts/verify_site.py` 6/6 PASS; `python3 scripts/verify_audit_site.py` 35 checks PASS; `npm run check:terminal` 28/28 PASS; workflow-equivalent required-file, root-link and live-desk link checks all PASS.
- **Connector state measured this session (read-only):** GitHub connector unsupported → `gh` CLI works; `vercel` disabled; `supabase`, `linear`, `notion`, `google_docs`, `google_sheets`, `google_drive` disconnected. No external writes performed; details in `COORDINATION.md`.
- **Security:** no private key, key ID, or signing secret in any tracked file (credential-hygiene check PASS). Authenticated demo trading remains unexecuted; rotate the exposed key before any signed use: https://docs.kalshi.com/getting_started/api_keys

---

## Independent source-verification report — session `38bb2996` (2026-12-15)

An isolated, reproducible audit is published at [`docs/session-38bb2996/index.html`](docs/session-38bb2996/index.html), with a [verification matrix](docs/session-38bb2996/verification.html), [Flagged for Review](docs/session-38bb2996/flagged.html), and [connected-tools limitations & maintained log](docs/session-38bb2996/limitations.html). Every table row on those pages links to an official source; values that could not be confirmed are blank and flagged, never inferred.

| Area | Result | Official / primary source |
|---|---|---|
| Official pages checked | 47 URLs fetched this session; 44 verified or verified-with-redirect; 3 failed and flagged | [Source register](data/session-38bb2996/official-sources.json) · [Kalshi docs](https://docs.kalshi.com/welcome) |
| Connected tools | 8 enabled connectors validated; GitHub connector unsupported, `git`/`gh` CLI used; no duplicate external writes | [Connector inventory](data/session-38bb2996/connector-inventory.json) · [GitHub Pages REST docs](https://docs.github.com/en/rest/pages/pages) |
| Static table-row audit | 280 HTML documents and 3,556 static `<tr>` rows scanned; 2,288 source-linked, 362 flagged, 774 headers, 132 placeholders/empty | [Line-level audit](data/session-38bb2996/table-row-audit.json) |
| Combined-tree QA | `npm run check` exit 0 at `origin/main` `574902d`; 284 HTML documents / 3,625 relative links / 0 broken; terminal 39/39; research 24/24; custom tests 8/8; canonical verifier 6/6; live-desk harness 27 pages / 0 failures | [QA evidence](data/session-38bb2996/qa-results.json) · [GitHub Pages docs](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) |
| Strategy robustness | N=9 closed paper trades, +$4 P&L, `insufficient-sample` verdict; no strategy promoted as profitable | [Robustness snapshot](data/live/robustness.json) · [Kalshi fee schedule](https://kalshi.com/docs/kalshi-fee-schedule.pdf) |

Reproduce locally:

```sh
node scripts/session-38bb2996/verify-table-rows.mjs
node scripts/session-38bb2996/build-report.mjs
node --test tests/session-38bb2996-*.test.mjs
```

This session deliberately did not edit shared navigation, category pages, collector data, trading workflows, or external app artifacts owned by active parallel sessions. The final integration session may add one canonical link to the report after combined QA.
