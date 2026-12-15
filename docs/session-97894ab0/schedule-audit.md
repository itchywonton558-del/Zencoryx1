# Scheduled-workflow reliability audit — session `97894ab0` (2026-12-15)

**Deep-dive audit supplement for desk Flagged item F-15 (needs review):** `docs/kalshi-live/flagged.html`
F-15 records that GitHub scheduled runs have not fired. This document supplies the full evidence,
official sources, remediation attempts and follow-up for that item (session `97894ab0`). The
repository has **three workflows with `on.schedule` crons, and none of them has ever produced a
scheduled run** (`event=schedule` count = 0 repo-wide), even though all three report `state: active`
and manual `workflow_dispatch`/`push` runs succeed. The committed site snapshot was ~5 h stale at
audit start (2026-12-15T05:10Z).

## 1. Facts (measured 2026-12-15 ~05:00Z, via GitHub REST API)

| Check | Command | Result |
|---|---|---|
| Scheduled runs repo-wide | `GET /repos/itchywonton558-del/Zencoryx1/actions/runs?per_page=100` filtered `event=="schedule"` | **0** |
| Collector runs (all events) | `GET …/actions/workflows/kalshi-live.yml/runs?per_page=30` | 13 runs, all `push` or `workflow_dispatch`; latest dispatch 2026-12-15T04:47:43Z (by session `ce231922`); **0 schedule** |
| CORS probe runs | `GET …/actions/workflows/cors-probe.yml/runs` | 1 run, `workflow_dispatch` 2026-12-14T23:37:55Z; **0 schedule** |
| Portfolio sync runs | `GET …/actions/workflows/sync.yml/runs` | 1 run, `workflow_dispatch` 2026-12-14T23:37:56Z; **0 schedule** |
| Workflow states | `GET …/actions/workflows` | all `active` (no `disabled_inactivity` / `disabled_manually` / `disabled_fork`) |
| Repo shape | `GET /repos/…` | `fork:false`, `visibility:public`, `default_branch:main`, `disabled:false`, `created_at:2026-12-12T17:03:56Z` |
| Crons present on default branch | `.github/workflows/*.yml` at `origin/main` | `kalshi-live.yml` `*/15 * * * *` · `cors-probe.yml` `17 */6 * * *` · `sync.yml` `43 */2 * * *` (all 5-field, quoted, on `main`) |
| Expected vs observed windows | file landed on `main` via PR #32 merge 2026-12-14T23:46:30Z → audit 2026-12-15T05:10Z | ≈25 cron windows due (collector 21, sync 3, cors-probe 1); **0 runs created** (a dropped run creates no run record, per GitHub docs) |
| Site data freshness at audit | `docs/kalshi-live/data/meta.json` on `main` | `generatedIso: 2026-12-14T23:46:39Z` (~5 h 23 min stale) |

## 2. Candidate causes, checked against official sources

| Candidate | Official/community source | Applies here? |
|---|---|---|
| Cron file not on default branch | GitHub Docs, `schedule` event: "This event will only trigger a workflow run if the workflow file exists on the default branch." https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule | **No** — files are on `main` (verified at `origin/main`). |
| 60-day inactivity auto-disable | Same docs: "In a public repository, scheduled workflows are automatically disabled when no repository activity has occurred in 60 days." | **Unlikely** — repo created 2026-12-12 (3 days old), and API state is `active`, not `disabled_inactivity`. Cannot fully rule out a repo-level banner without web-UI access. |
| Fork (schedules off by default) | Same docs / https://github.com/orgs/community/discussions/208110 | **No** — `fork:false`. |
| Invalid cron / YAML | Docs: five fields, must be quoted, min interval 5 min | **No** — all three crons are 5-field, quoted, ≥5 min; the workflows parse and run when dispatched. |
| High-load delay/drop | GitHub Docs: "The `schedule` event can be delayed during periods of high loads… some queued jobs may be dropped." Community report of severe drops since Aug 2026: https://github.com/orgs/community/discussions/147369 | **Possible** — but a 100 % miss over ~25 consecutive windows is extreme; treat as candidate, not conclusion. |
| Repo/account scheduler fault (same symptom) | https://github.com/orgs/community/discussions/208110 — push+dispatch work while `event=schedule` stays 0 across workflows | **Matches the symptom exactly**; the discussion's re-arm advice (commit to `main`, empty or cron change) is applied below. |

## 3. Remediation attempted by this session

1. `gh workflow enable kalshi-live.yml` · `gh workflow enable cors-probe.yml` · `gh workflow enable sync.yml`
   → no errors (workflows were/are enabled; API state confirmed `active` afterwards).
2. **Re-arm by push:** per official docs, "if a user with write permissions … makes a commit that
   changes the `cron` schedule on the workflow, the workflow will be reactivated" — and per
   discussion #208110, any commit to `main` re-syncs the scheduler. This session's PR merge to
   `main` is such a commit. **Post-merge observation:** re-query
   `GET /repos/…/actions/runs?event=schedule` after ≥1 collector window (15 min) and record the
   result in `COORDINATION.md` (result appended in §5).
3. **No workflow-file edits by this session** — `scripts/kalshi/**`, `data/live/**`,
   `docs/kalshi-live/data/**` and the collector workflow are within session `ce231922`'s C-3
   continuity scope. This audit is read-only + API actions; findings were logged for C-3 in
   `COORDINATION.md`.
4. **Workaround already on `main` (added by a parallel session, verified this session):**
   `kalshi-live.yml` now carries a `push: branches: [main]` trigger plus the explanatory comment
   ("GitHub has produced zero `schedule` events… freshness must not depend on cron alone"), and the
   page states snapshot age — so the collector refreshes on every push/dispatch/browser-poll path.
   **Still schedule-dependent with no workaround:** `sync.yml` (`43 */2 * * *`) and `cors-probe.yml`
   (`17 */6 * * *`) remain `schedule` + `workflow_dispatch` only — both have never run on schedule
   either (evidence §1). Flagged here for the owner of those workflows.

## 4. Impact and fallbacks already in place

- **Impact if schedules stay dead:** committed snapshot/alert history/resolutions stop refreshing
  between pushes; `docs/kalshi-live/connections.html` currently overstates "Collector (every 15 min
  on GitHub Actions)" — corrected view: scheduled cadence is **best-effort and currently 0/N**.
- **Fallback 1 (primary, working):** the dashboard's browser live-poll hits the public demo REST
  API every 15 s while a page is open (CORS measured OK — `docs/kalshi-live/data/cors-probe.json`),
  so the live experience does not depend on the scheduler.
- **Fallback 2:** `workflow_dispatch` runs work (session `ce231922` dispatched 2026-12-15T04:47Z).
- **Fallback 3:** any push to `main` touching `scripts/kalshi/**` or the workflow file triggers the
  collector (`push` trigger), and `pages` builds re-publish.

## 5. Post-merge observation (measured after PR #60 merged to `main`)

PR #60 merged 2026-12-15T05:18Z (merge commit `6b89e888b5bbe5b000945daf1fd33b0e5a0bf03f`) — a
fresh push to the default branch, which community guidance says re-syncs the scheduler. Two full
collector cron windows were then observed:

| Observation (UTC) | Window just passed | `GET /actions/runs?event=schedule` | Collector runs seen (all events) |
|---|---|---|---|
| 2026-12-15T05:33:05Z | 05:30 (`*/15`) | **total_count = 0** | 05:17:15 `push` success · 05:18:30 `push` success · 05:23:12 `push` success |
| 2026-12-15T05:46:34Z | 05:45 (`*/15`) | **total_count = 0** | unchanged (push-triggered refresh continues to work) |

**Conclusion:** the re-sync-by-push remedy did **not** revive `schedule` in this repository within
the observed windows; F-15 stays **needs review**. Working refresh paths (verified): push to `main`
(collector `push` trigger), `workflow_dispatch`, and the dashboard's 15-second browser poll.
Recommended next steps for a maintainer (manual, outside this session's scope): check the Actions
tab for a "Scheduled workflows are disabled in this repository" banner (`gh workflow enable` found
nothing to enable via API); if no banner, change each cron's minute value on `main` (official docs:
a cron change by a writer re-activates a deactivated schedule); or drive `workflow_dispatch` from an
external scheduler. `sync.yml` and `cors-probe.yml` still have no non-schedule trigger.

## 6. Sources

- Official — GitHub Docs, `schedule` event (quotes in §2): https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule
- Official — GitHub Docs, disabling/enabling workflows: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows
- Community — https://github.com/orgs/community/discussions/208110 (identical symptom; re-arm advice)
- Community — https://github.com/orgs/community/discussions/147369 (delay/drop behavior; off-minute advice)
- Kalshi demo endpoints (unchanged, re-verified this session): https://docs.kalshi.com/getting_started/api_environments
