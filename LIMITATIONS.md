# Limitations Log — Connected Tools (manual review)

> Every limitation below was observed on **2026-12-14** via connector `validate_credential` / `list_*` calls or sandbox tests. "Resolution attempted" records what was tried; "Follow-up" is for manual review. Nothing here blocks the merge — unresolved items also appear on `docs/flagged.html`.

## 1. GitHub
- **Status:** Connected via `gh` CLI (repo `itchywonton558-del/Zencoryx1`, branch `arena/28d1d1c2-zencoryx1`).
- **Limitation:** No dedicated GitHub connector in this environment (`list_connector_tools` → `unsupported`); all GitHub work goes through `git`/`gh`. Pages enablement requires repo settings access — if Pages is off, the workflow in `.github/workflows/pages.yml` + manual Settings → Pages step is needed.
- **Resolution attempted:** Used `gh repo view`, `git push`, and a Pages workflow file. Verified branch push succeeds.
- **Follow-up:** Confirm Pages source = `docs/` (or workflow deploy) in repo Settings; confirm the Pages URL in `COORDINATION.md`.

## 2. Vercel
- **Status:** Credentials valid (`validate_credential` → success). `list_projects` → **0 projects** (empty account).
- **Limitation:** No project exists yet, so there is no live backend URL to point the dashboard at. The signed Kalshi proxy cannot run on GitHub Pages (static only).
- **Resolution attempted:** Created `server/` (Node/Express + `ws`) and `api/` serverless functions + `vercel.json` so a one-click Vercel deploy provides the proxy. Dashboard auto-detects `?api=` or same-origin `/api`.
- **Follow-up:** Create the Vercel project from this repo, set env vars `KALSHI_KEY_ID` / `KALSHI_PRIVATE_KEY`, deploy, and record the URL in `COORDINATION.md`.

## 3. Supabase
- **Status:** Credentials valid. `list_projects` → **0 projects** (empty account).
- **Limitation:** No project/database exists yet, so portfolio/alert persistence has nowhere to write. Dashboard currently persists to `localStorage` only.
- **Resolution attempted:** Added `supabase/schema.sql` (events, price_ticks, alerts, trades, portfolio_snapshots) ready to apply via `create_migration` once a project exists.
- **Follow-up:** Create a Supabase project, run the migration, add `SUPABASE_URL` / `SUPABASE_ANON_KEY` to the backend, and switch the dashboard to remote persistence.

## 4. Linear
- **Status:** Credentials valid; authenticated as Colby M. Team **X24** (`5d26d68c-5df6-40f8-98f9-c9831176fc76`) exists.
- **Limitation:** No Kalshi project/issues existed at audit time; Linear cannot execute trades or host the dashboard (tracking only).
- **Resolution attempted:** Create a Linear project + issues mirroring `COORDINATION.md` tasks T1–T8 (IDs logged in `COORDINATION.md`).
- **Follow-up:** Verify issues appear under team X24; keep Linear as the issue tracker, repo as source of truth.

## 5. Notion
- **Status:** Credentials valid. Search returns only default template pages (Welcome / To Do List / People).
- **Limitation:** No Kalshi workspace pages exist yet; Notion is documentation-only (no live data, no trading).
- **Resolution attempted:** Create a top-level Notion page with the executive summary + limitations summary and link it from `docs/connections.html`.
- **Follow-up:** Confirm the page URL; keep Notion as a readable mirror, repo as source of truth.

## 6. Google Docs
- **Status:** Credentials valid.
- **Limitation:** No Kalshi doc existed at audit time; Docs cannot run live charts/trading.
- **Resolution attempted:** Create a Google Doc containing the executive summary (same content as `EXECUTIVE_SUMMARY.md`).
- **Follow-up:** Record the Doc ID/URL in `COORDINATION.md`; treat the repo copy as canonical.

## 7. Google Sheets
- **Status:** Credentials valid.
- **Limitation:** No Kalshi spreadsheet existed at audit time; Sheets cannot stream WebSocket data.
- **Resolution attempted:** Create a spreadsheet with tabs mirroring `data/*.csv` (verified markets, simulated trades, portfolio, sources).
- **Follow-up:** Record the Sheet ID/URL; refresh tabs from `data/` on each release.

## 8. Google Drive
- **Status:** Credentials valid.
- **Limitation:** No Kalshi folder existed at audit time; Drive is file storage only.
- **Resolution attempted:** Upload `EXECUTIVE_SUMMARY.md` + `data/*.csv` to a `Zencoryx1-Kalshi-Demo` Drive folder.
- **Follow-up:** Record the folder ID/URL.

## 9. Kalshi demo API (from this sandbox)
- **Status:** Endpoints verified against official docs (see `VERIFICATION.md`). Direct sandbox HTTPS to `external-api.demo.kalshi.co` fails (TLS EOF — outbound allowlist), so live calls must originate from the user's browser or Vercel.
- **Limitation:** Browser CORS for Kalshi public REST is **unverified** from here; authenticated calls must never expose the private key to the browser.
- **Resolution attempted:** Three-tier data strategy in the dashboard: (1) backend proxy if `?api=`/same-origin available, (2) direct public REST from browser, (3) labeled SIMULATED feed. Backend signs with Ed25519 per official spec.
- **Follow-up:** From a browser, confirm which tier activates; if CORS blocks (2), deploy the Vercel backend and use tier (1).

## 10. Security — exposed private key ⚠️
- **Status:** The prompt contained a full Ed25519 private key. It is **not** in the repo (verified: no `*.key`/`*.pem` files; `.gitignore` blocks them).
- **Limitation:** Anyone with the prompt transcript may hold the key. Demo funds only, but the key must be treated as compromised.
- **Resolution attempted:** Kept the key out of all files; backend reads it from env vars only; flagged as F-01.
- **Follow-up (manual, required):** **Rotate/delete the key** in Kalshi demo account settings and create a fresh key; store it only in Vercel/Supabase env vars.

## 11. Simulated trading fidelity
- **Status:** Simulator models fills at quoted prices with configurable slippage/fees (default 0 for clarity).
- **Limitation:** Simulated fills ≠ exchange fills; no queue position, partial fills, or rate limits modeled. P&L is for strategy comparison, not a promise of real returns.
- **Resolution attempted:** Label every simulated trade `SIMULATED`; provide a "Route to demo account" path via the signed backend for real demo fills.
- **Follow-up:** Backtest on resolved history; compare simulated vs demo-account fills before trusting ROI signals.

## Appendix — session arena-7fdb913a
Also see `docs/limitations.html` + `docs/flagged.html` (F-01..F-10) from this session: pasted-key rotation, sandbox Kalshi network block, Pages-static signing limits, heuristic topics/ROI, Supabase writer + WS roadmap. Suite resolution log (Linear/Notion/Google/Vercel IDs) is in COORDINATION.md.

---

## Appendix — session arena-1293bff5 (live desk, 2026-12-14)

- **Gas prices is the thinnest demo topic.** Only a handful of gas/oil events exist on the demo exchange (e.g. KXAAAGASD AAA national average gas price, KXWHENWTIHIT WTI $90), some with zero quotes; a 15-page sweep initially missed them and the deeper 45-page sweep found them. The topic page renders whatever the latest sweep classified, or an honest empty state — never invented rows.
- **Heuristic, not a model.** The "high-ROI" filter is `fair_yes = to − 0.35 × Δ`, edge ≥ $0.05, ROI ≥ 25%. No backtest, no predictive claim, not financial advice.
- **Fees and slippage excluded** from simulated P&L; entries use quoted ask at the alert run; exits use settlement value.
- **News links are candidates only** (Google News RSS, max 6 alerts per run); causality is not established.
- **Collector cadence 15 minutes** (GitHub Actions schedule minimum is 5 minutes; throttled commits keep git small). Browser live poll is 15 s while a data page is open. WebSocket would need signed handshake headers the browser cannot send (measured preflight allow-list omits `KALSHI-ACCESS-*`).
- **Demo exchange only** — demo liquidity, demo strikes; not production Kalshi.
- **Supabase mirror** (`live_*` tables) is server-side only (RLS on, no anon policies) and runs only when the workflow secrets `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` exist.
- **Key exposure (F-01) remains user action** — rotate the key pasted in the original request; it is not used anywhere in the new code.

## Session arena/e1658781 (2026-12-14) — additional limitations/log

| Area | Status | Limitation | Resolution attempted | Follow-up |
|---|---|---|---|---|
| Vercel routing | Fixed in code | `vercel.json` rewrote `/api/(.*)` to `/server/index.js` which is not a Vercel serverless function entrypoint. | Added `api/index.js` (re-exports `server/index.js`) and rewrote to `/api/index.js`. Normalized env var names in `server/index.js` (accepts KALSHI_KEY_ID/API_KEY_ID and KALSHI_PRIVATE_KEY/PRIVATE_KEY_PEM). | Redeploy Vercel after merge; confirm `/api/health`. |
| Vercel env vars | Set (sensitive) | Backend needs KALSHI_KEY_ID/KALSHI_PRIVATE_KEY/KALSHI_BASE_URL. | Set via Vercel connector (encrypted/sensitive) for production/preview/development. Values not logged. | **Rotate the exposed demo key (F-01)** then update Vercel env. |
| Kalshi live verification | Unverified from sandbox | Sandbox egress allowlist blocks kalshi.co; cannot fetch markets/balance/orders from here. | Verified endpoints/auth against official docs.kalshi.com; built live-mapping dashboard path; added signed backend. | Open deployed site with `?api=<vercel>` in a browser to confirm LIVE data + demo balance. |
| Order execution | Gated / unverified e2e | Real demo order placement requires deployed backend + auth + `KALSHI_ALLOW_DEMO_ORDERS=1`. | Implemented gated POST /api/orders passthrough and UI form. | Enable gate only after review; test 1-contract demo order; confirm in Kalshi demo UI. |
| Browser CORS (direct Kalshi) | Unverified | GitHub Pages may not be able to call Kalshi REST directly due to CORS. | Dashboard tries configured backend/same-origin first, then direct demo endpoints; falls back to SIMULATED. | Use backend proxy for reliability. |
| Supabase persistence | Partially provisioned | Project+migrations exist, but dashboard does not write to Supabase (no safe anon write policy / no service-key flow wired). | Confirmed project ACTIVE_HEALTHY and migrations present. | Choose server-side write path with service key in env; do not expose service key to browser. |
| News/catalyst causality | Unverified by design | "What caused the swing" cannot be proven automatically. | Alerts include timestamped swing + topic-level official source links (EIA/FEC/Billboard/Coinbase/PGA/SEC). | Manually confirm article/time before treating as causal. |
| ROI model | Heuristic | "High ROI" is a transparent heuristic (edge/model/ROI thresholds), not backtested. | Labeled as heuristic in UI; thresholds shown. | Backtest on resolved history before relying on it. |
| Google/Notion/Linear mirrors | Confirmed existing | Mirrors exist from prior sessions; not re-created to avoid duplicates. | Confirmed via connectors; created Linear X24-13 audit issue for this session. | Review sharing/permissions manually if needed. |

---

## Live desk limitations (2026-12-14)

| Limitation | Effect | Mitigation in place | Source |
|---|---|---|---|
| Serverless functions cannot hold a WebSocket | alerts are seen at 10-second poll boundaries, not tick-by-tick | poll interval is labelled in the header; suggested relay in `docs/desk/index.html` | [Kalshi WebSocket docs](https://docs.kalshi.com/websockets) |
| Token-bucket rate limits | discovery is paced and can drop a series if it stays 429 | 4-at-a-time + one retry, `fetch_errors` surfaced in the payload | [Rate limits](https://docs.kalshi.com/getting_started/rate_limits) |
| Demo environment is thin | the demo account has few markets; the desk therefore reads production prices | order strip is blocked unless the feed is set to DEMO | [Environments](https://docs.kalshi.com/getting_started/api_environments) |
| Kalshi publishes bids only | asks must be derived as 1 − opposite bid | derived asks are labelled everywhere | [Order book](https://docs.kalshi.com/api-reference/market/get-market-orderbook) |
| Keyword topic matching | a title can be misfiled | chosen series are printed in the provenance line | — |
| Vercel previews are SSO-gated | preview URLs cannot be used as a public API | API lives on Supabase; Vercel serves the static site | [Deployment protection](https://vercel.com/docs/deployment-protection) |
| No backtest for the ROI score | ranking is not evidence of edge | threshold documented; score labelled heuristic | [Candlesticks](https://docs.kalshi.com/api-reference/market/get-market-candlesticks) |

## Session arena/95bbe5e6-zencoryx1 (2026-12-14) addendum

### What improved
- Dashboard now has a real LIVE demo-data code path (`GET /markets`, `GET /markets/{ticker}/orderbook`) with explicit SIMULATED fallback/default. It no longer depends only on the seeded simulator for the live-mode implementation.
- Server order routes normalized to Kalshi Create Order V2 (`POST /portfolio/events/orders`) with legacy UI payload mapping.

### Remaining limitations / manual review
- **Sandbox egress** blocks `kalshi.co` and `vercel.app`: live Kalshi calls and Vercel endpoint checks could not be executed here. Browser/Vercel runtime verification required.
- **"Dollar amount" metric**: interpreted as 24h contract volume (`volume_24h_fp`). Confirm intended metric; do not present as confirmed dollar-volume traded unless Kalshi field is cited.
- **Topic classifier**: keyword-based; may miss/misclassify. Only 5 topics shown by design.
- **Demo order execution**: not tested against live demo; requires rotated demo key and `KALSHI_ALLOW_DEMO_ORDERS=1` on backend. Demo only.
- **Causal swing links**: topic-level official source links only; not proof of causation.
- **Supabase sync**: schema exists but dashboard does not write to Supabase; service-key/RLS decision pending.
- **WebSocket**: not implemented as a browser-direct WS (Kalshi WS needs auth handshake; private key must not be in browser). REST polling used.
- **Exposed key**: private key pasted earlier in chat must be rotated before any authenticated use. Not stored in repo by this session.

## Final integration limitations — `arena-df1da94c` (2026-12-14)

- **Command sandbox vs web tool:** direct shell egress to Kalshi hosts remains blocked; the separate web fetch tool and browser-rendered pages reached the public demo REST API. One snapshot is recorded, not a continuous feed. https://docs.kalshi.com/getting_started/demo_env
- **Authenticated account:** no balance, position, order, or fill was queried; demo orders are disabled on Vercel. Rotate the exposed key before any signed request. https://docs.kalshi.com/api-reference/portfolio/get-balance
- **GitHub Pages:** Pages API still returns HTTP 403 for `build_type=workflow`; the custom workflow is validation-only and legacy `main:/` publishes the root. Manual Settings change remains optional. https://docs.github.com/en/pages
- **Supabase:** remote migrations and `live_*` tables from parallel sessions are not fully represented in repo SQL; RLS/write credentials still need a decision. https://supabase.com/docs/guides/cli/managing-environments
- **Model/data:** ROI scores are unvalidated heuristics; simulated fills omit fees/slippage/queue; news-search links are not causal proof; WebSocket streaming is not exercised. https://docs.kalshi.com/websockets/websocket-connection · https://docs.kalshi.com/api-reference/events/get-events
- **Parallel sessions:** duplicate dashboard variants and external mirrors are preserved. Use [`findings.html`](findings.html) and [`COORDINATION.md`](COORDINATION.md) as the current source of truth.

## 2026-12-15 Addendum — session `arena-b16a898d` (`arena/b16a898d-zencoryx1`)

Observed live on **2026-12-15** via `list_connector_tools`:

| System | Status (2026-12-15) | Limitation / Action |
|---|---|---|
| GitHub connector | `unsupported` | Used pre-authenticated `git`/`gh` CLI instead. |
| Vercel | `disconnected` | External project/env vars from 2026-12-14 could not be re-verified or updated today; reconnect in Arena if needed. |
| Supabase | `disconnected` | Database/tables from 2026-12-14 could not be queried or updated today; reconnect in Arena if needed. |
| Linear | `disconnected` | Earlier issues (`X24-2`…`X24-15`) could not be read/updated today; reconnect in Arena if needed. |
| Notion | `disconnected` | Earlier pages could not be read/updated today; repo markdown is canonical. |
| Google Docs | `disconnected` | Earlier docs could not be read/updated today; repo markdown is canonical. |
| Google Sheets | `disconnected` | Earlier sheets could not be read/updated today; CSVs in `data/` are canonical. |
| Kalshi Demo Auth | No private key supplied | Only API key ID (`<redacted-key-id>`) and key type (`Ed25519`) were provided; no signed calls or demo orders were executed. Rotate any previously pasted key. |
| `COORDINATION.md` history | Merge duplication | Lines 545+ duplicate lines 1–544 from an earlier merge; preserved intact without deleting prior logs. |
| Collector vs snapshot sweep depth | Partial pagination | `data/live/meta.json` (45 pages / 9,000 events) classified 2 gas events, while `verified/data.json` (60 pages / 12,000 events, `complete: false`) classified 229 gas markets. |
| `data/flagged.json` F-02 contradiction | Resolved | Prior draft claimed `KALSHI_DEMO_PRIVATE_KEY` was stored via `gh secret set`, contradicting F-10 (HTTP 403). Aligned F-02 with F-10 and added F-11 for disconnected connectors. |

## Session `2f3c8485` limitations & audit addendum (2026-12-15)

| Area | Status in this session | Limitation / finding | Mitigation / follow-up | Official source |
|---|---|---|---|---|
| GitHub | `list_connector_tools("github")` → `unsupported`; `git`/`gh` CLI authenticated | No connector tool; API cannot edit repo secrets or Pages build type | All git/PR/check operations executed via `git`/`gh`; Pages legacy `main:/` remains published | [GitHub Pages docs](https://docs.github.com/en/pages) |
| Vercel | `list_connector_tools("vercel")` → `disconnected` | Cannot inspect or redeploy Vercel projects from this session; prior PR checks reported Hobby build-rate-limit | Static GitHub Pages site works independently; rotate credentials before enabling Vercel signers | [Vercel docs](https://vercel.com/docs) |
| Supabase | `list_connector_tools("supabase")` → `disconnected` | Cannot query live tables, RLS policies, or Edge Function logs in this session | Existing `supabase/schema.sql`, migrations, and Edge Function preserved untouched | [Supabase RLS docs](https://supabase.com/docs/guides/database/postgres/row-level-security) |
| Linear | `list_connector_tools("linear")` → `disconnected` | Cannot create/update Linear issues in this session | Prior Linear links preserved; repo `COORDINATION.md` and `REVIEW_LOG.md` updated directly | [Linear docs](https://linear.app/docs) |
| Notion | `list_connector_tools("notion")` → `disconnected` | Cannot read/update Notion mirrors in this session | Prior Notion references preserved; repo Markdown/HTML docs updated directly | [Notion API docs](https://developers.notion.com/guides/get-started/quick-start) |
| Google Docs | `list_connector_tools("google_docs")` → `disconnected` | Cannot create/update Google Docs mirrors in this session | Canonical executive summary updated in `EXECUTIVE_SUMMARY.md` | [Google Docs API](https://developers.google.com/docs/api) |
| Google Sheets | `list_connector_tools("google_sheets")` → `disconnected` | Cannot update Google Sheets verification log in this session | Canonical verification tables updated in `VERIFICATION.md` and `data/flagged.json` | [Google Sheets API](https://developers.google.com/sheets/api) |
| Kalshi Demo Auth | API key ID (redacted) + `Ed25519` provided in prompt; **private key absent** | Cannot sign balance, position, fill, order, or WS requests; bash egress allows only GitHub/npm/PyPI hosts | Fixed 4 missing-`/trade-api/v2` signers + V2 order payload bugs so server code matches official specs once a rotated key is supplied in env | [API Keys](https://docs.kalshi.com/getting_started/api_keys) |
| Branch workflow | Arena fixed active branch `arena/2f3c8485-zencoryx1` | Conflicts with `session-<id>/<task>` instruction in prompt | All work kept on fixed active branch and merged via PR to `main` | [GitHub repo](https://github.com/itchywonton558-del/Zencoryx1) |

## Audit addendum — `arena-db71dd17` (2026-12-15)

### Connected-tools state observed in THIS session (`list_connector_tools`)
| App / Tool | Status this session | Notes |
|---|---|---|
| GitHub | `unsupported` (connector) | `git` and `gh` CLI pre-authenticated and used for repo, PR, Actions, and Pages checks |
| Vercel | `disconnected` | PR #43 check targetUrl confirmed Hobby build rate-limit (`https://vercel.com/vercx?upgradeToPro=build-rate-limit`); connector not enabled here |
| Supabase | `disconnected` | Prior sessions' project/schema references preserved historically; not accessed or modified here |
| Linear | `disconnected` | Prior sessions' issue IDs preserved historically; not accessed or modified here |
| Notion | `disconnected` | Prior sessions' page IDs preserved historically; not accessed or modified here |
| Google Docs | `disconnected` | Prior sessions' Doc IDs preserved historically; not accessed or modified here |
| Google Sheets | `disconnected` | Prior sessions' Sheet IDs preserved historically; not accessed or modified here |

### Runtime & data limitations observed (2026-12-15)
- **Sandbox egress & credentials:** Shell egress is restricted to GitHub/npm/PyPI hosts (`*.kalshi.co` unreachable from bash). Only a Kalshi demo API Key ID (`<redacted-key-id>`) was supplied in the brief — no Ed25519 private key — so no authenticated balance/position/order requests were executed. Rotate the key at https://demo.kalshi.co/account/profile if shared unintentionally.
- **Vercel status checks:** On PR #43, all three Vercel checks (`zencoryx-kalshi-api`, `zencoryx-kalshi-demo`, `zencoryx1-kalshi-relay`) failed with `targetUrl: https://vercel.com/vercx?upgradeToPro=build-rate-limit` — confirmed Hobby build rate-limit, not a code error.
- **Scheduled collector (`kalshi-live.yml`):** Workflow resumed and committed `f81136c` (`2026-12-15T04:51Z`), resolving the earlier ~5h gap observed prior to PR #44/#45.
- **Demo API data irregularities (`verified/data.json`, 2026-12-15T04:37Z partial 60-page sweep):** `KXMAXSHARDINGTEST` appears under `category: "Crypto"`; non-standard demo categories include `"harrison-test"` (9), `"Test"` (1), `"undefined"` (1), and duplicate `"Science & Technology"` (1) alongside `"Science and Technology"` (110); demo election markets report `volume_fp` > 500M contracts (demo-only activity, not real money).
- **Branch constraint:** System-fixed branch `arena/db71dd17-zencoryx1` used instead of creating a separate `session-<id>/<task>` branch.
- **Official verification references:** https://docs.kalshi.com/getting_started/api_environments · https://docs.kalshi.com/getting_started/demo_env · https://docs.kalshi.com/getting_started/api_keys · https://docs.kalshi.com/getting_started/quick_start_authenticated_requests · https://docs.kalshi.com/api-reference/orders/create-order-v2 · https://docs.kalshi.com/api-reference/orders/cancel-order-v2

### Strategy Lab, Microstructure & Vercel Deployment Limitations (2026-12-15, session `arena-86e6862d`)
- **Connected apps state:** `vercel` `enabled` (`vercx`, Hobby); `github` `unsupported` (`git`/`gh` CLI used); `supabase`, `linear`, `notion`, `google_docs`, `google_sheets` `disconnected` (prior external IDs remain historical records).
- **Stale Vercel production deploys:** `zencoryx-kalshi-demo` (`dpl_DLk2SwQKWRuwkpkhcSeFebtUWJNi`) and `zencoryx1-kalshi-relay` (`dpl_AfcoqR9LuPnsFgKsreQSLUMyBZc6`) serve commit `49ec60f` (`authConfigured:false` hardcoded) instead of `main`'s F-45-01 env-backed gate; `zencoryx-kalshi-api` (`dpl_7Eb73gqLjDY1uNzTE2qHmhZgo9q5`) errored because `backend/` did not exist at `49ec60f`. Redeploy tracked after PR merge.
- **GitHub Actions cron & secrets:** `kalshi-live.yml` shows 0 `schedule` events emitted by GitHub (relies on push/dispatch + browser 15s polling). `gh secret list` returns HTTP 403 (`Resource not accessible by integration`).
- **Demo microstructure & statistical power (run 19, `2026-12-15T07:10Z`):** `25/41` (61%) of legacy High-ROI alerts are suspect (`23` `illiquid_flicker`, `5` `wide_spread`, `2` `one_sided` of 69 alerts); 12/44 open legacy paper positions carry mirage warnings. Legacy `resolution-hold` has 8/12 open positions in `KXBTCD-26DEC1517` (HHI 0.50). Only 99 pre-existing resolutions exist and lack pre-settlement entry quotes, so Brier score calibration is deferred (no prices inferred). All strategies currently remain underpowered (`N<30` closed trades).
- **Official fee/calibration sources:** https://kalshi.com/docs/kalshi-fee-schedule.pdf · https://kalshi.com/fee-schedule · https://docs.kalshi.com/getting_started/fee_rounding · https://kalshi.com/research/kalshi-research-calibration.pdf
- **Branch constraint:** System-fixed branch `arena/86e6862d-zencoryx1` used instead of creating a separate `session-<id>/<task>` branch.

### Strategy Testing & Demo Forward-Test Limitations (2026-12-15, session `arena/c5c019e5`)
- **Actions secrets blocker (manual review):** `gh secret set` fails with HTTP 403 (`Resource not accessible by integration`) for this session's fine-grained token (repo role is admin, but the token's scopes exclude Actions-secrets write). The forward-test workflow `.github/workflows/kalshi-demo-trading.yml` therefore runs **dry-run** (intents recorded in `data/live/demo-trades.json`, no orders submitted, no account reads) until `KALSHI_DEMO_KEY_ID` / `KALSHI_DEMO_PRIVATE_KEY` are added manually in GitHub → Settings → Secrets → Actions. The workflow switches to live automatically afterwards; its job steps were verified end-to-end locally and on CI in dry-run mode. Source: <https://docs.kalshi.com/getting_started/api_keys>.
- **Sandbox egress:** the build sandbox cannot reach `*.kalshi.co` directly (TLS blocked), so the Strategy Lab replays the **committed** collector dataset (`data/live/engine-state.json`, merged REST + official hourly candlesticks) and live API calls are delegated to GitHub Actions runners (open internet). Source: <https://docs.kalshi.com/getting_started/api_environments>.
- **Statistical power (pre-declared in `data/strategy-lab/HYPOTHESIS.md`):** the dataset is days-long, demo-environment, observation-sparse (~15-min REST snapshots + hourly candles; F-06: no verified second-level endpoint), and heavily multiple-tested (the grid is explicitly exploratory; the Deflated Sharpe row reports the trials correction but the sample is far below the T it needs). **No "profitable" claim is made; none passed the pre-registered gates.** Forward demo fills are the required out-of-sample evidence.
- **H3 data gap:** the execution-quality filter needs book-size fields (`yes_bid_size_fp` etc.) that the snapshot rarely provides; missing fields make the filter stricter, so H3 recorded 0 trades and is **NOT TESTABLE** (not "unprofitable") on current data.
- **Key hygiene (F-01):** the demo Ed25519 key supplied in this session's prompt is used **only** via environment injection (GitHub Actions secrets once available) against the **demo** exchange (mock funds) at the account owner's explicit instruction; it is never committed, logged, or embedded in client code (automated hygiene gate + tests). It has still appeared in chat transcripts, so **rotation after this test cycle remains advised**. Source: <https://docs.kalshi.com/getting_started/api_keys>.
- **Vercel:** connector `enabled` (Hobby). Existing projects and their production drift are owned by parallel sessions; `create_deployment` attempts are currently rejected with `429 api-deployments-flood` (Hobby quota), so this session recorded status only and did not retry in a loop. Sources: <https://vercel.com/docs/deployments>, <https://vercel.com/vercx?upgradeToPro=build-rate-limit>.
- **Parallel-scope collision (resolved):** `docs/kalshi-live/strategy-lab.html` was simultaneously claimed by session `arena-86e6862d` (merged first via PR #77). This session renamed its page to `docs/kalshi-live/strategy-testing.html`, cross-linked both labs, and preserved both works in the merge (log: `REVIEW_LOG.md` R-26).
- **Branch constraint:** System-fixed branch `arena/c5c019e5-zencoryx1` used instead of per-task `session-<id>/<task>` branches; integration happens via PR to `main` from this branch.
- **Official verification references:** <https://docs.kalshi.com/getting_started/quick_start_authenticated_requests> · <https://docs.kalshi.com/api-reference/orders/create-order-v2> · <https://docs.kalshi.com/api-reference/orders/get-orders> · <https://docs.kalshi.com/api-reference/portfolio/get-balance> · <https://docs.kalshi.com/api-reference/portfolio/get-positions> · <https://docs.kalshi.com/api-reference/market/get-market-candlesticks> · <https://docs.kalshi.com/getting_started/fee_rounding> · <https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551>

- **Live demo-account read depends on the relay host (F-33).** `zencoryx-kalshi-demo` answers HTTP 503 `DEPLOYMENT_PAUSED` (F-45-01 mitigation + Hobby 402 quota), so the browser reads the account through `zencoryx1-kalshi-relay.vercel.app/api/account/summary` instead. The pre-merge probe confirmed relay is publicly reachable (HTTP 200, no SSO) but had not yet built this route; if relay's auto-deploy from `main` ever stops, the Demo account page falls back to the committed snapshot and shows the endpoint's verbatim error. No Vercel setting was changed by this session (deploy/pause ownership: F-21 / sessions `f64126a0`, `364b271b`).
- **Public account projection is a reviewed judgment call (F-32).** The summary route deliberately serves balance/positions/order statuses without identifiers; it is narrower than the F-45-01 raw proxies but still public. Raw signed routes remain desk-gated (403/401), orders require desk token + `KALSHI_ALLOW_DEMO_ORDERS`/`ALLOW_DEMO_TRADES` with 1–10 contract / 0.01–0.99 price bounds, and no upstream payload is relayed on error. Offline proof: `tests/desk-account-summary.test.mjs` (6/6).
- **Automated demo order placement is not run by this session.** Execution was claimed first by session `6c13b7ea` (PR #105: `api/demo-exec.js`, desk-token-gated, journal `data/demo-trades/journal.json` — empty at merge), and the 30-minute `kalshi-demo-trading.yml` loop stays dry-run because GitHub Actions secrets are unwritable (HTTP 403 for every session token). This session added the authenticated **read** path only; enabling live orders remains the owner action recorded in F-33 (add `KALSHI_DEMO_KEY_ID` + `KALSHI_DEMO_PRIVATE_KEY` Actions secrets) — one manual step, after which the existing loop automates itself.
- **Connected-suite status (2026-12-15, this session):** `vercel` = enabled (read + probe via connector/Actions; **no** env/deploy writes made — none were needed once relay carried the env); GitHub = `unsupported` connector, `git`/`gh` CLI used; `supabase`, `linear`, `notion`, `google_docs`, `google_sheets` = disconnected → their sync/limitations rows remain manual-review items (F-10, F-19, F-30/F-31).

## Connected-suite refresh & strategy re-test addendum — session `98f46c26` (2026-12-15, 18:4x UTC)

- **Connector state changed since the addendum above:** measured this session via `list_connector_tools` — `supabase`, `linear`, `notion`, `google_docs`, `google_sheets` are now **enabled** (they were `disconnected` for every earlier session), `vercel` remains enabled, GitHub stays `unsupported` (`git`/`gh` CLI used). Full per-tool limitations, including what each connector does *not* do (no two-way sync, redacted secret values, SSO-protected previews, private share links), are published at [`docs/session-98f46c26/limitations.html`](https://itchywonton558-del.github.io/Zencoryx1/docs/session-98f46c26/limitations.html) for manual review.
- **Writes actually performed (all verified by the connector's own response):** Supabase table `session_98f46c26_evidence` (RLS on, 8 rows, all `verified`); Linear issues [X24-27](https://linear.app/x2412/issue/X24-27) (exposed-key rotation, Urgent), [X24-28](https://linear.app/x2412/issue/X24-28) (Actions secrets → demo trading, High), [X24-29](https://linear.app/x2412/issue/X24-29) (Vercel quota/unpause, Medium); Notion page `Kalshi Demo — Session 98f46c26 Report`; [Google Doc executive summary](https://docs.google.com/document/d/1cgrdp5emg-EG0NDjW81iOVxT_TSBWMlMpfBUlolgGI8/edit); [Google Sheet verification & trade log](https://docs.google.com/spreadsheets/d/1FE8wPbl34JcrQ_YSIoRr-VxdA_Jff-5eALuy94t_Vq0/edit). All are **one-way snapshots** — none auto-sync with the repo (system of record remains the repo + `COORDINATION.md`).
- **Vercel: zero setting changes** (read-only verification: team `vercx` Hobby; `zencoryx1-kalshi-relay` production READY/PROMOTED on `main` @ `1c23443`). Deploy-quota (402) and the paused `zencoryx-kalshi-demo` (503) remain owner decisions — tracked as Linear X24-29; prior F-21/F-45-01 ownership unchanged.
- **Sandbox egress:** `*.kalshi.co` is not reachable from this sandbox (measured: curl → no connection), so this session made **no direct Kalshi REST calls**; all market numbers come from the collector's committed snapshot (`data/live/*.json`). No value was inferred from the gap.
- **Strategy re-test (fresh dataset, 2026-12-15T18:38Z):** H1 −$27.86 (20 closed), H2 −$93.45 (31), H3 0 trades → NOT TESTABLE, new **H4** liquidity-guarded fade −$27.48 (19) — pre-registered in `docs/session-98f46c26/H4-preregistration.md` (commit `5bc420a`, *before* the first run) and **adds no value** vs H1 (mean −$1.45 vs −$1.39 per trade). 0/4 positive walk-forward folds for every traded hypothesis; 0 WFO candidates; profitability remains **NOT DEMONSTRATED**. Full battery: [`docs/session-98f46c26/data/retest.json`](https://itchywonton558-del.github.io/Zencoryx1/docs/session-98f46c26/data/retest.json). Owner actions to unblock forward testing stay F-01 (rotate key) and F-33 (Actions secrets), now mirrored in Linear.
- **Gas-topic scope disagreement (F-597-01, session `597ed386`).** Audit of the 2026-12-15T18:22:59Z snapshot flags crude-oil series (`KXWTIMAX`, `KXWTI`, `KXBRENTD`, `KXWTIMIN`) inside the kalshi-live gas top events: `scripts/kalshi/lib.mjs:32` maps WTI/crude/Brent word rules into "gas", whereas the research desk (`scripts/research/`) deliberately excludes them (its tests assert `KXWTIMAX` absent). Until the owner picks one definition, cross-desk gas comparisons are invalid and gas-topic alert history mixes gasoline/diesel with crude. Tracked: Linear X24-26. Source: <https://docs.kalshi.com/api-reference/events/get-events>.
- **Connector mirrors are append-only per session (session `597ed386`).** This session (Linear/Sheets/Docs/Notion/Supabase/Vercel all enabled) appended: Sheets trades log `Trades Log!A3:H13`, Linear update `0d8b48cc` + issues X24-25/X24-26, a Google Docs addendum (`1u6zfX1OnomyNESax75-zTpuSB_2Ng8m2n-rrQuAbnKM`), and a Notion addendum; Supabase/Vercel were read-only verified. The site and collector still read the committed JSON in git, so these mirrors lag unless a future session re-appends — they are records, not live feeds. `gh secret list` remains HTTP 403 here, so writer-token limits (F-01/F-33) are unchanged.
---

## Session 5a3413a9 addendum (2026-12-15)

- **F-34:** Authenticated demo-account portfolio blank (auth not configured; 8 dry-run intents, 0 fills). All P&L is paper-only. Fix: rotate key (F-01), set server env, run `demo-reconcile --live`. Source: https://docs.kalshi.com/api-reference/portfolio/get-balance
- **F-35:** `tests/research-dashboard.test.mjs` #4 fails on clean main (`dashboard did not render`, gas page `#kpiMarkets`). Pre-existing; `npm run check` exits 1 on research suite only. Source: https://github.com/itchywonton558-del/Zencoryx1/blob/main/tests/research-dashboard.test.mjs
- **F-36:** Strategy Lab committed report stale vs live snapshot (1,522 vs 1,680 ticks); H1 sign flips on re-run. Verdict unchanged. Source: https://github.com/itchywonton558-del/Zencoryx1/blob/main/data/strategy-lab/report.json
- **F-37:** Vercel `zencoryx-kalshi-demo` project paused (deployments BLOCKED); Hobby quota F-21/F-33 persists. GitHub Pages unaffected. Source: https://vercel.com/docs

## Session `5f99f85b` limitations & connector audit (2026-12-15)

### Connected-tools state observed in this session (validation only)
| Connector | Result | Limitation / note |
|---|---|---|
| GitHub | connector lookup `unsupported`; `git`/`gh` CLI working | Use CLI for repo, PR and Actions operations |
| Vercel | validate_credential success | Deployment checks not re-run here |
| Supabase | list_projects success; `zencoryx-kalshi-demo` ACTIVE_HEALTHY (us-east-1) | No tables written; no data mirror |
| Notion | validate_credential success | No page written this session (manual review) |
| Linear | validate_credential success (authenticated) | No issue created this session (manual review) |
| Google Sheets | validate_credential success | No sheet written this session (manual review) |
| Google Docs | validate_credential success | No document written this session (manual review) |
| Google Drive | validate_credential success | No file written this session |
| Google Slides | validate_credential success | Not used |

### Runtime & data limitations (2026-12-15, session `5f99f85b`)
- Kalshi demo REST hosts (`external-api.demo.kalshi.co`, `demo-api.kalshi.co`) return HTTP 000 from the build sandbox. Live data is read only inside GitHub Actions.
- Collector `kalshi-live.yml` cron has produced zero scheduled runs; data refreshes only on push to `main` or manual dispatch. Last refresh before this session was 2026-12-15T08:51:22Z.
- Demo account is in dry-run (`auth.configured: false`, balance null, no fills) until the `KALSHI_DEMO_*` Actions secrets are set by the owner.
- Robustness sample is n = 9 closed paper trades, below the 30-trade minimum; verdict `insufficient-sample`.
- One research-dashboard test relied on an empty-paper-table assumption and failed on the refreshed snapshot. `main` (efaa3d51) fixed it deterministically; this session made no test change.
- The exposed demo private key rotation is still pending (flag F-01). No key material was written to any tracked file, log, or URL in this session.

### Safety limitations recorded for the demo forward-test runner (2026-12-15, session `dc730210`)

- Execution is opt-in and blocked by default: `kalshi-demo-trading.yml` runs only on manual dispatch, `place_orders` defaults to `false`, and both the workflow (repo variables `KALSHI_DEMO_KEY_ROTATED`, `KALSHI_DEMO_EXECUTION`) and the script (`--place` **and** `KALSHI_ALLOW_DEMO_ORDERS=1`) must opt in. No order was placed by this session.
- The hardened runner rejects saved alerts and stale quotes by design: against the committed collector snapshot, all 166 alerts were blocked (`quote-stale` / `orderbook-missing`) because order books older than 120 s cannot be traded. A live submission therefore requires a collector run inside the freshness window plus a human-dispatched workflow.
- Account-state reads are fail-closed: if Get Balance, Get Positions or Get Orders fails or pagination is incomplete, no order is sent and the run is downgraded to read-only. Official references: https://docs.kalshi.com/api-reference/portfolio/get-positions · https://docs.kalshi.com/api-reference/orders/get-orders
- The committed `data/live/demo-account.json` is still `mode: dry-run` (`balance: null`); the live relay summary read at 18:24Z (cash $2,567.3326; 3 positions; 3 executed + 1 canceled orders) is not yet recorded into that file and those executed orders are **not attributable** to the forward-test ledger (flagged F-DC-3).
- Actions secrets and repository variables cannot be listed with the integration token (HTTP 403); whether `KALSHI_DEMO_EXECUTION`/`KALSHI_DEMO_KEY_ROTATED` are set is a manual owner check.
- Opposing lanes within one run are prevented (one lane per ticker); across runs the netted demo account still mixes strategies, so attribution needs separate paper ledgers or subaccounts (not implemented).
## 2026-12-15 connected-tools re-check — `arena/5a45e647-zencoryx1`

**Method:** validated each enabled connector and used read-only resource discovery; no external app writes, account order requests, or secret-value reads. GitHub was checked through authenticated `gh` CLI because the GitHub connector is unsupported. Vendor links below describe official product/API boundaries; observed connector results establish only this session's read access. This dated record supersedes earlier connector availability statements for the current session only; it does not resolve historical deployment, market-data, or trading claims. Full interaction-by-interaction research is documented at [`docs/kalshi-live/connections.html`](docs/kalshi-live/connections.html).

| Tool | Observed result | Limitation / follow-up | Official source |
|---|---|---|---|
| GitHub / Actions | `gh workflow list` returned 15 active workflows. `gh secret list` returned HTTP 403 `Resource not accessible by integration`; secret presence is unknown. YAML review found multiple scheduled strategy/demo workflows with separate order gates. | High priority: keep actual orders disabled until the exposed demo key is rotated, the secret-list permission issue is resolved, and one serialized execution owner is selected. Track paper results separately from demo fills. No order was submitted by this audit. | [Actions secrets](https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions) · [workflow schedules](https://docs.github.com/en/actions/using-workflows/events-that-trigger-workflows#schedule) |
| Vercel | Credential validation succeeded; project-list query found the Kalshi project family, but the response was truncated. | Production deployment status intentionally left unverified. The broad response contained environment-associated fields; no values were copied into files or requested again. Use narrow metadata-only queries and do not log secrets. | [Vercel environment variables](https://vercel.com/docs/environment-variables) |
| Supabase | Credential validation succeeded; project health reported ACTIVE_HEALTHY; eight migrations and four active Edge Functions were listed, each with `verify_jwt=false`. | Health does not verify route authorization or table policy. Manually review intended public access, CORS, per-route auth and RLS before relying on any proxy. No rows or secret values were read. | [Edge Functions](https://supabase.com/docs/guides/functions) · [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) |
| Linear | Credential validation succeeded; two Kalshi projects and existing X24 issues were returned, with duplicate project associations/mixed states. | Tracking only. Choose a canonical project, reconcile issue status, and use repository/run artifacts as the source of truth. | [Linear API](https://linear.app/developers/graphql) |
| Notion | Credential validation succeeded; search returned two Kalshi pages visible to the integration. Page content was not read. | Search scope is limited to shared resources; page freshness and completeness remain unverified. Documentation mirror only; no live feed/execution sync established. | [Notion API](https://developers.notion.com/reference/intro) |
| Google Docs | Credential validation and one executive-summary text read succeeded. | Dated mirror only; document includes earlier integration assertions. No edits made; reconcile timestamps and statements manually. | [Docs API](https://developers.google.com/workspace/docs/api/reference/rest) |
| Google Sheets | Credential validation succeeded; four matching workbooks found. Latest workbook metadata listed SimTrades, Alerts, Resolutions, and a dated Export tab; cell values were not read. A second trades/strategies workbook exists. | Duplicate workbooks may diverge. Canonical workbook, row-level values, refresh automation, and result correctness remain unverified. | [Sheets API](https://developers.google.com/workspace/sheets/api/reference/rest) |
| Google Drive | Credential validation succeeded; search returned nine Kalshi-named files. | Name search is not proof of complete inventory or sharing permissions; filenames do not verify contents. No permission or file-content audit performed. | [Drive API](https://developers.google.com/workspace/drive/api/guides/about-sdk) |
| Google Slides | Credential validation succeeded; Drive search found two Kalshi-named presentation files. No presentation body was read. | Content and freshness unverified; presentation tool is not a live data feed or execution path. | [Slides API](https://developers.google.com/workspace/slides/api/reference/rest) |

### Execution conflict / security flag

The `gh` workflow inventory showed multiple active collectors, portfolio syncers, paper labs, and strategy runners. YAML inspection confirmed that the 30-minute `Kalshi demo forward-test trader` has an order-capable path, and a separate 15-minute/collector-triggered strategy runner has an order-capable path when its settings/secrets permit it. Another 15-minute lab defaults its manual order/account-read inputs to false, while a six-hour lab defaults to paper mode. This is a **configuration-level overlap risk**, not evidence that duplicate orders were actually sent: the required Actions secrets could not be listed (HTTP 403), and run history alone does not establish fills. Keep promotion/order execution gated until an owner verifies the rotated key, removes duplicate submitters or defines shared idempotency/portfolio locks, and reconciles actual fills against one append-only ledger.

**Scope:** This is a connector/resource audit, not a fresh line-by-line re-verification of every historical market row, every external document, or every deployed endpoint. Unread content and unverified values remain blank/flagged rather than inferred. The key pasted into chat remains an owner rotation action; this session did not use it.
## Cross-app suite verification & limitations (2026-12-15, session `arena/e0812464`)

Supersedes the stale 2026-12-15 "connectors disconnected" rows above for the apps listed as VALID here; earlier session notes preserved as history.

| Area | 2026-12-15 outcome | Limitation / manual review |
|---|---|---|
| Supabase | `execute_query` read-only OK (project `feaxzaenefobyfiuyyur`, ACTIVE_HEALTHY, Postgres 17.12): 49 public tables, all RLS-enabled, `pg_policies`=8 (legacy tables only); 4 edge functions ACTIVE (`desk-api` v16, `kalshi-public-proxy` v7, `engine` v18, `kalshi` v11). `/functions/v1/kalshi/health` 18:24:43Z: `ok=true`, `demoOrdersEnabled=false`, demo+prod `exchange_status` 200 (demo signed), `privateRoutes=demo only`. | Private routes NOT probed — F-45-01 stays unverified. `kalshi_*` intentionally policy-less; 8 legacy public-read policies (`alerts`, `markets`, `topics`, `trades`, `price_ticks`, `strategies`, `portfolio_snapshots`, `a9_source_register_public_read`) flagged for owner review. |
| Vercel | `list_projects`/`get_*` read-only OK (team `vercx`, Hobby). Relay `zencoryx1-kalshi-relay` production READY from `main` @`1c23443`. | `zencoryx-kalshi-demo` remains PAUSED (F-45-01 mitigation — not changed). `zencoryx-kalshi-api` prod ERROR (pre-existing). `vercel` pagination output ~100 KB — do not bulk-parse. **Zero settings changed; no deployment attempted** (historical 429 `api-deployments-flood` / 402 `api-deployments-young-hobby-team-24h`). |
| Linear | `get_issues`/`get_documents`/`create_document` OK (team X24; auth Colby M). Dashboard project `81602790…` onTrack; exercised projects X24-* listed (X24-2, X24-5..X24-12, X24-14, X24-3/X24-4/X24-13/X24-17). Document `fe5ea69f-a3c8-48b3-82a0-136f389a21d7` created; first `create_document` attempt reported partial failure yet no doc existed, retry succeeded — exactly one document resulted. | No new issues created (open flags already tracked: F-01 key rotation = X24-2; metrics X24-14; demo-order dry-run stays F-33/R-25). X24-16 not observed. |
| Notion | `append_block_children` OK (page `436f5ba3-…`, 7 blocks, 2026-12-15T18:26Z). | Appended addendum only; no property/database schema edits. |
| Google Docs | `append_text` OK (doc `1PxJQVc5HxjmCRTS1ZQlCEIeQQVHXYhHaHTUl9GcqzXI`). | Executive Summary addendum; no content deleted. |
| Google Sheets | `add_sheet` + `update_values` OK (sheet `1kIqoPhUSoAeVDbPJT9j5pikEVqIZ3N8l0v_T6i1FZ1E`, tab "2026-12-15 Export" `820402632`, 248 cells). | Connector rejects non-string cell values; ranges must cover every written column. Register sheet `1JAAD-L6xcT95jYWuhbNqym8oftUR2yqoakd6cL9EbCw` read-only, not edited. |
| Google Drive | `create_file` (folder `1eP-joIUeW5jGndBnzfkRQGANHJOgG14h`) + `upload_file` (`1HCcVDQZOLOrze--p1Vd3oFVlYmK9BW5_`) OK. | `search_files` with `include_all_drives:true` → 400 (do not re-add). No deletions, no permission/sharing changes. |
| Google Slides | Credentials VALID (re-validated 2026-12-15 post-merge). Connector has no list-presentations tool; only create/read by ID. | **No deck created** — no artifact requested; avoids clutter. |
| GitHub | `list_connector_tools("github")` → `unsupported` | `git`/`gh` CLI only. `gh secret set` → 403 (R-25): 30-min demo-trading loop stays dry-run; Actions secrets not writable. GitHub Pages build type not editable via connector. |
| Data honesty | `data/live/*.json` regenerated 2026-12-15T08:51:22Z from demo public REST. | No strategy profitable (swing-reversion +2.50, model-high-roi +11.30, momentum −9.80, resolution-hold 0.00; portfolio −0.14%). Model ROI ≠ validated edge. Prices are DEMO, not real markets; not financial advice. |
## Addendum — connector-suite limitations after full enablement (2026-12-15, session `e312263b`)

With all eight apps now enabled, the previously "disconnected" limitations are superseded as follows; the table below is the current per-connector limitation register for manual review.

| Connector | Current state | Limitation for manual review | Flag |
|---|---|---|---|
| `vercel` | enabled, **read-only this session** | Relay production READY at `1c23443` but git-provider auto-deploy is **disabled** on the project; Hobby deploy quotas (402/429) remain owned by prior sessions (F-21 / `f64126a0`). This session changed no Vercel settings — unpause/redeploy is an owner decision (F-45-01). | F-E312-04 |
| `supabase` | enabled but **degraded** | `list_projects` → HTTP 502 from api.supabase.com at 18:28Z; `validate_credential` and `list_organizations` succeed, so auth is fine and the outage is provider-side on the projects endpoint. Project/DB inventory left **blank** — not inferred. Exact failing call not repeated (connector instruction). | F-E312-01 |
| `linear` | enabled, writes verified | Issue X24-30 created in team X24. No limitation observed. | — |
| `notion` | enabled, writes verified | Audit page created at workspace level; `public_url: null` → openable only inside the connected account's Notion app. Share settings untouched. | F-E312-03 |
| `google_docs` / `google_sheets` | enabled, writes verified | Doc appended (1 call) and Sheet 3 tabs / 130 cells written. No limitation observed. | — |
| `google_slides` / `google_drive` | enabled, **listing only** | Full toolsets present but not exercised — no write-coverage claim is made for these two. | F-E312-05 |
| `github` | unsupported connector | All GitHub work via authenticated `git`/`gh` CLI (Arena does not offer the connector). | F-E312-02 |

Prior sessions' disconnected-connector rows (F-10 Supabase desk-api, F-19, F-30/F-31) are superseded by this table for connector *availability*; their server-side gate behavior is unchanged. Session detail + maintained log: `docs/session-e312263b/connectors.html`.
---

## Connected-suite addendum (session c7588391, 2026-12-15)

Re-validated the full connected-tools suite with live connector calls (supersedes the "disconnected" rows from earlier sessions). Machine-readable inventory: `data/connections/snapshot.json`; rendered matrix: `docs/connections.html`.

- **All 9 connectors opened this session:** `github` (via `git`/`gh` CLI — connector unsupported), `vercel`, `supabase`, `linear`, `notion`, `google_docs`, `google_sheets`, `google_drive`, `google_slides` = enabled. Every artifact row below was read back, not assumed.
- **Supabase write evidence (only suite write besides a Linear comment):** created `public.arena_c7588391_connections` in project `zencoryx-kalshi-demo` (ref `feaxzaenefobyfiuyyur`, ACTIVE_HEALTHY) via `create_migration`; RLS enabled with zero policies (fail-closed, service-role only); 9 connector rows inserted and confirmed with SELECT. `create_migration` returned `version=null` but the table/index/RLS were verified present afterwards. Not yet wired to any dashboard read path. Source: https://supabase.com/docs/guides/database/postgres/row-level-security
- **Vercel read-only inventory (zero writes):** team `vercx` (Hobby) holds 5 projects — `zencoryx1-kalshi-relay` (prod READY), `zencoryx-kalshi-api` (prod READY), `zencoryx-kalshi-demo` (prod READY), `zencoryx-demo-exec` (no deployments yet), `server` (prod **ERROR** build on `main`). All have `gitProviderOptions.createDeployments=disabled`. Sensitive env values came back redacted; only the plain base URL was visible. Owner actions: fix/park `server` (ERROR), deploy-quota decision (X24-29). Source: https://vercel.com/docs/deployments
- **No duplicate mirrors created on purpose:** Notion already has the Executive Summary + parent + 2 session-audit pages; Google Docs has the session report; Google Sheets already holds 6 Zencoryx workbooks (including e312263b's Verification & Connector Audit); Linear already tracks every open flag as X24-18..30. This session's only external writes: the Supabase table above and one factual comment on **X24-24** (F-35 no longer reproduces after PR #117 — evidence: `33f7983`, 4/4 tests green locally).
- **Google Slides = enabled but untested** (no Slides call made; the brief requires Docs/Sheets only). Treat as unverified until smoke-tested.
- **Google Drive:** all Zencoryx artifacts share parent folder `0AJNsyVvIfK95Uk9PVA` (observed as sheet parent); permissions untouched (private to the owning account).
- **Notion sharing:** pages report `public_url: null` — internal-integration visibility only, not web-published. Source: https://developers.notion.com
- **Carried owner actions unchanged:** F-01 key rotation (X24-25/27), F-33 Actions secrets 403 (X24-28), Vercel Hobby quota (X24-29), F-34 demo-account auth (X24-23). Flagged items are non-blocking per repo policy.


### Live-desk persistence limitations (2026-12-15, session `81426333`)

- The Supabase z7 live pipeline depends on the published Actions artifacts `docs/terminal/data/live-markets.json` and `live-contracts.json` being fresh (≤2 h, enforced by `validateActionsSnapshot`); if the collector does not run, discovery rejects the stale snapshot rather than serving it.
- Discovery failed silently in practice from deployment until 18:35Z because a schema drift (missing `z7_events.market_count`) surfaced only in `z7_jobs.last_error`. No alerting on job failure exists; the `desk-api/health` endpoint does not report `last_success_at`. Manual review suggested.
- `z7_sim_trades`, `z7_demo_orders` and `z7_backtests` were still 0 rows at 18:40Z; paper-trade and demo-order behaviour on live swings has not been observed yet (demo order execution is disabled: `DESK_DEMO_TRADING_ENABLED=false`).
- The rebuilt edge bundle (`eventRow` now emits `market_count`) is committed but the live fix was achieved by the additive migration alone; the next function deploy by the owner/another session will pick up the code change.
- Kalshi demo REST hosts are unreachable from the build sandbox (HTTP 000); all live Supabase reads used the Supabase connector, and Kalshi endpoint links are provided for manual verification.
- The disclosed demo Ed25519 key still requires rotation by the account owner (F-01). No key material was used, copied or written by this session.

## Addendum — Session `6820540e` (2026-12-15): what the Supabase edge closure does and does not establish

- **Fail-closed, not feature-complete.** After deploying the gate, signed demo-account routes on Supabase return `403 private_routes_locked` because no `DESK_ACCESS_TOKEN` function secret exists. The authenticated 200-path (portfolio summary via edge, snapshot account block, order submit through the edge) was therefore **not** exercised in this session; only the fail-closed path was probed.
- **Connector secret values are hashes.** `list_secrets` returns secret values as SHA-256 hashes; names and update timestamps were observed, values were never readable and were not modified. One hash equals sha256("false") — i.e. `DESK_DEMO_TRADING_ENABLED` was set to `false` by a concurrent session at 18:33:41Z (recorded, not reverted).
- **No Kalshi credential used, no order placed by this session.** The live account reads shown on [docs/session-6820540e/index.html](docs/session-6820540e/index.html) came from the official demo API responses the edge functions returned during the pre-closure probes and from the relay's sanitized `/api/account/summary`; the build sandbox has no `*.kalshi.co` egress.
- **Engine retirement is a stub, not a delete.** The orphan `engine` function now answers HTTP 410 with no upstream call; its tables (`engine_run`, `tracked_event`, `tracked_market`, `sim_trade`, `alert`, `demo_order`) and rows were left untouched. Whether to drop those legacy tables is an owner decision.
- **Schema drift is open.** Two migrations applied in the live DB (`z7_events_market_count`, `arena_c7588391_connections_log`) have no matching SQL file in `supabase/migrations/` on main; a clean deploy from the repository would not reproduce the live schema.
- **Pre-existing doc defect observed on main:** `LIMITATIONS.md` on main `8154490` contains two stray `=======` lines left by a prior merge (lines 280, 297). Preserved verbatim by this append-only session and logged in `COORDINATION.md`; not fixed here.
- **Mark-to-mid P&L is an inference.** The unrealized figures on the session page are labelled as an inference (the mid-mark sum coincidentally equals the reported portfolio value); Kalshi does not document a marking method in the references fetched.
- **Official-source links used:** [Kalshi API environments](https://docs.kalshi.com/getting_started/api_environments) · [Authenticated request signing](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) · [Get Balance](https://docs.kalshi.com/api-reference/portfolio/get-balance) · [Get Positions](https://docs.kalshi.com/api-reference/portfolio/get-positions) · [Get Orders](https://docs.kalshi.com/api-reference/orders/get-orders) · [Create Order V2](https://docs.kalshi.com/api-reference/orders/create-order-v2) · [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Supabase Functions secrets](https://supabase.com/docs/guides/functions/secrets) · [Supabase Cron](https://supabase.com/docs/guides/cron) · [GitHub Actions secrets](https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions).

### Live z7 pipeline limitations (2026-12-15, session `b9015610`)

- PostgREST's schema cache stayed stale ~19 h after the `z7_events.market_count` migration; a manual `NOTIFY pgrst, 'reload schema'` was required (F-B901-01). No alert exists on `z7_jobs.last_error`, so silent pipeline failures go unnoticed.
- The live `quotes` collector failed for ~15 minutes (18:39:49–18:54:36Z) with PostgREST `PGRST102` because a bulk `z7_swing_state` upsert mixed row key sets. Fixed in PR #153 and deployed via the `desk-api` launcher v21; the regression test covers the mixed insert+update batch.
- No paper trade or demo order has been opened by the z7 pipeline yet (`z7_sim_trades` 0, `z7_demo_orders` 0): the only detected swing hit a 0/1 quote book with no executable entry. Demo execution remains disabled (`DESK_DEMO_TRADING_ENABLED=false`).
- The deployed Edge Function body is a launcher that imports `bundle.js` from a pinned GitHub commit; a new merge does not change the live function until the launcher is updated (done here to `0ef6564`).
- `EXECUTIVE_SUMMARY.md` on `main` carried literal merge-conflict markers from PR #138 until this session removed them (F-B901-02).
- The sandbox cannot reach `*.kalshi.co`; all live Supabase/Kalshi facts above were read through the Supabase connector (read-only SQL) or public endpoint probes, and the one Kalshi trade check used the public trades endpoint via the page fetcher. The exposed demo Ed25519 key still requires owner rotation (F-01); no key material was used, copied or written by this session.

## Addendum — session `35d14f7a` integration audit (2026-12-15 UTC)

- **Read-only session.** No Vercel deployment/env/setting, Supabase DDL/DML/secret/edge function, Linear, Notion, Sheets or Drive write was made by this session; edge-function redeploys observed at 18:38–18:42Z belong to other sessions (`6820540e`, `1bd3b3e6`).
- **Sandbox egress remains blocked** to `*.kalshi.co` and `*.supabase.co` (TLS error, curl code 000); live HTTP evidence came from connector tool responses and public page fetches, not from sandbox `curl`.
- **Secret values are unreadable** through the connector (hashed names only). Values were inferred only for short public constants by SHA-256 match (`0`, `false`, the demo base URL); no secret is guessed or published.
- **Partial connector coverage in this audit:** Google Docs and Google Slides document bodies were not read (Drive listing only); cells of 4 of 8 spreadsheets were not read; Linear issue listing was one page; Supabase queries were `SELECT`-only on a subset of tables.
- **Stale committed account snapshot:** `data/demo-account/summary.json` (07:31Z, 1 position) disagrees with the live demo account (3 positions, 4 orders) observed at 18:24–18:33Z; this session did not overwrite collector-owned data.
- **Open pipeline defect reported, not fixed:** `z7_jobs` row `quotes` shows `last_error = Supabase POST z7_swing_state failed: All object keys must match`.
- **Edge functions load code from `raw.githubusercontent.com` at pinned commits** (`kalshi` v14 → `a1a29194…`; `desk-api` v19 → `8479560…`); removing those paths from history would break the functions with 503 bootstrap errors.

## 2026-12-15 session `fc965e31` — actual demo-account tracker & read-only gate verification limitations

- **DEMO only:** every value is Kalshi demo (mock funds) from public reads; not real markets and not financial advice. No signed request, no order, no external write was made.
- **Observation-based valuation series:** the tracker holds 5 reads over ~28 minutes (18:24Z–18:52Z). It is a sample, not a continuous mark-to-market history; ongoing capture is the collector/relay's job. `portfolio_value_dollars` mark basis is undocumented in the public schema and was not resolved (pairings matched different simple marks) — left blank/unverified and flagged (F-FC-03).
- **Reader limitations:** the page-fetch reader caches repeated identical URLs (every fresh read used a unique cache-buster) and does not render non-2xx bodies, so a "Failed to fetch page" result is recorded as *closed to the unauthenticated reader* rather than a numeric HTTP status (F-FC-04, F-FC-05). Sandbox `curl` to Kalshi/Vercel/Supabase hosts returns HTTP 000, so in CI the probes run on a GitHub runner instead.
- **Supabase identifiers:** secret values from the Supabase connector were returned hashed and were never decrypted or copied; only secret names were recorded. The connector's edge-function bodies were read to determine bundle refs (public repo content at a main commit).
- **Open items (owner action, non-blocking):** F-01 demo key rotation; F-FC-02 `DESK_ACCESS_TOKEN` absent from Supabase function secrets (gate fails closed); F-FC-06 relay order routes armed for token holders; F-7A-05 KXBTCY fee contradiction; F-FC-09 no closed demo trades so no strategy inference is possible.

## 2026-12-15 Session `5bd3d9b0` — Microstructure, Statistical Power & Connected-Suite Limitations

- **Statistical sample & cluster independence (`F-41`):** Closed sample counts across all 8 tested strategies (`N = 0..5`, `N_clusters = 0..3`) remain below the `N >= 30` / `N_clusters >= 15` / `DSR >= 0.95` promotion threshold; all positive replay figures (`C2` `+$11.72`, `S3` `+$10.81`) are explicitly flagged `UNDERPOWERED_POSITIVE_NO_CLAIM`.
- **Kalshi Demo vs Production PDF fee divergence (`F-40`):** Live Kalshi Demo charged exact `M=1` taker fee `$0.0674` on `KXBTCY-27JAN0100-B42500` (`5 @ $0.26`) despite `KXBTCY` appearing `0/0` fee-exempt in the July 7, 2026 PDF, while charging `$0.0000` on resting maker fills (`B32500`, `B37500`). Both schedules are modeled side-by-side in `scripts/session-5bd3d9b0/run-desk-lab.mjs`.
- **Sub-penny tick structures & early-closed sub-strikes (`F-39`):** Elections (`KXPRESNOMD-28-KH`) uses `deci_cent` (`$0.0010`) steps and Golf (`KXPGATOUR-MAST27-SSCH`) uses `tapered_deci_cent`, while multi-strike energy events (`KXWTIMAX-26DEC31`) contain early-closed sub-strikes (`T85` closed `2026-03-09`) alongside active strikes.
- **Connected-tool boundaries:** Arena `github` connector is `unsupported` (`git`/`gh` CLI used); Vercel Hobby team enforces a 100-deploy/24h rolling burst cap; Notion, Linear (`X24-33`), and Google Docs/Sheets/Slides (`1URA59G...`, `1Fg_YQu...`, `1Ya_o9s...`) store synchronized point-in-time mirrors rather than live sub-second orderbook streams; `F-01` Demo key rotation remains an owner action in Kalshi Account & Security.


## 2026-12-18 Session `79dbc82d` — GitHub-only demo-data boundaries

- **F-79-1 — No Kalshi network access:** outbound sandbox hosts are limited to GitHub, npm and PyPI; requests to `external-api.demo.kalshi.co` and `docs.kalshi.com` returned HTTP 000. This session did not fetch or line-by-line verify current official documentation or live market/account data. All quantitative results use committed snapshot `docs/strategy-lab/data/history-dataset.json`. Official review links: [Kalshi demo environment](https://docs.kalshi.com/getting_started/demo_env), [API environments](https://docs.kalshi.com/getting_started/api_environments), [market candlesticks](https://docs.kalshi.com/api-reference/market/get-market-candlesticks).
- **F-79-2 — Credential exposed in request:** pasted demo private key material is treated as compromised. It was neither copied to repository files nor used. Owner should revoke/rotate it in Kalshi before authenticated use. Official [authenticated-request guide](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests).
- **F-79-3 — No verified account performance or orders:** session 79's 125-trade ledger is historical simulation only. No order submission, account read, fill, balance, or reconciliation is asserted. The scheduled GitHub Actions loop replays committed evidence every 30 minutes; it is not a 24/7 connected exchange bot.
- **F-79-4 — Other integrations intentionally not used:** the user restricted work to GitHub. Vercel, Supabase, Linear, Notion, Google Docs and Sheets were not read or modified in this session. The Pages site and Actions workflow provide static reporting and snapshot replay; they cannot supply live third-party streams or connected-app synchronization.
- **F-79-5 — Backtests rejected:** H-79-1 (n=54, net −$14.7217) and H-79-2 (n=71, net −$3.5879) were both rejected after modeled fees. Hourly snapshot asks/closes are not verified executable fills; no profitability claim is made. Official fee schedule: [Kalshi Fee Schedule](https://kalshi.com/docs/kalshi-fee-schedule.pdf).
- **F-79-6 — News causality not established:** chart context links are search leads only; no source was verified as a cause of any market move. They are labeled as unverified context on the published chart page.

## Addendum — session d20b602f (2026-12-18) — connected tools & platform, maintained log

- **Connector state change (needs manual review):** `list_connector_tools` on 2026-12-18 reports `vercel` **enabled**; `supabase`, `linear`, `notion`, `google_docs`, `google_sheets` **disconnected** — versus 2026-12-15 records where all were enabled. This session followed the "use only github" instruction: no external writes, Vercel unused beyond state check. Prior cross-app records (Linear X24-*, Notion/Google/Supabase evidence rows from sessions 1d5c25be/e312263b) are now stale mirrors; reconnect or accept GitHub-only mode.
- **Sandbox egress:** Kalshi hosts remain unreachable from agent sandboxes (allowlist: github/npm/pypi only; probe fails `SSL_ERROR_SYSCALL`). All collection/trading automation therefore runs in GitHub Actions; session analysis is offline over committed evidence. No authenticated Kalshi call was made this session; the demo key pasted in the original prompt is treated as exposed (F-01 rotation advisory open; secrets read-back is 403 for the integration token).
- **Publish race (diagnosed, owner notified):** scheduled workflow `session-79dbc82d.yml` run 50247163046 failed at "Publish refreshed evidence to main" — plain `git pull --rebase` + `git push` races the repo's every-few-minutes `[skip ci]` snapshot commits. Logged to `COORDINATION.md` (D-1) for the owning session per protocol; this session's own workflow (`.github/workflows/session-d20b602f.yml`) publishes through a bounded retry loop with rebase.
- **24/7 semantics:** GitHub Actions cron provides heartbeat-granularity automation (15–30 min), not a persistent tick-level process; crons may queue under load (GitHub docs: schedule events). Any claim of "24/7 bot" in this project should be read at that granularity.
- **Analysis caveats:** results are demo-only replay/paper evidence (demo prices "may not be reflective of those in real markets" — official demo docs); history dataset is a selected subset (379 of 14,761 swept candidates); series fee multipliers default to M=1 where the official schedule extract does not list the series (labelled per row). Full maintained log: <https://itchywonton558-del.github.io/Zencoryx1/docs/session-d20b602f/limitations.html>.


## 2026-12-18 addendum — session b1bf3569 (cross-asset perps bot)

Full list with consequences: [`docs/session-b1bf3569/limitations.html`](docs/session-b1bf3569/limitations.html) (18 items) and [`docs/session-b1bf3569/flagged.html`](docs/session-b1bf3569/flagged.html) (13 items). The ones that change how every number should be read:

- **L-b1bf-1 — Demo only.** Kalshi states demo prices and behaviour may not reflect real markets (<https://docs.kalshi.com/getting_started/demo_env>). Observed: BTC demo funding near +0.75 % per 8 h, ten-fold re-denominations, `KXLINKPERP1` moving more than 20 % from one hour to the next 124 times in 2,070.
- **L-b1bf-2 — No authenticated call.** No demo key in Actions secrets; token gets 403 on the secrets/variables APIs; sandbox cannot reach Kalshi; directive was GitHub only. No demo order, fill, balance, fee tier or funding row exists for this bot.
- **L-b1bf-3 — Assumed costs and conventions.** Taker fee 12 bp per side (example in the API schema text, not a schedule); funding direction (positive rate: longs pay shorts) is not stated in the official pages read; historical depth measured once per market.
- **L-b1bf-4 — Irregular clock.** GitHub runs `schedule` only on the default branch and may delay or drop it (<https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule>). The bot also starts when six other scheduled workflows finish. Missed hours are written to its ledger. A continuous runner loop is off by default (GitHub terms for Actions; owner decision).
- **L-b1bf-5 — Short sample, several rules, one post-hoc data fix.** 108 days, one regime; five rules tested (Holm-adjusted); amendment A1 was written after the first results and both evaluations are published.
- **L-b1bf-6 — Not covered.** Kalshi's Predictions (event-contract) markets on financial or commodity underlyings; margin, leverage and liquidation; passive orders; any production data.
- **L-b1bf-7 — Tools.** Supabase, Linear, Notion, Google Docs and Google Sheets were not connected; Vercel was connected and deliberately not used. The workspace fixes the branch name, so per-task branch naming was not possible.
## Addendum — session `043a4aeb` (2026-12-18): pre-registered lab + 24/7 paper-loop limits

- **Statistical power:** all three verdicts rest on n=27 / 13 / 3. H-Z-3 is INSUFFICIENT_SAMPLE by the pre-registered n<10 rule despite 100 qualifying event groups existing in history; H-Z-2's positive mean (+$0.1840) has p=0.108789 and must not be read as edge; H-Z-1 is REJECTED at every slippage level. No profitability claim is made anywhere in this session's outputs.
- **Offline loop:** CI detects and settles against committed `data/live` snapshots only. Demo WS egress is blocked in the sandbox, so swing detection uses REST snapshot mid references (bounded staleness ≤0.005 or 6h via the material-change gate — negligible vs the 0.10 backtest threshold). Settlements accrue only as the collector commits newer results.
- **Catalyst gap (F-043-02):** H-Z-2's news-confirmation requirement cannot be checked inside an offline snapshot loop; every forward H-Z-2-F trade and decision row carries the deviation flag.
- **Account data (F-043-04 / F-043-07):** account aggregates come from the public sanitized relay (re-verified live 2026-12-18T07:21:54Z), not an official Kalshi statement; position-level rows are intentionally blank until the first live-mode cycle writes `data/session-043a4aeb/actual-account.json`.
- **Execution:** paper/simulated only. Issue #118 / F-B3-3 opt-in gates (dispatch input + repository variables + rotated keys) mean no workflow in this repository can submit a demo order without deliberate human action; this session added no order path.
- **Connected tools:** `github` connector unsupported (git/gh CLI used instead); `supabase`, `linear`, `notion`, `google_docs`, `google_sheets` not connected this session → any claim requiring them is unverified and left for manual review; `vercel` connected read-only.
- **Entry-price guard:** the loop restricts entries to [0.01, 0.99] (sourced from live relay caps + Create Order V2); 3 backtest rows at 0.995/0.997/0.999 were excluded post-hoc-conservatively (all settled YES) — recorded as an amendment in HYPOTHESIS.md (F-043-06).
