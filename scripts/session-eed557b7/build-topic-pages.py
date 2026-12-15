#!/usr/bin/env python3
"""session eed557b7 — generate the five category subpages (idempotent)."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / 'docs' / 'session-eed557b7'

TOPICS = {
    'gas': ('Gas prices', 'Average gas price markets'),
    'elections': ('Elections', 'Election and political markets'),
    'culture': ('Culture', 'Culture and awards markets'),
    'crypto': ('Crypto', 'Crypto price markets'),
    'golf': ('Golf', 'Golf and tour markets'),
}

NAV = [
    ('index.html', 'Landing'),
    ('dashboard.html', 'Dashboard'),
    ('gas.html', 'Gas'),
    ('elections.html', 'Elections'),
    ('culture.html', 'Culture'),
    ('crypto.html', 'Crypto'),
    ('golf.html', 'Golf'),
    ('strategy.html', 'Strategy lab'),
    ('portfolio.html', 'Portfolio'),
    ('verification.html', 'Verification'),
    ('limitations.html', 'Limitations'),
    ('flagged.html', 'Flagged'),
]

TEMPLATE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{label} — Kalshi demo · session eed557b7</title>
<link rel="stylesheet" href="style.css">
</head>
<body data-page="topic" data-topic="{topic}">
<header class="site"><div class="bar">
  <div class="brand">{label} <small>category page · session eed557b7 · Kalshi demo</small></div>
  <nav class="top">
{nav}
  </nav>
</div></header>
<div class="wrap">
  <h1>{label}</h1>
  <p class="lead">{desc} — scope: this topic only, no bleed from the other four. Every row links to its official Kalshi source.</p>
  <div class="notice" id="feedStatus"><span class="chip">Loading…</span></div>
  <div class="grid kpis">
    <div class="card kpi"><small>Markets in topic</small><strong id="kpiMarkets">—</strong></div>
    <div class="card kpi"><small>&ge;$0.10 swing alerts</small><strong id="kpiAlerts">—</strong></div>
    <div class="card kpi"><small>Model high-ROI alerts</small><strong id="kpiHighRoi">—</strong></div>
    <div class="card kpi"><small>Recorded resolutions</small><strong id="kpiResolved">—</strong></div>
  </div>
  <nav class="pager">
    <a href="dashboard.html">&larr; All topics</a>
{pager}
  </nav>
  <h2>{label} markets <span class="badge-source" id="marketCount">&mdash;</span></h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Event / market</th><th>Topic</th><th class="num">YES price</th><th class="num">24h volume</th><th class="num">Open interest</th><th>Status</th><th>Source</th></tr></thead>
    <tbody id="marketRows"><tr><td colspan="7" class="empty">Loading market snapshot…</td></tr></tbody>
  </table></div>
  <h2>Scrolling alert chats</h2>
  <div class="chats">
    <div class="chat-box">
      <div class="chat-head"><b>All-event swing chat</b><span class="chip" id="countAll">0</span><span class="badge-source">this topic only</span></div>
      <div class="chat-body" id="chatAll" aria-live="polite"><div class="empty">Loading…</div></div>
    </div>
    <div class="chat-box">
      <div class="chat-head"><b>Model high-ROI chat</b><span class="chip warn" id="countRoi">0</span><span class="badge-source">heuristic &mdash; unvalidated</span></div>
      <div class="chat-body" id="chatRoi" aria-live="polite"><div class="empty">Loading…</div></div>
    </div>
  </div>
  <h2>Price chart &amp; liquidity</h2>
  <div class="chart-controls">
    <label class="badge-source">Market <select id="chartMarket" aria-label="Market to chart"></select></label>
    <span class="range" role="group" aria-label="Chart time window">
      <button data-window="60">60s</button>
      <button data-window="300">5m</button>
      <button data-window="3600" class="active">1h</button>
      <button data-window="21600">6h</button>
      <button data-window="86400">24h</button>
      <button data-window="604800">7d</button>
    </span>
  </div>
  <canvas class="chart" id="priceChart" aria-label="YES contract price over time"></canvas>
  <div class="legend">
    <span><i style="background:#4da3ff"></i> YES price</span>
    <span><i style="background:#35c28d"></i> up-swing alert</span>
    <span><i style="background:#ef6b73"></i> down-swing alert</span>
    <span id="chartSource">Source loading…</span>
  </div>
  <p class="badge-source" id="chartNote">Time x-axis (s/m/h by range), price y-axis. Markers are correlation only.</p>
  <div class="grid cards" style="grid-template-columns: 1fr;">
    <div class="card"><div class="chart-controls"><b>Order-book liquidity ladder</b><span class="chip">bids only</span></div>
      <div id="orderbook"><div class="empty">Loading order book…</div></div></div>
  </div>
  <h2>Resolution tracking <span class="badge-source" id="resolutionCount">&mdash;</span></h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Market</th><th>Topic</th><th>Result</th><th>Settlement time</th><th>Source</th></tr></thead>
    <tbody id="resolutionRows"><tr><td colspan="5" class="empty">Loading resolutions…</td></tr></tbody>
  </table></div>
  <p class="badge-source" id="snapshotStamp"></p>
  <footer class="site"><a href="verification.html">Verification &rarr;</a> · <a href="flagged.html">Flagged for Review</a> · <a href="dashboard.html">Full dashboard</a></footer>
</div>
<script src="app.js"></script>
</body>
</html>
"""


def main() -> None:
    for topic, (label, desc) in TOPICS.items():
        nav_lines = []
        for href, text in NAV:
            cls = ' class="active"' if href == topic + '.html' else ''
            nav_lines.append(f'    <a href="{href}"{cls}>{text}</a>')
        nav = '\n'.join(nav_lines)
        pager_lines = []
        for t in TOPICS:
            cls = ' class="active"' if t == topic else ''
            pager_lines.append(f'    <a href="{t}.html"{cls}>{TOPICS[t][0]}</a>')
        pager = '\n'.join(pager_lines)
        html = TEMPLATE.format(label=label, topic=topic, desc=desc, nav=nav, pager=pager)
        (ROOT / f'{topic}.html').write_text(html)
        print(f'wrote {topic}.html ({len(html)} bytes)')


if __name__ == '__main__':
    main()
