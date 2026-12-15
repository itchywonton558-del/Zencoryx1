> **Location note:** This is the final integration source-linked audit view published under `/audit/`. The repository root and `docs/kalshi-live/` preserve the latest live desk and other parallel-session work. No other implementation is discarded.

# Kalshi Demo Desk — canonical site

This repository publishes a clean, source-linked GitHub Pages dashboard for Kalshi **demo** markets in five topics: gas prices, elections, culture, crypto, and golf. The canonical live site is <https://itchywonton558-del.github.io/Zencoryx1/>.

The site uses verified point-in-time public REST responses from the official Kalshi demo API. It includes a simplified price chart, ≥ $0.10 swing streams, order-book snapshot, resolution tracker, category subpages, connected-tool limitations, verification log, and a clearly labeled Flagged for Review page. Deterministic simulated strategy backtests are computed from verified historical candlestick closes; they are not exchange fills.

## Important safety and data rules

- The private Ed25519 key pasted into the original request is treated as exposed. It is not stored in the repository, browser code, connected apps, server configuration, or logs. Rotate/revoke it before any authenticated use. Official key guidance: <https://docs.kalshi.com/getting_started/api_keys>.
- No authenticated Kalshi account calls, balance/position sync, order placement, or live WebSocket connection are performed by the static site.
- Unverified values—including dollar volume, account balance, positions, second-level prices, ROI model scores, and causal news attribution—remain blank and are flagged.
- Every table row in the canonical site links to an official source. Values are never inferred.

## Build and verify locally

```sh
python3 scripts/build_site.py
python3 scripts/verify_site.py
node --check assets/dashboard.js
```

The verifier checks HTML parsing, local links, source links in static table rows, data provenance in `data/verified-snapshot.json`, generated dashboard row renderers, JavaScript syntax, and private-key markers. `scripts/build_site.py` regenerates canonical HTML pages from the verified snapshot and converts legacy parallel-session pages into clearly labeled aliases.

To preview locally, run a static server from the repository root, for example `python3 -m http.server 8000`, and open `index.html`. Browser-side refresh of public market data is optional; if CORS blocks it, the verified snapshot remains visible and the error is surfaced.

## Optional read-only backend

`api/health.js` and `api/kalshi.js` are public, read-only Vercel-style functions. They allow only official Kalshi demo market/event/series paths and do not accept or store key material. To use a relay, set the relay URL in the dashboard input. The included Node servers under `server/` are retained from earlier sessions for audit; do not configure them with an exposed key.

Vercel project configuration is documented in `vercel.json`; see <https://vercel.com/docs/projects> and <https://vercel.com/docs/environment-variables>. Supabase schema and RLS guidance are in `supabase/schema.sql`; see <https://supabase.com/docs/guides/database/postgres/row-level-security>.

## Official sources

- Kalshi API environments and endpoints: <https://docs.kalshi.com/getting_started/api_environments>
- Demo environment: <https://docs.kalshi.com/getting_started/demo_env>
- Public market data: <https://docs.kalshi.com/getting_started/quick_start_market_data>
- Authenticated requests: <https://docs.kalshi.com/getting_started/quick_start_authenticated_requests>
- API keys: <https://docs.kalshi.com/getting_started/api_keys>
- WebSocket quick start: <https://docs.kalshi.com/getting_started/quick_start_websockets>
- Orderbook responses: <https://docs.kalshi.com/getting_started/orderbook_responses>
- Market candlesticks: <https://docs.kalshi.com/api-reference/market/get-market-candlesticks>
- GitHub Pages publishing source: <https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site>

See `EXECUTIVE_SUMMARY.md`, `LIMITATIONS.md`, `VERIFICATION.md`, `REVIEW_LOG.md`, `COORDINATION.md`, and the site pages under `pages/` for the full audit trail.
