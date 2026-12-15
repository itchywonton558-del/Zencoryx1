# Connector Limitations & Manual Review Log

Generated: 2026-12-14 (session `arena-9615b85d`, branch `arena/9615b85d-zencoryx1`)

This log records what was attempted across the requested systems (GitHub, Vercel, Supabase, Linear, Notion, Google Docs, Google Sheets) and any limitations. No secrets/credentials are stored.

## Summary

| System | Requested | Action attempted (this session) | Result | Limitation / manual review | Official reference |
|---|---|---|---|---|---|
| GitHub (Arena connector) | Yes | `list_connector_tools("github")` | **Unsupported** by connector | Use `git`/`gh` CLI instead. | https://github.com/itchywonton558-del/Zencoryx1 |
| GitHub (git/gh) | Yes | Local git inspection; planned push/PR via git+gh | Available in sandbox (auth configured per environment) | PR/merge/deploy must be confirmed after push. | https://cli.github.com/manual/ |
| Vercel | Yes | `get_authenticated_user` | **Authenticated** (itchywonton558@gmail.com, user `Dtjq47stui7trJAyrLf84MpI`, team `team_1PO690pd8KUEuhobrcjm5wTG`) | No deployment created in this session to avoid unintended project creation; site is deployed via GitHub Pages. Manual: create/import Vercel project if desired. | https://vercel.com/docs |
| Supabase | Yes | `list_organizations` | **Authenticated**; org visible (`itchywonton558-del's Org`, `koqgajiriljkkvbqjgmc`) | No DB schema/data created (no project-level write attempted). Manual: create a project/table for snapshots if you want server-side persistence. | https://supabase.com/docs |
| Linear | Yes | `get_users` (is_me) | **Authenticated** (Colby M, itchywonton558@gmail.com, admin) | No issue created automatically to avoid clutter; can be created on request/workflow. Manual: create a Linear issue for follow-up flagged items. | https://linear.app/docs |
| Notion | Yes | `get_bot_user` | **Authenticated** (bot "Merge", workspace "Colby M’s Space") | No page/database created (no parent page specified; avoiding accidental workspace clutter). Manual: create a Notion page and paste `docs/EXECUTIVE_SUMMARY.md`. | https://developers.notion.com/ |
| Google Drive | Yes | `list_files` (read probe) | **Authenticated**; returned shared files (none user-owned) | No file created. Manual: upload `docs/EXECUTIVE_SUMMARY.md` / snapshot if desired. | https://developers.google.com/drive/api/guides/about-sdk |
| Google Sheets | Yes | `list_spreadsheets` (read probe) | **Authenticated**; 0 spreadsheets visible | No spreadsheet created. Manual: import `data/markets_snapshot.json` / create tracking sheet. | https://developers.google.com/sheets/api/guides/concepts |
| Google Docs | Yes | Connector enabled; schema available | Not used to create a doc in this session (avoided creating unrequested doc without a known folder). | Manual: create a Google Doc from `docs/EXECUTIVE_SUMMARY.md`. | https://developers.google.com/docs/api |

## Kalshi / data limitations

| Item | Result | Limitation | Official reference |
|---|---|---|---|
| Kalshi public market data | Verified via official demo API responses | Sandbox outbound allowlist prevented direct curl/urllib to Kalshi; `fetch_page` was used. Browser live polling should work. | https://docs.kalshi.com/getting_started/quick_start_market_data |
| Kalshi auth/trading | NOT executed | Demo API key ID and private key were provided in prompt but were NOT stored/used/committed. Signing scheme for Ed25519 must be confirmed before any authenticated call. | https://docs.kalshi.com/getting_started/api_keys |
| Live CORS | Unknown from sandbox | GitHub Pages browser may be blocked by CORS when calling demo API. Snapshot fallback included. | https://docs.kalshi.com/getting_started/api_environments |
| "Culture" topic | Mapped | Kalshi uses Entertainment category; "Culture" is a dashboard label. | https://external-api.demo.kalshi.co/trade-api/v2/search/tags_by_categories |
| Elections snapshot coverage | Partial | Some sampled US election series had no open events in demo at capture time; open elections-category markets (Pope/NATO) included. | https://external-api.demo.kalshi.co/trade-api/v2/search/tags_by_categories |
| News/catalyst attribution | Not automated | No verified news feed integrated; swing rows link to official market/API/settlement sources only. | https://gasprices.aaa.com/ |

## Security note
- The Kalshi demo private key provided in the prompt was **not** written to disk, logs, commits, or connector artifacts.
- No API keys are embedded in the static site.

---

## 2026-12-15 Re-check — session `arena-b16a898d`

`list_connector_tools` results observed on **2026-12-15**:
- `github`: `unsupported` (`git`/`gh` CLI used instead).
- `vercel`: `disconnected`.
- `supabase`: `disconnected`.
- `linear`: `disconnected`.
- `notion`: `disconnected`.
- `google-docs` (`google_docs`): `disconnected`.
- `google-sheets` (`google_sheets`): `disconnected`.

Earlier 2026-12-14 connector results above are preserved as historical logs; none of those external systems were re-verified or written to in session `arena-b16a898d`. See [`../review-2026-12-15.html`](../review-2026-12-15.html) and [`../LIMITATIONS.md`](../LIMITATIONS.md).

## 2026-12-15 Re-verification — session `arena/e0812464`

`list_connector_tools` results observed on **2026-12-15**:
- `github`: `unsupported` (`git`/`gh` CLI used instead).
- `vercel`: `enabled` (team `vercx`, Hobby).
- `supabase`: `enabled`.
- `linear`: `enabled`.
- `notion`: `enabled`.
- `google_docs`: `enabled`.
- `google_sheets`: `enabled`.
- `google_drive`: `enabled`.
- `google_slides`: `enabled`.

This supersedes the stale `arena-b16a898d` "disconnected" rows above for current sessions. Bounded live writes made this session: Sheets tab "2026-12-15 Export" in `1kIqoPhUSoAeVDbPJT9j5pikEVqIZ3N8l0v_T6i1FZ1E`; Doc addendum in `1PxJQVc5HxjmCRTS1ZQlCEIeQQVHXYhHaHTUl9GcqzXI`; Notion blocks on `436f5ba3-4326-81a4-9b35-ddd5879de044`; Linear document `fe5ea69f-a3c8-48b3-82a0-136f389a21d7` (project `81602790-3ff6-441f-9b6d-48e093e2ec8c`); Drive folder `1eP-joIUeW5jGndBnzfkRQGANHJOgG14h` + report file `1HCcVDQZOLOrze--p1Vd3oFVlYmK9BW5_`. No issue created (open flags already tracked: X24-2/X24-4 F-01, X24-14 metrics, X24-3 T1-T4). No Slides deck created. No Vercel settings changed; no deploy attempted; no secrets handled.

Known connector quirks (learned this session):
- `google_sheets` `update_values` requires all cell values to be strings and the range must span every written column (out-of-range column H vs range A1:G* → HTTP 400).
- `google_docs` `append_text` accepts a `text` field; `google_sheets` tab creation tool is `add_sheet` (not `add_tab`).
- `google_drive` `search_files` with `include_all_drives:true` → HTTP 400; `list_files` works.
- `linear` `create_document` may report partial failure on first attempt; retry after `get_documents` confirms nothing was created.
- `vercel` `list_projects` output is ~100 KB and gets middle-truncated; do not parse it as exhaustive.
- Supabase `execute_query` is read/write-capable as configured — this session used only SELECT.

Detailed cross-app record: [`cross-app-2026-12-15.md`](./cross-app-2026-12-15.md). See [`../LIMITATIONS.md`](../LIMITATIONS.md) (2026-12-15 `arena/e0812464` section).
