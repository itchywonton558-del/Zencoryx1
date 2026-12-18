#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { verifyPinnedInputs } from './causal-replay.mjs';
import { validateForwardLedger } from './forward-ledger.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const OUT = path.join(ROOT, 'docs', 'session-1c3faa12');
const BRANCH = 'arena/1c3faa12-zencoryx1';
const REPO = `https://github.com/itchywonton558-del/Zencoryx1/blob/${BRANCH}`;
const RUN_HASHES = {
  'results.json': '491910d908cf74f4ac3801920cd5c1279d2e8c5750cabc030e72c5b9dabe7517',
  'trades.json': '34c329a0c4f35b3a24a550da3084a23e0bd6e54e1b575a3a53b58a96ac95451b',
  'reason-ledger.json': '1ce9b0c3ed4789d2c12a912e6642d8cddd3e27fc2c2effa2c94ce0a3907281a8',
};
const read = (relative) => JSON.parse(fs.readFileSync(path.join(ROOT, relative), 'utf8'));
const hash = (relative) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, relative))).digest('hex');
const esc = (value) => String(value ?? '—').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const money = (value) => value === null || value === undefined ? '—' : `${value < 0 ? '−' : ''}$${Math.abs(Number(value)).toFixed(2)}`;
const number = (value) => value === null || value === undefined ? '—' : String(value);
const repo = (file, label = file) => `<a href="${REPO}/${file}">${esc(label)}</a>`;
const external = (url, label = url) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
const badge = (text, kind = 'review') => `<span class="badge ${kind}">${esc(text)}</span>`;

const STYLE = `:root{color-scheme:dark;--bg:#07111f;--panel:#0e1b2d;--line:#24364d;--text:#e7eef8;--muted:#9eb0c6;--red:#ff8d8d;--amber:#ffd166;--green:#77ddb0;--blue:#8ecaff}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,Segoe UI,sans-serif}a{color:var(--blue)}header,main,footer{max-width:1180px;margin:auto;padding:24px}header{border-bottom:1px solid var(--line)}nav{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0}nav a{padding:7px 11px;border:1px solid var(--line);border-radius:7px;text-decoration:none}nav a[aria-current=page]{background:#183a59}.hero{padding:26px;border:1px solid #74414d;border-radius:12px;background:#2a1722}.hero h1{margin:8px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px;margin:20px 0}.card,section{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:18px;margin:16px 0}.metric{font-size:1.35rem;font-weight:750;margin:6px 0}.muted{color:var(--muted)}.badge{display:inline-block;padding:3px 8px;border-radius:5px;font-size:.78rem;font-weight:750;letter-spacing:.03em}.fail{background:#4b2029;color:var(--red)}.review{background:#49401d;color:var(--amber)}.pass{background:#173e35;color:var(--green)}.info{background:#17344c;color:var(--blue)}table{width:100%;border-collapse:collapse;margin:12px 0;font-size:.9rem}th,td{text-align:left;vertical-align:top;padding:9px;border-bottom:1px solid var(--line)}th{color:var(--muted)}td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}.scroll{overflow-x:auto}code,pre{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}code{overflow-wrap:anywhere}pre{white-space:pre-wrap;background:#081321;padding:14px;border-radius:7px;overflow-x:auto}.warning{border-left:4px solid var(--amber);padding-left:14px}.danger{border-left:4px solid var(--red);padding-left:14px}ul{padding-left:22px}footer{color:var(--muted);border-top:1px solid var(--line);font-size:.86rem}@media(max-width:640px){header,main,footer{padding:15px}th,td{padding:7px}}`;

function layout(title, current, body) {
  const links = [['index.html', 'Executive'], ['verification.html', 'Verification'], ['limitations.html', 'Limitations'], ['flagged.html', 'Flagged review']];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Source-linked independent Kalshi strategy acceptance audit; no live-trading acceptance."><title>${esc(title)} · Session 1c3faa12</title><link rel="stylesheet" href="style.css"></head>
<body><header><div class="muted">ZEN CORYX / GitHub-only independent audit / session 1c3faa12</div><nav aria-label="Audit pages">${links.map(([href, label]) => `<a href="${href}" ${href === current ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav></header><main>${body}</main><footer>Static generated report. No browser data collection, credentials, order submission, or live-trading acceptance. Original run 001 is preserved; see ${repo('data/session-1c3faa12/RUNLOG.md', 'RUNLOG.md')}.</footer></body></html>\n`;
}

function integrationTable(status) {
  const fullCheck = status.fullNpmCheck;
  const workflow = status.workflow;
  const fullCheckEvidence = [fullCheck.runAt, fullCheck.commit ? `commit ${fullCheck.commit}` : null, fullCheck.details, fullCheck.scope].filter(Boolean).map(esc).join('<br>') || 'No completion evidence recorded';
  const workflowEvidence = [
    workflow.scope ? esc(workflow.scope) : null,
    workflow.headSha ? `head <code>${esc(workflow.headSha)}</code>` : null,
    workflow.pushRunUrl ? external(workflow.pushRunUrl, `push audit ${esc(workflow.pushConclusion || '')}`) : null,
    workflow.pullRequestRunUrl ? external(workflow.pullRequestRunUrl, `PR audit ${esc(workflow.pullRequestConclusion || '')}`) : null,
    workflow.dashboardRunUrl ? external(workflow.dashboardRunUrl, 'dashboard validation') : null,
    workflow.demoExecRunUrl ? external(workflow.demoExecRunUrl, 'demo exec validation') : null,
    workflow.manualRunUrl ? external(workflow.manualRunUrl, 'manual run') : null,
  ].filter(Boolean).join('<br>') || esc(workflow.manualRunId || 'No Actions run ID recorded');
  const legacy = workflow.legacyEvaluate;
  const legacyEvidence = legacy ? [
    external(legacy.url, `legacy run ${legacy.runId}`),
    esc(legacy.scope),
    esc(legacy.localReproduction),
    esc(legacy.logDownloadError),
  ].filter(Boolean).join('<br>') : 'No legacy check recorded';
  const pr = status.pullRequest;
  const prEvidence = [
    pr.url ? external(pr.url, `PR #${esc(pr.number)}`) : 'No PR URL recorded',
    pr.headSha ? `head <code>${esc(pr.headSha)}</code>` : null,
    pr.mergeable ? esc(pr.mergeable) : null,
    pr.mergeStateStatus ? esc(pr.mergeStateStatus) : null,
  ].filter(Boolean).join('<br>');
  const pagesEvidence = [
    status.pages.url ? external(status.pages.url, 'Open deployed page') : 'No deployed URL verified',
    status.pages.runUrl ? external(status.pages.runUrl, 'Pages run') : null,
  ].filter(Boolean).join('<br>');
  const rows = [
    ['Targeted synthetic/artifact tests', status.targetedTests.status, esc(status.targetedTests.note)],
    ['Full local `npm run check`', fullCheck.status, fullCheckEvidence],
    ['GitHub workflow', workflow.status, workflowEvidence],
    ['Legacy concurrent session check', legacy?.conclusion || 'NOT_RUN', legacyEvidence],
    ['Pull request', pr.state, prEvidence],
    ['GitHub Pages', status.pages.status, pagesEvidence],
    ['Vercel', status.vercel.status, esc(status.vercel.operations)],
    ['Shared navigation', status.sharedNavigation, 'No shared root navigation file edited by this session'],
  ];
  return `<div class="scroll"><table><thead><tr><th>Integration surface</th><th>Recorded status</th><th>Evidence / limitation</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${esc(row[0])}</td><td>${badge(row[1], row[1] === 'PASS' ? 'pass' : 'review')}</td><td>${row[2]}</td></tr>`).join('')}</tbody></table></div>`;
}

export function buildReports() {
  verifyPinnedInputs();
  const results = read('data/session-1c3faa12/results.json');
  const trades = read('data/session-1c3faa12/trades.json');
  const reasons = read('data/session-1c3faa12/reason-ledger.json');
  const paper = read('data/session-1c3faa12/paper-mock-results.json');
  const forward = read('data/session-1c3faa12/forward-ledger.json');
  const status = read('data/session-1c3faa12/integration-status.json');
  const protocol = read('scripts/session-1c3faa12/protocol.json');
  validateForwardLedger(forward);
  for (const [name, expected] of Object.entries(RUN_HASHES)) {
    const actual = hash(`data/session-1c3faa12/${name}`);
    if (actual !== expected) throw new Error(`Run 001 hash changed for ${name}; stop and write an erratum`);
  }
  if (results.overall.siteHeadline !== 'NO_STRATEGY_PROVEN_PROFITABLE' || results.overall.acceptedLive !== false || results.overall.acceptedPaper !== false) throw new Error('Unexpected run-001 verdict');
  if (paper.networkRequests !== 0 || paper.authenticatedCalls !== 0 || paper.realOrders !== 0 || paper.pass !== true) throw new Error('Paper mock artifact labels do not reconcile');
  if (forward.acceptedPaper !== false || forward.acceptedLive !== false) throw new Error('Forward ledger granted acceptance without integration');
  if (status.account.authenticatedReads !== false || status.account.realOrders !== 0) throw new Error('Integration status claims unrecorded account activity');

  const cohortRows = results.cohorts.map((cohort) => {
    const base = cohort.scenarios.find((scenario) => scenario.id === 'base');
    return `<tr><td>${cohort.interval}</td><td class="num">${cohort.firstSignals}</td><td class="num">${base.fills} / ${base.eventCount}</td><td class="num">${base.unfilled}</td><td class="num">${money(base.netPnl)}</td><td>${badge(cohort.verdict, 'review')}</td><td>${badge('NO FORWARD DATA', 'review')}</td></tr>`;
  }).join('');
  const scenarioRows = results.cohorts.flatMap((cohort) => cohort.scenarios.map((scenario) => `<tr><td>${cohort.interval}</td><td>${esc(scenario.id)}</td><td class="num">${scenario.fills}</td><td class="num">${scenario.eventCount}</td><td class="num">${scenario.unfilled}</td><td class="num">${scenario.capSkipped}</td><td class="num">${money(scenario.netPnl)}</td></tr>`)).join('');
  const hashRows = Object.entries(RUN_HASHES).map(([name, expected]) => `<tr><td>${repo(`data/session-1c3faa12/${name}`, name)}</td><td><code>${expected}</code></td><td>${badge('MATCH', 'pass')}</td></tr>`).join('');
  const pinRows = Object.entries(protocol.sources).map(([name, expected]) => `<tr><td>${repo(protocol.sourcePaths[name], name)}</td><td><code>${expected}</code></td><td>${badge('PIN MATCH', 'pass')}</td></tr>`).join('');
  const sourceRows = results.sources.map((source) => `<tr><td>${esc(source.id)}</td><td>${external(source.url)}</td><td>${esc(source.use)}</td></tr>`).join('');
  const diagnostics = results.cohorts.map((cohort) => {
    const analysis = cohort.baseAnalysis;
    const base = cohort.scenarios.find((scenario) => scenario.id === 'base');
    return `<tr><td>${cohort.interval}</td><td class="num">${analysis.split.later.events} / ${money(analysis.split.later.netPnl)}</td><td class="num">${number(analysis.bootstrap.ci95Low)}</td><td class="num">${number(cohort.fdrQ)}</td><td class="num">${number(analysis.leaveOneEventOut.minRemainingNetPnl)}</td><td class="num">${money(base.drawdown.maxDrawdown)}</td><td class="num">${base.drawdown.missingMarks}</td></tr>`;
  }).join('');
  const integration = integrationTable(status);
  const commonDecision = `<div class="hero"><div>${badge('NO STRATEGY PROVEN PROFITABLE', 'fail')}</div><h1>Independent acceptance audit</h1><p><strong>Decision: do not deploy or claim profitability.</strong> Frozen historical simulation is ${esc(results.overall.verdict)}; paper acceptance is <strong>false</strong>; live acceptance is <strong>false</strong>; post-freeze forward evidence is <strong>none</strong>.</p><p class="muted">Protocol frozen ${esc(protocol.frozenAt)} · strategy ${esc(protocol.strategyId)} · one contract · run 001 executed 2026-12-18T07:25:18Z.</p></div>`;

  const executive = `${commonDecision}
    <div class="grid"><div class="card"><div class="muted">Historical verdict</div><div class="metric">${esc(results.overall.verdict)}</div><div>Diagnostic simulation only</div></div><div class="card"><div class="muted">Paper / live acceptance</div><div class="metric">False / false</div><div>No integrator or forward gates met</div></div><div class="card"><div class="muted">Real account activity</div><div class="metric">0 orders</div><div>Balance and realized P&amp;L blank</div></div><div class="card"><div class="muted">Forward observations</div><div class="metric">${forward.observations.length}</div><div>${esc(forward.status)}</div></div></div>
    <section><h2>Frozen causal results</h2><div class="scroll"><table><thead><tr><th>Interval (min)</th><th class="num">First signals</th><th class="num">Base fills / events</th><th class="num">Unfilled</th><th class="num">Base net</th><th>Verdict</th><th>Forward</th></tr></thead><tbody>${cohortRows}</tbody></table></div><p class="warning"><strong>The daily +$0.03 is one simulated event.</strong> It fails sample, later-split, sign-flip, leave-one-out, slippage, delay, production-size, and forward requirements. Positive historical P&amp;L alone is not acceptance.</p><p>${repo('data/session-1c3faa12/results.json', 'Full results')} · ${repo('data/session-1c3faa12/trades.json', '91 scenario trade rows')} · ${repo('data/session-1c3faa12/reason-ledger.json', '594 reason rows')} · ${repo('data/session-1c3faa12/RUNLOG.md', 'Preservation record')}</p></section>
    <section><h2>What was corrected and tested</h2><ul><li>V2 order semantics use the YES leg for both economic sides: economic NO $0.40 maps to <code>side:"ask", price:"0.6000"</code>, not a NO-side price field. ${external('https://docs.kalshi.com/api-reference/orders/create-order-v2', 'Official Create Order V2 reference')}.</li><li>Account-read failure, missing credentials, invalid response schema, and unconfirmed execution fail closed with zero POSTs in the corrected demo paths. Acceptance of an order is not treated as a fill.</li><li>The deterministic in-memory mock passed mechanics tests; its two synthetic round trips each net +$0.09. This is <strong>not performance evidence</strong>: ${paper.networkRequests} network requests, ${paper.authenticatedCalls} authenticated calls, ${paper.realOrders} real orders.</li><li>The offline forward processor passed synthetic timing/revision/settlement tests, but the checked-in forward ledger has zero real batches. Synthetic tests do not satisfy forward acceptance.</li></ul><p>${repo('scripts/kalshi/demo-trade.mjs')} · ${repo('scripts/strategy-lab/demo-trader.mjs')} · ${repo('scripts/session-1c3faa12/paper-harness.mjs')} · ${repo('scripts/session-1c3faa12/forward-ledger.mjs')}</p></section>
    <section><h2>Integration record</h2>${integration}<p class="muted">A created file or local test is not represented as a completed Actions run, deployment, PR, or external-app verification.</p></section>
    <section><h2>Audit trail</h2><p>${repo('scripts/session-1c3faa12/HYPOTHESIS.md', 'Hypothesis')} · ${repo('scripts/session-1c3faa12/protocol.json', 'Frozen protocol')} · ${repo('scripts/session-1c3faa12/causal-replay.mjs', 'Causal replay')} · ${repo('scripts/session-1c3faa12/FORWARD_INPUT.md', 'Forward input contract')} · ${repo('.github/workflows/session-1c3faa12.yml', 'Read-only workflow')}</p></section>`;

  const verification = `<h1>Verification and reproduction</h1><p>${badge('RUN 001 PRESERVED', 'pass')} ${badge('FORWARD EVIDENCE ABSENT', 'review')}</p>${commonDecision}
    <section><h2>Immutable output identity</h2><p>Build fails if any pinned input or original output hash changes. Any scored-run correction requires an erratum and retention of run 001.</p><div class="scroll"><table><thead><tr><th>Artifact</th><th>SHA-256</th><th>Check</th></tr></thead><tbody>${hashRows}</tbody></table></div><h3>Frozen input pins</h3><div class="scroll"><table><thead><tr><th>Input</th><th>SHA-256</th><th>Check</th></tr></thead><tbody>${pinRows}</tbody></table></div><p>Reconciled output rows: <strong>${trades.rowCount} trades</strong> and <strong>${reasons.rowCount} reason-ledger rows</strong> across all scenarios.</p></section>
    <section><h2>Reproduction commands</h2><pre>npm ci
npm run check
node scripts/session-1c3faa12/causal-replay.mjs --check
node scripts/session-1c3faa12/paper-harness.mjs --check
node scripts/session-1c3faa12/forward-ledger.mjs --check
node scripts/session-1c3faa12/build-report.mjs --check
node --test tests/session-1c3faa12-*.test.mjs
node --test tests/lab-demo-trade.test.mjs tests/demo-runner-safety.test.mjs
node --test scripts/strategy-lab/test.mjs</pre>${integration}</section>
    <section><h2>All frozen stress scenarios</h2><div class="scroll"><table><thead><tr><th>Interval</th><th>Scenario</th><th class="num">Fills</th><th class="num">Events</th><th class="num">Unfilled</th><th class="num">Cap skips</th><th class="num">Net</th></tr></thead><tbody>${scenarioRows}</tbody></table></div></section>
    <section><h2>Robustness diagnostics — not passing gates</h2><div class="scroll"><table><thead><tr><th>Interval</th><th class="num">Later events / net</th><th class="num">Bootstrap 95% low</th><th class="num">BH q</th><th class="num">Minimum LOEO remainder</th><th class="num">Max drawdown</th><th class="num">Missing marks</th></tr></thead><tbody>${diagnostics}</tbody></table></div><p>Hourly later split: 7 events / −$0.38; bootstrap lower −0.362547; minimum leave-one-event-out remainder −$2.58. Daily’s single-event bootstrap interval is degenerate and is not evidence of robust positive expectancy. Drawdown uses modeled liquidation marks; no threshold gate was registered.</p></section>
    <section><h2>V2 and execution verification</h2><div class="scroll"><table><thead><tr><th>Economic intent</th><th>Correct V2 YES-leg payload</th><th>Reason</th></tr></thead><tbody><tr><td>Buy YES at $0.90</td><td><code>side:"bid", price:"0.9000"</code></td><td>YES bid at YES price</td></tr><tr><td>Buy NO at $0.90</td><td><code>side:"ask", price:"0.1000"</code></td><td>Sell YES at complementary 1 − $0.90</td></tr><tr><td>Buy NO at $0.40</td><td><code>side:"ask", price:"0.6000"</code></td><td>Sell YES at complementary 1 − $0.40</td></tr></tbody></table></div><p>Sources: ${external('https://docs.kalshi.com/api-reference/orders/create-order-v2', 'Create Order V2')} and ${external('https://docs.kalshi.com/api-reference/market/get-market-orderbook', 'orderbook complement')}. Legacy order writes returned 410 Gone during documentation review; no legacy write is used as evidence. HTTP 201 is order acceptance, not proof of execution.</p></section>
    <section><h2>Forward and mock evidence boundary</h2><p>Checked-in forward status: <strong>${esc(forward.status)}</strong>; batches ${forward.batches.length}; observations ${forward.observations.length}; proposals ${forward.proposals.length}; paper fills ${forward.paperFills.length}; settlements ${forward.settlements.length}. The processor’s synthetic YES/NO tests verify mechanics only. The separate mock artifact reports ${paper.summary.cases} cases and deterministic cash reconciliation, with account balance ${paper.summary.accountBalance === null ? 'blank' : esc(paper.summary.accountBalance)} and account realized P&amp;L ${paper.summary.accountRealizedPnl === null ? 'blank' : esc(paper.summary.accountRealizedPnl)}.</p><p>${repo('data/session-1c3faa12/forward-ledger.json', 'Empty forward ledger')} · ${repo('data/session-1c3faa12/paper-mock-results.json', 'Mock mechanics artifact')} · ${repo('data/session-1c3faa12/integration-status.json', 'Machine-readable integration status')}</p></section>
    <section><h2>Official sources</h2><div class="scroll"><table><thead><tr><th>ID</th><th>URL</th><th>Use</th></tr></thead><tbody>${sourceRows}</tbody></table></div></section>`;

  const limitationItems = [...results.limitations, ...results.dataset.selectionLimitations,
    'The strategy and legacy full-sample results were reviewed before the protocol freeze; earlier/later splits are diagnostic, not pristine holdouts.',
    'Legacy results use 10 contracts, same-signal-bar close/ask fills, mixed intervals, and realized-exit drawdown; they are not directly comparable to this one-contract delayed-open replay.',
    'Fee outputs are modeled assumptions. Exhaustive current non-standard series coverage and per-order rounding-fee/rebate accumulation were not reconstructed from an account.',
    'The forward seal proves internal hash consistency only. It does not prove API origin, complete history, honest collectedAt, or independent provenance; raw public responses require integrator review.',
    'No public-snapshot collector is deployed by this audit. The workflow has no schedule and cannot provide continuous forward coverage or 24/7 operation.',
    'Synthetic +$0.09 mock round trips and synthetic forward tests demonstrate accounting/timing mechanics only and must never be aggregated with historical or real performance.',
    'Open paper positions are not closed performance. Settlement-hold P&L excludes taxes, funding, cash-flow timing, and other account effects.',
    'A supplied credential remains exposed in session material, unused, and awaiting owner rotation/revocation. No credential is reproduced in these pages.',
  ];
  const limitations = `<h1>Limitations and evidence boundaries</h1>${commonDecision}<section><h2>What this audit cannot establish</h2><ul>${limitationItems.map((item) => `<li>${esc(item)}</li>`).join('')}</ul></section>
    <section><h2>Data availability and causal execution</h2><p>Compact candles omit some explicit open fields when open equals close. Missing opens are treated as unavailable rather than substituted with closes, so simulated fill availability is conservative and incomplete. Candle opens still do not establish depth, queue position, quote freshness, or a real fill.</p><p>Forward processing records the actual delayed quote-observation time as paper entry and requires settlement after that time. Missing first books, stale signals/quotes, insufficient depth, history revisions, and ordering conflicts fail closed or block acceptance.</p><p>${repo('scripts/session-1c3faa12/FORWARD_INPUT.md', 'Sealed input and timing contract')} · ${external('https://docs.kalshi.com/api-reference/market/get-market-candlesticks', 'Candlestick reference')}</p></section>
    <section><h2>Fees and account reconstruction</h2><p>The general fee schedule and rounding documentation were reviewed, but the repository override map is not exhaustive. In particular, <code>KXSUPERBOWLHEADLINE</code> was observed with multipliers 1/1 while absent from the repository override map; this is a coverage flag, not a claim that every series was reviewed. Direct/non-direct balance precision and rounding fees/rebates require account-level reconciliation.</p><p>${external('https://kalshi.com/docs/kalshi-fee-schedule.pdf', 'Official fee schedule PDF')} · ${external('https://docs.kalshi.com/getting_started/fee_rounding.md', 'Official fee rounding')} · ${external('https://kalshi.com/fee-schedule', 'Non-standard series index')}</p></section>
    <section><h2>Integration and operations</h2>${integration}<p>GitHub Actions schedules can be delayed and queued jobs dropped under high load; this workflow intentionally defines no schedule. ${external('https://github.com/github/docs/blob/main/data/reusables/actions/schedule-delay.md', 'GitHub schedule-delay note')}.</p><p>GitHub's PR rollup separately records automatic Vercel build-rate-limit contexts; no direct Vercel deployment or setting was changed or verified. The unrelated legacy session failure is retained in the evidence table and is not hidden or counted as a passing check. No external-app writes, authenticated Kalshi reads, real orders, actual fills, or production deployment are claimed.</p></section>`;

  const flaggedRows = [
    ['BLOCKER', 'No proven profitable strategy', 'All cohorts remain insufficient; overall headline is NO_STRATEGY_PROVEN_PROFITABLE.', 'Do not deploy or advertise returns.', repo('data/session-1c3faa12/results.json', 'results.json')],
    ['BLOCKER', 'No post-freeze forward evidence', 'Zero sealed real batches; no interval has 30 closed forward events or a passing forward bootstrap.', 'Collect independently reviewable post-freeze public snapshots; retain raw responses.', repo('data/session-1c3faa12/forward-ledger.json', 'forward-ledger.json')],
    ['BLOCKER', 'Exposed supplied credential', 'Unused; owner rotation/revocation is still required.', 'Rotate/revoke through the owner; never commit or paste the replacement here.', repo('scripts/kalshi/demo-trade.mjs', 'fail-closed demo path')],
    ['HIGH', 'Legacy V2 price/side defect', 'Economic NO prices must be complemented into YES-leg ask prices; legacy writes are gone.', 'Use corrected normalization and response-schema tests; never infer fill from HTTP 201.', external('https://docs.kalshi.com/api-reference/orders/create-order-v2', 'Create V2')],
    ['HIGH', 'Incomplete fee/account reconciliation', 'Modeled fees are not exact account reconstruction; non-standard series review is incomplete.', 'Reconcile series multipliers, six-decimal fees, rounding accumulators, rebates, and fills.', external('https://docs.kalshi.com/getting_started/fee_rounding.md', 'Fee rounding')],
    ['HIGH', 'Pre-freeze strategy review', 'Chronological splits are not pristine holdouts; BH covers only three replay cohorts.', 'Use genuinely unseen forward data and broader review-aware multiplicity control.', repo('scripts/session-1c3faa12/HYPOTHESIS.md', 'Hypothesis registration')],
    ['MEDIUM', 'Fragile isolated daily positive', 'One +$0.03 event disappears under slippage and extra delay; LOEO remainder is zero.', 'Do not generalize from one event.', repo('data/session-1c3faa12/results.json', 'Daily scenarios')],
    ['MEDIUM', 'Drawdown mark gaps', 'Hourly base has 14 missing marks; observed-only sensitivity differs and no threshold gate was registered.', 'Obtain valid liquidation bids and pre-register a drawdown gate before acceptance.', repo('scripts/session-1c3faa12/protocol.json', 'Drawdown protocol')],
    ['MEDIUM', 'Seal is not provenance', 'Owner-supplied historyComplete and collectedAt cannot be verified by hashing alone.', 'Independently review original API responses and collection logs before scoring.', repo('scripts/session-1c3faa12/FORWARD_INPUT.md', 'Trust boundary')],
    ['INTEGRATION', 'Actions / legacy / Pages / PR / Vercel', `Audit ${status.workflow.status}; legacy ${status.workflow.legacyEvaluate?.conclusion || 'NOT_RUN'}; ${status.pages.status}; PR ${status.pullRequest.state}; Vercel ${status.vercel.status}.`, 'The legacy owner must repair its stale evidence. Record Pages only after deployment and fetch; no direct Vercel operation is authorized.', repo('data/session-1c3faa12/integration-status.json', 'Integration status')],
    ['CONCURRENCY', 'Shared and concurrent work', 'Merged session 8e42d440 is distinct prior art; PR #187/#188/#189 ownership boundaries remain.', 'Preserve concurrent files and shared navigation; rebase/union only append-only coordination conflicts after review.', repo('COORDINATION.md', 'Coordination board')],
  ];
  const flagged = `<h1>Flagged review register</h1>${commonDecision}<section><h2>Open blockers and required actions</h2><div class="scroll"><table><thead><tr><th>Severity</th><th>Item</th><th>Observed issue</th><th>Required action</th><th>Source</th></tr></thead><tbody>${flaggedRows.map((row) => `<tr><td>${badge(row[0], row[0] === 'BLOCKER' ? 'fail' : 'review')}</td><td>${esc(row[1])}</td><td>${esc(row[2])}</td><td>${esc(row[3])}</td><td>${row[4]}</td></tr>`).join('')}</tbody></table></div></section><section><h2>Acceptance remains closed</h2><p class="danger"><strong>No paper or live acceptance is granted.</strong> Closing this register requires genuine forward evidence, robustness, fee/account reconciliation, independent integration review, and explicit source-linked evidence. This harness can never emit live-trading acceptance.</p></section>`;

  return {
    'index.html': layout('Executive acceptance audit', 'index.html', executive),
    'verification.html': layout('Verification', 'verification.html', verification),
    'limitations.html': layout('Limitations', 'limitations.html', limitations),
    'flagged.html': layout('Flagged review', 'flagged.html', flagged),
    'style.css': `${STYLE}\n`,
  };
}

function main() {
  const check = process.argv.includes('--check');
  const reports = buildReports();
  for (const [name, content] of Object.entries(reports)) {
    const file = path.join(OUT, name);
    if (check) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) throw new Error(`Stale report file: ${file}`);
    } else {
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(file, content);
    }
  }
  console.log(JSON.stringify({ ok: true, check, files: Object.keys(reports), headline: 'NO_STRATEGY_PROVEN_PROFITABLE', acceptedPaper: false, acceptedLive: false }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.stack || error); process.exitCode = 1; }
}
