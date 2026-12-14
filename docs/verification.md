# Verification record

Reviewed: 2026-12-14 UTC. Primary sources were Kalshi's official documentation at `https://docs.kalshi.com` and the official demo REST endpoint supplied by the project owner. The frontend links market rows directly to that market's official demo API record. The current live feed is not a saved or manually asserted market inventory.

| Behavior / data field | Implementation | Official source | Verification note |
|---|---|---|---|
| Market list | `GET /trade-api/v2/markets?status=open&limit=200&mve_filter=exclude` with cursor paging | [Get markets](https://docs.kalshi.com/api-reference/market/get-markets) | Status enum, cursor, market records, volume/open interest fields confirmed. API may be cached; page polls on 30 second cadence. |
| YES quote | Prefer official dollar bid/ask midpoint; then last price; then one available top quote | [Get markets](https://docs.kalshi.com/api-reference/market/get-markets), [Get market](https://docs.kalshi.com/api-reference/market/get-market) | Midpoint is a derived indicative quote. It is not a price at which a market order is guaranteed to fill. |
| Volume | `volume_24h_fp` / `volume_24h` as contract count; missing is blank | [Get markets](https://docs.kalshi.com/api-reference/market/get-markets) | No multiplication into USD. `notional_value_dollars` exists in the schema, but no documented definition as 24h traded notional was verified; do not use for turnover. |
| Open interest | `open_interest_fp` / `open_interest` as contract count | [Get markets](https://docs.kalshi.com/api-reference/market/get-markets) | Displayed as a reported count where available. |
| Price alert | `abs(new_YES_midpoint - prior_YES_midpoint) >= 0.10` | [Get markets](https://docs.kalshi.com/api-reference/market/get-markets) | Client-observed between 30-second refreshes while the page is open; not an exchange-native threshold alert. |
| Book liquidity | `GET /markets/{ticker}/orderbook`; display YES/NO bid levels and quantities | [Get market orderbook](https://docs.kalshi.com/api-reference/market/get-market-orderbook) | Official docs say yes/no bids only, price-level quantity, no order counts. The UI does not invent the missing side. |
| Topic pages | Keyword categories over returned event/market titles and tickers | [Get markets](https://docs.kalshi.com/api-reference/market/get-markets) | Topic matching is our rule, not an official taxonomy; flagged for coverage review. |
| Settlement of paper positions | Only settle if returned status is `settled` and `result` is exactly `yes` or `no` | [Get market](https://docs.kalshi.com/api-reference/market/get-market) | Unresolved outcomes remain unresolved. Paper payout is assumed $1 per winning contract, $0 per losing contract; no fee/partial-fill model. |
| Authenticated REST | Not implemented in the static site | [API keys](https://docs.kalshi.com/getting_started/api_keys) | Ed25519 signing requirements verified; private key is never bundled. |
| Demo host | Public reads use `https://external-api.demo.kalshi.co/trade-api/v2` | [API environments](https://docs.kalshi.com/getting_started/api_environments) | Production hosts are not set in app code. |
| Streaming | Not implemented | [WebSocket quick start](https://docs.kalshi.com/getting_started/quick_start_websockets) | Authenticated handshake and supported channels documented; possible next-stage enhancement. |
| Throttling | Client interval 30 seconds; no retry loop against fixed errors | [Rate limits](https://docs.kalshi.com/getting_started/rate_limits) | API errors are surfaced and periodic poll continues. Rate-limit state is not directly instrumented. |

## Source limitations

- `notional_value_dollars` appears in the market schema sample, but a field name is insufficient evidence for trading-volume semantics. The dashboard does not promote it to “dollar volume.”
- The official `/markets/trades` endpoint offers timestamped trades, count and side prices, but an exact historical event-wide turnover calculation was not implemented. It needs pagination/coverage/rate-limit testing and a documented aggregation rule before use.
- No external headlines or causes are asserted. Context searches are clearly marked as research links.
