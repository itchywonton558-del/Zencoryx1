# COORDINATION.md — Shared Task Board

> **Purpose:** Coordinate parallel agent sessions on this repo to avoid conflicts and duplicate work.
> **Rule:** Claim a task by writing your session ID + file scope below, commit + push the claim immediately, and never start a task another session has claimed. Keep scopes non-overlapping. If a task needs a file owned by another session, log the request here instead of editing it. Small, frequent commits. `git pull --rebase` before every push. On merge conflict: stop, resolve without discarding the other session's work, and log it here.
> **Handoff:** If a session crashes or its claim is >60 min old with no commits, any other session may take over and note the handoff here.
> **Verification rule:** Never mark anything *verified* without checking it against an official source, and link that source. Unverified items go on the Flagged for Review page and do not block merge.

## Sessions

| Session ID | Branch | Scope (files owned) | Status | Last commit (UTC) |
|---|---|---|---|---|
| `arena-28d1d1c2` | `arena/28d1d1c2-zencoryx1` | **ALL** — integration session (single-session build; no other sessions active at claim time) | **in progress** | 2026-12-14 |

## Task board

| # | Task | Status | Owner | Files touched | Sources / verification | Irregularities |
|---|---|---|---|---|---|---|
| T1 | Repo review + COORDINATION.md + README + executive summary | in progress | arena-28d1d1c2 | `COORDINATION.md`, `README.md`, `EXECUTIVE_SUMMARY.md` | Kalshi official docs (see VERIFICATION.md) | Private key pasted in prompt — flagged, must rotate (see Flagged) |
| T2 | Connected-tools suite audit + limitations log | in progress | arena-28d1d1c2 | `LIMITATIONS.md`, `docs/connections.html` | Connector `validate_credential` + `list_*` results 2026-12-14 | GitHub connector unsupported; sandbox cannot reach kalshi.co directly |
| T3 | Kalshi demo API client (Ed25519 signing) + backend proxy | in progress | arena-28d1d1c2 | `server/**`, `api/**`, `.env.example` | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests ; https://docs.kalshi.com/getting_started/api_environments | — |
| T4 | Live dashboard (charts, 2 alert chats, order book, topics) | in progress | arena-28d1d1c2 | `docs/dashboard.html`, `docs/assets/**` | Kalshi API reference (markets, orderbook, WebSocket) | Browser CORS for authenticated Kalshi calls unverified — proxy required |
| T5 | Simulated trading engine + strategies + portfolio analytics | in progress | arena-28d1d1c2 | `docs/assets/sim.js`, `server/simulator.js`, `data/**` | Kalshi order lifecycle docs | Simulated ≠ real fills; labeled SIMULATED everywhere |
| T6 | GitHub Pages site (landing + subpages + tables) | in progress | arena-28d1d1c2 | `docs/**` | Every table row links to official source or is flagged unverified | — |
| T7 | External mirrors: Linear project/issues, Notion page, Google Doc + Sheet, Supabase schema, Vercel deploy | pending | arena-28d1d1c2 | (external systems; IDs logged below) | Connector results | Supabase/Vercel start empty — projects to be created |
| T8 | Final integration: re-verify line-by-line, build check, no broken links, PR → merge → Pages deploy | pending | arena-28d1d1c2 | `VERIFICATION.md`, PR | `gh` + Pages workflow | — |

Status values: `unclaimed` · `in progress` · `done` · `needs review` (published on Flagged for Review; does not block).

## External system IDs (filled as created)

| System | Resource | ID / URL | Created (UTC) |
|---|---|---|---|
| Linear | Team X24 | `5d26d68c-5df6-40f8-98f9-c9831176fc76` | pre-existing |
| Notion | Workspace search | default workspace (Welcome/To Do templates) | pre-existing |
| Vercel | Projects | *(none yet — to create)* | — |
| Supabase | Projects | *(none yet — to create)* | — |
| Google Docs/Sheets/Drive | — | *(to create)* | — |
| GitHub | Repo | `itchywonton558-del/Zencoryx1` | pre-existing |

## Handoff / conflict log

- 2026-12-14 — `arena-28d1d1c2` claimed ALL tasks (single active session; repo was empty except initial README). No conflicts.
- *(append handoffs, conflicts, and resolutions here)*

## PR / merge record

- PR: *(to fill)*
- Merge result: *(to fill)*
- GitHub Pages deploy: *(to fill)*
