> **Location note:** This is the final integration source-linked audit view published under `/audit/`. The repository root and `docs/kalshi-live/` preserve the latest live desk and other parallel-session work. No other implementation is discarded.

# Connected tools: final capability and limitations log

**Final integration:** 2026-12-14 · This file supersedes earlier notes that said no external resources were created or that Vercel/Supabase had zero projects.

- **GitHub.** `gh` CLI is authenticated. GitHub connector lookup returned `unsupported`. Pages API reports legacy source `main:/`, status `built`; changing source returned 403. Canonical root site and root-artifact workflow align to that source. Official docs: <https://docs.github.com/en/rest/pages/pages> and <https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site>.
- **Vercel.** Credentials validated. Project `zencoryx1-kalshi-relay` (`prj_ut1316S7aFYpMF6b2HD1olMnaEVS`) created and linked to the repository; non-secret `KALSHI_BASE_URL` env var set. Deployment-from-files connector returned `files[0].data should be string`; public read-only `api/` functions were added to the repository for git deployment. No private key was configured. Official docs: <https://vercel.com/docs/projects> and <https://vercel.com/docs/environment-variables>.
- **Supabase.** Credentials validated. Active project `zencoryx-kalshi-demo` (`feaxzaenefobyfiuyyur`) discovered; five migrations listed; health checked; 27 public tables report RLS enabled. A list/create race created a duplicate project that was deleted. `supabase/schema.sql` remains a proposal; no client writes are wired. Official docs: <https://supabase.com/docs/guides/database/postgres/row-level-security> and <https://supabase.com/docs/guides/api/securing-your-api>.
- **Linear.** Credentials validated as Colby M.; team X24 exists. Project `81602790-3ff6-441f-9b6d-48e093e2ec8c`, issue X24-2, final project update, and canonical-site attachment verified. Tracking only. Official docs: <https://linear.app/docs/projects>.
- **Notion.** Credentials validated. Page `436f5ba3-4326-81a4-9b35-ddd5879de044` updated with final integration blocks. Documentation mirror only. Official docs: <https://developers.notion.com/guides/get-started/quick-start>.
- **Google Docs.** Credentials validated. Document `1PxJQVc5HxjmCRTS1ZQlCEIeQQVHXYhHaHTUl9GcqzXI` updated with final addendum. No live charts or signing. Official docs: <https://developers.google.com/docs/api/how-tos/move-text>.
- **Google Sheets.** Credentials validated. Spreadsheet `1kIqoPhUSoAeVDbPJT9j5pikEVqIZ3N8l0v_T6i1FZ1E` final verification table written to `SimTrades!A1:D8`. Static cells only. Official docs: <https://developers.google.com/sheets/api/guides/values>.
- **Google Slides.** Credentials validated. Presentation `15wNl7kaI899jVt33nh9dDWgkNNR3r_K_Khd6iHtZ8-4` received a final integration slide. Presentation only. Official docs: <https://developers.google.com/slides/api/guides/overview>.
- **Google Drive.** Credentials validated. Six Kalshi/Zencoryx resources found; no private-key file uploaded. Storage and permissions only. Official docs: <https://developers.google.com/drive/api/guides/search-files>.
- **Kalshi demo API.** Official public demo REST responses fetched for exchange status, series, events, markets, candlesticks, and orderbook. Authenticated WebSocket, account endpoints, and order placement were not used because the pasted private key is exposed. Official docs: <https://docs.kalshi.com/getting_started/api_environments>, <https://docs.kalshi.com/getting_started/quick_start_market_data>, <https://docs.kalshi.com/getting_started/quick_start_websockets>, and <https://docs.kalshi.com/getting_started/api_keys>.

## Manual verification checklist

1. Rotate/revoke the exposed key and create a fresh server-side secret. <https://docs.kalshi.com/getting_started/api_keys>
2. Verify a Vercel git deployment of the public read-only relay and test `/api/health.js`. <https://vercel.com/docs/deployments/environments>
3. Confirm Pages source in repository settings; API source changes returned 403. <https://docs.github.com/en/rest/pages/pages>
4. Test Supabase anon/authenticated/service-role policies before enabling client writes. <https://supabase.com/docs/guides/api/securing-your-api>
5. Backtest any high-ROI model out-of-sample with fees and slippage before labeling ROI. <https://docs.kalshi.com/getting_started/quick_start_market_data>

Do not place API signing material in Google files, browser JavaScript, GitHub Pages, or public Vercel environment values visible to the client.
