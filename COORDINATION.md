# Coordination board

Session: `arena/5c6fe56f-zencoryx1` (current branch `arena/5c6fe56f-zencoryx1`, branched from `055086b` on `main`).
Arena fixes this session's branch; the separate `session-<id>/<task>` branch and standalone integration-branch requested in prior instructions conflict with that constraint, so all work happens on this branch and integrates via PR to `main`. Logged as a limitation, not silently ignored.

| Task | Status | Owner session | File scope |
|---|---|---|---|
| Live Kalshi demo dashboard: browser polling of public demo REST API, topic grouping (gas/elections/culture/crypto/golf), >=$0.10 alert feeds x2, chart (candlesticks + live ticks), orderbook, resolution watcher, paper-trade strategies + P&L, CSV export | in progress | arena/5c6fe56f-zencoryx1 | `index.html`, `app.js`, `style.css`, `gas.html`, `elections.html`, `culture.html`, `crypto.html`, `golf.html` |
| Executive summary, verification register, Flagged-for-Review page, limitations log | in progress | arena/5c6fe56f-zencoryx1 | `executive-summary.html`, `flagged-review.html`, `README.md` |
| Server-side components: Vercel public-data proxy + Supabase sync bridge, authenticated demo-trading signing server (key from env only), Supabase schema mirror | in progress | arena/5c6fe56f-zencoryx1 | `api/`, `server/`, `supabase/`, `docs/CONNECTIONS.md` |
| Cross-app records: Linear issues, Notion summary, Google Doc/Sheet updates, Vercel deployment attempt | in progress | arena/5c6fe56f-zencoryx1 | external apps only; links recorded here |
| Final integration: PR to main, merge, GitHub Pages verification | pending | arena/5c6fe56f-zencoryx1 | `COORDINATION.md` |

## Pre-existing state found on inspection (2026-12-14)
- Prior merged prototype (PR #1, #2 to `main`) is non-networked: no Kalshi calls, no trades. This session replaces it with a networked implementation.
- Supabase project `zencoryx-kalshi-demo` (`feaxzaenefobyfiuyyur`) already has `kalshi_*` tables (markets/price_ticks/alerts/simulated_trades/resolutions/portfolio_snapshots/strategies + views). Dashboard sync will target those exact columns.
- Linear project `Zencoryx — Kalshi Demo Dashboard` (`81602790-...`, team X24) exists with issue X24-2 (rotate exposed key). Notion page `Zencoryx — Kalshi Demo` exists and is empty. Google Sheets "Zencoryx Kalshi Demo — Trades & Alerts Log" exists with SimTrades/Alerts/Resolutions tabs. Reuse; do not duplicate.
- GitHub Pages is enabled (`main`, `/`) and was `building` at inspection. No Vercel project exists yet.
- Sandbox outbound network is allowlisted (github/npm/pypi/...); Kalshi hosts fail TLS in this sandbox (`curl` SSL_ERROR_SYSCALL). Live Kalshi verification must happen in the user's browser / deployed proxy, never claimed from this sandbox.

## Security log
- A demo Ed25519 private key was pasted in the original request. It is NOT copied into this repo, code, or logs. Treat as exposed; rotate/revoke before any authenticated use (Linear X24-2). Authenticated trading code reads keys only from server env vars.

## Task notes
- Claim recorded 2026-12-14 by arena/5c6fe56f-zencoryx1. No other active claims found.
