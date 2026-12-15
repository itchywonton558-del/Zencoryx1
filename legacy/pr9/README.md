# Kalshi Demo Market Monitor

A static, read-only research dashboard for open Kalshi demo markets, limited to gas prices, elections, culture, crypto and golf. It is designed for GitHub Pages and currently uses the official public demo REST endpoints from the browser.

## What is implemented

- Open-market scanner with topic filters and reported 24-hour **contract volume** sorting (not a dollar-volume ranking); scans at most 3,000 market records per status across three cursor pages.
- Price-level YES/NO bid liquidity on demand for a selected market.
- Browser-session price history sampled while the dashboard is open; time-window selector and line graph.
- Scrolling alert feeds for observed absolute YES price changes of at least **$0.10** between successive successful REST snapshots.
- Optional paper-only momentum rule, off by default, with browser-local tracking. No order is sent.
- Topic subpages, executive summary, source/method notes, connection review and a flagged-review register.
- A resolved market snapshot page reading the demo API's settled-market filter.

## Security and scope

**A private Kalshi signing key was exposed in chat. Treat it as compromised and revoke/rotate it before use.** No key or API ID from chat is present in this repository. The static frontend deliberately performs no authenticated request and cannot securely hold a private signing key. Real account balance, order execution, fill tracking and synchronized portfolio history need a separately designed backend and secure secret manager.

The requested “high-ROI model” is not available in this repository. “Selected signals” is an alert shortlist, not a model score or return forecast. Likewise, alert timing is limited by 30-second polling; the UI does not claim tick-perfect coverage or news causality.

## Run locally

Open `index.html` from a local static server. For example:

```sh
python3 -m http.server 8080 --bind 0.0.0.0
```

The demo REST API must permit browser cross-origin requests from the served origin. If not, the dashboard reports the request error and leaves market values blank. The API may return cached public data.

## Build and test

```sh
node --check app.js
node scripts/build-site.mjs
node scripts/check-links.mjs site-build
```

The build output directory `site-build/` is ignored by Git. `.github/workflows/pages.yml` validates the static site and deploys the Pages artifact from `main`. Publishing also depends on the repository's Pages setting and successful Actions run; do not treat source code alone as proof of live deployment.

## Official references

- [Kalshi API environments](https://docs.kalshi.com/getting_started/api_environments)
- [Kalshi API keys and signing](https://docs.kalshi.com/getting_started/api_keys)
- [Kalshi WebSocket quick start](https://docs.kalshi.com/getting_started/quick_start_websockets)
- [Kalshi market listing](https://docs.kalshi.com/api-reference/market/get-markets)
- [Kalshi market order book](https://docs.kalshi.com/api-reference/market/get-market-orderbook)
- [Kalshi market detail](https://docs.kalshi.com/api-reference/market/get-market)
- [GitHub Pages custom workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

See [Executive Summary](executive-summary.html), [Method & Sources](methodology.html), [Connections & Limitations](integrations.html), [Flagged for Review](flagged-review.html), and [Resolution Ledger](resolved.html).
