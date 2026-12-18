#!/usr/bin/env node
// session 043a4aeb — deterministic site generator for docs/session-043a4aeb/**.
// Reads committed JSON only (no network, no Date.now()) so `--check` can prove
// the published pages match the data byte-for-byte. Every market row links to
// its official Kalshi event page + demo API URL; computed aggregates are
// labelled "derived" and point at the JSON they were computed from; anything
// unverifiable is rendered blank and listed in flagged.html.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(ROOT, 'docs', 'session-043a4aeb');
const DATA = join(ROOT, 'data', 'session-043a4aeb');

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const lab = readJson(join(DATA, 'lab-results.json'));
const ledger = readJson(join(DATA, 'paper-ledger.json'));
const perf = readJson(join(DATA, 'performance.json'));
const priorReportPath = join(ROOT, 'data', 'strategy-lab', 'report.json');
const prior = existsSync(priorReportPath) ? readJson(priorReportPath) : null;

// Verified live this session via fetch_page (2026-12-18T07:21:54Z). Aggregates
// only — row-level account detail was not persisted and is flagged F-043-07.
const RELAY = {
  asOf: '2026-12-18T07:21:54Z',
  summary: 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary',
  health: 'https://zencoryx1-kalshi-relay.vercel.app/api/health',
  demoExec: 'https://zencoryx1-kalshi-relay.vercel.app/api/demo-exec?action=health',
  cash: 4986.6701,
  portfolioValue: 7.07,
  positions: 5,
  executedOrders: 50,
  authConfigured: true,
  privateRoutesLocked: false,
  environment: 'demo',
};

const GITHUB = 'https://github.com/itchywonton558-del/Zencoryx1/blob/main';
const REPO_LAB = `${GITHUB}/data/session-043a4aeb/lab-results.json`;
const REPO_LEDGER = `${GITHUB}/data/session-043a4aeb/paper-ledger.json`;
const REPO_PERF = `${GITHUB}/data/session-043a4aeb/performance.json`;
const REPO_HYP = `${GITHUB}/scripts/session-043a4aeb/HYPOTHESIS.md`;
const REPO_CLAIM = `${GITHUB}/COORDINATION.md`;
const FEE_PDF = 'https://kalshi.com/docs/kalshi-fee-schedule.pdf';
const FEE_ROUND = 'https://docs.kalshi.com/getting_started/fee_rounding';
const GET_MARKETS = 'https://docs.kalshi.com/api-reference/market/get-markets';
const API_ENVS = 'https://docs.kalshi.com/getting_started/api_environments';
const ORDER_V2 = 'https://docs.kalshi.com/api-reference/orders/create-order-v2';

const PAGES = [
  ['index.html', 'Home'],
  ['executive-summary.html', 'Executive Summary'],
  ['analysis.html', 'Analysis'],
  ['portfolio.html', 'Portfolio'],
  ['flagged.html', 'Flagged for Review'],
  ['limitations.html', 'Limitations'],
  ['interactivity.html', 'Interactivity'],
  ['verification.html', 'Verification'],
];

const dataAsOf = ledger.generatedIso || new Date(lab.generatedAt || Date.now()).toISOString();

// ---------------------------------------------------------------- helpers
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const usd = (x, dp = 4) => (x < 0 ? '-$' : '$') + Math.abs(Number(x)).toFixed(dp);
const usd2 = (x) => usd(x, 2);
const pct = (x, dp = 1) => (x == null ? '—' : (Number(x) * 100).toFixed(dp) + '%');
const pv = (p) => (p == null ? '—' : Number(p).toFixed(6));
const vClass = (v) => String(v).toLowerCase().replace(/[^a-z]+/g, '-');
const verdictBadge = (v) => `<span class="verdict ${vClass(v)}">${esc(v)}</span>`;
const tag = (t, kind) => `<span class="tag ${kind || ''}">${esc(t)}</span>`;
const external = (url, label) =>
  `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
const repoLink = (path, label) => external(`${GITHUB}/${path}`, label);

function table(headers, rows, opts = {}) {
  const cls = ['sortable', opts.cls || ''].join(' ').trim();
  const idAttr = opts.id ? ` id="${opts.id}"` : '';
  const head = headers
    .map((h) => `<th${h.num ? ' class="num"' : ''}>${esc(h.label || h)}</th>`)
    .join('');
  const body = rows.length
    ? rows.map((r) => `<tr>${r.join('')}</tr>`).join('\n')
    : `<tr><td colspan="${headers.length}" class="muted">${esc(opts.empty || 'No rows.')}</td></tr>`;
  return `<div class="tablewrap"><table${idAttr} class="${cls}">
<thead><tr>${head}</tr></thead>
<tbody>
${body}
</tbody>
</table></div>`;
}

function shell(active, title, body) {
  const nav = PAGES.map(
    ([file, label]) =>
      `<a href="${file}"${file === active ? ' class="active" aria-current="page"' : ''}>${esc(label)}</a>`
  ).join('\n    ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Zencoryx1 Kalshi Demo</title>
<meta name="description" content="Session 043a4aeb: pre-registered Kalshi demo hypotheses, deterministic lab, 24/7 paper-trading loop. No strategy claimed profitable.">
<link rel="stylesheet" href="style.css">
<script defer src="app.js"></script>
</head>
<body>
<header class="site">
  <div class="brandrow">
    <span class="brand">Zencoryx1 · Kalshi Demo Research<small>session 043a4aeb</small></span>
    <span class="src">paper trading only — no orders placed</span>
  </div>
  <nav class="pages">
    ${nav}
  </nav>
</header>
<main class="wrap">
${body}
</main>
<footer class="site">
  Data as of <strong>${esc(dataAsOf)}</strong> · generated by <code>scripts/session-043a4aeb/build-site.mjs</code><br>
  Official sources: ${external(FEE_PDF, 'fee schedule PDF')} · ${external(FEE_ROUND, 'fee rounding')} · ${external(GET_MARKETS, 'get markets')} · ${external(API_ENVS, 'API environments')}<br>
  <a href="${GITHUB}/" target="_blank" rel="noopener">Repository</a> · <a href="verification.html">How every row was verified</a> · <a href="flagged.html">Flagged items</a>
</footer>
</body>
</html>
`;
}

// ---------------------------------------------------------------- index
function pageIndex() {
  const cards = lab.hypotheses
    .map(
      (h) => `<div class="card">
  <div class="k">${esc(h.id)}</div>
  <div class="v">${verdictBadge(h.verdict)}</div>
  <div class="s">n=${h.n} · mean ${usd(h.meanNet)} · total ${usd(h.totalNet)} · p=${pv(h.permutation.p)}</div>
</div>`
    )
    .join('\n');
  const loopCard = `<div class="card">
  <div class="k">24/7 paper loop</div>
  <div class="v">cycle ${ledger.cycle}</div>
  <div class="s">cash ${usd2(ledger.cash)} · open ${perf.openCount} · closed ${perf.closedCount} · mode ${esc(ledger.mode)}</div>
</div>`;
  const dir = table(
    ['Page', 'Contents'],
    PAGES.filter(([f]) => f !== 'index.html').map(([f, label]) => [
      `<a href="${f}">${esc(label)}</a>`,
      `<span class="muted">${esc(pageBlurb(f))}</span>`,
    ]),
    { empty: '' }
  );
  return `
<h1>Kalshi Demo — 24/7 Research &amp; Paper-Trading Desk</h1>
<p class="muted">Pre-registered hypotheses · deterministic offline lab · automated paper loop · line-by-line source verification.</p>
<div class="banner danger">
  <strong>No strategy is claimed profitable.</strong> None of the three pre-registered hypotheses reached the
  <code>ROBUST</code> gate. H-Z-1 is <strong>REJECTED</strong>, H-Z-2 is <strong>NOT SUPPORTED</strong>, H-Z-3 is
  <strong>INSUFFICIENT_SAMPLE</strong>. Everything below is research output, not investment advice, and the loop
  never places an order.
</div>
<div class="cards">
${cards}
${loopCard}
</div>
<h2>Site directory</h2>
${dir}
<h2>How this site is produced</h2>
<ul class="tight">
  <li>Pre-registration frozen <strong>before</strong> the first lab run: ${repoLink('scripts/session-043a4aeb/HYPOTHESIS.md', 'HYPOTHESIS.md')} (commit <code>b51a1cf</code>), first run commit <code>1321719</code>.</li>
  <li>Pages are generated from committed JSON by <code>build-site.mjs</code> — <code>--check</code> fails if the published pages drift from the data.</li>
  <li>CI (<code>session-043a4aeb.yml</code>) runs the lab determinism gate, 28 session tests and full <code>npm run check</code> every cycle.</li>
  <li>Every market row links to its official Kalshi event page and demo REST URL; unverifiable values are blank and listed under <a href="flagged.html">Flagged for Review</a>.</li>
</ul>`;
}

function pageBlurb(f) {
  return (
    {
      'executive-summary.html': 'Claim, protocol compliance, three verdicts with full statistics.',
      'analysis.html': 'Trade-level tables, robustness gates, comparison with prior sessions verdicts.',
      'portfolio.html': 'Forward paper ledger, escrow cash, category performance, decisions log, relay account snapshot.',
      'flagged.html': 'Every irregularity, deviation and blank field with status and source.',
      'limitations.html': 'Connected-tools status, egress and execution limits, manual-review steps.',
      'interactivity.html': 'Implemented enhancements and suggestions for future sessions.',
      'verification.html': 'Sources, determinism evidence, test suites, re-verification commands.',
    }[f] || ''
  );
}

// ------------------------------------------------------ executive summary
function pageExecutive() {
  const rows = lab.hypotheses.map((h) => [
    `<strong>${esc(h.id)}</strong>`,
    `<span class="muted">${esc(h.claim)}</span>`,
    String(h.n),
    `<span class="num">${usd(h.meanNet)}</span>`,
    `<span class="num">${usd(h.totalNet)}</span>`,
    `<span class="num">${pv(h.permutation.p)}</span>`,
    h.walkForward.pass ? tag('pass') : tag('fail'),
    h.loeo.pass ? tag('pass') : tag('fail'),
    `${h.concentration.hhi.toFixed(4)}${h.concentration.flag ? ' ' + tag('HHI>0.25') : ''}`,
    verdictBadge(h.verdict),
  ]);
  const guard = lab.guardExcluded || {};
  return `
<h1>Executive Summary</h1>
<div class="banner">
  <strong>Claim:</strong> re-test three pre-registered hypotheses on committed Kalshi demo snapshots with a frozen
  fee model and frozen statistical gates. Pre-registration: ${repoLink('scripts/session-043a4aeb/HYPOTHESIS.md', 'HYPOTHESIS.md')}
  frozen at commit <code>b51a1cf</code> — <em>before</em> the first lab run (<code>1321719</code>).
</div>
<h2>Verdicts (pre-registered ladder applied mechanically)</h2>
${table(
  ['ID', 'Claim', 'n', 'Mean net', 'Total net', 'Perm. p', 'Walk-fwd', 'LOEO', 'HHI', 'Verdict'],
  rows,
  { empty: '' }
)}
<p class="note">Ladder: n=0 → NOT TESTABLE · n&lt;10 → INSUFFICIENT_SAMPLE · mean≤0 → REJECTED · p≥0.05 → NOT SUPPORTED ·
n≥30 + gates → ROBUST else PROMISING_LOW_N. ROBUST requires n≥30, permutation p&lt;0.05, both walk-forward folds
positive, LOEO pass, HHI≤0.25 and slippage-tolerant means.</p>
<div class="banner danger"><strong>Executive finding (verbatim from ${repoLink('data/session-043a4aeb/lab-results.json', 'lab-results.json')}):</strong><br>${esc(lab.executiveFinding)}</div>
<h2>What was run</h2>
<ul class="tight">
  <li><strong>Environment:</strong> ${esc(lab.environment)} · offline=${lab.offline} · data: ${lab.dataSummary.markets} markets (${lab.dataSummary.marketsFinalized} finalized), ${lab.dataSummary.resolutions} resolutions, ${lab.dataSummary.alerts} alerts, ${lab.dataSummary.historyObservations} history observations across ${lab.dataSummary.historyTickers} tickers.</li>
  <li><strong>Fee model:</strong> <code>${esc(lab.feeModel.taker)}</code> — source ${external(lab.feeModel.source, 'fee schedule PDF')} · ${external(lab.feeModel.roundingSource, 'fee rounding')}.</li>
  <li><strong>Execution guard:</strong> entry price in [${lab.executionGuard.entryPriceRange[0]}, ${lab.executionGuard.entryPriceRange[1]}] — ${esc(lab.executionGuard.source)}.</li>
  <li><strong>Guard exclusions:</strong> H-Z-1 ${guard.hz1 ?? 0} rows, H-Z-2 ${guard.hz2 ?? 0}, H-Z-3 ${guard.hz3 ?? 0} (all excluded rows are listed in the <a href="flagged.html">flagged log</a>).</li>
  <li><strong>24/7 automation:</strong> <code>.github/workflows/session-043a4aeb.yml</code> runs a paper cycle every 30 minutes with lab-determinism, test and repo-check gates; entries settle with the official fee model as results arrive. Simulated only — issue #118 opt-in gates mean no session workflow can place an order.</li>
</ul>
<h2>What would change a verdict</h2>
<p class="muted">Nothing short of new data and a re-run under the same frozen rules: the ladder, seeds
(${lab.hypotheses[0].permutation.seed} permutation / ${lab.hypotheses[0].bootstrap.seed} bootstrap), thresholds and
universes are pre-registered and enforced by <code>lab.mjs --check</code>. A verdict may only move upward through
more sample size with all gates passing — never by editing thresholds after seeing results.</p>
<h2>Prior work (for context, not re-claimed here)</h2>
${priorTable()}
<p class="note">See also the ${external('../session-eed557b7/index.html', 'session eed557b7 site')} and the
${external('../kalshi-live/index.html', 'kalshi-live desk')} for earlier sessions' own pages.</p>`;
}

function priorTable() {
  if (!prior) {
    return `<p class="muted">Prior strategy-lab report not found — blank + flagged.</p>`;
  }
  const rows = prior.hypotheses.map((h, i) => {
    const hyp = h.hypothesis && typeof h.hypothesis === 'object' ? h.hypothesis : { claim: String(h.hypothesis || '') };
    const ref = hyp.id || `prior-${i + 1}`;
    const name = hyp.name || '';
    const claim = hyp.claim || '';
    const closed = Array.isArray(h.closed_trades) ? h.closed_trades.length : h.closed_trades ?? '—';
    return [
      `<strong>${esc(ref)}</strong>`,
      `<span class="muted">${esc(name)}${name && claim ? ' — ' : ''}${esc(String(claim).slice(0, 160))}${String(claim).length > 160 ? '…' : ''}</span>`,
      String(closed),
      esc(String(h.verdict)),
      external(`${GITHUB}/data/strategy-lab/report.json`, 'report.json'),
    ];
  });
  return table(['Ref', 'Hypothesis (prior session)', 'Closed', 'Verdict', 'Source'], rows, { empty: 'No prior report.' });
}

// -------------------------------------------------------------- analysis
function pageAnalysis() {
  const feeRows = [
    ['Taker fee (this lab)', `<code>${esc(lab.feeModel.taker)}</code>`, external(lab.feeModel.source, 'PDF'), external(lab.feeModel.roundingSource, 'doc')],
    ['Settlement fee', esc(lab.feeModel.settlementFee), external(lab.feeModel.source, 'PDF'), ''],
    ['Multipliers', esc(lab.feeModel.multiplierNote), external(lab.feeModel.source, 'PDF'), ''],
    ['Live reconciliation', '5 contracts @ $0.26 → model 0.06734 → ceil to $0.0001 grid = <strong>$0.0674</strong>, matching the observed demo fee (session fc965e31)', external(REPO_LAB, 'lab fee function'), ''],
  ];
  const hypSections = lab.hypotheses
    .map((h) => {
      const s = h.slippageSensitivity;
      const b = h.bootstrap;
      const guard = lab.guardExcluded || {};
      const guardN = h.id === 'H-Z-1' ? guard.hz1 : h.id === 'H-Z-2' ? guard.hz2 : guard.hz3;
      const tradeRows = h.trades.map((t) => [
        external(t.kalshiUrl, t.ticker),
        `<span class="muted">${esc(t.event)} · ${esc(t.topic)}</span>`,
        esc(t.side.toUpperCase()),
        `<span class="num">${t.entryPrice.toFixed(2)}</span>`,
        esc(t.result.toUpperCase()),
        `<span class="num">${t.fee.toFixed(4)}</span>`,
        `<span class="num ${t.net > 0 ? 'pos' : t.net < 0 ? 'neg' : ''}">${usd(t.net)}</span>`,
        `<span class="src">${external(t.apiUrl, 'demo API')} · ${esc(t.source)}</span>`,
      ]);
      const statsRows = [
        ['n (closed trades)', String(h.n), tag('derived'), external(REPO_LAB, 'lab-results.json')],
        ['Wins / win rate', `${h.wins} / ${pct(h.winRate)}`, tag('derived'), external(REPO_LAB, 'lab-results.json')],
        ['Mean entry price', h.meanEntryPrice.toFixed(4), tag('derived'), external(REPO_LAB, 'lab-results.json')],
        ['Mean net / total net', `${usd(h.meanNet)} / ${usd(h.totalNet)}`, tag('derived'), external(REPO_LAB, 'lab-results.json')],
        ['Permutation (sign-flip)', `p=${pv(h.permutation.p)} (${h.permutation.draws.toLocaleString()} draws, seed ${h.permutation.seed}, ${esc(h.permutation.alternative)})`, tag('derived'), `${repoLink('scripts/session-043a4aeb/HYPOTHESIS.md', 'pre-reg')} · ${external(REPO_LAB, 'output')}`],
        ['Bootstrap 95% CI', `[$${b.ci95.lo.toFixed(4)}, $${b.ci95.hi.toFixed(4)}] (${b.draws.toLocaleString()} draws, seed ${b.seed})`, tag('derived'), external(REPO_LAB, 'lab-results.json')],
        ['Walk-forward (2 folds)', `A n=${h.walkForward.foldA.n} mean ${usd(h.walkForward.foldA.mean)} · B n=${h.walkForward.foldB.n} mean ${usd(h.walkForward.foldB.mean)} → ${h.walkForward.pass ? 'pass' : 'fail'}`, tag('derived'), external(REPO_LAB, 'lab-results.json')],
        ['LOEO (leave-one-event-out)', `${h.loeo.events} events · min mean ${usd(h.loeo.minMean)} → ${h.loeo.pass ? 'pass' : 'fail'}`, tag('derived'), external(REPO_LAB, 'lab-results.json')],
        ['Concentration (HHI)', `${h.concentration.hhi.toFixed(4)} · top event ${esc(h.concentration.topEvent)} → ${h.concentration.flag ? 'FLAG >0.25' : 'ok'}`, tag('derived'), external(REPO_LAB, 'lab-results.json')],
        ['Slippage sensitivity', `0¢ → ${usd(s['slippage_0.00'])} · 1¢ → ${usd(s['slippage_0.01'])} · 2¢ → ${usd(s['slippage_0.02'])}`, tag('derived'), external(REPO_LAB, 'lab-results.json')],
        ['Primary slippage used', `${(h.primarySlippage * 100).toFixed(0)}¢`, tag('pre-registered'), repoLink('scripts/session-043a4aeb/HYPOTHESIS.md', 'HYPOTHESIS.md')],
        ['Guard exclusions', `${guardN ?? 0} rows (entry price outside [0.01, 0.99])`, tag('policy'), repoLink('scripts/session-043a4aeb/HYPOTHESIS.md', 'amendment')],
      ];
      return `
<h2 id="${esc(h.id)}">${esc(h.id)} — ${verdictBadge(h.verdict)}</h2>
<p><strong>Claim:</strong> <span class="muted">${esc(h.claim)}</span></p>
<p class="note"><strong>Universe:</strong> ${esc(h.universe)} · sources: ${h.sources.map((u) => external(u, new URL(u).hostname + new URL(u).pathname)).join(' · ')}</p>
<h3>Statistics ${tag('derived from committed trades')}</h3>
${table(['Metric', 'Value', 'Kind', 'Source'], statsRows, { empty: '' })}
<h3>Trade-level results (${h.trades.length} rows — every row linked to its official event)</h3>
${table(
  ['Ticker (official event)', 'Event · topic', 'Side', 'Entry', 'Result', 'Fee', 'Net', 'Source'],
  tradeRows,
  { empty: 'No trades.' }
)}
<p class="note">Entry ordering key: ${esc(h.trades[0]?.entryTimeNote || 'resolved time')}.</p>`;
    })
    .join('\n');

  const sens = table(
    ['Slippage assumption', ...lab.hypotheses.map((h) => h.id)],
    [
      ['0¢', ...lab.hypotheses.map((h) => `<span class="num ${h.slippageSensitivity['slippage_0.00'] > 0 ? 'pos' : 'neg'}">${usd(h.slippageSensitivity['slippage_0.00'])}</span>`)],
      ['1¢ (primary)', ...lab.hypotheses.map((h) => `<span class="num ${h.slippageSensitivity['slippage_0.01'] > 0 ? 'pos' : 'neg'}">${usd(h.slippageSensitivity['slippage_0.01'])}</span>`)],
      ['2¢', ...lab.hypotheses.map((h) => `<span class="num ${h.slippageSensitivity['slippage_0.02'] > 0 ? 'pos' : 'neg'}">${usd(h.slippageSensitivity['slippage_0.02'])}</span>`)],
    ],
    { empty: '' }
  );

  return `
<h1>Analysis</h1>
<p class="muted">Deterministic re-test of the three pre-registered hypotheses on committed demo snapshots.
Reproduce with <code>node scripts/session-043a4aeb/lab.mjs</code> — output must match ${external(REPO_LAB, 'lab-results.json')} byte-for-byte.</p>
<h2>Methodology</h2>
${table(['Component', 'Specification', 'Official source', 'Doc'], feeRows, { empty: '' })}
<ul class="tight">
  <li>Permutation: 10,000 sign-flip draws, seed <code>20261218</code>, alternative mean&gt;0. Bootstrap: 10,000 draws, seed <code>20261219</code>.</li>
  <li>Walk-forward: 2 chronological folds (both must be positive). LOEO: leave-one-event-out (min mean must stay &gt; −$0.001).</li>
  <li>Verdict ladder and ROBUST gate frozen in ${repoLink('scripts/session-043a4aeb/HYPOTHESIS.md', 'HYPOTHESIS.md')} before any result existed.</li>
</ul>
${hypSections}
<h2>Slippage sensitivity (mean net per trade)</h2>
${sens}
<h2>Robustness critique</h2>
<ul class="tight">
  <li><strong>H-Z-1 (REJECTED):</strong> mean net is negative at every slippage level, walk-forward and LOEO both fail, and the sign-flip p=0.9996 says the sample actively contradicts the claim. The three guard-excluded rows (last&gt;0.99) all settled YES, so the exclusion makes the rejection <em>more</em> conservative, not less — the rejection stands with or without them.</li>
  <li><strong>H-Z-2 (NOT SUPPORTED):</strong> mean is positive (+${usd(lab.hypotheses[1].meanNet)}) but p=${pv(lab.hypotheses[1].permutation.p)} ≥ 0.05 — underpowered, not evidence of edge. The catalyst/news confirmation required by the claim cannot be checked inside an offline snapshot loop, so every forward H-Z-2-F trade carries deviation flag F-043-02.</li>
  <li><strong>H-Z-3 (INSUFFICIENT_SAMPLE):</strong> n=3 &lt; 10 despite 100 qualifying event groups existing in history — the gap is per-event 24h-window and cap constraints, not a profit verdict. HHI=0.474 also trips the &gt;0.25 concentration flag; one event dominates.</li>
  <li><strong>Multiple comparisons:</strong> three hypotheses were pre-registered; no post-hoc hypotheses were added, and thresholds were never edited after seeing results (commit chain proves it — see <a href="verification.html">Verification</a>).</li>
  <li><strong>Costs:</strong> every net is after the official taker fee at 1¢ primary slippage; at 2¢ slippage no hypothesis improves.</li>
</ul>
<h2>Comparison with prior sessions (context only)</h2>
${priorTable()}
<p class="note">Prior verdicts belong to their own sessions and pre-registrations; this session neither re-runs nor overrules them. Cross-links: ${external('../session-eed557b7/verification.html', 'eed557b7 verification')} · ${external('../kalshi-live/strategy-lab.html', 'live desk strategy lab')}.</p>`;
}

// ------------------------------------------------------------- portfolio
function pagePortfolio() {
  const o = perf.overall;
  const summaryCards = `
<div class="cards">
  <div class="card"><div class="k">Paper cash</div><div class="v">${usd2(perf.cash)}</div><div class="s">start ${usd2(perf.startCash)} · escrow model</div></div>
  <div class="card"><div class="k">Open positions</div><div class="v">${perf.openCount}</div><div class="s">escrowed cost ${usd2(perf.openCost)}</div></div>
  <div class="card"><div class="k">Closed positions</div><div class="v">${perf.closedCount}</div><div class="s">${o.n ? `${o.wins} wins · ${pct(o.winRate)} · net ${usd(o.net)}` : 'no settlements yet'}</div></div>
  <div class="card"><div class="k">Cycle</div><div class="v">${ledger.cycle}</div><div class="s">mode ${esc(perf.mode)} · as of ${esc(perf.generatedIso)}</div></div>
</div>`;

  const catTable = (obj, label, keyName) => {
    const keys = Object.keys(obj || {}).sort();
    return table(
      [keyName, 'n', 'Wins', 'Win rate', 'Net', 'Fees'],
      keys.map((k) => {
        const r = obj[k];
        return [
          esc(k),
          String(r.n),
          String(r.wins),
          pct(r.winRate),
          `<span class="num ${r.net > 0 ? 'pos' : r.net < 0 ? 'neg' : ''}">${usd(r.net)}</span>`,
          `<span class="num">${usd(r.feesPaid ?? 0)}</span>`,
        ];
      }),
      { empty: `No closed trades yet — ${label} breakdown appears after the first settlement.` }
    );
  };

  const openRows = ledger.trades
    .filter((t) => t.status === 'open')
    .map((t) => [
      external(t.sourceUrls.kalshiEvent, t.ticker),
      esc(t.rule),
      esc(t.backtestVerdict),
      esc(t.assetClass),
      esc(t.direction),
      `<span class="num">${t.entryPrice.toFixed(2)}</span>`,
      `<span class="num">${t.fee.toFixed(4)}</span>`,
      esc(t.iso),
      `<span class="src">${esc(String(t.reason.text).slice(0, 160))}${String(t.reason.text).length > 160 ? '…' : ''}</span>`,
    ]);

  const closedRows = ledger.trades
    .filter((t) => t.status === 'closed')
    .map((t) => [
      external(t.sourceUrls.kalshiEvent, t.ticker),
      esc(t.rule),
      `<span class="num">${t.entryPrice.toFixed(2)}</span>`,
      esc(t.exit.result.toUpperCase()),
      `<span class="num">${t.exit.fee.toFixed(4)}</span>`,
      `<span class="num ${t.exit.net > 0 ? 'pos' : 'neg'}">${usd(t.exit.net)}</span>`,
      `<span class="src">${external(t.sourceUrls.kalshiEvent, 'event')}</span>`,
    ]);

  const decisionRows = ledger.decisions
    .slice(-60)
    .reverse()
    .map((d) => [
      esc(new Date(d.ts).toISOString().replace('T', ' ').slice(0, 19)),
      d.action === 'enter' ? tag('enter', 'enter') : tag('skip', 'skip'),
      esc(d.rule || '—'),
      d.ticker ? external(`https://kalshi.com/events/${encodeURIComponent(d.event || d.ticker.split('-')[0])}`, d.ticker) : '—',
      d.entryPrice != null ? `<span class="num">${Number(d.entryPrice).toFixed(2)}</span>` : '—',
      `<span class="src">${esc(d.reason || '')}${d.deviation ? ' · ' + esc(d.deviation) : ''}</span>`,
    ]);

  const hasActual = existsSync(join(DATA, 'actual-account.json'));
  const actualBlock = hasActual
    ? `<p class="muted">See <code>data/session-043a4aeb/actual-account.json</code> (live-mode relay snapshot).</p>`
    : `${table(
        ['Field', 'Verified value', 'Source', 'As of'],
        [
          ['Environment', esc(RELAY.environment), external(RELAY.health, 'relay /api/health'), esc(RELAY.asOf)],
          ['Cash', usd2(RELAY.cash), external(RELAY.summary, 'relay /api/account/summary'), esc(RELAY.asOf)],
          ['Portfolio value', usd2(RELAY.portfolioValue), external(RELAY.summary, 'relay /api/account/summary'), esc(RELAY.asOf)],
          ['Open positions', String(RELAY.positions), external(RELAY.summary, 'relay /api/account/summary'), esc(RELAY.asOf)],
          ['Executed orders', String(RELAY.executedOrders), external(RELAY.summary, 'relay /api/account/summary'), esc(RELAY.asOf)],
          ['Auth configured / private routes locked', `${RELAY.authConfigured} / ${RELAY.privateRoutesLocked}`, external(RELAY.health, 'relay /api/health'), esc(RELAY.asOf)],
          ['Position-level rows (ticker, size, price)', '', '', ''],
        ],
        { empty: '' }
      )}
      <p class="note">Position-level account rows are intentionally <strong>blank</strong> — they were not persisted
      to a file this session (flagged F-043-07). The aggregates above were fetched live from the public sanitized
      relay on ${esc(RELAY.asOf)} and are re-checkable at the linked URL. Entry-price feasibility caps for the loop:
      min 0.01 / max 0.99 / max notional $5 per order — ${external(RELAY.demoExec, 'relay demo-exec health')}.</p>`;

  return `
<h1>Portfolio — 24/7 Paper Loop</h1>
<p class="muted">Simulated trading only. The loop never signs a request and never places an order (issue #118
opt-in gates). Cash invariant: <code>cash = start + Σ closed nets − Σ open entry costs</code> — opening escrows
the entry price; settlement returns <code>(won ? 1 : 0) − fee</code>.</p>
${summaryCards}
<h2>Performance by hypothesis</h2>
${catTable(perf.byHypothesis, 'Hypothesis', 'Rule')}
<h2>Performance by topic (asset category)</h2>
${catTable(perf.byTopic, 'Topic', 'Topic')}
<h2>Performance by asset class</h2>
${catTable(perf.byAssetClass, 'Asset class', 'Asset class')}
<h2>Performance by direction</h2>
${catTable(perf.byDirection, 'Direction', 'Direction')}
<p class="note">All aggregates ${tag('derived')} from ${external(REPO_LEDGER, 'paper-ledger.json')} — recompute with <code>buildPerformance()</code> in <code>paper-run.mjs</code>.</p>
<h2>Open positions (${openRows.length})</h2>
${table(
  ['Ticker (official event)', 'Rule', 'Backtest verdict', 'Asset class', 'Direction', 'Entry', 'Fee', 'Opened (UTC)', 'Reasoning (first 160 chars)'],
  openRows,
  { empty: 'No open positions.' }
)}
<h2>Closed positions (${closedRows.length})</h2>
${table(
  ['Ticker', 'Rule', 'Entry', 'Result', 'Fee', 'Net', 'Source'],
  closedRows,
  {
    empty:
      'No settlements yet. Positions were opened against the committed snapshot; they settle automatically in later CI cycles once results appear in data/live (collector commits).',
  }
)}
<h2>Recent decisions (last ${Math.min(60, ledger.decisions.length)} of ${ledger.decisions.length})</h2>
<div class="toolbar">
  <label>Filter: <input type="search" data-filter-table="decisions" placeholder="ticker, rule, reason…"></label>
</div>
${table(['Time (UTC)', 'Action', 'Rule', 'Ticker', 'Price', 'Reasoning'], decisionRows, {
  id: 'decisions',
  empty: 'No decisions logged.',
})}
<p class="note">Every enter and skip is logged with structured reasoning; H-Z-2-F entries carry the F-043-02
catalyst deviation flag. Full log: ${external(REPO_LEDGER, 'paper-ledger.json')}.</p>
<h2>Actual demo account (read-only relay snapshot)</h2>
${actualBlock}`;
}

// --------------------------------------------------------------- flagged
function pageFlagged() {
  const rows = [
    ['F-01', tag('irregularity', 'irregularity'), 'Demo API credentials (key id + Ed25519 private key) were exposed in the session prompt. Treated as compromised: never written to tracked files, never used for authenticated calls from the sandbox.', 'OPEN — rotation advisory stands', external(REPO_CLAIM, 'COORDINATION.md claim section')],
    ['F-043-01', tag('finding', 'finding'), `H-Z-1 pre-registered hypothesis REJECTED (n=${lab.hypotheses[0].n}, mean ${usd(lab.hypotheses[0].meanNet)}, p=${pv(lab.hypotheses[0].permutation.p)}). Published as-is; no re-tuning.`, 'RECORDED', external(REPO_LAB, 'lab-results.json')],
    ['F-043-02', tag('irregularity', 'irregularity'), 'H-Z-2 requires a catalyst/news confirmation that cannot be verified inside an offline snapshot loop. Forward H-Z-2-F trades are executed with the deviation recorded on every trade and decision row.', 'OPEN — inherent loop limitation', repoLink('scripts/session-043a4aeb/HYPOTHESIS.md', 'HYPOTHESIS.md')],
    ['F-043-03', tag('finding', 'finding'), `H-Z-3 n=${lab.hypotheses[2].n} < 10 → INSUFFICIENT_SAMPLE (100 qualifying groups exist; window/cap constraints limit entries). Not a profit verdict.`, 'OPEN — needs more data', external(REPO_LAB, 'lab-results.json')],
    ['F-043-04', tag('irregularity', 'irregularity'), 'Account numbers come from a third-party public relay projection of the demo account (sanitized), not an official Kalshi statement. Aggregates re-verified live 2026-12-18T07:21:54Z.', 'OPEN — use official statements for anything material', external(RELAY.summary, 'relay source')],
    ['F-043-05', tag('irregularity', 'irregularity'), 'Fee-schedule PDF summary table (1-contract column) shows whole-cent round-ups (e.g. $0.02 at P=$0.50) while the formula + fee_rounding doc + live-observed $0.0674 reconcile to the $0.0001 grid. The lab uses the formula (empirically verified).', 'OPEN — manual review of PDF table vs formula suggested', `${external(FEE_PDF, 'PDF')} · ${external(FEE_ROUND, 'rounding doc')}`],
    ['F-043-06', tag('finding', 'finding'), `Execution guard excluded ${lab.guardExcluded.hz1} H-Z-1 rows with last > 0.99 (0.995 / 0.997 / 0.999). All three settled YES, so the exclusion is conservative for the rejection. Recorded as post-run amendment (restriction only — no threshold, gate or seed changed).`, 'RECORDED', repoLink('scripts/session-043a4aeb/HYPOTHESIS.md', 'amendment')],
    ['F-043-07', tag('irregularity', 'irregularity'), 'Position-level rows of the actual demo account were not persisted this session; only relay aggregates are published (blank row on the Portfolio page).', 'OPEN — live-mode paper-run writes actual-account.json on first live cycle', external(REPO_CLAIM, 'claim Z-3/Z-5')],
    ['F-043-08', tag('policy', 'policy'), 'Blank cells anywhere on this site mean: no official source verified the value. Nothing is inferred. Every blank is listed here.', 'POLICY — standing', repoLink('scripts/session-043a4aeb/HYPOTHESIS.md', 'verification rule')],
    ['prior', tag('finding', 'finding'), 'Earlier sessions maintain their own flagged logs (credentials, data gaps, execution findings).', 'SEE THEIR PAGES', `${external('../kalshi-live/flagged.html', 'kalshi-live flagged')} · ${external('../session-eed557b7/flagged.html', 'eed557b7 flagged')}`],
  ];
  return `
<h1>Flagged for Review</h1>
<p class="muted">Irregularities, deviations and blanks discovered during line-by-line verification. Flagged items do
not block publication, but each one carries a status and a manual-review action.</p>
${table(['ID', 'Type', 'Description', 'Status', 'Source / action'], rows, { empty: 'No flags.' })}
<h2>Manual review checklist</h2>
<ul class="tight">
  <li>F-01: rotate the exposed demo credentials in the Kalshi dashboard and re-issue keys (owner action).</li>
  <li>F-043-05: reconcile the PDF summary table against the formula with a Kalshi support answer before quoting table values.</li>
  <li>F-043-07: confirm position-level rows on the first live-mode cycle (<code>data/session-043a4aeb/actual-account.json</code>).</li>
  <li>F-043-02: if catalyst data becomes available (news feed connector), re-test H-Z-2 with the confirmation step included.</li>
</ul>`;
}

// ----------------------------------------------------------- limitations
function pageLimitations() {
  const tools = [
    ['github', 'unsupported (CLI instead)', 'GitHub connector is not offered; all git/gh operations run through the sandbox CLI with configured auth.', 'Verify PRs/merges via the repository Actions tab and COORDINATION.md records.', external(REPO_CLAIM, 'COORDINATION.md')],
    ['vercel', 'connected (read-only)', 'Deployment-status checks for the relay/site projects (read-only inspection).', 'Confirm production URL and latest deployment in the Vercel dashboard after merge.', '—'],
    ['supabase', 'not connected', 'No database reads/writes verified; migrations and functions in supabase/ are untouched by this session.', 'Review supabase/ migrations manually if database state matters.', '—'],
    ['linear', 'not connected', 'No issue-tracker sync; task state lives only in COORDINATION.md.', 'Cross-check task claims against GitHub issues manually.', '—'],
    ['notion', 'not connected', 'No document sync; nothing in this session was written to or read from Notion.', 'If a Notion mirror exists, treat it as unverified.', '—'],
    ['google_docs / google_sheets', 'not connected', 'No spreadsheets or docs verified; all tables here derive from committed JSON.', 'Ask the owner for any sheet-based source and re-verify rows manually.', '—'],
  ];
  const limits = [
    ['Execution', 'Paper/simulated only. Issue #118 / F-B3-3 requires deliberate opt-in (dispatch input + repository variables + rotated keys) before any workflow may submit a demo order. This session added no order path.', external('../kalshi-live/index.html', 'prior execution gates')],
    ['Network egress', 'The sandbox blocks *.kalshi.co from shell commands; live REST probes were performed through the page-fetch tool, and CI runs fully offline against committed snapshots.', external(API_ENVS, 'official environments')],
    ['Data freshness', 'Settlements depend on the collector committing newer data/live snapshots; between collector commits the loop re-evaluates the same snapshot (material-change gate skips quiet cycles).', external(GET_MARKETS, 'markets API doc')],
    ['WebSocket', 'Not used: demo WS egress is blocked in the sandbox and no session workflow subscribes to ticks. Swing detection uses REST snapshot mids.', external(API_ENVS, 'environments')],
    ['Account data', 'Read-only public relay projection (see F-043-04); no credentials are used by this session anywhere.', external(RELAY.summary, 'relay')],
    ['Scope', 'Stocks / perps / futures / commodities are covered only insofar as the committed snapshot contains those Kalshi series (KXWTI commodity, KXBTCY crypto, equity-index-linked series). No broker outside Kalshi is tracked.', external(GET_MARKETS, 'series list')],
    ['Statistical power', 'All three verdicts rest on n=27 / 13 / 3 — small samples. Nothing here generalizes beyond the recorded snapshot.', external(REPO_LAB, 'lab-results.json')],
  ];
  return `
<h1>Connected-Tools Limitations &amp; Manual Review</h1>
<p class="muted">What each connector can and cannot verify for this project, and what a human must check by hand.</p>
<h2>Connected tools</h2>
${table(['Tool', 'Status', 'Impact on verification', 'Manual review step', 'Link'], tools.map((t) => [esc(t[0]), esc(t[1]), esc(t[2]), esc(t[3]), t[4]]), { empty: '' })}
<h2>Standing limitations</h2>
${table(['Area', 'Limitation', 'Reference'], limits.map((l) => [esc(l[0]), esc(l[1]), l[2]]), { empty: '' })}
<h2>What is verified anyway</h2>
<ul class="tight">
  <li>Every market row on this site links to an official Kalshi event page and demo REST URL — see <a href="verification.html">Verification</a>.</li>
  <li>Fee math is reconciled against the live-observed demo fee ($0.0674 on 5 @ $0.26) and tested in CI.</li>
  <li>Determinism: the lab output is commit-locked (<code>b51a1cf</code> → <code>1321719</code>) and re-checked every cycle.</li>
</ul>`;
}

// --------------------------------------------------------- interactivity
function pageInteractivity() {
  const rows = [
    ['Sortable tables', tag('live', 'enter'), 'Click any column header on Analysis/Portfolio tables (vanilla JS, no dependencies).', 'shipped in app.js'],
    ['Text filter on decisions', tag('live', 'enter'), 'Search box above the decisions log filters rows client-side.', 'shipped in app.js'],
    ['External-link safety', tag('live', 'enter'), 'Off-site links open in a new tab with rel=noopener.', 'shipped in app.js'],
    ['No-JS fallback', tag('live', 'enter'), 'All content is static HTML; interactivity is progressive enhancement only.', 'build-site.mjs'],
    ['Equity curve chart', tag('suggested'), 'Plot cumulative closed net + open escrow over cycles from paper-ledger.json.', 'needs a chart lib or inline SVG; data already committed'],
    ['CSV export', tag('suggested'), 'One-click download of trades/decisions tables.', 'client-side blob; trivial'],
    ['Live relay auto-refresh', tag('suggested'), 'Periodic read-only fetch of /api/account/summary to refresh the Portfolio snapshot.', 'CORS or a CI step; relay is public'],
    ['Settlement notifications', tag('suggested'), 'Announce new closed trades (GitHub issue comment or Pages badge).', 'workflow step; no secrets needed'],
    ['Per-event drill-down pages', tag('suggested'), 'Group trades by event_ticker with leg-level breakdown for H-Z-3 events.', 'generator addition'],
    ['HHI concentration monitor', tag('suggested'), 'Warn when rolling HHI crosses 0.25 on the forward ledger.', 'pure function on committed data'],
    ['Catalyst data connector', tag('suggested'), 'Would remove deviation flag F-043-02 by letting H-Z-2 check news sources.', 'requires a news connector (none connected)'],
  ];
  return `
<h1>Interactivity Suggestions</h1>
<p class="muted">What the site does today and what future sessions could add. Suggestions are scoped so they need no
secrets and cannot place orders.</p>
${table(['Feature', 'Status', 'Description', 'Notes'], rows.map((r) => [esc(r[0]), r[1], esc(r[2]), `<span class="muted">${esc(r[3])}</span>`]), { empty: '' })}
<h2>Design rules for additions</h2>
<ul class="tight">
  <li>Static-first: pages must stay readable with JavaScript disabled (CI link checks only see static HTML).</li>
  <li>Data flows one way: <code>data/session-043a4aeb/*.json</code> → <code>build-site.mjs</code> → pages. Never hand-edit generated tables.</li>
  <li>Every new row source must be an official URL or be blank + flagged.</li>
  <li>No feature may submit an order or require credentials (issue #118).</li>
</ul>`;
}

// ---------------------------------------------------------- verification
function pageVerification() {
  const sourceRows = [
    [API_ENVS, 'Demo REST bases (external-api.demo.kalshi.co recommended), demo WS URL, credentials not shared with production', '2026-12-18'],
    ['https://docs.kalshi.com/getting_started/quick_start_market_data', 'Market-data endpoints need no auth at the external-api base; cached short time', '2026-12-18'],
    [FEE_ROUND, 'Six-decimal fees, direct members aligned to $0.0001, fee accumulator per order', '2026-12-18'],
    [FEE_PDF, 'Taker formula round_up(M·0.07·C·P·(1−P)), maker 0.0175, no settlement fee, multipliers KXBTCY/KXCITRINI=0 (eff. 2026-07-07)', '2026-12-18'],
    ['https://external-api.demo.kalshi.co/trade-api/v2/exchange/status', 'exchange_active=true, trading_active=true (live probe)', '2026-12-18'],
    [GET_MARKETS, 'GET /markets fields used by the tables; status filter values', '2026-12-18'],
    [ORDER_V2, 'POST /portfolio/events/orders, side bid/ask, fixed-point strings, 201≠resting (check remaining_count)', '2026-12-18'],
    [RELAY.summary, 'Sanitized demo-account aggregates: cash, portfolio value, position count, executed orders', '2026-12-18T07:21:54Z'],
    [RELAY.health, 'authConfigured=true, privateRoutesLocked=false, environment=demo', '2026-12-18T07:21:54Z'],
    [RELAY.demoExec, 'Entry caps: minPrice 0.01, maxPrice 0.99, max orders/count/notional per call', '2026-12-18T07:21:54Z'],
    ['https://docs.github.com/en/pages/...', 'Pages publishing sources (branch or Actions); workflow GITHUB_TOKEN commits do not retrigger Pages', '2026-12-18'],
  ];
  const testRows = [
    ['lab fee exactness', 'takerFee vs exact rationals incl. 0.06734→0.0674 ceiling', 'tests/session-043a4aeb-lab.test.mjs'],
    ['determinism', 'lab --check byte-for-byte + in-process rerun equals committed verdicts', 'tests/session-043a4aeb-lab.test.mjs'],
    ['no lookahead', 'every lab trade uses a final recorded result from data/live', 'tests/session-043a4aeb-lab.test.mjs'],
    ['verdict ladder', 'ladder re-derived from n/mean/p/gates matches published verdicts', 'tests/session-043a4aeb-lab.test.mjs'],
    ['pre-reg order', 'HYPOTHESIS.md first commit precedes lab-results.json (full clone)', 'tests/session-043a4aeb-lab.test.mjs'],
    ['signal caps & idempotency', 'per-rule/per-cycle caps, re-entry blocks, deterministic fixtures', 'tests/session-043a4aeb-paper.test.mjs'],
    ['settlement math', 'win/loss net = payout − entry − official fee', 'tests/session-043a4aeb-paper.test.mjs'],
    ['cash invariant', 'escrow recompute passes paper-run --check on the committed ledger', 'tests/session-043a4aeb-paper.test.mjs'],
    ['reasoning completeness', 'every ledger trade has reasoning, category, direction, official source', 'tests/session-043a4aeb-paper.test.mjs'],
    ['site freshness', 'build-site --check: published pages byte-match committed JSON', 'scripts/session-043a4aeb/build-site.mjs --check'],
  ];
  return `
<h1>Verification</h1>
<div class="banner ok">
  <strong>Row policy:</strong> every table row either links to an official source (kalshi.com event page,
  external-api.demo.kalshi.co REST URL, docs.kalshi.com, or the read-only relay) or is intentionally blank and
  listed in <a href="flagged.html">Flagged for Review</a>. Nothing is inferred. Aggregates computed by the lab are
  tagged <em>derived</em> and link to the exact JSON they come from — reproducible with the commands below.
</div>
<h2>Official sources used</h2>
${table(['URL', 'What it verified', 'Fetched'], sourceRows.map((r) => [external(r[0], r[0].replace(/^https?:\/\//, '').slice(0, 60) + (r[0].length > 67 ? '…' : '')), esc(r[1]), esc(r[2])]), { empty: '' })}
<h2>Determinism evidence</h2>
<ul class="tight">
  <li><code>b51a1cf</code> — HYPOTHESIS.md frozen <strong>before</strong> any lab output existed in git.</li>
  <li><code>1321719</code> — first lab run (verdicts as published today).</li>
  <li><code>709ac6b</code> — fee-ceiling fix (0.06734→0.0674) with exact-rational re-verification; verdicts unchanged.</li>
  <li>CI gate: <code>node scripts/session-043a4aeb/lab.mjs --check</code> must pass before every paper cycle.</li>
</ul>
<h2>Test suites</h2>
${table(['Area', 'What it proves', 'File'], testRows.map((r) => [esc(r[0]), esc(r[1]), `<code>${esc(r[2])}</code>`]), { empty: '' })}
<p class="note">All of the above run inside <code>npm run check</code> (wired as
<code>check:session-043a4aeb</code>) on every push and every CI cycle.</p>
<h2>Re-verify yourself</h2>
<details open>
<pre><code>node scripts/session-043a4aeb/lab.mjs --check        # frozen lab output
node scripts/session-043a4aeb/paper-run.mjs --check  # ledger invariants
node --test tests/session-043a4aeb-lab.test.mjs tests/session-043a4aeb-paper.test.mjs
node scripts/session-043a4aeb/build-site.mjs --check  # pages match data
npm run check                                         # full repo gates</code></pre>
</details>
<h2>Fee reconciliation (worked example)</h2>
<ul class="tight">
  <li>Formula: <code>ceil_to_0.0001(ceil_6dp(M · 0.07 · C · P · (1 − P)))</code> with C=1 per contract.</li>
  <li>5 contracts @ P=$0.26 → 0.07·5·0.26·0.74 = 0.06734 → ceil to the $0.0001 grid = <strong>$0.0674</strong> — exactly the fee observed on the demo account (reconciled by session fc965e31).</li>
  <li>P=$0.50 → 0.0175 (PDF summary table shows $0.02 — flagged F-043-05; formula + live observation govern).</li>
  <li>KXBTCY / KXCITRINI multipliers M=0 → fee $0.00 (official PDF).</li>
</ul>`;
}

// ---------------------------------------------------------------- main
function buildAll() {
  const pages = {
    'index.html': shell('index.html', 'Home', pageIndex()),
    'executive-summary.html': shell('executive-summary.html', 'Executive Summary', pageExecutive()),
    'analysis.html': shell('analysis.html', 'Analysis', pageAnalysis()),
    'portfolio.html': shell('portfolio.html', 'Portfolio', pagePortfolio()),
    'flagged.html': shell('flagged.html', 'Flagged for Review', pageFlagged()),
    'limitations.html': shell('limitations.html', 'Limitations', pageLimitations()),
    'interactivity.html': shell('interactivity.html', 'Interactivity', pageInteractivity()),
    'verification.html': shell('verification.html', 'Verification', pageVerification()),
  };
  const files = new Map();
  for (const [name, html] of Object.entries(pages)) files.set(name, html);
  // data copies (single source of truth stays in data/session-043a4aeb/)
  for (const name of ['lab-results.json', 'paper-ledger.json', 'performance.json']) {
    files.set(join('data', name), readFileSync(join(DATA, name), 'utf8'));
  }
  if (existsSync(join(DATA, 'actual-account.json'))) {
    files.set(join('data', 'actual-account.json'), readFileSync(join(DATA, 'actual-account.json'), 'utf8'));
  }
  return files;
}

function main() {
  const check = process.argv.includes('--check');
  const files = buildAll();
  const problems = [];
  for (const [rel, content] of files) {
    const path = join(OUT, rel);
    if (check) {
      if (!existsSync(path)) problems.push(`missing: docs/session-043a4aeb/${rel}`);
      else if (readFileSync(path, 'utf8') !== content) problems.push(`stale: docs/session-043a4aeb/${rel}`);
    } else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
  }
  if (check) {
    if (problems.length) {
      for (const p of problems) console.error(`build-site --check FAIL: ${p}`);
      console.error('Run: node scripts/session-043a4aeb/build-site.mjs (then commit the regenerated pages).');
      process.exit(1);
    }
    console.log(`build-site --check OK (${files.size} files match committed data)`);
    return;
  }
  console.log(`build-site: wrote ${files.size} files to docs/session-043a4aeb/`);
}

main();
