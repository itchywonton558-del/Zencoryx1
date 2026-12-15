# tools/ — Connected Tools & Limitations manual review (session `45ae56dd`)

Manual-review section for the connected tools named in the brief (GitHub, Vercel, Supabase, Linear, Notion,
Google Docs, Google Sheets — plus Google Slides/Drive and the Kalshi demo API). It compares **what was recorded
on 2026-12-14** (`docs/INTEGRATIONS.md`) with **what could actually be re-checked on 2026-12-15**, links an
official source on every row, and leaves any unconfirmable value blank and flagged.

## Files

| File | What it is |
|---|---|
| `connected-tools.html` | The rendered manual-review page (open on GitHub Pages: `/tools/connected-tools.html`). Similar in content to `docs/connected-tools-45ae56dd.md`. |
| `connected-tools.json` | Machine-readable twin: `manual_review_table`, `verification_evidence`, `flagged`, `raw_f45_01` (dated verbatim responses), `official_sources`. |
| `README.md` | This file. |
| `cors_probe.mjs`, `sync_portfolio.mjs` | Pre-existing tooling from earlier sessions (unchanged here). |

The Markdown narrative for the same section is at [`docs/connected-tools-45ae56dd.md`](../docs/connected-tools-45ae56dd.md).

## How the review was done

- **Connector state (this session, 2026-12-15):** `github` → `unsupported` (authenticated `gh` CLI + `git` used instead);
  `vercel`, `supabase`, `linear`, `notion`, `google_docs`, `google_sheets`, `google_slides`, `google_drive` → `disconnected`.
- **Reachability:** the build sandbox cannot open TLS to `*.kalshi.co`, Vercel or Supabase hosts (`curl` exit 000), so live
  re-checks were done with an out-of-sandbox page fetcher. Every response recorded here was a **GET without credentials**.
  Nothing was POSTed; no order route was called.
- **Rule applied:** a value is only shown as re-verified when a 2026-12-15 response was observed for it. Anything
  login-gated (Linear/Notion/Google web apps) or otherwise unobservable is marked `login-gated` / `unverifiable`,
  its value is left blank, and it is listed under **Flagged for review**.

## Headline result — F-45-01

Two deployed proxies return **signed Kalshi DEMO account data to unauthenticated callers**:

- `https://zencoryx-kalshi-demo.vercel.app/api/balance` · `/api/positions` · `/api/orders`
- `https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/kalshi/portfolio`

Raw bodies (dated 2026-12-15T04:50–04:52Z) are in `connected-tools.json` under `raw_f45_01` and on the HTML page.
Demo environment only (mock funds), no order placement was attempted or enabled. The **fail-closed `DESK_ACCESS_TOKEN` gate**
that closes these routes is committed on branch `arena/45ae56dd-zencoryx1` (`server/desk-gate.js`, `api/*.js`, `server/*.js`,
`supabase/functions/kalshi/index.ts`); the **deployed hosts stay open until they are redeployed** from `main` with the gate
and a rotated demo key.

## Manual-review checklist (extracted)

1. Rotate the exposed demo API key; store the replacement only as a server-side secret (Vercel/Supabase/Actions), never in a tracked file. <https://docs.kalshi.com/getting_started/api_keys>
2. Redeploy both Vercel projects from `main` after this branch merges; set `DESK_ACCESS_TOKEN`; re-test `/api/balance` expecting `403 private_routes_locked`. <https://vercel.com/docs/environment-variables>
3. Deploy the gated `supabase/functions/kalshi/index.ts` with `DESK_TOKEN`; re-test `/kalshi/portfolio` expecting 403 without the token. <https://supabase.com/docs/guides/api/securing-your-api>
4. Reconnect Linear/Notion/Google connectors in Arena and diff their content against the repo (all login-gated today). <https://developers.notion.com/guides/get-started/quick-start>
5. Confirm repository **Settings → Pages** source (`main:/`, legacy) and whether Actions **scheduled** workflows are enabled — the collector declares `cron: '*/15 * * * *'` but 0 `schedule` runs exist repo-wide. <https://docs.github.com/en/rest/pages/pages>
