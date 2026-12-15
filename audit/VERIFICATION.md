> **Location note:** This is the final integration source-linked audit view published under `/audit/`. The repository root and `docs/kalshi-live/` preserve the latest live desk and other parallel-session work. No other implementation is discarded.

# Verification Log — line-by-line, official sources only

**Checked:** 2026-12-14 UTC · **Rule:** “Verified” means an official page or official Kalshi demo API response was fetched and read. If a value cannot be confirmed, the site leaves it blank and flags it. No value is inferred.

## A. Kalshi API and data

- **A1 — Demo REST hosts.** Both `https://external-api.demo.kalshi.co/trade-api/v2` and `https://demo-api.kalshi.co/trade-api/v2` appear in the official environments table. Exchange-status JSON was fetched from both hosts. Source: <https://docs.kalshi.com/getting_started/api_environments>.
- **A2 — Demo WebSocket hosts.** Both supplied `wss` URLs match the official environments table. Source: <https://docs.kalshi.com/getting_started/api_environments>.
- **A3 — Demo isolation.** Official docs state demo uses mock funds, credentials are separate from production, and demo prices/behavior may differ from real markets. Source: <https://docs.kalshi.com/getting_started/demo_env>.
- **A4 — Public market reads.** Official quick start documents unauthenticated series, events, markets, and orderbook reads. Public demo JSON was fetched for each category used on the site. Source: <https://docs.kalshi.com/getting_started/quick_start_market_data>.
- **A5 — Auth headers and signing.** Official guide documents `KALSHI-ACCESS-KEY`, millisecond `KALSHI-ACCESS-TIMESTAMP`, base64 `KALSHI-ACCESS-SIGNATURE`, `timestamp + METHOD + path`, query stripping, and 30-second tolerance. Source: <https://docs.kalshi.com/getting_started/quick_start_authenticated_requests>.
- **A6 — Key handling.** Official API keys page documents Ed25519 recommendation, one-time private-key display, and account profile key management. The exposed key was excluded; no key ID or PEM text is stored. Source: <https://docs.kalshi.com/getting_started/api_keys>.
- **A7 — WebSocket.** Official quick start documents authenticated handshake, channel groups, subscription shape, and public ticker channel. No authenticated socket was opened. Source: <https://docs.kalshi.com/getting_started/quick_start_websockets>.
- **A8 — Orderbook.** Official response guide documents `orderbook_fp`, fixed-point dollar strings, ascending price arrays, best bid last, and reciprocal asks. Source: <https://docs.kalshi.com/getting_started/orderbook_responses>.
- **A9 — Get Markets.** Official reference documents market fields, status filters, pagination, and cached-response warning. Source: <https://docs.kalshi.com/api-reference/market/get-markets>.
- **A10 — Get Market.** Official reference documents single-market fields including `result`. Source: <https://docs.kalshi.com/api-reference/market/get-market>.
- **A11 — Get Events.** Official reference documents event metadata, nested markets, status, and series filters. Five event endpoints were fetched with nested markets. Source: <https://docs.kalshi.com/api-reference/events/get-events>.
- **A12 — Candlesticks.** Official reference documents 1, 60, and 1440 minute intervals and Unix-second bounds. 1440, 60, and 1 minute endpoints were fetched. Source: <https://docs.kalshi.com/api-reference/market/get-market-candlesticks>.
- **A13 — Verified chart points.** Only `close_dollars` values from the official daily candlestick response were copied into `data/verified-snapshot.json`. Source: <https://external-api.demo.kalshi.co/trade-api/v2/series/KXSOLD26/markets/KXSOLD26-27JAN0100-T99.99/candlesticks?start_ts=1767225600&end_ts=1797290340&period_interval=1440>.
- **A14 — Orderbook snapshot.** `yes_dollars` and `no_dollars` arrays were copied from the official orderbook response. Source: <https://external-api.demo.kalshi.co/trade-api/v2/markets/KXSOLD26-27JAN0100-T99.99/orderbook?depth=10>.
- **A15 — Resolutions.** Direct market endpoints returned `result: yes` or `result: no` for finalized markets. Source: <https://external-api.demo.kalshi.co/trade-api/v2/markets/KXGOVRINOMD-26-HFOU> and <https://external-api.demo.kalshi.co/trade-api/v2/markets/KXGOVRINOMD-26-DMCK>.

## B. GitHub Pages and build

- **B1 — Pages API.** `gh api repos/.../pages` reported `build_type=legacy`, source `main:/`, status `built`. Attempts to change source returned HTTP 403. Source: <https://docs.github.com/en/rest/pages/pages>.
- **B2 — Publishing source rule.** Official docs state branch/folder or Actions workflow publishing; `/docs` is an allowed branch folder. Source: <https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site>.
- **B3 — Canonical alignment.** Root `index.html` is the canonical landing because the active legacy source is `main:/`. Legacy `docs/` and `docs/live/` HTML pages are labeled aliases. Source: <https://github.com/itchywonton558-del/Zencoryx1>.
- **B4 — Workflow.** `.github/workflows/pages.yml` validates the site and uploads the root artifact. Source: <https://docs.github.com/en/pages>.
- **B5 — Local verification.** `scripts/verify_site.py` checks HTML parsing, local links, source links in every static table row, data provenance, generated row renderers, JavaScript syntax, and private-key markers. Source: <https://github.com/itchywonton558-del/Zencoryx1>.

## C. Connected tools

- **C1 — Vercel.** Credentials validated; project and non-secret base-URL env var created. Deployment-from-files connector rejected the payload; no production relay verified. Source: <https://vercel.com/docs/projects> and <https://vercel.com/docs/environment-variables>.
- **C2 — Supabase.** Credentials validated; active project discovered; health, migrations, and RLS verified through connector calls. Source: <https://supabase.com/docs/guides/database/postgres/row-level-security>.
- **C3 — Linear.** Credentials validated; project, issue, final update, and attachment verified. Source: <https://linear.app/docs/projects>.
- **C4 — Notion.** Credentials validated; final integration blocks appended to existing page. Source: <https://developers.notion.com/guides/get-started/quick-start>.
- **C5 — Google Docs / Sheets / Slides / Drive.** Credentials validated; final addendum, verification rows, final slide, and file search completed. Sources: <https://developers.google.com/docs/api/how-tos/move-text>, <https://developers.google.com/sheets/api/guides/values>, <https://developers.google.com/slides/api/guides/overview>, <https://developers.google.com/drive/api/guides/search-files>.

## D. Blank or unverified values

The following are intentionally blank in data tables and published on Flagged for Review: dollar volume, demo account balance/positions, real fills/order execution, second-level price history, high-ROI model score, causal news attribution, live WebSocket state, and browser CORS. Sources: <https://docs.kalshi.com/api-reference/market/get-markets>, <https://docs.kalshi.com/getting_started/quick_start_authenticated_requests>, <https://docs.kalshi.com/api-reference/market/get-market-candlesticks>, <https://docs.kalshi.com/getting_started/quick_start_websockets>, and <https://docs.kalshi.com/getting_started/quick_start_market_data>.

## E. Automated check result

Run `python3 scripts/verify_site.py`. A passing run reports the number of HTML files, confirms every table row has an official HTTPS source link, confirms no broken local links, and confirms no private-key markers. The same script is executed by the Pages workflow before deployment.
