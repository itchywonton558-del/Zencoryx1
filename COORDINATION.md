# COORDINATION.md — Shared Task Board

> **Purpose:** Coordinate parallel agent sessions and avoid duplicate work. Claim with session ID + scope, commit/push the claim, and do not edit another owner's files. Rebase before pushes. Unverified items belong on the public Flagged for Review page and do not block merge.

## Sessions
| Session ID | Branch | Scope | Status | Last commit (UTC) |
|---|---|---|---|---|
| `arena-28d1d1c2` | `arena/28d1d1c2-zencoryx1` | Integration; repository files listed below | **in progress** | 2026-12-14 |

## Task board
| # | Task | Status | Owner | Files | Sources / verification | Irregularities |
|---|---|---|---|---|---|---|
| T1 | Repo review, coordination, executive summary | done | arena-28d1d1c2 | `README.md`, `COORDINATION.md`, `EXECUTIVE_SUMMARY.md` | Docs and official Kalshi endpoints in `VERIFICATION.md`; repo reviewed | Private key pasted in prompt; F-01 |
| T2 | Connected-tools audit and limitations | done | arena-28d1d1c2 | `LIMITATIONS.md`, `docs/connections.html` | Validated connections; Vercel/Supabase zero projects; Linear X24; Notion template-only. See limitations file. | GitHub connector unsupported; external mirrors not provisioned |
| T3 | Kalshi API signing and proxy | done (local only) | arena-28d1d1c2 | `server/**`, `.env.example`, `vercel.json` | Official auth/environment docs; throwaway Ed25519 sign/verify passes; `/api/health` passes | Live calls blocked from sandbox; live orders intentionally not executed; credentials not configured; Vercel deployment not verified |
| T4 | Dashboard charts, alerts, orderbook, topics | done (SIMULATED) | arena-28d1d1c2 | `docs/dashboard.html`, `docs/assets/**`, `docs/topics.html` | Local JS syntax and link checks pass; official topic/API link references | Synthetic values are not market observations (F-08); no live socket/data mapping |
| T5 | Simulated trading, strategy and portfolio | done (SIMULATED) | arena-28d1d1c2 | `docs/assets/sim.js`, `server/simulator.js`, `data/**`, portfolio/strategy pages | Simulator source and deterministic CSV export; marked synthetic | Simulated fills/resolutions are not Kalshi activity (F-04/F-08) |
| T6 | Static GitHub Pages site | done (local build) | arena-28d1d1c2 | `docs/**`, `.github/workflows/pages.yml` | Internal link crawl passed; JS syntax passed; Pages deployment pending | Pages setting and deployed status not verified |
| T7 | External mirrors (Linear, Notion, Google, Vercel, Supabase) | needs review | arena-28d1d1c2 | `LIMITATIONS.md`, `supabase/schema.sql` | Connector audit logged in limitations | No projects/docs/sheets were created; apps were empty/default or not provisioned; F-06 |
| T8 | Final integration, PR, merge, deploy verification | done (workflow passed; public root source limitation) | arena-28d1d1c2 | `VERIFICATION.md`, PR, this file | PR #4 merged; Pages workflow run 49416236438 build+deploy passed; local checks passed | GitHub Pages API still reports legacy branch-root source; changing Pages settings returned 403. Public URL TLS fetch blocked from sandbox, so content delivery not independently confirmed |

## External system status
| System | Result / resource |
|---|---|
| GitHub | Repository `itchywonton558-del/Zencoryx1`; Git operations through `git`/`gh` |
| Vercel | Credential validated; zero projects found at audit |
| Supabase | Credential validated; zero projects found at audit; optional schema in `supabase/schema.sql` |
| Linear | Credential validated; team X24 (`5d26d68c-5df6-40f8-98f9-c9831176fc76`) |
| Notion | Credential validated; default template pages only |
| Google Docs/Sheets/Drive | Credentials validated; no mirror resources created |
| Kalshi demo | Endpoints/auth verified from official docs; sandbox connection unavailable; no trades executed |

## Verification and handoff log
- 2026-12-14 — `arena-28d1d1c2` claimed all tasks, one active session.
- 2026-12-14 — Implemented Pages-ready static UI; simulator always labeled SIMULATED. Network reachability cannot flip the LIVE badge.
- 2026-12-14 — `node --check` passed for simulator/app/server; `node server/kalshi.test.js` passed Ed25519 verify and query-string stripping; `/api/health` returned `authConfigured:false`; internal static link crawl passed.
- 2026-12-14 — Synthetic `SIM-*` market names, volumes, prices, probabilities and resolutions flagged F-08; topic links do not validate those synthetic values.
- 2026-12-14 — Review `VERIFICATION.md`, `LIMITATIONS.md`, and `docs/flagged.html` for source links and limitations.

## PR / merge / Pages
- PR #4: https://github.com/itchywonton558-del/Zencoryx1/pull/4
- Merge result: merged 2026-12-14; merge commit `db3cdb286d33019f33df1339c51da45fef984e2a`.
- GitHub Pages workflow run `49416236438`: build and deploy jobs passed. `gh api .../pages` still reports `build_type=legacy`, source `main:/`; attempts to switch to workflow returned HTTP 403 (resource not accessible). Public URL is https://itchywonton558-del.github.io/Zencoryx1/; TLS fetch from sandbox failed, so the visible deployed content was not independently verified. Site files are in `docs/`; the existing Pages root source may not serve `docs/index.html` as the root landing page. Flagged for platform/repo setting follow-up.

## Additional dashboard enhancement — arena/b6f81afe-zencoryx1

| Task | Status | Owner | Files |
|---|---|---|---|
| Add no-fabrication, API-backed optional dashboard and pages | needs review | arena/b6f81afe-zencoryx1 | `index.html`, `app.js`, `style.css`, `pages/`, `server/server.mjs`, `docs/INTEGRATIONS.md`, `docs/SOURCES.md`, `docs/live/`, `README.md` |

- Preserved the main-branch integration from PR #4, including its existing `/docs` static site, simulated-data labels, Pages workflow, and RLS schema. Current Pages API continues to report legacy `main:/`; workflow change previously returned 403, so verify publish path/platform access.
- Added root live-capable view and a copy at `docs/live/index.html` linked from `docs/index.html`; the dashboard copy requires an optional secure backend and currently shows no data until configured.
- Optional proxy signs Ed25519 GET requests server-side and limits proxy paths to market/event endpoints. No orders, portfolio/private endpoints, or trades.
- Verified official Kalshi documentation and links listed in `docs/SOURCES.md`; no upstream API response or current prices queried because host is outside sandbox allowlist. Key disclosed in initial prompt should be revoked/rotated.
- Local checks: JS syntax; 27 HTML documents parse, all local href/src paths resolve; `git diff --check`; service status and static page HTTP 200 checked prior to rebase. Upstream data and published root delivery not verified.
- Limitations: polling (10 seconds) not WebSocket; browser-only alert state and quote baseline; heuristic topic classification; no ROI model, account sync, market resolution or news causal analysis. Supabase schema remains a proposal. Connector tools were available but no app resources were changed.
- PR #5: https://github.com/itchywonton558-del/Zencoryx1/pull/5. Rebased following concurrent main changes; re-check PR mergeability and Pages checks.
