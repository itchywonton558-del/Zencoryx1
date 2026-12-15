# Connected-tool availability audit — session `af5f208c`

**Checked:** 2026-12-15 UTC
**Purpose:** Current-state manual review of the GitHub, Vercel, Supabase, Linear, Notion, Google Docs, Google Sheets, Google Drive, and Kalshi demo interfaces referenced by the project.
**Status page:** [`connected-tools-review.html`](connected-tools-review.html)

## Executive summary

- GitHub repository work was available through `git` and `gh`. The GitHub connector lookup returned **unsupported**. The GitHub Pages REST response returned `status: built`, `public: true`, `build_type: legacy`, and source `main:/`.
- The Vercel, Supabase, Linear, Notion, Google Docs, Google Sheets, and Google Drive connector lookups each returned **disconnected**. Their account/project/resource states were not inspected in this session.
- Earlier repository notes report that external resources were created or checked in previous sessions. Those are historical records; no current connection status is inferred from them.
- No Vercel, Supabase, Linear, Notion, or Google resource was created, read, changed, or deleted in this session. No Kalshi order was submitted.
- The user’s current request contains an API key ID and key type, but no private signing key. Kalshi’s authenticated-request documentation requires a private key to sign account requests. No balance, position, fill, or account P&amp;L is verified here. Earlier repository notes report a private key was exposed in a prior prompt; rotate/revoke any such key before use.
- The report is linked from the root landing page’s archive grid. This additive link was made after the integration owner’s PR #48 completed; the follow-up scope and verification are recorded in [`COORDINATION.md`](../../COORDINATION.md).

## Current availability matrix

The status column is based on the current session’s connector lookup or GitHub CLI/API result. The official source column explains the vendor product capability; it does **not** certify the current account connection.

| Tool | Current-session status | Project role / observation | Limitation or follow-up | Official source |
|---|---|---|---|---|
| GitHub | `git`/`gh` worked; GitHub connector lookup returned **unsupported**. Pages API said built/public at `main:/` using legacy source. | Source repository, PR/Actions, and static site hosting. | Use the CLI for this session. The Pages publishing source is the repository root; site files must remain secret-free. | [GitHub Pages REST API](https://docs.github.com/en/rest/pages/pages) · [Publishing sources](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) |
| Vercel | **Disconnected**; no account/project/deployment check this session. | `vercel.json` and `api/` are in the repo, but the static dashboard’s verified host is GitHub Pages. | Do not treat prior deployment notes as current. Reconnect, then verify a deployment URL, build state, and `/api/health` before calling it live. | [Vercel deployments](https://vercel.com/docs/deployments) |
| Supabase | **Disconnected**; no current project/database/policy check. | SQL and optional collector hooks exist in the repo; this session did not enable or verify remote persistence. | Prior project/table/RLS statements are not reverified. Reconnect and review policies. Supabase says secret keys bypass RLS and must remain server-side. | [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) |
| Linear | **Disconnected**; no team, project, or issue lookup/write. | Optional issue tracker; the local task board is `COORDINATION.md`. | Historical issue references are not proof of current access. Reconnect before relying on issue mirrors. | [Linear GraphQL API](https://linear.app/developers/graphql) |
| Notion | **Disconnected**; no workspace search or page update. | Optional documentation mirror. | Prior page references are historical. The integration needs authorization and access to the target workspace/page. | [Notion API introduction](https://developers.notion.com/reference/intro) |
| Google Docs | **Disconnected**; no document read/write. | Optional executive-summary mirror; repo markdown is the version reviewed here. | Prior document IDs/titles are historical until rechecked. | [Google Docs API overview](https://developers.google.com/workspace/docs/api/how-tos/overview) |
| Google Sheets | **Disconnected**; no spreadsheet read/write. | Optional static data/analysis export. Not the live alert engine. | Prior spreadsheet references are historical until rechecked; no live Sheets sync was verified. | [Google Sheets API overview](https://developers.google.com/workspace/sheets/api/guides/concepts) |
| Google Drive | **Disconnected**; no file/folder search or upload. | Optional report/export storage. | Prior resource references are historical until rechecked. Confirm sharing and permissions after reconnecting. | [Google Drive API overview](https://developers.google.com/workspace/drive/api/guides/about-sdk) |
| Kalshi demo API | Official environment and auth docs fetched; no authenticated call. | Public demo REST market data can back the desk. The site’s paper-trading UI is not an exchange account. | API key ID alone cannot sign. No private key was supplied in the current request, and earlier notes warn a previous private key may have been exposed. Keep account sync/orders unclaimed until a fresh secret is securely configured and verified. | [API environments](https://docs.kalshi.com/getting_started/api_environments) · [Authenticated requests](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) |

## Verification record

### Connector availability

Called `list_connector_tools` for `github`, `vercel`, `supabase`, `linear`, `notion`, `google_docs`, `google_sheets`, and `google_drive`:

| Connector | Tool result | Official product reference |
|---|---|---|
| GitHub | `unsupported` | [GitHub Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) |
| Vercel | `disconnected` | [Vercel deployments](https://vercel.com/docs/deployments) |
| Supabase | `disconnected` | [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) |
| Linear | `disconnected` | [Linear GraphQL API](https://linear.app/developers/graphql) |
| Notion | `disconnected` | [Notion API introduction](https://developers.notion.com/reference/intro) |
| Google Docs | `disconnected` | [Docs API overview](https://developers.google.com/workspace/docs/api/how-tos/overview) |
| Google Sheets | `disconnected` | [Sheets API overview](https://developers.google.com/workspace/sheets/api/guides/concepts) |
| Google Drive | `disconnected` | [Drive API overview](https://developers.google.com/workspace/drive/api/guides/about-sdk) |

The matrix reports the connector tool’s result, not the vendor’s product status. The official URLs were fetched and read on 2026-12-15 UTC to verify the capability described beside each tool.

### GitHub Pages

`gh api repos/itchywonton558-del/Zencoryx1/pages` returned a built, public site with legacy branch source `main:/`. The official GitHub documentation says a branch-based Pages site can publish from a branch root or `/docs`; switching to a different publishing source requires repository settings access. This session did not change Pages settings.

### PR and GitHub Pages deployment

- [PR #51](https://github.com/itchywonton558-del/Zencoryx1/pull/51) merged at 2026-12-15 05:02:12 UTC as `5ea690172dd09379d2f2883c1e3d14cdffa54089`. Both `Validate Dashboard` runs ([49467626701](https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49467626701), [49467639972](https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49467639972)) succeeded.
- GitHub Pages deployment [run 49467734368](https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49467734368) succeeded. `gh api repos/itchywonton558-del/Zencoryx1/pages` returned `status=built`, `public=true`, source `main:/`.
- After deployment, fetched the [root landing page](https://itchywonton558-del.github.io/Zencoryx1/) and the [connected-tools report](https://itchywonton558-del.github.io/Zencoryx1/docs/session-af5f208c/connected-tools-review.html); the root archive visibly links to the report and the report renders its current AF-08 resolved status.

### Public collector run cross-check

The collector workflow run states were rechecked through `gh` on 2026-12-15 UTC:

- [Run 49465843836](https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49465843836) — completed successfully on `arena/ce231922-zencoryx1` (2026-12-15 04:48 UTC).
- [Run 49466431915](https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49466431915) — completed successfully on the same integration branch (04:53 UTC).
- [Run 49466753637](https://github.com/itchywonton558-del/Zencoryx1/actions/runs/49466753637) — completed successfully on `main` (04:55 UTC); the resulting public snapshot commit was `0717af4`.

These jobs collect public demo market data. They do not verify authenticated account access, balances, positions, fills, or order placement.

### Kalshi API and key handling

Fetched official Kalshi documentation for demo REST/WebSocket environments and authenticated request signing. The docs distinguish demo from production credentials and show authenticated signatures generated using the private key. The current request contains only an API key ID and key type; no private key was placed in code, environment files, logs, connector calls, or this report. The current session did not sign a request or submit an order.

## Manual review / resolution queue

| ID | Finding | What was attempted | Follow-up | Official source |
|---|---|---|---|---|
| AF-01 | Seven named connectors are disconnected; GitHub’s connector is unsupported. | Queried every named connector; used authenticated GitHub CLI for repository/Pages status. | Reconnect the apps in Arena if remote mirrors must be inspected or updated. | [GitHub Pages publishing](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Vercel deployments](https://vercel.com/docs/deployments) |
| AF-02 | Historical external project/document/issue references are not current-session evidence. | Preserved earlier records, but did not promote their statuses to current. | Reverify each resource after reconnecting; update the canonical connection register only with a fresh read/write result. | [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Linear API](https://linear.app/developers/graphql) · [Notion API](https://developers.notion.com/reference/intro) |
| AF-03 | The current request lacks a private signing key; prior repo notes report an earlier private-key exposure. | Did not copy/use a key; reviewed current repo hygiene and official signing requirements. | Revoke/rotate any exposed key in the demo account before any authenticated test. Keep any replacement server-side. | [Kalshi authenticated requests](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) · [Kalshi API keys](https://docs.kalshi.com/getting_started/api_keys) |
| AF-04 | Account balance, live positions, exchange fills, and real demo-account P&amp;L remain unverified. | Kept authenticated account calls and order placement out of scope without private key material. | Until a fresh key is securely configured and an authenticated read is verified, label portfolio performance as paper/simulated only. | [Kalshi authenticated requests](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) · [Kalshi balance endpoint](https://docs.kalshi.com/api-reference/portfolio/get-balance) |
| AF-05 | The collector uses the variable name `SUPABASE_SERVICE_ROLE_KEY`; its configured value/type was not available. Supabase says the legacy `service_role` key is planned for deprecation in early 2027. | Reviewed the workflow variable name and fetched current official Supabase key guidance; did not read or change secrets. | Check the configured key type and SDK compatibility before early 2027; do not put elevated keys in client code. | [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) |
| AF-06 | `scripts/verify_site.py` records an “official public proxy” PASS based on an earlier page-fetch note; it did not probe the endpoint during this session. | Read the verifier source and confirmed the current Supabase connector is disconnected; no live proxy request was made. | Change the status to an explicit UNVERIFIED state or add a fresh network probe before claiming current availability. | [Supabase Edge Functions](https://supabase.com/docs/guides/functions) |
| AF-07 | Before rebasing on the latest `main`, `node scripts/check-links.js` reported 26 missing relative paths in `reports/a9a54808/a9_landing.html`, which has `<base href="../../">`. | After rebasing onto current `main`, reran the merged base-aware checker: 151 HTML documents, 1,789 relative links, 0 broken. The earlier independent base-aware check also found 27/27 targets. | Resolved in the current tree; retain the repository checker in CI. Do not remove the base element or discard the existing page. | [WHATWG HTML Standard: `<base>`](https://html.spec.whatwg.org/multipage/semantics.html#the-base-element) |
| AF-08 | This session’s report was initially absent from shared site navigation. | After PR #48 merged and its landing-page ownership task was complete, added one archive-grid link in the root `index.html`; verified the local target and the full link checker. | Resolved in the current tree; retain the link during future landing-page integration. | [GitHub Pages publishing](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) |

## Automated verification and additional repository notes

- `node scripts/check-js.js` — 54 JavaScript files, zero syntax failures.
- A repository walk parsed 44 JSON files; zero parse errors.
- `python3 scripts/verify_audit_site.py` — 35 checks passed across 29 audit HTML pages; the audit-site checker reports source links on every static row and no broken local links or private-key markers in its scope.
- `node scripts/kalshi/selftest.mjs` — 21 deterministic engine checks passed on the rebased tree.
- The new connected-tool HTML page — 9 data rows, all with HTTPS source links; 3 local links, all resolved. `git diff --check` passed.
- `node scripts/check-links.js` — after rebasing onto current `main`, the checker passed **151 documents / 1,789 relative links / 0 broken**. After PR #48 added the consolidated landing page and AF-4 added this report’s link, the current result is **152 documents / 1,804 relative links / 0 broken**. The initial pre-rebase run found 26 false positives because the prior checker ignored the HTML `<base>` element; AF-07 records the resolution already merged to `main`.
- `python3 scripts/verify_site.py` printed PASS for an “official public proxy” based on an earlier page-fetch note. That line is not a fresh request and must not be treated as current proof of a deployed endpoint while Supabase access is disconnected (AF-06).

## Scope and non-claims

This report does not claim that the Vercel, Supabase, Linear, Notion, or Google integrations were removed; it only records that their connectors were disconnected in this session and their current remote state could not be verified. It does not claim that a historical key was rotated, any external resource was updated, or any Kalshi account order was placed. The public demo market-data site and its simulated trading features remain independent of those external connectors.
