# Zencoryx1 — Kalshi Demo Live Trading Dashboard

A clean, trader-focused **static dashboard** for Kalshi **demo** event contracts across five topics —
**Gas Prices · Elections · Culture · Crypto · Golf** — with live alerting, dual scrolling chats,
interactive price charts, liquidity depth, resolution tracking, and simulated paper trading.

**Live site:** GitHub Pages (see `COORDINATION.md` PR/Deploy log) · **Secondary deploy:** Vercel

## Features

| Area | What it does |
|---|---|
| 📡 Live dashboard | Topic-filtered market table (classified live from official titles), 10s REST price polling, WebSocket attempted with graceful fallback (F-09) |
| 💬 Two scrolling chats | **All Events** and **High-ROI Model** — every swing ≥ **$0.10** either direction, with news/search links on jumps (causation not claimed — F-06) |
| 📈 Interactive charts | X = time (5m/15m/1h/6h/24h ranges, sec/min/hour ticks), Y = contract price ($0–$1), seeded from official candlesticks |
| 📚 Liquidity depth | Contracts available at each price — YES bids + implied asks from the official reciprocal rule (`YES ask = 1 − best NO bid`) |
| ✅ Resolutions | Official `result` field (yes/no) with settlement-source links — blank until the API sets it, never inferred |
| 🤖 Simulated trading | Three strategies (Momentum, Mean Reversion, High-ROI filter), $1,000 paper cash, equity curve, performance by strategy category |
| 💼 Portfolio | Demo account snapshot synced by GitHub Actions with Ed25519 signing (private key = Actions secret only, F-02) |
| ✅ Verification | Every row in `verification.html` links an official source; unverifiable values stay blank + flagged |
| ⚠️ Flagged for Review | All irregularities F-01…F-09 with sources and mitigations |

## Pages

- `index.html` — landing page
- `dashboard.html` — live dashboard (chats, charts, depth, sim, portfolio, resolutions)
- `analysis.html` — findings, ROI model, UX suggestions
- `executive-summary.html` — key facts table with official source links
- `verification.html` — line-by-line verification table (`data/sources.json`)
- `flagged.html` — flagged items (`data/flagged.json`)

## Architecture

```
Browser (GitHub Pages / Vercel)
 ├─ REST  GET /events, /markets/{t}/orderbook, /series/…/candlesticks  ← public, CORS-echo
 ├─ WS    wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2         ← attempted; falls back to REST (F-09)
 └─ reads data/portfolio.json                                          ← written by CI
GitHub Actions (server-side, secret key — never committed)
 ├─ cors-probe.yml  → data/cors-probe.json    ← measured CORS/WS evidence (F-01/F-03/F-09)
 ├─ sync.yml        → Ed25519-signed GETs → data/portfolio.json
 └─ pages.yml       → validate + deploy GitHub Pages
```

## Official sources (all claims verified against these)

- [API docs hub](https://docs.kalshi.com)
- [Demo environment](https://docs.kalshi.com/getting_started/demo_env)
- [API environments & endpoints](https://docs.kalshi.com/getting_started/api_environments)
- [API keys & signing (Ed25519)](https://docs.kalshi.com/getting_started/api_keys)
- [OpenAPI (REST)](https://docs.kalshi.com/openapi.yaml) · [AsyncAPI (WebSocket)](https://docs.kalshi.com/asyncapi.yaml)
- [Get Market](https://docs.kalshi.com/api-reference/market/get-market) · [Get Events](https://docs.kalshi.com/api-reference/events/get-events) · [Orderbook responses](https://docs.kalshi.com/getting_started/orderbook_responses) · [Candlesticks](https://docs.kalshi.com/api-reference/market/get-market-candlesticks)
- [Get Balance](https://docs.kalshi.com/api-reference/portfolio/get-balance) · [Get Positions](https://docs.kalshi.com/api-reference/portfolio/get-positions)
- [WebSocket quick start](https://docs.kalshi.com/getting_started/quick_start_websockets)

## Security notes

- The demo Ed25519 private key is **never committed** — stored as GitHub Actions secrets `KALSHI_DEMO_KEY_ID` / `KALSHI_DEMO_PRIVATE_KEY` (F-02).
- Browser code performs **public reads only**; authenticated calls are signed server-side in Actions (CORS preflight would block `KALSHI-ACCESS-*` headers — F-03).
- Demo prices may not reflect real markets ([official warning](https://docs.kalshi.com/getting_started/demo_env)) — F-05.

## Coordination

Multi-session task board, sources, irregularities, and the PR/Deploy log live in
[`COORDINATION.md`](COORDINATION.md). Parallel sessions claim tasks there before editing files.

## Local development

No build step. Serve statically:

```bash
python3 -m http.server 8080
# open http://localhost:8080
```
