# Connected tools: capability and limitations log

The session's connected-app note lists Google Docs, Drive, Sheets, Slides, Linear, Notion, Supabase, and Vercel as enabled. Repository code does not possess their OAuth/resource credentials automatically. Connection only exposes connector tools in the agent; it does not configure the application runtime. No user resources were created/changed during this task.

| Tool | Capability status for this repository | Limitation / review |
|---|---|---|
| GitHub | `gh` CLI authenticated; Pages is enabled and built on `main` (legacy source `/`, checked 2026-12-14). GitHub connector reports unsupported. | Branch preview is not the main Pages site until PR merge and Pages rebuild. |
| Vercel | Connector tools enabled; resource discovery/deploy tools available. | No existing project/resource has been verified and no deploy was requested/configured. Deploy backend only after user-authorized project discovery and secrets setup. |
| Supabase | Connector tools enabled. | No project/database configured; SQL schema is proposal only. Need project ref, secret management, RLS review and migration execution. |
| Linear | Connector tools enabled. | No team/project discovery or issue creation performed. |
| Notion | Connector tools enabled. | No resource discovery/content changes performed. |
| Google Docs | Connector tools enabled; document create/modify supported. | No user Doc selected or modified. |
| Google Sheets | Connector tools enabled; spreadsheet operations supported. | No selected spreadsheet or source data; no file created. |
| Google Drive | Connector tools enabled; Drive list/create/read/write actions supported. | No user Drive resource selected/changed. |
| Google Slides | Connector tools enabled; presentation authoring supported. | No user deck selected/modified. |

## Manual verification checklist

1. Verify each connector resource identifier and permissions in its app; do not place API signing PEM in any Google file or browser JavaScript.
2. Provision a server host and Supabase project separately; use project secrets/environment variables for the Kalshi private key and minimum scopes.
3. Confirm RLS prevents cross-user portfolio visibility and avoid placing privileged Supabase service keys client-side.
4. Check CI/Pages deploy state on GitHub after merge; static Pages does not host the Node API process.
5. Do not claim a connected app is integrated merely because the connector was enabled in the agent session.
