#!/usr/bin/env python3
"""Generate the A9 source-linked static site from a verified data register.

Every static table row is emitted with an absolute official-source link.
Rows whose value is blank are marked unverified; no example market values are generated.
"""
from __future__ import annotations
import html
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REPORT = ROOT / "reports" / "a9a54808"
SITE = ROOT / "site" / "a9"
DATA = json.loads((REPORT / "data.json").read_text())

def esc(x) -> str:
    return html.escape("" if x is None else str(x), quote=True)

def link(url: str, label: str = "official source") -> str:
    return f'<a class="source" href="{esc(url)}" target="_blank" rel="noreferrer">{esc(label)}</a>'

def blank(reason: str = "unverified — blank") -> str:
    return f'<span class="blank-cell"></span> <span class="flag">{esc(reason)}</span>'

def render_table(rows, columns, source_key="source"):
    out = ['<div class="table-wrap"><table><thead><tr>']
    out.extend(f"<th>{esc(label)}</th>" for label, _ in columns)
    out.append("<th>Official source</th></tr></thead><tbody>")
    for row in rows:
        src = row.get(source_key)
        if not src or not str(src).startswith("https://"):
            raise ValueError(f"Missing official source link in row: {row}")
        status = str(row.get("status", ""))
        out.append("<tr>")
        for _, key in columns:
            val = row.get(key, "")
            if val == "" and ("unverified" in status.lower() or "blank" in key.lower()):
                out.append(f"<td>{blank('unverified — blank')}</td>")
            elif key == "status" and "unverified" in status.lower():
                out.append(f'<td><span class="badge warn">{esc(val)}</span></td>')
            elif key == "status" and "verified" in status.lower():
                out.append(f'<td><span class="badge live">{esc(val)}</span></td>')
            else:
                out.append(f"<td>{esc(val)}</td>")
        out.append(f"<td>{link(src, 'source')}</td></tr>")
    out.append("</tbody></table></div>")
    return "".join(out)

def nav(base: str):
    items = [
        ("index.html", "Home"), ("dashboard.html", "Live dashboard"),
        ("executive-summary.html", "Executive summary"), ("sources.html", "Sources"),
        ("connections.html", "Connections"), ("portfolio.html", "Portfolio"),
        ("strategies.html", "Strategies"), ("verification.html", "Verification"),
        ("flagged.html", "Flagged for Review"),
    ]
    return '<nav aria-label="Primary">' + "".join(
        f'<a href="{esc(base + href)}">{esc(label)}</a>' for href, label in items
    ) + "</nav>"

def page(base: str, title: str, body: str, live: str = "0", topic: str = "") -> str:
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{esc(title)} — Zencoryx Kalshi Demo</title>
<link rel="stylesheet" href="{esc(base)}assets/site.css">
<script src="{esc(base)}assets/app.js" defer></script>
</head><body data-live="{esc(live)}" data-topic="{esc(topic)}">
<header><div class="wrap"><div class="brand"><div class="logo">K</div><div><h1>KALSHI DEMO · ZENCORYX</h1><p>Source-linked market monitor · public data only</p></div></div>{nav(base)}</div></header>
<main class="wrap">{body}</main>
<footer><div class="wrap" style="padding-left:0;padding-right:0">Demo data only. No investment advice. No private key is stored in this site. {link('https://docs.kalshi.com/getting_started/api_environments','Kalshi official API environments')} · {link(DATA['github_pages_url'],'GitHub Pages')}</div></footer>
</body></html>"""

def topic_cards(base: str):
    topics = [
        ("topics/gas-prices.html", "⛽", "Gas prices", "Energy and fuel contracts"),
        ("topics/elections.html", "▤", "Elections", "Election and politics contracts"),
        ("topics/culture.html", "✦", "Culture", "Entertainment and culture contracts"),
        ("topics/crypto.html", "₿", "Crypto", "Crypto and digital-asset contracts"),
        ("topics/golf.html", "⛳", "Golf", "Golf event contracts"),
    ]
    return '<div class="topics">' + "".join(
        f'<a class="topic" href="{esc(base + href)}"><span>{icon}</span><b>{esc(label)}</b><small>{esc(note)}</small></a>'
        for href, icon, label, note in topics
    ) + '</div>'

def landing(base: str, root: bool = False):
    other = ""
    if root:
        candidates = [
            ("docs/index.html", "Earlier docs dashboard"),
            ("dashboard.html", "Earlier root dashboard"),
            ("pages/flagged-review.html", "Earlier category-review view"),
            ("EXECUTIVE_SUMMARY.md", "Earlier executive summary"),
            ("VERIFICATION.md", "Earlier verification notes"),
            ("reports/a9a54808/README.md", "A9 audit report"),
        ]
        existing = [(p, label) for p, label in candidates if (ROOT / p).exists()]
        if existing:
            other = '<section class="panel"><h2>Other integrated views</h2><p class="muted small">Parallel-session work is preserved and linked here. The A9 canonical dashboard is under <code>site/</code>.</p><div class="section-links">' + "".join(
                f'<a href="{esc(p)}"><b>{esc(label)}</b><small>{esc(p)}</small></a>' for p, label in existing
            ) + "</div></section>"
    body = f"""
<section class="hero"><div class="eyebrow">Kalshi demo · source-verified workspace</div>
<h2>See the market. Trust the source.</h2>
<p>A clean, simple dashboard for gas prices, elections, culture, crypto, and golf. Live values come only from official public Kalshi endpoints through read-only proxies. Unverified values are left blank and flagged — never filled in.</p>
<div class="actions"><a class="btn primary" href="{esc(base)}dashboard.html">Open live dashboard</a><a class="btn" href="{esc(base)}executive-summary.html">Executive summary</a><a class="btn" href="{esc(base)}flagged.html">Flagged for Review</a></div>
<div class="notice"><b>Data status:</b> <span id="dataStatus"><span class="badge blank">static page — open dashboard for live feed</span></span> · <span id="feedName">—</span>. Public REST responses are cached and may lag; authenticated WebSockets require a secure server-side signer. {link('https://docs.kalshi.com/getting_started/quick_start_market_data','official market-data guide')}</div>
</section>
<section class="grid"><div class="card"><div class="label">Verified source rows</div><div class="value">{len(DATA['sources'])}</div><small>official-source links</small></div><div class="card"><div class="label">Requirements</div><div class="value">{len(DATA['requirements'])}</div><small>organized and analyzed</small></div><div class="card"><div class="label">Connected tools</div><div class="value">{len(DATA['connections'])}</div><small>limitations logged</small></div><div class="card"><div class="label">Flagged items</div><div class="value">{len(DATA['flags'])}</div><small>non-blocking review</small></div></section>
<section class="panel"><h2>Topics</h2><p class="muted small">Topics are separate; events within a topic are grouped by the official event ticker.</p>{topic_cards(base)}</section>
<section class="panel"><h2>Key verified findings</h2>{render_table(DATA['sources'][:8], [('ID','id'),('Claim','claim'),('Verified value','value'),('Status','status'),('Note','note')])}<p class="small muted"><a href="{esc(base)}sources.html">View the full source matrix and requirements register →</a></p></section>
{other}
"""
    return page(base, "Landing", body, live="1" if root else "0")

def dashboard_page():
    body = """
<section class="hero"><div class="eyebrow">Live dashboard</div><h2>Public Kalshi demo feed</h2><p class="muted">Only official public market fields are shown. Exact traded-dollar volume, causal jump links, high-ROI model rankings, and demo-account balances are blank where no official value is available.</p>
<div class="status-line"><span id="dataStatus"><span class="badge blank">Connecting…</span></span><span class="pill">Feed: <b id="feedName">—</b></span><span class="pill">Markets: <b id="marketCount">—</b></span><span class="pill">Alerts: <b id="alertCount">—</b></span><span class="pill">Updated: <b id="lastUpdated">—</b></span></div>
<div class="actions"><button class="btn" id="refreshBtn">↻ Refresh feed</button><button class="btn" id="autoSimBtn">Auto simulation: ON</button><button class="btn" id="simBtn">Run one simulated trade</button><button class="btn" id="clearSimBtn">Clear simulated trades</button><select id="strategySelect" aria-label="Strategy type"><option value="momentum">momentum</option><option value="mean_reversion">mean_reversion</option><option value="breakout">breakout</option></select></div>
<div class="notice"><b>SIMULATED trading only.</b> Browser-local strategy tests use official public prices; no exchange order is submitted. Demo-account execution is disabled until a rotated key is stored server-side and a risk gate is tested. <a href="https://docs.kalshi.com/getting_started/quick_start_create_order" target="_blank" rel="noreferrer">official order guide</a></div>
</section>
<section class="panel"><h2>Choose a topic</h2><div class="topic-tabs"><button class="btn active" data-topic-filter="all">All five topics</button><button class="btn" data-topic-filter="gas-prices">Gas prices</button><button class="btn" data-topic-filter="elections">Elections</button><button class="btn" data-topic-filter="culture">Culture</button><button class="btn" data-topic-filter="golf">Golf</button><button class="btn" data-topic-filter="crypto">Crypto</button></div><p class="small muted">Topic assignment is a heuristic over official fields and is flagged unverified in the table. <a href="https://docs.kalshi.com/api-reference/events/get-events" target="_blank" rel="noreferrer">official Get Events</a></p></section>
<section class="two"><article class="panel"><div class="controls"><h3 style="margin:0">Contract price movement</h3><select id="marketSelect" aria-label="Select market"></select><select id="periodSelect" aria-label="Chart window"><option value="30000">30 seconds</option><option value="300000" selected>5 minutes</option><option value="3600000">1 hour</option></select></div><div class="chart" id="priceChart"></div><p class="small muted">X = time, Y = current contract price ($0–$1). Simplified SVG; no invented historical points.</p></article><article class="panel"><h3>Live alert streams</h3><p class="small muted">Threshold: absolute change ≥ $0.10 in <code>last_price_dollars</code> between official polls. <a href="https://docs.kalshi.com/api-reference/market/get-market" target="_blank" rel="noreferrer">official price field</a></p><div class="controls"><b>All events</b><b>High-ROI model filter</b></div><div class="two" style="grid-template-columns:1fr 1fr"><div class="chat" id="chatAll" aria-label="All-events scrolling chat"></div><div class="chat" id="chatHigh" aria-label="High-ROI model scrolling chat"></div></div></article></section>
<section class="panel"><h2>Highest-activity live events</h2><p class="small muted">Sorted by official <code>volume_24h_fp</code> contracts. “Highest dollar amount” is flagged because unauthenticated REST does not publish an unambiguous traded-dollar total. <a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noreferrer">official Get Markets</a></p><div id="marketTable"></div></section>
<section class="two"><article class="panel"><h2>Liquidity / contracts at price</h2><div id="orderbookTable"></div></article><article class="panel"><h2>Resolution tracker</h2><div id="resolutionTable"></div></article></section>
<section class="panel"><h2>Simulated trades and strategy analysis</h2><div class="sim">All rows below are <b>SIMULATED</b>. They are not exchange fills and are not demo-account performance. <a href="https://docs.kalshi.com/getting_started/quick_start_create_order" target="_blank" rel="noreferrer">official order lifecycle</a></div><div id="simTrades"></div><h3 style="margin-top:16px">Performance by trade type</h3><div id="strategyPerformance"></div></section>
"""
    return page("", "Live Dashboard", body, live="1")

def topic_page(slug, label, note):
    body = f"""
<section class="hero"><div class="eyebrow">Topic view</div><h2>{esc(label)}</h2><p class="muted">{esc(note)} Events are grouped by official <code>event_ticker</code>. Topic matching is a heuristic over official market fields and remains flagged unverified. <a href="https://docs.kalshi.com/api-reference/events/get-events" target="_blank" rel="noreferrer">official Get Events</a></p><div class="actions"><a class="btn" href="../dashboard.html">← Back to dashboard</a><button class="btn" id="refreshBtn">↻ Refresh feed</button></div><div class="status-line"><span id="dataStatus"><span class="badge blank">Connecting…</span></span><span class="pill">Feed: <b id="feedName">—</b></span></div></section>
<section class="panel"><h2>Grouped live events</h2><div id="topicMarkets"></div></section>
<section class="panel"><h2>Topic source note</h2><div class="unverified">Specific website links that may have caused a ≥ $0.10 jump are left blank. Settlement sources returned by Kalshi are official references, not proof of causation. <a href="https://docs.kalshi.com/api-reference/events/get-events" target="_blank" rel="noreferrer">official Get Events</a></div></section>
"""
    return page("../", label, body, live="1", topic=slug)

def executive_page():
    body = f"""
<section class="hero"><div class="eyebrow">Executive summary</div><h2>What is built, what is verified, and what remains blank</h2><p class="muted">Prepared 2026-12-14 UTC by session <code>{esc(DATA['session'])}</code>. This summary preserves prior parallel-session work and adds a canonical, source-linked site.</p></section>
<section class="panel"><h2>Summary</h2><div class="callout">The site reads public Kalshi demo market data through a Supabase Edge Function or Vercel public proxy, displays simplified price charts, ≥ $0.10 alert streams, order-book depth, Yes/No resolution tracking, and browser-local simulated strategy tests. No private key is stored, no authenticated portfolio call is made, and no exchange order is submitted.</div><p class="small muted" style="margin-top:12px">Official docs: {link('https://docs.kalshi.com/getting_started/quick_start_market_data','public market data')} · {link('https://docs.kalshi.com/api-reference/market/get-market-orderbook','order book')} · {link('https://docs.kalshi.com/getting_started/quick_start_authenticated_requests','authentication')}</p></section>
<section class="panel"><h2>Findings and analysis</h2>{render_table(DATA['sources'], [('ID','id'),('Claim','claim'),('Verified value','value'),('Status','status'),('Analysis','note')])}</section>
<section class="panel"><h2>Non-blocking review items</h2>{render_table(DATA['flags'], [('ID','id'),('Issue','issue'),('Blank value','blank'),('Action','action')])}<p class="small muted">All items also appear on the clearly labeled <a href="flagged.html">Flagged for Review</a> page and in the connected issue log.</p></section>
"""
    return page("", "Executive Summary", body)

def sources_page():
    body = f"""
<section class="hero"><div class="eyebrow">Full requirements and sources</div><h2>Line-by-line source register</h2><p class="muted">Every table row carries an official-source link. Blank values are flagged unverified. This register is mirrored in Google Sheets, Supabase, and the A9 audit report.</p></section>
<section class="panel"><h2>Requirements list and analysis</h2>{render_table(DATA['requirements'], [('ID','id'),('Requirement','requirement'),('Confirmed value','value'),('Status','status'),('Analysis','note')])}</section>
<section class="panel"><h2>Official source matrix</h2>{render_table(DATA['sources'], [('ID','id'),('Claim','claim'),('Verified value','value'),('Status','status'),('Note','note')])}</section>
<section class="panel"><h2>Verified public demo event snapshot</h2><p class="small muted">Snapshot retrieved 2026-12-14 UTC from the official public demo <code>/events</code> endpoint. It is a schema/reference sample, not a ranking or trading recommendation.</p>{render_table(DATA['snapshot'], [('Event ticker','event_ticker'),('Title','title'),('Category','category'),('Subtitle','sub_title'),('Series ticker','series_ticker')])}</section>
"""
    return page("", "Sources and Requirements", body)

def connections_page():
    body = f"""
<section class="hero"><div class="eyebrow">Connected tools</div><h2>Limitations, attempted resolutions, and issue log</h2><p class="muted">All eight connected apps plus Kalshi public REST were validated or used. The GitHub connector is unsupported in Arena; authenticated git/gh operations were used instead.</p></section>
<section class="panel"><h2>Connection audit</h2>{render_table(DATA['connections'], [('Tool','tool'),('Observed state','observed'),('Resolution attempted','attempt'),('Follow-up','follow_up')])}</section>
<section class="panel"><h2>Issue log for manual review</h2>{render_table(DATA['flags'], [('ID','id'),('Issue','issue'),('Blank value','blank'),('Action','action')])}</section>
<section class="panel"><h2>Security finding</h2><div class="notice">A Kalshi API key ID and Ed25519 private key were pasted into chat. The values are treated as exposed, omitted from all repository and connector artifacts, and must be rotated/revoked. Official key guidance: {link('https://docs.kalshi.com/getting_started/api_keys','Kalshi API Keys')}.</div></section>
"""
    return page("", "Connections and Limitations", body)

def flagged_page():
    body = f"""
<section class="hero"><div class="eyebrow">Flagged for Review</div><h2>Unverified values and irregularities</h2><p class="muted">These non-blocking items are published for manual review with source links. No blank value has been inferred or filled.</p></section>
<section class="panel"><h2>Review register</h2>{render_table(DATA['flags'], [('ID','id'),('Issue','issue'),('Value left blank','blank'),('Recommended action','action')])}</section>
<section class="panel"><h2>Why the high-ROI chat is blank</h2><div class="unverified">The requested high-ROI model was not defined, and Kalshi public market data does not provide a model probability. Model probability and ROI remain blank; the selective chat does not rank events. {link('https://docs.kalshi.com/api-reference/market/get-market','official Get Market')}</div></section>
"""
    return page("", "Flagged for Review", body)

def verification_page():
    files = [
        "index.html", "site/a9/index.html", "site/a9/dashboard.html", "site/a9/assets/app.js", "site/a9/assets/site.css",
        "reports/a9a54808/data.json", "reports/a9a54808/build_site.py", "scripts/verify_site.py",
        "data/live_snapshot_a9a54808.csv", "api/a9-kalshi.js", "api/a9-portfolio.js", "api/a9-order.js", "COORDINATION.md"
    ]
    rows = []
    for i, p in enumerate(files, 1):
        exists = (ROOT / p).exists()
        rows.append({
            "id": f"V{i:02d}", "file": p, "claim": "present and generated/committed" if exists else "expected after final integration",
            "result": "pass" if exists else "pending", "source": f"https://github.com/itchywonton558-del/Zencoryx1/blob/main/{p}"
        })
    deploy_rows = [
        {"id": "D01", "claim": "GitHub Pages API status", "value": "built at pre-merge check", "status": "verified", "note": "confirm latest deployment after merge", "source": "https://github.com/itchywonton558-del/Zencoryx1/actions"},
        {"id": "D02", "claim": "Supabase public proxy", "value": "returned official demo market JSON", "status": "verified", "note": "CORS-enabled read-only allowlist", "source": "https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/kalshi-public-proxy?path=%2Fmarkets%3Flimit%3D3%26status%3Dopen%26mve_filter%3Dexclude"},
        {"id": "D03", "claim": "Vercel public proxy deployment", "value": "dpl_9opgc1JofY5KEBYh8VZJwGShxkBL", "status": "needs review", "note": "initializing at first check; verify READY", "source": "https://vercel.com/docs"}
    ]
    body = f"""
<section class="hero"><div class="eyebrow">Verification</div><h2>Build, link, source, and credential checks</h2><p class="muted">Run locally: <code>python3 reports/a9a54808/build_site.py &amp;&amp; python3 scripts/verify_site.py</code>. The verifier parses HTML, resolves local href/src paths, checks static table rows for source links, checks JavaScript syntax, and scans for private-key patterns.</p></section>
<section class="panel"><h2>Repository line-by-line artifact register</h2>{render_table(rows, [('ID','id'),('Artifact','file'),('Checked claim','claim'),('Result','result')])}</section>
<section class="panel"><h2>Official checks performed</h2>{render_table(DATA['sources'], [('ID','id'),('Claim','claim'),('Verified value','value'),('Status','status'),('Note','note')])}</section>
<section class="panel"><h2>Deploy verification</h2>{render_table(deploy_rows, [('ID','id'),('Claim','claim'),('Value','value'),('Status','status'),('Note','note')])}</section>
"""
    return page("", "Verification", body)

def portfolio_page():
    body = """
<section class="hero"><div class="eyebrow">Portfolio</div><h2>Demo account and simulated performance</h2><p class="muted">Demo-account values are blank because no rotated server-side key is configured. Simulated performance is browser-local and clearly separated.</p><div class="actions"><button class="btn" id="refreshBtn">↻ Refresh feed</button><a class="btn" href="dashboard.html">Open dashboard</a></div><div class="status-line"><span id="dataStatus"><span class="badge blank">Connecting…</span></span><span class="pill">Feed: <b id="feedName">—</b></span></div></section>
<section class="panel"><h2>Account and portfolio fields</h2><div id="demoAccount"></div></section>
<section class="panel"><h2>Simulated trade ledger</h2><div id="simTrades"></div></section>
<section class="panel"><h2>Performance by strategy / trade type</h2><div id="strategyPerformance"></div></section>
"""
    return page("", "Portfolio", body, live="1")

def strategies_page():
    body = f"""
<section class="hero"><div class="eyebrow">Strategies and suggestions</div><h2>Test results and a more live/interactive roadmap</h2><p class="muted">Simplified charts and tables keep the trader workflow readable. Suggestions are tied to official Kalshi documentation.</p><div class="actions"><button class="btn" id="refreshBtn">↻ Refresh feed</button><button class="btn" id="simBtn">Run one simulated trade</button><select id="strategySelect" aria-label="Strategy type"><option value="momentum">momentum</option><option value="mean_reversion">mean_reversion</option><option value="breakout">breakout</option></select></div></section>
<section class="panel"><h2>Strategy performance (SIMULATED)</h2><div id="strategyPerformance"></div></section>
<section class="panel"><h2>Simulated trades categorized by type</h2><div id="simTrades"></div></section>
<section class="panel"><h2>Suggestions to make the site more live and interactive</h2>{render_table(DATA['suggestions'], [('ID','id'),('Suggestion','suggestion'),('Confirmed basis','value'),('Status','status'),('Note','note')])}</section>
"""
    return page("", "Strategies and Suggestions", body, live="1")

def main():
    (SITE / "assets").mkdir(parents=True, exist_ok=True)
    (SITE / "topics").mkdir(parents=True, exist_ok=True)
    (SITE / "data").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(REPORT / "site.css", SITE / "assets" / "site.css")
    shutil.copyfile(REPORT / "app.js", SITE / "assets" / "app.js")
    (SITE / "data" / "source-register.json").write_text(json.dumps(DATA, indent=2) + "\n")
    (SITE / "index.html").write_text(landing("", False))
    (SITE / "dashboard.html").write_text(dashboard_page())
    (SITE / "executive-summary.html").write_text(executive_page())
    (SITE / "sources.html").write_text(sources_page())
    (SITE / "connections.html").write_text(connections_page())
    (SITE / "flagged.html").write_text(flagged_page())
    (SITE / "verification.html").write_text(verification_page())
    (SITE / "portfolio.html").write_text(portfolio_page())
    (SITE / "strategies.html").write_text(strategies_page())
    topics = [
        ("gas-prices", "Gas prices", "Fuel, gasoline, oil, and energy-related markets."),
        ("elections", "Elections", "Election, politics, and public-office markets."),
        ("culture", "Culture", "Entertainment, music, film, and cultural markets."),
        ("crypto", "Crypto", "Bitcoin, Ethereum, and digital-asset markets."),
        ("golf", "Golf", "Golf tournaments and golf-event markets."),
    ]
    for slug, label, note in topics:
        (SITE / "topics" / f"{slug}.html").write_text(topic_page(slug, label, note))
    (REPORT / "a9_landing.html").write_text(landing("site/a9/", True))
    print(f"Generated {len(list(SITE.rglob('*.html')))} HTML pages and {len(DATA['sources'])} source rows.")

if __name__ == "__main__":
    main()
