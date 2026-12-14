# COORDINATION.md

## Project
**Zencoryx Kalshi Demo Dashboard** (Kalshi demo API) — static GitHub Pages site with live market polling, swing alerts, paper trading, strategy analytics, verification, and connector limitation logs.

- Repo: `itchywonton558-del/Zencoryx1`
- Integration branch (this session): `arena/9615b85d-zencoryx1`
- Base: `7428d432b9442710c9304ada1d923f8149733f71` (`main`)
- Session: `arena-9615b85d` (single-session execution; no other active sessions observed)

## Rules (followed)
- Read/create COORDINATION.md before substantive work. (Created at session start; claim committed in this branch.)
- Single session owns all tasks to avoid cross-session file conflicts.
- Small commits; push to current branch only (`arena/9615b85d-zencoryx1`).
- No secrets committed (Kalshi private key provided in prompt was NOT written to repo/logs).
- Every table row includes official source link; unconfirmed values left blank and flagged.
- Flagged/unverified items do not block merge; published on `pages/flagged.html`.

## Task Board

| Task | Owner session | Scope (files/dirs) | Status | Notes / Sources |
|---|---|---|---|---|
| Coordination + scaffold | arena-9615b85d | `COORDINATION.md`, `docs/`, `scripts/`, `data/`, `.github/` | DONE | This file; single-session mode. |
| Kalshi demo market data integration (public endpoints) | arena-9615b85d | `assets/js/*`, `data/*`, `scripts/*` | DONE | Official demo API: https://docs.kalshi.com/getting_started/api_environments , https://docs.kalshi.com/getting_started/quick_start_market_data . Snapshot from observed API responses. |
| Dashboard UI + topic pages/tables | arena-9615b85d | `index.html`, `pages/*`, `assets/css/*` | DONE | Topics: gas, elections, culture, crypto, golf only. |
| Alerts + paper trading + strategy analytics | arena-9615b85d | `assets/js/app.js`, `pages/alerts.html`, `pages/portfolio.html`, `pages/analytics.html` | DONE | Swing threshold >= $0.10; two feeds (all / high-ROI heuristic). Paper trades local-only. |
| Verification + flagged review + connector logs | arena-9615b85d | `pages/sources.html`, `pages/flagged.html`, `pages/about.html`, `docs/*` | DONE | Unverified/limitations flagged; no secrets stored. |
| PR / merge / GitHub Pages deploy | arena-9615b85d | GitHub PR + Pages workflow | IN PROGRESS | PR/merge/deploy to be recorded below. |

## Cross-file / shared notes
- "Culture" mapped to Kalshi Entertainment category (transparent). Source: https://external-api.demo.kalshi.co/trade-api/v2/search/tags_by_categories
- "Highest dollar amount" interpreted as 24h volume/open-interest proxy (binary $1 contracts). Labeled in UI.
- Sandbox could not directly reach Kalshi demo API (outbound allowlist); used `fetch_page` for verification/snapshot. Browser live polling expected to work; CORS fallback to snapshot included.

## Verification log (high level)
- Kalshi demo base URL / docs verified: https://docs.kalshi.com/getting_started/api_environments
- Kalshi demo market-data quick start verified: https://docs.kalshi.com/getting_started/quick_start_market_data
- Public demo API responses observed for: `/exchange/status`, `/markets`, `/events`, `/series`, `/search/tags_by_categories`, and topic series (KXAAAGASM, KXBTC15M, KXBTCD, KXPGATOUR, KXCRITICSSCORE, KXNEWPOPE, KXNEXTNATOSECGEN).
- Connector probes (read-only): GitHub connector unsupported; Vercel/Supabase/Linear/Notion/Google Drive/Google Sheets authenticated (see `docs/CONNECTOR_LIMITATIONS.md`).

## Irregularities / flagged (do not block merge)
- Demo private key provided in prompt: NOT stored/used. Authenticated trading not executed. (Flag F-001/F-002)
- Some elections/culture series had no open/liquid demo markets at capture time. (F-004/F-005)
- Possible CORS limitation for browser live polling on GitHub Pages; snapshot fallback included. (F-006)
- Catalyst/news attribution not auto-verified; official market/settlement links provided. (F-007)
- See `pages/flagged.html` for full list.

## PR / Merge / Deploy
- PR: (pending)
- Merge: (pending)
- GitHub Pages deploy: (pending)
- Final status: (pending)
