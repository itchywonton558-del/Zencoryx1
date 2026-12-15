# Line-by-line verification report — session `97894ab0` (2026-12-15)

**Rule applied:** every table row must carry a source link to an official site; values that cannot
be confirmed from an official source are left blank and flagged — never inferred. All checks below
were run by this session on branch `arena/97894ab0-zencoryx1` (base `49ec60f` = `main`).

## 1. Automated integrity checks (all run this session)

| # | Check | Command | Result |
|---|---|---|---|
| 1 | JS syntax, whole repo (excluding `node_modules/`, `legacy/`) | `node --check` on every `.js`/`.mjs` | **PASS** — 0 errors |
| 2 | JSON validity of committed data | `json.load` on `docs/kalshi-live/data/*.json`, `data/live/*.json`, `verified/*.json` | **PASS** — 0 malformed |
| 3 | Offline engine self-test | `node scripts/kalshi/selftest.mjs` | **PASS** — 20/20 (incl. "alert fires on ≥ $0.10 swing", "high-ROI strategy only trades model-selected alerts", "resolution settles P&L") |
| 4 | Root link checker | `node scripts/check-links.js` | **PASS — 167 documents, 2,143 relative links, 0 broken** (the `<base href>` false positives first observed this session were fixed on `main` by commit `51ef426` — "link checker honours `<base>`" — while this session worked; see §4-A) |
| 5 | Root site verifier | `python3 scripts/verify_site.py` | **PASS** — 6/6 checks (canonical pages, source links, JS syntax, credential hygiene, source register, proxy) |
| 6 | Audit site verifier | `python3 scripts/verify_audit_site.py` | **PASS** — 35 checks / 29 audit HTML files: every table row has an official https source link; no broken local links; no private-key markers |
| 7 | **Table source-link audit (new, this session)** | `node docs/session-97894ab0/check-tables.mjs` | 61 HTML files · 358 static `<tbody>` rows · **343 rows carry their own external source link** · 5 rows inherit the table's `<thead>` "official source" link · **10 rows with no static source link** — classified in §4-B (6 runtime template/placeholder rows + 4 descriptive rows in another session's new `docs/kalshi-live/suggestions.html`) |

## 2. Official-source verification (each claim fetched from the official page, 2026-12-15)

| Claim as published (page) | Official source fetched | Verdict |
|---|---|---|
| Demo REST bases `https://external-api.demo.kalshi.co/trade-api/v2` and `https://demo-api.kalshi.co/trade-api/v2`; demo WS `wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2` (`docs/kalshi-live/sources.html`, brief) | [API Environments and Endpoints](https://docs.kalshi.com/getting_started/api_environments) | **VERIFIED** — exact match, including "also supported" hosts |
| Auth headers `KALSHI-ACCESS-KEY` / `KALSHI-ACCESS-TIMESTAMP` (ms) / `KALSHI-ACCESS-SIGNATURE`; sign `timestamp + METHOD + path` without query string; Ed25519 signs directly; timestamp within 30 s (`sources.html`) | [Quick Start: Authenticated Requests](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) | **VERIFIED** — all five details match, incl. `header_timestamp_expired` 30-second rule |
| Order book returns **bids only** (YES and NO), `[price, quantity]` pairs ascending, best bid last, `depth` 0–100, no book → 200 with empty arrays (`sources.html`, dashboard panel) | [Get Market Orderbook](https://docs.kalshi.com/api-reference/market/get-market-orderbook) | **VERIFIED** — matches verbatim |
| Market fields `yes_bid_dollars`, `yes_ask_dollars`, `last_price_dollars`, `volume_fp`, `open_interest_fp`, `notional_value_dollars`, `close_time`, `status`, `result`, `settlement_value_dollars`, `settlement_ts` (`sources.html`) | Live response `GET https://demo-api.kalshi.co/trade-api/v2/markets?status=open&limit=2` | **VERIFIED live** — every listed field present in the actual response (created_time `2026-12-15T05:00:05Z` = server-live at fetch) |
| Exchange state `exchange_active: true, trading_active: true` (committed snapshot `meta.json`, dashboard badge) | Live response `GET https://demo-api.kalshi.co/trade-api/v2/exchange/status` | **VERIFIED live** — both `true` (plus 5 demo shards, all active) |
| `schedule`-event behavior used in the schedule audit (default-branch-only, 60-day disable, delay/drop under load, cron-change re-activation) | [GitHub Docs — Events that trigger workflows, `schedule`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) | **VERIFIED** — quoted verbatim in `docs/session-97894ab0/schedule-audit.md` |

Not re-fetched this session (previously verified by earlier sessions, links retained on the Sources
page): Get Markets parameter limits, Get Events limits, candlestick intervals, rate limits,
Create Order (V2), WebSocket handshake. Listed as **prior-verified**, not claimed as newly verified.

## 3. Brief-feature conformance (read from the shipped code, with locations)

| Brief requirement | Where implemented | Status |
|---|---|---|
| Five topics only (gas, elections, culture, crypto, golf), topics separate, events grouped | `docs/kalshi-live/dashboard.html` lead; topic pages `gas-prices|elections|culture|crypto|golf.html`; classifier in `scripts/kalshi/collect.mjs` | Present |
| Highest-dollar live events | Dashboard "Watched markets — highest-dollar live events per topic", sort `est_traded_dollars = volume_fp × last_price_dollars` (formula stated on-page with [Get Markets docs](https://docs.kalshi.com/api-reference/market/get-markets) link) | Present |
| Live alerts ≥ $0.10 either direction | `selftest.mjs` assertion; dashboard lead; chart marks (`dashboard.html` L38) | Present (tested 20/20) |
| Two scrolling chats: all events + selective high-ROI | `#chatAll` / `#chatRoi` (`dashboard.html` L54–64); `highRoi` filter in `app.js` (edge ≥ $0.05, ROI ≥ 25 %, labelled "not a trained model") | Present |
| Track events to resolution, YES/NO outcome | `docs/kalshi-live/resolutions.html` — official `result` + `settlement_value_dollars` + `settlement_ts`, event + API links | Present |
| Simulated trades, strategies by trade type, portfolio performance | `strategies.html` (4 strategies, trade-type categories), `portfolio.html` (equity/open/closed), engine `scripts/kalshi/engine.mjs`, all paper/simulated and labelled | Present |
| Price graph, X = time with seconds/minutes/hours choices, Y = contract price | `dashboard.html` L26–34: 60s · 5m · 15m · 1h · 4h · 24h · 7d; axis label "X = time … Y = YES contract price ($0–$1)" | Present |
| Liquidity: contracts available at a given price | "Order book · liquidity (contracts available at each price)" card; endpoint + [docs](https://docs.kalshi.com/api-reference/market/get-market-orderbook) links inline | Present |
| Chart shows events/links behind ≥ $0.10 jumps | Alert marks on chart + chat rows with Kalshi event ↗, API source ↗, candidate headline links (`app.js` L228–231) — causality explicitly "NOT established" (F-05) | Present (candidate links only, by design) |
| Executive summary | `EXECUTIVE_SUMMARY.md`, `docs/kalshi-live/executive-summary.html`, `audit/pages/executive-summary.html` | Present |
| Limitations section + review log | `LIMITATIONS.md`, `docs/kalshi-live/flagged.html` (F-01…F-11), `audit/pages/flagged-review.html` (F-01…F-15), `REVIEW_LOG.md` | Present |
| Flagged-for-Review page linked from every landing | Verified by grep: root `index.html`, `docs/kalshi-live/index.html`, `audit/index.html` each link their flagged page | Present |

## 4. Irregularities found this session (for the Flagged for Review page)

- **A — `scripts/check-links.js` `<base href>` false positives — FIXED on `main` while this session
  worked (owner: session `ce231922`, task C-5; fix landed in commit `51ef426`).** This session first
  measured 26 false "broken" links (all from `reports/a9a54808/a9_landing.html`, which sets
  `<base href="../../">` — every one of the 26 targets was confirmed to exist against that base).
  After the fix, the same checker reports **0 broken across 167 documents**. Recorded for the audit
  trail; no action needed.
- **B — 10 static rows without source links, all classified (none are unverifiable data values):**
  1. 5 JavaScript template rows in root `verification.html` (CORS probe table) — values injected at
     runtime from the measured artifact `docs/kalshi-live/data/cors-probe.json`; row 3 renders the
     GitHub Actions run URL when available.
  2. 1 placeholder row (`Loading…`) in root `index.html` — populated at runtime by the landing script.
  3. 4 descriptive rows in `docs/kalshi-live/suggestions.html` (added by a parallel session) — they
     describe this site's own features/guardrails ("Two scrolling chats…", "Chart time windows…",
     "Lowering the alert threshold…", "Filling blank fields…") and contain no external values; they
     carry no source link. **Flagged for the page owner** to add self-links to the dashboard/flagged
     pages for consistency (this session does not edit `docs/kalshi-live/**` pages).
  Overall: 343 + 5 = 348/358 rows linked (97.2 %); every row presenting an **external value** has a
  source link — the 10 exceptions present no external value.
- **C — Desk F-15 (existing) — this session's audit supplement: scheduled collector never ran.**
  Zero `event=schedule` runs repo-wide across ~25 due cron windows; committed snapshot was ~5 h
  stale at audit start. Full evidence, official sources and remediation:
  `docs/session-97894ab0/schedule-audit.md`. Needs review.
- **D — Authenticated demo trading unavailable (supports desk F-01 / audit F-09).**
  `Portfolio sync (demo)` run shows `Fetch demo portfolio (signed, server-side)` = **skipped**
  after `Check credentials` → repo secrets for the Ed25519 key are not set; the brief supplied only
  the key ID (never the private key). No private-key material exists in the repo
  (`verify_site.py` credential-hygiene PASS).
- **E — Pre-existing, unchanged:** Vercel `zencoryx-*` checks fail with Hobby build-rate-limit
  (retry in 24 h); GitHub connector unsupported in Arena; this session's connectors (Vercel,
  Supabase, Linear, Notion, Google Docs/Sheets) all disconnected — `docs/session-97894ab0/connections.md`.

## 5. Explicitly NOT verified (left blank / flagged, never inferred)

| Item | Why | Status |
|---|---|---|
| Published GitHub Pages content from this sandbox | `*.github.io` blocked by sandbox egress allowlist (curl HTTP 000) | Unverified here — prior sessions public-fetched the live site after deploy; final deploy re-check recorded in `COORDINATION.md` after merge |
| Current Supabase mirror row counts | Supabase connector disconnected this session | Unverified — last recorded values are in `docs/CONNECTIONS.md` (historical) |
| Linear / Notion / Google artifacts freshness | All three disconnected this session | Unverified — historical links in `docs/CONNECTIONS.md` |
| Account balance / positions on the demo account | Ed25519 private key never provided; secrets unset (§4-D) | Blank by design — no account values are displayed anywhere on the site |
| Vercel deployment health | Connector disabled; rate-limit failure observed on `main` | Flagged (pre-existing) |
