# Limitations — Session e14d2f5e6cc7 (2026-12-14)

This file records known limitations for manual review. Flagged items do not block merge, but they must remain visible and unverified values must not be fabricated.

## Limitations

1. **Sandbox cannot reach Kalshi demo API**
   - Observed: `curl` to `https://demo-api.kalshi.co/trade-api/v2/exchange/status` and `/markets?limit=5&status=open` failed with `OpenSSL SSL_connect: SSL_ERROR_SYSCALL`.
   - Impact: No live Kalshi market values were fetched/verified in this build environment.
   - Mitigation: Site attempts browser-side public API fetch at runtime; if unavailable, uses a clearly labeled simulated demo feed.

2. **No real authenticated demo account trading/portfolio**
   - Reason: Authenticated Kalshi requests require Ed25519 signing with private key (`KALSHI-ACCESS-KEY/TIMESTAMP/SIGNATURE`). Private key must not be embedded in static client code.
   - Impact: Portfolio and trades on this site are simulated paper trades only.
   - Mitigation: Deploy server-side proxy with env secrets; rotate exposed key.

3. **Private key exposure risk (user-provided in chat)**
   - The user supplied a demo private key in chat. It was not committed or embedded in the site.
   - Action required: rotate/revoke the key in Kalshi demo settings.

4. **User-provided endpoint mismatch (unverified)**
   - User mentioned `https://api.demo.kalshi.com/trade-api/v2` and `wss://demo-api.kalshi.co/trade-api/ws/v2`.
   - Official docs fetched in this session confirm `https://demo-api.kalshi.co/trade-api/v2` and `wss://demo-api.kalshi.co/trade-api/ws/v2` (demo env / quickstart / environments).
   - Unconfirmed endpoints are not used as primary.

5. **Topic filter is heuristic**
   - Keyword/series-hint matching over market title/subtitle/event/category/series.
   - May miss or misclassify markets.

6. **High-ROI score is heuristic**
   - Not backtested, not financial advice.

7. **Causality not verified**
   - News/search links are context only; no claim that a link caused a price move.

8. **Existing parallel-session artifacts**
   - Vercel/Supabase/Linear/Notion/Google artifacts already existed; this session avoided destructive edits.

## Official source links

- https://docs.kalshi.com/getting_started/demo_env
- https://docs.kalshi.com/getting_started/api_environments
- https://docs.kalshi.com/getting_started/quick_start_market_data
- https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
- https://docs.kalshi.com/api-reference/market/get-markets
- https://docs.kalshi.com/api-reference/market/get-market-orderbook
- https://docs.kalshi.com/api-reference/events/get-events
