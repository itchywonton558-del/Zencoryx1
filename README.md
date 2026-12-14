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
