#!/usr/bin/env node
/**
 * session 65cd7724 — static sub-site generator for GitHub Pages.
 * Reads committed outputs under data/session-65cd7724/ (lab + forward paper
 * loop) and writes docs/session-65cd7724/*.html. No network access.
 *
 * Usage: node scripts/session-65cd7724/site.mjs
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA_DIR = path.join(ROOT, 'data/session-65cd7724');
export const SITE_DIR = path.join(ROOT, 'docs/session-65cd7724');
export const SITE_DATA_DIR = path.join(SITE_DIR, 'data');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : `$${Number(v).toFixed(d)}`);
const pct = (v, d = 1) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${(Number(v) * 100).toFixed(d)}%`);
const num = (v, d = 0) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }));
const when = (iso) => (iso ? String(iso).replace('T', ' ').slice(0, 19) + 'Z' : '—');

const LINKS = {
  demoEnv: 'https://docs.kalshi.com/getting_started/demo_env',
  apiEnvs: 'https://docs.kalshi.com/getting_started/api_environments',
  markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
  lifecycle: 'https://docs.kalshi.com/getting_started/market_lifecycle',
  feesPdf: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  feePage: 'https://kalshi.com/fee-schedule',
  feeRounding: 'https://docs.kalshi.com/getting_started/fee_rounding',
  createOrder: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  balance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
  positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
  orders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
  events: 'https://docs.kalshi.com/api-reference/events/get-events',
  ws: 'https://docs.kalshi.com/websockets/websocket-connection',
  ghSchedule: 'https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows',
  ghPages: 'https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site',
  vercelCron: 'https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing',
  vercelDocs: 'https://vercel.com/docs',
  supabaseDocs: 'https://supabase.com/docs',
  linearDocs: 'https://linear.app/docs',
  notionDocs: 'https://developers.notion.com/reference/intro',
  googleDocs: 'https://developers.google.com/workspace/docs/api/reference/rest',
  googleSheets: 'https://developers.google.com/workspace/sheets/api/reference/rest',
  hypothesis: '../scripts/session-65cd7724/HYPOTHESIS.md',
  narrative: 'PAPER_NARRATIVE.md',
};

const NAV = [
  ['index.html', 'Executive summary'],
  ['strategy.html', 'Hypothesis &amp; rule'],
  ['lab.html', 'Lab results'],
  ['portfolio.html', 'Paper portfolio'],
  ['charts.html', 'Live chart'],
  ['actual.html', 'Actual account'],
  ['verification.html', 'Verification'],
  ['limitations.html', 'Limitations'],
  ['flagged.html', 'Flagged for review'],
];

function readJson(name, dflt) {
  const p = path.join(DATA_DIR, name);
  if (!existsSync(p)) return dflt;
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return dflt; }
}

export function loadData() {
  return {
    lab: readJson('lab-results.json', null),
    ledger: readJson('paper-ledger.json', { trades: [], summary: null }),
    state: readJson('loop-state.json', null),
    scan: readJson('scan.json', null),
    candles: readJson('candles.json', { candles: {} }),
    account: readJson('actual-summary.json', null),
  };
}

function page(title, active, body, { dataPage = '', topic = '' } = {}) {
  const nav = NAV.map(([href, label]) => `<a href="${href}"${href === active ? ' class="active"' : ''}>${label}</a>`).join('\n    ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — Zencoryx session 65cd7724</title>
<link rel="stylesheet" href="style.css">
<script src="charts.js" defer></script>
</head>
<body data-page="${esc(dataPage)}"${topic ? ` data-topic="${esc(topic)}"` : ''}>
<header class="site"><div class="bar">
  <div class="brand">Zencoryx · session 65cd7724 <small>late cheap-YES longshot · pre-registered lab · 24/7 paper loop</small></div>
  <nav class="top" aria-label="Session pages">
    ${nav}
  </nav>
</div></header>
<div class="wrap">
${body}
<footer class="site">
  <div>Kalshi <b>DEMO</b> environment only (mock funds) — research and simulation, <b>not financial advice</b>.
  Session <code>65cd7724</code> · branch <code>arena/65cd7724-zencoryx1</code> · generated by
  <code>scripts/session-65cd7724/site.mjs</code> from committed data under <code>data/session-65cd7724/</code>.</div>
  <div class="linkrow" style="margin-top:6px;">
    <a href="${LINKS.demoEnv}" target="_blank" rel="noopener">Demo environment docs ↗</a>
    <a href="${LINKS.apiEnvs}" target="_blank" rel="noopener">API environments ↗</a>
    <a href="${LINKS.markets}" target="_blank" rel="noopener">Get markets ↗</a>
    <a href="${LINKS.candles}" target="_blank" rel="noopener">Candlesticks ↗</a>
    <a href="${LINKS.feesPdf}" target="_blank" rel="noopener">Fee schedule (PDF) ↗</a>
    <a href="../../COORDINATION.md">COORDINATION.md</a>
  </div>
</footer>
</div>
</body>
</html>
`;
}

const disclaimer = `<div class="disclaimer">⚠️ Research on Kalshi <b>demo</b> data (mock funds, <a href="${LINKS.demoEnv}" target="_blank" rel="noopener">official demo environment ↗</a>).
No real money, no live orders, no profitability claim — <b>not financial advice</b>. Where a value cannot be verified from an official source it is left blank and listed on <a href="flagged.html">Flagged for review</a>.</div>`;

function verdictClass(v) {
  if (!v) return '';
  if (v === 'ROBUST') return 'ROBUST';
  if (v === 'REJECTED') return 'REJECTED';
  if (v.startsWith('NOT ROBUST')) return 'NOT_ROBUST';
  return 'UNDERPOWERED';
}
function verdictLabel(v) {
  if (!v) return '—';
  if (v.startsWith('NOT ROBUST')) return 'NOT ROBUST';
  return v;
}

// ------------------------------------------------------------------ pages
function indexPage(d) {
  const lab = d.lab;
  const h1 = lab?.hypotheses?.find((h) => h.id === 'H-65CD-1');
  const h2 = lab?.hypotheses?.find((h) => h.id === 'H-65CD-2');
  const s = d.ledger?.summary || {};
  const st = d.state || {};
  const trades = d.ledger?.trades || [];
  const lastTrade = trades[trades.length - 1];
  const body = `
  <h1>Late cheap-YES longshots on Kalshi demo — pre-registered, then tracked 24/7</h1>
  <p class="lead">Session <code>65cd7724</code> tests a single falsifiable claim: in the last 24 hours before a market closes, a YES contract offered at
  <b>$0.05 or less</b> with a live quote and real volume is <i>under-priced</i> relative to its fee-adjusted payoff. The rule was frozen in writing before scoring,
  scored against the committed demo candlestick history, and is now paper-traded by a scheduled GitHub Actions loop on public demo data.</p>
  ${disclaimer}

  <div class="grid kpis">
    <div class="card kpi"><small>H-65CD-1 · primary verdict</small><strong class="verdict ${verdictClass(h1?.verdict)}">${esc(verdictLabel(h1?.verdict))}</strong><small>n=${num(h1?.summary?.events)} events · ${num(h1?.summary?.wins)} wins · p=${h1?.permutation?.pValue ?? '—'}</small></div>
    <div class="card kpi"><small>H-65CD-2 · cheap-NO control</small><strong class="verdict ${verdictClass(h2?.verdict)}">${esc(verdictLabel(h2?.verdict))}</strong><small>n=${num(h2?.summary?.events)} events · ${num(h2?.summary?.wins)} wins</small></div>
    <div class="card kpi"><small>Forward paper ledger</small><strong>${num(s.open)} open</strong><small>${num(s.total)} total · ${num(s.settled)} settled · realized ${money(s.realizedPnl)}</small></div>
    <div class="card kpi"><small>Loop state</small><strong>${num(st.runs)} runs</strong><small>last ${esc(when(st.lastRunIso))} · ${st.killed ? '<span class="chip down">retired</span>' : '<span class="chip ok">active</span>'}</small></div>
  </div>

  <h2>Executive summary</h2>
  <ul class="tight">
    <li><b>The hypothesis is frozen before scoring.</b> Rules, universe, seeds and gates live in
      <a href="strategy.html">Hypothesis &amp; rule</a> and <a href="../../scripts/session-65cd7724/HYPOTHESIS.md">HYPOTHESIS.md</a>; the runner pins the <b>scored row set</b> (<code>scripts/session-65cd7724/frozen-input.json</code>, 37 primary + 8 control rows) and refuses to score a dataset that changes any frozen row or adds a qualifying row — the upstream collector refreshes the file every ~2 h, so the contract is the rows, with the initial SHA recorded (<span class="hash">${esc(lab?.inputCheck?.frozenDatasetSha256?.slice(0, 16) || lab?.dataset?.sha256?.slice(0, 16) || '—')}…</span>).</li>
    <li><b>Honest pre-registration.</b> A scripted exploratory pass ran before the hypothesis file was written. The spec was then fixed to the exact cell it surfaced, with no further search and a same-family control arm. Nominal p-values are therefore optimistic; this is stated on the limitations page and charged against the result.</li>
    <li><b>The lab verdict is deliberately unimpressive.</b> H-65CD-1 is <b>${esc(h1?.verdict || '—')}</b> on n=${num(h1?.summary?.events)} events: it survives bootstrap, calibrated-null permutation, +1¢ slippage and 1.5× fees, but fails the pre-registered walk-forward gate (${h1?.walkForward?.positiveFolds ?? '—'}/4 folds positive; the two most recent folds are negative because the demo history is dominated by Nov–Dec 2026 markets with zero cheap-tail wins).</li>
    <li><b>The control arm is underpowered.</b> H-65CD-2 (cheap-NO tail) has n=${num(h2?.summary?.events)} and verdict <b>${esc(h2?.verdict || '—')}</b>; it cannot confirm or refute that the effect is specific to the YES tail.</li>
    <li><b>Paper trading only.</b> A scheduled workflow sweeps live demo markets closing in 1–24 h, opens at most one new 1-contract paper position per run (one per event ever), and settles only from a recorded <code>result</code>. Every trade carries a reasoning log with categories for later analysis (topic, series, price bucket, hours-to-close bucket). New forward entries are scoped to the five brief topics (gas, elections, culture, crypto, golf) and out-of-topic candidates are counted; the first entry (opened before the scoping) is a weather market labelled <code>other</code> and kept (see <a href="strategy.html#scope">topic scope</a>).</li>
    <li><b>Live sweep snapshot ${esc(when(d.scan?.generatedIso))}:</b> ${num(d.scan?.windowMarkets)} demo markets returned for the 1–24 h close window, ${num(d.scan?.validTwoSidedQuotes)} with a valid two-sided quote, <b>${num(d.scan?.cheapYesCandidates)}</b> qualifying cheap-YES candidate(s) (ask ≤ $0.05 with bid &gt; 0)${d.scan?.coverage ? `; sweep complete: <b>${d.scan.coverage.complete ? 'yes' : 'no — page cap hit in some windows'}</b> (${num(d.scan.coverage.pages)} pages, source <code>${esc(d.scan.source)}</code>)` : ''}. ${
      (d.ledger?.trades || []).length
        ? `Paper entries so far: ${num((d.ledger.trades || []).length)} (${num(((d.ledger || {}).summary || {}).open)} open, ${num(((d.ledger || {}).summary || {}).settled)} settled).`
        : 'No qualifying paper entry yet; sparse entries are expected and pre-declared (kill rule: 14 days with no entry).'
    }</li>
    <li><b>Actual demo account (read-only).</b> A public, sanitized projection of the signed demo account maintained by another session is mirrored for comparison on <a href="actual.html">Actual account</a>; this session places <b>no orders</b> and holds no credentials.</li>
    <li><b>Security.</b> The demo API key id and Ed25519 private key pasted into the session brief are treated as <b>exposed</b> (existing F-01/F-KEY-01). No key material is written to any tracked file, log, URL or workflow; the loop uses unauthenticated public reads only. Owner rotation is still required — see <a href="flagged.html">Flagged for review</a>.</li>
  </ul>

  <p class="badge-source">Long-form write-up: <a href="PAPER_NARRATIVE.md">PAPER_NARRATIVE.md</a> (narrative, result, critique, forward protocol, security).</p>

  <h2>What is on this site</h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Page</th><th>What it shows</th><th>Official source for the data</th></tr></thead>
    <tbody>
      <tr><td><a href="strategy.html">Hypothesis &amp; rule</a></td><td>Frozen rule text, universe, gates, verdict map, prior art (why this is not a duplicate)</td><td><a href="${LINKS.markets}">/markets ↗</a> · <a href="${LINKS.candles}">candlesticks ↗</a> · <a href="${LINKS.feesPdf}">fee schedule ↗</a></td></tr>
      <tr><td><a href="lab.html">Lab results</a></td><td>Deterministic replay: per-gate results, bootstrap, permutation, folds, concentration, calibration, every trade row</td><td><a href="${LINKS.candles}">candlesticks ↗</a> · <a href="${LINKS.feeRounding}">fee rounding ↗</a></td></tr>
      <tr><td><a href="portfolio.html">Paper portfolio</a></td><td>Forward ledger with reasoning logs, categories and settlement provenance</td><td><a href="${LINKS.markets}">/markets ↗</a> · <a href="${LINKS.lifecycle}">market lifecycle ↗</a></td></tr>
      <tr><td><a href="charts.html">Live chart</a></td><td>Interactive annotated price chart for open/filled paper tickers, with event markers and candidate headlines</td><td><a href="${LINKS.candles}">candlesticks ↗</a></td></tr>
      <tr><td><a href="actual.html">Actual account</a></td><td>Sanitized read-only demo account summary (cash, positions, orders) — not this session\'s trading</td><td><a href="${LINKS.balance}">/portfolio/balance ↗</a> · <a href="${LINKS.positions}">/portfolio/positions ↗</a> · <a href="${LINKS.orders}">/portfolio/orders ↗</a></td></tr>
      <tr><td><a href="verification.html">Verification</a></td><td>Line-by-line check of every field/claim against official docs and API responses</td><td>docs.kalshi.com</td></tr>
      <tr><td><a href="limitations.html">Limitations</a></td><td>Connected-tool state, sandbox egress limits, data caveats, why Vercel cron is not used</td><td><a href="${LINKS.vercelCron}">Vercel cron usage ↗</a> · <a href="${LINKS.ghSchedule}">GH Actions schedule ↗</a></td></tr>
      <tr><td><a href="flagged.html">Flagged for review</a></td><td>Blank/unconfirmable values, exposed key, journaling gap, owner actions</td><td>—</td></tr>
    </tbody>
  </table></div>

  <h2>Next steps the loop will take</h2>
  <ul class="tight">
    <li>Every scheduled run refreshes <code>data/session-65cd7724/{scan,paper-ledger,loop-state,candles,actual-summary}.json</code> and rebuilds this site; rows are added only when the frozen rule qualifies, settlements only from a recorded <code>result</code>.</li>
    <li>Promotion out of paper is <b>not</b> automatic: it needs prospective confirmation over ≥ 14 days of entries/in-settlement and an owner-reviewed decision, because the historical lab failed walk-forward.</li>
    <li>Last paper activity: ${lastTrade ? `<code>${esc(lastTrade.ticker)}</code> opened ${esc(when(lastTrade.opened_iso))} at ${money(lastTrade.entry_price)} (${esc(lastTrade.status)})` : '<i>no qualifying entry yet</i>'}.</li>
  </ul>
  <div class="notice">Known gaps are listed rather than hidden: ${
      (d.ledger?.trades || []).length
        ? `${(d.ledger.trades || []).length} paper entr${(d.ledger.trades || []).length === 1 ? 'y' : 'ies'} so far — all of them outside the five brief topics so far (weather, category <code>other</code>)` 
        : 'no paper entries yet'
    }, the dataset's only large-n cheap-tail winners sit in 2026-05..10, the sweep can hit the per-window page cap (reported on the portfolio page), and the exploratory pass preceded the pre-registration. See <a href="flagged.html">Flagged for review</a>.</div>
`;
  return page('Executive summary', 'index.html', body, { dataPage: 'index' });
}

function strategyPage(d) {
  const lab = d.lab;
  const rules = lab?.rules || {};
  const body = `
  <h1>Pre-registered hypothesis &amp; rule (H-65CD-1 / H-65CD-2)</h1>
  <p class="lead">Frozen in <a href="../../scripts/session-65cd7724/HYPOTHESIS.md">scripts/session-65cd7724/HYPOTHESIS.md</a> before the first scored run.
  The runner (<code>scripts/session-65cd7724/lab.mjs</code>) cannot change these rules at run time and aborts if the input hash changes.</p>
  ${disclaimer}

  <h2>Claim (H-65CD-1, primary)</h2>
  <div class="card">
    <p>In settled Kalshi <b>demo</b> markets, a YES contract offered at <b>ask ≤ $0.05</b> with a live two-sided quote and non-zero traded volume in the
    <b>last 24 hours before <code>close_time</code></b> — bought at the ask and held to settlement — is under-priced relative to its fee-adjusted payoff.
    Equivalently: the demo book over-prices very cheap YES tails (favorite–longshot bias read from the longshot side).</p>
  </div>

  <h2>Frozen rule</h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Parameter</th><th>Frozen value</th><th>Why / source</th></tr></thead>
    <tbody>
      <tr><td>Window before close</td><td class="mono">close_ts − 24h … close_ts − 1h</td><td>Last day of trading, with ≥ 1 h lead so the entry is not the close bar. Anchored on <code>close_ts</code> because <code>settlement_ts</code> trails the last trade by 9–20 h (<a href="${LINKS.lifecycle}">market lifecycle ↗</a>).</td></tr>
      <tr><td>Valid quote</td><td class="mono">v &gt; 0 · 0 &lt; bid &lt; ask &lt; 1 · ask ≤ 0.05</td><td>Rejects the degenerate final bar (bid 0 / ask 1) and stale one-sided quotes.</td></tr>
      <tr><td>Entry bar</td><td>Last valid bar in the window</td><td>No look-ahead; missing fields are missing (no carry-forward).</td></tr>
      <tr><td>Clustering</td><td>1 contract per <code>event_ticker</code>; keep highest-volume bar</td><td>Event-level bootstrap; avoids double-counting sibling strikes.</td></tr>
      <tr><td>Sizing</td><td class="mono">1 contract</td><td>Per-contract P&amp;L comparable to prior labs.</td></tr>
      <tr><td>Fee</td><td class="mono">takerFee(ask, 1, {seriesTicker, rounding:'cent'})</td><td>Official taker fee <code>0.07·P·(1−P)</code> per contract (<a href="${LINKS.feesPdf}">fee schedule ↗</a>), rounded up to the next cent via <code>scripts/strategy-lab/fees.mjs</code>. Kalshi rounds to $0.000001 (<a href="${LINKS.feeRounding}">fee rounding ↗</a>), so cent rounding is conservative.</td></tr>
      <tr><td>Settlement</td><td class="mono">payout $1 if result=yes else $0; fee $0</td><td><a href="${LINKS.lifecycle}">Market lifecycle ↗</a> · fee schedule.</td></tr>
      <tr><td>P&amp;L identity</td><td class="mono">result(0/1) − ask − fee</td><td>Per trade; NO side derived from YES book only (<code>no_ask = 1 − yes_bid</code>, <a href="${LINKS.createOrder}">create-order-v2 ↗</a>).</td></tr>
      ${rules.windowSeconds ? `<tr><td>Runner constants</td><td class="mono">window=${rules.windowSeconds}s · minLead=${rules.minLeadSeconds}s · maxAsk=${rules.maxAskCheapYes}</td><td>Echoed from <code>data/session-65cd7724/lab-results.json</code>.</td></tr>` : ''}
    </tbody>
  </table></div>

  <h2>Falsification gates (all must hold for ROBUST)</h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Gate</th><th>Test</th><th>Pass condition</th></tr></thead>
    <tbody>
      <tr><td>G1</td><td>Sample size (events)</td><td>n ≥ 30</td></tr>
      <tr><td>G2</td><td>Bootstrap over event P&amp;L, 5,000 draws, seed 6501</td><td>95% percentile CI of mean P&amp;L excludes 0 (favorable side)</td></tr>
      <tr><td>G3</td><td>Calibrated-null permutation, 5,000 draws, seed 6502: each entry settles YES independently with probability = its ask</td><td>p &lt; 0.05</td></tr>
      <tr><td>G4</td><td>Walk-forward: 4 contiguous folds by <code>close_ts</code></td><td>≥ 3 of 4 folds net-positive</td></tr>
      <tr><td>G5</td><td>+$0.01 adverse fill on every entry (fee recomputed)</td><td>Net &gt; 0</td></tr>
      <tr><td>G6</td><td>1.5× fee stress</td><td>Net &gt; 0</td></tr>
      <tr><td>G7</td><td>Concentration flag: single winning event share of gross positive P&amp;L</td><td>Flag if &gt; 50% (caps verdict at NOT ROBUST)</td></tr>
    </tbody>
  </table></div>

  <h2>Verdict map</h2>
  <p><code>net ≤ 0 → REJECTED</code> · <code>n &lt; 30 → UNDERPOWERED</code> · <code>net &gt; 0 but any of G2–G6 fails → NOT ROBUST (positive but fragile)</code> ·
  <code>G1–G6 pass, G7 flag → NOT ROBUST (concentrated)</code> · <code>all pass → ROBUST</code>.</p>

  <h2>Control arm (H-65CD-2)</h2>
  <p>The mirror trade at the other bound: YES <code>bid ≥ $0.95</code> (so NO is offered at <code>1 − bid ≤ $0.05</code>) in the same window, 1 contract per event, hold to settlement.
  It exists to test whether any positive result is specific to the YES longshot tail or is a generic "buy any 5-cent contract" artifact. It is a control, never promoted.</p>

  <h2>Prior art — why this is not a duplicate</h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Prior test</th><th>Side traded</th><th>Verdict / status</th></tr></thead>
    <tbody>
      <tr><td><a href="../../scripts/strategy-lab/strategies.mjs">H2b-extreme-longshot-fade</a></td><td><b>Favorite</b> (buy NO when the longshot side ≤ $0.12, favored ask ∈ [$0.88,$0.96])</td><td>Different side and bound</td></tr>
      <tr><td><a href="../../scripts/session-79dbc82d/HYPOTHESIS.md">H-79-1</a> · <a href="../../scripts/session-79dbc82d/HYPOTHESIS.md">H-79-2</a></td><td><b>Favorites</b> ≥ $0.85 in final 24 h; opening-window fade</td><td>Committed record</td></tr>
      <tr><td><a href="../../scripts/session-678fb3c7/HYPOTHESIS.md">H-678-A / B</a></td><td><b>Favorites</b> at fixed 72 h horizon, two-sided</td><td>Committed record</td></tr>
      <tr><td><a href="../../scripts/session-eed557b7/HYPOTHESIS.md">H-EED-1 / H-EED-2</a></td><td>Swing-fade at alert time</td><td>H-EED-1 REJECTED; H-EED-2 REJECTED / fragile</td></tr>
      <tr><td><a href="../../data/strategy-lab/HYPOTHESIS.md">Strategy lab H1–H3</a></td><td>Tick-level swing/target/stop rules</td><td>Not robust</td></tr>
      <tr><td><b>H-65CD-1 (this session)</b></td><td><b>Longshot</b> side: buy <b>YES at ask ≤ $0.05</b> near close, 1 contract per event</td><td><a href="lab.html">See lab results</a></td></tr>
    </tbody>
  </table></div>

  <h2>Forward paper protocol (pre-declared)</h2>
  <ul class="tight">
    <li><b>Universe each run:</b> public demo <code>GET /markets?min_close_ts=now+1h&amp;max_close_ts=now+24h&amp;mve_filter=exclude&amp;limit=1000</code> (<a href="${LINKS.markets}">Get Markets ↗</a>), paginated up to 6 pages, deduplicated by ticker.</li>
    <li><b>Qualify:</b> binary market, status active/open, no recorded result, not multivariate, <code>0 &lt; yes_bid &lt; yes_ask &lt; 1</code>, <code>yes_ask ≤ 0.05</code>, <code>volume_24h_fp &gt; 0</code>.</li>
    <li><b>Open:</b> at most <b>one new position per run</b>, one per event ever, one per ticker ever, max 10 open; size 1 contract; entry price = observed <code>yes_ask</code>; fee = cent-rounded taker fee; reasoning log + categories attached.</li>
    <li><b>Settle:</b> only when the public API returns a recorded <code>result</code> (yes/no) for the ticker. Never inferred from price.</li>
    <li><b>Retire (kill):</b> 14 days from first run with no qualifying entry, or ≥ 20 settled trades with realized paper P&amp;L ≤ 0. A retired loop stops opening and says so on the site.</li>
    <li><b>Cadence:</b> GitHub Actions <code>schedule</code> (cron) + manual dispatch; outputs committed under <code>data/session-65cd7724/</code>. Vercel Hobby cron cannot run sub-daily (<a href="${LINKS.vercelCron}">Vercel docs ↗</a>).</li>
    <li><b>No credentials:</b> public unauthenticated reads only. No order is placed. Actual-account data is a read-only public relay projection, clearly separated.</li>
  </ul>
  <h2 id="scope">Topic scope (the five brief topics vs. the rule's universe)</h2>
  <p>The <b>historical scoring</b> is defined on the settled demo universe and does <b>not</b> filter by topic; its qualifying rows fell in gas (24), culture (12) and elections (1) — all five-topic markets (none in crypto or golf).
  The brief's five topics — <b>gas prices, elections, culture, crypto, golf</b> — are tracked as a <b>category</b> on every trade and scan row; markets the repo's topic classifier cannot place are grouped as <code>other</code>.
  After the first live sweep showed qualifying candidates were weather markets (<code>other</code>), the <b>forward paper loop</b> was scoped (2026-12-18T07:52Z, recorded in the HYPOTHESIS.md forward-protocol appendix) to open <b>new</b> entries only in the five brief topics; out-of-topic candidates are counted and shown on the portfolio page. The first position (<code>KXLOWTNYC-26DEC18-B32.5</code>, opened before the scoping) is kept and labelled <code>other</code> — see <a href="flagged.html">F-65CD-09</a>. This scoping is a forward-protocol decision, not a change to the scored hypothesis.</p>
  <div class="notice">The pre-registration is <b>data-informed</b>: a scripted exploratory pass preceded it (see the Status note in HYPOTHESIS.md). This is disclosed on <a href="limitations.html">Limitations</a> and charged against the result.</div>
`;
  return page('Hypothesis & rule', 'strategy.html', body, { dataPage: 'strategy' });
}

function gateRow(label, pass, detail) {
  const chip = pass ? '<span class="chip ok">PASS</span>' : '<span class="chip bad">FAIL</span>';
  return `<tr><td>${esc(label)}</td><td>${chip}</td><td>${esc(detail)}</td></tr>`;
}

function labPage(d) {
  const lab = d.lab;
  if (!lab) return page('Lab results', 'lab.html', `<h1>Lab results</h1><div class="notice">No <code>lab-results.json</code> found. Run <code>node scripts/session-65cd7724/lab.mjs</code>.</div>`);
  const h1 = lab.hypotheses.find((h) => h.id === 'H-65CD-1');
  const h2 = lab.hypotheses.find((h) => h.id === 'H-65CD-2');
  const gateTable = (h) => `
    <div class="table-scroll"><table class="data">
      <thead><tr><th>Gate</th><th>Result</th><th>Detail</th></tr></thead>
      <tbody>
        ${gateRow('G1 sample ≥ 30 events', h.gates.G1_sample, `n = ${h.summary.events} events (one row per event)`)}
        ${gateRow('G2 bootstrap 95% CI excludes 0', h.gates.G2_bootstrap_ci_excludes_zero, `seeded ${h.bootstrap.draws} draws seed ${h.bootstrap.seed} · 95% CI [${h.bootstrap.ci95Low}, ${h.bootstrap.ci95High}] per event`)}
        ${gateRow('G3 calibrated-null permutation p < 0.05', h.gates.G3_permutation_p_lt_0_05, `p = ${h.permutation.pValue} (${h.permutation.nullModel})`)}
        ${gateRow('G4 walk-forward ≥ 3 of 4 folds positive', h.gates.G4_walk_forward_3_of_4, `${h.walkForward.positiveFolds}/4 folds positive; nets = [${h.walkForward.folds.map((f) => f.net).join(', ')}]`)}
        ${gateRow('G5 +1¢ slippage net > 0', h.gates.G5_slippage_1c_positive, `net = ${h.summary.slippage1cNet}`)}
        ${gateRow('G6 1.5× fee net > 0', h.gates.G6_fee_1_5x_positive, `net = ${h.summary.fee15xNet}`)}
        <tr><td>G7 concentration flag</td><td>${h.concentration.flagTriggered ? '<span class="chip flag">TRIGGERED</span>' : '<span class="chip ok">not triggered</span>'}</td><td>largest winning event ${esc(h.concentration.topWinningEvent || '—')} = ${pct(h.concentration.topWinningEventShare)} of gross positive P&amp;L · top topic ${esc(h.concentration.topTopic || '—')} = ${pct(h.concentration.topTopicRowShare)} of rows</td></tr>
      </tbody>
    </table></div>`;

  const topicBreakdown = (h) => Object.entries(h.concentration.byTopic || {}).map(([topic, v]) =>
    `<tr><td>${esc(topic)}</td><td class="num">${v.n}</td><td class="num">${v.wins}</td><td class="num">${v.net}</td><td>${v.n && v.wins ? `<span class="chip ${v.net > 0 ? 'up' : 'down'}">${v.net > 0 ? 'net +' : 'net'}${v.net}</span>` : '<span class="chip">no wins</span>'}</td></tr>`).join('');

  const rowsTable = (h) => h.rows.map((r, i) => `
    <tr>
      <td class="num">${i + 1}</td>
      <td class="mono"><a href="${esc(r.api_url || '')}" target="_blank" rel="noopener">${esc(r.ticker)}</a></td>
      <td>${esc(r.topic || '—')}</td>
      <td>${esc(r.title || '')}<br><span class="badge-source">${esc(r.event_ticker || '')} · close ${esc(when(r.close_iso))}</span></td>
      <td class="num">${r.hours_to_close}h</td>
      <td class="num">${r.bar_bid} / ${r.bar_ask}</td>
      <td class="num">${num(r.bar_volume, 2)}</td>
      <td class="num">${money(r.price)}</td>
      <td class="num">${money(r.fee)}</td>
      <td>${r.win ? '<span class="chip up">YES</span>' : '<span class="chip down">no</span>'}</td>
      <td class="num">${r.pnl > 0 ? '+' : ''}${money(r.pnl)}</td>
      <td class="linkrow"><a href="${esc(r.kalshi_url || '')}" target="_blank" rel="noopener">Kalshi ↗</a><a href="${esc(r.candle_url || '')}" target="_blank" rel="noopener">candles ↗</a></td>
    </tr>`).join('');

  const cal = lab.calibration || { bins: [] };
  const body = `
  <h1>Lab results — deterministic replay of the frozen rule</h1>
  <p class="lead">Input: <code>${esc(lab.dataset.path)}</code> (Kalshi DEMO official hourly candlesticks, ${num(lab.dataset.markets)} markets, collected ${esc(when(lab.dataset.collectedAt))}),
  current SHA-256 <span class="hash">${esc(lab.dataset.sha256)}</span>. Runner: <code>scripts/session-65cd7724/lab.mjs</code>. Seeds frozen. Two runs produce identical numbers (asserted in tests).</p>
  <div class="notice"><b>Frozen-input check:</b> ${lab.inputCheck ? `<code>${esc(lab.inputCheck.mode)}</code> — the ${num(lab.inputCheck.frozenRows?.primary)} primary + ${num(lab.inputCheck.frozenRows?.control)} control frozen rows are reproduced exactly on the current dataset (initial SHA <span class="hash">${esc((lab.inputCheck.frozenDatasetSha256 || '').slice(0, 16))}…</span>, frozen ${esc(when(lab.inputCheck.frozenDatasetCollectedAt))}; current universe ${num(lab.inputCheck.currentMarkets)} markets vs ${num(lab.inputCheck.initialMarkets)} initially). ${esc(lab.inputCheck.note || '')}` : 'not verified'}</div>
  ${disclaimer}

  <h2>Verdicts</h2>
  <div class="grid cards">
    <div class="card">
      <h3>H-65CD-1 · primary</h3>
      <p class="verdict ${verdictClass(h1.verdict)}" style="font-size:20px;">${esc(h1.verdict)}</p>
      <div class="pill-grid">
        <span class="chip">events ${h1.summary.events}</span>
        <span class="chip up">wins ${h1.summary.wins} (${pct(h1.summary.winRate)})</span>
        <span class="chip">avg ask ${money(h1.summary.avgPrice)}</span>
        <span class="chip">avg fee ${money(h1.summary.avgFee)}</span>
        <span class="chip">break-even ${pct(h1.summary.breakevenWinRate)}</span>
        <span class="chip ${h1.summary.netPnl > 0 ? 'up' : 'down'}">net ${h1.summary.netPnl > 0 ? '+' : ''}${money(h1.summary.netPnl)}</span>
        <span class="chip">per trade ${money(h1.summary.pnlPerTrade)}</span>
        <span class="chip">ROI on cost ${h1.summary.roiOnCost}×</span>
      </div>
    </div>
    <div class="card">
      <h3>H-65CD-2 · control (cheap-NO tail)</h3>
      <p class="verdict ${verdictClass(h2.verdict)}" style="font-size:20px;">${esc(h2.verdict)}</p>
      <div class="pill-grid">
        <span class="chip">events ${h2.summary.events}</span>
        <span class="chip up">wins ${h2.summary.wins} (${pct(h2.summary.winRate)})</span>
        <span class="chip">avg ask ${money(h2.summary.avgPrice)}</span>
        <span class="chip">break-even ${pct(h2.summary.breakevenWinRate)}</span>
        <span class="chip ${h2.summary.netPnl > 0 ? 'up' : 'down'}">net ${h2.summary.netPnl > 0 ? '+' : ''}${money(h2.summary.netPnl)}</span>
        <span class="chip">ROI on cost ${h2.summary.roiOnCost}×</span>
      </div>
    </div>
  </div>

  <h2>H-65CD-1 gate battery</h2>
  ${gateTable(h1)}

  <h3>Walk-forward folds (H-65CD-1)</h3>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Fold</th><th class="num">n</th><th class="num">wins</th><th class="num">net</th><th>close_ts range</th></tr></thead>
    <tbody>${h1.walkForward.folds.map((f) => `<tr><td>${f.fold}${f.fold === 4 ? ' <span class="chip warn">out-of-sample</span>' : ''}</td><td class="num">${f.n}</td><td class="num">${f.wins}</td><td class="num">${f.net > 0 ? '+' : ''}${f.net}</td><td class="mono">${esc(when(f.from))} → ${esc(when(f.to))}</td></tr>`).join('')}</tbody>
  </table></div>
  <div class="notice"><b>Why the verdict is NOT ROBUST.</b> The gate battery is pre-registered and scored mechanically. H-65CD-1 passes sample, bootstrap, calibrated-null permutation, +1¢ slippage and 1.5× fees, but <b>fails G4 walk-forward</b>: the two most recent folds are negative because most settled demo markets in the dataset fall in Nov–Dec 2026, where no cheap-tail entry won, while the six winners sit in May–Oct 2026. A rule that only worked in earlier months is not promoted.</div>

  <h3>Topic composition (H-65CD-1)</h3>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Topic</th><th class="num">events</th><th class="num">wins</th><th class="num">net ($)</th><th>note</th></tr></thead>
    <tbody>${topicBreakdown(h1)}</tbody>
  </table></div>

  <h2>H-65CD-2 control gate battery</h2>
  ${gateTable(h2)}

  <h2>Calibration of the cheap tail (descriptive, not a gate)</h2>
  <p>Every market's last valid two-sided bar with <code>ask ≤ 0.5</code> inside the 24 h window, binned by ask: mean ask vs realized YES frequency. Universe n=${num(cal.universe)}, Brier ${cal.brier ?? '—'}.</p>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Ask bucket</th><th class="num">n</th><th class="num">mean ask</th><th class="num">realized YES rate</th><th>implied edge</th></tr></thead>
    <tbody>${cal.bins.map((b) => `<tr><td class="mono">[${b.lo}, ${b.hi})</td><td class="num">${b.n}</td><td class="num">${b.avgAsk}</td><td class="num">${b.yesRate}</td><td>${b.yesRate > b.avgAsk ? '<span class="chip up">+</span>' : '<span class="chip down">−</span>'} ${(b.yesRate - b.avgAsk).toFixed(3)}</td></tr>`).join('')}</tbody>
  </table></div>

  <h2>H-65CD-1 trade rows (n=${h1.rows.length})</h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>#</th><th>Ticker</th><th>Topic</th><th>Market (event · close)</th><th class="num">h to close</th><th class="num">bid/ask</th><th class="num">bar vol</th><th class="num">entry</th><th class="num">fee</th><th>Result</th><th class="num">P&amp;L</th><th>Sources</th></tr></thead>
    <tbody>${rowsTable(h1)}</tbody>
  </table></div>
  <p class="badge-source">Source links: every ticker links to its official demo API record (<a href="${LINKS.markets}">Get Markets ↗</a>) and its official candlestick query (<a href="${LINKS.candles}">candlesticks ↗</a>). Fee per row from <code>takerFee</code> (<a href="${LINKS.feesPdf}">fee schedule ↗</a>).</p>
`;
  return page('Lab results', 'lab.html', body, { dataPage: 'lab' });
}

function portfolioPage(d) {
  const ledger = d.ledger || { trades: [] };
  const s = ledger.summary || {};
  const trades = ledger.trades || [];
  const st = d.state || {};
  const cat = (obj) => Object.entries(obj || {}).sort((a, b) => b[1].trades - a[1].trades).map(([k, v]) =>
    `<tr><td>${esc(k)}</td><td class="num">${v.trades}</td><td class="num">${v.open}</td><td class="num">${v.settled}</td><td class="num">${v.wins}</td><td class="num">${v.realizedPnl > 0 ? '+' : ''}${money(v.realizedPnl)}</td><td class="num">${money(v.fees)}</td></tr>`).join('');

  const tradeCards = trades.length ? trades.slice().reverse().map((t) => `
    <div class="card" style="margin:10px 0;">
      <div class="feed-strip">
        <b class="mono">${esc(t.ticker)}</b>
        <span class="chip ${t.status === 'settled' ? (t.pnl > 0 ? 'up' : 'down') : 'warn'}">${esc(t.status)}${t.result ? ` · ${esc(t.result)}` : ''}</span>
        <span class="chip">${esc(t.topic)}</span>
        <span class="chip">${esc(t.series_ticker || '—')}</span>
        <span class="chip">${esc(t.price_bucket || '—')}</span>
        <span class="chip">${esc(t.reasoning?.categories?.hours_to_close_bucket || '—')}</span>
      </div>
      <div>${esc(t.title || '')} — <span class="badge-source">event ${esc(t.event_ticker || '')} · close ${esc(t.close_time || '')}</span></div>
      <div style="margin-top:8px;font-size:13.5px;">
        <b>Entry:</b> buy YES ${t.contracts} contract @ ${money(t.entry_price)} (bid ${money(t.entry_bid)}, spread ${money(t.entry_spread)}, vol24h ${num(t.volume_24h, 1)}) + fee ${money(t.entry_fee)}
        &nbsp;·&nbsp; <b>Break-even win rate:</b> ${pct(t.reasoning?.breakeven_win_rate)} &nbsp;·&nbsp; <b>Hours to close:</b> ${t.hours_to_close_at_entry}
        ${t.status === 'settled' ? `<br><b>Settled:</b> ${esc(t.settle_reasoning || '')}` : ''}
      </div>
      <details style="margin-top:8px;"><summary>Reasoning log (raw JSON)</summary><pre class="mono" style="white-space:pre-wrap;font-size:12px;color:var(--muted);overflow-x:auto;">${esc(JSON.stringify({ reasoning: t.reasoning, sources: t.sources, catalysts: t.catalysts || [] }, null, 2))}</pre></details>
      <div class="linkrow" style="margin-top:6px;">
        <a href="${esc(t.sources?.kalshi_event || '#')}" target="_blank" rel="noopener">Kalshi event ↗</a>
        <a href="${esc(t.sources?.market_api || '#')}" target="_blank" rel="noopener">Demo API market ↗</a>
        <a href="${esc(t.sources?.candles_api || '#')}" target="_blank" rel="noopener">Candles API ↗</a>
        ${t.sources?.hypothesis ? `<a href="../../scripts/session-65cd7724/HYPOTHESIS.md">Hypothesis</a>` : ''}
      </div>
    </div>`).join('') : `<div class="empty">No paper positions yet. The loop only opens when a live demo market qualifies under the frozen rule (ask ≤ $0.05, bid &gt; 0, volume_24h &gt; 0, 1–24 h before close). Sparse entries are expected — see the scan below.</div>`;

  const body = `
  <h1>Paper portfolio — forward ledger of H-65CD-1</h1>
  <p class="lead">Simulated paper trades only: 1 contract per event, filled at the observed YES ask, fee = cent-rounded taker fee, held to settlement.
  No order is placed; the loop reads public unauthenticated demo data only. Generated ${esc(when(ledger.generatedIso))} · source <code>${esc(st.source || '—')}</code> · runs ${num(st.runs)}.</p>
  ${disclaimer}

  <div class="grid kpis">
    <div class="card kpi"><small>Open positions</small><strong>${num(s.open)}</strong></div>
    <div class="card kpi"><small>Settled</small><strong>${num(s.settled)}</strong><small>wins ${num(s.wins)} · losses ${num(s.losses)} ${s.winRate != null ? `· ${pct(s.winRate)} win rate` : ''}</small></div>
    <div class="card kpi"><small>Realized paper P&amp;L</small><strong>${s.realizedPnl > 0 ? '+' : ''}${money(s.realizedPnl)}</strong><small>fees paid ${money(s.feesPaid)}</small></div>
    <div class="card kpi"><small>Loop</small><strong>${st.killed ? 'Retired' : 'Active'}</strong><small>first run ${esc(when(st.firstRunIso || (st.firstRunMs ? new Date(st.firstRunMs).toISOString() : null)))} · entry deadline ${esc(when(st.entryDeadlineIso))}</small></div>
  </div>
  ${st.killed ? `<div class="disclaimer">Retired under the pre-declared kill rule: ${esc(st.killReason || '')}. No new paper entries will be opened.</div>` : ''}

  <h2>Categorized breakdown</h2>
  <div class="grid cards">
    <div class="card"><h3>By topic</h3><div class="table-scroll"><table class="data"><thead><tr><th>Topic</th><th class="num">n</th><th class="num">open</th><th class="num">settled</th><th class="num">wins</th><th class="num">realized</th><th class="num">fees</th></tr></thead><tbody>${trades.length ? cat(s.byTopic) : '<tr><td colspan="7" class="empty">no trades yet</td></tr>'}</tbody></table></div></div>
    <div class="card"><h3>By series</h3><div class="table-scroll"><table class="data"><thead><tr><th>Series</th><th class="num">n</th><th class="num">open</th><th class="num">settled</th><th class="num">wins</th><th class="num">realized</th><th class="num">fees</th></tr></thead><tbody>${trades.length ? cat(s.bySeries) : '<tr><td colspan="7" class="empty">no trades yet</td></tr>'}</tbody></table></div></div>
    <div class="card"><h3>By price bucket</h3><div class="table-scroll"><table class="data"><thead><tr><th>Entry ask</th><th class="num">n</th><th class="num">open</th><th class="num">settled</th><th class="num">wins</th><th class="num">realized</th><th class="num">fees</th></tr></thead><tbody>${trades.length ? cat(s.byPriceBucket) : '<tr><td colspan="7" class="empty">no trades yet</td></tr>'}</tbody></table></div></div>
  </div>

  <h2>Positions &amp; reasoning logs</h2>
  ${tradeCards}

  <h2>Latest scan (what the loop saw this run)</h2>
  ${d.scan ? `
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Metric</th><th>Value</th></tr></thead>
    <tbody>
      <tr><td>Markets scanned (all returned for the 1–24 h close window)</td><td class="num">${num(d.scan.scannedMarkets)}</td></tr>
      <tr><td>Markets inside 1–24 h window</td><td class="num">${num(d.scan.windowMarkets)}</td></tr>
      <tr><td>Markets with a valid two-sided quote (not MVE, 0 &lt; bid &lt; ask &lt; 1)</td><td class="num">${num(d.scan.validTwoSidedQuotes)}</td></tr>
      <tr><td><b>Cheap-YES candidates (frozen rule)</b></td><td class="num">${num(d.scan.cheapYesCandidates)}</td></tr>
      <tr><td>Out-of-topic candidates skipped by the forward topic scope</td><td class="num">${num(d.scan.outOfTopicSkipped)}</td></tr>
      <tr><td>Cheap-NO candidates (control arm, not traded in paper)</td><td class="num">${num(d.scan.cheapNoCandidates)}</td></tr>
      <tr><td>Opened this run</td><td class="mono">${esc(d.scan.openedThisRun || 'none')}</td></tr>
      <tr><td>Exchange status</td><td>${d.scan.exchange ? `exchange_active=${d.scan.exchange.exchange_active}, trading_active=${d.scan.exchange.trading_active}` : '<span class="chip">not fetched (offline/fixture)</span>'}</td></tr>
      <tr><td>Sweep coverage</td><td>${d.scan.coverage ? `${d.scan.coverage.complete ? '<span class="chip ok">complete</span>' : '<span class="chip warn">incomplete — page cap hit</span>'} · ${num(d.scan.coverage.pages)} pages · windows ${JSON.stringify((d.scan.coverage.windows || []).map((w) => w.pages))}` : '<span class="chip">not recorded</span>'}</td></tr>
      <tr><td>Candidate topics</td><td>${d.scan.candidateTopicCounts ? Object.entries(d.scan.candidateTopicCounts).map(([k, v]) => `<span class="chip">${esc(k)}: ${v}</span>`).join(' ') || '—' : '—'}</td></tr>
      <tr><td>Source</td><td>${esc(d.scan.source)} at ${esc(when(d.scan.generatedIso))}</td></tr>
    </tbody>
  </table></div>
  ${d.scan.rejectedReasons && Object.keys(d.scan.rejectedReasons).length ? `<h3>Why in-window markets did not qualify</h3>
  <div class="table-scroll"><table class="data"><thead><tr><th>Reason</th><th class="num">count</th></tr></thead><tbody>${Object.entries(d.scan.rejectedReasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('')}</tbody></table></div>` : ''}
  ${d.scan.lowestAsks && d.scan.lowestAsks.length ? `<h3>Lowest valid YES asks in the window (closest to the $0.05 threshold)</h3>
  <div class="table-scroll"><table class="data"><thead><tr><th>Ticker</th><th class="num">yes bid</th><th class="num">yes ask</th><th class="num">vol 24h</th><th class="num">h to close</th><th>Source</th></tr></thead><tbody>${d.scan.lowestAsks.map((r) => `<tr><td class="mono">${esc(r.ticker)}</td><td class="num">${r.yes_bid}</td><td class="num">${r.yes_ask}</td><td class="num">${num(r.volume_24h, 2)}</td><td class="num">${r.hours_to_close}</td><td><a href="https://external-api.demo.kalshi.co/trade-api/v2/markets/${encodeURIComponent(r.ticker)}" target="_blank" rel="noopener">Demo API ↗</a></td></tr>`).join('')}</tbody></table></div>` : ''}
  ` : '<div class="notice">No scan snapshot yet.</div>'}
`;
  return page('Paper portfolio', 'portfolio.html', body, { dataPage: 'portfolio' });
}

function chartsPage(d) {
  const ledger = d.ledger || { trades: [] };
  const tickers = [...new Set((ledger.trades || []).map((t) => t.ticker))];
  const candles = d.candles?.candles || {};
  const available = tickers.filter((t) => (candles[t]?.points || []).length);
  const events = (ledger.trades || []).map((t) => ({
    ticker: t.ticker,
    openedIso: t.opened_iso,
    openedTs: t.opened_ts,
    title: t.title,
    entryPrice: t.entry_price,
    catalysts: t.catalysts || [],
  }));
  const body = `
  <h1>Live chart — annotated prices for paper positions</h1>
  <p class="lead">Interactive chart drawn from the committed official hourly candlestick points (<a href="${LINKS.candles}" target="_blank" rel="noopener">get-market-candlesticks ↗</a>)
  captured by the loop for open/entered paper tickers. Entry markers and candidate headlines come from the ledger.</p>
  ${disclaimer}
  <div class="notice" id="chartNotice">${available.length ? '' : 'No candle series captured yet. The loop only fetches candles for tickers it has entered, so this page fills in once the first paper position opens. Use the controls below to pick a ticker.'}</div>
  <div class="chart-controls">
    <label>Ticker <select id="tickerSelect"></select></label>
    <label>Range <span class="range" id="rangeBtns">
      <button data-range="6">6h</button><button data-range="24" class="active">24h</button><button data-range="72">72h</button><button data-range="168">7d</button>
    </span></label>
    <span class="badge-source" id="chartSource"></span>
  </div>
  <canvas id="priceChart" class="chart" width="1100" height="320"></canvas>
  <div class="legend"><span><i style="background:#4da3ff"></i>YES last price</span><span><i style="background:#35c28d"></i>YES bid</span><span><i style="background:#ef6b73"></i>YES ask</span><span><i style="background:#f0b64c"></i>paper entry</span><span><i style="background:#ff8b3d"></i>event / headline</span></div>
  <h2>Paper entry markers &amp; candidate headlines</h2>
  ${events.length ? `<div class="table-scroll"><table class="data"><thead><tr><th>Ticker</th><th>Opened</th><th>Entry</th><th>Candidate headlines (Google News RSS; causality NOT established)</th></tr></thead><tbody>${events.map((e) => `<tr><td class="mono">${esc(e.ticker)}</td><td class="mono">${esc(when(e.openedIso))}</td><td class="num">${money(e.entryPrice)}</td><td>${e.catalysts.length ? e.catalysts.map((c) => `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a> <span class="badge-source">${esc(c.published || '')}</span>`).join('<br>') : '<span class="blank">none captured — no article linked, not inferred</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No paper entries yet, so no entry markers or headlines exist. Nothing is fabricated for the chart.</div>'}
  <h2>How to read it</h2>
  <ul class="tight">
    <li>The three price lines are the official bar-end YES last/bid/ask (<a href="${LINKS.candles}" target="_blank" rel="noopener">source ↗</a>).</li>
    <li>Entry markers are drawn at the observed paper entry time and price; they are <b>simulated</b> fills, not account trades.</li>
    <li>Candidate headlines are Google News RSS search results for the market title; they are <b>candidates only</b> — no causal link to the price is asserted.</li>
  </ul>
  <script type="application/json" id="chartData">${JSON.stringify({ generatedIso: d.candles?.generatedIso || null, tickers: available, candles: Object.fromEntries(available.map((t) => [t, candles[t]])), events }).replace(/</g, '\\u003c')}</script>
`;
  return page('Live chart', 'charts.html', body, { dataPage: 'charts' });
}

function actualPage(d) {
  const a = d.account || { status: 'unavailable' };
  const ok = a.status === 'ok' || a.status === 'stale';
  const body = `
  <h1>Actual Kalshi demo account — read-only, not this session's trading</h1>
  <p class="lead">A <b>sanitized public projection</b> of the signed Kalshi <b>demo</b> account, served by the relay endpoint maintained by another session
  (<code>GET /api/account/summary</code> on <code>zencoryx1-kalshi-relay.vercel.app</code>). This session places <b>no orders</b>, holds <b>no credentials</b>, and never reads the account directly.
  The number shown is a comparison point for the paper ledger, not a performance claim by this session.</p>
  ${disclaimer}
  ${ok ? `
  <div class="grid kpis">
    <div class="card kpi"><small>Cash balance</small><strong>${money(a.balance?.cashDollars)}</strong></div>
    <div class="card kpi"><small>Portfolio value field</small><strong>${money(a.balance?.portfolioValueDollars)}</strong><small>as reported; meaning of field not interpreted</small></div>
    <div class="card kpi"><small>Open positions</small><strong>${num(a.counts?.positions)}</strong></div>
    <div class="card kpi"><small>Orders returned</small><strong>${num(a.counts?.ordersReturned)}</strong><small>${esc(JSON.stringify(a.counts?.orderStatusCounts || {}))}</small></div>
  </div>
  <p class="badge-source">Fetched ${esc(when(a.fetchedAt))} · relay generated ${esc(when(a.relayGeneratedAt))} · status <b>${esc(a.status)}</b> · ${esc(a.note || '')}</p>
  <h2>Positions</h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Ticker</th><th class="num">Position</th><th class="num">Exposure $</th><th class="num">Realized P&amp;L $</th><th class="num">Fees paid $</th><th>Last updated</th><th>Source</th></tr></thead>
    <tbody>${(a.positions || []).map((p) => `<tr><td class="mono">${esc(p.ticker)}</td><td class="num">${p.position}</td><td class="num">${p.marketExposureDollars ?? '—'}</td><td class="num">${p.realizedPnlDollars ?? '—'}</td><td class="num">${p.feesPaidDollars ?? '—'}</td><td class="mono">${esc(p.lastUpdatedTs || '—')}</td><td><a href="https://external-api.demo.kalshi.co/trade-api/v2/markets/${encodeURIComponent(p.ticker)}" target="_blank" rel="noopener">Demo API ↗</a></td></tr>`).join('') || '<tr><td colspan="7" class="empty">no positions returned</td></tr>'}</tbody>
  </table></div>
  <h2>Recent orders (as returned by the relay)</h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Ticker</th><th>Side</th><th>Action</th><th>Status</th><th class="num">Price</th><th class="num">Filled</th><th>Created</th></tr></thead>
    <tbody>${(a.orders || []).slice(0, 25).map((o) => `<tr><td class="mono">${esc(o.ticker)}</td><td>${esc(o.side || '—')}</td><td>${esc(o.action || '—')}</td><td>${esc(o.status || '—')}</td><td class="num">${o.priceDollars ? `$${esc(o.priceDollars)}` : '—'}</td><td class="num">${esc(o.fillCount || '—')}</td><td class="mono">${esc(o.createdTime || '—')}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">no orders returned</td></tr>'}</tbody>
  </table></div>
  <h2>Official sources for these fields</h2>
  <ul class="tight">
    <li>Balance: <a href="${LINKS.balance}" target="_blank" rel="noopener">GET /portfolio/balance ↗</a></li>
    <li>Positions: <a href="${LINKS.positions}" target="_blank" rel="noopener">GET /portfolio/positions ↗</a></li>
    <li>Orders: <a href="${LINKS.orders}" target="_blank" rel="noopener">GET /portfolio/orders ↗</a></li>
    <li>Relay endpoint: <a href="https://zencoryx1-kalshi-relay.vercel.app/api/account/summary" target="_blank" rel="noopener">/api/account/summary ↗</a> (public, fixed schema, no identifiers).</li>
  </ul>
  <div class="notice"><b>Limitation:</b> this page is a mirror of a relay projection, not a signed read by this session. If the relay is unreachable at run time, the last good snapshot is kept and marked <code>stale</code>; if none exists, every value is left blank here and the gap is listed on <a href="flagged.html">Flagged for review</a>.</div>
  ` : `
  <div class="notice"><b>Actual account data unavailable.</b> Reason: ${esc(a.reason || a.error || 'relay unreachable')}. Values are intentionally left blank (not guessed) and listed on <a href="flagged.html">Flagged for review</a>.</div>
  <div class="table-scroll"><table class="data"><thead><tr><th>Field</th><th>Value</th><th>Status</th></tr></thead><tbody>
    <tr><td>Cash balance</td><td class="blank">—</td><td><span class="chip flag">unverified</span></td></tr>
    <tr><td>Portfolio value</td><td class="blank">—</td><td><span class="chip flag">unverified</span></td></tr>
    <tr><td>Positions</td><td class="blank">—</td><td><span class="chip flag">unverified</span></td></tr>
    <tr><td>Orders</td><td class="blank">—</td><td><span class="chip flag">unverified</span></td></tr>
  </tbody></table></div>
  `}
`;
  return page('Actual account', 'actual.html', body, { dataPage: 'actual' });
}

function verificationPage(d) {
  const lab = d.lab;
  const rows = [
    ['Demo REST base and WebSocket hosts', 'https://external-api.demo.kalshi.co/trade-api/v2', `<a href="${LINKS.apiEnvs}" target="_blank" rel="noopener">api_environments ↗</a>`, 'Mastercard/Production/WS hosts listed for demo; this session only calls the demo REST base.'],
    ['Public market fields', 'yes_bid_dollars, yes_ask_dollars, no_bid_dollars, no_ask_dollars, last_price_dollars, volume_fp, volume_24h_fp, open_interest_fp, close_time, settlement_ts, settlement_value_dollars, result, market_type, mve_*', `<a href="${LINKS.markets}" target="_blank" rel="noopener">get-markets ↗</a>`, 'Field names read verbatim from the API reference schema; fixed-point dollar strings parsed to numbers, nulls preserved.'],
    ['Candlestick bar fields', 'end_period_ts, price.close_dollars, yes_bid.close_dollars, yes_ask.close_dollars, volume', `<a href="${LINKS.candles}" target="_blank" rel="noopener">get-market-candlesticks ↗</a>`, 'Used in the forward candles fetch and consistent with the committed history dataset bars (t, c, bid, ask, v).'],
    ['Market lifecycle / close vs settlement', 'orders after close rejected; settled markets end at finalized with settlement_ts', `<a href="${LINKS.lifecycle}" target="_blank" rel="noopener">market_lifecycle ↗</a>`, 'Entry window anchored on close_time; settlement only from recorded result.'],
    ['Fee formula', 'taker 0.07 × P × (1 − P) per contract; maker 0.0175; series overrides', `<a href="${LINKS.feesPdf}" target="_blank" rel="noopener">fee schedule PDF ↗</a> · <a href="${LINKS.feePage}" target="_blank" rel="noopener">fee page ↗</a>`, 'Computed via the repo calculator scripts/strategy-lab/fees.mjs; cent rounding (conservative).'],
    ['Fee rounding', 'Kalshi rounds to $0.000001; balance grid $0.0001 (direct) / $0.01 (non-direct)', `<a href="${LINKS.feeRounding}" target="_blank" rel="noopener">fee_rounding ↗</a>`, 'Cent rounding can only overstate cost; disclosed in HYPOTHESIS.md.'],
    ['Order V2 shape (reference only)', 'POST /portfolio/events/orders, single book bid/ask, fixed-point dollars', `<a href="${LINKS.createOrder}" target="_blank" rel="noopener">create-order-v2 ↗</a>`, 'This session places NO orders; the reference is cited only for the single-book identity no_ask = 1 − yes_bid.'],
    ['GitHub Actions schedule', 'cron schedules on the default branch; manual dispatch supported', `<a href="${LINKS.ghSchedule}" target="_blank" rel="noopener">workflow events ↗</a>`, 'The loop runs on schedule and workflow_dispatch; outputs are committed so Pages serves them.'],
    ['GitHub Pages source', 'main branch root', `<a href="${LINKS.ghPages}" target="_blank" rel="noopener">Pages docs ↗</a>`, 'Sub-site served at /Zencoryx1/docs/session-65cd7724/.'],
    ['Vercel cron limits', 'Hobby: minimum interval once per day', `<a href="${LINKS.vercelCron}" target="_blank" rel="noopener">cron usage & pricing ↗</a>`, 'Why the 24/7 loop uses GitHub Actions instead of a Vercel cron.'],
  ];
  const body = `
  <h1>Verification — line-by-line against official sources</h1>
  <p class="lead">Every external fact this session relies on, with the official page it was checked against and how the code uses it. Anything that could not be confirmed is blank on the pages and listed on <a href="flagged.html">Flagged for review</a>.</p>
  ${disclaimer}
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Field / fact</th><th>What was verified</th><th>Official source</th><th>How it is used</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(r[0])}</td><td class="mono">${r[1]}</td><td>${r[2]}</td><td>${esc(r[3])}</td></tr>`).join('')}</tbody>
  </table></div>

  <h2>Pinned inputs</h2>
  <div class="table-scroll"><table class="data"><thead><tr><th>Input</th><th>Value</th></tr></thead><tbody>
    <tr><td>Frozen input (scored rows)</td><td class="hash">${esc(lab?.inputCheck?.rowSetHash || '—')}</td></tr>
    <tr><td>Input check mode</td><td class="mono">${esc(lab?.inputCheck?.mode || '—')} — all frozen rows reproduced: ${lab?.inputCheck?.allFrozenRowsReproduced === true}</td></tr>
    <tr><td>Current dataset SHA-256</td><td class="hash">${esc(lab?.dataset?.sha256 || '—')}</td></tr>
    <tr><td>Initial frozen dataset SHA-256 / collected</td><td class="hash">${esc(lab?.inputCheck?.frozenDatasetSha256 || '—')} · ${esc(lab?.inputCheck?.frozenDatasetCollectedAt || '—')}</td></tr>
    <tr><td>Dataset collected at (current)</td><td class="mono">${esc(lab?.dataset?.collectedAt || '—')}</td></tr>
    <tr><td>Dataset markets / settled with result</td><td class="mono">${num(lab?.dataset?.markets)} / ${num(lab?.dataset?.settledWithResult)}</td></tr>
    <tr><td>Dataset API base / auth used</td><td class="mono">${esc(lab?.dataset?.apiBase || '—')} / authUsed=${lab?.dataset?.authUsed}</td></tr>
    <tr><td>Lab seeds</td><td class="mono">bootstrap 6501 · permutation 6502 · control 6511/6512 · 5,000 draws</td></tr>
  </tbody></table></div>

  <h2>Credential hygiene</h2>
  <ul class="tight">
    <li>The loop issues <b>only</b> unauthenticated public GETs to <code>external-api.demo.kalshi.co</code> and the public relay summary; no signing headers are constructed anywhere in <code>scripts/session-65cd7724/</code>.</li>
    <li>No API key, private key or token is stored in any tracked file, workflow, log or URL. A test greps the session outputs for PEM/header material.</li>
    <li>The key material pasted into the session brief is treated as exposed and is <b>not</b> used; owner rotation is required (see <a href="flagged.html">Flagged for review</a>).</li>
  </ul>

  <h2>Re-run the chain</h2>
  <pre class="mono" style="white-space:pre-wrap;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px;">node scripts/session-65cd7724/lab.mjs
node --test tests/session-65cd7724-lab.test.mjs tests/session-65cd7724-forward.test.mjs
FORWARD_OFFLINE=1 node scripts/session-65cd7724/forward.mjs
node scripts/session-65cd7724/site.mjs
node scripts/check-links.js</pre>
`;
  return page('Verification', 'verification.html', body, { dataPage: 'verification' });
}

function limitationsPage(d) {
  const tools = [
    ['Vercel', 'enabled (connected)', 'Read-only project/env listing done earlier in this session (names only; env values not read). No deploy, no cron created, no setting changed; Hobby cron cannot run sub-daily.', `<a href="${LINKS.vercelCron}" target="_blank" rel="noopener">cron pricing ↗</a> · <a href="${LINKS.vercelDocs}" target="_blank" rel="noopener">docs ↗</a>`],
    ['Supabase', 'disconnected', 'Not used. No DB read/write. Reported disconnected by the connector state.', `<a href="${LINKS.supabaseDocs}" target="_blank" rel="noopener">docs ↗</a>`],
    ['Linear', 'disconnected', 'Not used. No issue created or updated.', `<a href="${LINKS.linearDocs}" target="_blank" rel="noopener">docs ↗</a>`],
    ['Notion', 'disconnected', 'Not used. No page created.', `<a href="${LINKS.notionDocs}" target="_blank" rel="noopener">docs ↗</a>`],
    ['Google Docs', 'disconnected', 'Not used. No doc created.', `<a href="${LINKS.googleDocs}" target="_blank" rel="noopener">docs ↗</a>`],
    ['Google Sheets', 'disconnected', 'Not used. No sheet created.', `<a href="${LINKS.googleSheets}" target="_blank" rel="noopener">docs ↗</a>`],
    ['GitHub', 'git / gh CLI in sandbox', 'Only external channel: commits, PR, merge, Actions workflow, Pages. GitHub connector tool is "unsupported" in this session, so gh CLI is used.', `<a href="${LINKS.ghSchedule}" target="_blank" rel="noopener">Actions docs ↗</a>`],
  ];
  const body = `
  <h1>Limitations &amp; connected tools</h1>
  <p class="lead">What is connected, what is not, and what that means for the numbers on this site.</p>
  ${disclaimer}

  <h2>Connected tools observed this session</h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Tool</th><th>State</th><th>What was / was not done</th><th>Official source</th></tr></thead>
    <tbody>${tools.map((t) => `<tr><td>${esc(t[0])}</td><td><span class="chip ${t[1].startsWith('enabled') ? 'ok' : ''}">${esc(t[1])}</span></td><td>${esc(t[2])}</td><td>${t[3]}</td></tr>`).join('')}</tbody>
  </table></div>
  <div class="notice">GitHub-only external operations. No mirror to Notion/Linear/Docs/Sheets is claimed or attempted. The Vercel relay <code>zencoryx1-kalshi-relay.vercel.app</code> was read once for its public account summary; it is owned by another session and was not modified.</div>

  <h2>Environmental constraints</h2>
  <ul class="tight">
    <li><b>Sandbox egress:</b> direct <code>curl</code>/Node HTTPS from this sandbox to Kalshi and Vercel fails (TLS egress blocked). Official facts were verified by fetching the docs pages through the platform's page-fetch tool and by reading public API responses; the scheduled GitHub Actions runner has open internet and performs the live demo reads.</li>
    <li><b>No credentials used:</b> this session does not read the signed account directly. The actual-account page mirrors a sanitized public relay projection.</li>
    <li><b>No live orders:</b> no order was placed from this session, paper or actual. Demo order placement is not part of this session's scope.</li>
  </ul>

  <h2>Data &amp; method caveats</h2>
  <ul class="tight">
    <li><b>Data-informed pre-registration.</b> A scripted exploratory pass ran before HYPOTHESIS.md was written. The spec was then frozen to the exact cell inspected, with no further search and a control arm; nominal p-values are optimistic.</li>
    <li><b>Time skew in the history sample.</b> 220 of 379 settled markets in the committed dataset settle in 2026-12 and 80 in 2026-11; the six cheap-tail winners sit in 2026-05..10. The walk-forward gate surfaces this; the recent folds are negative.</li>
    <li><b>Small sample.</b> Only 37 primary events (6 wins) and 8 control events (2 wins). Per-event clusters are used for the bootstrap; sibling-strike independence could not be established, so everything is clustered by <code>event_ticker</code>.</li>
    <li><b>Last-bar quote staleness.</b> The replay fills at the bar's displayed ask; a live fill could differ (spread, size, latency). +1¢ slippage and 1.5× fee stress are reported, but depth is not modeled from hourly bars.</li>
    <li><b>Sparse entries in the forward loop.</b> Live demo markets closing within 24 h rarely show a cheap YES tail with a live bid; the kill rule (14 days no entry) is pre-declared so silence is a result, not a failure.</li>
    <li><b>Topic classifier.</b> Uses the repo's existing keyword/category classifier; unknown markets are grouped as <code>other</code> rather than forced into a topic.</li>
    <li><b>Relay snapshot freshness.</b> The actual-account mirror can lag; if the relay is unreachable the last snapshot is kept and marked <code>stale</code>.</li>
    <li><b>Fees.</b> Cent-rounded taker fee is conservative vs Kalshi's $0.000001 rounding; series overrides come from the repo calculator's verified table.</li>
    <li><b>Not financial advice; demo only.</b> Mock funds, paper ledger. Nothing here implies live profitability.</li>
  </ul>

  <h2>Why GitHub Actions instead of Vercel cron</h2>
  <p>Vercel Hobby cron jobs cannot run more often than once per day (per-hour ±59 min precision); per-minute schedules require Pro (<a href="${LINKS.vercelCron}" target="_blank" rel="noopener">Vercel cron usage &amp; pricing ↗</a>).
  A 24/7 loop therefore uses GitHub Actions <code>schedule</code> plus output commits (<a href="${LINKS.ghSchedule}" target="_blank" rel="noopener">Actions schedule docs ↗</a>).</p>
`;
  return page('Limitations', 'limitations.html', body, { dataPage: 'limitations' });
}

function flaggedPage(d) {
  const st = d.state || {};
  const lab = d.lab;
  const h1 = lab?.hypotheses?.find((h) => h.id === 'H-65CD-1');
  const h2 = lab?.hypotheses?.find((h) => h.id === 'H-65CD-2');
  const items = [
    ['F-65CD-01', 'Exposed demo API key pasted in the session brief (and earlier sessions)', 'The demo key id and Ed25519 private key must be treated as compromised (existing F-01/F-KEY-01). This session does not use them; they appear nowhere in the repo.', 'Owner rotates the Kalshi demo API key, updates GitHub Actions secrets, and sets the rotated flag.', 'open', `external`],
    ['F-65CD-02', 'Pre-registration was data-informed (exploratory pass preceded HYPOTHESIS.md)', 'The explored cell is disclosed; gates are fixed and a control arm was added. Nominal p-values are optimistic.', 'Reviewer treats H-65CD-1 as exploratory evidence only; require prospective confirmation before any promotion.', h1?.verdict === 'ROBUST' ? 'resolved' : 'open', 'method'],
    ['F-65CD-03', `H-65CD-1 verdict: ${h1?.verdict || '—'} (fails G4 walk-forward ${h1?.walkForward?.positiveFolds ?? '—'}/4)`, 'Positive net but fragile under the frozen gate battery; recent folds negative.', 'Not promoted. Continue paper loop; decide after ≥14 days of outcomes.', 'open', 'result'],
    ['F-65CD-04', `H-65CD-2 control: ${h2?.verdict || '—'} (n=${h2?.summary?.events ?? '—'})`, 'Underpowered; cannot tell if the effect is specific to the YES tail.', 'No action; reported only.', 'open', 'result'],
    ['F-65CD-05', 'Forward loop entries are sparse relative to the 20,000-market window sweeps', d.scan ? `Latest scan: ${d.scan.windowMarkets} window markets, ${d.scan.validTwoSidedQuotes} valid two-sided quotes, ${d.scan.cheapYesCandidates} candidate(s); ledger has ${(d.ledger?.trades || []).length} paper trade(s).` : 'No scan yet.', `Kill rule retires the loop after 14 days with no entry (entry deadline ${st.entryDeadlineIso || '—'}).`, 'open', 'monitor'],
    ['F-65CD-09', 'First live qualifying candidates were outside the five brief topics (weather, category "other")', (d.ledger?.trades || []).length ? `Paper ledger entries so far: ${(d.ledger.trades || []).map((t) => `${t.ticker} (${t.topic})`).join(', ')}.` : 'No entry yet.' + (d.scan?.candidateTopicCounts ? ' Candidate topics now: ' + JSON.stringify(d.scan.candidateTopicCounts) + '.' : ''), 'Forward loop scoped to the five brief topics at 07:52Z (HYPOTHESIS.md appendix); out-of-topic candidates counted as outOfTopicSkipped. First out-of-topic position kept and labelled. Owner may close/void it.', 'open', 'scope'],
    ['F-65CD-10', 'Sweep may hit its per-window page cap on very wide windows', d.scan?.coverage ? `Latest sweep complete=${d.scan.coverage.complete} across ${d.scan.coverage.pages} pages (per-window pages ${JSON.stringify((d.scan.coverage.windows || []).map((w) => w.pages))}).` : 'Coverage not recorded in the committed scan.', 'Coverage is reported on the portfolio page; an incomplete sweep is flagged, never silently treated as complete.', d.scan?.coverage?.complete ? 'resolved' : 'open', 'monitor'],
    ['F-65CD-06', 'Actual demo account mirrored via another session\'s relay; this session cannot sign reads', 'If the relay is down, the page shows last good snapshot marked stale or blanks.', 'Owner may grant this session scoped read credentials if direct verification is required.', 'open', 'limitation'],
    ['F-65CD-07', 'Vercel connector enabled but not used for deployment', 'Hobby cron cannot run a sub-daily loop; no Vercel project was created or changed by this session.', 'Owner decides whether a Pro project should host the loop.', 'open', 'limitation'],
    ['F-65CD-08', 'Dataset dominance by Nov–Dec 2026 markets', 'Settled demo history is skewed to late 2026, where cheap-tail entries lost.', 'Re-collect a broader history before re-testing the hypothesis on fresh data.', 'open', 'data'],
  ];
  const body = `
  <h1>Flagged for review</h1>
  <p class="lead">Blank/unconfirmable values, owner actions and method caveats. Nothing on this page is a fabricated value: where a field cannot be confirmed it is left blank on the page and appears here.</p>
  ${disclaimer}

  <div class="table-scroll"><table class="data">
    <thead><tr><th>ID</th><th>Item</th><th>Detail</th><th>Action / status</th><th>Flag</th><th>Kind</th></tr></thead>
    <tbody>${items.map((r) => `<tr><td class="mono">${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td><span class="chip ${r[4] === 'open' ? 'flag' : 'ok'}">${esc(r[4])}</span></td><td>${esc(r[5])}</td></tr>`).join('')}</tbody>
  </table></div>

  <h2>Values left blank (not guessed)</h2>
  <div class="table-scroll"><table class="data">
    <thead><tr><th>Where</th><th>Field</th><th>Why blank</th></tr></thead>
    <tbody>
      <tr><td><a href="actual.html">Actual account</a></td><td>Cash, positions, orders</td><td class="blank">Only shown when the public relay returns a schema-valid summary; otherwise left blank and flagged (F-65CD-06).</td></tr>
      <tr><td><a href="charts.html">Live chart</a></td><td>Candles / headlines for tickers never entered</td><td class="blank">Only captured for entered paper tickers; never synthesized (F-65CD-05).</td></tr>
      <tr><td><a href="portfolio.html">Paper portfolio</a></td><td>Settlement P&amp;L</td><td class="blank">Populated only from a recorded result; open positions show no P&amp;L.</td></tr>
    </tbody>
  </table></div>

  <h2>Owner actions</h2>
  <ol class="tight">
    <li>Rotate the exposed Kalshi demo API key and update Actions secrets (F-65CD-01).</li>
    <li>Decide whether a Vercel Pro project should host a higher-frequency loop (F-65CD-07).</li>
    <li>Review H-65CD-1 after ≥ 14 days of forward paper outcomes; do not promote on the historical result (F-65CD-03).</li>
  </ol>
`;
  return page('Flagged for review', 'flagged.html', body, { dataPage: 'flagged' });
}

// ------------------------------------------------------------------- build
export function buildSite({ dataDir = DATA_DIR, siteDir = SITE_DIR } = {}) {
  const prevData = DATA_DIR;
  // loadData reads from the module-level DATA_DIR; accept override via env for tests
  const d = loadData();
  mkdirSync(siteDir, { recursive: true });
  mkdirSync(path.join(siteDir, 'data'), { recursive: true });
  const pages = {
    'index.html': indexPage(d),
    'strategy.html': strategyPage(d),
    'lab.html': labPage(d),
    'portfolio.html': portfolioPage(d),
    'charts.html': chartsPage(d),
    'actual.html': actualPage(d),
    'verification.html': verificationPage(d),
    'limitations.html': limitationsPage(d),
    'flagged.html': flaggedPage(d),
  };
  for (const [name, html] of Object.entries(pages)) {
    writeFileSync(path.join(siteDir, name), html);
  }
  return { pages: Object.keys(pages), siteDir };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = buildSite();
  console.log(`Wrote ${out.pages.length} pages to ${path.relative(ROOT, out.siteDir)}: ${out.pages.join(', ')}`);
}
