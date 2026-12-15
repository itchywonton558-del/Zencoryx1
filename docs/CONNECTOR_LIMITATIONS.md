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
