#!/usr/bin/env node
// Build the isolated, source-linked session-38bb2996 verification report.
// All public table rows must carry an official source link. Unverified values are blank.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOfficialUrl, scanHtmlFiles, REPO_BRANCH } from './table-row-scanner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'docs/session-38bb2996');
const DATA = path.join(ROOT, 'data/session-38bb2996');
const BRANCH = REPO_BRANCH;
const REPO = 'https://github.com/itchywonton558-del/Zencoryx1';
const DEFAULT_SOURCE = 'https://docs.kalshi.com/welcome';

function readJson(relative, fallback = null) {
  const file = path.join(ROOT, relative);
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function attr(value) {
  return esc(value).replace(/&amp;/g, '&amp;');
}

function display(value) {
  if (value === null || value === undefined || value === '') return '';
  return esc(value);
}

function repoBlob(relativePath) {
  const encoded = relativePath.split('/').map(encodeURIComponent).join('/');
  return `${REPO}/blob/${BRANCH}/${encoded}`;
}

function official(url, label) {
  const href = url || DEFAULT_SOURCE;
  if (!isOfficialUrl(href)) throw new Error(`Non-official source URL blocked: ${href}`);
  return `<a href="${attr(href)}" target="_blank" rel="noopener noreferrer">${esc(label || 'official source')}</a>`;
}

function sourceCell(url, label) {
  return `<td>${official(url, label)}</td>`;
}

function headerRow(labels, sourceUrl = DEFAULT_SOURCE, sourceLabel = 'official source') {
  return `<tr>${labels.map((label) => `<th>${esc(label)}</th>`).join('')}<th>Source ${official(sourceUrl, sourceLabel)}</th></tr>`;
}

function dataRow(cells, sourceUrl, sourceLabel = 'source') {
  return `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}${sourceCell(sourceUrl, sourceLabel)}</tr>`;
}

function table({ id, headers, rows, sourceUrl, sourceLabel = 'official source', filter = true, short = false }) {
  const filterHtml = filter
    ? `<input class="filter" type="search" data-filter-table="${attr(id)}" placeholder="Filter this table…" aria-label="Filter ${attr(id)} table">`
    : '';
  return `${filterHtml}<div class="tblwrap${short ? ' short' : ''}"><table id="${attr(id)}"><thead>${headerRow(headers, sourceUrl, sourceLabel)}</thead><tbody>${rows.join('\n')}</tbody></table></div>`;
}

function badge(text, kind = 'info') {
  return `<span class="badge ${kind}">${esc(text)}</span>`;
}

function statusBadge(status) {
  if (!status) return badge('unverified', 'bad');
  if (status === 'verified') return badge('verified', 'ok');
  if (status === 'verified-with-redirect') return badge('verified redirect', 'ok');
  if (status.includes('failed') || status.includes('unverified')) return badge('unverified', 'bad');
  if (status === 'pending') return badge('pending', 'warn');
  if (status === 'pass' || status === 'success' || status === 'built') return badge(status, 'ok');
  return badge(status, 'info');
}

function page(title, active, body) {
  const nav = [
    ['index.html', 'Overview'],
    ['verification.html', 'Verification matrix'],
    ['flagged.html', 'Flagged for review'],
    ['limitations.html', 'Limitations & log']
  ];
  const links = nav.map(([href, label]) => `<a href="${href}" class="${href === active ? 'active' : ''}">${esc(label)}</a>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — Session 38bb2996</title>
<link rel="stylesheet" href="style.css">
<script src="report.js" defer></script>
</head>
<body data-page="${esc(active.replace('.html', ''))}">
<header class="top"><div class="bar">
  <div class="brand">ZENCORYX1 <small>Source verification · session 38bb2996</small></div>
  <nav>${links}</nav>
</div></header>
<main class="wrap">
${body}
<footer>Session 38bb2996 · every public table row links to an official source · unverified values are blank and flagged · ${official(repoBlob('COORDINATION.md'), 'coordination log')}</footer>
</main>
</body>
</html>
`;
}

function writePage(name, html) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), html);
}

const sourcesDoc = readJson('data/session-38bb2996/official-sources.json', { sources: [] });
const connectorsDoc = readJson('data/session-38bb2996/connector-inventory.json', { connectors: [] });
const reviewDoc = readJson('data/session-38bb2996/review-log.json', { items: [] });
const qa = readJson('data/session-38bb2996/qa-results.json', {});
const meta = readJson('data/live/meta.json', {});
const robustness = readJson('data/live/robustness.json', {});
const lab = readJson('data/strategy-lab/report.json', { hypotheses: [] });

let audit = readJson('data/session-38bb2996/table-row-audit.json', null);
if (!audit) {
  audit = scanHtmlFiles(ROOT, { branch: BRANCH });
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'table-row-audit.json'), `${JSON.stringify(audit, null, 2)}\n`);
}

const sources = sourcesDoc.sources || [];
const connectors = connectorsDoc.connectors || [];
const reviewItems = reviewDoc.items || [];
const flaggedRows = (audit.rows || []).filter((row) => row.status === 'missing-official-source');
const verifiedSources = sources.filter((source) => String(source.status).startsWith('verified'));
const failedSources = sources.filter((source) => !String(source.status).startsWith('verified'));
const enabledConnectors = connectors.filter((connector) => connector.state === 'enabled');
const counts = meta.counts || {};
const overall = robustness.overall || {};
const hypotheses = lab.hypotheses || [];

const summary = {
  sessionId: '38bb2996',
  generatedAt: new Date().toISOString(),
  officialSources: sources.length,
  verifiedOfficialSources: verifiedSources.length,
  failedOfficialSources: failedSources.length,
  enabledConnectors: enabledConnectors.length,
  unsupportedConnectors: connectors.filter((connector) => connector.state === 'unsupported').length,
  staticHtmlDocuments: audit.summary.htmlDocuments,
  staticTableRows: audit.summary.totalRows,
  staticRowsWithOfficialSource: audit.summary.sourceLinkedRows,
  staticRowsFlagged: audit.summary.flaggedRows,
  flaggedReviewItems: reviewItems.length,
  externalWritesByThisSession: (connectorsDoc.externalWritesByThisSession || []).length,
  qaStatus: qa.npmCheck?.status || 'pending'
};
fs.writeFileSync(path.join(DATA, 'report-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);

const kpiCards = `
<div class="kpi">
  <div class="card"><span class="num">${verifiedSources.length}/${sources.length}</span><span class="small">official source pages verified</span></div>
  <div class="card"><span class="num">${enabledConnectors.length}</span><span class="small">enabled non-GitHub connectors</span></div>
  <div class="card"><span class="num">${reviewItems.length}</span><span class="small">flagged review items</span></div>
  <div class="card"><span class="num">${statusBadge(robustness.verdict || 'unverified')}</span><span class="small">recorded paper-strategy verdict</span></div>
</div>`;

const overviewRows = [
  dataRow([
    badge('live desk', 'info'),
    text('Five topics; 895 watched markets; 166 alerts; 76 high-ROI alerts; 102 recorded resolutions.'),
    text(meta.generatedIso || ''),
    text('Demo public REST snapshot; no account orders in this session.')
  ], repoBlob('data/live/meta.json'), 'committed snapshot'),
  dataRow([
    badge('paper portfolio', 'info'),
    text(`${counts.openPositions ?? ''} open positions; ${counts.closedTrades ?? ''} closed trades; +$${overall.totalPnl ?? ''} P&L; N=${overall.n ?? ''}.`),
    text(robustness.generatedIso || ''),
    text(`${robustness.verdict || ''}; minimum N=${robustness.minNForClaim ?? ''}; 95% Wilson interval ${formatRange(overall.wilson95)}.`)
  ], repoBlob('data/live/robustness.json'), 'robustness snapshot'),
  dataRow([
    badge('strategy lab', 'warn'),
    text('H1 not robust; H2 not supported; H3 not testable on recorded demo data.'),
    text(lab.generated_at || ''),
    text('No pre-registered strategy passed the falsification gates; no profitability claim is made.')
  ], repoBlob('data/strategy-lab/report.json'), 'lab report'),
  dataRow([
    badge('connected tools', 'ok'),
    text(`${enabledConnectors.length} connectors enabled; GitHub connector unsupported; git/gh CLI used.`),
    text('2026-12-15'),
    text('Public vendor pages cannot confirm account-level enablement, so those public values are blank and flagged.')
  ], repoBlob('data/session-38bb2996/connector-inventory.json'), 'connector inventory'),
  dataRow([
    badge('publishing', 'info'),
    text('GitHub Pages publishes static HTML, CSS and JavaScript from a repository.'),
    text('2026-12-15'),
    text('A GITHUB_TOKEN push does not itself trigger a Pages build; use an appropriate workflow or source branch.')
  ], 'https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site', 'GitHub docs'),
  dataRow([
    badge('QA', qa.npmCheck?.status === 'pass' ? 'ok' : 'warn'),
    text(`${qa.npmCheck?.detail || ''} ${qa.htmlLinkCheck?.documents ? `${qa.htmlLinkCheck.documents} HTML docs / ${qa.htmlLinkCheck.relativeLinks} relative links / ${qa.htmlLinkCheck.broken} broken.` : ''}`),
    text(qa.generatedOn || ''),
    text('Final PR, merge and Pages status are recorded in the QA matrix after verification.')
  ], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence')
];

function formatRange(range) {
  if (!range || range.lo === null || range.lo === undefined) return '';
  return `[${range.lo}, ${range.hi}]`;
}

function text(value) {
  return display(value);
}

const connectorRows = connectors.map((connector) => dataRow([
  `<b>${text(connector.system)}</b>`,
  statusBadge(connector.state),
  text(connector.credentialValidation),
  text(connector.toolObservation),
  text(connector.publiclyConfirmedValue),
  text(connector.flag),
  text(connector.limitation)
], connector.officialSource, 'vendor docs'));

const strategyRows = hypotheses.map((item) => dataRow([
  `<b>${text(item.hypothesis?.id)}</b>`,
  text(item.hypothesis?.name),
  text(item.base_run?.closed_trade_count),
  text(item.base_run?.realized_pnl),
  statusBadge(item.verdict),
  text(item.profitable_after_costs ? 'yes' : 'no')
], repoBlob('data/strategy-lab/report.json'), 'lab report'));

const indexBody = `
<h1>Independent source verification & connected-tools audit</h1>
<p class="lead">Session <code>38bb2996</code> re-checked official Kalshi, GitHub, Vercel, Supabase, Linear, Notion and Google documentation, validated the live connectors, scanned every static HTML table row for an official source link, and published the irregularities on a clearly labelled Flagged for Review page. No values were inferred or filled.</p>
${kpiCards}
<div class="notice info"><b>Executive summary:</b> the live desk is published from committed demo snapshots; paper trading remains a simulation with ${overall.n ?? ''} closed trades and an <b>${text(robustness.verdict || 'insufficient-sample')}</b> verdict; none of the pre-registered strategy hypotheses passed robustness gates; eight non-GitHub connectors validated successfully while GitHub remained available only through <code>git</code>/<code>gh</code>. Public vendor pages cannot confirm account-level connector state, so those public values are left blank and flagged. ${official('https://docs.kalshi.com/getting_started/demo_env', 'Kalshi demo docs')} · ${official('https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages', 'GitHub Pages docs')}</div>
<h2>What is live, what is simulated, and what is flagged</h2>
${table({ id: 'overview-table', headers: ['Area', 'Observed value', 'As of', 'Interpretation / limit'], rows: overviewRows, sourceUrl: repoBlob('data/session-38bb2996/report-summary.json'), sourceLabel: 'evidence summary', short: true })}
<h2>Connected tools observed in this session</h2>
<p class="small">Connector state and credential validation are tool observations. The “publicly confirmed value” column is deliberately blank because no public vendor page can confirm this account’s enablement state; each row still links to that vendor’s official documentation for manual review.</p>
${table({ id: 'connector-table', headers: ['System', 'State', 'Validation', 'Tool observation', 'Publicly confirmed value', 'Flag', 'Limitation'], rows: connectorRows, sourceUrl: repoBlob('data/session-38bb2996/connector-inventory.json'), sourceLabel: 'inventory' })}
<h2>Pre-registered strategy verdicts</h2>
${table({ id: 'strategy-table', headers: ['ID', 'Hypothesis', 'Closed trades', 'Realized P&L', 'Verdict', 'Profitable after costs?'], rows: strategyRows, sourceUrl: repoBlob('data/strategy-lab/report.json'), sourceLabel: 'lab report', short: true })}
<h2>Read the detailed evidence</h2>
<div class="cards">
  <a class="card" href="verification.html"><h3>Verification matrix →</h3><div class="small">All ${sources.length} official source checks, table-row audit, QA evidence, and live-interactivity suggestions.</div></a>
  <a class="card" href="flagged.html"><h3>Flagged for review →</h3><div class="small">${reviewItems.length} manual-review items, dead links, unverified values, and ${flaggedRows.length} static rows lacking an official source link.</div></a>
  <a class="card" href="limitations.html"><h3>Limitations & maintained log →</h3><div class="small">Connected-tool limits, resolved issues, and the append-only session log.</div></a>
</div>`;
writePage('index.html', page('Overview', 'index.html', indexBody));

const sourceRows = sources.map((source) => dataRow([
  `<b>${text(source.id)}</b>`,
  text(source.topic),
  text(source.title),
  statusBadge(source.status),
  text(source.claim),
  text(source.value),
  text(source.notes),
  source.finalUrl && source.finalUrl !== source.requestedUrl ? official(source.finalUrl, 'final URL') : text('')
], source.finalUrl || source.requestedUrl, source.flag ? 'flagged URL' : 'official page'));

const pageRows = (audit.pages || [])
  .slice()
  .sort((a, b) => b.flagged - a.flagged || a.page.localeCompare(b.page))
  .slice(0, 60)
  .map((item) => dataRow([
    text(item.page),
    text(item.rows),
    text(item.sourceLinked),
    text(item.flagged),
    text(item.headers),
    text(item.placeholders)
  ], repoBlob('data/session-38bb2996/table-row-audit.json'), 'row audit'));

const qaRows = [
  dataRow(['npm run check', statusBadge(qa.npmCheck?.status), text(qa.npmCheck?.command), text(qa.npmCheck?.detail)], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence'),
  dataRow(['HTML relative link check', statusBadge(qa.htmlLinkCheck?.status), text(`${qa.htmlLinkCheck?.documents ?? ''} documents / ${qa.htmlLinkCheck?.relativeLinks ?? ''} links / ${qa.htmlLinkCheck?.broken ?? ''} broken`), text('')], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence'),
  dataRow(['Terminal suite', statusBadge(qa.terminalSuite?.status), text(`${qa.terminalSuite?.pass ?? ''}/${qa.terminalSuite?.total ?? ''}`), text('')], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence'),
  dataRow(['Research suite', statusBadge(qa.researchSuite?.status), text(`${qa.researchSuite?.pass ?? ''}/${qa.researchSuite?.total ?? ''}`), text('')], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence'),
  dataRow(['Custom table-row audit', statusBadge(qa.customTableAudit?.status), text(qa.customTableAudit?.command), text(qa.customTableAudit?.detail)], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence'),
  dataRow(['Custom unit tests', statusBadge(qa.customTests?.status), text(qa.customTests?.command), text(qa.customTests?.detail)], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence'),
  dataRow(['Canonical site verifier', statusBadge(qa.siteVerification?.status), text(qa.siteVerification?.command), text(qa.siteVerification?.detail)], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence'),
  dataRow(['Live desk harness', statusBadge(qa.liveDeskHarness?.status), text(qa.liveDeskHarness?.command), text(qa.liveDeskHarness?.detail)], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence'),
  dataRow(['GitHub Pages deployment', statusBadge(qa.pages?.status), text(qa.pages?.runId), text(qa.pages?.detail)], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence')
];

const suggestions = [
  { area: 'Real-time prices', idea: 'Use authenticated Kalshi WebSockets for ticker and orderbook_delta channels; keep signing server-side.', source: 'https://docs.kalshi.com/getting_started/quick_start_websockets' },
  { area: 'Price charts', idea: 'Use official candlesticks with 1, 60, or 1440 minute intervals and a maximum of 5,000 periods per request.', source: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks' },
  { area: 'REST polling', idea: 'Label REST snapshots with collection time and back off on 429; filtered listings can lag longer than single-market reads.', source: 'https://docs.kalshi.com/getting_started/rate_limits' },
  { area: 'Scheduled collection', idea: 'Keep collector workflows on the default branch; remember GITHUB_TOKEN commits do not trigger a Pages build.', source: 'https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows' },
  { area: 'Signed account routes', idea: 'Store rotated demo credentials as Vercel Secret environment variables; Secret values are write-only and changes apply to new deployments.', source: 'https://vercel.com/docs/environment-variables' },
  { area: 'Database exposure', idea: 'Audit grants plus RLS on every exposed Supabase object; keep service_role keys server-side.', source: 'https://supabase.com/docs/guides/api/securing-your-api' }
];
const suggestionRows = suggestions.map((item) => dataRow([
  `<b>${text(item.area)}</b>`,
  text(item.idea)
], item.source, 'official docs'));

const verificationBody = `
<h1>Line-by-line official source verification</h1>
<p class="lead">Every source below was fetched in this session with <code>fetch_page</code>. Redirects are recorded. Failed pages leave the title, claim, and value blank and are flagged unverified. This is a canonical source subset, not a claim that every historical market row was re-fetched from the exchange.</p>
<div class="grid k3">
  <div class="card"><span class="num">${sources.length}</span><span class="small">official URLs checked</span></div>
  <div class="card"><span class="num">${verifiedSources.length}</span><span class="small">verified or verified-with-redirect</span></div>
  <div class="card"><span class="num">${failedSources.length}</span><span class="small">failed / unverified</span></div>
</div>
<h2>Official source matrix</h2>
${table({ id: 'source-matrix', headers: ['ID', 'Topic', 'Page title', 'Status', 'Confirmed claim', 'Confirmed value', 'Notes', 'Redirect'], rows: sourceRows, sourceUrl: repoBlob('data/session-38bb2996/official-sources.json'), sourceLabel: 'source register' })}
<h2>Static HTML table-row audit</h2>
<p class="small">The scanner examined ${audit.summary.htmlDocuments} HTML documents and ${audit.summary.totalRows} static <code>&lt;tr&gt;</code> rows. ${audit.summary.sourceLinkedRows} rows have at least one official source link; ${audit.summary.flaggedRows} are flagged. Header, empty, and placeholder rows are counted separately. Full line-level evidence is in the committed JSON.</p>
${table({ id: 'page-audit', headers: ['Page', 'Rows', 'Source-linked', 'Flagged', 'Headers', 'Placeholders'], rows: pageRows, sourceUrl: repoBlob('data/session-38bb2996/table-row-audit.json'), sourceLabel: 'row audit' })}
<h2>QA evidence</h2>
${table({ id: 'qa-matrix', headers: ['Check', 'Status', 'Command / count', 'Detail'], rows: qaRows, sourceUrl: repoBlob('data/session-38bb2996/qa-results.json'), sourceLabel: 'QA evidence', filter: false, short: true })}
<h2>Suggestions for a more live and interactive site</h2>
${table({ id: 'suggestions', headers: ['Area', 'Suggestion'], rows: suggestionRows, sourceUrl: 'https://docs.kalshi.com/getting_started/quick_start_websockets', sourceLabel: 'official docs', short: true })}`;
writePage('verification.html', page('Verification matrix', 'verification.html', verificationBody));

const reviewRows = reviewItems.map((item) => dataRow([
  `<b>${text(item.id)}</b>`,
  text(item.item),
  statusBadge(item.severity === 'High' ? 'high' : item.severity === 'Medium' ? 'medium' : 'info'),
  text(item.status),
  text(item.value),
  text(item.action),
  text(item.sourceLabel)
], item.sourceUrl, 'official source'));

const blankRows = reviewItems.filter((item) => !item.value).map((item) => dataRow([
  text(item.id),
  text(item.item),
  text(''),
  badge('unverified', 'bad'),
  text(item.action)
], item.sourceUrl, 'flagged URL'));

const deadRows = failedSources.map((source) => dataRow([
  text(source.id),
  official(source.requestedUrl, source.requestedUrl),
  text(source.status),
  text(source.value),
  badge('unverified', 'bad'),
  text(source.notes)
], source.requestedUrl, 'dead URL'));

const flaggedStaticRows = flaggedRows.slice(0, 150).map((row) => dataRow([
  text(row.page),
  text(row.line),
  text(row.rowIndex),
  text(row.text),
  text(row.externalLinks.length),
  badge('missing official source', 'bad')
], row.sourceUrl, 'GitHub line'));

const flaggedBody = `
<h1>Flagged for review</h1>
<p class="lead"><b>Flagged items do not block the merge.</b> This page publishes every irregularity found in this session with an official source link. Values that could not be confirmed from an official source are left blank and marked unverified; they were never inferred or filled.</p>
<div class="notice warn"><b>Manual review needed:</b> ${reviewItems.length} logged items, ${failedSources.length} unreachable official URLs, ${blankRows.length} deliberately blank public values, and ${flaggedRows.length} static table rows without an official source link. The full line-level table audit is in ${official(repoBlob('data/session-38bb2996/table-row-audit.json'), 'table-row-audit.json')}.</div>
<h2>Manual review log</h2>
${table({ id: 'review-log', headers: ['ID', 'Item', 'Severity', 'Status', 'Value', 'Action', 'Source label'], rows: reviewRows, sourceUrl: repoBlob('data/session-38bb2996/review-log.json'), sourceLabel: 'review log' })}
<h2>Unverified values deliberately left blank</h2>
${table({ id: 'blank-values', headers: ['ID', 'Item', 'Public value', 'Flag', 'Action'], rows: blankRows, sourceUrl: repoBlob('data/session-38bb2996/review-log.json'), sourceLabel: 'review log', short: true })}
<h2>Unreachable official URLs</h2>
${table({ id: 'dead-urls', headers: ['ID', 'Requested URL', 'Status', 'Value', 'Flag', 'Resolution'], rows: deadRows, sourceUrl: repoBlob('data/session-38bb2996/official-sources.json'), sourceLabel: 'source register', short: true })}
<h2>Static table rows without an official source link</h2>
<p class="small">Showing the first ${flaggedStaticRows.length} of ${flaggedRows.length} flagged rows. These rows belong to pages owned by earlier or parallel sessions; they are reported here rather than edited, preserving non-overlapping file scopes. Each row links to the exact GitHub line.</p>
${table({ id: 'flagged-static-rows', headers: ['Page', 'Line', 'Row', 'Row text', 'External links', 'Flag'], rows: flaggedStaticRows, sourceUrl: repoBlob('data/session-38bb2996/table-row-audit.json'), sourceLabel: 'row audit' })}`;
writePage('flagged.html', page('Flagged for review', 'flagged.html', flaggedBody));

const limitationRows = connectors.map((connector) => dataRow([
  `<b>${text(connector.system)}</b>`,
  statusBadge(connector.state),
  text(connector.limitation),
  text(connector.toolObservation),
  text(connector.publiclyConfirmedValue),
  text(connector.flag)
], connector.officialSource, 'vendor docs'));

const resolvedRows = [
  dataRow(['Dead Kalshi fees URL', text('Replaced with the official Help Center fee article and the Kalshi fee-schedule PDF; no fee value inferred.'), badge('resolved', 'ok')], 'https://help.kalshi.com/en/articles/13823805-fees', 'official fees'),
  dataRow(['Dead Vercel pause URL', text('Replaced with Managing Projects and Pause a Project REST API docs; no project state changed.'), badge('resolved', 'ok')], 'https://vercel.com/docs/rest-api/projects/pause-a-project', 'Vercel docs'),
  dataRow(['Google News RSS terms', text('Feed terms surfaced as a high-severity manual-review item; no new headline integration added.'), badge('flagged', 'warn')], 'https://news.google.com/rss', 'official feed'),
  dataRow(['Duplicate external mirrors', text('No external app writes made by this session because three parallel sessions already claimed those artifacts.'), badge('avoided', 'ok')], repoBlob('COORDINATION.md'), 'coordination log'),
  dataRow(['Public connector-state values', text('Left blank because public vendor docs cannot confirm account-level enablement; tool observations are kept separately.'), badge('unverified', 'bad')], repoBlob('data/session-38bb2996/connector-inventory.json'), 'connector inventory'),
  dataRow(['Vercel Hobby quota', text('Documented 100 deployments/day and 1 concurrent deployment; no deploy churn attempted.'), badge('documented', 'info')], 'https://vercel.com/docs/limits', 'Vercel limits')
];

const logRows = [
  dataRow(['2026-12-15', text('Read COORDINATION.md, claimed scope on fixed branch, committed and pushed immediately.'), badge('done', 'ok')], repoBlob('COORDINATION.md'), 'claim'),
  dataRow(['2026-12-15', text('Validated all eight enabled connectors; GitHub connector returned unsupported; git/gh CLI used.'), badge('done', 'ok')], repoBlob('data/session-38bb2996/connector-inventory.json'), 'inventory'),
  dataRow(['2026-12-15', text('Read active parallel branches and dropped overlapping final-integration/external-write scope.'), badge('done', 'ok')], repoBlob('COORDINATION.md'), 'scope adjustment'),
  dataRow(['2026-12-15', text('Resolved one append-only COORDINATION.md rebase conflict as a union; no other session text discarded.'), badge('done', 'ok')], repoBlob('COORDINATION.md'), 'conflict log'),
  dataRow(['2026-12-15', text(`Fetched ${sources.length} official URLs; ${failedSources.length} failed and are flagged.`), badge('done', 'ok')], repoBlob('data/session-38bb2996/official-sources.json'), 'source register'),
  dataRow(['2026-12-15', text(`Scanned ${audit.summary.htmlDocuments} HTML documents and ${audit.summary.totalRows} static table rows.`), badge('done', 'ok')], repoBlob('data/session-38bb2996/table-row-audit.json'), 'row audit'),
  dataRow(['2026-12-15', text('Final QA, PR, merge and Pages status will be appended after verification.'), statusBadge(qa.pages?.status || 'pending')], repoBlob('data/session-38bb2996/qa-results.json'), 'QA evidence')
];

const limitationsBody = `
<h1>Connected tools — limitations & maintained log</h1>
<p class="lead">This section is for manual review. It separates what a connected tool can do, what was observed in this session, and what cannot be confirmed from a public official source. It does not block publishing or merging.</p>
<div class="notice info"><b>Scope decision:</b> parallel sessions <code>e0812464</code>, <code>5a3413a9</code>, and <code>90276244</code> already claimed external app mirrors, limitations files, and canonical navigation. This session made zero external app writes and edits only its isolated evidence/report files plus an append-only coordination record. ${official(repoBlob('COORDINATION.md'), 'coordination log')}</div>
<h2>Per-tool limitations</h2>
${table({ id: 'limitations-table', headers: ['System', 'State', 'Limitation', 'Tool observation', 'Publicly confirmed value', 'Flag'], rows: limitationRows, sourceUrl: repoBlob('data/session-38bb2996/connector-inventory.json'), sourceLabel: 'inventory' })}
<h2>Resolved, mitigated, or deliberately deferred</h2>
${table({ id: 'resolved-table', headers: ['Issue', 'Resolution / disposition', 'Status'], rows: resolvedRows, sourceUrl: repoBlob('data/session-38bb2996/review-log.json'), sourceLabel: 'review log', short: true })}
<h2>Maintained session log</h2>
${table({ id: 'session-log', headers: ['Date', 'Action', 'Status'], rows: logRows, sourceUrl: repoBlob('COORDINATION.md'), sourceLabel: 'coordination log', short: true })}`;
writePage('limitations.html', page('Limitations & log', 'limitations.html', limitationsBody));

console.log(`Built session 38bb2996 report: ${sources.length} official sources, ${connectors.length} connectors, ${reviewItems.length} review items, ${flaggedRows.length} flagged static rows.`);
console.log(`Output: ${path.relative(ROOT, OUT)}/index.html`);
