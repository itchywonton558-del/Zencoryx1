# COORDINATION.md — Kalshi Demo Dashboard

Shared task board for parallel agent sessions. Read this before starting work.  
**Protocol:** claim a task (set status `in_progress`, write your session ID + file scope), commit & push the claim immediately, then work only within that scope. Keep scopes non-overlapping. Use branch `session-<id>/<task>`. Small frequent commits; `git pull --rebase` before every push. Never mark verified without an official source link.

## Current Session
- **Session ID:** e14d2f5e6cc7
- **Branch:** `arena/72788aad-zencoryx1` (integration/working branch for this Arena session)
- **Started:** 2026-12-14T23:04:00Z
- **Note:** Single-session execution (no other active sessions observed at start). This session owns the full integration scope per user instruction "work fully on your own from start to finish".

## Task Board

| Task | Status | Owner | Scope (files/dirs) | Notes |
|---|---|---|---|---|
| Repo review & coordination setup | in_progress | e14d2f5e6cc7 | `COORDINATION.md`, `docs/`, repo root | Initial review complete; repo was README-only at start (commit 7428d43). |
| Kalshi API verification & data model | in_progress | e14d2f5e6cc7 | `docs/verification/*`, `site/data/*` | Verify endpoints against official docs.kalshi.com. |
| Static dashboard/site (GitHub Pages) | in_progress | e14d2f5e6cc7 | `site/*`, `.github/workflows/*` | Landing + subpages: dashboard, markets, alerts, portfolio, strategies, executive-summary, limitations, flagged-review. |
| Simulated trading engine & portfolio | in_progress | e14d2f5e6cc7 | `site/js/*`, `site/data/*` | Client-side simulation; no real private-key use in browser. |
| Connector integrations (GitHub/Vercel/Supabase/Linear/Notion/GDocs/GSheets) | in_progress | e14d2f5e6cc7 | `docs/integrations/*`, external artifacts | Record IDs/links; log limitations. |
| Executive summary & documentation | in_progress | e14d2f5e6cc7 | `docs/*`, `site/executive-summary.html` |  |
| QA, PR, merge, Pages deploy | pending | e14d2f5e6cc7 | whole repo | Final integration step. |

## Log

| Timestamp (UTC) | Session | Event |
|---|---|---|
| 2026-12-14T23:04:00Z | e14d2f5e6cc7 | Session start. Reviewed repo: only `README.md` at commit `7428d432b9442710c9304ada1d923f8149733f71` on `main`. No other sessions/branches observed. Claimed full scope for end-to-end delivery. |
| 2026-12-14T23:04:30Z | e14d2f5e6cc7 | Verified Kalshi docs (official): API environments/endpoints and demo env pages fetched from docs.kalshi.com. Sandbox outbound allowlist blocks direct Kalshi API calls (SSL/connectivity failure to demo-api.kalshi.co); will build browser-side live fetch with honest fallback + snapshot. |
| 2026-12-14T23:04:30Z | e14d2f5e6cc7 | Security flag: user provided Kalshi API key id and Ed25519 private key in chat. PRIVATE KEY WILL NOT be committed to repo or embedded in client code. Stored only in local gitignored `.env.local` for optional local signing tests; documented in limitations/flagged review. |

## Handoff / Conflict Notes
- None.
