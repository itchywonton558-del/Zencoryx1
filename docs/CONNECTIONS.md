# Connections map — what is actually wired, verified, and pending

Every row states only what was inspected in this environment on 2026-12-14.
Anything not inspected is marked **Unverified** rather than assumed.

## Kalshi (demo environment)
- Hosts (official docs, https://docs.kalshi.com/getting_started/demo_env): REST `https://external-api.demo.kalshi.co/trade-api/v2` (also `https://demo-api.kalshi.co/trade-api/v2`); WS `wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2`.
- Used by dashboard: `GET /markets` (status=open discovery + `tickers=` polling), `GET /markets/{ticker}`, `GET /markets/{ticker}/orderbook`, `GET /events?tickers=`, `GET /series/{s}/markets/{t}/candlesticks`. Public market data needs no auth (official quick-start market-data guide). Orderbook verified as YES/NO bids only.
- WebSocket: connection requires authenticated handshake headers (official WS docs) → **not used from browser**; REST polling fallback (F-03).
- Authenticated portfolio/orders: signing code in `server/` + `api/portfolio.js`, env-gated, disabled (F-01/F-02). Account values: **Unverified — blank**.
- Reachability from build sandbox: **failed** (TLS to kalshi.co blocked by egress allowlist). Live verification must occur in a real browser (F-06).

## GitHub
- Repo `itchywonton558-del/Zencoryx1`; Pages enabled from `main` `/` (verified via GitHub API: `has_pages=true`, status was `building` at inspection). Site URL: https://itchywonton558-del.github.io/Zencoryx1/
- This session's branch `arena/5c6fe56f-zencoryx1` integrates via PR to `main` (see COORDINATION.md F-10).

## Vercel
- No pre-existing Vercel project found (connector `list_projects` returned empty).
- Code ready: `api/kalshi.js` (allowlisted public proxy), `api/sync.js` (Supabase bridge), `api/portfolio.js` (gated signer). Deployment attempt + result recorded in COORDINATION.md — **Unverified until the deployment response exists**.
- Env secrets are never set from chat/repo content; sync/portfolio env-gated (F-02/F-07).

## Supabase
- Project `zencoryx-kalshi-demo`, ref `feaxzaenefobyfiuyyur`, region us-east-1, ACTIVE_HEALTHY (connector-verified).
- Tables verified via information_schema: `kalshi_markets, kalshi_price_ticks, kalshi_alerts, kalshi_simulated_trades, kalshi_resolutions, kalshi_portfolio_snapshots, kalshi_strategies` (+ short-name mirrors/views from an earlier build). RLS enabled on all `kalshi_*`; **no anon policies** (pg_policies empty) → browser writes denied by design until F-07 decision.
- Seeded this session: 4 rows in `kalshi_strategies` (momentum-10, fade-10, volume-leader, manual). `topics` already had 5 rows. Market/alert/trade tables: 0 rows at inspection — rows accrue only via configured sync; none fabricated.
- Schema mirror for reference: `supabase/schema.sql`.

## Linear
- Team X24 (`5d26d68c-5df6-40f8-98f9-c9831176fc76`), project "Zencoryx — Kalshi Demo Dashboard" (`81602790-3ff6-441f-9b6d-48e093e2ec8c`): https://linear.app/x2412/projects
- Issues: X24-2 (F-01 key rotation), X24-5 (F-02), X24-6 (F-03), X24-7 (F-04), X24-8 (F-05), X24-9 (F-06), X24-10 (F-07), X24-11 (F-08), X24-12 (F-09).

## Notion
- Page "Zencoryx — Kalshi Demo" (`436f5ba3-4326-81a4-9b35-ddd5879de044`): https://app.notion.com/p/Zencoryx-Kalshi-Demo-436f5ba3432681a49b35ddd5879de044
- Found empty at inspection; summary appended this session (see COORDINATION.md for the call record).

## Google Sheets / Docs / Drive
- Spreadsheet "Zencoryx Kalshi Demo — Trades & Alerts Log" (`1kIqoPhUSoAeVDbPJT9j5pikEVqIZ3N8l0v_T6i1FZ1E`): https://docs.google.com/spreadsheets/d/1kIqoPhUSoAeVDbPJT9j5pikEVqIZ3N8l0v_T6i1FZ1E/edit — tabs SimTrades (pre-headered), Alerts + Resolutions (headers written this session). Data rows come from dashboard CSV export / future sync only.
- Spreadsheet "Kalshi Demo Desk — Requirements & Verification Register" (`1JAAD-L6xcT95jYWuhbNqym8oftUR2yqoakd6cL9EbCw`) pre-exists from an earlier session; not renamed or duplicated.
- Google Doc executive summary: created this session; link recorded in COORDINATION.md.

## Data flow (target)
Browser desk → (public GETs) Kalshi demo REST, optionally via Vercel `/api/kalshi` → alerts/paper trades in browser localStorage → CSV to Sheets; optional sync via `/api/sync` → Supabase `kalshi_*`. Authenticated demo account: browser → server signer only (never direct) → Kalshi demo portfolio endpoints.
# Connections (created/verified 2026-12-14)
| Tool | Result | Link/ID |
|---|---|---|
|Linear project|Created|Zencoryx — Kalshi Demo Dashboard `81602790-3ff6-441f-9b6d-48e093e2ec8c` (team X24)|
|Linear issue F-01|Created|X24-2 https://linear.app/x2412/issue/X24-2/f-01-rotate-exposed-demo-ed25519-private-key|
|Google Doc|Created + executive summary appended|https://docs.google.com/document/d/1PxJQVc5HxjmCRTS1ZQlCEIeQQVHXYhHaHTUl9GcqzXI/edit|
|Google Sheet|Created, SimTrades header written|https://docs.google.com/spreadsheets/d/1kIqoPhUSoAeVDbPJT9j5pikEVqIZ3N8l0v_T6i1FZ1E/edit|
|Notion page|Created|https://app.notion.com/p/Zencoryx-Kalshi-Demo-436f5ba3432681a49b35ddd5879de044|
|Supabase|Enabled, 0 projects — NOT provisioned (F-06)|schema in supabase/schema.sql|
|Vercel|Enabled, 0 projects — NOT provisioned (F-06)|vercel.json in repo; GitHub Pages is primary deploy|
|GitHub Pages|Via Actions workflow on main|Settings may require enabling Pages with source=GitHub Actions (see PR log)|
