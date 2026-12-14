import pathlib
ROOT=pathlib.Path("docs")
NAV=[("Home","index.html"),("Dashboard","dashboard.html"),("Gas Prices","topics/gas-prices.html"),("Elections","topics/elections.html"),("Culture","topics/culture.html"),("Crypto","topics/crypto.html"),("Golf","topics/golf.html"),("Portfolio","portfolio.html"),("Executive Summary","executive-summary.html"),("Limitations","limitations.html"),("🚩 Flagged for Review","flagged.html"),("Sources","sources.html")]
def relprefix(page):
    return "../" if "/topics/" in page or page.startswith("topics/") else ("../" if page.count("/")==1 and not page.startswith("topics") else "")
def nav(page, active):
    depth = page.count("/")
    p = "../"*depth
    items=[]
    for label,href in NAV:
        h = p+href
        cls=' class="active"' if href==active else ''
        items.append(f'<a href="{h}"{cls}>{label}</a>')
    return "".join(items)
def layout(title, page, active, body, extra_head=""):
    depth = page.count("/"); p="../"*depth
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Zencoryx Kalshi Demo</title><link rel="stylesheet" href="{p}assets/style.css">{extra_head}</head>
<body>
<header class="top"><div class="top-in"><a class="brand" href="{p}index.html">Zencoryx <span>Kalshi Demo</span></a>
<nav class="main" aria-label="Main">{nav(page,active)}</nav></div></header>
<main>{body}</main>
<footer><p>Zencoryx Kalshi Demo — built on the Kalshi <strong>demo</strong> environment (mock funds). Demo prices/behaviour may not reflect real markets (<a href="https://docs.kalshi.com/getting_started/demo_env" target="_blank" rel="noopener">official demo docs ↗</a>). Every market row links to its official Kalshi demo API record. Anything that cannot be confirmed from an official source is left blank and listed on the <a href="{p}flagged.html">Flagged for Review</a> page. No private keys are stored in this repo — see <a href="{p}limitations.html">Limitations</a>.</p></footer>
</body></html>"""

DASH = r'''
<p><span id="mode-badge" class="badge off">○ connecting…</span> <span id="live-base" class="small"></span> · Last update <span id="last-updated">—</span> · <span id="market-count">0</span> markets in scope</p>
<div id="sim-note" class="notice" style="display:none"></div>
<div class="kpis">
  <div class="kpi"><div class="v" id="kpi-paper">$0.00</div><div class="l">Paper P&amp;L (this browser)</div><div class="small" id="kpi-paper-n">0 paper trades</div></div>
  <div class="kpi"><div class="v">≥ $0.10</div><div class="l">Swing alert threshold (either direction)</div></div>
  <div class="kpi"><div class="v">5 topics</div><div class="l">Gas prices · Elections · Culture · Crypto · Golf only</div></div>
  <div class="kpi"><div class="v">Demo</div><div class="l">Kalshi demo env — mock funds, separate keys</div></div>
</div>

<div class="panel"><h2>📈 Price chart — <span id="chart-title">select a market below</span></h2>
<div id="chart-meta" class="small"></div>
<div class="controls" role="group" aria-label="Time range">
 <span class="small">X-axis window:</span>
 <button class="btn sm" data-range="seconds">Seconds</button>
 <button class="btn sm primary" data-range="minutes">Minutes</button>
 <button class="btn sm" data-range="hours">Hours</button>
 <span class="small">Y-axis: contract price ($0.00–$1.00)</span>
 <button class="btn sm" id="btn-retry-live">↻ Retry live Kalshi demo API</button>
</div>
<canvas id="price-chart" class="chart" width="1000" height="300"></canvas>
<p id="chart-note" class="small"></p>
<details><summary>How to read this chart (30 seconds)</summary>
<p class="small">Each dot is a polled price (live) or a 1-minute / 1-hour candlestick close from Kalshi where available. Amber dots mark steps of ≥ $0.10 between consecutive points — the same threshold that fires the chat alerts. “Seconds” uses our 15-second poll ticks (Kalshi candlesticks only offer 1-minute minimum — official docs); “Minutes” = 1-min candles; “Hours” = 1-hour candles.</p></details>
<div class="grid two">
 <div><h3>Order book depth — contracts available per price</h3><div id="orderbook-wrap"><p class="small">Select a market to load its book. Kalshi returns YES/NO bids as [price, quantity] levels; a YES bid at X equals a NO ask at 1−X.</p></div></div>
 <div><h3>Demo-account execution (server-gated)</h3>
   <p class="small">Real demo orders are only sent through the local/Vercel server proxy with <code>KALSHI_ALLOW_DEMO_ORDERS=1</code> and demo credentials in server env vars. The GitHub Pages build has no server and no keys, so these buttons stay disabled there — paper trading below always works.</p>
   <div class="controls"><button class="btn" id="btn-demo-refresh">↻ Load demo balance/positions</button>
   <button class="btn primary" id="btn-demo-buy" disabled>BUY YES (demo)</button><button class="btn" id="btn-demo-sell" disabled>SELL YES (demo)</button></div>
   <div id="demo-portfolio" class="small">Demo balance not loaded yet.</div><div id="demo-order-result" class="small"></div>
 </div>
</div>
</div>

<div class="grid two">
 <div class="panel"><h2>💬 Alert chat — all events</h2><p class="small">Every ≥ $0.10 swing, in real time. Hover to pause scrolling.</p><div id="chat-all" class="chat"></div></div>
 <div class="panel"><h2>💬 Alert chat — high ROI only ★</h2><p class="small">Same swings, filtered by the project ROI model (score ≥ 45, formula below).</p><div id="chat-roi" class="chat"></div></div>
</div>

<div class="panel"><h2>📋 Markets by topic — ranked by notional value</h2>
<p class="small">“Highest dollar amount” = Kalshi field <code>notional_value_dollars</code> (descending). Only the five requested topics are shown; classification is this project’s keyword heuristic over the API title/subtitle/series fields — each row links to the official API record so you can verify. Click a row to chart it. * Field documented at <a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener">Get Markets ↗</a></p>
<div id="markets-wrap"><p class="small">Loading…</p></div></div>

<div class="panel"><h2>🤖 Auto paper-trading strategies</h2>
<p class="small">Simulated trades test four strategies against the same live/demo (or simulation) stream. Toggle them, watch P&amp;L per strategy × topic below, then export the log.</p>
<div class="controls">
 <label><input type="checkbox" data-strat="momentum" checked> Momentum follow</label>
 <label><input type="checkbox" data-strat="fade" checked> Fade the swing</label>
 <label><input type="checkbox" data-strat="longshot_value" checked> Longshot value (≤ $0.15)</label>
 <label><input type="checkbox" data-strat="favorite_hold" checked> Favorite hold (≥ $0.85)</label>
 <button class="btn sm" id="btn-export">⬇ Export trades CSV</button>
 <button class="btn sm warn" id="btn-clear-paper">Clear paper trades</button>
</div>
<details><summary>Strategy definitions</summary><ul class="small">
<li><strong>Momentum follow</strong> — on a ≥ $0.10 swing, buy YES after an up-swing, NO after a down-swing ($10 notional).</li>
<li><strong>Fade the swing</strong> — opposite side of the same swing (mean-reversion bet).</li>
<li><strong>Longshot value</strong> — first time a market trades ≤ $0.15, buy $10 YES once.</li>
<li><strong>Favorite hold</strong> — first time a market trades ≥ $0.85, buy $10 YES once and hold to resolution.</li>
<li>Paper P&amp;L marks to current price while open; on resolution it settles at $1/$0 from Kalshi’s <code>result</code> field. These are project-defined rules, not Kalshi figures.</li></ul></details>
<div id="trades-wrap"></div>
<h3>Performance by strategy × topic</h3><div id="trade-summary"></div>
</div>

<div class="panel"><h2>✅ Resolutions tracker</h2><p class="small">Settled markets from the demo API with Kalshi’s final <code>result</code> (yes/no). Open paper trades on these tickers settle automatically. Source: <a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener">Get Markets (status=settled) ↗</a></p>
<div id="resolutions-wrap"><p class="small">Loading resolutions…</p></div></div>

<div class="panel"><h2>🎯 High-ROI model (project-defined, transparent)</h2>
<p class="small">Score = liquidity points (24h volume, max 30) + spread tightness (max 20: ≤2¢→20, ≤5¢→14, ≤10¢→7) + swing size (max 30) + price-sanity bonus (10 if $0.10–$0.90). <strong>High ROI = score ≥ 45.</strong> This filters the ★ chat and adds the badge in the table. It is a screening heuristic for further manual review — not investment advice and not a Kalshi metric.</p>
<h3>Recent alerts table</h3><div id="alerts-table"></div></div>

<div class="panel"><h2>🚀 Making this page more live (implemented + roadmap)</h2><ul class="small">
<li>✅ 15-second polling of the demo API with live/sim badge, per-market candlestick charts, and order-book depth bars.</li>
<li>✅ Auto-scrolling alert chats and jump markers on charts for every ≥ $0.10 move, with context links (settlement sources + rules).</li>
<li>✅ Paper-trade auto-strategies with live mark-to-market P&amp;L, CSV export, and resolution settlement.</li>
<li>🔲 WebSocket streaming (ticker + orderbook_delta channels) — needs signed handshake via the server proxy; documented on Limitations. Polling remains the fallback.</li>
<li>🔲 News-context links matched to spike timestamps (currently: official settlement-source links per market) and sound/flash alerts for the ★ chat.</li>
<li>🔲 Supabase persistence of ticks/alerts/trades so history survives browser restarts (schema applied; writer service is the next step).</li></ul></div>
<script src="__PREFIX__assets/app.js"></script>
'''

def dash_page(title, page, active, locked_topic=None, intro=""):
    body = intro + DASH
    body = body.replace("__PREFIX__", "../"*page.count("/"))
    tattr = f' data-topic="{locked_topic}"' if locked_topic else ""
    # inject data-topic onto body via a marker script replacement: simplest is wrap main content attr
    html = layout(title, page, active, body, extra_head='<meta name="description" content="Live Kalshi demo dashboard: topic-filtered markets, >= $0.10 swing alerts, charts, order books and paper trading.">')
    html = html.replace('<body>', f'<body{tattr} data-page="dashboard">')
    return html

# Dashboard
(ROOT/"dashboard.html").write_text(dash_page("Live Dashboard","dashboard.html","dashboard.html"))
# Portfolio page = dashboard with trades focus (reuse)
(ROOT/"portfolio.html").write_text(dash_page("Portfolio & Strategies","portfolio.html","portfolio.html", intro='<h1>Portfolio &amp; strategy analysis</h1><p class="lead">Paper portfolio lives in this browser (localStorage) and marks to market live; the Kalshi demo balance loads through the server proxy when configured. Trades are categorized by strategy × topic × side, settled on Kalshi resolution, and exportable as CSV for the Google Sheet / Supabase log. Scroll to “Auto paper-trading strategies” for the full table, or jump to the demo-account panel on the chart card.</p>'))
# Topic pages
topics={
 "gas-prices":("Gas Prices","Gasoline and diesel price markets from the Kalshi demo API, ranked by notional value."),
 "elections":("Elections","Election and officeholder markets from the Kalshi demo API, ranked by notional value."),
 "culture":("Culture","Film, music, awards and entertainment markets from the Kalshi demo API, ranked by notional value."),
 "crypto":("Crypto","Bitcoin, Ethereum and other crypto markets from the Kalshi demo API, ranked by notional value."),
 "golf":("Golf","Golf markets from the Kalshi demo API, ranked by notional value."),
}
for slug,(label,desc) in topics.items():
    intro=f'<h1>{label}</h1><p class="lead">{desc} Only this topic is shown here — use the Dashboard for all five topics together. Classification is keyword-based over official API fields; verify any row via its API source link. <span class="unverified">Classification itself is unverified by Kalshi</span> (see Flagged for Review).</p>'
    (ROOT/"topics"/f"{slug}.html").write_text(dash_page(label, f"topics/{slug}.html", f"topics/{slug}.html", locked_topic=slug, intro=intro))
print("pages built")
