# COORDINATION.md — shared task board

Session ID convention: `session-<id>`. Current integration session: **session-7fdb913a**
(branch `arena/7fdb913a-zencoryx1`, branched from `7428d43` on `main`).

> Branch note: the repo instructions ask each session to use `session-<id>/<task>`, but this
> Arena session is pinned to `arena/7fdb913a-zencoryx1` and must not switch/create branches.
> All work here therefore lands on that branch, then merges to `main` via PR. Logged as FLAGGED-08.

## Tasks

| ID | Task | Status | Owner session | Files touched |
|----|------|--------|---------------|---------------|
| T1 | Coordination board, executive summary, limitations log | done | session-7fdb913a | `COORDINATION.md`, `docs/executive-summary.html`, `docs/limitations.html`, `LIMITATIONS.md` |
| T2 | Supabase schema (markets, ticks, alerts, trades, strategies, resolutions) | done | session-7fdb913a | `supabase/migrations/*`, `docs/schema.html` |
| T3 | Kalshi demo client + server proxy (Ed25519, env-only secrets) | done | session-7fdb913a | `server/*`, `.env.example`, `.gitignore` |
| T4 | GitHub Pages site: landing, live dashboard, 5 topic pages, portfolio, flagged page | done | session-7fdb913a | `docs/*` |
| T5 | External suite: Linear project/issues, Notion page, Google Doc, Google Sheet, Vercel project | done | session-7fdb913a | external systems only (IDs logged below) |
| T6 | Integration: verify line-by-line, link/build check, PR to main, merge, enable Pages | in progress | session-7fdb913a | `docs/*`, `COORDINATION.md` |

Statuses: `unclaimed` · `in progress` · `done` · `needs review` (published on Flagged page, never blocks).

## Claim protocol (from repo instructions)
1. Write session ID + file scope above, commit + push immediately.
2. Never edit files claimed by another live session; request changes here instead.
3. `git pull --rebase` before every push; small frequent commits.
4. Stale claim (>60 min, no commits) may be taken over with a handoff note below.
5. On finish: record sources, verification performed, irregularities; mark `done`.
6. Shared outputs (data tables, site index/nav) changed only by the final integration session (T6).

## Handoff / conflict log
- 2026-12-14 · session-7fdb913a claimed T1 (this file) — first commit on branch. No other sessions seen; repo was a single README at claim time.

## Connected-tool inventory (verified this session)
| Tool | Connected? | Evidence this session | Existing project found |
|------|-----------|------------------------|------------------------|
| GitHub (git/gh CLI) | yes | `gh auth status`: logged in as `itchywonton558-del`; remote `itchywonton558-del/Zencoryx1` | repo exists, 1 initial commit |
| GitHub (connector) | **no — unsupported slug** | `list_connector_tools(github)` → `unsupported` | workaround: git/gh CLI (see LIMITATIONS) |
| Vercel | yes | authenticated user `itchywonton558-6749`, defaultTeamId `team_1PO690pd8KUEuhobrcjm5wTG` | to be listed/created (T5) |
| Supabase | yes | project `zencoryx-kalshi-demo` ref `feaxzaenefobyfiuyyur`, `ACTIVE_HEALTHY`, 0 migrations | yes — empty schema, use it |
| Linear | yes | team `X24` (`5d26d68c-5df6-40f8-98f9-c9831176fc76`) | no Zencoryx project yet |
| Notion | yes | bot `Merge`, workspace "Colby M's Space" | no Zencoryx page yet |
| Google Docs | yes | `validate_credential` success | create exec-summary doc (T5) |
| Google Sheets | yes | `validate_credential` success; 0 spreadsheets | create trades log sheet (T5) |
| Google Drive | (check T5) | tools to be listed | — |

## Verification log
- Kalshi demo hosts + auth + fields: verified against official docs (docs.kalshi.com) — see `docs/sources.html`.
- Sandbox network: `demo-api.kalshi.co`, `external-api.demo.kalshi.co`, `docs.kalshi.com` all blocked from sandbox bash (TLS EOF; outbound allowlist = github/npm/pypi only). Browser/server-side fetch via `fetch_page`/`web_search` tools worked. Live API polling therefore runs in the user's browser or on Vercel, never from this sandbox. Flagged as FLAGGED-01.

## Suite IDs (T5, verified 2026-12-14)
- Supabase: project zencoryx-kalshi-demo ref feaxzaenefobyfiuyyur; migration zencoryx_kalshi_demo applied; strategies seeded (momentum/fade/longshot_value/favorite_hold).
- Linear: project 5f64bdaa-1a86-46cc-a9fc-ebc4fea8bb92 (team X24); issues X24-3, X24-4.
- Notion: page 436f5ba3-4326-814a-a064-c6627d66767d https://app.notion.com/p/Zencoryx-Kalshi-Demo-Executive-Summary-436f5ba34326814aa064c6627d66767d
- Google Doc: 1DIruLbtW4ej1F3rNzCuUNzAV9RxqHevJ1b5gXUWKnRc (exec summary appended).
- Google Sheet: 1H3TVotpu3ciXXw7vUGMbwI3FNK_SPKVknZRLbv0TDCI (Strategies + Trades Log written).
- Vercel: project prj_93Yj4VUtFFaewUarf72GsCJvTVgC (outputDirectory=docs); preview deployment dpl_4C51kGUyrC1EPjFA4yLbGwRJcNob READY at zencoryx-kalshi-demo-57y9brx2w-vercx.vercel.app. Node proxy (server/server.js) is for Node hosts; Vercel serves the static mirror.

## PR / merge record
- (filled by T6 as PRs merge)
