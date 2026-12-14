# Shared task board

Current execution branch: `arena/1785cae0-zencoryx1` (Arena-managed; branch name is fixed).

| Task | Status | Owner session | File scope |
|---|---|---|---|
| Kalshi demo dashboard, executive summary, requirements/source register, and limitations/review pages | needs review | `arena/1785cae0-zencoryx1` | `index.html`, `assets/`, `categories/`, `executive-summary.html`, `limitations.html`, `README.md`, `COORDINATION.md`, `.nojekyll`, `.github/workflows/pages.yml` |

## Work log

- Coordination file was absent at session start; initialized this board before editing product files. Only this task is claimed in the board.
- The Arena session is restricted to its current branch; no alternate session branch was created.
- Kalshi private key material was supplied in chat. It was not copied into repository files, Git history, browser code, or connected apps. Treat it as exposed; revoke/rotate it in Kalshi before further use. This session cannot revoke a Kalshi credential.
- Repository inspection before implementation found only a minimal `README.md`; no prior application source, tests, market snapshots, deployment configuration, or provider-resource identifiers were present.

## Sources checked and verification performed

- Kalshi official API Environments: https://docs.kalshi.com/getting_started/api_environments — confirmed the supplied demo REST and WebSocket host forms and that demo and production credentials are separate.
- Kalshi official Get Markets schema: https://docs.kalshi.com/api-reference/market/get-markets — confirmed market fields, open-status filter, cursor paging, ticker filters, result/volume fields, and the REST cache/freshness caveat.
- Kalshi official market data guide: https://docs.kalshi.com/getting_started/quick_start_market_data — confirmed public market-data examples and orderbook data access.
- Kalshi official orderbook endpoint: https://docs.kalshi.com/api-reference/market/get-market-orderbook — confirmed returned YES/NO bids and price/contract-quantity levels; no returned ask ladder or order counts.
- Kalshi official WebSocket guide: https://docs.kalshi.com/getting_started/quick_start_websockets — confirmed authenticated WebSocket handshake. The current site uses REST only.
- Kalshi official API key guide: https://docs.kalshi.com/getting_started/api_keys — confirmed signed request headers and private-key handling; no key values were retained.
- Kalshi official balance endpoint: https://docs.kalshi.com/api-reference/portfolio/get-balance — confirmed account balance is an authenticated endpoint; this static site does not call it.
- GitHub official Pages documentation: https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site — confirmed static files and Actions-based deployment are supported. Workflow success and Pages configuration remain pending remote checks.
- Vercel official deployment docs: https://vercel.com/docs/deployments; Supabase Edge Functions/secrets: https://supabase.com/docs/guides/functions; Linear API: https://linear.app/developers; Notion page API: https://developers.notion.com/reference/post-page; Google Drive, Docs, Sheets, and Slides API overviews are linked on the Flagged for Review page.
- `node --check assets/app.js` passed. Python HTML parsing and local reference checks passed for all 8 HTML pages. `git diff --check` passed. Local HTTP smoke tests returned HTTP 200 for the dashboard and a category page. A credential scan found no private-key marker or supplied key ID in repository files.

## Irregularities / follow-up (non-blocking review items)

- The credential shared in chat must be revoked/rotated by the account owner. It was not possible to do so from this repo session.
- “Highest dollar amount” is not asserted: the market scanner ranks by reported 24-hour contract volume and explicitly labels it as contracts, not dollars.
- Topic matching is a local keyword heuristic. The filtered alert chat is a liquidity/spread screen, not a trained or backtested ROI model.
- REST polling is not tick-level and starts from a browser-time baseline. Browser-session chart points do not recreate missed history. Browser CORS/network access to the demo host is not verified.
- The resolution tracker keeps only the 200 highest-volume contracts from the limited scanned results in browser-local storage; it is not a complete exchange archive.
- Simulated trades are browser-local assumptions (one contract, illustrative $1,000 starting cash, $1 payout on a winning contract, no fees/slippage) and are not account positions or fills.
- News-cause attribution is not connected; price moves link only to Kalshi market records.
- All eight connected-tool connectors were reported enabled, but no external Vercel/Supabase project, Linear team, Notion parent page, or Google Workspace document/sheet/slide was supplied or confirmed. No external project was created or modified. Those integrations are documented as review items rather than represented as live.
- GitHub Pages workflow, remote PR merge, and deployed-site health have not yet been verified. Do not mark the hosted site live until the workflow and URL are checked.
