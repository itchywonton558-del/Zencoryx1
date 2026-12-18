// Reproduce the frozen fade lab and render a source-linked review report.
// No credentials, network requests, orders, or account reads are performed.
// Run from the repository root: node scripts/efbd.mjs [--check]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAB = path.join(ROOT, 'scripts/session-eed557b7/lab.mjs');
const REPORT = path.join(ROOT, 'reports/efbd.html');
const REPO = 'https://github.com/itchywonton558-del/Zencoryx1';
const DEFAULT_SOURCE_REF = 'main';

export function profit(trade) {
  return trade.payout - trade.entry - trade.fee;
}

export function net(trades) {
  return trades.reduce((total, trade) => total + profit(trade), 0);
}

/** Group by the event URL, never by ticker: sibling contracts share an event. */
export function groupEvents(trades) {
  const groups = new Map();
  for (const trade of trades) {
    assert.ok(trade.kalshi_url, `missing event URL for ${trade.ticker || 'unknown ticker'}`);
    if (!groups.has(trade.kalshi_url)) groups.set(trade.kalshi_url, []);
    groups.get(trade.kalshi_url).push(trade);
  }
  return groups;
}

/**
 * Calculate descriptive stresses without changing the frozen hypothesis.
 * The first row is the earliest entry per event (ticker breaks timestamp ties).
 * The leave-one-event-out stress removes the event with the highest net P&L.
 */
export function analyzeHypothesis(hypothesis) {
  const rows = [...(hypothesis.trades || [])].sort((a, b) =>
    (a.ts || 0) - (b.ts || 0) || String(a.ticker).localeCompare(String(b.ticker)));
  assert.equal(rows.length, hypothesis.base.n, `${hypothesis.id}: trade count does not match base.n`);
  assert.ok(Math.abs(net(rows) - hypothesis.base.net) < 0.0001,
    `${hypothesis.id}: trade net does not match base.net`);

  const groups = groupEvents(rows);
  const eventGroups = [...groups.entries()].map(([key, group]) => ({
    key,
    trades: group,
    count: group.length,
    net: net(group),
  }));
  const first = eventGroups.map((group) => group.trades[0]);
  const highest = eventGroups.length
    ? eventGroups.reduce((best, group) =>
      group.net > best.net || (group.net === best.net && group.key < best.key) ? group : best)
    : null;
  const failedGates = Object.entries(hypothesis.gates || {})
    .filter(([, passed]) => !passed)
    .map(([name]) => name);

  return {
    id: hypothesis.id,
    name: hypothesis.name,
    verdict: hypothesis.verdict,
    rows,
    eventGroups,
    first,
    firstNet: net(first),
    highestNetEvent: highest ? {
      key: highest.key,
      count: highest.count,
      net: highest.net,
    } : null,
    withoutHighestNetEvent: highest ? net(rows) - highest.net : null,
    allNet: net(rows),
    failedGates,
    allListedGatesPass: failedGates.length === 0,
  };
}

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function money(value) {
  assert.ok(Number.isFinite(value), `expected a finite money value, got ${value}`);
  return value.toFixed(4);
}

function sourceUrl(trade) {
  const url = trade.source_url ?? trade.api_url;
  const hosts = ['external-api.demo.kalshi.co', 'demo-api.kalshi.co'];
  assert.ok(hosts.some((host) => url === `https://${host}/trade-api/v2/markets/${trade.ticker}`),
    `${trade.ticker}: unexpected market source URL`);
  assert.match(trade.kalshi_url, /^https:\/\/kalshi\.com\/events\/[\w.-]+$/,
    `${trade.ticker}: unexpected event URL`);
  return url;
}

function githubBlob(sourceRef, file) {
  return `${REPO}/blob/${sourceRef}/${file}`;
}

function renderTradeRow(trade) {
  const url = sourceUrl(trade);
  return `<tr>
    <td><time datetime="${esc(new Date(trade.ts * 1000).toISOString())}">${esc(new Date(trade.ts * 1000).toISOString().slice(0, 16))} UTC</time></td>
    <td><a href="${esc(url)}">${esc(trade.ticker)}</a> · <a href="${esc(trade.kalshi_url)}">event</a></td>
    <td>${esc(trade.topic)}</td>
    <td>${money(trade.delta)}</td>
    <td>${esc(trade.side)}</td>
    <td>${money(trade.entry)}</td>
    <td>${money(trade.fee)}</td>
    <td>${money(trade.payout)}</td>
    <td>${money(profit(trade))}</td>
  </tr>`;
}

function renderHypothesis(analysis, sourceRef) {
  const failed = analysis.failedGates.length
    ? analysis.failedGates.join(', ')
    : 'none';
  const highest = analysis.highestNetEvent;
  const stressRows = [
    [`All ${analysis.rows.length} trades`, analysis.allNet, null],
    [`First entry per event (${analysis.first.length})`, analysis.firstNet, null],
    [
      highest ? `Remove highest-net event (${highest.key})` : 'Remove highest-net event',
      analysis.withoutHighestNetEvent,
      highest ? `event net ${money(highest.net)} across ${highest.count} trade(s)` : 'no event groups',
    ],
  ];
  const tradeTable = analysis.rows.length
    ? `<details><summary>Inspect ${analysis.rows.length} decisions · UTC</summary><div class="table-wrap"><table>
        <thead><tr><th scope="col">Signal / entry time</th><th scope="col">Market evidence</th><th scope="col">Topic</th><th scope="col">Move</th><th scope="col">Buy</th><th scope="col">Price</th><th scope="col">Fee</th><th scope="col">Payout</th><th scope="col">Net</th></tr></thead>
        <tbody>${analysis.rows.map(renderTradeRow).join('')}</tbody>
      </table></div></details>`
    : '<p>No resolved trades in this replay; no P&L is inferred.</p>';

  return `<section class="card">
    <small>${esc(analysis.id)} · ${esc(analysis.verdict)}</small>
    <h2>${esc(analysis.name)}</h2>
    <p>Frozen replay verdict: <strong>${esc(analysis.verdict)}</strong>. Failed listed gates: ${esc(failed)}.
    ${analysis.allListedGatesPass ? 'All gates currently present in the frozen result pass; this is not prospective validation.' : 'The independent audit also checks every listed gate; no profitability claim is made.'}</p>
    <div class="table-wrap"><table class="stress">
      <thead><tr><th scope="col">Descriptive stress</th><th scope="col">Net USD</th><th scope="col">Interpretation / source</th></tr></thead>
      <tbody>${stressRows.map(([label, value, note]) => `<tr><td>${esc(label)}</td><td>${value === null ? '—' : money(value)}</td><td>${note ? esc(note) + ' · ' : ''}<a href="${esc(githubBlob(sourceRef, 'scripts/session-eed557b7/lab.mjs'))}">frozen method</a></td></tr>`).join('')}</tbody>
    </table></div>
    ${tradeTable}
  </section>`;
}

/**
 * Render deterministically from results + input hashes. The source ref defaults
 * to main so a later report commit does not make `--check` self-invalidating.
 */
export function renderReport(results, { sourceRef = DEFAULT_SOURCE_REF } = {}) {
  const analyses = results.hypotheses.map(analyzeHypothesis);
  const inputRows = (results.inputs || []).map((input) => `<tr>
    <td><code>${esc(input.path)}</code></td><td><code>${esc(input.sha256)}</code></td><td>${input.bytes}</td>
    <td><a href="${esc(githubBlob(sourceRef, input.path))}">repository source</a></td>
  </tr>`).join('');
  const robustClaims = analyses.filter((analysis) => analysis.verdict === 'ROBUST' && analysis.allListedGatesPass).length;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Reproducible historical fade-lab stress review; not live trading or account performance.">
  <title>Fade lab · Executive summary</title>
  <style>
    :root{color-scheme:dark;--bg:#101b2a;--card:#1a293d;--ink:#e8eef6;--muted:#b7c5d6;--line:#415167;--accent:#6ee7ce}
    *{box-sizing:border-box}body{background:var(--bg);color:var(--ink);font:16px/1.55 system-ui;margin:0;padding:0 4% 40px;max-width:1100px;margin-left:auto;margin-right:auto}a{color:var(--accent)}nav{padding:20px 0}section.card{background:var(--card);padding:24px;border-radius:14px;margin:22px 0}h1{font-size:clamp(32px,6vw,56px);line-height:1.1;margin-bottom:12px}h2{font-size:24px}small{color:var(--accent)}.muted{color:var(--muted)}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;vertical-align:top;padding:9px;border-bottom:1px solid var(--line)}th{color:var(--muted)}code{overflow-wrap:anywhere}.notice{border:1px solid #d6b35c;background:#3b321c;padding:14px;border-radius:10px}.flags li{margin:10px 0}footer{color:var(--muted);font-size:14px}
  </style>
</head>
<body>
<nav><a href="../index.html">← Dashboard</a> / <a href="../docs/session-a7bed49f/index.html">A7 acceptance report</a> · <a href="#flags">Flagged for Review</a></nav>
<h1>Does a sharp move reverse?</h1>
<p>Temporary order imbalance could push prices too far. New information could instead make the move permanent. This page tests both fade rules against recorded settlement, not just the next tick. Historical simulation only; it is not a live order, account return, or profitability guarantee.</p>
<p class="muted">USD after modeled fees · one contract per row. Stress tests keep the earliest entry per linked event (ticker breaks timestamp ties), or remove the highest-net event group. These are descriptive sensitivities, not independent samples or replacement pre-registration.</p>
<p><a href="${esc(githubBlob(sourceRef, 'scripts/session-eed557b7/lab.mjs'))}">Frozen methodology</a> · <a href="${esc(githubBlob(sourceRef, 'scripts/session-eed557b7/HYPOTHESIS.md'))}">Pre-registration</a> · <a href="../data/session-a7bed49f/replay.json">Independent audit JSON</a></p>
<p class="notice"><strong>${robustClaims} fully gate-passing ROBUST label(s) in this replay.</strong> No strategy is promoted by this report. The frozen lab and the independent audit answer different questions; see the A7 review for methodological defects.</p>
${analyses.map((analysis) => renderHypothesis(analysis, sourceRef)).join('')}
<section class="card" id="provenance"><h2>Input provenance</h2><p>Hashes are read from the fresh frozen-lab replay. They identify the exact committed inputs used; they do not prove that external API responses were fetched during this GitHub-only session.</p><div class="table-wrap"><table><thead><tr><th scope="col">Input</th><th scope="col">SHA-256</th><th scope="col">Bytes</th><th scope="col">Source</th></tr></thead><tbody>${inputRows}</tbody></table></div></section>
<section class="card flags" id="flags"><h2>Flagged for Review</h2>
  <ul>
    <li><strong>A7-01:</strong> the frozen lab describes an event-cluster bootstrap but its implementation resamples individual trades. The independent audit reports a separate cluster-bootstrap sensitivity; it does not overwrite the frozen result.</li>
    <li><strong>A7-02:</strong> H-EED-2 code uses the 75th percentile while the frozen text says “top tercile.” The definition needs owner review before any revised test is run.</li>
    <li><strong>A7-03:</strong> the frozen verdict helper does not enforce every listed gate (including leave-one-topic-out and filter robustness). The A7 audit reports all-gate status separately.</li>
    <li><strong>A7-04:</strong> midpoint signals need not be executable; no queue, latency, depth, or fill model is added here.</li>
    <li><strong>A7-05:</strong> no direct stock, perpetual, futures, or broad commodity position is verified. Event contracts are not those instruments; unavailable values remain blank.</li>
    <li><strong>A7-06:</strong> scheduled workflows are not continuous 24/7 operation. GitHub-only hosting, database, issue-tracking and document integrations were not tested.</li>
    <li><strong>A7-07:</strong> external market inputs and official documentation links were not fetched in this session. Rotate the exposed Demo key before any authenticated use.</li>
  </ul>
  <p><a href="../docs/session-a7bed49f/flagged.html">Open the full Flagged for Review register</a> · <a href="../docs/session-a7bed49f/limitations.html">Connected-tool limitations</a></p>
</section>
<footer>Historical Demo replay only · no orders placed · <a href="../docs/session-a7bed49f/verification.html">Verification details</a></footer>
</body>
</html>
`;
}

/** Run the frozen lab into a temporary directory and return parsed results. */
export function runReplay({ now = null } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fade-'));
  try {
    const env = { ...process.env, EED_LAB_OUT: dir };
    if (now !== null) env.EED_LAB_NOW = String(now);
    else delete env.EED_LAB_NOW;
    execFileSync(process.execPath, [LAB], { cwd: ROOT, env, stdio: 'pipe' });
    return JSON.parse(readFileSync(path.join(dir, 'results.json'), 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function isMain() {
  return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

export function main(argv = process.argv.slice(2)) {
  const check = argv.includes('--check');
  if (argv.some((arg) => arg !== '--check')) {
    throw new Error('usage: node scripts/efbd.mjs [--check]');
  }
  const results = runReplay();
  const html = renderReport(results);
  if (check) {
    const current = readFileSync(REPORT, 'utf8');
    if (current !== html) {
      console.error('reports/efbd.html is stale; run node scripts/efbd.mjs to regenerate it.');
      process.exitCode = 1;
      return;
    }
    console.log('reports/efbd.html matches a fresh frozen-lab replay.');
    return;
  }
  writeFileSync(REPORT, html);
  console.log(`Wrote ${path.relative(ROOT, REPORT)}`);
}

if (isMain()) main();
