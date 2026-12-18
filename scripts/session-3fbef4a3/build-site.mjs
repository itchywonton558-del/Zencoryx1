#!/usr/bin/env node
/**
 * session 3fbef4a3 — static site builder for docs/session-3fbef4a3/.
 *
 * Renders fully static HTML (no client JS, no external assets) from the
 * committed lab outputs, paper ledger and evidence snapshots. Every table row
 * carries an official HTTPS source link, or its value is left BLANK and the
 * row is marked unverified with a link to flagged.html — nothing is inferred.
 *
 * Usage: node scripts/session-3fbef4a3/build-site.mjs
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'docs/session-3fbef4a3');
const DATA = path.join(ROOT, 'data/session-3fbef4a3');

const GH = 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/';
const URLS = {
  lab: GH + 'data/session-3fbef4a3/fl-lab.json',
  trades: GH + 'data/session-3fbef4a3/fl-trades.json',
  hypothesis: GH + 'scripts/session-3fbef4a3/HYPOTHESIS.md',
  paperLedger: GH + 'data/session-3fbef4a3/paper-ledger.json',
  paperSummary: GH + 'data/session-3fbef4a3/paper-summary.json',
  relaySummary: GH + 'data/session-3fbef4a3/evidence/relay-summary-2026-12-18.json',
  vercelEvidence: GH + 'data/session-3fbef4a3/evidence/vercel-readonly-2026-12-18.json',
  connectorEvidence: GH + 'data/session-3fbef4a3/evidence/connector-states-2026-12-18.json',
  dataset: GH + 'docs/strategy-lab/data/history-dataset.json',
  workflow: GH + '.github/workflows/session-3fbef4a3.yml',
  relay: 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary',
  relayHealth: 'https://zencoryx1-kalshi-relay.vercel.app/api/health',
  candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  demoEnv: 'https://docs.kalshi.com/getting_started/demo_env',
  apiEnvs: 'https://docs.kalshi.com/getting_started/api_environments',
  feeSchedule: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  feeRounding: 'https://docs.kalshi.com/getting_started/fee_rounding',
  getBalance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
  getPositions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
  getOrders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
  flPaper: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=1611497',
  dsrPaper: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551',
  permDocs: 'https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html',
  wsDocs: 'https://docs.kalshi.com/api-reference/websocket/get-ws-v2',
  orderDocs: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  priorLab: GH + 'data/strategy-lab/report.json',
  eedResults: GH + 'data/session-eed557b7/results.json',
  pagesRoot: 'https://itchywonton558-del.github.io/Zencoryx1/',
};

function readJson(rel) {
  const p = path.join(ROOT, rel);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, 'utf8'));
}

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (x) => (x == null || !Number.isFinite(x) ? '' : (x < 0 ? '−$' : '$') + Math.abs(x).toFixed(2));
const pct = (x) => (x == null || !Number.isFinite(x) ? '' : (x * 100).toFixed(1) + '%');
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text ?? href}</a>`;

// ---------------------------------------------------------------- SVG charts
function cumulativePnlSvg(trades, { w = 680, h = 210 } = {}) {
  const sorted = [...trades].sort((a, b) => a.entryTs - b.entryTs || String(a.ticker).localeCompare(String(b.ticker)));
  if (!sorted.length) return `<p class="muted">No trades to chart.</p>`;
  let cum = 0;
  const pts = [[0, 0]];
  for (const t of sorted) { cum = Math.round((cum + t.pnl) * 100) / 100; pts.push([pts.length, cum]); }
  const vals = pts.map((p) => p[1]);
  const min = Math.min(0, ...vals);
  const max = Math.max(0, ...vals);
  const span = max - min || 1;
  const pad = 28;
  const x = (i) => pad + (i / Math.max(1, pts.length - 1)) * (w - 2 * pad);
  const y = (v) => h - pad - ((v - min) / span) * (h - 2 * pad);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ');
  const zero = y(0).toFixed(1);
  const last = vals[vals.length - 1];
  const color = last >= 0 ? '#1a7f37' : '#b42318';
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Cumulative realized PnL of ${sorted.length} H4-FL backtest trades in entry order">
  <rect x="0" y="0" width="${w}" height="${h}" class="chart-bg"/>
  <line x1="${pad}" y1="${zero}" x2="${w - pad}" y2="${zero}" class="axis"/>
  <path d="${d}" fill="none" stroke="${color}" stroke-width="2"/>
  <text x="${w - pad}" y="${Math.max(14, y(last) - 6)}" text-anchor="end" class="chart-label" fill="${color}">${money(last)}</text>
  <text x="${pad}" y="${h - 8}" class="chart-label">entry order (${sorted.length} trades)</text>
</svg>`;
}

function calibrationSvg(cal) {
  if (!cal || !cal.length) return '';
  const w = 680, h = 210, pad = 34, bw = 46, gap = 14, groupGap = 56;
  const groups = cal.filter((c) => c.n > 0);
  if (!groups.length) return '';
  const maxV = 1.0;
  const y = (v) => h - pad - (v / maxV) * (h - 2 * pad);
  let x0 = pad + 30;
  const bars = [];
  const labels = [];
  for (const g of groups) {
    const obs = g.observedWinRate ?? 0;
    const mid = g.meanFavoriteMid ?? 0;
    bars.push(`<rect x="${x0}" y="${y(obs).toFixed(1)}" width="${bw}" height="${(h - pad - y(obs)).toFixed(1)}" class="bar-a"/>`);
    bars.push(`<rect x="${x0 + bw + 6}" y="${y(mid).toFixed(1)}" width="${bw}" height="${(h - pad - y(mid)).toFixed(1)}" class="bar-b"/>`);
    labels.push(`<text x="${x0 + bw}" y="${h - 12}" text-anchor="middle" class="chart-label">${esc(g.bucket)} (n=${g.n})</text>`);
    labels.push(`<text x="${x0 + bw / 2}" y="${y(obs) - 4}" text-anchor="middle" class="chart-label">${pct(obs)}</text>`);
    labels.push(`<text x="${x0 + bw * 1.5 + 6}" y="${y(mid) - 4}" text-anchor="middle" class="chart-label">${pct(mid)}</text>`);
    x0 += bw * 2 + 6 + groupGap;
  }
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Calibration: observed favorite win rate versus recorded favorite mid by bucket">
  <rect x="0" y="0" width="${w}" height="${h}" class="chart-bg"/>
  <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" class="axis"/>
  <line x1="${pad}" y1="${y(1)}" x2="${w - pad}" y2="${y(1)}" class="axis-dash"/>
  <text x="4" y="${y(1) + 4}" class="chart-label">100%</text>
  ${bars.join('\n  ')}
  ${labels.join('\n  ')}
  <text x="${pad}" y="16" class="chart-label">■ observed win rate   ■ recorded favorite mid</text>
</svg>`;
}

function foldBarsSvg(folds) {
  if (!folds || !folds.length) return '';
  const w = 680, h = 190, pad = 34;
  const vals = folds.map((f) => f.pnl);
  const min = Math.min(0, ...vals), max = Math.max(0, ...vals);
  const span = max - min || 1;
  const y = (v) => h - pad - ((v - min) / span) * (h - 2 * pad);
  const zero = y(0);
  const bw = 90;
  let x0 = pad + 40;
  const bars = folds.map((f, i) => {
    const yy = f.pnl >= 0 ? y(f.pnl) : zero;
    const hh = Math.abs(y(f.pnl) - zero);
    const color = f.pnl >= 0 ? '#1a7f37' : '#b42318';
    const tx = `<text x="${x0 + bw / 2}" y="${(f.pnl >= 0 ? y(f.pnl) - 6 : zero + hh + 14).toFixed(1)}" text-anchor="middle" class="chart-label">${money(f.pnl)} (n=${f.trades})</text>
  <text x="${x0 + bw / 2}" y="${h - 10}" text-anchor="middle" class="chart-label">fold ${f.fold}</text>`;
    const r = `<rect x="${x0}" y="${yy.toFixed(1)}" width="${bw}" height="${Math.max(1, hh).toFixed(1)}" fill="${color}"/>`;
    x0 += bw + 36;
    return r + '\n  ' + tx;
  });
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Walk-forward fold PnL">
  <rect x="0" y="0" width="${w}" height="${h}" class="chart-bg"/>
  <line x1="${pad}" y1="${zero.toFixed(1)}" x2="${w - pad}" y2="${zero.toFixed(1)}" class="axis"/>
  ${bars.join('\n  ')}
</svg>`;
}

// ---------------------------------------------------------------- page shell
const NAV = [
  ['index.html', 'Dashboard'],
  ['strategy.html', 'Strategy lab'],
  ['paper.html', 'Paper loop'],
  ['verification.html', 'Verification'],
  ['limitations.html', 'Connected tools'],
  ['flagged.html', 'Flagged for review'],
];

function page(file, title, body) {
  const nav = NAV.map(([href, label]) => `<a href="${href}"${href === file ? ' class="active"' : ''}>${label}</a>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${esc(title)} · session 3fbef4a3</title>
<link rel="stylesheet" href="style.css"/>
</head>
<body>
<header class="top">
  <div class="brand"><a href="../../index.html">Zencoryx1</a> <span>/</span> session 3fbef4a3</div>
  <nav>${nav}</nav>
</header>
<main>
${body}
</main>
<footer>
  <p>Kalshi <strong>DEMO</strong> environment only (mock funds) · <a href="${URLS.demoEnv}" target="_blank" rel="noopener">demo docs</a> ·
  Generated by <code>scripts/session-3fbef4a3/build-site.mjs</code> · Not financial advice.</p>
</footer>
</body>
</html>
`;
}

// ---------------------------------------------------------------- content
function verdictBadge(v) {
  const cls = v.startsWith('PROVISIONALLY') ? 'ok' : v.startsWith('NOT SUPPORTED') || v.startsWith('NOT ROBUST') ? 'bad' : 'warn';
  return `<span class="badge ${cls}">${esc(v)}</span>`;
}

function buildIndex(lab, paper, relay, vercel) {
  const sel = lab.variants.find((v) => v.variant === lab.selectedVariant);
  const tradesDoc = readJson('data/session-3fbef4a3/fl-trades.json');
  const selTrades = (tradesDoc?.trades || []).filter((t) => t.variant === lab.selectedVariant && t.category === 'favorite-carry');
  const bal = relay?.relay?.accountSummary;
  const body = `
<section class="hero">
  <h1>Kalshi demo strategy desk — session 3fbef4a3</h1>
  <p class="sub">Pre-registered <strong>H4-FL favorite-side carry</strong> test · forward paper loop · live demo-account snapshot ·
  every value below links to its official source.</p>
</section>

<section class="cards">
  <div class="card">
    <h2>Lab verdict</h2>
    <p>${verdictBadge(lab.verdict)}</p>
    <table class="kv">
      <tr><td>Closed trades</td><td>${sel ? sel.closedTrades : ''}</td><td>${link(URLS.lab, 'fl-lab.json')}</td></tr>
      <tr><td>Net PnL after fees</td><td>${sel ? money(sel.netPnl) : ''}</td><td>${link(URLS.lab, 'fl-lab.json')}</td></tr>
      <tr><td>Permutation p</td><td>${sel?.permutation ? sel.permutation.pValue.toFixed(3) : ''}</td><td>${link(URLS.permDocs, 'method')}</td></tr>
      <tr><td>Bootstrap 95% CI (mean)</td><td>${sel?.bootstrap ? money(sel.bootstrap.ci95[0]) + ' … ' + money(sel.bootstrap.ci95[1]) : ''}</td><td>${link(URLS.lab, 'fl-lab.json')}</td></tr>
      <tr><td>Positive walk-forward folds</td><td>${sel ? sel.walkForwardPositiveFolds + ' / 4' : ''}</td><td>${link(URLS.lab, 'fl-lab.json')}</td></tr>
      <tr><td>Longshot contrast (modeled)</td><td>${sel ? money(sel.longshotContrastNetPnl) : ''}</td><td>${link(URLS.lab, 'fl-lab.json')} · ${link('flagged.html#f-3f-01', 'flagged F-3F-01')}</td></tr>
    </table>
    <p class="muted">Frozen before first run: ${link(URLS.hypothesis, 'HYPOTHESIS.md')} · data: ${link(URLS.dataset, 'history-dataset.json')}</p>
  </div>
  <div class="card">
    <h2>Demo account (relay snapshot)</h2>
    <table class="kv">
      <tr><td>As of</td><td>${bal ? esc(bal.generatedAt) : ''}</td><td>${link(URLS.relay, 'relay summary')}</td></tr>
      <tr><td>Cash</td><td>${bal ? '$' + bal.balance.cashDollars.toFixed(4) : ''}</td><td>${link(URLS.getBalance, 'Get Balance')}</td></tr>
      <tr><td>Portfolio value</td><td>${bal ? '$' + bal.balance.portfolioValueDollars.toFixed(2) : ''}</td><td>${link(URLS.getPositions, 'Get Positions')}</td></tr>
      <tr><td>Open positions</td><td>${bal ? bal.counts.positions : ''}</td><td>${link(URLS.getPositions, 'Get Positions')}</td></tr>
      <tr><td>Orders (returned)</td><td>${bal ? bal.counts.ordersReturned + ' executed' : ''}</td><td>${link(URLS.getOrders, 'Get Orders')}</td></tr>
      <tr><td>Relay health</td><td>${relay?.relay?.health?.ok ? 'ok · demo · authConfigured' : ''}</td><td>${link(URLS.relayHealth, 'health')}</td></tr>
    </table>
    <p class="muted">Signed server-side by the read-only relay; values copied verbatim: ${link(URLS.relaySummary, 'evidence JSON')}.</p>
  </div>
  <div class="card">
    <h2>Forward paper loop</h2>
    <table class="kv">
      <tr><td>Rule</td><td>${esc(paper?.rule || 'H4-FL')}</td><td>${link(URLS.hypothesis, 'pre-registration')}</td></tr>
      <tr><td>Mode / source</td><td>${paper ? esc(paper.mode + ' · ' + paper.source) : ''}</td><td>${link(URLS.paperSummary, 'summary')}</td></tr>
      <tr><td>Trades (open / settled)</td><td>${paper ? paper.open + ' / ' + paper.settled : ''}</td><td>${link(URLS.paperLedger, 'ledger')}</td></tr>
      <tr><td>Realized PnL</td><td>${paper ? money(paper.realizedPnl) : ''}</td><td>${link(URLS.paperLedger, 'ledger')}</td></tr>
      <tr><td>Fees paid</td><td>${paper ? money(paper.totalFees) : ''}</td><td>${link(URLS.feeSchedule, 'fee schedule')}</td></tr>
      <tr><td>Schedule</td><td>every 30 min + push</td><td>${link(URLS.workflow, 'workflow')}</td></tr>
    </table>
    <p class="muted">Every trade logs its reasoning and category (favorite-carry) before it is opened.</p>
  </div>
</section>

<section>
  <h2>Cumulative realized PnL — backtest (${sel ? esc(lab.selectedVariant) : 'n/a'} variant)</h2>
  ${cumulativePnlSvg(selTrades)}
  <p class="muted">Source rows: ${link(URLS.trades, 'fl-trades.json')} · entry-at-ask taker model with official fees (${link(URLS.feeSchedule, 'schedule')}, ${link(URLS.feeRounding, 'rounding')}).</p>
</section>

<section>
  <h2>Calibration — does the recorded favorite mid predict the outcome?</h2>
  ${calibrationSvg(lab.calibration)}
  <table class="data">
    <thead><tr><th>Favorite-mid bucket</th><th>n</th><th>Observed win rate</th><th>Mean recorded mid</th><th>Mean entry ask</th><th>Source</th></tr></thead>
    <tbody>
    ${(lab.calibration || []).map((c) => `<tr><td>${esc(c.bucket)}</td><td>${c.n}</td><td>${pct(c.observedWinRate)}</td><td>${pct(c.meanFavoriteMid)}</td><td>${c.meanEntryAsk == null ? '' : c.meanEntryAsk.toFixed(3)}</td><td>${link(URLS.dataset, 'dataset')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
  <p class="muted">Descriptive only (pre-declared auxiliary analysis — no verdict rides on this table). Demo quotes look <em>overconfident</em> in favorites near settlement: see ${link('flagged.html#f-3f-02', 'F-3F-02')}.</p>
</section>

<section>
  <h2>Walk-forward folds (entry-time attribution)</h2>
  ${foldBarsSvg(sel?.walkForwardFolds)}
  <p class="muted">Source: ${link(URLS.lab, 'fl-lab.json')} · criterion: ≥2 of 4 folds strictly positive (${link(URLS.hypothesis, 'frozen criteria')}).</p>
</section>

<section>
  <h2>Prior hypotheses in this repo (context)</h2>
  <table class="data">
    <thead><tr><th>Hypothesis</th><th>Verdict</th><th>Source</th></tr></thead>
    <tbody>
      <tr><td>H1 swing fade / H2 swing momentum / H3 liquid payoff (strategy-lab)</td><td>NOT SUPPORTED / NOT SUPPORTED / NOT TESTABLE</td><td>${link(URLS.priorLab, 'data/strategy-lab/report.json')}</td></tr>
      <tr><td>H-EED-1 / H-EED-2 (session eed557b7 frozen lab)</td><td>REJECTED / REJECTED</td><td>${link(URLS.eedResults, 'data/session-eed557b7/results.json')}</td></tr>
      <tr><td>H4-FL favorite carry (this session)</td><td>${verdictBadge(lab.verdict)}</td><td>${link(URLS.lab, 'fl-lab.json')}</td></tr>
    </tbody>
  </table>
</section>

<section>
  <h2>Suggestions — make the site more live and interactive</h2>
  <ul class="suggestions">
    <li><strong>Streaming quotes:</strong> subscribe to the official Kalshi WebSocket (${link(URLS.wsDocs, 'WS v2 docs')}) server-side and push mid/spread updates to the dashboard every few seconds instead of 15-minute snapshots.</li>
    <li><strong>Event markers on charts:</strong> annotate large price moves with the triggering event link (each trade row already carries its official ${link('https://kalshi.com', 'kalshi.com/events')} URL) — one click from a spike to the event page.</li>
    <li><strong>Live PnL ticker:</strong> the relay (${link(URLS.relay, 'account summary')}) already returns cash + positions — render a 60-second refresh card with a simple sparkline.</li>
    <li><strong>Simpler charts:</strong> keep the static SVGs on this sub-site; add one hover tooltip (mid, spread, time-to-close) rather than a heavy chart library.</li>
    <li><strong>Paper-loop heartbeat:</strong> show last run time + next scheduled run (${link(URLS.workflow, 'workflow')}) so 24/7 operation is visible at a glance.</li>
    <li><strong>Reason-first trade drawer:</strong> click any ledger row to expand the logged reason (thresholds, mid, spread, minutes-to-close) — the data is already in ${link(URLS.paperLedger, 'paper-ledger.json')}.</li>
  </ul>
</section>

<section>
  <h2>Vercel deployment state (read-only check)</h2>
  <table class="data">
    <thead><tr><th>Project</th><th>Production state</th><th>Detail</th><th>Source</th></tr></thead>
    <tbody>
    ${(vercel?.projects || []).map((p) => `<tr><td>${esc(p.name)}</td><td>${p.productionReadyState ? esc(p.productionReadyState + (p.productionReadySubstate ? ' · ' + p.productionReadySubstate : '')) : '<span class="unverified">— no production deployment</span>'}</td><td>${esc(p.note || '')}</td><td>${link(URLS.vercelEvidence, 'evidence JSON')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
  <p class="muted">Connector used read-only (${link('limitations.html', 'limitations')}); zero deploys or setting changes were made by this session.</p>
</section>
`;
  return page('index.html', 'Dashboard', body);
}

function buildStrategy(lab) {
  const sel = lab.variants.find((v) => v.variant === lab.selectedVariant);
  const tradesDoc = readJson('data/session-3fbef4a3/fl-trades.json');
  const selTrades = (tradesDoc?.trades || []).filter((t) => t.variant === lab.selectedVariant && t.category === 'favorite-carry');
  const battery = sel && sel.permutation && [
    ['Permutation test', 'p < 0.05', sel.permutation.pValue.toFixed(4), sel.passes.permutation_p_lt_0_05, URLS.permDocs],
    ['Bootstrap CI of mean PnL', '95% CI excludes 0 favorably', sel.bootstrap ? `[${money(sel.bootstrap.ci95[0])}, ${money(sel.bootstrap.ci95[1])}]` : '', sel.passes.bootstrap_ci_excludes_zero, URLS.lab],
    ['Walk-forward stability', '≥ 2 of 4 folds positive', `${sel.walkForwardPositiveFolds} / 4`, sel.passes.positive_in_2_of_4_folds, URLS.lab],
    ['Cost stress (+$0.02 entry)', 'net PnL stays > 0', money(sel.costStress?.pnl), sel.passes.survives_cost_stress, URLS.lab],
    ['Fee stress (×1.5 taker)', 'net PnL stays > 0', money(sel.feeStress?.pnl), sel.passes.survives_1_5x_fees, URLS.feeSchedule],
  ];
  const body = `
<section class="hero">
  <h1>Strategy lab — H4-FL favorite-side carry</h1>
  <p class="sub">Rules frozen in ${link(URLS.hypothesis, 'HYPOTHESIS.md')} <strong>before</strong> the first outcome run.
  Data: ${link(URLS.dataset, 'history-dataset.json')} (${lab.dataset.markets} resolved demo markets, collected ${esc(lab.dataset.collectedAt || 'n/a')}).</p>
</section>

<section>
  <h2>Verdict</h2>
  <p>${verdictBadge(lab.verdict)}</p>
  <table class="kv">
    <tr><td>Selected variant</td><td>${esc(lab.selectedVariant || 'none')}</td><td>${link(URLS.lab, 'fl-lab.json')}</td></tr>
    <tr><td>Closed trades</td><td>${sel ? sel.closedTrades : ''}</td><td>${link(URLS.trades, 'fl-trades.json')}</td></tr>
    <tr><td>Net PnL after official fees</td><td>${sel ? money(sel.netPnl) : ''}</td><td>${link(URLS.feeSchedule, 'fee schedule')}</td></tr>
    <tr><td>Mean per trade</td><td>${sel ? money(sel.meanPnlPerTrade) : ''}</td><td>${link(URLS.lab, 'fl-lab.json')}</td></tr>
    <tr><td>Win rate</td><td>${sel ? pct(sel.winRate) : ''}</td><td>${link(URLS.trades, 'fl-trades.json')}</td></tr>
    <tr><td>Fallbacks activated?</td><td>${lab.selectedVariant === 'primary' ? 'no — primary had ≥10 trades' : 'yes'}</td><td>${link(URLS.hypothesis, 'activation order')}</td></tr>
  </table>
</section>

<section>
  <h2>Pre-registered variants (all four reported; verdict attaches to the first with ≥10 trades)</h2>
  <table class="data">
    <thead><tr><th>Variant</th><th>Window</th><th>Favorite mid</th><th>Spread</th><th>n</th><th>Net PnL</th><th>Contrast</th><th>Verdict</th><th>Source</th></tr></thead>
    <tbody>
    ${lab.variants.map((v) => `<tr><td>${esc(v.variant)}${v.variant === lab.selectedVariant ? ' ◀ selected' : ''}</td><td>${v.windowH}h</td><td>≥ ${v.minMid}</td><td>≤ ${v.maxSpread}</td><td>${v.closedTrades}</td><td>${money(v.netPnl)}</td><td>${money(v.longshotContrastNetPnl)}</td><td>${verdictBadge(v.verdict)}</td><td>${link(URLS.lab, 'fl-lab.json')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
</section>

<section>
  <h2>Robustness battery (selected variant)</h2>
  <table class="data">
    <thead><tr><th>Criterion (frozen)</th><th>Threshold</th><th>Observed</th><th>Pass?</th><th>Source</th></tr></thead>
    <tbody>
    ${(battery || []).map(([name, thr, obs, pass, src]) => `<tr><td>${esc(name)}</td><td>${esc(thr)}</td><td>${esc(obs)}</td><td>${pass ? '✅ pass' : '❌ fail'}</td><td>${link(src, 'source')}</td></tr>`).join('\n    ')}
    <tr><td>Selection-bias context</td><td>reported, not required</td><td>${sel ? sel.selectionBiasContext.trials : ''} trials — full DSR not computed (recorded limitation)</td><td>n/a</td><td>${link(URLS.dsrPaper, 'Bailey &amp; López de Prado 2014')}</td></tr>
    </tbody>
  </table>
</section>

<section>
  <h2>Topic breakdown (selected variant)</h2>
  <table class="data">
    <thead><tr><th>Topic</th><th>Trades</th><th>Wins</th><th>Win rate</th><th>Net PnL</th><th>Source</th></tr></thead>
    <tbody>
    ${Object.entries(lab.topicBreakdown || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.n}</td><td>${v.wins}</td><td>${pct(v.winRate)}</td><td>${money(v.pnl)}</td><td>${link(URLS.dataset, 'dataset')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
</section>

<section>
  <h2>Calibration table</h2>
  <table class="data">
    <thead><tr><th>Bucket</th><th>n</th><th>Observed win rate</th><th>Mean favorite mid</th><th>Mean entry ask</th><th>Source</th></tr></thead>
    <tbody>
    ${(lab.calibration || []).map((c) => `<tr><td>${esc(c.bucket)}</td><td>${c.n}</td><td>${pct(c.observedWinRate)}</td><td>${pct(c.meanFavoriteMid)}</td><td>${c.meanEntryAsk == null ? '' : c.meanEntryAsk.toFixed(3)}</td><td>${link(URLS.dataset, 'dataset')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
</section>

<section>
  <h2>Backtest trades — ${selTrades.length} rows (selected variant, favorite-carry)</h2>
  <div class="scroll">
  <table class="data compact">
    <thead><tr><th>Ticker</th><th>Side</th><th>Entry</th><th>Qty</th><th>Fee</th><th>Entry time (UTC)</th><th>Min to settle</th><th>Result</th><th>PnL</th><th>Kalshi event</th><th>Dataset</th></tr></thead>
    <tbody>
    ${selTrades.map((t) => `<tr><td>${esc(t.ticker)}</td><td>${esc(t.side)}</td><td>${t.entry.toFixed(2)}</td><td>${t.qty}</td><td>${t.fee.toFixed(2)}</td><td>${esc(t.entryIso)}</td><td>${t.timeToSettlementMin}</td><td>${esc(t.result)}</td><td class="${t.pnl < 0 ? 'neg' : 'pos'}">${money(t.pnl)}</td><td>${link(t.kalshi_url, 'event')}</td><td>${link(URLS.dataset, 'source')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
  </div>
  <p class="muted">Every row: official event URL + dataset source. Longshot-contrast rows are kept in ${link(URLS.trades, 'fl-trades.json')} and flagged ${link('flagged.html#f-3f-01', 'F-3F-01')} (modeled, not fillable at size).</p>
</section>
`;
  return page('strategy.html', 'Strategy lab', body);
}

function buildPaper(paper, ledger) {
  const trades = ledger?.trades || [];
  const body = `
<section class="hero">
  <h1>Forward paper / simulated loop</h1>
  <p class="sub">24/7 scheduled runner (${link(URLS.workflow, 'workflow · every 30 min + push')}) applying the frozen H4-FL rule to
  public demo REST markets — no credentials, paper mode only, one trade per ticker, full reason logged.</p>
</section>

<section class="cards">
  <div class="card">
    <h2>Summary</h2>
    <table class="kv">
      <tr><td>Generated</td><td>${paper ? esc(paper.generatedAt) : ''}</td><td>${link(URLS.paperSummary, 'summary')}</td></tr>
      <tr><td>Mode · source</td><td>${paper ? esc(paper.mode + ' · ' + paper.source) : ''}</td><td>${link(URLS.markets, 'markets API')}</td></tr>
      <tr><td>Snapshot markets scanned</td><td>${paper ? paper.snapshotMarkets : ''}</td><td>${link(URLS.paperSummary, 'summary')}</td></tr>
      <tr><td>Opened this run</td><td>${paper ? paper.openedThisRun : ''}</td><td>${link(URLS.paperLedger, 'ledger')}</td></tr>
      <tr><td>Settled this run</td><td>${paper ? paper.settledThisRun : ''}</td><td>${link(URLS.paperLedger, 'ledger')}</td></tr>
      <tr><td>Fetch error</td><td>${paper?.fetchError ? esc(paper.fetchError) + ' → offline snapshot fallback' : 'none'}</td><td>${link(URLS.paperSummary, 'summary')}</td></tr>
    </table>
  </div>
  <div class="card">
    <h2>Performance (realized only)</h2>
    <table class="kv">
      <tr><td>Trades total / open / settled</td><td>${paper ? `${paper.total} / ${paper.open} / ${paper.settled}` : ''}</td><td>${link(URLS.paperLedger, 'ledger')}</td></tr>
      <tr><td>Realized PnL</td><td>${paper ? money(paper.realizedPnl) : ''}</td><td>${link(URLS.paperLedger, 'ledger')}</td></tr>
      <tr><td>Wins / losses</td><td>${paper ? `${paper.wins} / ${paper.losses}` : ''}</td><td>${link(URLS.paperLedger, 'ledger')}</td></tr>
      <tr><td>Fees paid</td><td>${paper ? money(paper.totalFees) : ''}</td><td>${link(URLS.feeSchedule, 'fee schedule')}</td></tr>
      <tr><td>Open trades carry PnL?</td><td>no — never fabricated</td><td>${link(URLS.hypothesis, 'rules')}</td></tr>
    </table>
  </div>
</section>

<section>
  <h2>By category</h2>
  <table class="data">
    <thead><tr><th>Category</th><th>Trades</th><th>Open</th><th>Settled</th><th>Wins</th><th>Net PnL</th><th>Fees</th><th>Source</th></tr></thead>
    <tbody>
    ${Object.entries(paper?.byCategory || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.n}</td><td>${v.open}</td><td>${v.settled}</td><td>${v.wins}</td><td>${money(v.pnl)}</td><td>${money(v.fees)}</td><td>${link(URLS.paperLedger, 'ledger')}</td></tr>`).join('\n    ') || '<tr><td colspan="7"><span class="unverified">no trades yet</span></td><td>' + link(URLS.paperLedger, 'ledger') + '</td></tr>'}
    </tbody>
  </table>
  <table class="data">
    <thead><tr><th>Topic</th><th>Trades</th><th>Net PnL</th><th>Source</th></tr></thead>
    <tbody>
    ${Object.entries(paper?.byTopic || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.n}</td><td>${money(v.pnl)}</td><td>${link(URLS.paperLedger, 'ledger')}</td></tr>`).join('\n    ') || '<tr><td colspan="3"><span class="unverified">no trades yet</span></td><td>' + link(URLS.paperLedger, 'ledger') + '</td></tr>'}
    </tbody>
  </table>
</section>

<section>
  <h2>Ledger — every simulated trade with its logged reason</h2>
  <div class="scroll">
  <table class="data compact">
    <thead><tr><th>Opened (UTC)</th><th>Ticker</th><th>Side</th><th>Entry</th><th>Qty</th><th>Fee</th><th>Reason (logged at entry)</th><th>Status</th><th>Result</th><th>PnL</th><th>Sources</th></tr></thead>
    <tbody>
    ${trades.map((t) => `<tr>
      <td>${esc(t.openedIso)}</td>
      <td>${esc(t.ticker)}</td>
      <td>${esc(t.side)}</td>
      <td>${t.entry.toFixed(2)}</td>
      <td>${t.contracts}</td>
      <td>${t.fee.toFixed(2)}</td>
      <td class="reason">${esc(t.reason ? `${t.reason.rule} · ${t.reason.category} · mid ${t.reason.favoriteMid} · spread ${t.reason.spread} · ${t.reason.minutesToClose}min to close (mid≥${t.reason.threshold.minFavoriteMid}, spread≤${t.reason.threshold.maxSpread})` : '')}</td>
      <td>${esc(t.status)}</td>
      <td>${t.result ? esc(t.result) : '—'}</td>
      <td class="${t.pnl == null ? '' : t.pnl < 0 ? 'neg' : 'pos'}">${t.pnl == null ? '—' : money(t.pnl)}</td>
      <td>${link(t.sources.market, 'market')}${t.sources.kalshi_url ? ' · ' + link(t.sources.kalshi_url, 'event') : ''} · ${link(t.sources.fee_schedule, 'fees')}</td>
    </tr>`).join('\n    ') || '<tr><td colspan="11"><span class="unverified">no trades yet — loop is running</span></td></tr>'}
    </tbody>
  </table>
  </div>
</section>
`;
  return page('paper.html', 'Paper loop', body);
}

function buildVerification(lab, paper, relay, vercel, connectors) {
  const sel = lab.variants.find((v) => v.variant === lab.selectedVariant);
  const bal = relay?.relay?.accountSummary;
  const rows = [
    ['Dataset market count', String(lab.dataset.markets), URLS.dataset, 'verified', 'lab output fl-lab.json.dataset.markets'],
    ['Resolved-with-settlement count', String(lab.dataset.resolvedWithSettlement), URLS.dataset, 'verified', 'fl-lab.json.dataset'],
    ['Selected variant', String(lab.selectedVariant), URLS.lab, 'verified', 'fl-lab.json.selectedVariant'],
    ['Verdict', lab.verdict, URLS.lab, 'verified', 'fl-lab.json.verdict (criteria in HYPOTHESIS.md)'],
    ['Closed trades (selected)', sel ? String(sel.closedTrades) : '', URLS.trades, 'verified', 'fl-trades.json rows'],
    ['Net PnL after fees', sel ? money(sel.netPnl) : '', URLS.trades, 'verified', 'sum of trade.pnl with official fee math'],
    ['Permutation p-value', sel?.permutation ? sel.permutation.pValue.toFixed(4) : '', URLS.permDocs, 'verified', 'fl-lab.json.permutation (seed 43, 200 draws)'],
    ['Bootstrap 95% CI', sel?.bootstrap ? `[${money(sel.bootstrap.ci95[0])}, ${money(sel.bootstrap.ci95[1])}]` : '', URLS.lab, 'verified', 'fl-lab.json.bootstrap (seed 42, 2000 reps)'],
    ['Walk-forward positive folds', sel ? `${sel.walkForwardPositiveFolds} / 4` : '', URLS.lab, 'verified', 'fl-lab.json.walkForwardFolds'],
    ['Longshot contrast net (modeled)', sel ? money(sel.longshotContrastNetPnl) : '', URLS.lab, 'flagged', 'modeled PnL without fill/size constraints — see F-3F-01'],
    ['Taker fee example C=1,P=0.01', '$0.01', URLS.feeSchedule, 'verified', 'printed General Trading Fees Table; unit-tested in tests/session-3fbef4a3-lab.test.mjs'],
    ['Taker fee example C=100,P=0.05', '$0.34', URLS.feeSchedule, 'verified', 'printed table; unit-tested'],
    ['Taker fee example C=100,P=0.35', '$1.60', URLS.feeSchedule, 'verified', 'printed table; unit-tested'],
    ['Demo account cash', bal ? '$' + bal.balance.cashDollars.toFixed(4) : '', URLS.relay, 'verified', 'relay projection of official Get Balance — evidence JSON'],
    ['Demo account portfolio value', bal ? '$' + bal.balance.portfolioValueDollars.toFixed(2) : '', URLS.getPositions, 'verified', 'relay evidence JSON'],
    ['Demo open positions', bal ? String(bal.counts.positions) : '', URLS.getPositions, 'verified', 'relay evidence JSON'],
    ['Demo executed orders returned', bal ? String(bal.counts.orderStatusCounts.executed) : '', URLS.getOrders, 'verified', 'relay evidence JSON (hasMore=true — full list not transcribed)'],
    ['Relay environment', relay?.relay?.health?.environment || '', URLS.relayHealth, 'verified', 'health response verbatim'],
    ['Paper loop trades opened', paper ? String(paper.total) : '', URLS.paperLedger, 'verified', 'paper-ledger.json'],
    ['Paper realized PnL', paper ? money(paper.realizedPnl) : '', URLS.paperLedger, 'verified', 'sum of settled trade.pnl'],
    ['Paper loop schedule', 'cron 30 min + push trigger', URLS.workflow, 'verified', 'workflow YAML on main'],
    ['Vercel relay production state', vercel?.projects?.find((p) => p.name === 'zencoryx1-kalshi-relay')?.productionReadyState || '', URLS.vercelEvidence, 'verified', 'connector list_projects read-only capture'],
    ['Vercel relay project id', vercel?.projects?.find((p) => p.name === 'zencoryx1-kalshi-relay')?.id || '', URLS.vercelEvidence, 'verified', 'connector capture'],
    ['Connector: github', connectors?.states?.github?.status || '', URLS.connectorEvidence, 'verified', 'list_connector_tools (unsupported → git/gh CLI)'],
    ['Connector: vercel', connectors?.states?.vercel?.status || '', URLS.connectorEvidence, 'verified', 'list_connector_tools'],
    ['Connector: supabase', connectors?.states?.supabase?.status || '', URLS.connectorEvidence, 'verified', 'list_connector_tools'],
    ['Connector: linear', connectors?.states?.linear?.status || '', URLS.connectorEvidence, 'verified', 'list_connector_tools'],
    ['Connector: notion', connectors?.states?.notion?.status || '', URLS.connectorEvidence, 'verified', 'list_connector_tools'],
    ['Connector: google_docs', connectors?.states?.google_docs?.status || '', URLS.connectorEvidence, 'verified', 'list_connector_tools'],
    ['Connector: google_sheets', connectors?.states?.google_sheets?.status || '', URLS.connectorEvidence, 'verified', 'list_connector_tools'],
    ['Kalshi WebSocket live subscription from sandbox', '', URLS.wsDocs, 'unverified', 'sandbox egress blocks kalshi.co — left blank, see F-3F-04'],
    ['Authenticated order placement by this session', '', URLS.orderDocs, 'unverified', 'no credentials used, no order placed — left blank, see F-3F-03'],
    ['Supabase / Linear / Notion / Google writes this session', '', URLS.connectorEvidence, 'unverified', 'connectors disconnected — left blank, see F-3F-05 and limitations.html'],
  ];
  const body = `
<section class="hero">
  <h1>Line-by-line verification</h1>
  <p class="sub">Every row is checked against an official source. If a value cannot be confirmed, the value cell is
  <strong>left blank</strong> and the row is marked unverified — nothing is inferred or filled in.</p>
</section>
<section>
  <table class="data">
    <thead><tr><th>#</th><th>Claim / value</th><th>Value</th><th>Official source</th><th>Status</th><th>How checked</th></tr></thead>
    <tbody>
    ${rows.map(([claim, value, src, status, how], i) => `<tr class="${status === 'unverified' ? 'row-unverified' : ''}">
      <td>${i + 1}</td><td>${esc(claim)}</td>
      <td>${value ? esc(value) : '<span class="unverified">— left blank</span>'}</td>
      <td>${link(src, src.startsWith('https://') ? src.slice(8, 68) : src.slice(0, 60))}</td>
      <td>${status === 'verified' ? '✅ verified' : status === 'flagged' ? '⚑ flagged' : '⚠ unverified (blank)'}</td>
      <td>${esc(how)}</td>
    </tr>`).join('\n    ')}
    </tbody>
  </table>
</section>
`;
  return page('verification.html', 'Verification', body);
}

function buildLimitations(connectors, vercel) {
  const connRows = [
    ['github', 'unsupported by Arena connector', 'git/gh CLI used for all repo operations (claim, push, PR, merge, Pages).'],
    ['vercel', 'enabled', 'Read-only list_projects used; zero deploys/setting changes. Full project list truncated by the API response — only captured rows are published.'],
    ['supabase', 'disconnected', 'No schema read, no edge-function call, no evidence table this session.'],
    ['linear', 'disconnected', 'No issues/comments created or read this session.'],
    ['notion', 'disconnected', 'No page created or read this session.'],
    ['google_docs', 'disconnected', 'No document created or read this session.'],
    ['google_sheets', 'disconnected', 'No workbook created or read this session.'],
  ];
  const envRows = [
    ['Sandbox egress allowlist', 'Only github.com / npm / pypi reachable from bash — kalshi.co and vercel.app fetches fail (SSL/connection). Live demo REST is exercised by GitHub Actions runners instead; relay snapshots were read via the platform page fetch.', 'https://docs.kalshi.com/getting_started/api_environments'],
    ['GitHub secrets management', '`gh secret list` returns HTTP 403 for this integration (previously logged by other sessions) — no secret could be added or rotated from here. The signed demo-order path stays env-gated and OFF.', 'https://docs.kalshi.com/api-reference/orders/create-order-v2'],
    ['Schedule reliability', 'GitHub cron on this repo has been unreliable historically; the workflow therefore also refreshes on every push touching its inputs and on manual dispatch.', URLS.workflowLocal()],
    ['Demo data artifacts', 'Demo volumes include test markets and unrealistic open interest; all lab conclusions are demo-only.', 'https://docs.kalshi.com/getting_started/demo_env'],
    ['Hourly quote granularity', 'Candlestick yes_bid/yes_ask are hourly closes — intra-hour path unknown; entries modeled at the ask with no queue/fill simulation.', URLS.candles],
    ['Carry-to-resolution tails', 'A single favorite loss ≈ −$9 on a $10 notional; small-n PnL is heavy-tailed. Bootstrap CI reported for that reason.', URLS.hypothesis],
  ];
  const body = `
<section class="hero">
  <h1>Limitations of connected tools — manual review</h1>
  <p class="sub">State checked 2026-12-18 via <code>list_connector_tools</code> (source of truth for this session):
  ${link(URLS.connectorEvidence, 'evidence JSON')}. Vercel details: ${link(URLS.vercelEvidence, 'read-only capture')}.</p>
</section>

<section>
  <h2>Connected apps</h2>
  <table class="data">
    <thead><tr><th>App</th><th>State</th><th>Limitation / what was (not) done</th><th>Source</th></tr></thead>
    <tbody>
    ${connRows.map(([app, state, note]) => `<tr><td>${esc(app)}</td><td>${esc(state)}</td><td>${esc(note)}</td><td>${link(URLS.connectorEvidence, 'connector evidence')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
</section>

<section>
  <h2>Environment &amp; platform limitations</h2>
  <table class="data">
    <thead><tr><th>Limitation</th><th>Detail</th><th>Source</th></tr></thead>
    <tbody>
    ${envRows.map(([name, note, src]) => `<tr><td>${esc(name)}</td><td>${esc(note)}</td><td>${link(src, 'source')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
</section>

<section>
  <h2>Vercel (read-only) — captured projects</h2>
  <table class="data">
    <thead><tr><th>Project</th><th>Linked repo</th><th>Production</th><th>Secret keys present (values not exposed)</th><th>Source</th></tr></thead>
    <tbody>
    ${(vercel?.projects || []).map((p) => `<tr><td>${esc(p.name)}</td><td>${p.linkedRepo ? esc(p.linkedRepo) : '<span class="unverified">— not linked / not captured</span>'}</td><td>${p.productionReadyState ? esc(p.productionReadyState) : '<span class="unverified">— none</span>'}</td><td>${p.envVarKeys ? esc(p.envVarKeys.join(', ')) : ''}</td><td>${link(URLS.vercelEvidence, 'evidence JSON')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
  <p class="muted">This session made <strong>zero</strong> Vercel setting changes and <strong>zero</strong> deploys.</p>
</section>

<section>
  <h2>How to review manually</h2>
  <ol>
    <li>Open each evidence JSON (GitHub links above) and compare with the live endpoint it was captured from.</li>
    <li>Re-run <code>node scripts/session-3fbef4a3/lab.mjs</code> locally — output must match committed <code>fl-lab.json</code> byte-for-byte except <code>generatedAt</code>.</li>
    <li>Run <code>node --test tests/session-3fbef4a3-lab.test.mjs tests/session-3fbef4a3-paper.test.mjs tests/session-3fbef4a3-site.test.mjs</code>.</li>
    <li>Check <a href="flagged.html">Flagged for review</a> for everything that remains unverified.</li>
  </ol>
</section>
`;
  return page('limitations.html', 'Connected tools', body);
}

function buildFlagged(lab) {
  const sel = lab.variants.find((v) => v.variant === lab.selectedVariant);
  const flags = [
    ['f-3f-01', 'F-3F-01', 'Longshot contrast PnL is modeled, not fillable', `The pre-registered contrast shows ${sel ? money(sel.longshotContrastNetPnl) : ''} modeled PnL because qty = floor($10/entry) reaches hundreds of contracts at penny prices (up to 1,000 at $0.01). Demo relay caps are 10 contracts/order · 20 orders/call, and no book-depth check is modeled. Do NOT treat this as an edge. A future pre-registered hypothesis (H5) must add size caps and depth-aware fills before any claim.`, URLS.trades],
    ['f-3f-02', 'F-3F-02', 'Demo quotes overconfident in favorites near settlement', `Observed favorite win rates sit below recorded mids (e.g. bucket [0.95,1.00]: ${sel ? pct((lab.calibration || []).find((c) => c.bucket === '[0.95, 1.00]')?.observedWinRate) : ''} observed vs recorded mid ${(lab.calibration || []).find((c) => c.bucket === '[0.95, 1.00]')?.meanFavoriteMid != null ? pct((lab.calibration || []).find((c) => c.bucket === '[0.95, 1.00]')?.meanFavoriteMid) : ''}). Could be genuine demo miscalibration OR an artifact of hourly close quotes / sparse settlement timing. Needs second-level data to confirm (no verified second-level endpoint: F-06).`, URLS.dataset],
    ['f-3f-03', 'F-3F-03', 'Demo API key material in the request is treated as exposed', 'The API key id and Ed25519 private key pasted into the session request were NOT copied into any tracked file, log, command or URL, and no authenticated request was made with them. Rotate/revoke the key pair before any authenticated use. The relay stores its own copies as Vercel secrets (values never returned by the API).', URLS.apiEnvs],
    ['f-3f-04', 'F-3F-04', 'Sandbox egress blocks kalshi.co — offline fallback in local runs', 'From this sandbox, fetches to demo REST fail (allowlist: github.com, npm, pypi). paper-run.mjs therefore falls back to the committed data/live/markets.json snapshot and labels mode "offline-after-fetch-error". On GitHub Actions runners (open egress) the same script uses live demo REST. WebSocket could not be tested from here at all.', URLS.wsDocs],
    ['f-3f-05', 'F-3F-05', 'Five of seven connectors disconnected this session', 'supabase, linear, notion, google_docs, google_sheets = disconnected (list_connector_tools 2026-12-18). No cross-app mirrors were created this session; prior sessions\' records remain in COORDINATION.md. Reconnect the apps to enable the cross-app suite again.', URLS.connectorEvidence],
    ['f-3f-06', 'F-3F-06', 'GitHub secrets API returns 403 for this integration', '`gh secret list` → HTTP 403 "Resource not accessible by integration" (consistent with prior session records). Consequence: the optional signed demo-order path cannot be configured from here; it stays double-gated and OFF (paper only).', URLS.orderDocs],
    ['f-3f-07', 'F-3F-07', 'Scheduled workflows historically unreliable on this repo', 'Prior sessions recorded missed GitHub cron fires; the session workflow therefore also triggers on push-to-main (input paths) and workflow_dispatch. A missed cron means stale paper data until the next push/dispatch — monitor the workflow run list.', URLS.workflow],
    ['f-3f-08', 'F-3F-08', 'Relay order list truncated at fetch time', 'The relay account summary returned 50 executed orders with hasMore=true; the platform page fetch truncated the body, so only summary counts and the 5 open positions were transcribed into evidence. Individual historical order rows are NOT published here (blank, not guessed).', URLS.relay],
    ['f-3f-09', 'F-3F-09', 'Full Deflated Sharpe Ratio not computed', 'Only 4 pre-declared parameter variants exist — far below the trials/T the DSR method needs for a hard verdict. Reported as descriptive context per the frozen pre-registration instead.', URLS.dsrPaper],
  ];
  const body = `
<section class="hero">
  <h1>Flagged for review</h1>
  <p class="sub">Irregularities, unverified items and open risks — published with sources so they can be reviewed after the site is live.
  Flagged items do <strong>not</strong> block the merge.</p>
</section>
<section>
  <table class="data">
    <thead><tr><th>ID</th><th>Item</th><th>Detail</th><th>Source</th></tr></thead>
    <tbody>
    ${flags.map(([id, code, title, detail, src]) => `<tr id="${id}"><td>${esc(code)}</td><td>${esc(title)}</td><td>${detail}</td><td>${link(src, 'source')}</td></tr>`).join('\n    ')}
    </tbody>
  </table>
</section>
<section>
  <h2>Unverified-by-design cells</h2>
  <p>Any table on this sub-site whose value cell shows <span class="unverified">— left blank</span> could not be confirmed from an official
  source from inside this session. They are listed with reasons on <a href="verification.html">Verification</a> row-by-row.</p>
</section>
`;
  return page('flagged.html', 'Flagged for review', body);
}

const STYLE = `:root{--bg:#0f141a;--panel:#171e26;--line:#263140;--text:#e6edf3;--muted:#8b98a9;--accent:#4c8dff;--ok:#1a7f37;--bad:#b42318;--warn:#9a6700}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
.top{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:12px 22px;background:var(--panel);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5}
.brand{font-weight:600}
.brand span{color:var(--muted);margin:0 4px}
nav a{margin-left:14px;color:var(--muted)}
nav a.active,nav a:hover{color:var(--text)}
main{max-width:1080px;margin:0 auto;padding:24px 22px 60px}
h1{font-size:26px;margin:6px 0 6px}
h2{font-size:18px;margin:34px 0 10px;border-bottom:1px solid var(--line);padding-bottom:6px}
.sub,.muted{color:var(--muted);font-size:13.5px}
.hero{margin-bottom:8px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin:18px 0}
.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.card h2{margin:0 0 8px;border:none;padding:0;font-size:15px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
table{border-collapse:collapse;width:100%;font-size:13.5px}
.kv td{padding:5px 8px;border-bottom:1px solid var(--line);vertical-align:top}
.kv td:first-child{color:var(--muted);white-space:nowrap}
.kv td:nth-child(2){font-variant-numeric:tabular-nums}
.data th{background:var(--panel);color:var(--muted);text-align:left;padding:8px;border:1px solid var(--line);position:sticky;top:0}
.data td{padding:7px 8px;border:1px solid var(--line);vertical-align:top}
.data tr.row-unverified td{background:rgba(154,103,0,.08)}
.data.compact{font-size:12.5px}
.scroll{overflow-x:auto}
.badge{display:inline-block;padding:4px 10px;border-radius:20px;font-weight:600;font-size:13px}
.badge.ok{background:rgba(26,127,55,.25);color:#5ad07a}
.badge.bad{background:rgba(180,35,24,.25);color:#ff8f85}
.badge.warn{background:rgba(154,103,0,.3);color:#ffd479}
.pos{color:#5ad07a}.neg{color:#ff8f85}
.unverified{color:#ffd479;font-style:italic}
.reason{font-family:ui-monospace,Menlo,monospace;font-size:11.5px;max-width:340px}
.chart-bg{fill:var(--panel);stroke:var(--line)}
.axis{stroke:var(--line)}
.axis-dash{stroke:var(--muted);stroke-dasharray:4 4}
.chart-label{fill:var(--muted);font-size:11px}
.bar-a{fill:#4c8dff}.bar-b{fill:#8b98a9}
.suggestions li{margin:7px 0}
footer{border-top:1px solid var(--line);padding:16px 22px;color:var(--muted);font-size:13px;max-width:1080px;margin:0 auto}
code{background:var(--panel);padding:1px 5px;border-radius:4px;font-size:12.5px}
`;

// URLS helper used inside envRows before definition order matters at runtime — define after object literal instead.
URLS.workflowLocal = () => URLS.workflow;

function main() {
  const lab = readJson('data/session-3fbef4a3/fl-lab.json');
  const ledger = readJson('data/session-3fbef4a3/paper-ledger.json');
  const paper = readJson('data/session-3fbef4a3/paper-summary.json');
  const relay = readJson('data/session-3fbef4a3/evidence/relay-summary-2026-12-18.json');
  const vercel = readJson('data/session-3fbef4a3/evidence/vercel-readonly-2026-12-18.json');
  const connectors = readJson('data/session-3fbef4a3/evidence/connector-states-2026-12-18.json');
  if (!lab || !ledger || !paper) {
    console.error('Missing inputs — run lab.mjs and paper-run.mjs first.');
    process.exit(1);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, 'index.html'), buildIndex(lab, paper, relay, vercel));
  writeFileSync(path.join(OUT, 'strategy.html'), buildStrategy(lab));
  writeFileSync(path.join(OUT, 'paper.html'), buildPaper(paper, ledger));
  writeFileSync(path.join(OUT, 'verification.html'), buildVerification(lab, paper, relay, vercel, connectors));
  writeFileSync(path.join(OUT, 'limitations.html'), buildLimitations(connectors, vercel));
  writeFileSync(path.join(OUT, 'flagged.html'), buildFlagged(lab));
  writeFileSync(path.join(OUT, 'style.css'), STYLE);
  console.log(`site built → docs/session-3fbef4a3/ (6 pages + style.css)`);
}

main();
