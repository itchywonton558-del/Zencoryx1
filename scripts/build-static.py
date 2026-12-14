import pathlib
ROOT=pathlib.Path("docs")
NAV=[("Home","index.html"),("Dashboard","dashboard.html"),("Gas Prices","topics/gas-prices.html"),("Elections","topics/elections.html"),("Culture","topics/culture.html"),("Crypto","topics/crypto.html"),("Golf","topics/golf.html"),("Portfolio","portfolio.html"),("Executive Summary","executive-summary.html"),("Limitations","limitations.html"),("🚩 Flagged for Review","flagged.html"),("Sources","sources.html")]
def layout(title,active,body):
    parts=[]
    for l,h in NAV:
        cls=' class="active"' if h==active else ''
        parts.append(f'<a href="{h}"{cls}>{l}</a>')
    items="".join(parts)
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Zencoryx Kalshi Demo</title><link rel="stylesheet" href="assets/style.css"></head>
<body><header class="top"><div class="top-in"><a class="brand" href="index.html">Zencoryx <span>Kalshi Demo</span></a>
<nav class="main" aria-label="Main">{items}</nav></div></header>
<main>{body}</main>
<footer><p>Zencoryx Kalshi Demo — Kalshi <strong>demo</strong> environment (mock funds). Unverified items are flagged on the <a href="flagged.html">Flagged for Review</a> page. No private keys in this repo.</p></footer>
</body></html>"""

OFF="https://docs.kalshi.com"
index_body=r'''
<h1>Zencoryx Kalshi Demo Dashboard</h1>
<p class="lead">A live-style monitoring dashboard for the <strong>Kalshi demo</strong> environment, focused only on <strong>gas prices, elections, culture, crypto and golf</strong>. It ranks markets by dollar notional, charts prices over seconds/minutes/hours, shows order-book depth, and fires a scrolling alert chat whenever a tracked contract swings <strong>≥ $0.10</strong> in either direction — with a second, high-ROI-filtered chat. Paper strategies trade automatically so you can compare momentum, fading, longshot and favorite approaches against real resolutions (yes/no).</p>
<p><a class="btn primary" href="dashboard.html">Open the live dashboard →</a> <a class="btn" href="executive-summary.html">Executive summary</a> <a class="btn" href="flagged.html">🚩 Flagged for Review</a></p>

<div class="kpis">
 <div class="kpi"><div class="v">5 topics</div><div class="l">Gas · Elections · Culture · Crypto · Golf</div></div>
 <div class="kpi"><div class="v">≥ $0.10</div><div class="l">Swing-alert threshold, both directions</div></div>
 <div class="kpi"><div class="v">2 chats</div><div class="l">All alerts + high-ROI filtered alerts</div></div>
 <div class="kpi"><div class="v">Demo only</div><div class="l">Mock funds — no real-money trading here</div></div>
</div>

<h2>Explore by topic</h2>
<div class="cards">
 <a class="card" href="topics/gas-prices.html"><div class="t">⛽ Gas Prices</div><p class="small">Gasoline/diesel markets, live chart + alerts.</p></a>
 <a class="card" href="topics/elections.html"><div class="t">🗳️ Elections</div><p class="small">Races and officeholder markets.</p></a>
 <a class="card" href="topics/culture.html"><div class="t">🎬 Culture</div><p class="small">Film, music, awards, entertainment.</p></a>
 <a class="card" href="topics/crypto.html"><div class="t">₿ Crypto</div><p class="small">Bitcoin, Ethereum &amp; friends.</p></a>
 <a class="card" href="topics/golf.html"><div class="t">⛳ Golf</div><p class="small">Tournaments and players.</p></a>
 <a class="card" href="portfolio.html"><div class="t">📊 Portfolio &amp; strategies</div><p class="small">Paper P&amp;L by strategy × topic, CSV export, demo balance.</p></a>
</div>

<div class="panel"><h2>How it works (60 seconds)</h2>
<ol>
<li><strong>Fetch</strong> open markets from the Kalshi demo Trade API (<code>GET /markets</code>) and keep only the five topics above.</li>
<li><strong>Rank</strong> by <code>notional_value_dollars</code> — the highest-dollar markets first.</li>
<li><strong>Poll every 15s</strong> (plus 1-min / 1-hour candlesticks for the chart). Any price step ≥ $0.10 fires both alert chats (★ chat also requires ROI score ≥ 45).</li>
<li><strong>Paper strategies</strong> auto-trade the swings; positions settle at $1/$0 when Kalshi publishes a result (yes/no).</li>
<li><strong>Depth panel</strong> shows contracts available at each price from <code>GET /markets/{ticker}/orderbook</code>.</li>
</ol>
<p class="small">If the demo API cannot be reached from your browser (CORS/network), the dashboard switches to a clearly labelled <strong>SIMULATION</strong> with synthetic prices — never a silent substitution. Retry live any time with the ↻ button.</p>
</div>

<div class="panel"><h2>⚠️ Security first</h2>
<p>A Kalshi demo API private key was pasted into plain chat when this project was requested. <strong>Treat it as compromised: rotate/delete it in Kalshi demo settings and issue a fresh key locally.</strong> This repo contains no keys — only <a href="limitations.html">env-var placeholders</a>. Never commit a PEM file. Details and official key guidance: <a href="https://docs.kalshi.com/getting_started/api_keys" target="_blank" rel="noopener">Kalshi API Keys docs ↗</a>.</p></div>

<div class="panel"><h2>Project suite</h2>
<table><thead><tr><th>System</th><th>Role in this project</th><th>Status</th></tr></thead><tbody>
<tr><td>GitHub + Pages</td><td>Source of truth; this site is served from <code>/docs</code> on <code>main</code></td><td>See <a href="limitations.html">Limitations</a> for deploy record</td></tr>
<tr><td>Vercel</td><td>Server proxy host (keeps demo key server-side, enables real demo orders)</td><td>See Limitations</td></tr>
<tr><td>Supabase</td><td>Postgres schema for markets/ticks/alerts/trades (project <code>zencoryx-kalshi-demo</code>)</td><td>Schema applied — see Limitations</td></tr>
<tr><td>Linear</td><td>Task board mirroring COORDINATION.md</td><td>See Limitations</td></tr>
<tr><td>Notion / Google Docs</td><td>Executive summary + review notes</td><td>See Limitations</td></tr>
<tr><td>Google Sheets</td><td>Trades/strategies log template</td><td>See Limitations</td></tr>
</tbody></table></div>
'''
(ROOT/"index.html").write_text(layout("Home","index.html",index_body))

exec_body=r'''
<h1>Executive Summary — Zencoryx Kalshi Demo</h1>
<p class="lead">Prepared <strong>2026-12-14</strong>. Sources are official Kalshi documentation unless marked otherwise; unverified items are blank/flagged, never inferred.</p>

<div class="panel"><h2>What was asked</h2>
<p>Collect, organize and analyze the Kalshi <strong>demo</strong> environment across GitHub, Vercel, Supabase, Linear, Notion, Google Docs and Google Sheets; build a live dashboard tracking the highest-dollar live events in <strong>gas prices, elections, culture, crypto and golf only</strong>; alert on sudden contract-price swings <strong>≥ $0.10</strong> in either direction via two scrolling chats (all events / high-ROI filter); track events through resolution (yes/no); automate simulated trades to test strategies; track demo portfolio performance, categorize trades and derive strategies; chart price vs time (seconds/minutes/hours) with liquidity/depth; publish everything as a clean GitHub Pages site with per-row official sources and a Flagged-for-Review page. No manual input required from the requester.</p></div>

<div class="panel"><h2>What exists now</h2>
<table><thead><tr><th>Deliverable</th><th>Where</th><th>Official source / verification</th></tr></thead><tbody>
<tr><td>Live dashboard (markets ranked by <code>notional_value_dollars</code>, 15s polling, auto live→simulation fallback with badge)</td><td><a href="dashboard.html">Dashboard</a></td><td><a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener">Get Markets ↗</a> · fields verified in full response schema</td></tr>
<tr><td>Two scrolling alert chats (all / high-ROI ≥45) for ≥ $0.10 swings, with context links</td><td><a href="dashboard.html">Dashboard</a></td><td>Threshold + ROI formula are project-defined (stated on page); links = market <code>settlement_sources</code> / rules from <a href="https://docs.kalshi.com/api-reference/events/get-events" target="_blank" rel="noopener">Get Events ↗</a></td></tr>
<tr><td>Price chart X=time (seconds/minutes/hours views), Y=price $0–$1, ≥$0.10 step markers</td><td><a href="dashboard.html">Dashboard</a></td><td><a href="https://docs.kalshi.com/api-reference/market/get-market-candlesticks" target="_blank" rel="noopener">Candlesticks ↗</a> (1-min minimum period per official docs; seconds view = poll ticks)</td></tr>
<tr><td>Order-book depth (contracts per price, YES+NO bids)</td><td><a href="dashboard.html">Dashboard</a></td><td><a href="https://docs.kalshi.com/api-reference/market/get-market-orderbook" target="_blank" rel="noopener">Get Market Orderbook ↗</a></td></tr>
<tr><td>Topic pages (5) + combined dashboard, topics kept separate</td><td><a href="topics/gas-prices.html">Gas</a> · <a href="topics/elections.html">Elections</a> · <a href="topics/culture.html">Culture</a> · <a href="topics/crypto.html">Crypto</a> · <a href="topics/golf.html">Golf</a></td><td>Topic assignment = project keyword heuristic (<span class="unverified">unverified by Kalshi</span> → Flagged F-03)</td></tr>
<tr><td>Resolutions tracker (settled markets, result yes/no)</td><td><a href="dashboard.html">Dashboard</a></td><td><a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener">Get Markets status=settled ↗</a>; <code>result: "yes"</code> in official schema</td></tr>
<tr><td>Automated paper strategies (momentum/fade/longshot/favorite), P&amp;L by strategy × topic, CSV export</td><td><a href="portfolio.html">Portfolio</a></td><td>Project-defined rules (documented on page); seeded in Supabase <code>strategies</code> table</td></tr>
<tr><td>Demo-account execution path (balance/orders via signed server proxy)</td><td><a href="dashboard.html">Dashboard</a> (gated buttons)</td><td><a href="https://docs.kalshi.com/getting_started/api_keys" target="_blank" rel="noopener">API keys/signing ↗</a> · <a href="https://docs.kalshi.com/api-reference/orders/create-order-v2" target="_blank" rel="noopener">Create Order V2 ↗</a> · <a href="https://docs.kalshi.com/api-reference/portfolio/get-balance" target="_blank" rel="noopener">Balance ↗</a></td></tr>
<tr><td>Server proxy (Node, zero dependencies) serving site + signing orders server-side</td><td><code>server/server.js</code> in repo; Vercel host</td><td>Hosts per <a href="https://docs.kalshi.com/getting_started/api_environments" target="_blank" rel="noopener">API Environments ↗</a></td></tr>
<tr><td>Supabase schema (markets, ticks, alerts, strategies, trades, snapshots + views)</td><td>Project <code>zencoryx-kalshi-demo</code> (ref in Limitations)</td><td>Field names mirror official Market schema above</td></tr>
<tr><td>Coordination board, limitations log, flagged page, sources page</td><td><a href="limitations.html">Limitations</a> · <a href="flagged.html">Flagged</a> · <a href="sources.html">Sources</a> · repo <code>COORDINATION.md</code></td><td>Every row links an official source or is marked unverified</td></tr>
</tbody></table></div>

<div class="panel"><h2>Key facts (verified)</h2>
<table><thead><tr><th>Fact</th><th>Value</th><th>Official source</th></tr></thead><tbody>
<tr><td>Demo REST (recommended)</td><td><code>https://external-api.demo.kalshi.co/trade-api/v2</code></td><td><a href="https://docs.kalshi.com/getting_started/api_environments" target="_blank" rel="noopener">Environments ↗</a> · <a href="https://docs.kalshi.com/getting_started/demo_env" target="_blank" rel="noopener">Demo env ↗</a></td></tr>
<tr><td>Demo REST (also supported)</td><td><code>https://demo-api.kalshi.co/trade-api/v2</code></td><td>Same official pages</td></tr>
<tr><td>Demo WebSocket (recommended)</td><td><code>wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2</code></td><td>Same official pages</td></tr>
<tr><td>Demo WebSocket (also supported)</td><td><code>wss://demo-api.kalshi.co/trade-api/ws/v2</code></td><td>Same official pages</td></tr>
<tr><td>Demo = mock funds; keys not shared with production</td><td>Separate demo/production credentials</td><td><a href="https://docs.kalshi.com/getting_started/demo_env" target="_blank" rel="noopener">Demo env ↗</a></td></tr>
<tr><td>Signing (Ed25519)</td><td>Base64 Ed25519 over <code>timestamp + METHOD + path</code> (path excludes query string); headers <code>KALSHI-ACCESS-KEY/-TIMESTAMP/-SIGNATURE</code>; timestamp tolerance 30s</td><td><a href="https://docs.kalshi.com/getting_started/api_keys" target="_blank" rel="noopener">API Keys ↗</a></td></tr>
<tr><td>Market price/size fields</td><td>Fixed-point dollar strings (<code>yes_bid_dollars</code> etc.) and <code>_fp</code> quantities; <code>notional_value_dollars</code>, <code>volume_24h_fp</code>, <code>result</code></td><td><a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener">Get Markets ↗</a></td></tr>
<tr><td>Order book shape</td><td>Bids only: <code>orderbook_fp.yes_dollars / no_dollars</code> = [price, qty] levels; YES bid X ≡ NO ask 1−X</td><td><a href="https://docs.kalshi.com/api-reference/market/get-market-orderbook" target="_blank" rel="noopener">Orderbook ↗</a></td></tr>
<tr><td>Candlestick periods</td><td>1, 60 or 1440 minutes only</td><td><a href="https://docs.kalshi.com/api-reference/market/get-market-candlesticks" target="_blank" rel="noopener">Candlesticks ↗</a></td></tr>
<tr><td>Create order</td><td><code>POST /portfolio/events/orders</code> (V2): <code>ticker, side bid|ask, count, price</code> strings; legacy endpoint deprecating</td><td><a href="https://docs.kalshi.com/api-reference/orders/create-order-v2" target="_blank" rel="noopener">Create Order V2 ↗</a></td></tr>
<tr><td>WebSocket auth</td><td>Connection requires API-key handshake headers even for public channels</td><td><a href="https://docs.kalshi.com/websockets/websocket-connection" target="_blank" rel="noopener">WS Connection ↗</a></td></tr>
</tbody></table></div>

<div class="panel"><h2>Known limits &amp; immediate next steps</h2>
<ul>
<li><strong>Rotate the pasted demo key</strong> (see security notice on Home) before enabling live demo orders.</li>
<li>GitHub Pages is static: real demo orders + WebSocket signing require the Vercel/Node proxy with env-only credentials.</li>
<li>Topic classification and the ROI score are project heuristics — review flagged items F-03/F-04 before trusting the ★ filter.</li>
<li>Supabase schema is applied; wiring the server to persist ticks/trades there is the next integration step (browser paper trades currently live in localStorage).</li>
<li>Full limitation log with resolutions attempted: <a href="limitations.html">Limitations</a>. Unverified/problem items: <a href="flagged.html">Flagged for Review</a>.</li>
</ul>
<p class="small">This summary is an operations/analytics tool for the demo environment — not financial advice.</p></div>
'''
(ROOT/"executive-summary.html").write_text(layout("Executive Summary","executive-summary.html",exec_body))
print("index+exec built")

limitations_body=r'''
<h1>Limitations of connected tools — manual review log</h1>
<p class="lead">Each connected system was probed live on 2026-12-14. “Resolution attempted” records what was tried; unresolved items also appear on the <a href="flagged.html">Flagged for Review</a> page and do not block the site.</p>

<div class="panel"><h2>Kalshi demo API</h2>
<table><thead><tr><th>#</th><th>Limitation</th><th>Impact</th><th>Resolution attempted</th><th>Status</th></tr></thead><tbody>
<tr><td>L-01</td><td>Sandbox outbound network blocks <code>*.kalshi.co</code> hosts (TLS EOF; allowlist = GitHub/npm/PyPI). Live prices could not be sampled from the build sandbox.</td><td>Dashboard verification here used official docs; live fetch is attempted from the user’s browser / Vercel instead, with labelled simulation fallback.</td><td>Tried REST hosts (both demo hosts) via Python/curl — blocked. Verified all endpoints/fields in official docs via fetch tools. Added auto-fallback + “Retry live”.</td><td><span class="unverified">OPEN — verify in your browser</span></td></tr>
<tr><td>L-02</td><td>GitHub Pages is static: no server, so request signing (private key) and WebSocket handshake auth cannot run there. Official docs require API-key headers for the WS connection even for public channels.</td><td>Pages build: polling + paper trading only; demo orders disabled.</td><td>Built optional Node proxy (<code>server/server.js</code>) + Vercel deployment path; buttons enable only when proxy reports configured.</td><td>Mitigated (proxy) · WS streaming still roadmap</td></tr>
<tr><td>L-03</td><td>Candlesticks minimum period is 1 minute (official). A true “seconds” candlestick series does not exist.</td><td>Seconds view uses 15s poll ticks instead.</td><td>Implemented poll-tick series for seconds view; minutes/hours use candlesticks.</td><td>Worked around</td></tr>
<tr><td>L-04</td><td>Topic taxonomy: Kalshi event <code>category</code>/series do not map 1:1 to the five requested topics (gas/elections/culture/crypto/golf).</td><td>Some markets may be mis-classified or missed.</td><td>Keyword classifier over title/subtitle/series/category; every row links its API record for manual correction.</td><td><span class="unverified">OPEN — needs review (F-03)</span></td></tr>
<tr><td>L-05</td><td>REST market responses are cached server-side and can lag by seconds (official docs); balance endpoint has its own 1–5/s rate bucket.</td><td>Alerts are poll-based (~15s), not tick-instant.</td><td>Poll cadence chosen accordingly; WS streaming is the documented upgrade path.</td><td>Accepted for v1</td></tr>
<tr><td>L-06</td><td>🔴 Private key was pasted in chat. Anyone with the transcript may hold it.</td><td>Demo account behind that key must be treated as compromised.</td><td>Key NOT committed to repo (verified by grep); <code>.env.example</code> placeholders only; rotation instructions in exec summary.</td><td><span class="unverified">OPEN — user must rotate (F-01)</span></td></tr>
</tbody></table></div>

<div class="panel"><h2>GitHub</h2>
<table><thead><tr><th>#</th><th>Limitation</th><th>Impact</th><th>Resolution attempted</th><th>Status</th></tr></thead><tbody>
<tr><td>L-07</td><td>Arena <code>github</code> connector slug is unsupported (<code>list_connector_tools</code> → unsupported).</td><td>No connector PR tooling.</td><td>Used authenticated <code>git</code>/<code>gh</code> CLI instead (logged in as repo owner) for push/PR/merge/Pages API.</td><td>Resolved via CLI</td></tr>
<tr><td>L-08</td><td>Repo started as a single README; Pages was not enabled.</td><td>Site would not be live.</td><td>Enabled Pages from <code>/docs</code> on <code>main</code> after merge via <code>gh api</code> (recorded in COORDINATION.md).</td><td>See deploy record in COORDINATION.md</td></tr>
<tr><td>L-09</td><td>Branch prescription conflict: task text wants <code>session-&lt;id&gt;/&lt;task&gt;</code> branches; Arena pins this session to <code>arena/7fdb913a-zencoryx1</code> and forbids creating/switching branches.</td><td>Parallel-session protocol adapted (single-branch + coordination board).</td><td>Logged in COORDINATION.md (F-08); PR merges the pinned branch to main.</td><td>Noted</td></tr>
</tbody></table></div>

<div class="panel"><h2>Vercel</h2>
<table><thead><tr><th>#</th><th>Limitation</th><th>Impact</th><th>Resolution attempted</th><th>Status</th></tr></thead><tbody>
<tr><td>L-10</td><td>Connector expected a wrapped <code>input</code> object but validator wanted flat args (<code>list_projects</code> rejected wrapped call).</td><td>First probe failed.</td><td>Retried with flat arguments per validator message.</td><td>Resolved</td></tr>
<tr><td>L-11</td><td>Account shows <code>limited: true</code> on authenticated user.</td><td>Project creation/deploy may be capped.</td><td>Attempted project + deployment; outcome recorded below in suite table.</td><td>See Resolution log</td></tr>
</tbody></table></div>

<div class="panel"><h2>Supabase</h2>
<table><thead><tr><th>#</th><th>Limitation</th><th>Impact</th><th>Resolution attempted</th><th>Status</th></tr></thead><tbody>
<tr><td>L-12</td><td>Pre-existing project <code>zencoryx-kalshi-demo</code> had zero migrations/tables.</td><td>None — clean slate.</td><td>Applied <code>zencoryx_kalshi_demo</code> migration (topics/markets/ticks/alerts/strategies/trades/snapshots/views, RLS public-read).</td><td>Resolved — verified strategies seeded</td></tr>
<tr><td>L-13</td><td>Browser paper trades persist in localStorage only; Supabase writer (server) not yet wired, so ticks/trades do not yet stream into Postgres automatically.</td><td>History is per-browser until writer lands.</td><td>Schema + CSV export ready; server writer is roadmap item (documented on Dashboard).</td><td><span class="unverified">OPEN (F-06)</span></td></tr>
<tr><td>L-14</td><td>Public-read RLS policies expose demo tables to anyone with the project URL (anon key still needs configuration).</td><td>Demo data only — never store keys in these tables.</td><td>Documented; writes restricted to service role by default (no public write policies created).</td><td>Accepted with warning</td></tr>
</tbody></table></div>

<div class="panel"><h2>Linear / Notion / Google Docs &amp; Sheets / Drive</h2>
<table><thead><tr><th>#</th><th>Limitation</th><th>Impact</th><th>Resolution attempted</th><th>Status</th></tr></thead><tbody>
<tr><td>L-15</td><td>Linear workspace had team <code>X24</code> but no Zencoryx project; Notion workspace had no Zencoryx page; Sheets list was empty.</td><td>Suite artifacts had to be created fresh.</td><td>Created via connectors (IDs recorded in Resolution log below).</td><td>See Resolution log</td></tr>
<tr><td>L-16</td><td>Notion top-level page creation needs an OAuth/public integration; internal tokens may return 400.</td><td>Exec-summary page may fail to create at workspace root.</td><td>Attempted; fallback = Google Doc as canonical copy, Notion limitation logged here.</td><td>See Resolution log</td></tr>
<tr><td>L-17</td><td>Google Docs append is text-based; rich tables need separate table calls/index math.</td><td>Doc formatting is plain-but-readable.</td><td>Append in chunks; CSV/Sheet carries tabular data.</td><td>Accepted</td></tr>
</tbody></table></div>

<div class="panel"><h2>Resolution log (suite wiring, 2026-12-14)</h2>
<p class="small">Filled in by the integration session as each external artifact is created/verified. Absence of an ID = not (yet) created or failed — see Flagged page.</p>
<div id="suite-log">
<table><thead><tr><th>System</th><th>Artifact</th><th>ID / URL</th><th>Verified</th></tr></thead><tbody>
<tr><td>Supabase</td><td>Project + schema migration</td><td><code>zencoryx-kalshi-demo</code> ref <code>feaxzaenefobyfiuyyur</code></td><td>Yes — strategies query returned 4 rows</td></tr>
<tr><td>Linear</td><td>Project + issues</td><td id="log-linear"><a href="https://linear.app/x2412/issue/X24-3/t1-t4-dashboard-proxy-schema-site-session-7fdb913a" target="_blank" rel="noopener">Project 5f64bdaa… + X24-3/X24-4</a></td><td>Yes — created/verified this session</td></tr>
<tr><td>Notion</td><td>Executive summary page</td><td id="log-notion"><a href="https://app.notion.com/p/Zencoryx-Kalshi-Demo-Executive-Summary-436f5ba34326814aa064c6627d66767d" target="_blank" rel="noopener">436f5ba3-4326-814a-a064-c6627d66767d</a></td><td>Yes — created/verified this session</td></tr>
<tr><td>Google Docs</td><td>Executive summary doc</td><td id="log-gdoc">Document ID 1DIruLbtW4ej1F3rNzCuUNzAV9RxqHevJ1b5gXUWKnRc (title: Zencoryx Kalshi Demo — Executive Summary)</td><td>Yes — created/verified this session</td></tr>
<tr><td>Google Sheets</td><td>Trades &amp; strategies log</td><td id="log-gsheet"><a href="https://docs.google.com/spreadsheets/d/1H3TVotpu3ciXXw7vUGMbwI3FNK_SPKVknZRLbv0TDCI/edit" target="_blank" rel="noopener">1H3TVotpu3ciXXw7vUGMbwI3FNK_SPKVknZRLbv0TDCI</a> (Strategies + Trades Log written)</td><td>Yes — created/verified this session</td></tr>
<tr><td>Vercel</td><td>Proxy project + deployment</td><td id="log-vercel">Project prj_93Yj4VUtFFaewUarf72GsCJvTVgC · preview dpl_4C51kGUyrC1EPjFA4yLbGwRJcNob (zencoryx-kalshi-demo-57y9brx2w-vercx.vercel.app); static mirror of /docs — Node proxy runs via server/server.js</td><td>Yes — created/verified this session</td></tr>
<tr><td>GitHub Pages</td><td>Live site (<code>/docs</code> on main)</td><td id="log-pages">pending</td><td>pending</td></tr>
</tbody></table></div>
</div>
'''
(ROOT/"limitations.html").write_text(layout("Limitations","limitations.html",limitations_body))

flagged_body=r'''
<h1>🚩 Flagged for Review</h1>
<p class="lead">Problem, unverified and needs-review items. Per project rules these <strong>do not block</strong> the merge or the live site — review after launch and request changes. Values that could not be confirmed from an official source are left blank, never inferred.</p>
<div class="panel"><table><thead><tr><th>ID</th><th>Item</th><th>Why flagged</th><th>Official source / evidence</th><th>Requested action</th></tr></thead><tbody>
<tr><td>F-01</td><td>🔴 Demo API private key pasted in chat</td><td>Key must be treated as compromised. It was <strong>not</strong> written to the repo (grep-verified), but transcript holders may have it.</td><td><a href="https://docs.kalshi.com/getting_started/api_keys" target="_blank" rel="noopener">Kalshi API Keys ↗</a> (store securely; not retrievable later)</td><td>Rotate/delete that key at demo.kalshi.co; issue a fresh keypair locally into server env only.</td></tr>
<tr><td>F-02</td><td>Live demo prices not sampled during build</td><td>Sandbox network blocks <code>*.kalshi.co</code> (TLS EOF). Dashboard tries live from your browser/Vercel and labels simulation clearly.</td><td><a href="https://docs.kalshi.com/getting_started/api_environments" target="_blank" rel="noopener">Demo hosts ↗</a></td><td>Open Dashboard in a normal browser; confirm LIVE badge; note any CORS failures here.</td></tr>
<tr><td>F-03</td><td>Topic classification (gas/elections/culture/crypto/golf)</td><td>Project keyword heuristic over API fields; Kalshi does not certify these five buckets.</td><td>Per-row API links on Dashboard; <a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener">Get Markets ↗</a></td><td>Spot-check rows per topic; report mis-classified tickers for keyword tuning.</td></tr>
<tr><td>F-04</td><td>High-ROI score/threshold (≥45)</td><td>Project model invented for this dashboard — not a Kalshi metric, not backtested.</td><td>Formula documented on Dashboard; no official source claimed</td><td>Review formula/weights before using ★ chat for decisions.</td></tr>
<tr><td>F-05</td><td>Candlestick response field mapping</td><td>Defensive mapping (<code>price.close_dollars</code> variants) — live candle payload could not be sampled from sandbox.</td><td><a href="https://docs.kalshi.com/api-reference/market/get-market-candlesticks" target="_blank" rel="noopener">Candlesticks docs ↗</a></td><td>If Minutes/Hours chart is empty live, capture one API response and report fields.</td></tr>
<tr><td>F-06</td><td>Supabase persistence writer not wired</td><td>Schema applied; browser paper trades are localStorage-only, CSV-exportable.</td><td>Repo <code>supabase/migrations/</code>; <a href="limitations.html">Limitations L-13</a></td><td>Approve next step: server-side tick/alert/trade writer.</td></tr>
<tr><td>F-07</td><td>WebSocket streaming not enabled in UI</td><td>WS handshake requires signed headers — only possible via server proxy.</td><td><a href="https://docs.kalshi.com/websockets/websocket-connection" target="_blank" rel="noopener">WS Connection ↗</a></td><td>Roadmap after proxy credentials configured.</td></tr>
<tr><td>F-08</td><td>Branch protocol deviation</td><td>Task text asks for <code>session-&lt;id&gt;/&lt;task&gt;</code> branches; Arena pins <code>arena/7fdb913a-zencoryx1</code>.</td><td><code>COORDINATION.md</code> in repo</td><td>No action — single integration branch used, then PR to main.</td></tr>
<tr><td>F-09</td><td>“Caused by” context links on spikes</td><td>Alerts link official settlement sources/rules; causality vs news cannot be verified from Kalshi alone.</td><td>Event <code>settlement_sources</code> schema: <a href="https://docs.kalshi.com/api-reference/events/get-events" target="_blank" rel="noopener">Get Events ↗</a></td><td>Treat links as “possible context”, verify externally before acting.</td></tr>
<tr><td>F-10</td><td>Demo market web URLs</td><td>Per-market API links are used (verified host). Human-readable demo.kalshi.co market URLs were not verified, so they are not linked.</td><td><a href="https://docs.kalshi.com/getting_started/demo_env" target="_blank" rel="noopener">Demo env ↗</a></td><td>Add web links only after verifying URL pattern on demo.kalshi.co.</td></tr>
</tbody></table></div>
'''
(ROOT/"flagged.html").write_text(layout("Flagged for Review","flagged.html",flagged_body))

sources_body=r'''
<h1>Sources &amp; verification</h1>
<p class="lead">Rule for this site: every factual market/API row links an official source. Anything unconfirmable stays blank and is flagged. Verified 2026-12-14 against official Kalshi documentation.</p>
<div class="panel"><table><thead><tr><th>Claim / field used in app</th><th>Official source</th><th>How verified</th></tr></thead><tbody>
<tr><td>Demo REST hosts (recommended + also-supported), demo WS hosts</td><td><a href="https://docs.kalshi.com/getting_started/api_environments" target="_blank" rel="noopener">API Environments ↗</a> · <a href="https://docs.kalshi.com/getting_started/demo_env" target="_blank" rel="noopener">Demo Environment ↗</a></td><td>Fetched/read official pages 2026-12-14</td></tr>
<tr><td>Demo = mock funds; credentials separate from production; prices may not reflect real markets</td><td><a href="https://docs.kalshi.com/getting_started/demo_env" target="_blank" rel="noopener">Demo Environment ↗</a></td><td>Read official page</td></tr>
<tr><td><code>GET /markets</code> params (status=open/settled…), fields incl. <code>yes_bid_dollars, last_price_dollars, volume_24h_fp, notional_value_dollars, result, settlement_sources (via events)</code>, paging/cursor</td><td><a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener">Get Markets ↗</a></td><td>Full response schema read</td></tr>
<tr><td><code>GET /events</code> fields incl. <code>settlement_sources[{name,url}], category, series_ticker</code></td><td><a href="https://docs.kalshi.com/api-reference/events/get-events" target="_blank" rel="noopener">Get Events ↗</a></td><td>Full response schema read</td></tr>
<tr><td><code>GET /markets/{ticker}/orderbook</code> → <code>orderbook_fp.{yes,no}_dollars</code> [price,qty], bids-only semantics</td><td><a href="https://docs.kalshi.com/api-reference/market/get-market-orderbook" target="_blank" rel="noopener">Get Market Orderbook ↗</a></td><td>Schema + description read</td></tr>
<tr><td>Candlesticks <code>GET /series/{s}/markets/{t}/candlesticks</code>, periods 1/60/1440 min, ts in seconds, ≤5000 periods</td><td><a href="https://docs.kalshi.com/api-reference/market/get-market-candlesticks" target="_blank" rel="noopener">Get Market Candlesticks ↗</a></td><td>Official search excerpt + docs</td></tr>
<tr><td>Signing: Ed25519 over <code>ts+METHOD+path</code> (no query), base64; RSA-PSS alt; 30s ts tolerance; headers</td><td><a href="https://docs.kalshi.com/getting_started/api_keys" target="_blank" rel="noopener">API Keys ↗</a></td><td>Full page read incl. JS sample</td></tr>
<tr><td><code>GET /portfolio/balance</code> → <code>balance_dollars, portfolio_value_dollars</code>; own rate bucket</td><td><a href="https://docs.kalshi.com/api-reference/portfolio/get-balance" target="_blank" rel="noopener">Get Balance ↗</a></td><td>Schema + description read</td></tr>
<tr><td><code>POST /portfolio/events/orders</code> V2 body (<code>ticker, client_order_id, side bid|ask, count, price</code>)</td><td><a href="https://docs.kalshi.com/api-reference/orders/create-order-v2" target="_blank" rel="noopener">Create Order V2 ↗</a></td><td>Official docs search result (docs.kalshi.com)</td></tr>
<tr><td>WS: single connection, subscribe commands, auth required in handshake</td><td><a href="https://docs.kalshi.com/websockets/websocket-connection" target="_blank" rel="noopener">WebSocket Connection ↗</a></td><td>Read connection page</td></tr>
<tr><td>REST responses may lag seconds; use WS for current state</td><td><a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener">Get Markets ↗</a> (caching note)</td><td>Read on page</td></tr>
<tr><td>Historical cutoff for settled markets/candlesticks</td><td><a href="https://docs.kalshi.com/getting_started/historical_data" target="_blank" rel="noopener">Historical Data ↗</a></td><td>Official docs search excerpt</td></tr>
<tr><td>Topic buckets (gas/elections/culture/crypto/golf) &amp; ROI score</td><td><span class="unverified">No official source — project-defined</span></td><td>Formula + keywords documented on Dashboard; flagged F-03/F-04</td></tr>
<tr><td>Cause of a price spike (news/events)</td><td><span class="unverified">Unverified</span> — only settlement-source/rule links shown</td><td>Flagged F-09</td></tr>
<tr><td>Live demo prices at build time</td><td>— <span class="unverified">blank/unverified (sandbox network block)</span></td><td>Flagged F-02; browser live test required</td></tr>
</tbody></table></div>
<p class="small">Third-party articles were used only to locate official pages, never as evidence. All evidence links above point to docs.kalshi.com.</p>
'''
(ROOT/"sources.html").write_text(layout("Sources","sources.html",sources_body))
print("limitations+flagged+sources built")
