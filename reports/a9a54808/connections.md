# Connected-tool limitations, attempted resolutions, and issue log

Observed 2026-12-14 UTC by session `a9a54808-zencoryx1`. Every row includes an official or resource-specific source link. Unresolved items are non-blocking and appear on the site **Flagged for Review** page.

| Tool | Limitation / observation | Resolution attempted | Follow-up | Source |
|---|---|---|---|---|
| GitHub | Dedicated GitHub connector reports `unsupported`; many parallel branches and overlapping claims. | Used authenticated `git`/`gh`; preserved `origin/main` board and appended an additive claim. | Keep one canonical integration branch per runtime constraint. | https://github.com/itchywonton558-del/Zencoryx1 |
| GitHub Pages | Pages API reports legacy `main:/` while a workflow deploys the `docs/` artifact. Earlier custom run failed; later runs succeeded. | Added canonical root `index.html` linking to `site/`; final deploy checked after merge. | Confirm deployed root content from public URL. | https://docs.github.com/en/pages |
| Vercel | Existing project `prj_93Yj4VUtFFaewUarf72GsCJvTVgC` has READY production deployment; Kalshi sensitive env values are empty; preview is SSO-protected. | Deployed separate read-only public proxy `dpl_9opgc1JofY5KEBYh8VZJwGShxkBL` (READY); no secrets provisioned. | Use Supabase proxy for public site; add only a rotated key if authenticated features are needed. | https://vercel.com/vercx/zencoryx-kalshi-demo/9opgc1JofY5KEBYh8VZJwGShxkBL |
| Supabase | Project `feaxzaenefobyfiuyyur` is healthy; parallel sessions created many tables. | Created `a9_source_register` migration and active `kalshi-public-proxy` Edge Function; verified official demo JSON. | Wire persistent price/alert/trade history after model definition. | https://supabase.com/docs |
| Linear | Existing project and issue X24-2; ambiguous metrics not tracked. | Created X24-14 with official source links. | Keep open until metric/model defined. | https://linear.app/x2412/issue/X24-14/a9-verify-ambiguous-kalshi-dashboard-metrics-before-live-trading |
| Notion | Existing Zencoryx page had earlier session notes. | Created child page “A9 Verification Addendum” rather than overwriting. | Manual review. | https://app.notion.com/p/A9-Verification-Addendum-Official-Sources-and-Limits-436f5ba3432681df9b11cf227165c66a |
| Google Docs | Earlier doc contained conflicting static-prototype wording. | Created new A9 source-verified executive summary. | Manual review; keep repo canonical. | https://docs.google.com/document/d/1IqP206T9bb2w8-UGZGvkYwpRfOabD5UkDwKzgftU5-s/edit |
| Google Sheets | Existing sheet had empty trade tabs. | Created A9 Source Register with Sources, Requirements, Connections, Flagged tabs. | Manual review. | https://docs.google.com/spreadsheets/d/1-sZcZMY6Z-0t7Tgx4gUz5WmWkWm3dxqucuvQ7lDhELg/edit |
| Google Slides | No A9 deck existed. | Created executive-summary deck and flagged-review slides. | Manual review. | https://docs.google.com/presentation/d/1y17dThS1-m8Tl729rME7bEwiu1jCiCgJiMW-5AGw3T4/edit |
| Google Drive | Credential validated; A9 verification CSV uploaded. | Uploaded `site_verification.csv` after local verification. | Manual review. | https://drive.google.com/file/d/1Q-zhJ1dBUCX-HU0VqqO7fdM6pmLiiSDF/view?usp=drivesdk |
| Kalshi demo REST | Direct sandbox TLS to demo host is blocked; official page-fetch and Supabase proxy succeed. | Fetched `/markets`, `/events`, `/series`; no authenticated call and no key material sent. | Use browser/proxy path for static site. | https://docs.kalshi.com/getting_started/quick_start_market_data |

## Issue log

| ID | Issue | Value left blank | Action | Source |
|---|---|---|---|---|
| F-A9-01 | Exposed Kalshi private key pasted in chat | key value omitted everywhere | Rotate/revoke; store replacement server-side only | https://docs.kalshi.com/getting_started/api_keys |
| F-A9-02 | Exact meaning of highest-dollar live events | exact traded-dollar total | Define metric; use authenticated ticker `dollar_volume` if required | https://docs.kalshi.com/api-reference/market/get-markets |
| F-A9-03 | High-ROI model undefined | model probability and ROI | Supply validated model before ranking | https://docs.kalshi.com/api-reference/market/get-market |
| F-A9-04 | Specific causal website links for ≥ $0.10 jumps | causal link | Do not treat settlement sources as causal evidence | https://docs.kalshi.com/api-reference/events/get-events |
| F-A9-05 | Demo-account balance and live order execution | balance, fills, order id | Rotate key, deploy signed backend, test risk gate | https://docs.kalshi.com/getting_started/quick_start_create_order |
| F-A9-06 | Authenticated WebSocket stream | live ticker `dollar_volume` | Use server-side signing; never expose key to browser | https://docs.kalshi.com/getting_started/quick_start_websockets |
| F-A9-07 | Legacy Pages root source vs `docs/` workflow | deployed root content URL | Confirm root index or change Pages source | https://docs.github.com/en/pages |
| F-A9-08 | Direct sandbox TLS to Kalshi demo host blocked | direct upstream HTTP status | Use read-only proxy or browser fetch | https://docs.kalshi.com/getting_started/quick_start_market_data |
| F-A9-09 | Simulated fills are not exchange fills | real P&L | Compare against demo-account fills only after key rotation | https://docs.kalshi.com/getting_started/quick_start_create_order |
| F-A9-10 | Parallel sessions created overlapping claims and duplicate site files | single canonical implementation | Preserve files and link canonical `site/` hub | https://github.com/itchywonton558-del/Zencoryx1 |
