#!/usr/bin/env node
// Session b1bf3569 — writes the static HTML shells of docs/session-b1bf3569/ and the source
// register data/session-b1bf3569/sources.json. Offline: reads committed files only.
// Numbers quoted in prose are taken from research/results.json at build time; live numbers
// are filled in the browser by app.js / pages.js from data/session-b1bf3569/live/*.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const OUT = path.join(ROOT, 'docs/session-b1bf3569');
const DATA = path.join(ROOT, 'data/session-b1bf3569');
const rd = async (p, fb = null) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fb; } };
const R = await rd(path.join(DATA, 'research/results.json'));
const DM = await rd(path.join(DATA, 'research/dataset-manifest.json'));
const RC = await rd(path.join(DATA, 'research/recollection-check.json'));
const PM = await rd(path.join(DATA, 'probe/manifest.json'), { records: [] });
const REG = await rd(path.join(ROOT, 'scripts/session-b1bf3569/hypotheses.json'));
if (!R || !REG) throw new Error('research/results.json and hypotheses.json are required');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const usd = (x, dp = 0) => `${x < 0 ? '−' : x > 0 ? '+' : ''}$${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const pct = (x, dp = 0) => `${(x * 100).toFixed(dp)}%`;
const VT = { SUPPORTED_ON_DEMO: 'supported on demo', INCONCLUSIVE: 'inconclusive', REJECTED_NET: 'rejected (net loss)', INSUFFICIENT_SAMPLE: 'insufficient sample' };
const ids = Object.keys(R.results);
const res = (id) => R.results[id];
const hyp = (id) => R.hypotheses.find((h) => h.id === id);
const counts = ids.reduce((a, id) => { a[res(id).published_verdict] = (a[res(id).published_verdict] || 0) + 1; return a; }, {});
const U = R.universe;
const days = Math.round((Date.parse(U.grid.end) - Date.parse(U.grid.start)) / 86400000);
const usdAbs = (x, dp = 0) => `$${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const AN = Object.fromEntries((R.anomalies || []).map((a) => [a.ticker, a]));
const link = AN.KXLINKPERP1 || { hourly_moves_over_20pct: 0, hourly_returns: 0, funding_prints_at_cap: 0, funding_prints: 0 };
const silver = AN.KXSILVERPERP1 || { hourly_moves_over_20pct: 0, hourly_returns: 0 };
const n0 = (x) => Number(x).toLocaleString('en-US');
// which single market each paper gain leans on
const gainers = ids.filter((id) => res(id).total_net > 0);
const leanOn = gainers.reduce((a, id) => { const m = res(id).concentration.best_market; (a[m] ||= []).push(id); return a; }, {});
const leanText = Object.entries(leanOn).sort((a, b) => b[1].length - a[1].length).map(([m, list]) => `${m} for ${list.join(', ')}`).join('; ');
const BUILD = new Date().toISOString();

const NAV = [
  ['index.html', 'Dashboard'], ['stocks.html', 'Stocks'], ['commodities.html', 'Commodities'], ['futures.html', 'Futures'], ['crypto.html', 'Crypto'], ['macro.html', 'FX & rates'], ['perps.html', 'All perps'], null,
  ['trades.html', 'Trades & reasons'], ['strategies.html', 'Strategies'], ['robustness.html', 'Robustness'], ['account.html', 'Demo account'], null,
  ['executive-summary.html', 'Summary'], ['limitations.html', 'Limitations'], ['flagged.html', 'Flagged'], ['suggestions.html', 'Suggestions'], ['sources.html', 'Sources'],
];

function page({ file, page: pg, title, desc, body, category, current }) {
  const nav = NAV.map((n) => (n ? `<a href="${n[0]}"${n[0] === (current || file) ? ' aria-current="page"' : ''}>${esc(n[1])}</a>` : '<span class="sep" aria-hidden="true"></span>')).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Cross-asset perps desk (Kalshi demo)</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="noindex">
<link rel="stylesheet" href="style.css">
</head>
<body data-page="${pg}"${category ? ` data-category="${category}"` : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
<div class="top-in"><a class="brand" href="index.html"><b>Cross-asset perps desk</b><span>Kalshi demo · paper</span></a><div class="status" id="xa-status" aria-live="polite"><span class="pill plain warn">loading status…</span></div></div>
<nav class="tabs" aria-label="Sections">${nav}</nav>
</header>
<main id="main">
${body}
</main>
<footer><div class="in">
<div>Session b1bf3569 · Kalshi <b>demo</b> exchange (mock funds) · trades shown are <b>simulated paper trades</b> unless a row says “demo order” · not investment advice · nothing here is evidence about real markets.</div>
<div>Data: public Kalshi demo API (<a href="https://docs.kalshi.com/margin" target="_blank" rel="noopener noreferrer">official perps documentation</a>). Rules frozen ${esc(REG.frozen_at)} · registry sha256 <code>${esc(R.registry.frozen_core_sha256.slice(0, 16))}…</code> · pages built ${esc(BUILD.slice(0, 16))}Z.</div>
<div>Elsewhere in this repository: <a href="../../index.html">site hub</a> · <a href="../terminal/index.html">canonical live terminal (event contracts)</a> · <a href="../kalshi-live/executive-summary.html">desk executive summary</a> · <a href="../kalshi-live/flagged.html">desk review flags</a> · <a href="../session-873e53ce/index.html">perps evidence (session 873e53ce)</a> · <a href="../session-8e42d440/dashboard.html">acceptance dashboard (session 8e42d440)</a> · <a href="../session-9f1c13dc/coverage.html">coverage map (session 9f1c13dc)</a></div>
</div></footer>
<script src="app.js"></script>
<script src="pages.js"></script>
</body>
</html>
`;
}

const pages = [];

// ---------------------------------------------------------------- dashboard
pages.push({ file: 'index.html', page: 'dashboard', title: 'Dashboard', desc: 'Live paper-trading bot on Kalshi demo perps across stocks, commodities, futures-linked, crypto and FX contracts, with the reason for every decision.', body: `
<div class="eyebrow">Kalshi demo exchange · perpetual futures · simulated trading</div>
<h1>Cross-asset perps desk</h1>
<p class="lede">A bot watches every active perp on Kalshi's demo exchange — stock, index, commodity, futures-linked, crypto, FX and rates contracts — applies six rules that were written down before any of them was tested, and records why each paper trade was taken or skipped.</p>
<div class="note"><b>Read this first.</b> This is the <b>demo</b> exchange with mock funds, and every trade on this page is a <b>simulated paper trade</b>, not an order on the demo account. No rule has been shown to be profitable: on ${days} days of history ${counts.REJECTED_NET || 0} was rejected and ${counts.INCONCLUSIVE || 0} are inconclusive, and the forward test has only just started. <a href="executive-summary.html">Summary</a> · <a href="limitations.html">Limitations</a> · <a href="flagged.html">Flagged for review</a></div>
<section aria-label="Key figures" class="grid g5" id="kpis"><div class="empty">Loading…</div></section>
<h2>Paper P&amp;L by rule since the bot started</h2>
<div class="card"><div id="equity"></div><div id="equity-legend"></div><p class="small">Simulated. $100 per leg, assumed taker fee 12 bp per side, fills walk the public order book at decision time. <a href="strategies.html">What each rule is</a>.</p></div>
<h2>By category</h2>
<div class="grid g3" id="cats"></div>
<h2>What the tests say so far</h2>
<div id="verdicts"></div>
<p class="small">“History” is ${days} days of hourly demo candles; “forward” is the paper ledger written after the rules were frozen. A rule needs 30 closed forward trades and 20 forward days before anything is said about it. <a href="robustness.html">Robustness and challenger tests</a>.</p>
<div class="grid g2"><div><h2>Largest 24-hour moves</h2><div id="movers"></div></div><div><h2>Most traded in 24 hours</h2><div id="active"></div></div></div>
<h2>Latest decisions and their reasons</h2>
<div id="latest"></div>
<p><a href="trades.html">All trades, skips and reasons →</a></p>` });

// ---------------------------------------------------------------- categories
const CATS = {
  stocks: ['Stocks & indices', 'Perpetual contracts on single US stocks, two ETFs (SPY, QQQ) and equity indices (US 500, US Tech 100, US 2000, Germany, China). These are not shares: a position is a margined derivative that pays or receives funding and can be liquidated. Kalshi asset classes: Equities and Indices.'],
  commodities: ['Commodities', 'Perps on metals (gold, silver, copper, platinum, palladium, aluminium) and energy (WTI, Brent, Henry Hub gas, RBOB, diesel, TTF gas). Kalshi asset classes: Metals and Energy.'],
  futures: ['Futures-linked', 'Kalshi lists energy contracts with FUTURE in the ticker. Their underlyings are front-month (“1M”) futures indices, and the Brent–WTI spread is listed as its own market. They are still perpetual contracts with no expiry date: the demo exchange lists no dated futures.'],
  crypto: ['Crypto', 'Crypto perps trade around the clock and fund every eight hours. On the demo exchange several of them carry premiums and funding that a real market would not sustain, and one (KXLINKPERP1) swings by tens of percent within hours. See Flagged before reading any result here.'],
  macro: ['FX & rates', 'FX pairs and the US 10-year yield contract. Kalshi asset classes: FX and Rates.'],
  perps: ['All perps', 'Every eligible market on the demo exchange. In Kalshi’s documentation “perps”, “margin” and “perpetual futures” are the same product. Kalshi test listings (underlying MOCK) and the binary “EventContracts” class are left out.'],
};
for (const [cat, [label, def]] of Object.entries(CATS)) {
  pages.push({ file: `${cat}.html`, page: 'category', category: cat, title: label, desc: `${label}: live quotes, spreads, funding and paper positions on Kalshi demo perps.`, body: `
<div class="eyebrow">Category</div>
<h1>${esc(label)}</h1>
<p class="lede">${esc(def)}</p>
<div class="note info"><b>How markets are sorted into categories.</b> The request named stocks, commodities, futures and perps. Kalshi’s demo exchange lists all of them as one product, perpetual futures, tagged with an asset class. This site maps Equities + Indices → stocks, Metals + Energy → commodities, FUTURE tickers and the Brent–WTI spread → futures-linked, Crypto → crypto, FX + Rates → FX &amp; rates. A market can appear in two categories. That mapping is this site’s reading, not Kalshi’s.</div>
<section aria-label="Category figures" class="grid g5" id="cat-kpis"><div class="empty">Loading…</div></section>
<h2>Markets</h2>
<div class="filters"><label>Search <input type="search" id="cat-search" placeholder="ticker, name or underlying"></label><label>Asset class <select id="cat-class"><option value="">all</option></select></label><span class="small" id="cat-count"></span></div>
<div id="cat-table"></div>
<p class="small">Click a column heading to sort, a ticker for its chart, events and order book. “vs index” is the quoted mid against Kalshi’s reference price; “last funding” is the latest funding print for one funding period.</p>
<h2>How each rule did in this category on history</h2>
<p class="small">${days} days of hourly demo candles, $100 legs, assumed 12 bp taker fee, measured depth cost, amendment A1 applied. The verdict is for the rule as a whole, not for this category. No verdict is a statement about real markets.</p>
<div id="cat-backtest"></div>
<h2>Open paper positions in this category</h2>
<div id="cat-positions"></div>` });
}

// ---------------------------------------------------------------- market
pages.push({ file: 'market.html', page: 'market', current: 'perps.html', title: 'Market', desc: 'Price chart with funding, corporate-action, schedule and bot events, each linked to its official source.', body: `
<div class="eyebrow">Market</div>
<h1 id="mk-title">Market</h1>
<p class="lede" id="mk-sub">Loading…</p>
<p id="mk-cats"></p>
<section aria-label="Live quote" class="grid g4" id="mk-quote"><div class="empty">Asking the public API…</div></section>
<h2>Price</h2>
<div class="filters"><div class="seg" id="mk-interval" role="group" aria-label="Chart interval"><button type="button" data-i="1" aria-pressed="false">1 min · 6 h</button><button type="button" data-i="60" aria-pressed="true">1 hour · 10 d</button><button type="button" data-i="1440" aria-pressed="false">1 day · 200 d</button></div><span class="small" id="mk-src"></span></div>
<div class="card"><div id="mk-chart"></div>
<div class="legend"><span><b>F</b> funding print ≥ 0.05%</span><span><b>C</b> corporate action</span><span><b>H</b> scheduled closure</span><span><b>R</b> ten-fold re-denomination</span><span><b>B</b>/<b>S</b> paper entry long/short</span><span><b>X</b> paper exit</span><span>dashed line: reference index</span></div>
<p class="small">The chart is drawn in your browser from Kalshi’s public demo API. Demo books print stray quotes, so the price axis is clamped to the bulk of closes; hover a bar for its exact values.</p></div>
<h2>Events on this chart and where each one comes from</h2>
<div id="mk-events"></div>
<div class="grid g2">
<div class="card"><h3>Order book (live, public)</h3><div id="mk-book"><div class="empty">Asking the public API…</div></div><p class="small">Refreshed every 30 seconds. The API returns the best level last; it is re-sorted here.</p></div>
<div class="card"><h3>Contract</h3><div id="mk-specs"></div><h3>Official endpoints for this market</h3><div id="mk-links"></div></div>
</div>
<h2>Bot activity in this market</h2>
<div id="mk-trades"></div>` });

// ---------------------------------------------------------------- trades
pages.push({ file: 'trades.html', page: 'trades', title: 'Trades & reasons', desc: 'Every paper trade, skip, risk stop and funding booking with its category, the exact inputs and links to the official data.', body: `
<div class="eyebrow">Reason ledger</div>
<h1>Trades and reasons</h1>
<p class="lede">Every decision the bot takes is written down with a category, a stable code, the numbers that triggered it and links to the official public endpoints where those numbers can be checked. That includes the trades it did <em>not</em> take.</p>
<div class="note"><b>Simulated.</b> These are paper fills computed against the public demo order book at the moment of the decision. They are not orders or fills on the demo account. Rows from the authenticated executor are in category EXEC and say so.</div>
<h2>Open paper positions</h2>
<div id="tr-positions"></div>
<h2>Closed paper trades</h2>
<div id="tr-closed"></div>
<p class="small">Net = price change + funding − fees. Fees use an assumed 12 bp per side; the depth cost of walking the book is already inside the fill prices.</p>
<h2>Decision feed</h2>
<div class="filters">
<label>Category <select id="f-cat"><option value="">all</option></select></label>
<label>Rule <select id="f-hyp"><option value="">all</option></select></label>
<label>Asset class <select id="f-class"><option value="">all</option></select></label>
<span class="small" id="f-count"></span></div>
<div id="tr-feed"></div>
<h2>What the categories mean</h2>
<div class="card" id="tr-cats"></div>
<p class="small">Full append-only ledger: <code>data/session-b1bf3569/live/ledger/&lt;date&gt;.jsonl</code> in the repository, one JSON row per decision.</p>` });

// ---------------------------------------------------------------- strategies
pages.push({ file: 'strategies.html', page: 'strategies', title: 'Strategies', desc: 'Six pre-registered rules for Kalshi demo perps: claim, frozen rule, history verdict and forward paper test.', body: `
<div class="eyebrow">Pre-registered rules</div>
<h1>Strategies under test</h1>
<p class="lede">Six rules were written down, with their parameters, cost assumptions, statistical test and pass/fail gates, at ${esc(REG.frozen_at)} — before any of them was run on any data. Five can be tested on history; one can only be tested forward.</p>
<div class="note"><b>Result so far.</b> ${counts.SUPPORTED_ON_DEMO || 0} of 5 rules passed every gate on history. ${counts.REJECTED_NET || 0} lost money outright; ${counts.INCONCLUSIVE || 0} made money on paper but failed at least one gate — in every case because more than half of the gain came from a single demo market. None of this says anything about real markets: Kalshi states that demo prices and behaviour may not reflect real ones.</div>
<p class="small">Registry: <a href="../../scripts/session-b1bf3569/hypotheses.json"><code>scripts/session-b1bf3569/hypotheses.json</code></a> (frozen core sha256 <code>${esc(R.registry.frozen_core_sha256)}</code>; a test fails if it is edited). Plain-language version: <a href="../../scripts/session-b1bf3569/HYPOTHESES.md">HYPOTHESES.md</a>.</p>
<div class="grid" id="st-list"><div class="empty">Loading…</div></div>` });

// ---------------------------------------------------------------- robustness
const h1 = res('XA-H1'); const h2 = res('XA-H2'); const h3 = res('XA-H3'); const h4 = res('XA-H4'); const h5 = res('XA-H5');
pages.push({ file: 'robustness.html', page: 'robustness', title: 'Robustness', desc: 'Robustness battery and challenger critique for the pre-registered rules: gates, cost stress, concentration, random-direction and drift benchmarks.', body: `
<div class="eyebrow">Robustness and challenger critique</div>
<h1>Does anything survive being attacked?</h1>
<p class="lede">Each rule is run through the same frozen battery: a significance test corrected for testing five rules at once, both halves of the sample, double costs, a one-hour execution delay, removal of its best market and best day, and a comparison with the same trades taken in a random direction. A rule is called “supported on demo” only if it passes all of them.</p>
<div class="note bad"><b>Verdict.</b> Nothing passes. ${esc(hyp('XA-H3').name)} loses ${usdAbs(h3.total_net)} on $100 legs and is rejected. The other four show a paper gain, and each one fails the concentration gates: remove one demo market and the gain shrinks to a fraction or turns into a loss.</div>

<h2>The gates, rule by rule</h2>
<div id="rb-gates"></div>

<h2>Published verdicts</h2>
<p class="small">Two evaluations are published: on the raw candles exactly as registered, and with amendment A1 (below). The published verdict is the less favourable of the two.</p>
<div id="rb-verdicts"></div>

<h2>A skeptic’s reading</h2>
<div class="card">
<ul class="clean">
<li><b>Each gain leans on one erratic demo market.</b> KXLINKPERP1 moved more than 20% from one hour to the next ${n0(link.hourly_moves_over_20pct)} times in ${n0(link.hourly_returns)} hourly changes while quoting spreads under 1%, and ${n0(link.funding_prints_at_cap)} of its ${n0(link.funding_prints)} funding prints sat at the ±2% cap. It supplies ${pct(h1.concentration.best_market_share)} of the funding-carry gain; without it the cross-sectional carry rule is at ${usd(h2.concentration.total_without_best_market)} and the reversal rule at ${usd(h4.concentration.total_without_best_market)}. The pairs rule leans on KXSILVERPERP1 (${n0(silver.hourly_moves_over_20pct)} such moves); without it that rule is at ${usd(h5.concentration.total_without_best_market)}. A rule that needs one broken market is not a rule.</li>
<li><b>The “carry” gain is mostly price, not funding.</b> Of the funding-carry rule’s ${usd(h1.total_net)}, ${usd(h1.decomposition.price)} is price change and ${usd(h1.decomposition.funding)} is funding. Crypto fell during the window and the rule was mostly short; an always-short benchmark in the same slots makes ${usd(h1.challenger_drift.all_short)}.</li>
<li><b>Timing is fragile.</b> Filling one hourly bar later cuts funding carry to ${usd(h1.delay_one_bar.total_net)}, cross-sectional carry to ${usd(h2.delay_one_bar.total_net)}, and turns reversal into ${usd(h4.delay_one_bar.total_net)}. The live bot runs when GitHub lets it, so delays of that size are normal.</li>
<li><b>Costs are assumed, not observed.</b> The 12 bp taker fee is an example from the API schema text, and depth cost was measured once. At double fees and double depth cost the reversal rule is at ${usd(h4.stress['fee_0.0024_impact_x2'])} and the pairs rule at ${usd(h5.stress['fee_0.0024_impact_x2'])}.</li>
<li><b>The funding sign is an assumption.</b> The official pages read for this work do not say who pays whom. If the convention were the opposite, every funding number here would flip sign.</li>
<li><b>The sample is short and one regime.</b> ${days} days, one falling crypto market, most non-crypto markets younger than ten weeks, daily funding outside crypto.</li>
<li><b>The author had seen some of the data.</b> Before freezing the rules the author had already seen that BTC demo funding was persistently positive and that BTC had fallen for six weeks. That is disclosed in the registry and is why the concentration and challenger gates exist.</li>
<li><b>Demo is not a market.</b> Kalshi’s demo page says prices and behaviour “may not be reflective of those in real markets”. A pass here would still not be evidence about real money.</li>
</ul></div>

<h2>Concentration, halves and execution delay</h2>
<div id="rb-conc"></div>
<h2>Challengers: random direction and drift</h2>
<p class="small">Random direction: the same entry and exit slots with each trade’s direction drawn by coin flip, 2,000 times. A rule with no directional skill lands inside that distribution. Drift: the same slots always long or always short.</p>
<div id="rb-chal"></div>
<h2>Cost stress</h2>
<p class="small">Net P&amp;L on $100 legs for taker fees of 0, 6, 12 (assumed) and 24 bp per side and depth cost ×0, ×1, ×2.</p>
<div id="rb-stress"></div>
<h2>Parameter sensitivity</h2>
<p class="small">Reported only. No variant is ever promoted to “the” rule.</p>
<div id="rb-sens"></div>
<h2>By asset class</h2>
<div id="rb-class"></div>

<h2 id="a1">Amendment A1: ten-fold re-denominations</h2>
<p>The first evaluation showed gains of about $90 per $100 leg on short ETH and XRP positions on 2026-09-14. The candles show why: Kalshi re-denominated four demo perps by a factor of ten that week, each after a gap with no usable quotes. A raw series reads that as a 90% fall that no holder would have realised. The amendment scales earlier prices of those markets, like a split adjustment. It was logged <em>after</em> the first results, it only removes artefact gains, and both evaluations are published.</p>
<div id="rb-a1"></div>
<p class="small">KXLINKPERP1 is deliberately <em>not</em> adjusted: its swings are not a persistent level shift, so they stay in the data and are flagged instead.</p>

${RC ? `<h2>An unplanned second download</h2>
<p>Forty-two minutes after the first download a workflow trigger fetched the whole history again (run ${esc(String(RC.second.actions_run_id))}; the trigger has been removed and the second dataset was not adopted). Evaluating the same frozen rules on it gives <b>${RC.verdicts_identical ? 'the same verdict for all five rules' : 'different verdicts for some rules'}</b>, but the totals move: ${Object.entries(RC.comparison).map(([id, c]) => `${id} ${usd(c.net_first_usd)} → ${usd(c.net_second_usd)}`).join(', ')}. Most of that movement is the depth cost, which is measured once per download from the order book of that moment. It is a reminder to read the dollar totals as rough. Evidence: <a href="../../data/session-b1bf3569/research/recollection-check.json">recollection-check.json</a>.</p>` : ''}
<h2>Data and method</h2>
<div class="card" id="rb-universe"></div>
<p class="small">Method in one paragraph: rules are evaluated at the close of each hourly bar using earlier data only; orders fill at the next bar’s opening bid or ask; funding prints are booked from the public history with the assumed sign; daily net P&amp;L is tested with a moving-block bootstrap (block 3 days, 10,000 resamples) and Holm–Bonferroni across the five rules. Code: <a href="../../scripts/session-b1bf3569/lib/engine.mjs">lib/engine.mjs</a>, <a href="../../scripts/session-b1bf3569/research.mjs">research.mjs</a>; tests: <a href="../../tests/session-b1bf3569-engine.test.mjs">engine tests</a>; raw results: <a href="../../data/session-b1bf3569/research/results.json">results.json</a>.</p>` });

// ---------------------------------------------------------------- account
pages.push({ file: 'account.html', page: 'account', title: 'Demo account', desc: 'State of the authenticated Kalshi demo executor: what is switched on, what is missing, limits, and how to enable it.', body: `
<div class="eyebrow">Authenticated demo executor</div>
<h1>Demo account</h1>
<p class="lede">The bot can mirror its paper trades as small orders on the Kalshi demo account. That part is built, tested offline and switched off: it refuses to sign anything until a demo API key is stored as GitHub Actions secrets and the owner confirms the key is a new one.</p>
<section aria-label="Executor state" class="grid g4" id="ac-mode"><div class="empty">Loading…</div></section>
<h2>Switches</h2>
<div id="ac-flags"></div>
<h2>How to turn it on</h2>
<div class="card"><div id="ac-steps"></div>
<p class="small">Why the bot cannot do this itself: the access this work session had to GitHub may push code and run workflows but may not create or read Actions secrets or variables (the API answers 403). A key must never be written into a file, a workflow input, a URL or a commit, so the repository settings page is the only place for it.</p></div>
<h2>Account as seen by the bot</h2>
<div id="ac-account"></div>
<h2>Hard limits in code</h2>
<div class="card" id="ac-limits"></div>
<p class="small">Signing follows the official guide (timestamp + method + path, Ed25519 or RSA-PSS): <a href="https://docs.kalshi.com/getting_started/api_keys" target="_blank" rel="noopener noreferrer">docs.kalshi.com/getting_started/api_keys</a>. Stock perps additionally need an approved stocks application on the account; without it the exchange answers 409 and the bot records the rejection. Code: <a href="../../scripts/session-b1bf3569/lib/executor.mjs">lib/executor.mjs</a>; tests: <a href="../../tests/session-b1bf3569-bot.test.mjs">bot tests</a>.</p>
<h2>Executor log</h2>
<div id="ac-events"></div>` });

// ---------------------------------------------------------------- sources
pages.push({ file: 'sources.html', page: 'sources', title: 'Sources', desc: 'Official sources behind every claim: Kalshi documentation and specifications with fetch time and hash, the public endpoints used, and GitHub documentation.', body: `
<div class="eyebrow">Source register</div>
<h1>Sources</h1>
<p class="lede">Only official sources are used: Kalshi’s documentation and API specifications, Kalshi’s public demo API, and GitHub’s documentation for how the bot is scheduled. Each document was downloaded by a GitHub runner, hashed, and a copy pinned in the repository so a claim can be checked against the text that was actually read.</p>
<p class="small" id="src-meta"></p>
<h2>Kalshi documentation and specifications</h2>
<div id="src-docs"></div>
<p class="small">Two kinds of text are masked in the pinned copies because the repository’s own safety checks reject them: placeholder key IDs and PEM header examples. The hash shown is of the document as served. The documentation index is pinned by hash only.</p>
<h2>Endpoints</h2>
<div id="src-endpoints"></div>
<h2>Other official sources</h2>
<div id="src-other"></div>` });

// ---------------------------------------------------------------- executive summary
const vrow = (id) => { const r = res(id); const h = hyp(id); return `<tr><td><b>${id}</b> ${esc(h.name)}</td><td><span class="chip ${r.published_verdict}">${VT[r.published_verdict]}</span></td><td class="num ${r.total_net > 0 ? 'pos' : 'neg'}">${usd(r.total_net)}</td><td class="num">${r.units_closed.toLocaleString('en-US')}</td><td class="wrap">${r.failed_gates.length ? esc(r.failed_gates.slice(0, 2).join('; ')) + (r.failed_gates.length > 2 ? `; +${r.failed_gates.length - 2} more` : '') : 'none'}</td></tr>`; };
pages.push({ file: 'executive-summary.html', page: 'static', title: 'Executive summary', desc: 'What was built, what the evidence says, what is blocked and what the owner needs to do.', body: `
<div class="eyebrow">Executive summary</div>
<h1>Where this stands</h1>
<p class="lede">A paper-trading bot for stock, commodity, futures-linked, crypto and FX perps on Kalshi’s demo exchange is built and running on GitHub. It has not found a profitable strategy, and it has not placed an order on the demo account because no demo key is available to it.</p>

<div class="grid g3">
<div class="card"><h3>Built and running</h3><ul class="clean">
<li>Collector for all ${U.markets_in_dataset} eligible demo perps in ${DM ? Object.keys(DM.by_asset_class).length : 8} asset classes, public data only.</li>
<li>Six rules frozen before testing; five tested on ${days} days of hourly history, all six running forward on paper.</li>
<li>Paper fills against the live public order book, with a categorised reason for every trade and every skip.</li>
<li>This site: dashboard, five category pages, per-market charts with sourced events, trade ledger, strategy and robustness pages.</li>
</ul></div>
<div class="card"><h3>What the evidence says</h3><ul class="clean">
<li>${counts.SUPPORTED_ON_DEMO || 0} of 5 rules passed the frozen gates.</li>
<li>${counts.REJECTED_NET || 0} rejected: 24-hour momentum lost ${usdAbs(h3.total_net)} on $100 legs.</li>
<li>${counts.INCONCLUSIVE || 0} inconclusive: paper gains that each depend on a single demo market.</li>
<li>Forward test: just started; too few trades and days for any statement.</li>
</ul></div>
<div class="card"><h3>Not done</h3><ul class="clean">
<li><b>No order on the demo account.</b> No demo key is stored in GitHub, and this session could not store one.</li>
<li>Fee rate, funding direction and real fills are assumptions until a signed read is possible.</li>
<li>The bot runs when GitHub triggers it, not on an exact clock.</li>
</ul></div>
</div>

<h2>Test results on history</h2>
<div class="tablewrap"><table><thead><tr><th>Rule</th><th>Verdict</th><th class="num">Net on $100 legs</th><th class="num">Closed trades</th><th>Main gates failed</th></tr></thead><tbody>
${ids.map(vrow).join('\n')}
<tr><td><b>XA-H6</b> ${esc(hyp('XA-H6').name)}</td><td><span class="chip COLLECTING">forward only</span></td><td class="num">—</td><td class="num">—</td><td class="wrap">No public history of the reference price; tested on the live paper ledger only.</td></tr>
</tbody></table></div>
<p class="small">${U.markets_used} markets, ${esc(U.grid.start.slice(0, 10))} to ${esc(U.grid.end.slice(0, 10))}, assumed 12 bp taker fee, amendment A1 applied. Live figures: <a href="index.html">dashboard</a>. Detail: <a href="robustness.html">robustness</a>.</p>

<h2>The honest reading</h2>
<ul class="clean">
<li><b>No strategy is profitable on this evidence.</b> Each of the ${gainers.length} paper gains leans on a single erratic demo market (${esc(leanText)}), and the carry gain is mostly from being short while crypto fell. Each fails the test “still positive without its best market” or “best market ≤ 50% of the gain”.</li>
<li><b>Demo results would not transfer anyway.</b> Kalshi says demo prices and behaviour may not reflect real markets, and the data shows it: BTC demo funding near +0.75% per eight hours, ten-fold re-denominations, order books that are deep on one side and empty on the other.</li>
<li><b>The first run contained an artefact and it was removed in the open.</b> Four demo perps were re-denominated ten-fold in September; the raw candles turned that into fake gains. Both evaluations are published and the less favourable verdict is the one shown.</li>
</ul>

<h2>What is blocked, and by what</h2>
<div class="note bad"><b>Trading on the demo account.</b> The executor is written, limited and tested offline, but it has never signed a request. It needs a demo API key in GitHub Actions secrets. This session’s GitHub access cannot create secrets (the API returns 403), the build machine cannot reach Kalshi, and a key must not be put in a file, a workflow input or a commit. Every other session working today also declined to use the key that was pasted into chat, because a pasted key has to be treated as exposed.</div>

<h2>What you need to do</h2>
<ol class="steps">
<li><b>Create a new demo API key</b> at demo.kalshi.co (Profile → API Keys) and delete the old one.</li>
<li><b>Add two repository secrets</b> in GitHub → Settings → Secrets and variables → Actions: <code>KALSHI_DEMO_KEY_ID</code> and <code>KALSHI_DEMO_PRIVATE_KEY</code>. Add the variable <code>KALSHI_DEMO_KEY_ROTATED</code> = <code>1</code>. From the next cycle the bot reads balance, positions and the fee tier, and <a href="account.html">Demo account</a> fills in.</li>
<li><b>To allow small demo orders</b> (at most $25 each, $500 in total, 100 a day): add the variable <code>KALSHI_DEMO_EXECUTION</code> = <code>1</code> and set <code>"demo_execution": true</code> in <code>data/session-b1bf3569/control.json</code>.</li>
<li><b>Decide how the bot is clocked.</b> By default it runs in short bursts whenever GitHub fires a trigger, which is irregular. An exact 15-minute clock is one setting away but keeps a GitHub runner busy all day; read <a href="flagged.html">F-b1bf-08</a> first.</li>
</ol>
<p><a href="limitations.html">All limitations</a> · <a href="flagged.html">Items flagged for your review</a> · <a href="suggestions.html">Suggestions</a> · <a href="sources.html">Sources</a></p>` });

// ---------------------------------------------------------------- limitations
const L = [
  ['Demo, not a market', 'Everything uses Kalshi’s demo exchange with mock funds. Kalshi’s demo page says prices and behaviour “may not be reflective of those in real markets”.', 'No result here says anything about real money. A profitable-looking demo rule would still be unproven.', 'https://docs.kalshi.com/getting_started/demo_env'],
  ['No authenticated call has been made', 'No demo key is stored in GitHub Actions secrets; this session’s GitHub access gets HTTP 403 on the secrets and variables APIs; the build machine cannot reach Kalshi hosts; the instruction was to use GitHub only. The key pasted in chat is treated as exposed and was not used.', 'No demo order, fill, balance, position, fee tier or funding row exists for this bot. The Demo account page is blank by design.', 'account.html'],
  ['Fee rate is assumed', '12 bp per side is the worked example in the API schema text. The account’s rate is only served by an authenticated endpoint.', 'All net figures move with it. The cost-stress table shows 0, 6, 12 and 24 bp.', 'robustness.html'],
  ['Funding direction is assumed', 'The official pages read for this work do not say who pays whom. The standard convention (positive rate: longs pay shorts) is assumed.', 'If wrong, every funding figure flips sign. One authenticated funding-history row would settle it.', 'https://docs.kalshi.com/margin'],
  ['Depth in history is a single measurement', 'Hourly candles carry the best bid and ask only. The cost of walking the book for a $100 order was measured once per market and assumed constant.', RC ? `History may be too kind or too harsh to thin books. A second download 42 minutes later kept every verdict but moved one rule’s total from ${usd(RC.comparison['XA-H4'].net_first_usd)} to ${usd(RC.comparison['XA-H4'].net_second_usd)}. The live paper engine walks the real book each time.` : 'History may be too kind or too harsh to thin books. The live paper engine walks the real book each time.', 'robustness.html'],
  ['The clock is irregular', 'GitHub runs scheduled workflows on the default branch only, delays them under load and may drop them. In this repository scheduled runs arrive hours apart, so the bot also listens for other workflows finishing. Hours with no run are recorded as missed.', 'Hourly rules are evaluated late or not at all in a gap; exits can be late. History shows that a one-hour delay already changes results.', 'https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule'],
  ['Short, single-regime sample', `${days} days of hourly bars; most non-crypto markets are younger than ten weeks; ${U.excluded_short_history.length} markets were left out for having under ${U.min_bars} bars; funding is daily outside crypto.`, 'Low statistical power and one market regime (crypto falling).', 'robustness.html'],
  ['Five rules were tested, and some data had been seen', 'Testing several rules inflates the chance of a lucky pass, so p-values are Holm-adjusted. Before the freeze the author had seen BTC funding and price samples; that is disclosed in the registry.', 'Residual researcher bias cannot be ruled out.', 'strategies.html'],
  ['One amendment after the first look', 'Amendment A1 (ten-fold re-denominations) was written after the first results. It is a data fix, it lowers the published numbers, and the as-registered evaluation is published next to it.', 'A reader who distrusts post-hoc changes should use the as-registered column; no verdict differs.', 'robustness.html#a1'],
  ['No margin, leverage or liquidation model', 'Paper positions are $100 notional each with no leverage. Margin requirements, liquidation and portfolio effects are not simulated.', 'Real perps positions can lose more than their margin and be closed by the exchange.', 'https://docs.kalshi.com/margin'],
  ['Position cap favours early tickers', 'Each rule holds at most 40 positions. When more signals fire at once, markets are taken in alphabetical order.', `The momentum rule hit the cap ${(h3.skips.SKIP_MAX_OPEN_POSITIONS || 0).toLocaleString('en-US')} times in history; its result reflects that arbitrary ordering.`, 'robustness.html'],
  ['Paper fills are optimistic about queueing', 'Orders are modelled as immediate-or-cancel at displayed depth with no latency and no competing flow. Entries need full size within 1% of the touch, exits within 5%.', 'Real fills can be worse or missing.', 'trades.html'],
  ['Category mapping is this site’s reading', 'Kalshi tags markets with an asset class, not with “stocks / commodities / futures”. “Futures-linked” markets are perpetual contracts on front-month futures indices; no dated futures are listed. Event contracts on financial underlyings (Kalshi’s Predictions product) are not covered here.', 'Other pages in this repository cover event contracts.', 'perps.html'],
  ['Stock perps need an account approval', 'The exchange refuses new equity perps positions (HTTP 409) until a stocks application is approved on the account.', 'Even with a key, demo orders in stock perps may all be rejected. The bot records the rejection.', 'https://docs.kalshi.com/margin'],
  ['Live rules see 12 days of bars', 'Each hour the bot loads 12 days of hourly candles; markets with fewer than 100 bars in that window get no signal.', 'Newly listed or mostly closed markets are skipped live.', 'strategies.html'],
  ['Pinned documents are masked copies', 'Placeholder key IDs and PEM header examples are masked in the stored copies, and the documentation index is stored by hash only, because the repository’s own checks reject those patterns.', 'The stored text differs from the served text in those places; the served hash is recorded.', 'sources.html'],
  ['Tools that were not available', 'Supabase, Linear, Notion, Google Docs and Google Sheets were not connected in this session; Vercel was connected but not used because the instruction was to use GitHub only. The branch name is fixed by the workspace, so the requested per-task branch naming was not possible.', 'No database, tracker or document outside GitHub was read or written.', '../../COORDINATION.md'],
  ['Repository growth', 'Each cycle commits a few hundred kilobytes of JSON to main and triggers a Pages build.', 'The repository grows and GitHub Pages has a soft limit on builds per hour; several other sessions’ collectors do the same.', 'https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits'],
];
pages.push({ file: 'limitations.html', page: 'static', title: 'Limitations', desc: 'Every known limitation of the bot, the tests and the data, with its consequence.', body: `
<div class="eyebrow">Limitations</div>
<h1>What this does not show</h1>
<p class="lede">${L.length} limits on what the bot does and on what its numbers mean. Each row says what the limit is, what follows from it, and where to check.</p>
<div class="tablewrap"><table><thead><tr><th>#</th><th>Limitation</th><th>What it is</th><th>Consequence</th><th>Check</th></tr></thead><tbody>
${L.map((x, i) => `<tr id="L-${String(i + 1).padStart(2, '0')}"><td class="num">L-${String(i + 1).padStart(2, '0')}</td><td><b>${esc(x[0])}</b></td><td class="wrap">${esc(x[1])}</td><td class="wrap">${esc(x[2])}</td><td>${x[3].startsWith('http') ? `<a href="${x[3]}" target="_blank" rel="noopener noreferrer">official source</a>` : `<a href="${x[3]}">this site</a>`}</td></tr>`).join('\n')}
</tbody></table></div>
<p class="small">Live counters that bear on these: bot cycle <span data-live="status.cycle" data-fmt="int">—</span>, hours missed so far <span data-live="status.schedule.missed_hours_total" data-fmt="int">—</span>, cycles with an error <span data-live="status.cycles_with_errors" data-fmt="int">—</span>, last cycle <span data-live="status.generated_at" data-fmt="time">—</span>.</p>` });

// ---------------------------------------------------------------- flagged
const F = [
  ['action', 'Demo key must be replaced and stored in GitHub by the owner', 'Nothing authenticated runs until two repository secrets and one variable exist. This session cannot create them (GitHub API: 403) and will not handle the key text.', 'Follow the four steps on the Demo account page.', 'account.html'],
  ['assumption', 'Funding direction is not stated in the official pages read', 'The perps overview and API specification give the rate and the times but not who pays. The bot assumes positive rate = longs pay shorts.', 'After step 2 above, compare one funding-history row with the assumption.', 'https://docs.kalshi.com/margin'],
  ['assumption', 'Perps fee schedule is not public', 'Fee tiers are served only to authenticated accounts. 12 bp per side is an example in the schema text.', 'Read the fee tier once a key is in place; the bot shows it on the Demo account page.', 'https://docs.kalshi.com/perps_openapi.yaml'],
  ['discrepancy', 'Order book levels arrive best-level-last', 'The API specification describes bids “from best bid downward” and asks “from best ask upward”. Demo responses on 2026-12-18 list the best level last on both sides. The bot re-sorts every book.', 'No action; noted in case the specification or the API changes.', '../../data/session-b1bf3569/probe/api-margin-orderbooks-multi.json'],
  ['data anomaly', 'Ten-fold re-denominations on 2026-09-14/15', 'KXETHPERP1, KXXRPPERP1, KXXLMPERP1 and KXBCHPERP1 were re-denominated by a factor of ten, each after a gap without usable quotes. Raw candles are discontinuous there.', 'Handled by amendment A1; both evaluations are published.', 'robustness.html#a1'],
  ['data anomaly', 'KXLINKPERP1 (and KXSILVERPERP1) behave unlike a market', `KXLINKPERP1: ${n0(link.hourly_moves_over_20pct)} hour-to-hour moves above 20% in ${n0(link.hourly_returns)} with spreads under 1%, and ${n0(link.funding_prints_at_cap)} of ${n0(link.funding_prints)} funding prints at the ±2% cap. KXSILVERPERP1: ${n0(silver.hourly_moves_over_20pct)} such moves. Every paper gain leans on one of them (${leanText}).`, 'Treat any result that depends on them as a demo artefact. A pre-registered data-quality filter is suggested.', 'market.html?t=KXLINKPERP1'],
  ['data anomaly', 'Persistent BTC demo premium and funding', 'BTC demo funding averaged about +0.75% per eight hours over the week before the freeze, with the perp quoted 1–1.6% above its index. The carry and basis rules therefore keep shorting BTC.', 'Expected on demo; would not persist in a real market.', 'market.html?t=KXBTCPERP1'],
  ['owner decision', 'F-b1bf-08 · How the bot is clocked on GitHub', 'GitHub’s terms for Actions say hosted runners should not be used as part of a serverless application or for activity unrelated to building, testing, deploying or publishing the repository’s software, and that excessive use in public repositories may lead to restrictions. Default here: short runs on triggers, no runner held, irregular cadence. Optional: “continuous”: true in control.json holds one runner around the clock for an exact 15-minute cadence.', 'Keep the default unless you accept that risk. For a strict clock without it, run the same script on a small always-on machine.', 'https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features#actions'],
  ['overlap', 'Other sessions built related pages today', 'Session 873e53ce published a perps evidence page (12 curated markets, a 2% hourly momentum/fade rule, no signals yet); session 8e42d440 published stocks, commodities, futures and perps acceptance pages. This site covers the full universe with funding, costs and a running bot, and links to them rather than copying.', 'Decide which page is canonical and link the others from it.', '../session-873e53ce/index.html'],
  ['method', 'Momentum rule result depends on alphabetical order', 'The 40-position cap filled in ticker order when many signals fired together.', 'If the rule is ever revisited, register a ranking rule first.', 'robustness.html'],
  ['exchange rule', 'Stock perps need an approved stocks application', 'Orders that open or increase an equity perps position are refused with 409 until the account has the approval.', 'Complete the application in the Kalshi demo app if equity demo orders are wanted.', 'https://docs.kalshi.com/margin'],
  ['dependency', 'The bot’s clock leans on other workflows', 'Besides its own cron, the bot starts when six other scheduled workflows in this repository finish. If those are removed, its cadence drops to whatever GitHub’s cron delivers.', 'Keep at least the main collector, or switch clocking as in F-b1bf-08.', '../../.github/workflows/session-b1bf3569-bot.yml'],
  ['not re-verified', 'Older demo-account figures elsewhere in this repository', 'Earlier pages report a demo balance and positions read through a Vercel relay on 2026-12-15. This session did not re-verify them and does not use them.', 'Treat them as dated until a signed read from GitHub replaces them.', '../kalshi-live/flagged.html'],
];
pages.push({ file: 'flagged.html', page: 'static', title: 'Flagged for review', desc: 'Items that need the owner’s decision or attention: credentials, assumptions, data anomalies, GitHub terms, overlaps.', body: `
<div class="eyebrow">Flagged for review</div>
<h1>Things you should look at</h1>
<p class="lede">Thirteen items: one action only you can take, two assumptions the data cannot settle, one mismatch between the documentation and the API, three data anomalies, one decision about GitHub usage, and five notes.</p>
<div class="tablewrap"><table><thead><tr><th>ID</th><th>Kind</th><th>Item</th><th>What was found</th><th>What to do</th><th>Evidence</th></tr></thead><tbody>
${F.map((x, i) => { const id = `F-b1bf-${String(i + 1).padStart(2, '0')}`; return `<tr id="${id}"><td class="num">${id}</td><td><span class="chip ${x[0] === 'action' || x[0] === 'owner decision' ? 'RISK' : x[0] === 'data anomaly' || x[0] === 'discrepancy' ? 'SKIP' : 'info'}">${esc(x[0])}</span></td><td><b>${esc(x[1].replace(/^F-b1bf-\d+ · /, ''))}</b></td><td class="wrap">${esc(x[2])}</td><td class="wrap">${esc(x[3])}</td><td>${x[4].startsWith('http') ? `<a href="${x[4]}" target="_blank" rel="noopener noreferrer">official source</a>` : `<a href="${x[4]}">open</a>`}</td></tr>`; }).join('\n')}
</tbody></table></div>` });

// ---------------------------------------------------------------- suggestions
pages.push({ file: 'suggestions.html', page: 'static', title: 'Suggestions', desc: 'Concrete next steps, in order of value.', body: `
<div class="eyebrow">Suggestions</div>
<h1>What to do next</h1>
<p class="lede">In order of how much each step would reduce what is unknown.</p>
<div class="grid g2">
<div class="card"><h3>1 · Put a fresh demo key into GitHub secrets</h3><p>Ten minutes of your time unlocks the three biggest unknowns at once: the real fee rate, the funding direction and whether the account can trade perps at all. Read-only mode is enough for all three; you do not have to allow orders. Steps are on <a href="account.html">Demo account</a>.</p></div>
<div class="card"><h3>2 · Let the forward test run before reading it</h3><p>The rules were frozen on 2026-12-18. Nothing should be concluded from the paper ledger until a rule has 30 closed trades and 20 days. The dashboard shows the count; resist reading the equity line before then.</p></div>
<div class="card"><h3>3 · Then allow small demo orders</h3><p>Paper fills assume the displayed depth is real. Mirroring them as $25 demo orders shows actual fills, fees and funding rows next to the paper numbers. Limits are in code: $25 per order, $500 in total, 100 orders a day.</p></div>
<div class="card"><h3>4 · Register a data-quality rule before any new test</h3><p>One demo market drives every paper gain. A filter written down in advance — for example, exclude a market for a week after any hourly move above 20% or any funding print at the cap — would stop that. It has to be registered before it is run, or it is just tuning.</p></div>
<div class="card"><h3>5 · Test passive orders, not only taking</h3><p>Every rule here crosses the spread and pays the assumed taker fee twice. With spreads of 1–40 bp and a 12 bp fee, most hourly edges are gone before they start. Resting orders change that arithmetic and need the user-orders feed, which requires a key.</p></div>
<div class="card"><h3>6 · Decide on the clock</h3><p>For hourly rules the irregular GitHub cadence is a real handicap. Either accept it, turn on the continuous runner knowing the terms risk (<a href="flagged.html">F-b1bf-08</a>), or run the same script on any small always-on machine; it needs only Node 22 and outbound HTTPS.</p></div>
<div class="card"><h3>7 · Make one page canonical</h3><p>Several sessions now publish stock, commodity and perps pages. Pick one as the entry point and link the rest from it; this site already links to the others in its footer.</p></div>
<div class="card"><h3>8 · Do not move any of this to real money</h3><p>Nothing here supports that. A rule would first have to pass the frozen gates on real-market data, and Kalshi’s production perps API was still rolling out member by member when this was written.</p></div>
</div>` });

await mkdir(OUT, { recursive: true });
for (const p of pages) await writeFile(path.join(OUT, p.file), page(p));

// ---------------------------------------------------------------- source register
const USED = {
  'doc-margin': ['Perps API overview', 'Hosts, units, sessions, funding times, rejection codes; the basis for the whole bot.'],
  'doc-perps-openapi': ['Perps OpenAPI specification', 'Every endpoint path, parameter and field used; which endpoints need a signature.'],
  'doc-perps-asyncapi': ['Perps WebSocket specification', 'Checked that WebSocket feeds need authentication (not used).'],
  'doc-openapi': ['Trade API (Predictions) OpenAPI specification', 'Cross-checked shared conventions; the Predictions product is not traded here.'],
  'doc-margin-decimal-order-entry': ['Perps decimal order entry', 'Quantity grid and fixed-point count strings for the order builder.'],
  'doc-margin-price-banding': ['Perps price banding', 'Why far-from-market orders are refused; background for the 1% limit on IOC orders.'],
  'doc-margin-corporate-actions': ['Perps corporate actions', 'Dividends, splits and ticker changes shown as chart events.'],
  'doc-api-environments': ['API environments and endpoints', 'Demo and production hosts; production hosts are refused in code.'],
  'doc-auth-quickstart': ['Authenticated requests quick start', 'Signature = timestamp + method + path; header names.'],
  'doc-api-keys': ['API keys', 'Key types (Ed25519, RSA-PSS), scopes, signing examples.'],
  'doc-rate-limits': ['Rate limits and tiers', 'Token buckets; unauthenticated limits are separate; back-off on 429.'],
  'doc-demo-env': ['Demo environment', 'Demo uses mock funds and need not reflect real markets.'],
  'doc-balances': ['Balances and transfers', 'Predictions and Perps accounts hold separate cash; no transfer is made by the bot.'],
  'doc-fee-rounding': ['Fee rounding', 'How fees are rounded; no perps fee schedule is published there.'],
  'doc-fixed-point': ['Fixed-point values', 'Prices and counts are fixed-point strings.'],
  'doc-order-direction': ['Order direction', 'Bid/ask side naming for orders.'],
  'doc-orderbook-responses': ['Order book responses', 'Order book conventions (Predictions); compared with the perps book.'],
  'doc-market-data-quickstart': ['Market data quick start', 'Public market data needs no key.'],
  'doc-maintenance': ['Maintenance', 'Scheduled maintenance windows.'],
  'doc-mcp': ['MCP', 'Read for completeness; not used.'],
  'doc-changelog': ['API changelog', 'Recent changes to perps fields (funding cap, leverage estimates).'],
  'doc-llms': ['Documentation index', 'List of every official page; used to find the perps pages.'],
};
const recs = Object.fromEntries((PM.records || []).map((r) => [r.id, r]));
const documents = Object.entries(USED).filter(([id]) => recs[id]).map(([id, [title, used]]) => {
  const r = recs[id];
  return { id, title, url: r.url, used_for: used, fetched_at: r.fetched_at, http_status: r.http_status, bytes: r.bytes, sha256: r.sha256, pinned: r.file || null, masked: !!r.sanitized, sha256_stored: r.sha256_stored || null };
});
const cors = (id) => (recs[id] ? recs[id].access_control_allow_origin === 'https://itchywonton558-del.github.io' : null);
const ev = (id) => (recs[id] && recs[id].file ? recs[id].file : null);
const E = (method, p, auth, usedBy, usedFor, sample) => ({ method, path: p, auth, used_by: usedBy, used_for: usedFor, cors: sample ? cors(sample) : null, evidence: sample ? ev(sample) : null });
const endpoints = [
  E('GET', '/margin/markets', false, 'bot, research, site', 'Universe, quotes, reference and mark prices, sessions.', 'api-margin-markets-active'),
  E('GET', '/margin/markets/{ticker}', false, 'site', 'Live quote on a market page.', 'api-margin-market-btc'),
  E('GET', '/margin/markets/{ticker}/candlesticks', false, 'bot, research, site', 'Hourly bars for rules and history; charts.', 'api-margin-candles-btc-1h-30d'),
  E('GET', '/margin/markets/orderbooks', false, 'bot, research', 'Depth for paper fills and the depth-cost estimate.', 'api-margin-orderbooks-multi'),
  E('GET', '/margin/markets/{ticker}/orderbook', false, 'site', 'Order book on a market page.', 'api-margin-orderbook-aapl'),
  E('GET', '/margin/funding_rates/historical', false, 'bot, research, site', 'Funding prints for carry rules, P&L and chart marks.', 'api-margin-funding-hist-btc'),
  E('GET', '/margin/funding_rates/estimate', false, 'site', 'Estimated funding and next funding time.', 'api-margin-funding-estimate-btc'),
  E('GET', '/margin/funding_rates/premium_index', false, 'probe only', 'Checked: windows of at most one hour, so no usable history for the basis rule.', 'api-margin-premium-index-btc-1h'),
  E('GET', '/margin/trades', false, 'probe only', 'Public trade prints; not used by a rule.', 'api-margin-trades-all'),
  E('GET', '/margin/markets/schedules', false, 'bot', 'Holiday closures shown on charts.', 'api-margin-schedules'),
  E('GET', '/margin/corporate_actions', false, 'bot', 'Dividends and splits shown on charts.', 'api-margin-corporate-actions'),
  E('GET', '/margin/risk_parameters', false, 'research', 'Margin multipliers (context only).', 'api-margin-risk-parameters'),
  E('GET', '/margin/exchange/status', false, 'bot', 'Exchange and trading status each cycle.', 'api-margin-exchange-status'),
  E('GET', '/margin/enabled', true, 'executor (not yet called)', 'Whether the account can trade perps.', null),
  E('GET', '/margin/balance', true, 'executor (not yet called)', 'Equity and available balance.', null),
  E('GET', '/margin/positions', true, 'executor (not yet called)', 'Exchange positions for reconciliation.', null),
  E('GET', '/margin/fee_tiers', true, 'executor (not yet called)', 'The account’s real fee rates.', null),
  E('GET', '/margin/funding_history', true, 'executor (not yet called)', 'Own funding rows; settles the funding direction.', null),
  E('GET', '/account/limits/perps', true, 'executor (not yet called)', 'API tier and rate limits.', null),
  E('POST', '/margin/orders', true, 'executor (not yet called)', 'Immediate-or-cancel limit orders tagged b1bf-.', null),
];
const other = [
  { title: 'GitHub Docs — Events that trigger workflows: schedule', url: 'https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule', fact: 'Scheduled workflows run only on the default branch, can be delayed under load and queued jobs may be dropped; shortest interval is five minutes; in a public repository they are disabled after 60 days without activity.', read_at: '2026-12-18' },
  { title: 'GitHub Docs — Triggering a workflow from a workflow', url: 'https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow', fact: 'Events created with GITHUB_TOKEN do not start new runs, except workflow_dispatch and repository_dispatch, which always do. Bot commits therefore do not trigger other workflows.', read_at: '2026-12-18' },
  { title: 'GitHub Terms for Additional Products and Features — Actions', url: 'https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features#actions', fact: 'Actions should not be used as part of a serverless application or, on hosted runners, for activity unrelated to producing, testing, deploying or publishing the repository’s software; excessive use in public repositories may be restricted. Basis for the default event-driven clock (F-b1bf-08).', read_at: '2026-12-18' },
  { title: 'GitHub Docs — GitHub Pages limits', url: 'https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits', fact: 'Pages sites built from a branch have a soft limit of 10 builds per hour; source repositories have a recommended limit of 1 GB. Each bot commit to main triggers a build.', read_at: '2026-12-18' },
  { title: 'Kalshi public demo API (measured)', url: 'https://external-api.demo.kalshi.co/trade-api/v2/margin/exchange/status', fact: `A GitHub runner fetched ${(PM.records || []).filter((r) => String(r.id).startsWith('api-') && r.http_status === 200).length} public responses with HTTP 200; each returned access-control-allow-origin for this site’s origin, so the browser may read them directly. Run ${PM.runner?.run_id || ''}.`, read_at: (PM.generated_at || '').slice(0, 10) },
  { title: 'Research dataset (collected by a GitHub runner)', url: 'https://external-api.demo.kalshi.co/trade-api/v2/margin/markets', fact: DM ? `${DM.markets_eligible} markets, ${DM.bars_total.toLocaleString('en-US')} hourly bars, ${DM.funding_rows.toLocaleString('en-US')} funding prints, ${DM.requests.requests} requests, ${DM.requests.http429} rate-limit responses; file sha256 ${DM.file.sha256_gz.slice(0, 16)}….` : 'n/a', read_at: DM ? DM.generated_at.slice(0, 10) : '' },
];
await writeFile(path.join(DATA, 'sources.json'), `${JSON.stringify({ session: 'b1bf3569', generated_at: BUILD, probe_manifest: 'data/session-b1bf3569/probe/manifest.json', documents, endpoints, other }, null, 1)}\n`);
console.log(`site: ${pages.length} pages → docs/session-b1bf3569/ ; sources: ${documents.length} documents, ${endpoints.length} endpoints, ${other.length} other`);
