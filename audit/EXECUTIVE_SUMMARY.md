> **Location note:** This is the final integration source-linked audit view published under `/audit/`. The repository root and `docs/kalshi-live/` preserve the latest live desk and other parallel-session work. No other implementation is discarded.

# Executive Summary — Kalshi Demo Desk

**Date:** 2026-12-14 · **Environment:** Kalshi demo only · **Final integration session:** `arena/60f8c973-zencoryx1`

## Outcome

The final integration combined all prior parallel-session work into one canonical GitHub Pages site at <https://itchywonton558-del.github.io/Zencoryx1/>. The landing page is clean and simple; category subpages keep gas prices, elections, culture, crypto, and golf separate while grouping events within each topic. All findings and data rows are presented in readable tables with official source links.

The dashboard uses verified point-in-time public REST responses from the official Kalshi demo API. It shows a simplified price chart with time on X and YES contract price on Y, observed ≥ $0.10 swing alerts in two scrolling streams, a source-linked swing register, order-book bids with available contracts, active/finalized resolution states, and deterministic simulated strategy backtests. Direct public REST refresh is optional; if browser CORS blocks it, the verified snapshot remains visible and the error is surfaced. See <https://docs.kalshi.com/getting_started/quick_start_market_data> and <https://docs.kalshi.com/api-reference/market/get-market-candlesticks>.

## What is verified

- Both supplied demo REST hosts and both supplied WebSocket URLs match the official environments table. Exchange-status JSON was fetched from both REST hosts. <https://docs.kalshi.com/getting_started/api_environments>
- Demo uses mock funds, credentials are separate from production, and demo prices/behavior may not reflect real markets. <https://docs.kalshi.com/getting_started/demo_env>
- Public series, event, market, candlestick, and orderbook reads require no API key. Multiple official demo JSON responses were fetched and copied without inference. <https://docs.kalshi.com/getting_started/quick_start_market_data>
- Authenticated requests require three signed headers, a millisecond timestamp within 30 seconds, and a path without query parameters. The exposed key was not used. <https://docs.kalshi.com/getting_started/quick_start_authenticated_requests>
- Kalshi orderbook responses contain bids only; a YES bid at X is equivalent to a NO ask at $1 − X. <https://docs.kalshi.com/getting_started/orderbook_responses>
- REST market responses are cached and may lag; WebSocket is recommended for current state. <https://docs.kalshi.com/getting_started/quick_start_websockets>

## What is deliberately not claimed

- No live authenticated WebSocket stream, second-level price history, account balance, positions, fills, real order execution, or demo-account portfolio reconciliation.
- No verified dollar-volume field; the market table ranks by reported contract volume and leaves dollar volume blank. <https://docs.kalshi.com/api-reference/market/get-markets>
- No validated high-ROI model. The selective feed is a transparent absolute-move heuristic and is labeled as such.
- No causal news attribution. Settlement-source links are shown as possible context only; the site explicitly states no causal relationship is asserted.
- No private key, key ID, PEM material, or signing secret in the repository, browser code, connected apps, or deployment. Key rotation/revocation remains flagged. <https://docs.kalshi.com/getting_started/api_keys>

## Connected-workspace suite

GitHub, Vercel, Supabase, Linear, Notion, Google Docs, Google Sheets, Google Slides, and Google Drive were validated or updated. A Vercel project and non-secret base-URL environment variable were created; a Supabase project was discovered active with migrations and RLS enabled. Linear received a final project update and canonical-site attachment; the Notion page, Google Doc, Google Sheet, and Google Slides deck received final integration content. Drive search confirmed six Kalshi/Zencoryx resources and no private-key file. Full limitations and resolution attempts are in `LIMITATIONS.md`, `docs/CONNECTIONS.md`, and `pages/connections.html`.

Official connected-tool references: <https://docs.github.com/en/pages>, <https://vercel.com/docs/projects>, <https://supabase.com/docs/guides/database/postgres/row-level-security>, <https://linear.app/docs/projects>, <https://developers.notion.com/guides/get-started/quick-start>, <https://developers.google.com/docs/api/how-tos/move-text>, <https://developers.google.com/sheets/api/guides/values>, <https://developers.google.com/slides/api/guides/overview>, and <https://developers.google.com/drive/api/guides/search-files>.

## Deployment and review

GitHub Pages API reports legacy `build_type` with source `main:/` and status `built`; attempts to change the source returned HTTP 403. The canonical root landing was therefore aligned to the active legacy source, and the workflow was updated to validate and upload the root artifact. See <https://docs.github.com/en/rest/pages/pages> and <https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site>.

Flagged items are published on the clearly labeled `pages/flagged-review.html` page and do not block merge. Full verification is in `VERIFICATION.md`; issue resolution attempts are in `REVIEW_LOG.md`; PR and deployment metadata are recorded in `COORDINATION.md`.
