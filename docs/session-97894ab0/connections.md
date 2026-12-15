# Connected-tools state & limitations — session `97894ab0` (2026-12-15)

**Purpose:** Record, for manual review, the actual state of every connection requested by the brief
(GitHub, Vercel, Supabase, Linear, Notion, Google Docs, Google Sheets) **for this session**, plus
known limitations of each tool as they affect this project. Nothing below is assumed: every row is
either a direct tool result from this session or a link to a prior session's recorded inspection.

- **Session:** `97894ab0` · **Branch:** `arena/97894ab0-zencoryx1` · **Checked at:** 2026-12-15T05:00Z
- **Method:** `list_connector_tools` for each connector slug (the only source of truth for connector
  state), plus `git`/`gh` CLI for GitHub (Arena does not offer a GitHub connector).

## 1. This session's connector states (measured, 2026-12-15T05:00Z)

| System | Connector slug | Result of `list_connector_tools` | Meaning | What this session did |
|---|---|---|---|---|
| GitHub | `github` | `unsupported` | Arena does not offer a GitHub connector for this session. | Used `git` + `gh` CLI (auth pre-configured in sandbox) for all repo/PR/Pages work. |
| Vercel | `vercel` | `disabled` | The app is not connected (or is switched off) for this conversation. | No Vercel calls made. Deployment target remains GitHub Pages (see §3). |
| Supabase | `supabase` | `disconnected` | Not connected for this session. | No Supabase calls made; prior-session mirror state below is historical. |
| Linear | `linear` | `disconnected` | Not connected for this session. | No Linear calls made. |
| Notion | `notion` | `disconnected` | Not connected for this session. | No Notion calls made. |
| Google Docs | `google_docs` | `disconnected` | Not connected for this session. | No Google Docs calls made. |
| Google Sheets | `google_sheets` | `disconnected` | Not connected for this session. | No Google Sheets calls made. |

**Honest consequence:** this session could not create or update anything in Vercel/Supabase/Linear/
Notion/Google Docs/Google Sheets. All deliverables for this session are repository files published
through GitHub Pages. This is a limitation for manual review — it does not block the merge
(unverified/limited items belong on the Flagged for Review page).

## 2. Prior-session records (historical, for cross-reference — not re-verified here)

| System | Prior record | Where recorded |
|---|---|---|
| GitHub | Repo `itchywonton558-del/Zencoryx1`, Pages enabled from `main:/`; live site `https://itchywonton558-del.github.io/Zencoryx1/` | `docs/CONNECTIONS.md`, `docs/kalshi-live/connections.html` |
| Vercel | Authenticated in session `arena-9615b85d`; projects `zencoryx-*` exist from earlier sessions; deploy checks currently fail with Hobby build-rate-limit (retry in 24 h) | `docs/CONNECTOR_LIMITATIONS.md`; flag repeated in `COORDINATION.md` (session v0a1f3) |
| Supabase | Project `zencoryx-kalshi-demo` (ref `feaxzaenefobyfiuyyur`), `live_*` mirror tables; RLS on, no anon policies; mirror only runs when `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` repo secrets exist | `docs/CONNECTIONS.md`, `docs/kalshi-live/connections.html` |
| Linear | Team X24, project "Zencoryx — Kalshi Demo Dashboard", issues X24-2, X24-5…X24-12 | `docs/CONNECTIONS.md` |
| Notion | Page "Zencoryx — Kalshi Demo" (`436f5ba3-…`) | `docs/CONNECTIONS.md` |
| Google Sheets | "Zencoryx Kalshi Demo — Trades & Alerts Log" + "Requirements & Verification Register" | `docs/CONNECTIONS.md` |
| Google Docs | Executive-summary Doc created in an earlier session | `docs/CONNECTIONS.md` |

## 3. Limitations to the connected tools (for manual review)

| # | Limitation | Evidence (this session) | Manual action if desired |
|---|---|---|---|
| L-1 | **No connectors are live in this session** — every external app except `git`/`gh` is unsupported/disabled/disconnected. (Same class of issue as desk flag F-19: "connected-tool claims could not be re-verified … no app connectors attached".) | `list_connector_tools` results in §1 (2026-12-15T05:00Z); `docs/kalshi-live/flagged.html` F-19. | Reconnect/enable the apps in Arena if fresh writes to Vercel/Supabase/Linear/Notion/Google are wanted. |
| L-2 | **GitHub connector unsupported by Arena** — GitHub work goes through `git`/`gh` only. | `list_connector_tools("github")` → `unsupported`. | None required; `gh` works. |
| L-3 | **Vercel deploy checks fail with Hobby build-rate-limit** on `main` and PRs (pre-existing, not caused by this session's code). | `gh run list` / PR status checks recorded in `COORDINATION.md` (sessions v0a1f3, arena-60f8c973). | Wait for the rate-limit reset (message says retry in 24 h) or upgrade the Vercel plan; GitHub Pages is the publish target meanwhile. |
| L-4 | **Authenticated Kalshi demo trading is not executable**: repo secrets `KALSHI_DEMO_KEY_ID` / `KALSHI_DEMO_PRIVATE_KEY` are not configured (the brief supplied only the key **ID** and key **type**; no private key is present in this session, the repo, or the environment). Supports desk flag **F-01** and audit flag **F-09** (account data never synced). | `Portfolio sync (demo)` run 2026-12-14T23:37:56Z: step `Fetch demo portfolio (signed, server-side)` = **skipped** after `Check credentials`; `gh secret list` → HTTP 403 for this token (cannot even list secrets). | To enable real demo-account sync/trading: set the two secrets with `gh secret set` (never in chat/commits), and rotate the exposed key ID at https://demo.kalshi.co/account/profile (F-01). |
| L-5 | **Sandbox egress allowlist** blocks direct `curl` to `*.kalshi.co`, `docs.kalshi.com`, `*.github.io` (HTTP 000). Official docs were verified with the `fetch_page` tool instead; live-site (Pages) content cannot be fetched from this sandbox. | `curl` probes 2026-12-15T05:00Z (all `000`); `fetch_page` succeeded for `docs.kalshi.com` and `docs.github.com`. | Verify the published Pages site from a normal browser: https://itchywonton558-del.github.io/Zencoryx1/ |
| L-6 | **GitHub Pages publishes from `main:/` (root)** while the primary live desk lives at `docs/kalshi-live/`; several legacy sites exist at other subpaths (`/site/`, `/audit/`, `/docs/…`). Navigation between them was consolidated by other sessions. | `pages-build-deployment` runs; `docs/kalshi-live/connections.html` §GitHub row. | Review root `index.html` links after merge; choose one canonical entry point. |
| L-7 | **Connector-created artifacts (Linear issues, Notion page, Google files) can lag the repo** — they were written by earlier sessions and are not synced automatically. | `docs/CONNECTIONS.md` ("entries may lag this session's work"). | Re-sync manually if the external trackers must match the repo. |

## 4. Verification performed for this file

- Every §1 row is the literal status returned by `list_connector_tools` on 2026-12-15T05:00Z (no inference).
- §2 rows are copied from the cited repo files (cross-reference only; not re-verified in this session).
- §3 L-4 evidence is the `gh api …/actions/runs/{id}/jobs` step-conclusion listing (quoted in `COORDINATION.md`).
- Official references: Kalshi key/auth docs https://docs.kalshi.com/getting_started/api_keys ·
  Vercel docs https://vercel.com/docs · Supabase RLS https://supabase.com/docs/guides/auth/row-level-security ·
  Linear https://linear.app/docs · Notion https://developers.notion.com/ · Google Sheets API
  https://developers.google.com/sheets/api · Google Docs API https://developers.google.com/docs/api.
