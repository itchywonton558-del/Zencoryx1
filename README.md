# Kalshi Demo Desk

A static dashboard prototype for organizing a Kalshi demo watchlist by gas prices, elections, culture, crypto and golf. Includes blank-by-design market rows, $0.10 move-alert UI, two signal-feed panels, chart controls, a portfolio/strategy review layout, and a Flagged for Review audit page.

## Important status

This is **not connected to Kalshi** and does not present live or historical market values. It cannot stream quotes, calculate live liquidity, make model recommendations, place orders, or report portfolio returns. Values are intentionally blank rather than fabricated. See [Flagged for Review](flagged-for-review.html).

A private signing key was included in the request; it is not stored in this repository. Treat it as exposed and rotate/revoke it before any integration. Do not put signing keys in browser code or Git. A secure live implementation needs a server-side service, demo credentials stored as secrets, validated source-attributed market data, and execution/risk controls.

## Run locally

Serve the repository root with any static HTTP server, or enable GitHub Pages for the branch/repository. `index.html` is the landing page. No build step or dependencies are required. External Google Fonts are optional; local system fallbacks are provided.

## Verified official references

- [Kalshi API environments and demo endpoints](https://docs.kalshi.com/getting_started/api_environments)
- [Demo environment and its limitations](https://docs.kalshi.com/getting_started/demo_env)
- [WebSocket quick start](https://docs.kalshi.com/getting_started/quick_start_websockets)
- [Market listing](https://docs.kalshi.com/api-reference/markets/get-markets)
- [Market orderbook](https://docs.kalshi.com/api-reference/market/get-market-orderbook)

See [COORDINATION.md](COORDINATION.md) for task ownership and verification log.
