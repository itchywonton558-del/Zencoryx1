# Kalshi Signal Desk (demo)

A static, GitHub Pages-ready dashboard for watching public Kalshi **demo** markets in five categories: gas prices, elections, culture, crypto, and golf. It includes event/market tables, price-change alert feeds, an SVG quote chart, public order-book depth, browser-local paper trading, and a strategy/category analysis page.

## Safety and scope

- The market feed is read-only and uses Kalshi's public demo REST endpoints. The site does **not** authenticate, read a Kalshi account balance/portfolio, or place exchange orders.
- Paper buys and auto-paper actions are simulated locally in the browser. They are not fills and do not include exchange fees, slippage, queue position, or partial fills.
- The Kalshi private key that appeared in the original project request was treated as exposed. It was not copied into files, scripts, Git, deployment settings, or requests. Revoke/rotate it in Kalshi before any future use.
- GitHub Pages is static and cannot safely sign requests with a private key. Authenticated account functions require a reviewed server-side implementation. No production endpoint is enabled.
- Ranking uses the documented 24-hour **contract-volume count**, not dollar turnover. The market schema lists a `notional_value_dollars` field, but this project has not verified that it is 24-hour traded notional and does not misuse it. The requested dollar ranking remains flagged.
- The second alert feed is an unvalidated priority heuristic, not a high-ROI prediction model. Event news search results are not verified catalysts.
- Data, graph history, and simulated portfolio are stored in browser local storage. They are per-browser and are not a persistent shared account history.

## Pages

- `index.html` — Dashboard
- `topics/{gas,elections,culture,crypto,golf}.html` — Topic-specific market lists
- `performance.html` — Paper trade analysis by strategy and category
- `executive-summary.html` — Executive brief
- `flagged-review.html` — Security, data, attribution, and runtime limitations
- `integrations.html` — Verified connector availability vs. actual project wiring
- `sources.html` — Official documentation register and calculation notes

## Run locally

No build step or package installation is required. Serve the repository root over HTTP (not `file://`):

```sh
python3 -m http.server 4173 --bind 0.0.0.0
```

Then open `http://localhost:4173/`. The browser must be able to reach Kalshi's public demo API; network/CORS restrictions may prevent this in some hosting environments. No synthetic market rows are seeded when the public API is unavailable.

## GitHub Pages

`.github/workflows/pages.yml` builds the static artifact and deploys it on pushes to `main` once GitHub Pages is configured to use GitHub Actions. This branch workflow must be merged to `main` before the `main` deployment job runs. The workflow only publishes static public code and does not supply any API secret.

## Official references

- [Kalshi API environments](https://docs.kalshi.com/getting_started/api_environments)
- [Get markets](https://docs.kalshi.com/api-reference/market/get-markets)
- [Get market](https://docs.kalshi.com/api-reference/market/get-market)
- [Get market orderbook](https://docs.kalshi.com/api-reference/market/get-market-orderbook)
- [Get trades](https://docs.kalshi.com/api-reference/market/get-trades)
- [API keys and signing](https://docs.kalshi.com/getting_started/api_keys)
- [WebSocket quick start](https://docs.kalshi.com/getting_started/quick_start_websockets)
- [Rate limits](https://docs.kalshi.com/getting_started/rate_limits)

Project verification and manual-review log: [COORDINATION.md](COORDINATION.md).
