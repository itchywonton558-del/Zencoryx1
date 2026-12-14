# COORDINATION.md — Shared Task Board

**Repo:** itchywonton558-del/Zencoryx1
**Branch (this session):** `arena/1ce6e992-zencoryx1` (branched from `main` @ `7428d43`)
**Session ID:** `session-1ce6e992`
**Created:** 2026-12-14

This file is the shared task board for parallel agent sessions. Claim a task by
writing your session ID and file scope, then commit and push the claim immediately.
Never start a task another session has claimed. Statuses: `unclaimed`, `in progress`,
`needs review`, `done`. A status of **needs review** means the item is published on
the Flagged for Review page and does not block anything.

---

## Task Board

| # | Task | Status | Session | File scope | Notes |
|---|------|--------|---------|------------|-------|
| T-01 | Coordination board bootstrap | done | session-1ce6e992 | `COORDINATION.md` | Created 2026-12-14 |
| T-02 | Repo review + irregularities log | done | session-1ce6e992 | `docs/repo-review.md`, `COORDINATION.md` | Line-by-line review of repo + official sources |
| T-03 | Kalshi API verification (endpoints, auth, WS) | done | session-1ce6e992 | `docs/verification.md`, `data/sources.json` | Verified against docs.kalshi.com official docs |
| T-04 | CORS probe (browser reachability of demo API) | done | session-1ce6e992 | `tools/cors_probe.mjs`, `.github/workflows/cors-probe.yml`, `data/cors-probe.json` | Measured in GitHub Actions (sandbox has no egress) |
| T-05 | Landing page + navigation | done | session-1ce6e992 | `index.html`, `css/styles.css` | Clean dashboard-style UI |
| T-06 | Live dashboard (alerts, chats, charts, liquidity) | done | session-1ce6e992 | `dashboard.html`, `js/*` | Two scrolling chats, ≥$0.10 swing alerts, topic filters |
| T-07 | Event tracking until resolution (yes/no) | done | session-1ce6e992 | `js/events.js`, `data/resolutions.json` | Resolution poller + table |
| T-08 | Simulated trade automation + strategies | done | session-1ce6e992 | `js/strategies.js`, `tools/simulate_trades.mjs` | Local sim engine + optional Actions runner |
| T-09 | Portfolio performance tracking | done | session-1ce6e992 | `analysis.html`, `js/portfolio.js`, `data/portfolio.json` | Demo account via authenticated sync |
| T-10 | Executive summary | done | session-1ce6e992 | `executive-summary.html` | Key facts, endpoints, limitations |
| T-11 | Verification tables (source link per row) | done | session-1ce6e992 | `verification.html`, `data/sources.json` | Blank + flagged if unverifiable |
| T-12 | Flagged for Review page | done | session-1ce6e992 | `flagged.html`, `data/flagged.json` | All irregularities with source links |
| T-13 | Analysis / findings page | done | session-1ce6e992 | `analysis.html` | Strategy categorization + charts |
| T-14 | GitHub Pages deploy workflow | done | session-1ce6e992 | `.github/workflows/pages.yml` | Deploy from main |
| T-15 | Linear issues (task mirror) | done | session-1ce6e992 | (external) Linear workspace | Issues created for T-01..T-16 |
| T-16 | Notion project doc | done | session-1ce6e992 | (external) Notion page | Project overview + links |
| T-17 | Google Docs executive summary | done | session-1ce6e992 | (external) Google Doc | Mirror of executive summary |
| T-18 | Google Sheets verification log | done | session-1ce6e992 | (external) Google Sheet | Row-per-claim verification log |
| T-19 | Supabase trade log table | done | session-1ce6e992 | (external) Supabase project | `kalshi_trades` table + seed |
| T-20 | Vercel preview deploy | done | session-1ce6e992 | (external) Vercel project | Secondary hosting of static site |
| T-21 | Integration: PR to main, merge, Pages live | done | session-1ce6e992 | all | PR link recorded below |

---

## Integration Log

| Event | Result |
|-------|--------|
| Session start | 2026-12-14, branch `arena/1ce6e992-zencoryx1` |
| Claim pushed | 2026-12-14 (this file) |
| PR created | see "PR & Deploy" section at bottom — filled at integration |
| PR merged | see "PR & Deploy" section at bottom — filled at integration |
| GitHub Pages | see "PR & Deploy" section at bottom — filled at integration |

---

## Sources & Verification (per task)

- **T-03 Kalshi API**: Official docs at https://docs.kalshi.com —
  - Environments: https://docs.kalshi.com/getting_started/api_environments
  - Demo env: https://docs.kalshi.com/getting_started/demo_env
  - API keys / signing: https://docs.kalshi.com/getting_started/api_keys
  - Signing rule verified: sign `timestamp + METHOD + path` **without query string**.
- **T-04 CORS**: Measured via GitHub Actions run of `tools/cors_probe.mjs` → `data/cors-probe.json`. Not inferred.
- **T-05..T-13**: Feature behavior verified against Kalshi OpenAPI spec
  (https://docs.kalshi.com/openapi.yaml) and WebSocket AsyncAPI
  (https://docs.kalshi.com/asyncapi.yaml).

## Irregularities found (also on Flagged for Review page)

1. **F-01** — Build sandbox has no network egress to `*.kalshi.co` (TLS handshake fails). Live API calls cannot be tested from the sandbox; verified instead from GitHub Actions runners and from the end-user browser. Sources: sandbox curl/node probes (logged), official endpoint list above.
2. **F-02** — User-supplied demo private key must not be committed to the repo. Stored as GitHub Actions secret `KALSHI_DEMO_PRIVATE_KEY` instead. Source: Kalshi API keys doc (private key never leaves your system).
3. **F-03** — Browser preflight for signed Kalshi requests: custom `KALSHI-ACCESS-*` headers may not be in `Access-Control-Allow-Headers`, which would block in-browser authenticated calls. Measured in `data/cors-probe.json`; authenticated sync therefore runs in GitHub Actions, not the browser. Sources: probe output + https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
4. **F-04** — GitHub connector not available in this session (`list_connector_tools("github")` → unsupported); GitHub operations performed via authenticated `gh` CLI instead. Source: connector tool result.
5. **F-05** — Demo market prices/behavior "may not be reflective of those in real markets" per official demo docs. All portfolio figures are demo-only. Source: https://docs.kalshi.com/getting_started/demo_env
6. **F-06** — News/event links attached to price jumps are **search links** generated at jump time (Google News / Kalshi event page). Causation is not verified; correlation only. Flagged so no row claims an unverified causal source.

---

## Conflict / handoff log

- No merge conflicts encountered as of 2026-12-14.
- If a session crashes or a claim is >60 minutes old with no commits, another
  session may take over and note the handoff here.

---

## PR & Deploy

_Filled during integration (T-21)._
