> **Location note:** This is the final integration source-linked audit view published under `/audit/`. The repository root and `docs/kalshi-live/` preserve the latest live desk and other parallel-session work. No other implementation is discarded.

# Limitations Log — Connected Tools and Data

**Observed:** 2026-12-14 · **Rule:** every limitation has a resolution attempt, a follow-up, and an official source link. Unresolved items also appear on `pages/flagged-review.html`.

## GitHub

- **Status:** Authenticated `git`/`gh` CLI works. GitHub connector lookup returned `unsupported`. Pages API reports legacy `build_type`, source `main:/`, and status `built`; a custom workflow also succeeds.
- **Limitation:** Changing Pages source to workflow or `/docs` via API returned HTTP 403. Multiple earlier sessions published competing root, `docs/`, and `docs/live/` prototypes.
- **Resolution attempted:** Final integration aligned the canonical root landing to the active legacy source, converted legacy HTML pages to labeled aliases, and updated the workflow to validate and upload the root artifact.
- **Follow-up:** A repository admin can confirm Pages settings in the UI. Official docs: <https://docs.github.com/en/rest/pages/pages> and <https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site>.

## Vercel

- **Status:** Credentials validated. Project `zencoryx1-kalshi-relay` (`prj_ut1316S7aFYpMF6b2HD1olMnaEVS`) created and linked to the GitHub repository. Non-secret `KALSHI_BASE_URL` environment variable set to the official demo host.
- **Limitation:** Connector deployment-from-files returned `files[0].data should be string` despite string payloads. No private key was configured and no production relay was verified.
- **Resolution attempted:** Added public, read-only `api/health.js` and `api/kalshi.js` functions in the repository for a git-based deployment; kept the static site independent of the relay.
- **Follow-up:** Confirm a git deployment succeeds and test the health endpoint. Official docs: <https://vercel.com/docs/projects>, <https://vercel.com/docs/environment-variables>, and <https://vercel.com/docs/deployments/environments>.

## Supabase

- **Status:** Credentials validated. An active project `zencoryx-kalshi-demo` (`feaxzaenefobyfiuyyur`) was discovered with five migrations and 27 public tables reporting RLS enabled. Health checks passed.
- **Limitation:** Earlier session reported zero projects. A list/create race created a duplicate project, which was deleted. No client persistence or browser write path is wired.
- **Resolution attempted:** Verified health, migration history, and RLS through connector calls; retained `supabase/schema.sql` as a proposal.
- **Follow-up:** Test anon/authenticated/service-role policies before exposing any client writes. Official docs: <https://supabase.com/docs/guides/database/postgres/row-level-security> and <https://supabase.com/docs/guides/api/securing-your-api>.

## Linear

- **Status:** Credentials validated as Colby M.; team X24 exists. Project `81602790-3ff6-441f-9b6d-48e093e2ec8c` and issue X24-2 were discovered.
- **Limitation:** Tracking only; cannot execute trades or host a live dashboard.
- **Resolution attempted:** Created final project update and attached the canonical Pages URL to X24-2.
- **Follow-up:** Keep repository as source of truth. Official docs: <https://linear.app/docs/projects> and <https://linear.app/docs/api-and-webhooks>.

## Notion

- **Status:** Credentials validated. Page `436f5ba3-4326-81a4-9b35-ddd5879de044` exists.
- **Limitation:** Documentation mirror only; no live data stream.
- **Resolution attempted:** Appended final integration heading, canonical site link, and limitations note.
- **Follow-up:** Treat repository as canonical. Official docs: <https://developers.notion.com/guides/get-started/quick-start>.

## Google Docs

- **Status:** Credentials validated. Document `1PxJQVc5HxjmCRTS1ZQlCEIeQQVHXYhHaHTUl9GcqzXI` updated with a final addendum.
- **Limitation:** Cannot run live charts or sign API requests; earlier prototype text remains in the same document.
- **Resolution attempted:** Appended a clearly dated final integration addendum with official source links.
- **Follow-up:** Use the canonical site for current status. Official docs: <https://developers.google.com/docs/api/how-tos/move-text>.

## Google Sheets

- **Status:** Credentials validated. Spreadsheet `1kIqoPhUSoAeVDbPJT9j5pikEVqIZ3N8l0v_T6i1FZ1E` updated with a source-linked final verification table in `SimTrades!A1:D8`.
- **Limitation:** Static cells; no WebSocket stream or automatic reconciliation.
- **Resolution attempted:** Wrote final verification rows with official links.
- **Follow-up:** Refresh from `data/verified-snapshot.json` on each release. Official docs: <https://developers.google.com/sheets/api/guides/values>.

## Google Slides

- **Status:** Credentials validated. Presentation `15wNl7kaI899jVt33nh9dDWgkNNR3r_K_Khd6iHtZ8-4` received a final integration slide.
- **Limitation:** Presentation only; no live data connection.
- **Resolution attempted:** Created a `TITLE_AND_BODY` slide with canonical status, limitations, and official links.
- **Follow-up:** Treat deck as a static brief. Official docs: <https://developers.google.com/slides/api/guides/overview>.

## Google Drive

- **Status:** Credentials validated. Drive search found six Kalshi/Zencoryx resources; no private-key file was uploaded.
- **Limitation:** File storage only; permissions and ownership require manual review.
- **Resolution attempted:** Searched files and preserved existing docs/sheets/slides.
- **Follow-up:** Review sharing permissions. Official docs: <https://developers.google.com/drive/api/guides/search-files>.

## Kalshi demo API

- **Status:** Official demo REST JSON was fetched for exchange status, series, events, markets, candlesticks, and orderbook. Both supplied REST hosts returned exchange-status JSON.
- **Limitation:** Direct `bash` egress to Kalshi hosts is blocked in this sandbox; browser CORS is not independently verified. Authenticated WebSocket, account balance, positions, and order execution were not used because the pasted private key is exposed.
- **Resolution attempted:** Used `fetch_page` for official JSON, documented signing requirements, kept the static site on verified snapshots, and added optional public refresh plus a read-only relay path.
- **Follow-up:** Rotate the key, deploy a secure server-side relay, and verify WebSocket subscriptions. Official docs: <https://docs.kalshi.com/getting_started/api_environments>, <https://docs.kalshi.com/getting_started/quick_start_market_data>, <https://docs.kalshi.com/getting_started/quick_start_websockets>, and <https://docs.kalshi.com/getting_started/api_keys>.

## Data fidelity

- **Status:** Verified candlestick closes drive the chart, alerts, and deterministic simulated backtests.
- **Limitation:** Simulated fills do not model queue position, partial fills, fees, slippage, or rate limits. No second-level REST candles, dollar-volume field, high-ROI model, or causal attribution is verified.
- **Resolution attempted:** Labeled all simulated values, blanked unverified fields, and published F-IDs on Flagged for Review.
- **Follow-up:** Backtest out-of-sample and compare with demo-account fills before trusting any strategy result. Official docs: <https://docs.kalshi.com/api-reference/market/get-market-candlesticks> and <https://docs.kalshi.com/api-reference/market/get-markets>.
