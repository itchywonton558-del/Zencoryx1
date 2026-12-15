#!/usr/bin/env python3
"""Generate the static, source-first Zencoryx terminal pages (no market values embedded)."""
from __future__ import annotations
import html
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "terminal"
TOPICS = [
    ("gas", "Gas Prices", "gas-prices.html"),
    ("elections", "Elections", "elections.html"),
    ("culture", "Culture", "culture.html"),
    ("crypto", "Crypto", "crypto.html"),
    ("golf", "Golf", "golf.html"),
]
PAGES = [
    ("index.html", "dashboard", "Overview"),
    ("portfolio.html", "portfolio", "Portfolio"),
    ("strategies.html", "strategies", "Strategy lab"),
    ("resolutions.html", "resolutions", "Resolutions"),
    ("connections.html", "connections", "Connections"),
    ("verification.html", "verification", "Verification"),
    ("sources.html", "sources", "Sources"),
    ("executive-summary.html", "executive", "Executive summary"),
    ("flagged.html", "flagged", "Flagged for Review"),
]
TOPIC_COPY = {
    "gas": ("Retail fuel only — AAA gasoline and diesel", "Official Kalshi Economics series for US/state gasoline and diesel prices. Natural gas, crude oil and policy markets such as stove bans are excluded.", "https://gasprices.aaa.com/", "AAA Gas Prices", "https://www.eia.gov/petroleum/gasdiesel/", "EIA Gasoline and Diesel Fuel Update"),
    "elections": ("Elections — official series category", "Only series whose official Kalshi categories include Elections. General cabinet, approval and non-election politics are excluded unless Kalshi classifies the series as Elections.", "https://www.fec.gov/data/", "Federal Election Commission", "https://www.usa.gov/voting", "USA.gov Voting and Elections"),
    "culture": ("Culture — Entertainment and Culture series", "Official Kalshi Entertainment and Culture series categories: film, television, music, awards, streaming and cultural events. Sports are excluded unless officially categorized here.", "https://www.oscars.org/", "Academy of Motion Picture Arts and Sciences", "https://www.grammy.com/", "Recording Academy / GRAMMYs"),
    "crypto": ("Crypto — official series category", "Only series whose official Kalshi categories include Crypto. FX and traditional financial markets are excluded; event rules and settlement sources govern each contract.", "https://www.cfbenchmarks.com/", "CF Benchmarks", "https://docs.kalshi.com/getting_started/quick_start_market_data", "Kalshi Market Data Guide"),
    "golf": ("Golf — explicit product filter inside Sports", "Official Sports series with explicit golf, PGA, LPGA, LIV, Masters, Ryder Cup or Open Championship terms. Other sports are never grouped into this desk.", "https://www.pgatour.com/leaderboard.html", "PGA TOUR Leaderboard", "https://www.usga.org/", "USGA"),
}


def esc(value: object) -> str:
    return html.escape(str(value), quote=True)


def head(title: str, description: str) -> str:
    return f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://feaxzaenefobyfiuyyur.supabase.co; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light">
<meta name="description" content="{esc(description)}">
<title>{esc(title)} · Zencoryx Kalshi Demo</title>
<link rel="stylesheet" href="assets/terminal.css">
</head>"""


def navigation(current_file: str, topic: str | None) -> str:
    topic_links = ['<a href="index.html"{}>All markets</a>'.format(' aria-current="page"' if current_file == 'index.html' else '')]
    for slug, label, filename in TOPICS:
        current = ' aria-current="page"' if current_file == filename else ''
        topic_links.append(f'<a href="{filename}"{current}>{esc(label)}</a>')
    page_links = []
    for filename, _key, label in PAGES:
        if filename == 'index.html':
            continue
        current = ' aria-current="page"' if current_file == filename else ''
        cls = ' style="color:#bd4942"' if filename == 'flagged.html' else ''
        page_links.append(f'<a href="{filename}"{current}{cls}>{esc(label)}</a>')
    return f"""<a class="skip-link" href="#main">Skip to workspace</a>
<header class="topbar"><div class="topbar-main">
<a class="brand" href="index.html" aria-label="Zencoryx demo terminal overview"><span class="brand-mark">ZX</span><span><strong>ZENCORYX</strong><small>KALSHI DEMO TERMINAL</small></span></a>
<nav class="topic-nav" aria-label="Market topics">{''.join(topic_links)}</nav>
<span id="connectionPill" class="connection-pill connecting"><span class="status-dot"></span><span id="connectionText">CONNECTING</span></span>
<time id="utcClock" class="utc-clock">--:--:-- UTC</time>
</div></header>
<nav class="pagenav" aria-label="Terminal pages"><div class="pagenav-inner"><a href="index.html"{' aria-current="page"' if current_file == 'index.html' or topic else ''}>Trader workspace</a>{''.join(page_links)}</div></nav>"""


def page_header(eyebrow: str, title: str, description: str, actions: str = '') -> str:
    return f"""<div class="page-head"><div><p class="eyebrow">{esc(eyebrow)}</p><h1>{esc(title)}</h1><p>{esc(description)}</p></div>
<div class="head-actions"><button id="refreshButton" class="btn primary" type="button">Refresh</button>{actions}</div></div>
<div id="systemBanner" class="banner info" hidden></div>"""


def kpis() -> str:
    cards = [
        ("24h payout volume", "kpiVolume", "kpiVolumeSub"),
        ("Ranked live events", "kpiEvents", "kpiEventsSub"),
        ("Trade swings ≥ $0.10", "kpiAlerts", "kpiAlertsSub"),
        ("Demo account cash", "kpiBalance", "kpiBalanceSub"),
        ("Paper equity", "kpiPaper", "kpiPaperSub"),
    ]
    return '<section class="kpi-grid" aria-label="Terminal summary">' + ''.join(
        f'<article class="kpi"><div class="kpi-label">{esc(label)}</div><div id="{value}" class="kpi-value">—</div><div id="{sub}" class="kpi-sub">Awaiting verified API</div></article>'
        for label, value, sub in cards
    ) + '</section>'


def decision_strip() -> str:
    return """<section class="decision-strip" aria-label="Trader decision summary">
<div class="decision-item"><span>What moved</span><strong id="decisionMove">Awaiting verified swings</strong></div>
<div class="decision-item"><span>Where activity is concentrated</span><strong id="decisionLiquid">Awaiting complete scan</strong></div>
<div class="decision-item"><span>What closes next</span><strong id="decisionResolve">Awaiting tracked markets</strong></div>
</section>"""


def inspector() -> str:
    windows = ''.join(f'<button type="button" data-window="{seconds}" aria-pressed="{"true" if seconds == 300 else "false"}" class="{"active" if seconds == 300 else ""}">{label}</button>' for seconds, label in [(30,'30s'),(60,'1m'),(300,'5m'),(900,'15m'),(3600,'1h'),(10800,'3h'),(21600,'6h'),(86400,'24h')])
    return f"""<aside class="card inspector" aria-label="Selected market inspector">
<div id="inspectorEmpty" class="card-body"><h2>Market inspector</h2><p class="muted">Select a contract after verified markets load. Price and liquidity remain blank when unavailable.</p></div>
<div id="inspectorContent" hidden>
<div class="inspector-head"><div class="inspector-title-row"><div><p class="eyebrow">Decision panel · YES contract</p><h2 id="selTitle">—</h2><div id="selTicker" class="ticker-line">—</div></div><div id="selBadges"></div></div>
<div class="source-links" style="margin-top:8px"><a id="selApi" href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener noreferrer">Market API ↗</a><a id="selWeb" href="https://demo.kalshi.co/" target="_blank" rel="noopener noreferrer">Demo website ↗</a></div></div>
<div class="quote-grid"><div class="quote-cell"><span>YES last trade</span><strong id="selLast">—</strong></div><div class="quote-cell"><span>YES bid</span><strong id="selBid">—</strong></div><div class="quote-cell"><span>YES ask</span><strong id="selAsk">—</strong></div><div class="quote-cell"><span>Bid/ask spread</span><strong id="selSpread">—</strong></div></div>
<section class="inspector-section"><div class="section-toolbar"><h3>Contract price</h3><span class="badge">Y: $0–$1</span></div>
<div class="segments window-segments" role="group" aria-label="Chart time window">{windows}</div>
<div id="chartContainer" class="chart-box" style="margin-top:10px"><div class="chart-empty">Loading verified observations…</div></div>
<div class="chart-meta"><span>X: selected time window</span><span>● swing ≥ $0.10</span></div><p id="chartNote" class="small muted" style="margin:7px 0 0">—</p>
<details class="source-details" style="margin-top:7px"><summary>Latest chart points &amp; sources</summary><div id="chartPoints"></div></details></section>
<section class="inspector-section"><div class="section-toolbar"><h3>Live liquidity ladder</h3><div class="segments" role="group" aria-label="Order book outcome"><button type="button" data-book-side="yes" class="active" aria-pressed="true">YES</button><button type="button" data-book-side="no" aria-pressed="false">NO</button></div></div>
<div class="table-wrap"><table class="book-table"><thead><tr><th>Side</th><th class="num">Price</th><th class="num">Contracts</th><th class="num">Cash depth</th><th>Src</th></tr></thead><tbody id="bookTableBody"><tr><td colspan="5" class="empty-cell">Loading official order book…</td></tr></tbody></table></div>
<p id="bookNote" class="small muted" style="margin:8px 0 0">Asks marked * are exact complements of opposite-outcome bids.</p></section>
<section class="inspector-section"><div class="callout"><strong>Execution boundary</strong><p class="small">Public browser order writes are disabled. Authorized demo execution runs only inside the token-protected server policy: official Create Order V2, ≤$1 per IOC order, ≤3 desk orders/day, fresh liquidity checks and reconciliation.</p><a href="portfolio.html">Inspect demo account &amp; order audit →</a></div></section>
</div></aside>"""


def feeds() -> str:
    return """<section class="feed-grid" aria-label="Swing alert chats">
<article class="card"><div class="card-head"><div><h2>All qualifying swings</h2><p>YES last-trade move ≥ $0.10 in either direction · newest first</p></div><div class="feed-toolbar"><span id="pendingAll" class="badge warn"></span><span id="allCount" class="badge">0</span><button id="pauseAll" class="btn compact" type="button" aria-pressed="false">Pause</button></div></div>
<ul id="allChat" class="chat-stream" aria-live="polite"><li class="chat-empty">Waiting for verified trade swings…</li></ul></article>
<article class="card"><div class="card-head"><div><h2>Selective model-liked / payoff feed</h2><p>Execution-quality score ≥65 + liquidity/spread/horizon + ≥100% gross winning payoff</p></div><div class="feed-toolbar"><span id="pendingModel" class="badge warn"></span><span id="modelCount" class="badge">0</span><button id="pauseModel" class="btn compact" type="button" aria-pressed="false">Pause</button></div></div>
<ul id="modelChat" class="chat-stream" aria-live="polite"><li class="chat-empty">No selective alerts yet…</li></ul></article>
</section>
<div class="card" style="margin-top:12px"><div class="card-body" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap"><strong>Alert controls</strong><label class="small"><input id="soundToggle" type="checkbox"> Sound on new swing</label><button id="notifyButton" class="btn compact" type="button">Enable desktop alerts</button><span id="notifyState" class="small muted">Optional; off by default</span><button id="exportAlerts" class="btn compact" type="button">Export alert CSV + sources</button><span class="small muted">Expected ROI is blank: the selective score is not a calibrated probability model. Context links never assert causality.</span></div></div>"""


def workspace() -> str:
    return f"""{decision_strip()}<div class="desk-grid"><div id="eventStack" class="event-stack"><div class="card card-pad muted">Running complete official market discovery…</div></div>{inspector()}</div>{feeds()}
<section class="card" style="margin-top:16px"><div class="card-head"><div><h2>Resolution watch</h2><p>Leaders stay tracked through official Yes/No determination and finalization</p></div><a href="resolutions.html">Full resolution ledger →</a></div><div class="table-wrap"><table><thead><tr><th>Event</th><th>Topic</th><th>Rank</th><th>Tracking state</th><th>Outcome</th><th>Checked</th><th>Sources</th></tr></thead><tbody id="resolutionPreviewBody"></tbody></table></div></section>"""


def event_dialog() -> str:
    return """<dialog id="eventDialog" class="event-dialog"><div class="dialog-head"><div><p class="eyebrow">Grouped Kalshi event</p><h2 id="dialogTitle">Event contracts</h2></div><button id="dialogClose" class="btn" type="button">Close</button></div><div id="dialogBody" class="dialog-body"></div></dialog>"""


def portfolio() -> str:
    return f"""{kpis()}<div class="banner info"><p><strong>Account-wide boundary:</strong> authenticated tables include all activity on the shared Kalshi demo account, including other authorized sessions. Only the “desk-api submissions” ledger is specific to this terminal; other client IDs are not attributed by guesswork.</p></div>
<div class="card"><div class="card-head"><div><h2>Kalshi demo account</h2><p id="accountCaptured">Loading authenticated server snapshot…</p></div><div id="accountSources" class="source-links"></div></div>
<div class="table-wrap"><table><caption>Non-zero positions (signed position_fp is shown exactly as returned)</caption><thead><tr><th>Market</th><th class="num">Signed contracts</th><th class="num">Exposure</th><th class="num">Realized P&amp;L</th><th class="num">Fees paid</th><th>Official source</th></tr></thead><tbody id="positionBody"></tbody></table></div></div>
<div class="card"><div class="card-head"><div><h2>desk-api submissions</h2><p>Server-policy intents, Create Order V2 responses and reconciliation · ≤$1/order · ≤3/day</p></div><span class="badge demo">DEMO ONLY</span></div><div class="table-wrap"><table><thead><tr><th>Strategy / client ID</th><th>Market</th><th>Request</th><th>Status</th><th class="num">Fill / remain</th><th class="num">Avg fee / contract</th><th>Sources</th></tr></thead><tbody id="demoOrderBody"></tbody></table></div></div>
<div class="card"><div class="card-head"><div><h2>Account-wide orders</h2><p>Unlabeled external orders remain unlabeled</p></div></div><div class="table-wrap"><table><thead><tr><th>Market / client</th><th>Side</th><th>YES price</th><th>Status</th><th class="num">Fill / remain</th><th>Created</th><th>Sources</th></tr></thead><tbody id="accountOrderBody"></tbody></table></div></div>
<div class="grid-2"><div class="card"><div class="card-head"><h2>Account-wide fills</h2></div><div class="table-wrap"><table><thead><tr><th>Time</th><th>Market</th><th>Side</th><th class="num">Contracts</th><th class="num">YES $</th><th class="num">fee_cost (raw)</th><th>Taker</th><th>Sources</th></tr></thead><tbody id="fillBody"></tbody></table></div></div>
<div class="card"><div class="card-head"><h2>Account-wide settlements</h2></div><div class="table-wrap"><table><thead><tr><th>Settled</th><th>Market</th><th>Result</th><th class="num">YES / NO qty</th><th class="num">Revenue</th><th class="num">Value</th><th class="num">fee_cost (raw)</th><th>Sources</th></tr></thead><tbody id="settlementBody"></tbody></table></div></div></div>
{analysis_and_trades()}"""


def analysis_and_trades() -> str:
    return """<section class="card"><div class="card-head"><div><h2>Paper performance by decision lens</h2><p>Executable entry/liquidation prices and estimated official taker fees · blank when no closed sample</p></div><div class="segments" role="group" aria-label="Performance grouping"><button type="button" data-analysis-dimension="topic" aria-pressed="false">Topic</button><button type="button" data-analysis-dimension="strategy" class="active" aria-pressed="true">Strategy</button><button type="button" data-analysis-dimension="trade_type" aria-pressed="false">Trade type</button></div></div>
<div class="table-wrap"><table><thead><tr><th>Group</th><th class="num">Trades</th><th class="num">Open</th><th class="num">Closed</th><th class="num">Win rate</th><th class="num">Realized P&amp;L</th><th class="num">Open P&amp;L after est. fees</th><th class="num">Realized ROI</th><th>Row sources</th></tr></thead><tbody id="analysisBody"></tbody></table></div></section>
<section class="card"><div class="card-head"><div><h2>Paper trade ledger</h2><p>Separate from the funded Kalshi demo account · $10,000 model bankroll</p></div><button id="exportTrades" class="btn compact" type="button">Export trade CSV + sources</button></div><div class="table-wrap"><table><thead><tr><th>Opened</th><th>Market / side</th><th>Strategy</th><th>Trade type</th><th class="num">Entry</th><th class="num">Exit</th><th class="num">Est. fees</th><th>Status</th><th class="num">Realized P&amp;L</th><th>Sources</th></tr></thead><tbody id="tradeBody"></tbody></table></div></section>"""


def strategies() -> str:
    return f"""<div class="callout"><strong>Two evidence tiers, never mixed:</strong> deterministic unit/fixture tests validate every rule now; causal replay begins only after enough real recorded demo observations exist. Replay never applies final resolutions retroactively and never pretends REST polls are a complete exchange tape.</div>
<section id="strategyGrid" class="grid-3" style="margin:16px 0"></section>
<section class="card"><div class="card-head"><div><h2>Automated causal strategy replay</h2><p id="backtestStatus">Checking observation sufficiency…</p></div><a href="https://kalshi.com/fee-schedule" target="_blank" rel="noopener noreferrer">Official fee schedule ↗</a></div><div class="table-wrap"><table><thead><tr><th>Strategy</th><th>Observed range</th><th class="num">Ticks</th><th class="num">Closed / entries</th><th class="num">Win rate</th><th class="num">Start equity</th><th class="num">End / marked equity</th><th class="num">Realized P&amp;L</th><th class="num">Max drawdown</th><th>Method &amp; source</th></tr></thead><tbody id="backtestBody"></tbody></table></div></section>
{analysis_and_trades()}"""


def resolutions() -> str:
    return """<div class="callout"><strong>Official lifecycle only:</strong> active → closed → determined (result yes/no) → finalized. A price near $0 or $1 is not an outcome. Closed leaders remain in the resolution watchlist until their child markets finalize.</div>
<section class="card"><div class="card-head"><div><h2>Active &amp; awaiting resolution</h2><p>Outcome column intentionally blank until Kalshi determines the contract</p></div><a href="https://docs.kalshi.com/getting_started/market_lifecycle" target="_blank" rel="noopener noreferrer">Official lifecycle ↗</a></div><div class="table-wrap"><table><thead><tr><th>Event</th><th>Topic</th><th>Rank</th><th>Tracking state</th><th>Outcome</th><th>Checked</th><th>Sources</th></tr></thead><tbody id="resolutionWatchBody"></tbody></table></div></section>
<section class="card"><div class="card-head"><div><h2>Determined Yes / No ledger</h2><p>Determination may precede final settlement during the dispute timer</p></div><button id="exportResolutions" class="btn compact" type="button">Export resolution CSV + sources</button></div><div class="table-wrap"><table><thead><tr><th>Market</th><th>Topic</th><th>Official result</th><th>Lifecycle state</th><th>Determined / observed</th><th>Sources</th></tr></thead><tbody id="resolutionBody"></tbody></table></div></section>"""


def flagged() -> str:
    return """<div class="callout warn"><strong>Public review register:</strong> irregularities, security constraints, unverified fields and connector limits are documented here with official sources. Flagged items do not block merging a healthy site; hidden or fabricated values would. The chat-exposed demo private key still requires owner rotation.</div>
<section class="card"><div class="table-wrap"><table><thead><tr><th>ID / area</th><th>Severity</th><th>Finding, impact &amp; action</th><th>Status</th><th>Last checked</th><th>Official / evidence links</th></tr></thead><tbody id="flagBody"></tbody></table></div></section>
<section class="grid-2"><article class="card card-pad prose"><h2>Known execution limitations</h2><ul><li>Demo balances and liquidity are not production evidence.</li><li>15-second changed-quote REST observations can miss intra-interval moves; Kalshi caches REST briefly.</li><li>Sub-minute charts show observed points only. Official candles have 1-minute minimum resolution.</li><li>Paper fills use displayed asks and liquidation bids with general fee estimates; queue priority and partial fills are not simulated.</li><li>Older markets beyond Kalshi’s live historical cutoff require the historical API.</li></ul></article>
<article class="card card-pad prose"><h2>Manual review links</h2><ul><li><a href="https://demo.kalshi.co/" target="_blank" rel="noopener noreferrer">Kalshi Demo account &amp; API-key rotation</a></li><li><a href="https://supabase.com/dashboard/project/feaxzaenefobyfiuyyur/functions" target="_blank" rel="noopener noreferrer">Supabase Edge Functions and secrets</a></li><li><a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer">Vercel project settings / deployment protection</a></li><li><a href="https://github.com/itchywonton558-del/Zencoryx1/actions" target="_blank" rel="noopener noreferrer">GitHub Actions deployment evidence</a></li><li><a href="connections.html">Connected-app registry &amp; connector limits</a></li></ul></article></section>"""


def connections() -> str:
    return """<div class="callout"><strong>Reuse over duplication:</strong> connected-app resources were discovered through each official connector and existing IDs were preserved. Private keys, service-role tokens and OAuth credentials are never placed in this registry or browser code.</div>
<section class="card"><div class="card-head"><div><h2>Connection &amp; resource register</h2><p id="connectionsVerified">Loading connector evidence…</p></div></div><div class="table-wrap"><table><thead><tr><th>System</th><th>Measured state</th><th>Resource &amp; verified detail</th><th>Manual review</th></tr></thead><tbody id="connectionBody"></tbody></table></div></section>
<section class="card card-pad prose"><h2>Connector limitations &amp; resolutions</h2><ul><li><strong>Vercel API:</strong> existing static project is healthy. A separate API project was created, but the connector’s first-deployment <code>projectSettings</code> schema was rejected in both object and string forms. The tested Node adapter remains in <code>backend/</code>; live traffic uses Supabase Edge Functions.</li><li><strong>GitHub Pages:</strong> legacy root publishing and the <code>docs/</code> workflow have coexisted. Final integration converges entry points and verifies the deployed URL rather than trusting a green build alone.</li><li><strong>GitHub secrets API:</strong> this integration token receives HTTP 403 when listing repository Actions secrets; no secret values were requested or stored.</li><li><strong>Google / Notion / Linear:</strong> parallel sessions created overlapping early artifacts. Existing resources are linked and appended where appropriate rather than destructively replaced.</li></ul></section>"""


def verification() -> str:
    data = json.loads((OUT / 'data' / 'verification.json').read_text())
    row_parts = []
    for check in data['checks']:
        status_class = 'demo' if check['status'] == 'passed' else 'info' if check['status'] == 'mitigated' else 'warn'
        link = f'<a href="{esc(check["source"])}" target="_blank" rel="noopener noreferrer">Evidence / official source ↗</a>'
        row_parts.append(
            f'<tr><td class="num">{esc(check["id"])}</td>'
            f'<td><strong>{esc(check["check"])}</strong><div class="small muted" style="margin-top:4px">{esc(check["evidence"])}</div></td>'
            f'<td><span class="badge {status_class}">{esc(check["status"])}</span></td><td>{link}</td></tr>'
        )
    rows = ''.join(row_parts)
    return f"""<div class="callout"><strong>Evidence register updated {esc(data['updated_at'])} · {esc(data['release'])}.</strong> “Passed” requires a measured result; pending items remain pending until final integration.</div>
<section class="card"><div class="table-wrap"><table><thead><tr><th>ID</th><th>Check &amp; measured evidence</th><th>Status</th><th>Source</th></tr></thead><tbody>{rows}</tbody></table></div></section>
<section class="card"><div class="card-head"><div><h2>Live collector health</h2><p>Database-backed leases prevent overlapping jobs; partial scans are discarded</p></div></div><div class="table-wrap"><table><thead><tr><th>Job</th><th>State</th><th>Started</th><th>Duration</th><th>Measured summary / error</th><th>Sources</th></tr></thead><tbody id="jobBody"></tbody></table></div></section>
<section class="card"><div class="card-head"><div><h2>Published-row source coverage</h2><p>Computed in the browser from the current API payload</p></div></div><div class="table-wrap"><table><thead><tr><th>Dataset</th><th class="num">Rows loaded</th><th class="num">HTTPS-linked rows</th><th>Coverage</th><th>Register</th></tr></thead><tbody id="coverageBody"></tbody></table></div></section>"""


SOURCES = [
    ("Kalshi API environments", "Official demo REST/WS hosts and signed path rule; demo and production credentials are separate.", "https://docs.kalshi.com/getting_started/api_environments"),
    ("Authenticated requests", "Millisecond timestamp + uppercase method + full path without query; Ed25519 direct signing; RSA-PSS/SHA-256.", "https://docs.kalshi.com/getting_started/quick_start_authenticated_requests"),
    ("Get Series List", "Series category/categories, volume, fee and contract metadata; series-first classification.", "https://docs.kalshi.com/api-reference/market/get-series-list"),
    ("Get Events", "Event grouping, nested markets and official settlement_sources; event.category is deprecated in favor of series category.", "https://docs.kalshi.com/api-reference/events/get-events"),
    ("Get Markets", "Fixed-point *_dollars and *_fp fields, status filters, cursor completeness, mve_filter=exclude and short response caching.", "https://docs.kalshi.com/api-reference/market/get-markets"),
    ("Get Public Trades", "trade_id, yes_price_dollars, count_fp and created_time for timestamped consecutive-trade swings.", "https://docs.kalshi.com/api-reference/market/get-trades"),
    ("Get Market Orderbook", "orderbook_fp returns YES and NO bids only; best bid is last; asks are derived by $1 complement with unchanged quantity.", "https://docs.kalshi.com/api-reference/market/get-market-orderbook"),
    ("Get Candlesticks", "Unix-second bounds, fixed-point price.close_dollars, and 1/60/1440-minute period_interval.", "https://docs.kalshi.com/api-reference/market/get-market-candlesticks"),
    ("Market Lifecycle", "active/closed/determined/disputed/amended/finalized; result is set at determination, settlement_ts at finalization.", "https://docs.kalshi.com/getting_started/market_lifecycle"),
    ("Create Order V2", "POST /portfolio/events/orders; bid/ask YES-side single book, fixed-point count/price, required TIF and self-trade prevention; legacy v1 writes removed.", "https://docs.kalshi.com/api-reference/orders/create-order-v2"),
    ("Balance, Positions & Settlements", "Official account reconciliation fields and pagination/valuation semantics.", "https://docs.kalshi.com/api-reference/portfolio/get-positions"),
    ("Kalshi Fee Schedule", "General taker formula and series-specific multipliers/maker schedules; simulated fees are estimates until exchange fills reconcile.", "https://kalshi.com/fee-schedule"),
    ("Kalshi WebSockets", "Authenticated handshake even for public channels; ticker, trade, orderbook_delta and lifecycle recommendations.", "https://docs.kalshi.com/getting_started/quick_start_websockets"),
    ("Supabase Edge Functions", "Deno runtime, request-scoped functions and server-secret boundary.", "https://supabase.com/docs/guides/functions"),
    ("Supabase Cron & pg_net", "Second/minute schedules, asynchronous authenticated server-to-server collector invocation and run evidence.", "https://supabase.com/docs/guides/cron"),
    ("GitHub Pages publishing source", "Actions artifact versus branch publishing behavior used to audit dual publishers.", "https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site"),
]


def sources() -> str:
    rows = ''.join(f'<tr><td class="num">S-{i:02d}</td><td><a href="{esc(url)}" target="_blank" rel="noopener noreferrer"><strong>{esc(name)}</strong></a></td><td>{esc(detail)}</td><td class="num">2026-12-14</td></tr>' for i, (name, detail, url) in enumerate(SOURCES, 1))
    mappings = [
        ("yes_bid_dollars / yes_ask_dollars", "Fixed-point YES quote dollars; 0/1 empty-book sentinels display as blank where not executable."),
        ("last_price_dollars / previous_price_dollars", "Actual YES trade prices; sole basis for ≥$0.10 swing detection. Mid/quote changes never trigger trade alerts."),
        ("volume_24h_fp × notional_value_dollars", "24h payout-notional dollar activity per market, summed across all child markets of an event."),
        ("volume_24h_fp × last_price_dollars", "Explicitly labeled estimated cash turnover; blank when no positive last trade exists."),
        ("orderbook_fp.yes_dollars / no_dollars", "Ascending [price, quantity] bid levels. Opposite-side asks use $1 − bid and identical contract quantity."),
        ("result / status / settlement_ts", "Official yes/no determination and lifecycle state; price never infers outcome."),
        ("expected_roi", "Always null until a calibrated out-of-sample probability model exists. gross_payoff_roi is winning payoff/cost, not expected ROI."),
    ]
    mapping_rows = ''.join(f'<tr><td><code>{esc(field)}</code></td><td>{esc(meaning)}</td><td><a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener noreferrer">Official schema ↗</a></td></tr>' for field, meaning in mappings)
    return f"""<section class="card"><div class="card-head"><div><h2>Trusted source register</h2><p>Primary documentation and official settlement/context publishers used by the terminal</p></div></div><div class="table-wrap"><table><thead><tr><th>ID</th><th>Official source</th><th>Verified use in this repository</th><th>Checked</th></tr></thead><tbody>{rows}</tbody></table></div></section>
<section class="card"><div class="card-head"><div><h2>Line-by-line schema interpretation</h2><p>Values that cannot be confirmed are left blank and flagged rather than inferred</p></div></div><div class="table-wrap"><table><thead><tr><th>Field / derived value</th><th>Terminal meaning &amp; limitation</th><th>Source</th></tr></thead><tbody>{mapping_rows}</tbody></table></div></section>"""


def executive() -> str:
    return f"""{kpis()}<section class="grid-2"><article class="card card-pad prose"><p class="eyebrow">Executive position</p><h2 style="margin-top:0">A source-first demo desk, not a simulated feed in disguise.</h2><p>The terminal separates five market universes, ranks grouped events by actual 24-hour payout-notional activity, and follows leaders to official Yes/No settlement. Authenticated account data and public browser reads are isolated from all signing keys.</p><p>Security and execution are deliberately bounded: public order writes are disabled; server-only V2 orders are capped at $1 per IOC and three per UTC day. Paper trading and the funded demo account are presented as distinct ledgers.</p></article>
<article class="card card-pad prose"><p class="eyebrow">Trader simplification shipped</p><ul><li>One decision strip: what moved, where activity is, what closes next.</li><li>Top five events per topic with expandable child contracts.</li><li>One sticky inspector: price window, executable quotes and YES/NO depth.</li><li>Two alert streams with explicit score/payoff semantics and source links.</li><li>Topic, strategy and trade-type performance lenses; no ROI claim without a closed denominator.</li><li>CSV exports retain source URLs for Google Sheets and audit review.</li></ul></article></section>
<section class="card"><div class="card-head"><div><h2>Current category leaders &amp; finding</h2><p>Updated from the complete official scan; not trade recommendations</p></div></div><div class="table-wrap"><table><thead><tr><th>Topic</th><th>#1 live event</th><th class="num">24h payout $</th><th class="num">Est. turnover</th><th>Finding</th><th>Sources</th></tr></thead><tbody id="leaderBody"></tbody></table></div></section>
<section><div class="page-head" style="margin-top:20px"><div><p class="eyebrow">Recommendations</p><h2>Prioritized path to greater live interactivity</h2></div></div><div class="grid-3">
<article class="recommendation"><span class="priority">P0 · STREAMING</span><h3>Persistent authenticated WebSocket worker</h3><p>Relay ticker, trade, orderbook_delta and lifecycle_v2 with sequence checks and REST overlap reconciliation. Use Kalshi’s dedicated demo user host for fills/orders. Edge Functions remain the API/read cache, not a pretend socket daemon.</p></article>
<article class="recommendation"><span class="priority">P0 · SECURITY</span><h3>Rotate the exposed key &amp; unify automation</h3><p>Revoke the chat-exposed demo key, replace only server secrets, and consolidate parallel engines into one scheduler/rate-budget owner. Require authenticated operator MFA before ever adding manual order buttons.</p></article>
<article class="recommendation"><span class="priority">P1 · MODEL EVIDENCE</span><h3>Walk-forward probability calibration</h3><p>Evaluate Brier score, log loss, calibration buckets and net-of-fee/slippage returns by topic. Only then populate expected ROI or auto-size positions; retain execution-quality filtering as a separate feature.</p></article>
<article class="recommendation"><span class="priority">P1 · CATALYSTS</span><h3>Timestamp-matched official catalysts</h3><p>Ingest AAA/EIA release calendars, FEC filings, official awards feeds, CF Benchmarks notices and tour leaderboards. Display confidence only when publication and trade timestamps align; never infer causality from topic alone.</p></article>
<article class="recommendation"><span class="priority">P2 · DECISION UX</span><h3>Progressive trader controls</h3><p>Add a keyboard command palette, multi-contract overlay, cumulative depth/imbalance, watchlist alerts and a “why this matters” drawer while keeping the default screen limited to the next actionable decision.</p></article>
<article class="recommendation"><span class="priority">P2 · PORTFOLIO RISK</span><h3>Shard-aware exposure &amp; reconciliation</h3><p>Track exchange_index collateral, mutually exclusive event exposure, stale marks and settlement timers. Reconcile user WebSocket fills to REST snapshots and alert on unexplained balance deltas.</p></article>
</div></section>"""


def topic_page(slug: str) -> str:
    title, description, url1, label1, url2, label2 = TOPIC_COPY[slug]
    return f"""<div class="callout"><strong>{esc(title)}.</strong> {esc(description)} Context sources — <a href="{esc(url1)}" target="_blank" rel="noopener noreferrer">{esc(label1)}</a> and <a href="{esc(url2)}" target="_blank" rel="noopener noreferrer">{esc(label2)}</a> — may help research a move but are not asserted causes.</div>{workspace()}"""


BODY_BUILDERS = {
    'portfolio': portfolio,
    'strategies': strategies,
    'resolutions': resolutions,
    'flagged': flagged,
    'connections': connections,
    'verification': verification,
    'sources': sources,
    'executive': executive,
}

META = {
    'portfolio': ("Account & performance", "Demo account and paper portfolio", "Reconciled Kalshi demo cash, positions, orders, fills and settlements—clearly separated from fee-aware simulated strategy performance."),
    'strategies': ("Automated evidence", "Strategy lab & causal replay", "Transparent swing strategies tested with fixtures first and replayed causally over verified Kalshi demo observations."),
    'resolutions': ("Lifecycle tracker", "Every leader through Yes / No", "Active and closed contracts remain under watch until official determination and finalization—never settled from price proximity."),
    'flagged': ("Public irregularity register", "Flagged for Review", "Security, data, model and deployment limitations with official sources, impact and manual-review actions."),
    'connections': ("Integration evidence", "Connected workspace", "Verified GitHub, Vercel, Supabase, Linear, Notion, Google Docs, Google Sheets and Google Drive resources—with limitations kept visible."),
    'verification': ("Measured, not assumed", "Verification & source coverage", "Live probes, automated tests, collector health and row-level official-link coverage."),
    'sources': ("Primary documentation", "Official sources & schema notes", "Every field mapping, lifecycle rule and execution path tied to trusted primary documentation."),
    'executive': ("Decision brief", "Executive summary", "What is live, what is simulated, what is bounded, and the highest-value path to a faster and more trustworthy trader workflow."),
}


def footer() -> str:
    return """<footer class="site-footer"><div class="footer-inner"><div><strong>ZENCORYX · KALSHI DEMO ONLY</strong> · No production host routing · No browser credentials · <span id="releaseTime">Loading release</span><br>Market context is research, not financial advice or proof of causality.</div><div class="footer-links"><a href="https://docs.kalshi.com/getting_started/api_environments" target="_blank" rel="noopener noreferrer">Official API environments</a><a href="https://demo.kalshi.co/" target="_blank" rel="noopener noreferrer">Kalshi Demo</a><a href="sources.html">Source register</a><a href="flagged.html">Flagged for Review</a><a href="https://github.com/itchywonton558-del/Zencoryx1" target="_blank" rel="noopener noreferrer">GitHub</a></div></div></footer>"""


def build_page(filename: str, key: str, title: str, description: str, body: str, topic: str | None, actions: str = '') -> str:
    topic_attr = f' data-topic="{topic}"' if topic else ''
    return f"""{head(title, description)}
<body data-page="{key}"{topic_attr}>{navigation(filename, topic)}
<main id="main" class="shell">{page_header('Kalshi demo · verified market workspace' if key in ('dashboard','topic') else META[key][0], title, description, actions)}
<div class="stack">{body}</div>
<noscript><div class="banner info" style="margin-top:16px"><p>JavaScript is required for live tables and charts. No static market values are embedded because they would become stale. Inspect the <a href="https://external-api.demo.kalshi.co/trade-api/v2/markets?status=open&amp;limit=20&amp;mve_filter=exclude">official Kalshi demo market endpoint</a> or <a href="sources.html">source register</a>.</p></div></noscript>
</main>{event_dialog() if key in ('dashboard','topic') else ''}{footer()}
<script src="config.js"></script><script type="module" src="assets/terminal.js"></script></body></html>
"""


def main() -> None:
    check_only = '--check' in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)

    def emit(filename: str, content: str) -> None:
        destination = OUT / filename
        if check_only:
            if not destination.exists() or destination.read_text() != content:
                raise SystemExit(f'{destination.relative_to(ROOT)} is stale; run npm run build:desk')
        else:
            destination.write_text(content)

    overview = build_page(
        'index.html', 'dashboard',
        'See the move. Inspect the liquidity. Follow the outcome.',
        'Highest-dollar Kalshi demo events across Gas Prices, Elections, Culture, Crypto and Golf—grouped, sourced and ranked without synthetic fallbacks.',
        kpis() + workspace(), None,
        '<button id="exportEvents" class="btn" type="button">Export ranked events CSV</button>',
    )
    emit('index.html', overview)
    for slug, label, filename in TOPICS:
        title, description, *_ = TOPIC_COPY[slug]
        page = build_page(
            filename, 'topic', f'{label} — live Kalshi demo events',
            f'{description} Top five grouped events ranked by verified 24-hour payout-notional activity.',
            kpis() + topic_page(slug), slug,
            '<button id="exportEvents" class="btn" type="button">Export topic CSV + sources</button>',
        )
        emit(filename, page)
    for filename, key, nav_title in PAGES:
        if filename == 'index.html':
            continue
        eyebrow, title, description = META[key]
        actions = ''
        emit(filename, build_page(filename, key, title, description, BODY_BUILDERS[key](), None, actions))
    count = len(list(OUT.glob('*.html')))
    print(f'Verified {count} generated terminal HTML pages.' if check_only else f'Generated {count} terminal HTML pages in {OUT}')


if __name__ == '__main__':
    main()
