# Kalshi Desk — demo market monitor

A static GitHub Pages dashboard concept for exploring Kalshi demo markets in gas prices, elections, culture, crypto, and golf. It includes a REST market scanner, observed-price alerts at a `$0.10` absolute YES-bid move, browser-session price charts, bid-level liquidity display, two alert streams, and browser-local simulated trades.

## Important safety and data notes

- The dashboard is **demo and paper mode only**. It does not submit orders, read a Kalshi account balance, or authenticate with Kalshi.
- Do not place a Kalshi private key in this repository or in browser JavaScript. A private key was exposed in the session prompt and must be revoked/rotated before reuse. The key was not copied into project files.
- Topic matching is local keyword filtering, not an official exchange taxonomy. Volume is contract volume, not dollar volume. The filtered alert stream is a screening heuristic, not a validated ROI model.
- The browser's public REST access, CORS behavior, and remote GitHub Pages deployment need verification. Market and chart values are not bundled or fabricated; runtime values render only when the demo API responds.

## Project pages

- [Dashboard](index.html)
- [Executive summary and official-source register](executive-summary.html)
- [Flagged for Review and integration limitations](limitations.html)
- [Gas prices](categories/gas-prices.html) · [Elections](categories/elections.html) · [Culture](categories/culture.html) · [Crypto](categories/crypto.html) · [Golf](categories/golf.html)

The primary API endpoints and their official schemas are linked within the pages. See [COORDINATION.md](COORDINATION.md) for the session work log and [the official Kalshi API environments page](https://docs.kalshi.com/getting_started/api_environments) for documented demo endpoints.