# Integrations & Limitations Log — Session e14d2f5e6cc7 (2026-12-14)

## Connected apps (observed this session)

| App | Connector status | Action taken | Result / artifact | Limitation |
|---|---|---|---|---|
| GitHub (git/gh) | GitHub connector tool = unsupported; git/gh CLI available | Inspected repo, created branch work, merged origin/main, committed/pushed, created PR | Repo: https://github.com/itchywonton558-del/Zencoryx1; branch `arena/72788aad-zencoryx1` | Connector API unavailable; used git/gh/local git. |
| Vercel | Connected (read) | Listed projects | Existing project `zencoryx-kalshi-demo` (prj_93Yj4VUtFFaewUarf72GsCJvTVgC) observed; prod https://zencoryx-kalshi-demo.vercel.app | No deploy/env changes made; do not store private key in frontend env. |
| Supabase | Connected (read) | Listed orgs/projects/tables | Existing project `zencoryx-kalshi-demo` (feaxzaenefobyfiuyyur, us-east-1, ACTIVE_HEALTHY) with kalshi_* tables observed | No schema/data writes; RLS/credential constraints noted by prior sessions. |
| Linear | Connected (read) | Listed teams/issues | Team X24; existing issues X24-1..X24-12 observed (includes key-rotation/flagged items) | Did not create duplicate issues. |
| Notion | Connected (read/write) | Searched; created session page | Created page: https://www.notion.so/Zencoryx1-Arena-Session-e14d2f5e6cc7-Static-Dashboard-Build-436f5ba34326813f994bec9e7a262557 | Summary only; repo is source of truth. |
| Google Docs | Connected (read) | Listed Drive files | Existing Kalshi executive summary docs observed | Did not overwrite existing docs. |
| Google Sheets | Connected (read) | Listed Drive files | Existing Kalshi trades/verification sheets observed | Did not overwrite existing sheets. |
| Google Drive | Connected (read) | Listed recent files | Observed existing artifacts | Read-only usage. |
| Google Slides | Connected (available) | Listed Drive files | Existing executive brief deck observed | No new deck created. |
| Kalshi demo API | No connector; public API | Attempted curl from sandbox | **Failed**: `curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL` for demo-api.kalshi.co | Sandbox/network allowlist blocked live API. Dashboard uses browser-side fetch + labeled simulated fallback. |

## Security / credential handling

- User provided a Kalshi demo API key ID and an Ed25519 private key in chat.
- The private key was stored only in local `.env.local` (gitignored) for reference and was **not** committed, **not** printed into logs, and **not** embedded in any site JS/HTML.
- The key should be rotated/revoked because it was exposed in chat.
- Static GitHub Pages cannot safely sign authenticated Kalshi requests; a server-side proxy is required for real demo account portfolio/trading.

## Limitations summary (manual review)

1. **No live Kalshi market snapshot from sandbox** — could not fetch real prices/volumes during build.
2. **No authenticated demo trading/balance** — static site has no private key; paper trading only.
3. **CORS/browser reachability** — browser may also be blocked from demo API; fallback is labeled simulated.
4. **Topic classification heuristic** — keyword-based; may miss/misclassify.
5. **ROI model heuristic** — not backtested; not advice.
6. **Causality links are context only** — no verified causal attribution.
7. **Parallel-session artifact duplication** — existing Vercel/Supabase/Linear/Notion/Google artifacts were left intact.
