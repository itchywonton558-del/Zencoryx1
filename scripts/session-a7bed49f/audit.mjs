#!/usr/bin/env node
// GitHub-only, offline acceptance audit for session a7bed49f.
// It replays committed inputs; it never calls Kalshi or another external app.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeHypothesis, groupEvents, net, runReplay } from '../efbd.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA_DIR = path.join(ROOT, 'data/session-a7bed49f');
const DOCS_DIR = path.join(ROOT, 'docs/session-a7bed49f');
const REPO = 'https://github.com/itchywonton558-del/Zencoryx1';
const SOURCE_REF = 'main';
const OFFICIAL = {
  demoEnv: 'https://docs.kalshi.com/getting_started/demo_env',
  environments: 'https://docs.kalshi.com/getting_started/api_environments',
  markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  events: 'https://docs.kalshi.com/api-reference/events/get-events',
  candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
  balance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
  positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
  orders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
  createOrder: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  feeSchedule: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
};

export function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function github(file, ref = SOURCE_REF) {
  return `${REPO}/blob/${ref}/${file}`;
}

function linkLabel(url) {
  if (!url.startsWith('http')) return 'audit JSON';
  if (url.includes('github.com')) return 'project source';
  if (url.includes('kalshi.com')) return 'official reference';
  return 'vendor reference';
}

function links(...urls) {
  return urls.filter(Boolean).map((url) => `<a href="${esc(url)}" title="${esc(url)}">${esc(linkLabel(url))}</a>`).join('<br>');
}

function money(value) {
  return Number.isFinite(value) ? value.toFixed(4) : '—';
}

function usd(value) {
  if (!Number.isFinite(value)) return '—';
  return value < 0 ? `-$${Math.abs(value).toFixed(4)}` : `$${value.toFixed(4)}`;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * q;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
}

/**
 * Independent sensitivity only: resample event clusters, then include every
 * trade in each selected cluster. This does not alter the frozen lab's gates.
 */
export function clusterBootstrap(trades, { seed = 7301, reps = 2000 } = {}) {
  const groups = [...groupEvents(trades).values()].map((group) => ({
    net: net(group),
    count: group.length,
  }));
  if (!groups.length || !trades.length) {
    return { method: 'event-cluster bootstrap sensitivity', clusters: 0, trades: 0, reps, seed, observedMean: null, bootstrapMean: null, ci95: [null, null] };
  }
  const random = mulberry32(seed);
  const means = [];
  for (let r = 0; r < reps; r++) {
    let total = 0;
    let count = 0;
    for (let i = 0; i < groups.length; i++) {
      const group = groups[Math.floor(random() * groups.length)];
      total += group.net;
      count += group.count;
    }
    means.push(total / count);
  }
  means.sort((a, b) => a - b);
  return {
    method: 'event-cluster bootstrap sensitivity (not the frozen gate)',
    clusters: groups.length,
    trades: trades.length,
    reps,
    seed,
    observedMean: net(trades) / trades.length,
    bootstrapMean: means.reduce((sum, value) => sum + value, 0) / reps,
    ci95: [quantile(means, 0.025), quantile(means, 0.975)],
  };
}

export function gateReview(hypothesis) {
  const entries = Object.entries(hypothesis.gates || {});
  const failedGates = entries.filter(([, passed]) => !passed).map(([name]) => name);
  return {
    gateCount: entries.length,
    allListedGatesPass: failedGates.length === 0,
    failedGates,
    note: 'Independent review of every gate present in the frozen result; this does not rewrite the frozen verdict.',
  };
}

function tradeRecord(hypothesis, trade) {
  return {
    hypothesis: hypothesis.id,
    category: { topic: trade.topic, side: trade.side, event: trade.kalshi_url },
    ts: trade.ts,
    ticker: trade.ticker,
    topic: trade.topic,
    side: trade.side,
    entry: trade.entry,
    fee: trade.fee,
    payout: trade.payout,
    net: trade.payout - trade.entry - trade.fee,
    marketSource: trade.source_url ?? trade.api_url,
    eventSource: trade.kalshi_url,
  };
}

function findings() {
  const lab = github('scripts/session-eed557b7/lab.mjs');
  const hypothesis = github('scripts/session-eed557b7/HYPOTHESIS.md');
  const workflow = github('.github/workflows/strategy-lab.yml');
  return [
    {
      id: 'A7-01', severity: 'high', status: 'needs review',
      title: 'Frozen bootstrap is trade-level, not event-clustered',
      evidence: 'The frozen pre-registration names an event-cluster bootstrap. The implementation at lab.mjs bootstrapMeanNet samples individual trades with trades[Math.floor(rand() * n)] and never groups by event.',
      manualAction: 'Owner should review the pre-registration/implementation mismatch. The A7 cluster bootstrap is a separate sensitivity, not a silent replacement.',
      sources: [lab, hypothesis],
      unverifiedValue: null,
    },
    {
      id: 'A7-02', severity: 'high', status: 'needs review',
      title: 'H-EED-2 percentile and “top tercile” wording disagree',
      evidence: 'topicVolThresholds uses quantile(vols, 0.75), which is a 75th-percentile/top-quartile cutoff; the frozen text repeatedly says top tercile/tercile 3.',
      manualAction: 'Choose and pre-register one definition before a revised test. No revised H-EED-2 result is claimed here.',
      sources: [lab, hypothesis],
      unverifiedValue: null,
    },
    {
      id: 'A7-03', severity: 'high', status: 'needs review',
      title: 'Frozen verdict helper does not enforce every listed gate',
      evidence: 'verdictOf receives n, net, topicGate, boot, perm, wf and stress, but not leaveOneTopicOut or filterRobustness. The latter gate is added after verdict calculation.',
      manualAction: 'Owner should make the verdict enforce all pre-registered gates or document why they are diagnostic only. A7 reports all-listed-gate status independently.',
      sources: [lab, hypothesis],
      unverifiedValue: null,
    },
    {
      id: 'A7-04', severity: 'medium', status: 'needs review',
      title: 'Missing-quote bars can be skipped by the swing scan',
      evidence: 'firstSwing leaves prevMid unchanged when a bar has an invalid midpoint, so a later valid bar can be compared with an older valid bar rather than the immediately preceding bar.',
      manualAction: 'Check whether this affects any current trade and require consecutive valid bars in a future pre-registered revision. No impact count is inferred.',
      sources: [lab, OFFICIAL.candles],
      unverifiedValue: null,
    },
    {
      id: 'A7-05', severity: 'high', status: 'unverified',
      title: 'Stocks, perps, futures and broad commodities are not verified',
      evidence: 'This GitHub-only replay contains binary event-contract simulations. It does not verify direct stock, perpetual, futures or broad commodity positions or inventory.',
      manualAction: 'Leave instrument values blank until an authorized official API/inventory check is performed. Do not equate event contracts with those instruments.',
      sources: [OFFICIAL.environments, OFFICIAL.markets, github('scripts/session-eed557b7/lab.mjs')],
      unverifiedValue: null,
    },
    {
      id: 'A7-06', severity: 'medium', status: 'unverified',
      title: '24/7 operation is not established',
      evidence: 'The reviewed workflows use schedules and push/manual triggers. A schedule is not a continuously running trading process, and schedule reliability is not proven by a green run.',
      manualAction: 'Verify a persistent runner and failure alerting before claiming 24/7 operation. Current continuous uptime value is blank.',
      sources: [workflow, github('.github/workflows/session-eed557b7.yml')],
      unverifiedValue: null,
    },
    {
      id: 'A7-07', severity: 'high', status: 'unverified',
      title: 'External documentation, live market data and account state were not fetched',
      evidence: 'This session used Git/gh and local offline replay only. Official non-GitHub URLs are supplied for manual review, not represented as freshly verified.',
      manualAction: 'Re-check official Kalshi documentation/API and authenticated Demo reads before execution. The exposed private key must be revoked/rotated first.',
      sources: [OFFICIAL.environments, OFFICIAL.balance, github('.github/workflows/session-a7bed49f.yml')],
      unverifiedValue: null,
    },
    {
      id: 'A7-08', severity: 'medium', status: 'needs review',
      title: 'Legacy FFE quote-audit fixture is stale after collector refresh',
      evidence: 'tests/session-ffe0fb23-quote-entry-audit.test.mjs fails because its frozen H-EED-1 alert is absent from the current data/live/alerts.json. The full npm run check does not include that legacy test.',
      manualAction: 'The FFE owner should rebase or deliberately archive the old n=7 fixture. Do not rewrite historical results just to make the test pass; this session left all FFE files untouched.',
      sources: [github('tests/session-ffe0fb23-quote-entry-audit.test.mjs'), github('scripts/session-ffe0fb23/quote-entry-audit.mjs'), github('data/live/alerts.json')],
      unverifiedValue: null,
    },
    {
      id: 'A7-09', severity: 'high', status: 'needs review',
      title: 'Concurrent 8e42d440 evidence is stale after live snapshot drift',
      evidence: 'The PR evaluate workflow failed in tests/session-8e42d440-acceptance.test.mjs: recorded input hashes no longer match refreshed live inputs, and an isolated site rebuild differs from the committed account page after a newer research snapshot. A7 does not modify those session files.',
      manualAction: 'The 8e42d440 owner should refresh its verification inputs and generated desk, or make its reproducibility checks explicitly snapshot-pinned. A7 validate and offline-audit checks are reported separately from this inherited failure.',
      sources: [github('tests/session-8e42d440-acceptance.test.mjs'), github('data/session-8e42d440/verification.json'), github('docs/session-8e42d440/account.html'), github('data/live/alerts.json')],
      unverifiedValue: null,
    },
  ];
}

function coverage() {
  return ['stocks', 'perpetuals (perps)', 'futures', 'broad commodities'].map((instrument) => ({
    instrument,
    observedValue: null,
    status: 'unverified',
    reason: 'No authorized official inventory/account response was fetched in this GitHub-only session; binary event contracts are not treated as this instrument.',
    sources: [OFFICIAL.environments, OFFICIAL.markets],
  }));
}

function tools() {
  return [
    { tool: 'GitHub', observed: 'used for git/gh, local checks, Actions and Pages metadata', limitation: 'No secret values or non-GitHub service state inspected.', sources: [REPO, 'https://docs.github.com/en/pages'] },
    { tool: 'Vercel', observed: null, limitation: 'Not queried under the GitHub-only instruction; deployment health and settings are unverified.', sources: ['https://vercel.com/docs'] },
    { tool: 'Supabase', observed: null, limitation: 'Not queried; schema, functions, data and secrets are unverified.', sources: ['https://supabase.com/docs'] },
    { tool: 'Linear', observed: null, limitation: 'Not queried; no issue or project was created or changed.', sources: ['https://linear.app/docs'] },
    { tool: 'Notion', observed: null, limitation: 'Not queried; no page was read or changed.', sources: ['https://developers.notion.com/reference/intro'] },
    { tool: 'Google Docs', observed: null, limitation: 'Not queried; no document was read or changed.', sources: ['https://developers.google.com/workspace/docs/api/how-tos/overview'] },
    { tool: 'Google Sheets', observed: null, limitation: 'Not queried; no spreadsheet was read or changed.', sources: ['https://developers.google.com/workspace/sheets/api/guides/concepts'] },
  ];
}

export function buildAudit(results, { inputCommit = '', workingTreeDirty = false } = {}) {
  const hypotheses = results.hypotheses.map((hypothesis) => {
    const analysis = analyzeHypothesis(hypothesis);
    return {
      id: hypothesis.id,
      name: hypothesis.name,
      frozenVerdict: hypothesis.verdict,
      n: hypothesis.base.n,
      net: hypothesis.base.net,
      eventCount: analysis.eventGroups.length,
      allListedGatesPass: analysis.allListedGatesPass,
      failedGates: analysis.failedGates,
      gateReview: gateReview(hypothesis),
      clusterBootstrap: clusterBootstrap(hypothesis.trades || []),
      stress: {
        firstPerEventNet: analysis.firstNet,
        highestNetEvent: analysis.highestNetEvent,
        withoutHighestNetEvent: analysis.withoutHighestNetEvent,
      },
      trades: (hypothesis.trades || []).map((trade) => tradeRecord(hypothesis, trade)),
      profitabilityClaim: 'not_demonstrated',
    };
  });
  return {
    schema: 'zencoryx-a7bed49f-audit-v1',
    replayGeneratedIso: results.generatedIso,
    inputCommit,
    workingTreeDirty,
    githubOnly: true,
    externalApiCalls: 0,
    ordersPlaced: 0,
    officialDocsFetched: false,
    inputHashes: results.inputs || [],
    hypotheses,
    findings: findings(),
    coverage: coverage(),
    tools: tools(),
    boundaries: {
      historicalReplay: 'committed Demo inputs; not a forward test or account return',
      paperTrades: 'separate paper/simulated records; not exchange fills',
      actualDemoAccount: null,
      directInstrumentCoverage: null,
      continuous24x7: null,
      causalNewsAttribution: null,
    },
    officialReferences: OFFICIAL,
  };
}

const CSS = `:root{color-scheme:light;--ink:#172033;--muted:#637189;--line:#dce4ee;--paper:#f5f8fc;--card:#fff;--blue:#195bb8;--amber:#875600;--red:#9b3434;--green:#176244}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}a{color:var(--blue);text-underline-offset:3px}.wrap{width:min(1180px,calc(100% - 32px));margin:0 auto}.top{padding:16px 0;border-bottom:1px solid var(--line);background:#fff}.nav{display:flex;flex-wrap:wrap;gap:14px;align-items:center}.nav .brand{font-weight:800;color:var(--ink);text-decoration:none;margin-right:auto}.nav a{font-size:14px}.hero{padding:38px 0 24px}.eyebrow{font-size:12px;letter-spacing:.1em;text-transform:uppercase;font-weight:800;color:var(--blue)}h1{font-size:clamp(32px,5vw,48px);line-height:1.08;margin:10px 0 14px;letter-spacing:-.035em}.lede{max-width:900px;font-size:18px;color:var(--muted)}main{padding-bottom:50px}.notice{border:1px solid #efcf8b;background:#fff5dc;color:#5a410d;border-radius:12px;padding:15px 18px;margin:0 0 22px}.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:21px;margin:16px 0}.card h2{font-size:21px;margin:0 0 8px}.card p{color:var(--muted)}.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}.kpi{background:#fff;border:1px solid var(--line);border-radius:12px;padding:15px}.metric{display:block;font-size:27px;font-weight:850}.metric-label{font-size:13px;color:var(--muted)}.table-wrap{overflow-x:auto;margin-top:14px}table{width:100%;border-collapse:collapse;min-width:760px;font-size:14px}th,td{padding:11px 12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}th{font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);background:#f8fafd}td small{display:block;color:var(--muted);margin-top:4px}.source a{display:block;margin:0 0 5px;overflow-wrap:anywhere}.status{display:inline-block;padding:3px 8px;border-radius:999px;font-size:12px;font-weight:750;white-space:nowrap}.ok{background:#eaf8f1;color:var(--green)}.warn{background:#fff5dc;color:var(--amber)}.bad{background:#fff0ef;color:var(--red)}.neutral{background:#eef2f7;color:#59677b}.pill-row{display:flex;flex-wrap:wrap;gap:9px;margin-top:14px}.pill{display:inline-block;padding:8px 11px;border:1px solid var(--line);border-radius:999px;background:#fff;text-decoration:none;font-size:13px}.code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em;background:#f0f3f7;padding:2px 5px;border-radius:4px;overflow-wrap:anywhere}.foot{border-top:1px solid var(--line);padding:18px 0 28px;color:var(--muted);font-size:13px}@media(max-width:720px){.nav .brand{width:100%}.card{padding:16px}}`;

function layout(title, body, active = '') {
  const nav = [
    ['index.html', 'Summary'], ['verification.html', 'Verification'], ['trades.html', 'Trade ledger'],
    ['flagged.html', 'Flagged for Review'], ['limitations.html', 'Limitations'],
  ].map(([href, label]) => `<a href="${href}"${active === href ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="GitHub-only A7 strategy replay acceptance audit"><title>${esc(title)} · A7 acceptance review</title><style>${CSS}</style></head><body>
  <div class="top"><nav class="nav wrap" aria-label="A7 report navigation"><a class="brand" href="../../index.html">Zencoryx · A7 review</a>${nav}<a href="../../reports/efbd.html">Fade report</a></nav></div>
  <header class="hero wrap"><div class="eyebrow">GitHub-only · offline replay · 18 December 2026</div><h1>${esc(title)}</h1><p class="lede">Historical Demo evidence, robustness critique and explicit verification boundaries. No orders, credentials, external app writes or non-GitHub API calls.</p></header>
  <main class="wrap">${body}</main><footer class="foot"><div class="wrap">No profitability claim · <a href="flagged.html">Flagged for Review</a> · <a href="../../COORDINATION.md">Coordination log</a></div></footer></body></html>`;
}

function table(headers, rows) {
  const body = Array.isArray(rows) ? rows.join('') : rows;
  return `<div class="table-wrap"><table><thead><tr>${headers.map((header) => `<th scope="col">${esc(header)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function hypothesisRows(audit) {
  return audit.hypotheses.map((h) => `<tr><td><strong>${esc(h.id)}</strong><small>${esc(h.name)}</small></td><td><span class="status ${h.frozenVerdict === 'ROBUST' ? 'ok' : 'warn'}">${esc(h.frozenVerdict)}</span></td><td>${h.n}</td><td>${usd(h.net)}</td><td>${h.eventCount}</td><td>${h.clusterBootstrap.ci95[0] === null ? '—' : `${usd(h.clusterBootstrap.ci95[0])} to ${usd(h.clusterBootstrap.ci95[1])}`}<small>independent event-cluster sensitivity</small></td><td>${h.allListedGatesPass ? '<span class="status ok">all present gates pass</span>' : `<span class="status bad">failed: ${esc(h.failedGates.join(', '))}</span>`}</td><td class="source">${links('../../data/session-a7bed49f/replay.json', github('scripts/session-eed557b7/lab.mjs'), OFFICIAL.feeSchedule)}</td></tr>`);
}

function renderIndex(audit) {
  const tradeCount = audit.hypotheses.reduce((sum, h) => sum + h.n, 0);
  const robust = audit.hypotheses.filter((h) => h.frozenVerdict === 'ROBUST' && h.allListedGatesPass).length;
  const body = `<aside class="notice" role="note"><strong>Security and execution boundary.</strong> The Demo private key supplied in the request is treated as exposed and was not copied or used. Revoke/rotate it before authenticated work. This audit placed <strong>0 orders</strong> and made <strong>0 external API calls</strong>.</aside>
  <section class="card"><h2>Executive summary</h2><p>The frozen fade hypotheses were replayed offline from the current committed inputs. The replay is historical simulation, not a forward test, actual Demo-account performance, or proof of profitability. The independent audit adds event-cluster bootstrap sensitivity and checks every gate present in the frozen result.</p><p><strong>No strategy is promoted.</strong> Methodological mismatches in the frozen lab are published for owner review rather than silently changing a pre-registered test. Stocks, perps, futures and broad commodities remain blank/unverified.</p><div class="kpis"><div class="kpi"><span class="metric">${audit.hypotheses.length}</span><span class="metric-label">frozen hypotheses replayed</span></div><div class="kpi"><span class="metric">${tradeCount}</span><span class="metric-label">historical simulated decisions</span></div><div class="kpi"><span class="metric">${robust}</span><span class="metric-label">fully gate-passing ROBUST labels</span></div><div class="kpi"><span class="metric">0</span><span class="metric-label">verified direct instrument/account coverage</span></div></div></section>
  <section class="card"><h2>Strategy evidence</h2><p>Net values are historical simulation after the frozen fee model. The cluster interval is a separate sensitivity and does not replace the frozen verdict.</p>${table(['Hypothesis', 'Frozen verdict', 'N', 'Net USD', 'Events', 'Cluster 95% interval', 'Gate review', 'Sources'], hypothesisRows(audit))}</section>
  <section class="card"><h2>Review path</h2><p>Use the categorized ledger to inspect individual simulated decisions, then review the methodological flags and connected-tool limitations.</p><div class="pill-row"><a class="pill" href="verification.html">Verification &amp; provenance →</a><a class="pill" href="trades.html">Categorized trade ledger →</a><a class="pill" href="flagged.html">Flagged for Review →</a><a class="pill" href="limitations.html">Connected-tool limitations →</a><a class="pill" href="../../reports/efbd.html">Fade stress report →</a></div></section>`;
  return layout('Evidence before execution', body, 'index.html');
}

function renderVerification(audit) {
  const inputRows = audit.inputHashes.map((input) => `<tr><td><code>${esc(input.path)}</code></td><td><code>${esc(input.sha256)}</code></td><td>${input.bytes}</td><td class="source">${links(github(input.path))}</td></tr>`).join('');
  const gateRows = audit.hypotheses.map((h) => `<tr><td>${esc(h.id)}</td><td>${h.gateReview.gateCount}</td><td>${h.allListedGatesPass ? 'yes' : 'no'}</td><td>${esc(h.failedGates.join(', ') || 'none')}</td><td class="source">${links(github('scripts/session-eed557b7/lab.mjs'), '../../data/session-a7bed49f/replay.json')}</td></tr>`).join('');
  const boundaryRows = [
    ['Repository code and inputs', 'inspected locally', 'Project source links identify the exact files and input hashes.', github('scripts/session-eed557b7/lab.mjs')],
    ['Official external documentation', 'not fetched', 'Manual-review links only; no current external claim is verified.', OFFICIAL.environments],
    ['Actual Demo balance / fills', '—', 'Unverified; no authenticated request was made.', OFFICIAL.balance],
    ['Direct stocks / perps / futures / commodities', '—', 'Unverified; binary event contracts are not substituted.', OFFICIAL.markets],
    ['Orders placed by this session', '0', 'Offline replay only; no order route was invoked.', github('.github/workflows/session-a7bed49f.yml')],
  ].map(([area, value, note, source]) => `<tr><td>${esc(area)}</td><td>${esc(value)}</td><td>${esc(note)}</td><td class="source">${links(source)}</td></tr>`).join('');
  const body = `<section class="card"><h2>Input provenance</h2><p>Each hash comes from the fresh frozen-lab replay. A hash identifies repository content; it does not prove a live external response.</p>${table(['Input', 'SHA-256', 'Bytes', 'Project source'], inputRows)}</section>
  <section class="card"><h2>All-listed-gate review</h2><p>This is an independent check of the gates present in each frozen result. It does not rewrite the frozen verdict or create a new strategy.</p>${table(['Hypothesis', 'Listed gates', 'All pass', 'Failed gates', 'Sources'], gateRows)}</section>
  <section class="card"><h2>Verification boundary</h2><p>Blank values are intentional. They are flagged rather than inferred.</p>${table(['Area', 'Observed value', 'Interpretation', 'Source / manual review'], boundaryRows)}</section>`;
  return layout('Verification & provenance', body, 'verification.html');
}

function renderTrades(audit) {
  const rows = audit.hypotheses.flatMap((h) => h.trades).sort((a, b) => (a.hypothesis.localeCompare(b.hypothesis)) || (a.ts - b.ts) || a.ticker.localeCompare(b.ticker));
  const bodyRows = rows.map((trade) => `<tr><td>${esc(trade.hypothesis)}</td><td><time datetime="${esc(new Date(trade.ts * 1000).toISOString())}">${esc(new Date(trade.ts * 1000).toISOString().slice(0, 16))} UTC</time></td><td><a href="${esc(trade.marketSource)}">${esc(trade.ticker)}</a><small>${esc(trade.topic)} · ${esc(trade.side)}</small></td><td><a href="${esc(trade.eventSource)}">event</a></td><td>${money(trade.entry)}</td><td>${money(trade.fee)}</td><td>${money(trade.payout)}</td><td>${money(trade.net)}</td><td class="source">${links('../../data/session-a7bed49f/replay.json')}</td></tr>`).join('');
  const body = `<section class="card"><h2>Categorized historical decisions</h2><p>Each row is one frozen-lab simulated decision, grouped by hypothesis, topic and side. It is not an exchange fill. Missing values are not filled in.</p>${table(['Hypothesis', 'Entry time', 'Market / category', 'Event', 'Entry', 'Fee', 'Payout', 'Net USD', 'Audit source'], bodyRows || '<tr><td colspan="9">No resolved trades.</td></tr>')}</section>`;
  return layout('Categorized trade ledger', body, 'trades.html');
}

function renderFlagged(audit) {
  const rows = audit.findings.map((finding) => `<tr id="${esc(finding.id)}"><td><strong>${esc(finding.id)}</strong><small>${esc(finding.severity)} · ${esc(finding.status)}</small></td><td><strong>${esc(finding.title)}</strong></td><td>${esc(finding.evidence)}</td><td>${esc(finding.manualAction)}${finding.status === 'unverified' ? '<small>Unverified value: —</small>' : ''}</td><td class="source">${links(...finding.sources)}</td></tr>`).join('');
  const coverageRows = audit.coverage.map((item) => `<tr><td>${esc(item.instrument)}</td><td>—</td><td><span class="status warn">unverified</span></td><td>${esc(item.reason)}</td><td class="source">${links(...item.sources)}</td></tr>`).join('');
  const body = `<aside class="notice" role="alert"><strong>Manual review required.</strong> These items do not block publication of this evidence report, but they block any claim of verified live-account performance, full instrument coverage, continuous operation, or strategy profitability.</aside>
  <section class="card"><h2>Open findings</h2>${table(['ID / status', 'Finding', 'Evidence inspected', 'Manual action / unresolved value', 'Sources'], rows)}</section>
  <section class="card"><h2>Instrument coverage · blank + flagged</h2><p>No value is inferred from ticker names or from binary event contracts.</p>${table(['Instrument', 'Observed value', 'Status', 'Reason', 'Official manual reference'], coverageRows)}</section>`;
  return layout('Flagged for Review', body, 'flagged.html');
}

function renderLimitations(audit) {
  const toolRows = audit.tools.map((tool) => `<tr><td><strong>${esc(tool.tool)}</strong></td><td>${tool.observed === null ? '—' : esc(tool.observed)}</td><td>${esc(tool.limitation)}</td><td class="source">${links(...tool.sources)}</td></tr>`).join('');
  const operationRows = [
    ['24/7 trading bot', '—', 'Scheduled GitHub workflows are not continuous operation; persistent uptime and failure alerting are unverified.', github('.github/workflows/strategy-lab.yml')],
    ['Live charts + event links', 'implemented in repository; current browser behavior not tested', 'Candidate headlines are context, not proven causes. Keep quote age and timestamped issuer links visible.', github('docs/kalshi-live/app.js')],
    ['Paper / simulated trades', 'separate historical/paper records', 'Do not reconcile paper P&L with actual Demo fills without a signed account ledger.', github('scripts/session-eed557b7/paper-run.mjs')],
    ['Actual Demo account', '—', 'No authenticated balance, positions, fills or orders were read in this session.', OFFICIAL.balance],
    ['Connected tools', 'GitHub only', 'Vercel, Supabase, Linear, Notion, Google Docs and Google Sheets were not queried; absence of a query is not a health claim.', REPO],
  ].map(([area, value, note, source]) => `<tr><td>${esc(area)}</td><td>${esc(value)}</td><td>${esc(note)}</td><td class="source">${links(source)}</td></tr>`).join('');
  const body = `<section class="card"><h2>Connected-tool limitations · manual review</h2><p>Only GitHub was used for this session. “Not queried” does not mean disconnected, unhealthy, configured or deployed.</p>${table(['Tool', 'This session', 'Limitation / next review', 'Reference'], toolRows)}</section>
  <section class="card"><h2>Operating limitations</h2>${table(['Area', 'Observed value', 'Limitation', 'Source'], operationRows)}</section>
  <section class="card"><h2>Suggestions for a more live, interactive site</h2><ul><li>Show snapshot/quote age and failed-feed state next to every live chart.</li><li>Attach timestamped issuer releases and official event links as candidate context, never as proven causation.</li><li>Keep historical replay, paper trades and actual Demo fills in separate ledgers with explicit labels.</li><li>Add persistent runner health and failure alerts before claiming 24/7 operation.</li></ul></section>`;
  return layout('Connected tools & operating limits', body, 'limitations.html');
}

export function renderPages(audit) {
  return {
    'index.html': renderIndex(audit),
    'verification.html': renderVerification(audit),
    'trades.html': renderTrades(audit),
    'flagged.html': renderFlagged(audit),
    'limitations.html': renderLimitations(audit),
  };
}

function isMain() {
  return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

export function main() {
  const committedPath = path.join(ROOT, 'data/session-eed557b7/results.json');
  const committed = JSON.parse(readFileSync(committedPath, 'utf8'));
  // Pin the lab clock to the committed result so repeated offline audits are
  // comparable while still allowing current input hashes to change.
  const results = runReplay({ now: committed.generatedAt });
  const inputCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const workingTreeDirty = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim().length > 0;
  const audit = buildAudit(results, { inputCommit, workingTreeDirty });
  mkdirSync(DATA_DIR, { recursive: true });
  mkdirSync(DOCS_DIR, { recursive: true });
  writeFileSync(path.join(DATA_DIR, 'replay.json'), `${JSON.stringify(audit, null, 2)}\n`);
  const pages = renderPages(audit);
  for (const [file, html] of Object.entries(pages)) writeFileSync(path.join(DOCS_DIR, file), html);
  console.log(`Wrote ${path.relative(ROOT, path.join(DATA_DIR, 'replay.json'))} and ${Object.keys(pages).length} A7 report pages.`);
  for (const hypothesis of audit.hypotheses) {
    console.log(`${hypothesis.id}: frozen=${hypothesis.frozenVerdict}, n=${hypothesis.n}, net=${usd(hypothesis.net)}, events=${hypothesis.eventCount}, allListedGatesPass=${hypothesis.allListedGatesPass}`);
  }
}

if (isMain()) main();
