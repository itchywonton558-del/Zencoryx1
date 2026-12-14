# Zencoryx Kalshi Demo

Live-style dashboard for the **Kalshi demo** environment (https://demo.kalshi.co) —
highest-dollar markets in **gas prices, elections, culture, crypto and golf only**,
≥ $0.10 swing alerts in two scrolling chats (all / high-ROI), price charts
(seconds/minutes/hours), order-book depth, resolutions tracking, and automated
paper-trading strategies with demo-account execution via a server proxy.

> 🔴 **SECURITY:** A demo API private key was pasted into chat when this project was
> requested. Treat it as compromised: **rotate/delete it** in Kalshi demo settings and
> issue a fresh keypair stored only in server env vars. This repo contains **no keys**
> (placeholders in `.env.example` only). See `docs/limitations.html` item L-06 / F-01.

## Site (GitHub Pages)
Served from `/docs` on `main` after merge. Landing page links the dashboard, the five
topic pages, portfolio/strategies, executive summary, limitations log, flagged-for-review
page and the sources/verification table (every row links official Kalshi docs).

## Run locally (with live demo proxy + optional real demo orders)
```bash
cp .env.example .env   # fill KALSHI_KEY_ID / KALSHI_PRIVATE_KEY_FILE on your machine only
npm start              # http://localhost:3000  (node server/server.js, zero dependencies)
```
Environment: `KALSHI_BASE_URL` (default `https://external-api.demo.kalshi.co/trade-api/v2`),
`KALSHI_ALLOW_DEMO_ORDERS=1` enables `POST /api/portfolio/orders` (Create Order V2).
Signing follows official docs: Ed25519/RSA-PSS over `timestamp+METHOD+path` (no query).

Without credentials the server still proxies public market data; the browser falls back
to a clearly-labelled SIMULATION if the demo API is unreachable (CORS/network).

## Layout
- `docs/` — GitHub Pages site (dashboard app in `docs/assets/app.js`)
- `server/server.js` — Node proxy/static server; deploy to Vercel for hosted proxy
- `supabase/migrations/` — Postgres schema (project `zencoryx-kalshi-demo`)
- `scripts/` — page builders + link checker (`npm run check`)
- `COORDINATION.md` — shared task board / claim log / PR record

## Verification rule
Every factual row links docs.kalshi.com. Anything unconfirmable is left blank and
flagged in `docs/flagged.html`. No hallucinations, no inferred values.
