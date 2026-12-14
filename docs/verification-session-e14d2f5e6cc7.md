# Verification Log — Session e14d2f5e6cc7 (2026-12-14)

Rule: **Verify line by line from official verified trusted sources. No hallucinations.** If a value cannot be confirmed from an official source, leave it blank and flag it as unverified. Never infer or fill in values.

## Official Kalshi sources verified (fetched from docs.kalshi.com)

| Item | Confirmed value | Status | Official source | Notes |
|---|---|---|---|---|
| Demo Trade API root (quickstart) | `https://demo-api.kalshi.co/trade-api/v2` | Verified | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests | Quickstart code uses this BASE_URL. |
| Demo environment recommended API root | `https://demo-api.kalshi.co/trade-api/v2` | Verified | https://docs.kalshi.com/getting_started/demo_env | Demo env page states recommended demo Trade API root. |
| Demo WebSocket URL | `wss://demo-api.kalshi.co/trade-api/ws/v2` | Verified | https://docs.kalshi.com/getting_started/demo_env | Listed on demo env page. |
| API environments (demo/prod REST+WS) | Demo REST: `https://demo-api.kalshi.co/trade-api/v2`; Demo WS: `wss://demo-api.kalshi.co/trade-api/ws/v2`; Prod: `https://api.elections.kalshi.com/trade-api/v2` | Verified | https://docs.kalshi.com/getting_started/api_environments | Official endpoint table. |
| Public market data auth | No authentication required for public market data endpoints | Verified | https://docs.kalshi.com/getting_started/quick_start_market_data | "No authentication headers are required..." |
| Auth headers | `KALSHI-ACCESS-KEY`, `KALSHI-ACCESS-TIMESTAMP`, `KALSHI-ACCESS-SIGNATURE` | Verified | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests | Official auth quickstart. |
| Signing message | `timestamp + HTTP_METHOD + path` (path without query params) | Verified | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests | Strip query params before signing. |
| GET /markets | Supports status/series_ticker/event_ticker/limit/cursor etc.; returns markets[] + cursor | Verified | https://docs.kalshi.com/api-reference/market/get-markets | Official API reference. |
| GET /events | Supports with_nested_markets/status/series_ticker/limit/cursor; excludes multivariate | Verified | https://docs.kalshi.com/api-reference/events/get-events | Official API reference. |
| GET /markets/{ticker}/orderbook | Returns bids only (yes_dollars/no_dollars), best bid last; yes ask implied by 1-best NO bid | Verified | https://docs.kalshi.com/api-reference/market/get-market-orderbook | Official API reference. |

## Unverified / flagged items

| Item | Value | Status | Source (for context) | Why unverified |
|---|---|---|---|---|
| User-provided endpoint `https://api.demo.kalshi.com/trade-api/v2` |  | Unverified | https://docs.kalshi.com/getting_started/api_environments | Not found on official docs pages fetched this session. |
| User-provided WS `wss://demo-api.kalshi.co/trade-api/ws/v2` (as given) |  | Unverified | https://docs.kalshi.com/getting_started/api_environments | Confirmed form differs across docs; use official demo WS from docs. |
| Live market prices/volumes during build |  | Unverified | https://docs.kalshi.com/getting_started/quick_start_market_data | Sandbox could not reach Kalshi API (SSL_ERROR_SYSCALL). |
| Real demo account balance/positions for provided credentials |  | Unverified | https://docs.kalshi.com/api-reference/portfolio/get-balance | No authenticated signed request executed; private key not used in static site. |
| User-provided API key validity |  | Unverified | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests | Credential provided by user; not validated by API call. |

## Build-time checks

| Check | Result | Status | Evidence |
|---|---|---|---|
| No private key committed to repo | Confirmed (`.env.local` gitignored; no key in tracked files) | Verified | local git status / grep |
| Dashboard topic scope limited to required 5 topics | gas_prices, elections, culture, crypto, golf | Verified | `site/js/config.js` |
| Swing alert threshold | $0.10 absolute delta | Verified | `site/js/config.js`, `site/js/engine.js` |
| Simulated mode labeled | Yes ("SIMULATED DEMO FEED" / "not real Kalshi market data") | Verified | `site/js/ui.js`, `site/js/sim.js`, site pages |
