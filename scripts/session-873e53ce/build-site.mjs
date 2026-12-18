#!/usr/bin/env node
/** Build the isolated, static session-873e53ce review site from saved evidence. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES } from './lib.mjs';
import { DEFAULT_DATA_DIR, readJson } from './collect.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = DEFAULT_DATA_DIR;
const SITE = path.join(ROOT, 'docs/session-873e53ce');
const read = (name, fallback = null) => readJson(path.join(DATA, name), fallback);
const marketsDoc = read('markets.json', { markets: [], warnings: [] });
const candlesDoc = read('candles.json', { candles: {}, warnings: [] });
const research = read('research.json', { hypotheses: [] });
const ledger = read('paper-ledger.json', { summary: { byRule: {} }, trades: [], warnings: [] });
const account = read('account.json', { eventContracts: {}, perps: {} });
const existing = read('existing-replay.json', { hypotheses: [] });
const verification = read('verification.json', {});
const markets = Array.isArray(marketsDoc.markets) ? marketsDoc.markets : [];

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function blank(value) { return value === null || value === undefined || value === '' ? '—' : esc(value); }
function number(value, digits = 4) {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return '—';
  let formatted = Number(value).toFixed(digits);
  if (formatted.includes('.')) formatted = formatted.replace(/0+$/, '').replace(/\.$/, '');
  return esc(formatted === '-0' ? '0' : formatted);
}
function source(url, label = 'official response') {
  if (typeof url !== 'string' || !url.startsWith('https://')) return '—';
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;
}
function local(href, label) { return `<a href="${esc(href)}">${esc(label)}</a>`; }
function table(headers, rows, caption = '') {
  return `<div class="table-wrap">${caption ? `<p class="caption">${caption}</p>` : ''}<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || '<tr><td colspan="' + headers.length + '" class="empty">No rows in this evidence set.</td></tr>'}</tbody></table></div>`;
}
function marketRow(m) {
  const flags = (m.flags || []).map((f) => `<span class="flag">${esc(f)}</span>`).join(' ');
  return `<tr><td><strong>${esc(m.title || m.ticker)}</strong><br><code>${esc(m.ticker)}</code>${flags ? `<br>${flags}` : ''}</td><td>${blank(m.assetClass)}<br><small>${esc(m.family)} · ${esc(m.product)}</small></td><td>${number(m.price, 6)}<br><small>per contract</small></td><td>${number(m.bid, 6)} / ${number(m.ask, 6)}</td><td>${number(m.contractSize, 6)}<br><small>reporting: ${number(m.reportingContractSize, 6)}</small></td><td>${number(m.volume24h, 2)}</td><td>${source(m.sourceUrl, 'Demo market')}</td></tr>`;
}
function marketTable(list) {
  return table(['Market / product', 'Class', 'Price', 'Bid / ask', 'Contract metadata', '24h volume', 'Source'], list.map(marketRow));
}
const nav = [
  ['index.html', 'Overview'], ['stocks.html', 'Stock perps'], ['crypto.html', 'Crypto perps'],
  ['metals.html', 'Metals'], ['energy-futures.html', 'Energy & futures'],
  ['strategy.html', 'Strategy evidence'], ['portfolio.html', 'Portfolio'],
  ['verification.html', 'Verification'], ['limitations.html', 'Limitations'], ['flagged.html', 'Flagged for review'],
];
function page(title, body, active = '') {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Isolated Kalshi Demo perps research and evidence review for session 873e53ce.">
<title>${esc(title)} · Zencoryx session 873e53ce</title><link rel="stylesheet" href="style.css"></head>
<body><a class="skip" href="#main">Skip to content</a><header class="site-header"><div class="bar"><a class="brand" href="index.html">Zencoryx <small>session 873e53ce</small></a><nav>${nav.map(([href, label]) => `<a class="${active === href ? 'active' : ''}" href="${href}">${esc(label)}</a>`).join('')}</nav></div></header>
<main id="main" class="wrap"><div class="eyebrow">KALSHI DEMO · PUBLIC EVIDENCE · READ-ONLY</div><h1>${esc(title)}</h1>${body}</main>
<footer class="footer wrap"><div>Session <code>873e53ce</code> · isolated branch <code>arena/873e53ce-zencoryx1</code> · no orders placed.</div><div><a href="https://docs.kalshi.com/getting_started/demo_env" target="_blank" rel="noopener noreferrer">Demo environment ↗</a> · <a href="../../index.html">Project landing</a></div></footer></body></html>`;
}
function write(name, html) { writeFileSync(path.join(SITE, name), html); }
function sectionTitle(title, text = '') { return `<section><h2>${esc(title)}</h2>${text ? `<p>${text}</p>` : ''}</section>`; }
function warningList(warnings) {
  const unique = [...new Map((warnings || []).map((w) => [JSON.stringify(w), w])).values()];
  return unique.length ? `<ul class="warnings">${unique.map((w) => `<li><code>${esc(w.endpoint || 'evidence')}</code>${w.code ? ` · <code>${esc(w.code)}</code>` : ''}${w.message ? ` · ${esc(w.message)}` : ''}</li>`).join('')}</ul>` : '<p class="muted">No collector warnings in this snapshot.</p>';
}
function accountRows(surface, label) {
  const s = surface || {};
  return `<tr><td>${esc(label)}</td><td>${esc(String(s.status || 'not_configured').replaceAll('_', ' '))}</td><td>${blank(s.balance ?? s.settledFunds)}</td><td>${blank(s.portfolioValue)}</td><td>${s.positions === null || s.positions === undefined ? '—' : s.positions.length}</td><td>${s.fills === null || s.fills === undefined ? '—' : s.fills.length}</td><td>${s.performance?.realizedPnl === null || s.performance?.realizedPnl === undefined ? '—' : number(s.performance.realizedPnl, 6)}</td></tr>`;
}

mkdirSync(SITE, { recursive: true });
const generated = marketsDoc.generatedAt || new Date().toISOString();
const familyCounts = markets.reduce((out, m) => { out[m.family] = (out[m.family] || 0) + 1; return out; }, {});
const closed = ledger.trades?.filter((t) => t.status === 'closed') || [];
const totalSignals = (research.hypotheses || []).reduce((sum, h) => sum + (h.signalScan?.signals?.length || 0), 0);
const indexBody = `
<div class="notice warn"><strong>Research only, not a profitability claim.</strong> This is a dated, curated public Demo snapshot. Prices are dollars per margin contract, not binary $0–$1 probabilities. No production account, live quote, order, or fill is asserted. <a href="https://docs.kalshi.com/getting_started/demo_env" target="_blank" rel="noopener noreferrer">Official Demo environment ↗</a></div>
<div class="kpis"><article><span>Curated market rows</span><strong>${markets.length}</strong><small>not a complete market inventory</small></article><article><span>Closed perps paper trades</span><strong>${closed.length}</strong><small>${totalSignals} qualifying signals scanned</small></article><article><span>Account verification</span><strong class="warning-text">${esc(account.credentialsConfigured ? 'reads attempted' : 'not configured')}</strong><small>blank values are intentional</small></article><article><span>Evidence timestamp</span><strong class="date">${esc(generated)}</strong><small>Demo snapshot, not a live quote</small></article></div>
${sectionTitle('Executive summary', 'The evidence supports a bounded review, not a trading recommendation.')}
<ul class="tight"><li><strong>Asset classes are separated.</strong> The snapshot contains stock perps, crypto perps, metals perps, and energy products. Stock perps are not cash shares; energy rows titled <code>FUTURE</code> remain <code>future-name-expiration-unverified</code> because the sampled responses did not include an expiration field.</li><li><strong>Frozen perps hypotheses were not given a passing result.</strong> The 2% hourly momentum and fade rules scanned two 24-bar histories and produced zero qualifying signals. Both verdicts are <code>INSUFFICIENT_SAMPLE</code>; gross and net P&amp;L are not available.</li><li><strong>Existing EED records remain separate.</strong> The read-only committed summary records H-EED-1 as <code>LOW_N</code> and H-EED-2 as <code>REJECTED</code>. The existing live robustness snapshot is <code>insufficient-sample</code>. These are historical records, not new fills.</li><li><strong>Account handling failed closed.</strong> No rotated credentials were used. Event-contract and margin balance/position/fill/order values are blank, and <code>ordersSubmitted = 0</code>.</li></ul>
<section><h2>Browse by asset class</h2><div class="cards"><a class="card" href="stocks.html"><h3>Stock perps</h3><p>${familyCounts.stocks || 0} sampled rows · derivative exposure, not cash-stock ownership.</p></a><a class="card" href="crypto.html"><h3>Crypto perps</h3><p>${familyCounts.crypto || 0} sampled rows · contract-scaled prices and metadata.</p></a><a class="card" href="metals.html"><h3>Metals perps</h3><p>${(markets.filter((m) => m.assetClass === 'Metals')).length} sampled rows · commodity-perp exposure.</p></a><a class="card" href="energy-futures.html"><h3>Energy &amp; futures review</h3><p>${(markets.filter((m) => m.assetClass === 'Energy')).length} sampled rows · expiration caveats retained.</p></a></div></section>
${sectionTitle('Curated Demo market snapshot', `Generated ${esc(generated)}. Each row links to its official public Demo response; this is not a complete or current market feed.`)}
${marketTable(markets)}
${sectionTitle('Collector warnings', 'Warnings are retained rather than silently removed.')}${warningList(marketsDoc.warnings)}
`;
write('index.html', page('Perps research, with the evidence limits visible', indexBody, 'index.html'));

for (const [file, title, predicate, description] of [
  ['stocks.html', 'Stock perps', (m) => m.family === 'stocks', 'These are margin derivative rows. They do not represent cash shares, a brokerage position, or stock ownership.'],
  ['crypto.html', 'Crypto perps', (m) => m.family === 'crypto', 'Crypto margin rows use per-contract pricing and contract metadata; Demo values are not production quotes.'],
  ['metals.html', 'Metals perps', (m) => m.assetClass === 'Metals', 'Metals are classified as commodity-perp exposure from the official asset-class field.'],
]) {
  const list = markets.filter(predicate);
  const body = `<div class="notice">${esc(description)} <a href="index.html">Return to the curated snapshot</a>.</div>${sectionTitle('Observed rows', `${list.length} rows in this dated snapshot.`)}${marketTable(list)}${sectionTitle('Coverage boundary', 'This page is a curated subset, not a claim that every Kalshi market or category is covered.')}<p>${source(marketsDoc.official?.markets, 'Official margin-market documentation')}</p>`;
  write(file, page(title, body, file));
}
{
  const list = markets.filter((m) => m.assetClass === 'Energy' || /FUTURE/i.test(m.ticker) || /FUTURE/i.test(m.title || ''));
  const body = `<div class="notice warn"><strong>Expiration is unresolved where the response lacks it.</strong> A title containing <code>FUTURE</code> is not silently treated as a verified dated future. The sampled energy rows have no verified expiration metadata in this evidence set.</div>${sectionTitle('Energy and future-named rows', `${list.length} curated rows.`)}${table(['Market / product', 'Class', 'Price / contract', 'Expiration', 'Classification', 'Source'], list.map((m) => `<tr><td><strong>${esc(m.title || m.ticker)}</strong><br><code>${esc(m.ticker)}</code></td><td>${blank(m.assetClass)}</td><td>${number(m.price, 6)}</td><td>${blank(m.expirationTs)}</td><td>${esc(m.product)}<br>${(m.flags || []).map((f) => `<span class="flag">${esc(f)}</span>`).join(' ')}</td><td>${source(m.sourceUrl, 'Demo market')}</td></tr>`))}${sectionTitle('What would be required', 'An official response with valid expiration metadata, or an explicit official product classification. Until then, the expiration cell remains blank and flagged.')}`;
  write('energy-futures.html', page('Energy & futures review', body, 'energy-futures.html'));
}
{
  const rows = (research.hypotheses || []).map((h) => `<tr><td><code>${esc(h.hypothesis)}</code><br>${esc(h.ticker)} · ${esc(h.family)}</td><td>${h.signalScan?.bars ?? '—'}</td><td>${h.signalScan?.signals?.length ?? '—'}</td><td>${h.signalScan?.eligible ?? '—'}</td><td>${h.signalScan?.skipped?.length ?? '—'}</td><td>${esc(h.verdict)}</td><td>${number(h.summary?.n, 0)}</td><td>${number(h.summary?.meanGrossReturnPct, 4)}</td><td>${blank(h.summary?.netPnl)}</td></tr>`);
  const existingRows = (existing.hypotheses || []).map((h) => `<tr><td><code>${esc(h.id)}</code></td><td>${esc(h.verdict)}</td><td>${h.base?.n ?? '—'}</td><td>${number(h.base?.net, 4)}</td><td>${Object.entries(h.gates || {}).filter(([, v]) => !v).map(([k]) => `<code>${esc(k)}</code>`).join(' ') || '—'}</td></tr>`);
  const body = `<div class="notice">Frozen rules are in <code>scripts/session-873e53ce/HYPOTHESIS.md</code>. The perps simulator uses next-open entries and later executable exits. Margin prices are already dollars per contract, so linear P&L is contracts × price difference; it does not reuse the binary-event $0–$1 payout or fee formula or apply contract_size a second time.</div>${sectionTitle('Frozen perps rules', 'Momentum follows a ≥2% hourly mid move; fade takes the opposite direction. Both hold for four hourly bars, require contiguous bars and executable two-sided quotes, and use the official minimum quantity.')}${table(['Rule / market', 'Bars', 'Signals', 'Quote/size eligible', 'Skipped', 'Verdict', 'Closed n', 'Mean gross return %', 'Net P&L'], rows)}${sectionTitle('Signal and accounting audit', 'An eligible signal is not necessarily an executed trade: position overlap, missing executable quotes, gaps, and later censorship are handled separately. Fees, funding, liquidation, and net P&L remain null.')}${sectionTitle('Existing EED records — read-only summary', 'These committed historical records are not mixed into the perps ledger.')}${table(['Hypothesis', 'Verdict', 'n', 'Net (historical binary units)', 'Failed gates'], existingRows)}<p>${local('data/existing-replay.json', 'Existing replay evidence JSON')} · ${local('data/research.json', 'Perps research JSON')} · ${local('../../scripts/session-873e53ce/HYPOTHESIS.md', 'Pre-registration')}</p>${sectionTitle('Robustness critique', 'Short correlated samples, multiple hypothesis families, Demo behavior, missing costs, bad ticks, and incomplete market coverage prohibit a general profitability claim.')}`;
  write('strategy.html', page('Strategy evidence & robustness', body, 'strategy.html'));
}
{
  const byRule = ledger.summary?.byRule || {};
  const ruleRows = Object.entries(byRule).map(([id, s]) => `<tr><td><code>${esc(id)}</code></td><td>${s.n ?? '—'}</td><td>${s.open ?? '—'}</td><td>${number(s.totalGrossPnl, 6)}</td><td>${number(s.meanGrossReturnPct, 4)}</td><td>${blank(s.netPnl)}</td><td>${esc(s.verdict)}</td></tr>`);
  const body = `<div class="notice warn"><strong>Paper positions are simulated entries, not account fills.</strong> No order was submitted and no account fill is represented as verified.</div>${sectionTitle('Paper ledger summary', 'Gross simulation only; open positions are censored and excluded from closed-trade statistics.')}${table(['Rule', 'Closed', 'Open', 'Gross P&L', 'Mean gross return %', 'Net P&L', 'Verdict'], ruleRows)}<p>${local('data/paper-ledger.json', 'Paper ledger JSON')} · ${local('data/paper-state.json', 'Paper state JSON')}</p>${sectionTitle('Sanitized account reconciliation', `Checked ${esc(account.checkedAt || '—')}; credentials configured: ${account.credentialsConfigured ? 'yes' : 'no'}; orders submitted: ${account.ordersSubmitted ?? 0}.`)}${table(['Surface', 'Status', 'Balance / settled funds', 'Portfolio value', 'Positions', 'Fills', 'Realized P&L'], [accountRows(account.eventContracts, 'Event contracts'), accountRows(account.perps, 'Margin perps')])}${sectionTitle('Account handling', 'Only explicitly allowlisted signed GET reads are implemented for rotated Demo credentials. This run made no authenticated request. Identifiers and raw account responses are not published. Any failed surface remains blank.')}<p>${source('https://docs.kalshi.com/getting_started/quick_start_authenticated_requests', 'Official signing guide')} · ${source('https://docs.kalshi.com/margin-rest/portfolio/get-positions', 'Official margin positions docs')}</p>`;
  write('portfolio.html', page('Portfolio & account state', body, 'portfolio.html'));
}
{
  const sourceRows = [
    ['Demo environment', 'https://docs.kalshi.com/getting_started/demo_env'],
    ['Authenticated requests / signing', 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests'],
    ['Perps pricing and contract metadata', 'https://docs.kalshi.com/margin'],
    ['Margin markets', 'https://docs.kalshi.com/margin-rest/market/get-markets'],
    ['Margin candlesticks', 'https://docs.kalshi.com/margin-rest/market/get-market-candlesticks'],
    ['Margin positions', 'https://docs.kalshi.com/margin-rest/portfolio/get-positions'],
    ['Margin fills', 'https://docs.kalshi.com/margin-rest/portfolio/get-fills'],
    ['Margin orders', 'https://docs.kalshi.com/margin-rest/orders/get-orders'],
    ['GitHub Pages publishing', 'https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site'],
  ];
  const body = `<div class="notice">Every generated page is built from the isolated JSON files below. External values carry an official source link; unavailable values are shown as <code>—</code> and flagged.</div>${sectionTitle('Official source register', '')}${table(['Evidence', 'Source'], sourceRows.map(([label, url]) => `<tr><td>${esc(label)}</td><td>${source(url, 'documentation')}</td></tr>`))}${sectionTitle('Verification record', '')}${table(['Check', 'Result'], [
    ['Session engine tests', `<code>${esc(verification.sessionTests?.command || 'node --test tests/session-873e53ce-*.test.mjs')}</code><br>${esc(verification.sessionTests?.result || 'see final verification log')}`],
    ['Existing EED lab + paper tests', `<code>${esc(existing.existingTests?.command || 'read-only test command')}</code><br>${esc(existing.existingTests ? `${existing.existingTests.passed} passed / ${existing.existingTests.failed} failed; orders placed: ${existing.existingTests.ordersPlaced}` : 'not run')}`],
    ['Public collection', marketsDoc.warnings?.length ? 'Completed with warnings; see Flagged for review.' : 'No warnings recorded.'],
    ['Authenticated account reads', account.credentialsConfigured ? 'Attempted; inspect portfolio page.' : 'Not attempted; no rotated credentials used.'],
    ['GitHub Actions public probe', verification.actionsProbe?.runUrl ? `${source(verification.actionsProbe.runUrl, `run ${verification.actionsProbe.runId}`)}<br>${esc(verification.actionsProbe.result)}` : 'Not yet recorded'],
    ['Orders placed', '0'],
  ].map(([check, result]) => `<tr><td>${check}</td><td>${result}</td></tr>`))}${sectionTitle('Evidence files', '')}<ul>${['markets.json', 'candles.json', 'research.json', 'paper-ledger.json', 'paper-state.json', 'account.json', 'existing-replay.json', 'verification.json'].map((f) => `<li>${local(`data/${f}`, `data/${f}`)}</li>`).join('')}</ul>${sectionTitle('Sandbox network note', '')}<p>${esc(verification.networkNote || 'Direct sandbox requests to the Demo API failed TLS/network verification. Public evidence was obtained through the page-reading tool; no certificate verification was disabled.')}</p>`;
  write('verification.html', page('Verification & sources', body, 'verification.html'));
}
{
  const body = `<div class="notice warn"><strong>No deployment or execution claim is made from this page.</strong> These limitations apply to every table and verdict.</div>${sectionTitle('Limitations', '')}<ul class="tight"><li><strong>Demo is not production.</strong> Mock funds and Demo pricing/behavior need not represent live markets. <a href="https://docs.kalshi.com/getting_started/demo_env" target="_blank" rel="noopener noreferrer">Official Demo docs ↗</a></li><li><strong>Curated coverage is incomplete.</strong> Twelve market rows and two 24-bar candle histories are not a complete asset-class inventory, dated-futures scan, or historical validation.</li><li><strong>Perps risks are not fully modeled.</strong> Fees, funding payments, margin calls, liquidation, slippage, and potential losses beyond initial margin remain unobserved. Gross P&L is not net P&L.</li><li><strong>Contract scale matters.</strong> Prices are dollars per contract. <code>contract_size</code> and <code>reporting_contract_size</code> are retained as metadata; the binary $0–$1 fee formula is not applied.</li><li><strong>Stock perps are not cash stocks.</strong> No cash-share position or ownership is inferred from an <code>Equities</code> asset-class row.</li><li><strong>Future names need expiration evidence.</strong> Energy rows titled <code>FUTURE</code> remain unresolved when expiration metadata is absent.</li><li><strong>Data quality is retained.</strong> Two sampled candles have bid-low/price-low disagreements; they are flagged, not silently cleaned or used to invent a result.</li><li><strong>Schedules are not continuous-operation proof.</strong> A null or observed schedule does not establish 24/7 operation.</li><li><strong>Account performance is unverified.</strong> Blank account values and zero submitted orders are intentional; simulated trades are not fills.</li><li><strong>Credential safety.</strong> The previously supplied Demo private key remains treated as exposed and unused. Rotation/revocation is a manual owner action; no key material is published here.</li></ul>${sectionTitle('Multiplicity and generalization', 'Raw p-values, if any are later computed, are not discovery proof. Multiple hypothesis families, correlated hourly bars, outliers, and short samples require prospective confirmation.')}`;
  write('limitations.html', page('Limitations & responsible use', body, 'limitations.html'));
}
{
  const flags = [];
  if (!marketsDoc.complete) flags.push({ id: 'coverage', title: 'Curated market inventory is incomplete', detail: 'The snapshot is not a complete active-market or asset-class inventory.', source: marketsDoc.source });
  if ((candlesDoc.candles && Object.keys(candlesDoc.candles).length < 2) || (research.hypotheses || []).some((h) => (h.signalScan?.bars || 0) < 30)) flags.push({ id: 'sample', title: 'Perps sample is too small for a profitability verdict', detail: 'Two 24-bar histories produced zero qualifying 2% signals; verdicts remain INSUFFICIENT_SAMPLE.', source: 'data/research.json' });
  for (const m of markets) for (const flag of m.flags || []) flags.push({ id: `${m.ticker}-${flag}`, title: `${m.ticker}: ${flag}`, detail: flag === 'scheduled-market-maintenance' && m.importantInfo ? m.importantInfo : m.product, source: m.sourceUrl });
  for (const w of [...(marketsDoc.warnings || []), ...(candlesDoc.warnings || []), ...(ledger.warnings || [])]) {
    if (String(w.code || '').includes('bid-low')) flags.push({ id: `quality-${w.endpoint}-${w.t || ''}`, title: `Bad-tick flag: ${w.endpoint}`, detail: 'The official candle response contains a bid-low/price-low disagreement; retained and flagged.', source: 'data/candles.json' });
  }
  if (!account.credentialsConfigured) flags.push({ id: 'account', title: 'Account performance is not configured or verified', detail: 'No rotated credentials were used; all account values remain blank and no order was submitted.', source: 'data/account.json' });
  flags.push({ id: 'network', title: 'Direct sandbox API fetch failed', detail: verification.networkNote || 'Direct sandbox requests failed TLS/network verification; page-reader evidence was used instead.', source: 'verification.html' });
  const unique = [...new Map(flags.map((f) => [f.id, f])).values()];
  const body = `<div class="notice warn"><strong>Flagged for Review is part of the deliverable.</strong> These items are non-blocking evidence limitations, not hidden errors or proof of a strategy.</div>${table(['Flag', 'Why it matters', 'Source'], unique.map((f) => `<tr><td><strong>${esc(f.title)}</strong><br><code>${esc(f.id)}</code></td><td>${esc(f.detail)}</td><td>${f.source?.startsWith('https://') ? source(f.source, 'official response') : local(f.source, 'session evidence')}</td></tr>`))}${sectionTitle('Manual owner action', 'Revoke/rotate the previously exposed Demo key outside this repository workflow. Do not paste it into a page, command, log, URL, or external resource.')}`;
  write('flagged.html', page('Flagged for Review', body, 'flagged.html'));
}

const manifest = { schema: 'zencoryx-873-site-v1', generatedAt: new Date().toISOString(), sourceGeneratedAt: generated, pages: nav.map(([href]) => href), data: ['markets.json', 'candles.json', 'research.json', 'paper-ledger.json', 'paper-state.json', 'account.json', 'existing-replay.json', 'verification.json'] };
writeFileSync(path.join(SITE, 'data/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Built ${nav.length} pages in ${SITE}`);
