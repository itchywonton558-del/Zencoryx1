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
