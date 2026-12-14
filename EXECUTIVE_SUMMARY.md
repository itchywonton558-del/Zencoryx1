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

## Connected tools
Vercel, Supabase, Linear, Notion, Google Docs/Sheets/Drive connectors validated (read). GitHub used for repo/PR/deploy. See `COORDINATION.md` and `docs/connections.html`.
