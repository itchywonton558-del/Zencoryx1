#!/usr/bin/env node
/** Build the isolated, static d69d5d37 review dashboard from pinned evidence. */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = path.join(ROOT, 'data/session-d69d5d37');
const DOCS = path.join(ROOT, 'docs/session-d69d5d37');
const CHECK = process.argv.includes('--check');
const pendingOutputs = new Map();
function emit(file, content) {
  if (CHECK) {
    pendingOutputs.set(file, content);
    return;
  }
  writeFileSync(file, content);
}
const REPOSITORY = 'itchywonton558-del/Zencoryx1';
const LIVE_COMMIT = '921c5ee9088e410b263e4deb6ff386c2994cbdaa';
const REPLAY_COMMIT = '9568ad52deec2557382d1d40c92b953fd848a5b4';
const FROZEN_COMMIT = '3618e0148b92e65369b92c7efb121248d164ed10';
const OFFICIAL = {
  demo: 'https://docs.kalshi.com/getting_started/demo_env',
  environments: 'https://docs.kalshi.com/getting_started/api_environments',
  markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  events: 'https://docs.kalshi.com/api-reference/events/get-events',
  perps: 'https://docs.kalshi.com/margin',
  perpsMarkets: 'https://docs.kalshi.com/margin-rest/market/get-markets',
  fees: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  pages: 'https://docs.github.com/en/pages',
  actions: 'https://docs.github.com/en/actions',
};

const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const gitBytes = (commit, file) => execFileSync('git', ['show', `${commit}:${file}`], {
  cwd: ROOT,
  maxBuffer: 64 * 1024 * 1024,
});
const gitJson = (commit, file) => JSON.parse(gitBytes(commit, file).toString('utf8'));
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const round4 = (value) => Math.round(value * 10000) / 10000;
const gitUrl = (commit, file) => `https://github.com/${REPOSITORY}/blob/${commit}/${file}`;
const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');
const blank = () => '<span class="blank">blank</span>';
const cell = (value) => value === null || value === undefined || value === '' ? blank() : escapeHtml(value);
const money = (value) => value === null || value === undefined || value === '' ? blank() : `$${Number(value).toFixed(4)}`;
const number = (value) => value === null || value === undefined || value === '' ? blank() : escapeHtml(value);
const link = (url, label = 'Official source') => url
  ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
  : blank();
const evidence = (url, label = 'Evidence') => url
  ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
  : blank();
const pill = (value, kind = '') => `<span class="pill ${escapeHtml(kind)}">${escapeHtml(value)}</span>`;

function table(headers, rows, className = '') {
  return `<div class="table-wrap ${className}"><table><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((value) => `<td>${value}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

const NAV = [
  ['index.html', 'Overview'],
  ['executive-summary.html', 'Executive summary'],
  ['findings.html', 'Findings'],
  ['trades.html', 'Trades'],
  ['charts.html', 'Charts'],
  ['stocks.html', 'Stocks'],
  ['perps.html', 'Perps'],
  ['futures.html', 'Futures'],
  ['commodities.html', 'Commodities'],
  ['verification.html', 'Verification'],
  ['limitations.html', 'Limitations'],
  ['flagged.html', 'Flagged for Review'],
];
function nav(active) {
  return `<nav class="nav" aria-label="Review dashboard">${NAV.map(([href, label]) => `<a class="${active === href ? 'active' : ''}" href="${href}">${escapeHtml(label)}</a>`).join('')}</nav>`;
}
function page(title, body, active) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · d69d5d37 demo review</title><link rel="stylesheet" href="style.css"></head>
<body><header class="top"><div><p class="eyebrow">ZENCORYX1 · SESSION D69D5D37</p><h1>${escapeHtml(title)}</h1></div><span class="demo-badge">DEMO / SIMULATION</span></header>
<div class="warning">Historical and simulated evidence only. No authenticated Kalshi account performance, production trading, or news causation is claimed.</div>
${nav(active)}<main>${body}</main><footer>Generated from pinned repository evidence and bounded public demo-API observations. <a href="flagged.html">Review flags</a>.</footer></body></html>`.replace(/^[ \t]+$/gm, '');
}
function writePage(name, title, body, active = name) {
  if (!CHECK) mkdirSync(DOCS, { recursive: true });
  emit(path.join(DOCS, name), page(title, body, active));
}
function writeJson(file, value) {
  if (!CHECK) mkdirSync(path.dirname(file), { recursive: true });
  emit(file, `${JSON.stringify(value, null, 2)}\n`);
}
function card(label, value, note = '') {
  return `<article class="card"><p>${escapeHtml(label)}</p><strong>${value}</strong>${note ? `<small>${escapeHtml(note)}</small>` : ''}</article>`;
}
function chart(title, rows) {
  if (!rows.length) return `<section><h2>${escapeHtml(title)}</h2><p>${blank()}</p></section>`;
  const width = 760;
  const rowHeight = 48;
  const height = rows.length * rowHeight + 54;
  const zero = 390;
  const scale = Math.max(...rows.map((row) => Math.abs(Number(row.value) || 0)), 1) / 220;
  const bars = rows.map((row, index) => {
    const y = 28 + index * rowHeight;
    const value = Number(row.value) || 0;
    const barWidth = Math.max(1, Math.abs(value) * scale);
    const x = value >= 0 ? zero : zero - barWidth;
    const color = value >= 0 ? '#087f5b' : '#c92a2a';
    return `<text x="12" y="${y + 17}" class="chart-label">${escapeHtml(row.label)}</text><line x1="${zero}" y1="${y - 10}" x2="${zero}" y2="${y + 22}" stroke="#dee2e6"/><rect x="${x}" y="${y}" width="${barWidth}" height="22" rx="3" fill="${color}"/><text x="${value >= 0 ? zero + barWidth + 8 : zero - barWidth - 8}" y="${y + 17}" text-anchor="${value >= 0 ? 'start' : 'end'}" class="chart-value">${escapeHtml(row.display ?? value)}</text>`;
  }).join('');
  return `<section><h2>${escapeHtml(title)}</h2><p class="muted">Simplified SVG; values are historical/backtest or simulated, not account returns.</p><svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(title)}"><line x1="${zero}" y1="12" x2="${zero}" y2="${height - 12}" stroke="#868e96" stroke-dasharray="4 4"/>${bars}</svg></section>`;
}

const inventory = readJson('data/session-d69d5d37/inventory-audit.json');
const connectorsDoc = readJson('data/session-d69d5d37/connectors.json');
const frozenResults = readJson('data/session-d69d5d37/replay/frozen/results.json');
const snapshotResults = readJson('data/session-d69d5d37/replay/snapshot/results.json');
const replayManifest = readJson('data/session-d69d5d37/replay/manifest.json');
const paperReplay = readJson('data/session-d69d5d37/paper-replay/ledger.json');
const meta = gitJson(LIVE_COMMIT, 'data/live/meta.json');
const portfolio = gitJson(LIVE_COMMIT, 'data/live/portfolio.json');
const robustness = gitJson(LIVE_COMMIT, 'data/live/robustness.json');
const account = gitJson(LIVE_COMMIT, 'docs/research/data/account.json');
const accountStatus = gitJson(LIVE_COMMIT, 'docs/research/data/status.json');
const releasePath = path.join(DATA, 'release.json');
const release = existsSync(releasePath) ? readJson('data/session-d69d5d37/release.json') : {
  pages: 'pending', pr: null, merged: null, rootLink: 'pending-final-integrator',
};

const pinnedFiles = [
  'data/live/meta.json',
  'data/live/portfolio.json',
  'data/live/robustness.json',
  'docs/research/data/account.json',
  'docs/research/data/status.json',
];
const pinnedProvenance = pinnedFiles.map((file) => {
  const bytes = gitBytes(LIVE_COMMIT, file);
  return { commit: LIVE_COMMIT, path: file, sha256: sha256(bytes), bytes: bytes.length, url: gitUrl(LIVE_COMMIT, file) };
});

function normalizeLabTrades(results, runName, commit) {
  const output = [];
  for (const hypothesis of results.hypotheses || []) {
    for (const [index, trade] of (hypothesis.trades || []).entries()) {
      const isH1 = hypothesis.id === 'H-EED-1';
      const direction = trade.direction || (Number(trade.delta) < 0 ? 'down' : 'up');
      const settled = ['yes', 'no'].includes(trade.result) && Number.isFinite(Number(trade.payout));
      const pnl = settled && [trade.entry, trade.fee].every((value) => Number.isFinite(Number(value)))
        ? round4(Number(trade.payout) - Number(trade.entry) - Number(trade.fee))
        : null;
      output.push({
        id: `${runName}:${hypothesis.id}:${trade.ticker || index}:${trade.ts || trade.entryTs || index}`,
        mode: 'historical-backtest',
        replay: runName,
        strategy: hypothesis.id,
        tradeType: isH1 ? 'mean_reversion' : 'liquidity_filtered_mean_reversion',
        category: trade.topic || 'unclassified',
        ticker: trade.ticker || null,
        title: trade.title || null,
        side: trade.side || null,
        entry: trade.entry ?? null,
        fee: trade.fee ?? null,
        payout: trade.payout ?? null,
        result: trade.result ?? null,
        status: settled ? 'settled' : 'open',
        pnl,
        pnlBasis: settled ? 'payout - entry - fee; frozen lab arithmetic' : null,
        reasonCode: isH1
          ? (direction === 'down' ? 'downward-swing-fade' : 'upward-swing-fade')
          : 'liquidity-filtered-swing-fade',
        reasoning: isH1
          ? `Recorded ${direction} swing; pre-registered fade side ${trade.side || 'blank'} at the model price. No news cause is asserted.`
          : `Recorded ${direction} swing with volume ${trade.swingVolume ?? 'blank'} against threshold ${trade.volThreshold ?? 'blank'}; pre-registered liquidity-filtered fade. No news cause is asserted.`,
        sourceUrl: trade.source_url || trade.api_url || OFFICIAL.markets,
        evidenceUrl: gitUrl(commit, 'scripts/session-eed557b7/HYPOTHESIS.md'),
      });
    }
  }
  return output;
}

function normalizePaperTrades() {
  return (paperReplay.trades || []).map((trade) => ({
    id: trade.id,
    mode: 'guarded-paper-replay',
    replay: 'pinned-snapshot',
    strategy: trade.strategy || 'H-EED-1',
    tradeType: trade.tradeType || 'mean_reversion',
    category: trade.category || trade.topic || 'unclassified',
    ticker: trade.ticker,
    title: trade.title || null,
    side: trade.side,
    entry: trade.entry,
    fee: trade.fee,
    payout: null,
    result: null,
    status: trade.status || 'open',
    pnl: null,
    pnlBasis: 'open simulated entry; no settlement inferred',
    reasonCode: trade.reasonCode,
    reasoning: trade.reasoning,
    sourceUrl: trade.sources?.market || paperReplay.source?.market || OFFICIAL.markets,
    evidenceUrl: gitUrl(REPLAY_COMMIT, 'scripts/session-eed557b7/paper-run.mjs'),
  }));
}

function normalizeSimulatedTrades() {
  const normalize = (trade, status) => ({
    id: trade.id,
    mode: 'repository-simulated-paper',
    replay: 'pinned-collector-snapshot',
    strategy: trade.strategy || 'unclassified',
    tradeType: trade.base || trade.strategy || 'simulated-paper',
    category: trade.topic || 'unclassified',
    ticker: trade.ticker || null,
    title: trade.title || null,
    side: trade.side || null,
    entry: trade.entryPrice ?? null,
    fee: null,
    payout: trade.payout ?? null,
    result: trade.resolution ?? null,
    status,
    pnl: status === 'settled' ? (trade.pnl ?? null) : null,
    pnlBasis: status === 'settled' ? 'recorded simulated ledger pnl; fees excluded by source' : 'open simulated position; no realized pnl',
    reasonCode: trade.exitReason || trade.basis || 'simulated-paper-entry',
    reasoning: `Recorded simulated ledger reason: ${trade.exitReason || trade.basis || 'entry'}; no account order or causal news claim.`,
    sourceUrl: trade.source_url || OFFICIAL.markets,
    evidenceUrl: gitUrl(LIVE_COMMIT, 'data/live/portfolio.json'),
  });
  return [
    ...(portfolio.closedTrades || []).map((trade) => normalize(trade, 'settled')),
    ...(portfolio.openPositions || []).map((trade) => normalize(trade, 'open')),
  ];
}

const trades = [
  ...normalizeLabTrades(frozenResults, 'frozen-original', FROZEN_COMMIT),
  ...normalizeLabTrades(snapshotResults, 'pinned-snapshot', REPLAY_COMMIT),
  ...normalizePaperTrades(),
  ...normalizeSimulatedTrades(),
];

function hypothesisRows(results, runName, commit) {
  return (results.hypotheses || []).map((hypothesis) => ({
    run: runName,
    id: hypothesis.id,
    name: hypothesis.name,
    verdict: hypothesis.verdict,
    n: hypothesis.base?.n ?? null,
    wins: hypothesis.base?.wins ?? null,
    losses: hypothesis.base?.losses ?? null,
    net: hypothesis.base?.net ?? null,
    meanPerTrade: hypothesis.base?.meanPerTrade ?? null,
    totalFees: hypothesis.base?.totalFees ?? null,
    gates: hypothesis.gates || {},
    bootstrapCi95: hypothesis.battery?.bootstrap?.ci95 || null,
    permutationP: hypothesis.battery?.permutation?.p ?? null,
    oosPositive: hypothesis.gates?.oosPositive ?? null,
    topicBreadth: hypothesis.gates?.topicBreadth ?? null,
    sourceUrl: gitUrl(commit, 'scripts/session-eed557b7/HYPOTHESIS.md'),
    officialSource: OFFICIAL.fees,
    evidencePath: `data/session-d69d5d37/replay/${runName === 'frozen-original' ? 'frozen' : 'snapshot'}/results.json`,
  }));
}
const hypotheses = [
  ...hypothesisRows(frozenResults, 'frozen-original', FROZEN_COMMIT),
  ...hypothesisRows(snapshotResults, 'pinned-snapshot', REPLAY_COMMIT),
];

const marginRows = inventory.marginRows || [];
const eventRows = inventory.eventContractRows || [];
const category = (id, title, rows, note, extra = {}) => ({
  id, title, rows, note,
  completeInventoryCount: null,
  status: 'flagged',
  officialSource: id === 'stocks' || id === 'futures' ? OFFICIAL.markets : OFFICIAL.perpsMarkets,
  ...extra,
});
const categories = [
  category('stocks', 'Stocks', marginRows.filter((row) => row.asset_class === 'Equities'),
    'Representative equities perps are observed. Direct binary stock event contracts are not established; the empty KXAAPL series check is not exhaustive.', {
      directBinaryRows: [],
      directBinaryStatus: 'not-established',
    }),
  category('perps', 'Perpetual futures / perps', marginRows,
    'Representative margin markets are observed across Equities, Crypto, Metals, and Energy. This is not a complete perps inventory and is not integrated into the collector.'),
  category('futures', 'Futures', marginRows,
    'Perps are perpetual futures under the official Perps API documentation. Dated/traditional futures coverage remains blank and unverified.', {
      datedFuturesRows: [],
      datedFuturesStatus: 'not-established',
    }),
  category('commodities', 'Commodities', [
    ...marginRows.filter((row) => ['Metals', 'Energy'].includes(row.asset_class)),
    ...eventRows,
  ], 'Representative metals/energy perps and binary gas/WTI event contracts are observed. Counts are not exhaustive; finalized rows are not active inventory.'),
];

const flags = [
  {
    id: 'F-D69-01', severity: 'high', title: 'Exposed demo private key requires owner rotation',
    detail: 'The supplied key is treated as exposed. It was not copied, logged, committed, or used for authenticated requests.',
    action: 'Revoke/rotate through the account owner and provision any replacement only in authorized GitHub secrets.',
    officialSource: OFFICIAL.environments, evidenceUrl: gitUrl(LIVE_COMMIT, 'docs/research/data/account.json'),
  },
  {
    id: 'F-D69-02', severity: 'high', title: 'Actual demo-account performance is unverified',
    detail: `The pinned historical account snapshot says ${account.status}; balance, portfolio, positions, fills, and orders are null. This is not a current account probe.`,
    action: 'Keep account-performance fields blank until an authorized, rotated-credential read is completed; never substitute simulated paper P&L.',
    officialSource: OFFICIAL.environments, evidenceUrl: gitUrl(LIVE_COMMIT, 'docs/research/data/account.json'),
  },
  {
    id: 'F-D69-03', severity: 'high', title: 'Requested asset coverage is not integrated end to end',
    detail: 'The pinned collector snapshot covers five event-contract topic buckets. Representative perps were verified, but complete stocks/perps/futures/commodities inventory and collection remain unverified.',
    action: 'Keep exhaustive counts blank and flagged; add margin/asset-class collection only under a separate claimed scope with safe demo controls.',
    officialSource: OFFICIAL.perps, evidenceUrl: gitUrl(LIVE_COMMIT, 'data/live/meta.json'),
  },
  {
    id: 'F-D69-04', severity: 'medium', title: 'No robust profitability verdict',
    detail: 'Pinned snapshot replay: H-EED-1 is LOW_N with topicBreadth=false; H-EED-2 is REJECTED. The frozen original also remains rejected/under-powered.',
    action: 'Do not promote a strategy or infer causation from price moves, events, or candidate news links.',
    officialSource: OFFICIAL.fees, evidenceUrl: gitUrl(REPLAY_COMMIT, 'scripts/session-eed557b7/HYPOTHESIS.md'),
  },
  {
    id: 'F-D69-05', severity: 'medium', title: 'Existing paper runner has timestamp safeguards outside this scope',
    detail: 'An unguarded offline run used an old baseline. The isolated replay filters published entries by aligned timestamps and active markets; the existing runner was not modified.',
    action: 'Review the runner separately before relying on its forward loop for settlements or performance.',
    officialSource: OFFICIAL.markets, evidenceUrl: gitUrl(REPLAY_COMMIT, 'scripts/session-eed557b7/paper-run.mjs'),
  },
  {
    id: 'F-D69-06', severity: 'medium', title: 'Simulated paper ledger is not account performance',
    detail: `The pinned portfolio note says simulated paper trading only and fees are excluded. Its ${portfolio.summary?.closedTrades ?? 'blank'} closed trades are not Kalshi fills.`,
    action: 'Label every such row simulated and keep actual account balance/P&L blank.',
    officialSource: OFFICIAL.demo, evidenceUrl: gitUrl(LIVE_COMMIT, 'data/live/portfolio.json'),
  },
  {
    id: 'F-D69-07', severity: 'medium', title: 'Inventory audit is bounded, not exhaustive',
    detail: 'Public demo API reads were used only through the web fetcher; the sandbox TLS connection failed. Optional category/limit parameters were not relied on as filters.',
    action: 'Re-fetch and pin a complete inventory in GitHub Actions before claiming coverage totals.',
    officialSource: OFFICIAL.perpsMarkets, evidenceUrl: inventory.marginResponse.url,
  },
  {
    id: 'F-D69-08', severity: 'medium', title: 'Connected-tool limitations require manual review',
    detail: 'Vercel is enabled but was used read-only; Supabase, Linear, Notion, and Google connectors are disconnected. No external writes were made to them.',
    action: 'Use only GitHub for this session; manually review any future connector integration separately.',
    officialSource: 'https://vercel.com/docs', evidenceUrl: 'data/dashboard.json',
  },
  {
    id: 'F-D69-09', severity: 'medium', title: 'Pages deployment and shared navigation are separate release checks',
    detail: `Pages status in this build: ${release.pages}. The isolated dashboard does not edit shared root navigation; root link status: ${release.rootLink}.`,
    action: 'Confirm a successful Pages build for the merged commit and request a final-integrator link; never merge a broken site.',
    officialSource: OFFICIAL.pages, evidenceUrl: `https://github.com/${REPOSITORY}/actions`,
  },
];

const verificationRows = [
  {
    check: 'Demo environment and mock funds', value: 'Demo REST root and separate credentials confirmed from official documentation.',
    status: 'official-doc-verified', officialSource: OFFICIAL.demo, evidenceUrl: OFFICIAL.environments,
  },
  {
    check: 'Public event-contract market API', value: 'GET /trade-api/v2/markets; bounded demo responses saved as representative rows.',
    status: 'official-doc-and-api-observed', officialSource: OFFICIAL.markets, evidenceUrl: inventory.eventContractRows[0]?.sourceUrl || OFFICIAL.markets,
  },
  {
    check: 'Public margin/perps market API', value: 'GET /trade-api/v2/margin/markets; representative asset_class and underlying_ticker fields observed.',
    status: 'official-doc-and-api-observed', officialSource: OFFICIAL.perpsMarkets, evidenceUrl: inventory.marginResponse.url,
  },
  {
    check: 'Frozen replay reproducibility', value: 'Byte-identical results.json; five input/runner/hypothesis hashes verified from the frozen Git commit.',
    status: 'local-replay-verified', officialSource: OFFICIAL.fees, evidenceUrl: gitUrl(FROZEN_COMMIT, 'scripts/session-eed557b7/lab.mjs'),
  },
  {
    check: 'Pinned snapshot replay', value: 'H-EED-1 LOW_N; H-EED-2 REJECTED. Historical snapshot, not a fresh profitability claim.',
    status: 'historical-replay-verified', officialSource: OFFICIAL.fees, evidenceUrl: gitUrl(REPLAY_COMMIT, 'scripts/session-eed557b7/lab.mjs'),
  },
  {
    check: 'Guarded paper replay', value: `${paperReplay.summary.total} eligible open simulated entries; ${paperReplay.summary.excluded} excluded; realized P&L $${paperReplay.summary.realizedPnl}.`,
    status: 'simulated-only', officialSource: OFFICIAL.markets, evidenceUrl: gitUrl(REPLAY_COMMIT, 'scripts/session-eed557b7/paper-run.mjs'),
  },
  {
    check: 'Repository simulated paper portfolio', value: `${portfolio.summary?.closedTrades ?? 'blank'} closed / ${portfolio.summary?.openPositions ?? 'blank'} open simulated positions; realized P&L $${portfolio.summary?.realizedPnl ?? 'blank'}; fees excluded by source.`,
    status: 'simulated-only', officialSource: OFFICIAL.demo, evidenceUrl: gitUrl(LIVE_COMMIT, 'data/live/portfolio.json'),
  },
  {
    check: 'Actual demo account', value: null,
    status: 'unverified-flagged', officialSource: OFFICIAL.environments, evidenceUrl: gitUrl(LIVE_COMMIT, 'docs/research/data/account.json'),
  },
  {
    check: 'Complete requested asset inventory', value: null,
    status: 'unverified-flagged', officialSource: OFFICIAL.perpsMarkets, evidenceUrl: inventory.marginResponse.url,
  },
  {
    check: 'GitHub Pages deployment', value: release.pages,
    status: release.pages === 'confirmed' ? 'confirmed' : 'pending-flagged', officialSource: OFFICIAL.pages, evidenceUrl: release.pr || `https://github.com/${REPOSITORY}/actions`,
  },
];

const dashboard = {
  schema: 'zencoryx-d69d5d37-dashboard-v1',
  generatedDate: '2026-12-18',
  environment: 'kalshi-demo',
  disclaimer: 'Historical backtest and simulated paper evidence only. No authenticated account performance, production trading, or news causation.',
  release,
  sources: {
    officialDocs: OFFICIAL,
    pinnedRepository: pinnedProvenance,
    replayManifest,
    inventoryAudit: 'data/session-d69d5d37/inventory-audit.json',
    connectors: 'data/session-d69d5d37/connectors.json',
  },
  metrics: {
    collectorSnapshot: {
      generatedIso: meta.generatedIso,
      counts: meta.counts,
      topics: meta.topics,
      authUsed: meta.authUsed,
      scope: 'Repository collector snapshot; not exchange-wide inventory.',
      sourceUrl: gitUrl(LIVE_COMMIT, 'data/live/meta.json'),
    },
    simulatedPaper: {
      generatedIso: new Date((portfolio.generatedAt || 0) * 1000).toISOString(),
      summary: portfolio.summary,
      note: portfolio.note,
      sourceUrl: gitUrl(LIVE_COMMIT, 'data/live/portfolio.json'),
    },
    robustness: {
      generatedIso: robustness.generatedIso,
      verdict: robustness.verdict,
      overall: robustness.overall,
      byStrategy: robustness.byStrategy,
      sourceUrl: gitUrl(LIVE_COMMIT, 'data/live/robustness.json'),
    },
    actualDemoAccountPerformance: null,
    actualDemoAccountStatus: 'unverified',
    historicalAccountSnapshot: {
      status: account.status,
      balance: account.balance ?? null,
      portfolio: account.portfolio ?? null,
      positions: account.positions ?? null,
      fills: account.fills ?? null,
      orders: account.orders ?? null,
      note: account.note,
      generatedIso: accountStatus.generatedIso,
      sourceUrl: gitUrl(LIVE_COMMIT, 'docs/research/data/account.json'),
    },
  },
  hypotheses,
  categories,
  connectors: connectorsDoc.connectors,
  flags,
  verification: verificationRows,
  trades,
  paperReplay: {
    summary: paperReplay.summary,
    excluded: paperReplay.excluded,
    source: paperReplay.source,
  },
};

writeJson(path.join(DATA, 'dashboard.json'), dashboard);
writeJson(path.join(DOCS, 'data/dashboard.json'), dashboard);

const style = `:root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#17202a;background:#f6f8fa;line-height:1.5}*{box-sizing:border-box}body{margin:0}a{color:#0b6bcb;text-decoration:none}a:hover{text-decoration:underline}.top{max-width:1180px;margin:0 auto;padding:30px 24px 12px;display:flex;justify-content:space-between;gap:20px;align-items:center}.top h1{margin:2px 0;font-size:30px;letter-spacing:-.04em}.eyebrow{font-size:11px;font-weight:800;letter-spacing:.14em;color:#667085;margin:0}.demo-badge,.pill{display:inline-block;border-radius:999px;padding:5px 10px;font-size:11px;font-weight:800;letter-spacing:.04em}.demo-badge{background:#fff4e6;color:#9a4d00;border:1px solid #ffd8a8}.warning{max-width:1180px;margin:0 auto 16px;padding:12px 24px;background:#fff4e6;color:#7a4100;font-size:13px}.nav{max-width:1180px;margin:0 auto;padding:0 24px 18px;display:flex;flex-wrap:wrap;gap:6px}.nav a{padding:7px 10px;border-radius:7px;color:#475467;font-size:12px;font-weight:650}.nav a.active,.nav a:hover{background:#e7f0fb;color:#0b5cad;text-decoration:none}main{max-width:1180px;margin:0 auto;padding:0 24px 42px}h2{margin:28px 0 10px;font-size:20px;letter-spacing:-.02em}h3{margin:22px 0 8px;font-size:16px}p{margin:8px 0}.muted,small{color:#667085}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin:18px 0}.card{background:white;border:1px solid #e4e7ec;border-radius:12px;padding:16px;box-shadow:0 1px 2px #10182808}.card p{margin:0 0 8px;color:#667085;font-size:12px;font-weight:700}.card strong{display:block;font-size:25px;letter-spacing:-.03em}.card small{display:block;margin-top:7px}.panel{background:white;border:1px solid #e4e7ec;border-radius:12px;padding:18px;margin:14px 0}.callout{border-left:4px solid #f59e0b;background:#fffbeb;padding:14px 16px;margin:16px 0}.danger{border-left-color:#d92d20;background:#fef3f2}.success{border-left-color:#087f5b;background:#ecfdf3}.table-wrap{overflow-x:auto;background:white;border:1px solid #e4e7ec;border-radius:10px;margin:12px 0}table{border-collapse:collapse;width:100%;font-size:12px}th,td{text-align:left;vertical-align:top;padding:10px 11px;border-bottom:1px solid #eaecf0}th{background:#f2f4f7;color:#475467;font-size:11px;text-transform:uppercase;letter-spacing:.04em}tr:last-child td{border-bottom:0}.blank{color:#98a2b3;font-style:italic}.pill{background:#eef2f6;color:#475467}.pill.high{background:#fef3f2;color:#b42318}.pill.medium{background:#fffaeb;color:#b54708}.pill.success{background:#ecfdf3;color:#067647}.chart{width:100%;height:auto;background:white;border:1px solid #e4e7ec;border-radius:10px}.chart-label{font-size:12px;fill:#344054}.chart-value{font-size:12px;fill:#344054;font-weight:700}details{margin:3px 0}summary{cursor:pointer;color:#0b6bcb}footer{max-width:1180px;margin:0 auto;padding:20px 24px 34px;color:#667085;font-size:12px;border-top:1px solid #e4e7ec}.grid-2{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}.tag{font-size:11px;font-weight:800;color:#667085;text-transform:uppercase;letter-spacing:.06em}code{font-size:11px;word-break:break-all}@media(max-width:600px){.top{padding:22px 16px 10px}.top h1{font-size:24px}.warning,.nav,main,footer{padding-left:16px;padding-right:16px}.card strong{font-size:21px}}`;
emit(path.join(DOCS, 'style.css'), style);

const hypothesisTable = (rows) => table(
  ['Run', 'Hypothesis', 'Verdict', 'N', 'Wins / losses', 'Net', 'Mean / trade', 'Fees', 'Key gates', 'Official source', 'Evidence'],
  rows.map((row) => [
    cell(row.run), cell(`${row.id} — ${row.name}`), pill(row.verdict, row.verdict === 'REJECTED' ? 'high' : 'medium'),
    number(row.n), `${number(row.wins)} / ${number(row.losses)}`, money(row.net), money(row.meanPerTrade), money(row.totalFees),
    cell(`sample=${row.gates.sampleGate ?? 'blank'}; breadth=${row.gates.topicBreadth ?? 'blank'}; bootstrap=${row.gates.bootstrapCiAboveZero ?? 'blank'}; permutation=${row.gates.permutationP_lt_005 ?? 'blank'}; OOS=${row.gates.oosPositive ?? 'blank'}`),
    link(row.officialSource, 'Kalshi fee schedule'), evidence(row.sourceUrl, 'Frozen rule'),
  ]),
);

const inventoryTable = (rows, event = false) => table(
  ['Ticker', 'Type', 'Asset class', 'Underlying / event', 'Status', 'Contract size', 'Official source'],
  rows.map((row) => [
    cell(row.ticker), cell(event ? row.market_type : 'perp'), cell(row.asset_class || 'not supplied'),
    cell(event ? row.event_ticker : row.underlying_ticker), pill(row.status || 'blank', row.status === 'active' ? 'success' : 'medium'),
    cell(event ? 'n/a — binary event contract' : row.contract_size), link(row.sourceUrl, 'Demo API row'),
  ]),
);

const tradeTable = (rows) => table(
  ['Mode / replay', 'Strategy / type', 'Category', 'Ticker', 'Side / entry', 'Status / result', 'P&L', 'Reasoning / category', 'Official source'],
  rows.map((trade) => [
    cell(`${trade.mode} / ${trade.replay}`), cell(`${trade.strategy} / ${trade.tradeType}`), cell(trade.category), cell(trade.ticker),
    cell(`${trade.side || 'blank'} / ${trade.entry ?? 'blank'}`), cell(`${trade.status} / ${trade.result || 'blank'}`), money(trade.pnl),
    `<details><summary>${escapeHtml(trade.reasonCode || 'blank')}</summary>${escapeHtml(trade.reasoning || '')}</details>`,
    `${link(trade.sourceUrl, 'Demo API')}${trade.evidenceUrl ? `<br>${evidence(trade.evidenceUrl, 'Recorded rule / ledger')}` : ''}`,
  ]),
);

// Overview and executive summary.
const h1 = snapshotResults.hypotheses.find((item) => item.id === 'H-EED-1');
const h2 = snapshotResults.hypotheses.find((item) => item.id === 'H-EED-2');
const overviewBody = `
<div class="callout danger"><strong>Release posture: review required.</strong> No robust strategy is established and actual demo-account performance is unverified. The dashboard is intentionally isolated at <code>/docs/session-d69d5d37/</code>; shared root navigation has not been edited.</div>
<div class="cards">
${card('Pinned replay · H-EED-1', pill(h1?.verdict || 'blank', 'medium'), `${h1?.base?.n ?? 'blank'} resolved trades · net ${h1 ? money(h1.base.net) : blank()}`)}
${card('Pinned replay · H-EED-2', pill(h2?.verdict || 'blank', 'high'), `${h2?.base?.n ?? 'blank'} resolved trades · net ${h2 ? money(h2.base.net) : blank()}`)}
${card('Guarded paper replay', `${paperReplay.summary.total} open`, `${paperReplay.summary.excluded} excluded · simulated only`)}
${card('Actual demo account', blank(), 'No authenticated request · flagged')}
</div>
<section class="panel"><h2>What this dashboard contains</h2><p>Pre-registered hypothesis results, causal-test gates and robustness critiques, categorized trade reasoning, simplified charts, bounded public demo inventory observations, connector limitations, and explicit review flags.</p><p><a href="executive-summary.html">Read the executive summary</a> · <a href="findings.html">Inspect findings</a> · <a href="verification.html">Verify sources</a></p></section>
<section class="panel"><h2>Evidence boundaries</h2><ul><li>Repository snapshots are historical evidence, not fresh exchange verification.</li><li>Public demo API rows are bounded observations, not exhaustive inventory.</li><li>Simulated paper trades are not Kalshi fills and are never presented as account performance.</li><li>Unsupported or unconfirmed values remain blank and appear on the Flagged for Review page.</li></ul></section>`;
writePage('index.html', 'Demo strategy & evidence review', overviewBody, 'index.html');

const executiveBody = `
<div class="cards">
${card('Collector snapshot', meta.counts?.watch ?? blank(), `${meta.generatedIso} · repository watched markets, not total Kalshi inventory`)}
${card('Simulated closed trades', portfolio.summary?.closedTrades ?? blank(), `realized P&L ${portfolio.summary ? money(portfolio.summary.realizedPnl) : blank()} · fees excluded`)}
${card('Simulated open positions', portfolio.summary?.openPositions ?? blank(), 'Not account positions')}
${card('Account performance', blank(), 'Unverified; no authenticated call')}
</div>
<section class="panel"><h2>Executive finding</h2><p>The frozen hypotheses were tested without changing their rules. On the pinned later snapshot, H-EED-1 remains <strong>LOW_N</strong> because topic breadth fails even though its net is positive; H-EED-2 is <strong>REJECTED</strong>. The guarded forward replay has three open simulated entries and no settled trades. These observations do not establish profitability or causation.</p></section>
<section class="panel"><h2>Coverage and safety</h2><ul><li>Representative equities, crypto, metals, and energy perps were observed through the public demo margin API.</li><li>Direct binary stock and dated-futures coverage is not established; exhaustive counts are blank.</li><li>The exposed demo key must be revoked/rotated by the owner. No key was used.</li><li>GitHub is the only external write path used for this session. Vercel was read-only; other connectors are disconnected.</li></ul><p><a href="flagged.html">Open all Flagged for Review items</a></p></section>
<h2>Hypothesis scorecard</h2>${hypothesisTable(hypotheses)}`;
writePage('executive-summary.html', 'Executive summary', executiveBody, 'executive-summary.html');

const findingsBody = `
<div class="callout"><strong>Causal-test interpretation:</strong> permutation, bootstrap, walk-forward, leave-one-topic-out, cost stress, and filter checks are reported as recorded by the frozen lab. A positive net or p-value is not proof of causation, especially with multiple hypothesis families and structural agreement.</div>
<h2>Frozen and pinned replay results</h2>${hypothesisTable(hypotheses)}
<section class="panel"><h2>Robustness critique</h2><ul>
<li><strong>Structural agreement:</strong> H-EED-1 records <code>sideIsAlwaysFade=true</code>; its agreement filter is vacuous by construction and is not independent evidence.</li>
<li><strong>Topic concentration:</strong> the pinned H-EED-1 trades are concentrated in crypto and gas; the topic-breadth gate fails.</li>
<li><strong>H-EED-2 instability:</strong> the pinned result has failed bootstrap, permutation, out-of-sample, leave-one-topic-out, cost, and filter robustness gates.</li>
<li><strong>Multiplicity:</strong> raw p-values are not adjusted for the repository’s multiple hypothesis families; no discovery claim is made.</li>
<li><strong>Execution model:</strong> entries assume recorded model prices and simplified fees; no queue, latency, fill, or account execution model is established.</li>
<li><strong>News/events:</strong> event and candidate news links may annotate moves only. No causal news claim is made without evidence.</li>
</ul></section>
<section class="panel"><h2>Frozen original versus pinned snapshot</h2><p>The frozen original replay is byte-identical to the recorded historical result. The later snapshot uses different pinned input hashes and produces different sample counts; it is not a fresh Kalshi verification.</p><p>${link(OFFICIAL.fees, 'Official fee schedule')} · ${evidence(gitUrl(FROZEN_COMMIT, 'scripts/session-eed557b7/HYPOTHESIS.md'), 'Frozen hypothesis')} · ${evidence(gitUrl(REPLAY_COMMIT, 'scripts/session-eed557b7/lab.mjs'), 'Frozen runner')}</p></section>`;
writePage('findings.html', 'Findings & robustness', findingsBody, 'findings.html');

const tradeGroups = [
  ['Frozen original · historical backtest', trades.filter((trade) => trade.replay === 'frozen-original')],
  ['Pinned snapshot · historical backtest', trades.filter((trade) => trade.replay === 'pinned-snapshot')],
  ['Guarded paper replay · simulated open entries', trades.filter((trade) => trade.mode === 'guarded-paper-replay')],
  ['Pinned collector ledger · repository simulated paper', trades.filter((trade) => trade.mode === 'repository-simulated-paper')],
];
const tradesBody = `
<div class="callout danger"><strong>Not account performance.</strong> Historical backtest rows use recorded resolutions and frozen arithmetic. Paper rows are simulated. Every row retains its category and reasoning; no news cause is inferred.</div>
<p>${trades.length} normalized trade rows. Open rows have blank realized P&L. Source links point to the public demo API or official documentation; evidence links point to the pinned rule or ledger.</p>
${tradeGroups.map(([title, rows]) => `<h2>${escapeHtml(title)} <span class="tag">${rows.length} rows</span></h2>${rows.length ? tradeTable(rows) : '<p>No rows in this group.</p>'}`).join('')}`;
writePage('trades.html', 'Categorized trade ledger', tradesBody, 'trades.html');

const chartRows = hypotheses.filter((row) => row.run === 'pinned-snapshot').map((row) => ({
  label: row.id, value: Number(row.net) || 0, display: money(row.net),
}));
const simulatedRows = Object.entries(portfolio.summary?.byStrategy || {}).map(([name, row]) => ({
  label: name,
  value: Number(row.realizedPnl ?? row.totalPnl) || 0,
  display: money(row.realizedPnl ?? row.totalPnl),
}));
const chartsBody = `
<div class="callout"><strong>Simplified charts, not performance promises.</strong> Positive and negative values use the recorded historical backtest or simulated ledger units. Open trades are excluded from realized P&L charts.</div>
<div class="grid-2">${chart('Pinned backtest net by hypothesis', chartRows)}${chart('Simulated realized P&L by strategy · fees excluded', simulatedRows)}</div>
<section class="panel"><h2>Topic counts · pinned H-EED-1</h2>${table(['Topic', 'Resolved trades'], Object.entries(h1?.battery?.topicBreadth?.byTopic || {}).map(([topic, count]) => [cell(topic), number(count), link(OFFICIAL.markets, 'Official market API')]))}<p class="muted">Counts describe the replay universe, not total market inventory.</p></section>`;
writePage('charts.html', 'Simplified charts', chartsBody, 'charts.html');

function categoryPage(categoryItem) {
  const isStocks = categoryItem.id === 'stocks';
  const isFutures = categoryItem.id === 'futures';
  const rows = categoryItem.rows || [];
  const body = `
  <div class="callout"><strong>Flagged coverage:</strong> ${escapeHtml(categoryItem.note)}</div>
  <div class="cards">${card('Representative rows', rows.length, 'Bounded observations only')}${card('Complete inventory count', blank(), 'Unverified; not inferred')}${card('Coverage status', pill('Flagged for Review', 'medium'), 'See flagged page')}</div>
  <h2>Observed rows</h2>${rows.length ? inventoryTable(rows, categoryItem.id === 'commodities') : '<p>No representative rows in this bounded audit.</p>'}
  ${isStocks ? `<h2>Direct binary stock event contracts</h2><div class="callout danger">${blank()} · not established</div><p>The KXAAPL series returned an empty response, but that single query does not prove all direct stock markets are unavailable. ${link(OFFICIAL.markets, 'Official event-market API')}</p>` : ''}
  ${isFutures ? `<h2>Dated / traditional futures</h2><div class="callout danger">${blank()} · not established</div><p>Perps above are perpetual futures and are not counted as dated futures. ${link(OFFICIAL.perps, 'Official Perps API')}</p>` : ''}
  <section class="panel"><h2>Inventory limitation</h2><p>${escapeHtml(inventory.limitations.join(' '))}</p><p>${link(categoryItem.officialSource, 'Official inventory API documentation')}</p></section>`;
  writePage(`${categoryItem.id}.html`, categoryItem.title, body, `${categoryItem.id}.html`);
}
for (const item of categories) categoryPage(item);

const verificationBody = `
<div class="callout"><strong>Line-by-line review:</strong> each row has an official source and, where applicable, a pinned repository evidence link. Blank means unverified, not zero.</div>
${table(['Check', 'Observed value', 'Status', 'Official source', 'Evidence'], verificationRows.map((row) => [cell(row.check), row.value === null ? blank() : cell(row.value), pill(row.status, row.status.includes('unverified') || row.status.includes('pending') ? 'high' : 'success'), link(row.officialSource), evidence(row.evidenceUrl, 'Evidence')]))}
<h2>Pinned repository inputs</h2>${table(['Commit', 'Path', 'SHA-256', 'Bytes', 'Evidence'], pinnedProvenance.map((row) => [cell(row.commit), cell(row.path), `<code>${row.sha256}</code>`, number(row.bytes), evidence(row.url, 'Git object')]))}
<h2>Replay input manifest</h2><p>${link(OFFICIAL.fees, 'Official fee schedule')} · ${evidence(gitUrl(REPLAY_COMMIT, 'scripts/session-eed557b7/HYPOTHESIS.md'), 'Frozen hypothesis')} · ${evidence(gitUrl(REPLAY_COMMIT, 'scripts/session-eed557b7/lab.mjs'), 'Frozen runner')}</p><pre><code>${escapeHtml(JSON.stringify(replayManifest.runs, null, 2))}</code></pre>`;
writePage('verification.html', 'Source-linked verification', verificationBody, 'verification.html');

const connectorRows = connectorsDoc.connectors.map((connector) => [
  cell(connector.name), pill(connector.status, connector.status === 'enabled' ? 'success' : 'medium'), cell(connector.observedUse), cell(connector.limitation), link(connector.sourceUrl, 'Official docs'),
]);
const limitationsBody = `
<div class="callout danger"><strong>GitHub-only boundary:</strong> no Vercel, Supabase, Linear, Notion, Google Drive, Docs, Sheets, or Slides resource was written. Status lookups do not imply integration or data freshness.</div>
<h2>Connected-tool limitations</h2>${table(['Connector', 'Status', 'Observed use', 'Limitation / manual review', 'Official source'], connectorRows)}
<section class="panel"><h2>Execution and security boundaries</h2><ul><li>Only the demo/mock-funds environment is in scope; no production trading.</li><li>The exposed demo private key is not used. Owner rotation/revocation is required.</li><li>No authenticated account read or order was attempted in this session.</li><li>Public demo API observations were made through the read-only web fetcher; the sandbox TLS route failed.</li><li>Existing scheduled collector/paper workflows are referenced as repository evidence, not claimed healthy solely from configuration.</li><li>Shared navigation, collector data, trading engine, credentials, and other sessions’ files were not edited.</li></ul></section>
<section class="panel"><h2>Official boundaries</h2><p>${link(OFFICIAL.demo, 'Kalshi demo environment')} · ${link(OFFICIAL.environments, 'Kalshi API environments')} · ${link(OFFICIAL.perps, 'Kalshi Perps API')} · ${link(OFFICIAL.pages, 'GitHub Pages')}</p></section>`;
writePage('limitations.html', 'Limitations & connected tools', limitationsBody, 'limitations.html');

const flaggedBody = `
<div class="callout danger"><h2 style="margin-top:0">Flagged for Review</h2><p>These irregularities are non-blocking for the isolated audit publication but must remain visible. They are not silently resolved by this dashboard.</p></div>
${table(['ID', 'Severity', 'Issue', 'Required action', 'Official source', 'Evidence'], flags.map((flag) => [cell(flag.id), pill(flag.severity, flag.severity), `<strong>${escapeHtml(flag.title)}</strong><br>${escapeHtml(flag.detail)}`, cell(flag.action), link(flag.officialSource), evidence(flag.evidenceUrl, 'Evidence')]))}
<section class="panel"><h2>Release checklist</h2><ul><li>Run the complete repository check and targeted replay tests.</li><li>Create and review the PR diff; do not merge another session’s work.</li><li>Merge only after the site and links pass.</li><li>Confirm the Pages build for the merged commit; retry failures.</li><li>Record the PR, merge, deployment, and final-integrator navigation request in <code>COORDINATION.md</code>.</li></ul></section>`;
writePage('flagged.html', 'Flagged for Review', flaggedBody, 'flagged.html');

if (CHECK) {
  const failures = [];
  for (const [file, expected] of pendingOutputs) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== expected) {
      failures.push(path.relative(ROOT, file));
    }
  }
  if (failures.length) {
    console.error(`[d69d5d37 build --check] stale generated files: ${failures.join(', ')}`);
    console.error('[d69d5d37 build --check] run node scripts/session-d69d5d37/build.mjs');
    process.exitCode = 1;
  } else {
    console.log(`[d69d5d37 build --check] current: ${pendingOutputs.size} generated files`);
  }
} else {
  console.log(`[d69d5d37 build] wrote ${categories.length} category pages, ${trades.length} trade rows, ${flags.length} flags`);
  console.log(`[d69d5d37 build] dashboard: ${path.relative(ROOT, path.join(DOCS, 'index.html'))}`);
}
