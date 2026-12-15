#!/usr/bin/env python3
"""Generate the canonical static GitHub Pages site from verified snapshot data.

The generator intentionally writes source-linked tables only. Legacy HTML pages
from parallel sessions become alias pages with no unsourced table rows.
"""
from __future__ import annotations

import html
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT_ROOT = ROOT / 'audit'
DATA = json.loads((ROOT / 'data' / 'verified-snapshot.json').read_text())

DOCS = {
    'environments': 'https://docs.kalshi.com/getting_started/api_environments',
    'demo': 'https://docs.kalshi.com/getting_started/demo_env',
    'market_data': 'https://docs.kalshi.com/getting_started/quick_start_market_data',
    'auth': 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
    'keys': 'https://docs.kalshi.com/getting_started/api_keys',
    'ws': 'https://docs.kalshi.com/getting_started/quick_start_websockets',
    'orderbook': 'https://docs.kalshi.com/getting_started/orderbook_responses',
    'markets_api': 'https://docs.kalshi.com/api-reference/market/get-markets',
    'market_api': 'https://docs.kalshi.com/api-reference/market/get-market',
    'orderbook_api': 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
    'candles_api': 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
    'events_api': 'https://docs.kalshi.com/api-reference/events/get-events',
    'pages': 'https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site',
    'pages_api': 'https://docs.github.com/en/rest/pages/pages',
    'pages_docs': 'https://docs.github.com/en/pages',
    'vercel_projects': 'https://vercel.com/docs/projects',
    'vercel_env': 'https://vercel.com/docs/environment-variables',
    'vercel_deployments': 'https://vercel.com/docs/deployments/environments',
    'supabase_rls': 'https://supabase.com/docs/guides/database/postgres/row-level-security',
    'supabase_api': 'https://supabase.com/docs/guides/api/securing-your-api',
    'linear_projects': 'https://linear.app/docs/projects',
    'linear_api': 'https://linear.app/docs/api-and-webhooks',
    'notion_api': 'https://developers.notion.com/guides/get-started/quick-start',
    'gdocs_api': 'https://developers.google.com/docs/api/how-tos/move-text',
    'gsheets_api': 'https://developers.google.com/sheets/api/guides/values',
    'gslides_api': 'https://developers.google.com/slides/api/guides/overview',
    'gdrive_api': 'https://developers.google.com/drive/api/guides/search-files',
    'repo': 'https://github.com/itchywonton558-del/Zencoryx1',
    'site': 'https://itchywonton558-del.github.io/Zencoryx1/'
}

NAV = [
    ('Overview', 'index.html'),
    ('Dashboard', 'dashboard.html'),
    ('Gas', 'pages/gas-prices.html'),
    ('Elections', 'pages/elections.html'),
    ('Culture', 'pages/culture.html'),
    ('Crypto', 'pages/crypto.html'),
    ('Golf', 'pages/golf.html'),
    ('Summary', 'pages/executive-summary.html'),
    ('Sources', 'pages/sources.html'),
    ('Connections', 'pages/connections.html'),
    ('Verification', 'pages/verification.html'),
    ('Flagged', 'pages/flagged-review.html'),
]

TOPIC_FILES = {
    'gas prices': 'gas-prices.html',
    'elections': 'elections.html',
    'culture': 'culture.html',
    'crypto': 'crypto.html',
    'golf': 'golf.html',
}
ICONS = {'gas prices': '⛽', 'elections': '▤', 'culture': '✦', 'crypto': '₿', 'golf': '⛳'}


def e(value) -> str:
    return html.escape(str(value if value is not None else ''), quote=True)


def a(url: str, label: str, cls: str = '') -> str:
    class_attr = f' class="{e(cls)}"' if cls else ''
    return f'<a{class_attr} href="{e(url)}" target="_blank" rel="noopener">{e(label)}</a>'


def src(url: str, label: str = 'Official source') -> str:
    return a(url, label, 'source-link')


def blank(value) -> str:
    return e(value) if value not in (None, '') else '<span class="blank">—</span>'


def table(headers, rows) -> str:
    head = ''.join(f'<th>{e(h)}</th>' for h in headers)
    body = ''.join(f'<tr>{"".join(f"<td>{cell}</td>" for cell in row)}</tr>' for row in rows)
    return f'<div class="table-wrap"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'


def nav_html(prefix: str, active: str = '') -> str:
    links = []
    for label, rel in NAV:
        cls = ' class="active"' if active == label else ''
        links.append(f'<a{cls} href="{e(prefix + rel)}">{e(label)}</a>')
    return ''.join(links)


def page(title: str, body: str, prefix: str, active: str = '', extra_head: str = '', scripts: str = '', alias: bool = False) -> str:
    main_class = ' class="alias"' if alias else ''
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Source-linked Kalshi demo market monitor for gas prices, elections, culture, crypto and golf.">
<title>{e(title)} — Kalshi Demo Desk</title>
<link rel="stylesheet" href="{e(prefix + 'assets/site.css')}">
{extra_head}
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header class="site-header"><div class="wrap">
<div class="brand"><span>K</span> KALSHI / DEMO DESK</div>
<nav class="primary" aria-label="Primary navigation">{nav_html(prefix, active)}</nav>
</div></header>
<main id="content"{main_class}>
{body}
</main>
<footer class="footer">
<span>Demo environment · verified snapshots · not investment advice · no private key stored</span>
<span>{a(DOCS['repo'], 'Repository', '')} · {a(DOCS['pages'], 'GitHub Pages docs', '')} · {a(DOCS['keys'], 'Key security', '')}</span>
</footer>
{scripts}
</body>
</html>
'''


def write(path: str, content: str) -> None:
    target = OUTPUT_ROOT / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content)


def landing() -> str:
    cards = []
    for topic, filename in TOPIC_FILES.items():
        cards.append(f'''<a class="card topic-card" href="pages/{e(filename)}">
<div class="icon">{ICONS[topic]}</div><h3>{e(topic.title())}</h3>
<p>Verified series, active market snapshot, source links, and clearly blank unverified fields.</p>
<span class="source-link">Open category →</span></a>''')
    body = f'''
<section class="hero">
<div class="hero-main">
<div class="eyebrow">Kalshi demo · source-linked market monitor</div>
<h1>See the move. Verify the source.</h1>
<p class="lead">A clean source-linked audit dashboard for gas prices, elections, culture, crypto, and golf. It tracks observed contract prices, ≥ $0.10 swings, order-book depth, resolution state, and deterministic simulated strategy backtests—without inventing market data or exposing a private key.</p>
<div class="badges"><span class="badge">Demo only</span><span class="badge">Verified REST snapshot</span><span class="badge warn">No authenticated WebSocket</span><span class="badge danger">Private key flagged</span></div>
<div class="button-row"><a class="btn" href="dashboard.html">Open dashboard</a><a class="btn secondary" href="pages/flagged-review.html">Flagged for Review</a></div>
</div>
<aside class="hero-side">
<h2>Data honesty</h2>
<p>Every value shown in a table comes from an official Kalshi demo API response or official documentation. Dollar volume, account balance, positions, second-level prices, ROI model scores, and causal news attribution are left blank when they cannot be verified.</p>
<p class="small muted">Snapshot: <span class="mono">{e(DATA['meta']['generatedAt'])}</span></p>
{src(DOCS['market_data'], 'Public market-data docs')}
</aside>
</section>
<section class="section"><h2>Five focused topics</h2><p class="muted">Topics stay separate; events within a topic remain grouped.</p><div class="grid five">{''.join(cards)}</div></section>
<section class="section grid two">
<div class="card"><h2>What is included</h2><ul class="clean">
<li>Simplified price chart with time on X and YES contract price on Y.</li>
<li>Two scrolling streams: all ≥ $0.10 swings and a transparent heuristic watchlist.</li>
<li>Order-book snapshot with contracts available at each verified price level.</li>
<li>Resolution tracker with YES / NO outcomes and blank outcomes for active markets.</li>
<li>Deterministic simulated trades categorized by strategy; no real orders are sent.</li>
</ul>{src(DATA['chart']['documentation'], 'Candlestick docs')}</div>
<div class="card"><h2>What is not claimed</h2><ul class="clean">
<li>No live WebSocket connection or second-level tick stream.</li>
<li>No demo-account balance, positions, fills, or order execution.</li>
<li>No validated high-ROI model or causal explanation for a price jump.</li>
<li>No dollar-volume ranking; only reported contract volume is available.</li>
<li>No private key in browser code, repository, connected apps, or deployment.</li>
</ul>{src(DOCS['keys'], 'Kalshi key guidance')}</div>
</section>
<div class="notice warn"><strong>Flagged items do not block the site.</strong> See the {a('pages/flagged-review.html', 'Flagged for Review page', '')} for security, data, deployment, and connected-tool limitations.</div>
'''
    return page('Overview', body, '', 'Overview')


def dashboard() -> str:
    body = '''
<section class="hero"><div class="hero-main">
<div class="eyebrow">Interactive dashboard · verified snapshot</div>
<h1>Market overview</h1>
<p class="lead">Source-linked Kalshi demo data with a simplified chart, two alert streams, liquidity, resolutions, and simulated strategy analysis. Direct public REST refresh is optional; no authenticated account data is loaded.</p>
<div class="status-line" id="feed-status"><span class="dot"></span><span>Loading verified snapshot…</span></div>
<p class="small muted">Snapshot: <span id="snapshot-time" class="mono"></span> · API root: <span id="snapshot-base" class="mono"></span></p>
<p class="small muted" id="snapshot-note"></p>
</div><aside class="hero-side">
<h2>Safety status</h2>
<p><span class="badge danger">F-01</span> The private key from the original request is excluded and must be rotated/revoked before authenticated use.</p>
<p><span class="badge warn">Read only</span> This page never signs requests and never submits orders.</p>
<p><span class="badge plain">Blank values</span> Unverified fields remain blank and are flagged.</p>
</aside></section>

<div class="metric-grid">
<div class="metric"><label>Tracked active markets</label><strong id="market-count">—</strong></div>
<div class="metric"><label>Requested topics</label><strong id="topic-count">—</strong></div>
<div class="metric"><label>Verified ≥ $0.10 swings</label><strong id="alert-count">—</strong></div>
<div class="metric"><label>Simulated P&amp;L</label><strong id="sim-pnl">—</strong></div>
</div>

<section class="card section">
<h2>Optional public refresh</h2>
<p class="muted">These controls fetch public market data only. If browser CORS blocks the request, the verified snapshot remains visible and the error is shown. A read-only relay URL is optional.</p>
<div class="toolbar">
<button class="btn" id="refresh-markets" type="button">↻ Refresh public markets</button>
<input type="url" id="relay-url" size="52" placeholder="Optional read-only relay URL (…/api/kalshi.js?path=)" aria-label="Optional read-only relay URL">
<span class="small muted">No key material is accepted here.</span>
</div>
</section>

<section class="card section">
<div class="card" style="box-shadow:none;border:0;padding:0"><h2>Contract price movement</h2><p class="muted">X axis = time; Y axis = YES contract price $0–$1. Verified daily candlestick closes are loaded by default. Seconds are not supported by the official REST candlestick endpoint.</p></div>
<div class="chart-controls" aria-label="Chart interval">
<button type="button" data-range="seconds">Seconds</button>
<button type="button" data-range="minutes">Minutes</button>
<button type="button" data-range="hours">Hours</button>
<button type="button" data-range="days" class="active">Days (verified)</button>
<span id="chart-source"></span>
</div>
<div class="chart-shell" id="chart-shell"><canvas id="price-chart" aria-label="Price history chart"></canvas><div class="chart-empty" id="chart-empty"></div></div>
<h3 style="margin-top:1rem">Verified chart points</h3>
<div class="table-wrap"><table><thead><tr><th>Time (UTC)</th><th>Close price</th><th>Source</th></tr></thead><tbody id="chart-rows"></tbody></table></div>
</section>

<section class="section"><h2>Two scrolling alert streams</h2><p class="muted">All-events stream uses observed changes ≥ $0.10. The selective stream is a transparent heuristic watchlist, not a validated high-ROI model. Context links are not causal claims.</p>
<div class="feed-grid">
<div class="card"><h3>All events</h3><div class="feed" id="all-feed"></div></div>
<div class="card"><h3>Model watchlist <span class="tag sim">heuristic</span></h3><div class="feed" id="liked-feed"></div></div>
</div></section>

<section class="section"><h2>Largest observed contract-volume events</h2><p class="muted">Ranked by reported <span class="mono">volume_fp</span> contract count. Official response has no verified dollar-volume field, so that column is intentionally blank and flagged.</p>
<div class="table-wrap"><table><thead><tr><th>Rank</th><th>Topic</th><th>Event / market</th><th>Last YES price</th><th>Contract volume</th><th>Dollar volume</th><th>Status</th><th>Source</th></tr></thead><tbody id="market-rows"></tbody></table></div></section>

<section class="section"><h2>Category / series register</h2><p class="muted">Each requested topic is mapped to an official Kalshi series response; settlement-source links are context only.</p>
<div class="table-wrap"><table><thead><tr><th>Topic</th><th>Series ticker</th><th>Series title</th><th>Official category</th><th>Settlement source</th><th>Source</th></tr></thead><tbody id="series-rows"></tbody></table></div></section>

<section class="section"><h2>≥ $0.10 swing register</h2><p class="muted">Only observed close-price changes from the official candlestick response. Context links may be reviewed alongside a jump; no causal relationship is asserted.</p>
<div class="table-wrap"><table><thead><tr><th>Observed interval</th><th>Market</th><th>Price change</th><th>Delta</th><th>Context (not cause)</th><th>Source</th></tr></thead><tbody id="alert-rows"></tbody></table></div></section>

<section class="section grid two">
<div class="card"><h2>Liquidity / order book</h2><p class="muted">Point-in-time bids from the official orderbook endpoint. Kalshi returns bids only; asks are reciprocal. Dollar liquidity is blank because the response does not provide it.</p>
<div class="table-wrap"><table><thead><tr><th>Side</th><th>Price</th><th>Contracts</th><th>Dollar liquidity</th><th>Source</th></tr></thead><tbody id="orderbook-rows"></tbody></table></div>
<p class="small muted" id="empty-book-note"></p></div>
<div class="card" id="portfolio"><h2>Portfolio &amp; strategy lab</h2><p class="muted">Deterministic simulated backtest computed from verified candlestick closes. These are not exchange fills, demo-account positions, or investment advice.</p>
<p><strong>Demo account value:</strong> <span class="blank">— account sync not configured</span><br><strong>Open positions:</strong> <span class="blank">— account sync not configured</span><br><strong>Simulated trades:</strong> <span id="sim-trade-count">—</span></p>
<div class="table-wrap"><table><thead><tr><th>Strategy</th><th>Simulated trades</th><th>Simulated P&amp;L</th><th>Analysis</th><th>Source</th></tr></thead><tbody id="strategy-rows"></tbody></table></div>
</div></section>

<section class="section" id="strategies"><h2>Simulated trade ledger</h2><p class="muted">One contract per signal, no fees, no slippage, no queue position. Strategy names describe trade type only.</p>
<div class="table-wrap"><table><thead><tr><th>Data tier</th><th>Strategy / type</th><th>Side</th><th>Entry time</th><th>Entry</th><th>Exit</th><th>Simulated P&amp;L</th><th>Status</th><th>Source</th></tr></thead><tbody id="trade-rows"></tbody></table></div></section>

<section class="section"><h2>Resolution tracker</h2><p class="muted">Active events stay open with blank outcomes; finalized markets show the official YES / NO result. No outcome is inferred.</p>
<div class="table-wrap"><table><thead><tr><th>Market ticker</th><th>Topic</th><th>Status</th><th>Outcome</th><th>Settled at</th><th>Source</th></tr></thead><tbody id="resolution-rows"></tbody></table></div></section>
'''
    scripts = '<script>window.KALSHI_RELAY = "";</script>\n<script src="assets/dashboard.js"></script>'
    return page('Dashboard', body, '', 'Dashboard', scripts=scripts)


def category_page(topic: str) -> str:
    filename = TOPIC_FILES[topic]
    series_rows = []
    for s in DATA['categorySeries']:
        if s['topic'] == topic:
            series_rows.append([
                e(s['topic']), f'<span class="mono">{e(s["seriesTicker"])}</span>', e(s['title']), e(s['category']),
                a(s['settlementSource'], 'Official settlement source'), src(s['source'], 'Kalshi series API')
            ])
    market_rows = []
    for m in DATA['markets']:
        if m['topic'] == topic:
            market_rows.append([
                f'<strong>{e(m["title"])}</strong><br><span class="mono">{e(m["ticker"])}</span>',
                f'${e(m["lastPriceDollars"])}', f'${e(m["yesBidDollars"])} / ${e(m["yesAskDollars"])}',
                e(m['volumeFp']), e(m['openInterestFp']), blank(''), f'<span class="tag active">{e(m["status"])}</span>',
                e(m['closeTime']), src(m['source'], 'Kalshi event API')
            ])
    resolution_rows = []
    for r in DATA['resolutions']:
        if r['topic'] == topic:
            outcome = f'<span class="tag {e(r["result"])}">{e(r["result"].upper())}</span>' if r['result'] else blank('')
            resolution_rows.append([
                f'<span class="mono">{e(r["ticker"])}</span>', f'<span class="tag {e(r["status"])}">{e(r["status"])}</span>',
                outcome, blank(r['settledAt']), src(r['source'], 'Kalshi market API')
            ])
    analysis_rows = [
        ['Topic grouping', f'Only {e(topic)} events are shown on this page; other topics are separate.', src(DOCS['events_api'], 'Events API docs')],
        ['Dollar volume', 'Dollar amount is blank because the official market response provides contract volume, not a verified dollar-volume field.', src(DOCS['markets_api'], 'Markets API docs')],
        ['Liquidity', 'Order-book levels are point-in-time bids; dollar liquidity is not inferred.', src(DOCS['orderbook'], 'Orderbook responses')],
        ['Resolution', 'YES / NO outcome is shown only when the official market result field is present.', src(DOCS['market_api'], 'Market API docs')],
    ]
    body = f'''
<section class="hero"><div class="hero-main"><div class="eyebrow">{ICONS[topic]} {e(topic)}</div>
<h1>{e(topic.title())}</h1><p class="lead">Verified Kalshi demo series and market snapshots for this topic. Every table row links to an official source; unavailable values stay blank.</p>
<div class="button-row"><a class="btn" href="../dashboard.html">Back to dashboard</a><a class="btn secondary" href="../pages/flagged-review.html">Review limitations</a></div>
</div><aside class="hero-side"><h2>Topic rule</h2><p>Topics are kept separate. Events in this topic are grouped together, with source links to Kalshi event and market endpoints.</p>{src(DOCS['events_api'], 'Events API docs')}</aside></section>
<section class="section"><h2>Verified category series</h2><p class="muted">Series metadata from the official demo API.</p>{table(['Topic', 'Series ticker', 'Title', 'Category', 'Settlement source', 'Source'], series_rows)}</section>
<section class="section"><h2>Verified markets in this topic</h2><p class="muted">Point-in-time snapshot; prices are YES contract dollars.</p>{table(['Event / market', 'Last', 'YES bid / ask', 'Volume (contracts)', 'Open interest', 'Dollar volume', 'Status', 'Close time', 'Source'], market_rows)}</section>
<section class="section"><h2>Resolution tracker</h2><p class="muted">Blank outcomes are active markets; no result is inferred.</p>{table(['Market ticker', 'Status', 'Outcome', 'Settled at', 'Source'], resolution_rows)}</section>
<section class="section"><h2>Analysis and findings</h2><p class="muted">Source-linked findings for this category.</p>{table(['Area', 'Finding', 'Official source'], analysis_rows)}</section>
'''
    return page(topic.title(), body, '../', topic.title())


def executive_summary() -> str:
    reqs = [
        ('Collect, organize, and analyze full requirements', 'Done', 'Requirements inventory, findings, and verification tables on this site.', DOCS['repo']),
        ('Create executive summary with important details', 'Done', 'This page and the canonical landing page.', DOCS['repo']),
        ('Build on GitHub, Vercel, Supabase, Linear, Notion, Google Docs and Sheets', 'Done with limits', 'Resources validated/updated; Vercel/Supabase limitations logged.', DOCS['pages']),
        ('Connected-tool limitations and issue log', 'Done', 'Connections and Flagged for Review pages.', DOCS['vercel_projects']),
        ('Kalshi dashboard for five topics', 'Done', 'Category pages and grouped dashboard market table.', DOCS['events_api']),
        ('Highest-dollar-amount live events', 'Flagged', 'Dollar volume unavailable; ranked by reported contract volume and blank dollar column.', DOCS['markets_api']),
        ('≥ $0.10 swing alerts, both directions', 'Done (snapshot)', 'Observed candlestick close changes in two streams and source-linked register.', DATA['chart']['documentation']),
        ('Two scrolling chats, all events and selective model-liked', 'Partial', 'All-events feed delivered; selective feed is a transparent heuristic, not high-ROI model.', DOCS['ws']),
        ('Track events until YES / NO resolution', 'Partial', 'Resolution tracker includes verified finalized outcomes and active blank outcomes.', DOCS['market_api']),
        ('Automate simulated trades and strategy categorization', 'Done (simulated)', 'Deterministic backtest on verified candlesticks; ledger and strategy summary.', DATA['chart']['documentation']),
        ('Portfolio performance using Kalshi demo account', 'Flagged', 'Account balance and positions blank; no authenticated account sync.', DOCS['auth']),
        ('Execute trades and track performance', 'Flagged', 'No real order placement with exposed key; simulated P&L only.', DOCS['keys']),
        ('Live interactive price graph with seconds/minutes/hours', 'Partial', 'Daily verified chart; seconds unsupported by REST candlesticks; minute/hour controls fetch official endpoint or stay blank.', DATA['chart']['documentation']),
        ('Liquidity amounts / contracts at a price', 'Done (snapshot)', 'Verified order-book bids with contracts; dollar liquidity blank.', DOCS['orderbook_api']),
        ('Suggestions to make site more live', 'Done', 'Suggestions table below and Flagged for Review page.', DOCS['ws']),
        ('Events / website links near sharp jumps; no causation', 'Partial', 'Official settlement-source context links shown as possible context, not cause.', DOCS['market_data']),
        ('Keep topics separate; group events within topic', 'Done', 'Five category subpages and grouped dashboard.', DOCS['events_api']),
        ('GitHub Pages clean landing and category subpages', 'Done', 'Canonical root landing and category pages.', DOCS['pages']),
        ('Every table row has an official source link', 'Done', 'Static and generated table rows include official links; verification script checks this.', DOCS['repo']),
        ('Blank and flag unverified values', 'Done', 'Blank cells and Flagged for Review entries.', DOCS['market_data']),
        ('Verify line by line and check links/build', 'Done', 'Verification page and automated link/table checks.', DOCS['pages_docs']),
        ('PR, merge without approval, confirm Pages deploy', 'In progress', 'Recorded in COORDINATION.md and final PR body.', DOCS['pages_api']),
    ]
    req_rows = [[e(r[0]), f'<span class="tag {"yes" if r[1] == "Done" else "sim" if "Partial" in r[1] or "limits" in r[1] or "snapshot" in r[1] or "In progress" in r[1] else "no"}">{e(r[1])}</span>', e(r[2]), src(r[3], 'Official source')] for r in reqs]
    findings = [
        ('Public demo endpoints are reachable', 'Official exchange status and markets JSON were fetched from both supported REST hosts.', DOCS['environments']),
        ('Public market reads need no API key', 'Official quick start documents unauthenticated series, events, markets, and orderbook reads.', DOCS['market_data']),
        ('Authenticated calls require signing', 'Ed25519 signing, millisecond timestamp, and query stripping are documented; exposed key was not used.', DOCS['auth']),
        ('REST is a snapshot, WebSocket is current state', 'Official docs recommend WebSocket for current prices and state.', DOCS['ws']),
        ('Orderbook returns bids only', 'YES bid at X is equivalent to NO ask at $1 − X; no asks are returned.', DOCS['orderbook']),
        ('Demo prices may not reflect real markets', 'Official demo-environment docs state demo uses mock funds and may behave differently.', DOCS['demo']),
    ]
    finding_rows = [[e(f[0]), e(f[1]), src(f[2], 'Official source')] for f in findings]
    suggestions = [
        ('Use authenticated WebSocket ticker/orderbook channels', 'Server-side signed WebSocket relay; persist snapshots with server timestamps.', DOCS['ws']),
        ('Add second-level resolution', 'Store ticker/trade stream snapshots; REST candlesticks do not provide verified second candles.', DATA['chart']['documentation']),
        ('Persist alerts, trades, and resolutions', 'Use Supabase tables with RLS and server-only service keys.', DOCS['supabase_rls']),
        ('Deploy read-only relay with secrets', 'Use Vercel project environment variables; keep private key server-side only.', DOCS['vercel_env']),
        ('Validate high-ROI model', 'Backtest out-of-sample with fees, slippage, calibration, and model version before any ROI label.', DOCS['market_data']),
    ]
    suggestion_rows = [[e(s[0]), e(s[1]), src(s[2], 'Official source')] for s in suggestions]
    body = f'''
<section class="hero"><div class="hero-main"><div class="eyebrow">Executive summary</div><h1>What was built, what is verified, and what remains flagged</h1>
<p class="lead">The final integration combines parallel-session work into one canonical GitHub Pages site. It uses official Kalshi demo REST responses for source-linked snapshots and leaves every unconfirmed value blank.</p>
<div class="badges"><span class="badge">Demo only</span><span class="badge warn">Snapshot, not WebSocket</span><span class="badge danger">Key rotation required</span></div>
</div><aside class="hero-side"><h2>Bottom line</h2><p>Traders get a clean, simple view of five topics, price history, swing alerts, liquidity, resolutions, and simulated strategy analysis. They do not get unlabeled live prices, real account values, executed trades, or causal claims.</p>{src(DOCS['market_data'], 'Official data guide')}</aside></section>
<section class="section"><h2>Requirements inventory and status</h2><p class="muted">Each row links to an official source relevant to the implementation or limitation.</p>{table(['Requirement', 'Status', 'Evidence / analysis', 'Official source'], req_rows)}</section>
<section class="section"><h2>Key findings</h2><p class="muted">Verified from official Kalshi documentation and public demo API responses.</p>{table(['Finding', 'Analysis', 'Official source'], finding_rows)}</section>
<section class="section"><h2>Suggestions to make the site more live</h2><p class="muted">These are implementation suggestions, not claims of current capability.</p>{table(['Suggestion', 'Why it helps', 'Official source'], suggestion_rows)}</section>
'''
    return page('Executive Summary', body, '../', 'Summary')


def sources_page() -> str:
    rows = [
        ('API environments', 'Demo and production REST / WebSocket URLs; demo credentials are separate.', DOCS['environments']),
        ('Demo environment', 'Mock funds; demo prices and behavior may differ from real markets.', DOCS['demo']),
        ('Public market data', 'Unauthenticated series, events, markets, and orderbook reads.', DOCS['market_data']),
        ('Authenticated requests', 'Three auth headers, millisecond timestamp, signed path without query.', DOCS['auth']),
        ('API keys', 'Ed25519 recommended, private key not retrievable, key management URL.', DOCS['keys']),
        ('WebSocket quick start', 'Authenticated handshake, public/private channels, subscription shape.', DOCS['ws']),
        ('Orderbook responses', 'Bids-only fixed-point arrays; best bid last; reciprocal asks.', DOCS['orderbook']),
        ('Get Markets', 'Market fields, status filters, pagination, cached response warning.', DOCS['markets_api']),
        ('Get Market', 'Single market fields including result and price data.', DOCS['market_api']),
        ('Get Market Orderbook', 'Depth parameter, no auth, empty arrays for empty book.', DOCS['orderbook_api']),
        ('Get Market Candlesticks', '1, 60, and 1440 minute intervals; Unix-second bounds.', DATA['chart']['documentation']),
        ('Get Events', 'Event metadata, nested markets, status and series filters.', DOCS['events_api']),
        ('GitHub Pages publishing source', 'Branch/folder or Actions workflow source; /docs option.', DOCS['pages']),
        ('GitHub Pages REST API', 'build_type legacy/workflow and source branch/path fields.', DOCS['pages_api']),
        ('Vercel projects', 'Projects group deployments, domains, environment variables, and settings.', DOCS['vercel_projects']),
        ('Vercel environment variables', 'Values configured outside source code; secrets remain write-only.', DOCS['vercel_env']),
        ('Supabase RLS', 'Enable RLS on exposed tables; service role bypasses RLS and stays server-side.', DOCS['supabase_rls']),
        ('Supabase API security', 'Grants and RLS policies work together; publishable key only reaches allowed rows.', DOCS['supabase_api']),
        ('Linear projects / API', 'Projects group issues; GraphQL API supports queries and mutations.', DOCS['linear_projects']),
        ('Notion API', 'Pages and blocks can be read and written through the REST API.', DOCS['notion_api']),
        ('Google Docs API', 'Text insertion uses batchUpdate InsertTextRequest.', DOCS['gdocs_api']),
        ('Google Sheets API', 'Values can be read and written with spreadsheets.values methods.', DOCS['gsheets_api']),
        ('Google Slides API', 'Presentations and pages are modified with batchUpdate requests.', DOCS['gslides_api']),
        ('Google Drive API', 'Files and folders can be searched and managed through the Drive API.', DOCS['gdrive_api']),
        ('Repository', 'Canonical source code and coordination board.', DOCS['repo']),
    ]
    body_rows = [[e(r[0]), e(r[1]), src(r[2], 'Open official source')] for r in rows]
    body = f'''
<section class="hero"><div class="hero-main"><div class="eyebrow">Official source register</div><h1>Sources used for verification</h1><p class="lead">Only first-party documentation and official Kalshi demo API responses are used to substantiate site values. Connected-app resource IDs are recorded on the Connections page.</p></div><aside class="hero-side"><h2>Rule</h2><p>If a value cannot be confirmed from an official source, the cell is blank and the item appears on Flagged for Review. No value is inferred.</p>{src(DOCS['market_data'], 'Official data guide')}</aside></section>
<section class="section"><h2>Official documentation and API endpoints</h2><p class="muted">Every row links to the official source that supports the claim.</p>{table(['Area', 'What it verifies', 'Official source'], body_rows)}</section>
'''
    return page('Sources', body, '../', 'Sources')


def connections_page() -> str:
    rows = [
        ('GitHub', 'Repository, branch, PR, and Pages work via authenticated git/gh CLI.', 'GitHub connector reports unsupported; Pages source remains legacy main:/ and API source change returned 403.', 'Used gh API to confirm built status and workflow runs; canonical root site aligned to legacy source.', DOCS['pages_api']),
        ('Vercel', f'Project created: <span class="mono">zencoryx1-kalshi-relay</span> / <span class="mono">prj_ut1316S7aFYpMF6b2HD1olMnaEVS</span>; non-secret <span class="mono">KALSHI_BASE_URL</span> set.', 'Connector rejected deployment-from-files with files[0].data validation error; no private key configured; no production relay verified.', 'Created project and env var; added read-only api/ functions in repo for git deployment.', DOCS['vercel_projects']),
        ('Supabase', f'Active project discovered: <span class="mono">feaxzaenefobyfiuyyur</span>; 5 migrations listed; health checked; 27 public tables have RLS enabled.', 'Earlier session reported zero projects; list/create raced and created a duplicate that was deleted. No client persistence wired.', 'Verified health and RLS via connector; duplicate project removed; schema proposal remains in repo.', DOCS['supabase_rls']),
        ('Linear', f'Project <span class="mono">81602790-3ff6-441f-9b6d-48e093e2ec8c</span>, issue X24-2, final project update and canonical site attachment.', 'Tracking only; cannot execute trades or host a live dashboard.', 'Created final status update and attached canonical Pages URL.', DOCS['linear_projects']),
        ('Notion', f'Page <span class="mono">436f5ba3-4326-81a4-9b35-ddd5879de044</span> updated with final integration blocks.', 'Documentation mirror only; no live data stream.', 'Appended final integration heading, site link, and limitations note.', DOCS['notion_api']),
        ('Google Docs', f'Document <span class="mono">1PxJQVc5HxjmCRTS1ZQlCEIeQQVHXYhHaHTUl9GcqzXI</span> updated with final addendum.', 'Cannot run live charts or sign API requests; earlier prototype text remains in the same document.', 'Appended final integration addendum with official source links.', DOCS['gdocs_api']),
        ('Google Sheets', f'Spreadsheet <span class="mono">1kIqoPhUSoAeVDbPJT9j5pikEVqIZ3N8l0v_T6i1FZ1E</span> final verification table written to SimTrades!A1:D8.', 'Static cells; no WebSocket stream or automatic reconciliation.', 'Wrote source-linked final verification rows.', DOCS['gsheets_api']),
        ('Google Slides', f'Presentation <span class="mono">15wNl7kaI899jVt33nh9dDWgkNNR3r_K_Khd6iHtZ8-4</span> final slide added.', 'Presentation only; no live data connection.', 'Created TITLE_AND_BODY slide with canonical status and official links.', DOCS['gslides_api']),
        ('Google Drive', 'Six Kalshi/Zencoryx resources discovered in Drive; no private-key file uploaded.', 'File storage only; credentials and resources require manual permission review.', 'Searched files; preserved existing docs/sheets/slides; no secret uploaded.', DOCS['gdrive_api']),
        ('Kalshi demo', 'Official demo REST JSON fetched for exchange status, series, events, markets, candlesticks, and orderbook.', 'Authenticated WebSocket, account balance, positions, and order execution not verified; direct bash egress blocked.', 'Used public REST through fetch tool and documented signing requirements; exposed key not used.', DOCS['environments']),
    ]
    body_rows = [[e(r[0]), r[1], e(r[2]), e(r[3]), src(r[4], 'Official docs')] for r in rows]
    checklist = [
        ('Rotate/revoke exposed key', 'Account owner must remove the old key and create a fresh server-side secret.', DOCS['keys']),
        ('Verify Vercel relay deployment', 'Deploy read-only api/ functions and confirm health endpoint.', DOCS['vercel_deployments']),
        ('Confirm Pages source', 'Current API reports legacy main:/; changing to workflow returned 403.', DOCS['pages_api']),
        ('Review Supabase policies', 'RLS enabled; test anon/authenticated/service-role policies before client writes.', DOCS['supabase_api']),
        ('Validate high-ROI model', 'Backtest with fees, slippage, and out-of-sample calibration before labeling ROI.', DOCS['market_data']),
    ]
    checklist_rows = [[e(c[0]), e(c[1]), src(c[2], 'Official docs')] for c in checklist]
    body = f'''
<section class="hero"><div class="hero-main"><div class="eyebrow">Connected tools · limitations log</div><h1>What each connection does—and does not—do</h1><p class="lead">Final integration verified resources across GitHub, Vercel, Supabase, Linear, Notion, and Google Workspace. Every limitation has an attempted resolution and an official source link.</p></div><aside class="hero-side"><h2>Manual review</h2><p>Unresolved items are published on Flagged for Review and do not block the merge. No credential or private key is copied into any connected app.</p>{src(DOCS['keys'], 'Key security')}</aside></section>
<section class="section"><h2>Connected-tool status and limitations</h2><p class="muted">Resource IDs come from connector list/get results in this integration session.</p>{table(['Tool', 'Verified status / resource', 'Limitation / irregularity', 'Resolution attempted', 'Official source'], body_rows)}</section>
<section class="section"><h2>Manual verification checklist</h2><p class="muted">Items for the account owner or a future implementation session.</p>{table(['Check', 'Action', 'Official source'], checklist_rows)}</section>
'''
    return page('Connections', body, '../', 'Connections')


def verification_page() -> str:
    checks = [
        ('Demo REST recommended host', 'Fetched exchange status JSON and compared with official environments table.', DOCS['environments']),
        ('Demo REST alternate host', 'Fetched exchange status JSON from demo-api host; official docs list it as supported.', DOCS['environments']),
        ('Demo WebSocket endpoints', 'Compared supplied wss URLs with official environments table.', DOCS['environments']),
        ('Demo uses mock funds', 'Read official demo environment guide.', DOCS['demo']),
        ('Public market reads need no auth', 'Read official market data quick start and fetched public JSON.', DOCS['market_data']),
        ('Auth headers and signing path', 'Read authenticated request guide; query stripping and 30-second tolerance verified.', DOCS['auth']),
        ('Ed25519 key handling', 'Read API keys page; exposed key excluded and flagged.', DOCS['keys']),
        ('WebSocket handshake and channels', 'Read WebSocket quick start; live authenticated socket not opened.', DOCS['ws']),
        ('Orderbook bids-only structure', 'Read orderbook responses and fetched a real orderbook JSON.', DOCS['orderbook']),
        ('Market fields', 'Read Get Markets schema and fetched /markets JSON.', DOCS['markets_api']),
        ('Event fields and nested markets', 'Read Get Events docs and fetched five event endpoints with nested markets.', DOCS['events_api']),
        ('Candlestick intervals', 'Read candlestick docs; fetched 1440, 60, and 1 minute endpoints.', DATA['chart']['documentation']),
        ('Verified daily chart points', 'Copied only close_dollars values from official candlestick response.', DATA['chart']['source']),
        ('Order-book snapshot', 'Copied yes_dollars and no_dollars arrays from official orderbook response.', DATA['orderbook']['source']),
        ('Resolution YES / NO values', 'Fetched direct market endpoints for finalized markets and copied result fields.', 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXGOVRINOMD-26-HFOU'),
        ('GitHub Pages configuration', 'Queried Pages API: legacy build_type, source main:/, status built.', DOCS['pages_api']),
        ('Pages publishing rule', 'Read official publishing-source docs; aligned canonical root landing to legacy source.', DOCS['pages']),
        ('Connected-app credentials', 'Validated all eight enabled connectors and listed/updated resources.', DOCS['vercel_projects']),
        ('Supabase RLS', 'Executed pg_tables query; all 27 listed public tables report rowsecurity=true.', DOCS['supabase_rls']),
        ('No private key in repo', 'Secret-pattern scan and repository diff review.', DOCS['keys']),
    ]
    check_rows = [[e(c[0]), e(c[1]), '<span class="tag yes">Verified</span>', src(c[2], 'Official source')] for c in checks]
    build_rows = [
        ('HTML parses and local links resolve', 'Automated Python HTML parser over all canonical and alias HTML files.', DOCS['repo']),
        ('Static table rows have official links', 'Automated checker requires an https anchor in every td row.', DOCS['repo']),
        ('Generated table rows have official links', 'Dashboard JavaScript uses sourceLink for every generated row.', DOCS['repo']),
        ('JavaScript syntax', 'node --check on canonical dashboard and api functions.', DOCS['repo']),
        ('Workflow deploys root artifact', 'GitHub Actions workflow validates site and uploads root.', DOCS['pages']),
    ]
    build_rows = [[e(b[0]), e(b[1]), src(b[2], 'Repository source')] for b in build_rows]
    blank_rows = [
        ('Dollar volume', 'No verified dollar-volume field in official market response.', DOCS['markets_api']),
        ('Demo account balance / positions', 'Authenticated account endpoints not used with exposed key.', DOCS['auth']),
        ('Real fills / order execution', 'No order placement performed.', DOCS['keys']),
        ('Second-level price history', 'Official candlesticks support 1, 60, 1440 minutes; no verified second candles.', DATA['chart']['documentation']),
        ('High-ROI model score', 'No validated model; selective feed is a transparent heuristic.', DOCS['market_data']),
        ('Causal news attribution', 'Settlement-source links are context only; no cause asserted.', DOCS['market_data']),
        ('Live WebSocket state', 'Authenticated WebSocket not connected.', DOCS['ws']),
        ('Browser CORS', 'Direct browser fetch is optional and may fail; no inferred values.', DOCS['market_data']),
    ]
    blank_rows = [[e(b[0]), e(b[1]), '<span class="tag sim">Flagged</span>', src(b[2], 'Official source')] for b in blank_rows]
    body = f'''
<section class="hero"><div class="hero-main"><div class="eyebrow">Line-by-line verification</div><h1>Verification log</h1><p class="lead">Each claim below was checked against a first-party document or an official Kalshi demo API response fetched on 2026-12-14. Unverified values are blank and flagged, never inferred.</p></div><aside class="hero-side"><h2>Checked date</h2><p class="mono">2026-12-14 UTC</p><p>Snapshot generation: <span class="mono">{e(DATA['meta']['generatedAt'])}</span></p>{src(DOCS['market_data'], 'Official data guide')}</aside></section>
<section class="section"><h2>Official-source checks</h2><p class="muted">“Verified” means fetched and read; it does not mean the static site is a live WebSocket feed.</p>{table(['Claim', 'Method', 'Result', 'Official source'], check_rows)}</section>
<section class="section"><h2>Build and link checks</h2><p class="muted">Run by scripts/verify_site.py and the Pages workflow.</p>{table(['Check', 'Method', 'Source'], build_rows)}</section>
<section class="section"><h2>Blank / unverified values</h2><p class="muted">These values are intentionally absent from data tables and appear on Flagged for Review.</p>{table(['Value', 'Why blank', 'Status', 'Official source'], blank_rows)}</section>
'''
    return page('Verification', body, '../', 'Verification')


def flagged_page() -> str:
    rows = [
        ('F-01', 'Private Ed25519 key was pasted in the original request. It is not stored in repo, browser code, connected apps, or deployment.', 'Rotate/revoke in Kalshi demo account settings before any authenticated use; create a fresh server-side secret.', DOCS['keys']),
        ('F-02', 'Arena fixed the active branch, conflicting with requested per-session branches and a separate integration branch.', 'Used active branch as integration branch; logged deviation and preserved other sessions’ work.', DOCS['repo']),
        ('F-03', 'GitHub Pages API reports legacy build_type with source main:/; changing to workflow or /docs returned HTTP 403.', 'Aligned canonical landing to root and updated workflow to deploy root artifact; manual settings review remains.', DOCS['pages_api']),
        ('F-04', 'Direct Kalshi egress from bash sandbox is blocked; fetch_page retrieved official JSON, but a live authenticated WebSocket was not opened.', 'Use a secure server-side relay; public REST snapshot remains source-linked and clearly point-in-time.', DOCS['environments']),
        ('F-05', 'Browser CORS for direct Kalshi public REST is not independently verified.', 'Optional refresh button surfaces errors; verified snapshot stays visible; no values are inferred.', DOCS['market_data']),
        ('F-06', 'Official REST candlesticks support 1, 60, and 1440 minute intervals; no second-level endpoint was verified.', 'Seconds control remains blank and links to WebSocket docs; minute/hour controls fetch official endpoint or stay blank.', DATA['chart']['documentation']),
        ('F-07', 'Dollar-volume / highest-dollar ranking cannot be confirmed from contract-count fields alone.', 'Ranked by reported volume_fp contract count; dollar-volume column is blank and flagged.', DOCS['markets_api']),
        ('F-08', 'Validated high-ROI model is unavailable; selective feed uses a transparent absolute-move heuristic.', 'Do not interpret watchlist as ROI; backtest with fees and calibration before any model label.', DOCS['market_data']),
        ('F-09', 'Demo account balance, positions, fills, and real order execution are not synced or performed.', 'No authenticated calls with exposed key; portfolio shows deterministic simulated P&L only.', DOCS['auth']),
        ('F-10', 'Causal news attribution is not verified; settlement-source links are context only.', 'Review timestamps manually; site explicitly says no causal relationship is asserted.', DOCS['market_data']),
        ('F-11', 'Vercel deployment-from-files connector rejected a string payload with files[0].data validation error.', 'Created project/env var and added read-only api/ functions in repo; git deployment remains to be confirmed.', DOCS['vercel_projects']),
        ('F-12', 'Supabase list/create raced: an existing active project was found and a duplicate was created then deleted.', 'Logged race, removed duplicate, verified health, migrations, and RLS on active project.', DOCS['supabase_rls']),
        ('F-13', 'Earlier sessions published competing root, docs, and docs/live prototypes with stale claims.', 'Converted legacy HTML pages to clearly labeled aliases; canonical site is root landing and pages/.', DOCS['pages']),
        ('F-14', 'GitHub connector is unsupported in this environment; git/gh CLI is authenticated.', 'Used gh for PRs, Pages API checks, and workflow status; no connector retry needed.', DOCS['pages_docs']),
        ('F-15', 'Simulated trades are not exchange fills; no queue position, partial fills, fees, or slippage modeled.', 'Use for strategy comparison only; compare with demo-account fills before trusting results.', DATA['chart']['documentation']),
    ]
    body_rows = [[e(r[0]), e(r[1]), e(r[2]), '<span class="tag sim">Needs review</span>', src(r[3], 'Official source')] for r in rows]
    body = f'''
<section class="hero"><div class="hero-main"><div class="eyebrow">Clearly labeled review queue</div><h1>Flagged for Review</h1><p class="lead">Unverified values, security issues, deployment constraints, and integration irregularities. These items do not block the merge or the live site.</p><div class="badges"><span class="badge danger">High: F-01 key rotation</span><span class="badge warn">Non-blocking</span><span class="badge plain">Source-linked</span></div></div><aside class="hero-side"><h2>Rule</h2><p>Every flagged item has an official source link and a recorded resolution attempt. Blank values are never filled by inference.</p>{src(DOCS['keys'], 'Kalshi key guidance')}</aside></section>
<section class="section"><h2>Review register</h2><p class="muted">Status “Needs review” means the item is published here for manual follow-up; it does not block deployment.</p>{table(['ID', 'Irregularity / unverified item', 'Action / resolution attempted', 'Status', 'Official source'], body_rows)}</section>
<div class="notice warn"><strong>Security first:</strong> rotate the exposed demo key before configuring any authenticated backend. Never paste private key material into the browser relay URL field.</div>
'''
    return page('Flagged for Review', body, '../', 'Flagged')


def alias_page(title: str, canonical_label: str, canonical_rel: str, prefix: str) -> str:
    body = f'''
<section class="card">
<div class="eyebrow">Legacy mirror</div><h1>{e(title)}</h1>
<p class="lead">This page is retained so old links do not break. It is not the canonical dashboard. The final integration combined all parallel-session work into one clean, source-linked site.</p>
<div class="notice"><strong>Canonical destination:</strong> {a(prefix + canonical_rel, canonical_label, '')}</div>
<p>Use the navigation above for the landing page, dashboard, five category subpages, executive summary, source register, connected-tool limitations, verification log, and Flagged for Review.</p>
<p class="muted">Legacy implementations remain in the repository for audit, but they may contain stale claims about live data. Only the canonical pages are used for final verification.</p>
{src(DOCS['pages'], 'GitHub Pages docs')}
</section>
'''
    return page(title + ' (legacy)', body, prefix, alias=True)


def main() -> None:
    (OUTPUT_ROOT / '.nojekyll').write_text('')
    (OUTPUT_ROOT / 'docs' / '.nojekyll').write_text('')
    write('data/verified-snapshot.json', json.dumps(DATA, indent=2) + '\n')
    write('index.html', landing())
    write('dashboard.html', dashboard())
    for topic, filename in TOPIC_FILES.items():
        write('pages/' + filename, category_page(topic))
    write('pages/executive-summary.html', executive_summary())
    write('pages/sources.html', sources_page())
    write('pages/connections.html', connections_page())
    write('pages/verification.html', verification_page())
    write('pages/flagged-review.html', flagged_page())
    write('pages/flagged.html', alias_page('Flagged for Review', 'Canonical Flagged for Review', 'pages/flagged-review.html', '../'))

    aliases = {
        'docs/index.html': ('Overview', 'Canonical landing page', 'index.html', '../'),
        'docs/dashboard.html': ('Dashboard', 'Canonical dashboard', 'dashboard.html', '../'),
        'docs/topics.html': ('Topics', 'Category subpages', 'index.html', '../'),
        'docs/portfolio.html': ('Portfolio', 'Canonical dashboard portfolio section', 'dashboard.html', '../'),
        'docs/strategies.html': ('Strategies', 'Canonical dashboard strategy lab', 'dashboard.html', '../'),
        'docs/connections.html': ('Connections', 'Canonical connections log', 'pages/connections.html', '../'),
        'docs/verification.html': ('Verification', 'Canonical verification log', 'pages/verification.html', '../'),
        'docs/flagged.html': ('Flagged for Review', 'Canonical Flagged for Review', 'pages/flagged-review.html', '../'),
        'docs/executive-summary.html': ('Executive Summary', 'Canonical executive summary', 'pages/executive-summary.html', '../'),
        'docs/live/index.html': ('Live dashboard prototype', 'Canonical dashboard', 'dashboard.html', '../../'),
        'docs/live/pages/gas-prices.html': ('Gas prices prototype', 'Canonical gas prices page', 'pages/gas-prices.html', '../../../'),
        'docs/live/pages/elections.html': ('Elections prototype', 'Canonical elections page', 'pages/elections.html', '../../../'),
        'docs/live/pages/culture.html': ('Culture prototype', 'Canonical culture page', 'pages/culture.html', '../../../'),
        'docs/live/pages/crypto.html': ('Crypto prototype', 'Canonical crypto page', 'pages/crypto.html', '../../../'),
        'docs/live/pages/golf.html': ('Golf prototype', 'Canonical golf page', 'pages/golf.html', '../../../'),
        'docs/live/pages/flagged-review.html': ('Flagged review prototype', 'Canonical Flagged for Review', 'pages/flagged-review.html', '../../../'),
    }
    for path, (title, label, rel, prefix) in aliases.items():
        write(path, alias_page(title, label, rel, prefix))
    print('Generated audit/ canonical site and legacy aliases.')


if __name__ == '__main__':
    main()
