# Sources and verification register

Verified against official Kalshi developer documentation available 2026-12-14. Links are source references, not a claim that this runtime successfully queried live/demo data. Market values are fetched at runtime only; the current sandbox cannot reach Kalshi API hosts. Blank/unavailable values are not inferred.

| Claim / implementation | Official source |
|---|---|
| Kalshi API docs cover exchange real-time market data and trading; REST and WebSocket specifications are published | [API documentation home](https://docs.kalshi.com/) |
| Demo REST base URLs and WebSocket addresses supplied in this repo | [API environments and endpoints](https://docs.kalshi.com/getting_started/api_environments) |
| Ed25519 keys sign timestamp + HTTP method + full path; query removed; private key should be stored securely; timestamp freshness requirement | [API keys](https://docs.kalshi.com/getting_started/api_keys), [Authenticated request quick start](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) |
| Open markets listing | [Get markets](https://docs.kalshi.com/api-reference/markets/get-markets) |
| Market detail/status fields | [Get market](https://docs.kalshi.com/api-reference/markets/get-market) |
| Order-book route | [Get market orderbook](https://docs.kalshi.com/api-reference/markets/get-market-orderbook) |
| Historical price series | [Get market candlesticks](https://docs.kalshi.com/api-reference/market/get-market-candlesticks) |
| WebSocket ticker update subscription reference | [Market ticker channel](https://docs.kalshi.com/websockets/market-ticker) |
| Portfolio balance endpoint | [Get balance](https://docs.kalshi.com/api-reference/portfolio/get-balance) |
| User-supplied alternate demo endpoint | [external-api demo REST](https://external-api.demo.kalshi.co/trade-api/v2), [demo-api REST](https://demo-api.kalshi.co/trade-api/v2) |
| Site repository | [GitHub repository](https://github.com/itchywonton558-del/Zencoryx1) |

## Important scope note

The relative service calls and signatures in `server/server.mjs` follow official authentication guidance. The paths and returned response shapes used in the frontend have not been confirmed by making requests from the sandbox. Confirm in official API reference and an authorized demo environment before production use. Current topic matching is a heuristic. No sample market rows are asserted as facts.
