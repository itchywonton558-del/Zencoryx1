# Connected-tool and release review — session 8962aa0e

**Review date:** 2026-12-15 UTC  
**Scope:** read-only cross-connector validation of the current Kalshi demo dashboard and status of its external integrations.  
**Rule:** this report records only observed connector/API outputs. It does not claim full integration or use any user-supplied credentials.

## Executive conclusion

The repository already has a substantial live-demo dashboard, an automated public market-data collector, paper strategies, a pre-registered research harness, and a bounded demo-account forward-test workflow. The repository snapshot reviewed reports 10,063 events / 116,065 markets indexed, 895 watchlist markets, and 61 collector runs. Those figures are repository snapshot contents, not independent live-exchange measurements by this review. The current strategy-lab artifact explicitly reports no robust strategy; do not interpret heuristic “high ROI” as proven edge.

The deployment and app connectors responded successfully to read queries. That establishes connector reachability only, not that each integration is operational end-to-end. Public Kalshi endpoints and Kalshi documentation were not reachable from this sandbox (`curl` returned HTTP status `000` for both), so no fresh exchange response or official page body was independently verified in this turn. Existing signed demo trading remains contingent on authenticated secrets and is not confirmed by a dry-run ledger.

## Current workspace evidence

| Check | Observed result | Verification source |
|---|---|---|
| Current branch | `arena/8962aa0e-zencoryx1` | `git branch --show-current` |
| Baseline | Rebased onto `origin/main` during claim push; latest base at that time was `c80c5e9` | `git log`, `git pull --rebase origin main` |
| Live snapshot metadata | Generated `2026-12-15T18:22:59Z`; environment `demo`; auth not used | `data/live/meta.json` |
| Snapshot universe | 10,063 events, 116,065 markets, 895 watched markets (five topics) | `data/live/meta.json` |
| Strategy lab | Current dataset summary and explicit no-robust-verdict statement; sample constraints remain | `data/live/strategy-lab.json` |
| Demo account | Snapshot says `dry-run`, `configured: false`, null balance | `data/live/demo-account.json` |
| Demo API reachability | No HTTP response from sandbox (curl status `000`) | Command run on 2026-12-15; not a Kalshi API status code |
| Kalshi docs reachability | No HTTP response from sandbox (curl status `000`) | Command run on 2026-12-15; not a Kalshi docs status code |
| Strategy tests | 22/22 passed | `node --test tests/lab-strategy.test.mjs tests/lab-demo-trade.test.mjs` |
| Link check | 236 HTML docs, 3,100 relative links, 0 broken | `node scripts/check-links.js` |
| JS syntax | 71 files, 0 failures | `node scripts/check-js.js` |
| Browser harness | 20 pages, 0 failures after `npm ci`; initial attempt before installing dependencies could not import `jsdom` | `node scripts/live-desk-harness.mjs` output |
| Full project check | `npm run check` passed (security tests, terminal tests 39/39, research tests 24/24, links) | Local run on 2026-12-15 |
| npm audit | 0 vulnerabilities reported | `npm ci` output |
| Paper robustness snapshot | 9 simulated closed trades overall; 3 wins / 6 losses; +$4 simulated P&L, Wilson 95% win-rate CI 0.1206–0.6458; verdict `insufficient-sample` (N=9 vs N≥30 claim gate), and the interval does not clear break-even | `npm run robustness` / `data/live/robustness.json` |

## Connector audit (read-only)

All eight named connectors were queried via their current connector catalogs. Results below reflect this review session, not repository claims from earlier dates.

| Tool | Connector result | Current gap / limitation |
|---|---|---|
| GitHub | Git CLI / `gh` available; repository operations through GitHub connector were not in current connector catalog | Pages deployment and PR integration still need verification from GitHub Actions/Pages, not inferred from a successful local link check. |
| Vercel | `enabled`; project listing returned `zencoryx1-kalshi-relay` (Hobby) with a production deployment and preview deployments. Project listing exposes key variable names but not secret values. `ALLOW_DEMO_TRADES=true` is visible in the connector metadata. | I did not decrypt/read values, change deployment settings, deploy, or submit orders. A config flag is not proof credentials are populated or that account sync works. The fetched result also returned enormous project metadata and was truncated; omitted records are not evaluated. |
| Supabase | `enabled`; project listing returned `zencoryx-kalshi-demo` as `ACTIVE_HEALTHY` | No query/schema/edge-function execution was performed; no data mirror flow verified here. |
| Linear | `enabled`; two matching projects exist: `Zencoryx Kalshi Demo` and `Zencoryx — Kalshi Demo Dashboard` | Duplicate projects (different IDs) are an observed coordination irregularity. Their issue sets/statuses were not reconciled. |
| Notion | `enabled`; search returned two matching pages: `Zencoryx — Kalshi Demo` and `Zencoryx Kalshi Demo — Executive Summary` | No edits were made; page content completeness and sync recency were not checked. |
| Google Drive | `enabled`; title search returned nine files, including multiple Docs, Sheets, and Slides variants | Several duplicate summaries / registers exist. No changes or sharing changes were made. |
| Google Docs | `enabled` | Credential validation and latest document content were not checked. |
| Google Sheets | `enabled`; the first title lookup failed schema validation because `include_trashed` was required; no retry was made in that batch | This is connector-schema friction, not a Sheets data error. No sheet values were edited. |
| Google Slides | `enabled` | No slide content was read or changed in this review. |

## Irregularities and manual-review items

1. **Do not use the disclosed private key.** It appeared in the user's message. Treat it as compromised: revoke/rotate it at Kalshi and use only the rotated key in the approved secret store. No private key was stored, echoed to other systems, or used in this review. A rotation cannot be performed safely from this session without access to Kalshi's key-management UI/API, which is not connected here.
2. **Demo executions not evidenced.** The committed account snapshot is `dry-run` and shows `configured: false`. It does not prove that any exchange orders were placed or filled. Vercel project metadata lists key variable names but secret values are intentionally unavailable in the read result; their presence/configuration cannot be asserted.
3. **Vercel trade enablement flag.** One Vercel project listing exposed `ALLOW_DEMO_TRADES=true` alongside sensitive variable names. Since no authenticated values were inspected and no order route was invoked, operational safety/effect remains unverified. Review project-level gate, credentials, endpoint exposure, and risk caps before enabling automated submission. Never add the chat-pasted key.
4. **Duplicate records:** two Linear project entries, two Notion executive-summary pages, and multiple Google Docs/Sheets/Slides named for the same dashboard were returned. Determine canonical artifacts before future writes; this review did not modify them.
5. **No official-site verification from sandbox:** access to `*.kalshi.co` returned no HTTP response. Snapshot values are therefore not freshly verified against current official source pages in this session. Existing official endpoint/source URLs in the code remain references, not a fresh fetch result.
6. **Validation command limitation:** the live-desk browser harness failed to import `jsdom` because package dependencies are not installed in this checkout. The deterministic strategy tests, syntax check, and local link checker passed; this does not substitute for the browser harness.
7. **Automation cadence claims:** workflow YAML contains scheduled jobs and snapshot artifacts show repeated runs, but this review did not inspect current Action run history or establish that cron intervals are reliable.

## Sources for manual review

- Kalshi API environments (official): https://docs.kalshi.com/getting_started/api_environments
- Kalshi demo environment (official): https://docs.kalshi.com/getting_started/demo_env
- Kalshi authenticated-request signing (official): https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
- Kalshi Create Order V2 (official): https://docs.kalshi.com/api-reference/orders/create-order-v2
- Local dashboard: `docs/kalshi-live/dashboard.html`
- Strategy hypothesis: `data/strategy-lab/HYPOTHESIS.md`
- Strategy results: `data/live/strategy-lab.json`
- Demo account ledger snapshot: `data/live/demo-account.json` and `data/live/demo-trades.json`
- Public review page: `docs/kalshi-live/flagged.html`

## Verification boundaries

This is an integration and release-readiness review, not a line-by-line verification of every historical row or price observation. A passing local link checker confirms relative link resolution; it does not establish source truth. No values that could not be freshly confirmed against an official source were populated in this report.
