# Executive Summary — Kalshi Demo Dashboard (Zencoryx1)

**Date:** 2026-12-14 · **Environment:** Kalshi **Demo** only (no real money) · **Session:** `arena-28d1d1c2`

## What was built

A live, interactive Kalshi demo dashboard that tracks the **highest-dollar live events** across exactly five topics — **Gas Prices, Elections, Culture, Crypto, Golf** — with:

- **Live price charts** (X = time in seconds / minutes / hours, Y = contract price $0–$1) + **liquidity / order-book depth** (contracts available at each price).
- **Two scrolling alert chats:** (1) *All Events* — every swing ≥ **$0.10** in either direction; (2) *High-ROI Filter* — only swings where the model edge implies high ROI. Each alert is timestamped, priced, and linked to the event + possible catalyst sources.
- **Resolution tracking:** every tracked event is followed until it resolves **Yes / No**, with a resolution history table.
- **Automated simulated trading:** four testable strategies (Momentum, Mean-Reversion, Value/ROI, Liquidity Fade) place simulated orders against the live feed; portfolio equity, P&L by topic/strategy, and trade categorization are computed in real time. The same engine can route orders to the real Kalshi demo account via the signed backend proxy when credentials are configured.
- **Topic separation:** each topic has its own section/page; events stay grouped within their topic.
- **GitHub Pages site** with landing page, dashboard, topic pages, portfolio, strategies, connections, verification, and a **Flagged for Review** page — every table row carries an official source link or is explicitly flagged *unverified*.

## How it connects (verified against official docs)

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
