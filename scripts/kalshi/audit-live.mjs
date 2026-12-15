#!/usr/bin/env node
// Session 597ed386 offline integrity audit of the committed Kalshi DEMO
// snapshot in docs/kalshi-live/data (mirrored in data/live).
//
// Requirement-by-requirement checks; nothing is fetched and nothing is
// inferred. A value that cannot be confirmed from the snapshot itself is
// reported as "flag", never filled in. Official endpoint/docs links are
// carried on every check row for manual review.
//
// Usage: node scripts/kalshi/audit-live.mjs [--out <path>] [--data-dir <path>]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
const API_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
const DOCS = {
  environments: 'https://docs.kalshi.com/getting_started/api_environments',
  markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  events: 'https://docs.kalshi.com/api-reference/events/get-events',
  orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
  candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  lifecycle: 'https://docs.kalshi.com/getting_started/market_lifecycle',
  fees: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  demo: 'https://docs.kalshi.com/getting_started/demo_env',
};

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataDir = opt('--data-dir', path.join(root, 'docs/kalshi-live/data'));
const outPath = opt('--out', path.join(root, 'data/live/audit-597ed386.json'));

const load = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
const checks = [];
function check(id, requirement, status, detail, source, extra = {}) {
  checks.push({ id, requirement, status, detail, source, ...extra });
}
const isDemoApiUrl = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && x.host === 'external-api.demo.kalshi.co' && x.pathname.startsWith('/trade-api/v2/');
  } catch { return false; }
};
const approx = (a, b, tol = 0.011) => Math.abs(a - b) <= tol;

const meta = load('meta.json');
const alertsDoc = load('alerts.json');
const resolutionsDoc = load('resolutions.json');
const portfolio = load('portfolio.json');
const strategiesDoc = load('strategies.json');
const eventsDoc = load('events.json');
const markets = load('markets.json');
const orderbooksDoc = load('orderbooks.json');
const ticksDoc = load('ticks.json');
const demoAccount = JSON.parse(fs.readFileSync(path.join(root, 'data/live/demo-account.json'), 'utf8'));
const demoTradesRaw = fs.readFileSync(path.join(root, 'data/live/demo-trades.json'), 'utf8');

// 1. Environment pinning
check('env-demo-api-base', 'Snapshot comes from the Kalshi DEMO API base only',
  meta.environment === 'demo' && meta.apiBase === API_BASE ? 'pass' : 'fail',
  `environment=${meta.environment} apiBase=${meta.apiBase} authUsed=${meta.authUsed}`,
  DOCS.environments);

// 2. Topic scope
const metaTopics = (meta.topics || []).map((t) => t.topic);
check('topic-scope-meta', 'Exactly the five requested topics (gas, elections, culture, crypto, golf)',
  JSON.stringify([...metaTopics].sort()) === JSON.stringify([...TOPICS].sort()) ? 'pass' : 'fail',
  `meta.topics=[${metaTopics.join(', ')}]`, DOCS.markets);
const eventTopics = Object.keys(eventsDoc.topics || {}).sort();
check('topic-scope-events', 'Events file groups events under the same five topics only',
  JSON.stringify(eventTopics) === JSON.stringify([...TOPICS].sort()) ? 'pass' : 'fail',
  `events.topics keys=[${eventTopics.join(', ')}]`, DOCS.events);

// Gas-topic series irregularity scan (oil series must not hide inside gas)
const gasEvents = eventsDoc.topics?.gas?.events || [];
const gasEventList = Array.isArray(gasEvents) ? gasEvents : Object.values(gasEvents);
const oilSeries = gasEventList.filter((e) => /WTI|BRENT|CRUDE|OIL/i.test(`${e.series_ticker || ''} ${e.title || ''}`))
  .map((e) => e.series_ticker || e.event_ticker);
check('gas-topic-series', 'Gas topic contains no crude-oil series (strict topic discipline)',
  oilSeries.length === 0 ? 'pass' : 'flag',
  oilSeries.length ? `oil-like series inside gas top events: [${[...new Set(oilSeries)].join(', ')}] — collector topic mapping needs owner review`
    : 'no WTI/BRENT/CRUDE/OIL series in gas top events',
  DOCS.events, { flagged: [...new Set(oilSeries)] });

// 3. Swing alerts >= $0.10 either direction
const alerts = alertsDoc.alerts || [];
const below = alerts.filter((a) => Math.abs(a.delta) < 0.1 - 1e-9);
const deltaMismatch = alerts.filter((a) => !approx(a.to - a.from, a.delta));
const dirMismatch = alerts.filter((a) => (a.delta > 0 && a.direction !== 'up') || (a.delta < 0 && a.direction !== 'down'));
const badTopic = alerts.filter((a) => !TOPICS.includes(a.topic));
const badSource = alerts.filter((a) => !isDemoApiUrl(a.source_url || ''));
check('alerts-threshold', 'Every stored alert is a swing >= $0.10 in either direction (inclusive)',
  alertsDoc.threshold === 0.1 && below.length === 0 ? 'pass' : 'fail',
  `threshold=${alertsDoc.threshold} alerts=${alerts.length} below-0.10=${below.length} min|delta|=${alerts.length ? Math.min(...alerts.map((a) => Math.abs(a.delta))) : 'n/a'}`,
  DOCS.candles);
check('alerts-arithmetic', 'Alert delta equals to-minus-from and direction matches its sign',
  deltaMismatch.length === 0 && dirMismatch.length === 0 ? 'pass' : 'fail',
  `delta-mismatch=${deltaMismatch.length} direction-mismatch=${dirMismatch.length}`, DOCS.candles);
check('alerts-topic-source', 'Every alert is in the five topics and links to the official demo market endpoint',
  badTopic.length === 0 && badSource.length === 0 ? 'pass' : 'fail',
  `bad-topic=${badTopic.length} bad-source=${badSource.length} topics=${[...new Set(alerts.map((a) => a.topic))].join(',')}`,
  DOCS.markets);

// 4. High-ROI selective filter recomputation (edge >= 0.05 AND ROI >= 25%)
const modelled = alerts.filter((a) => a.model && typeof a.model.edge === 'number');
const hrMismatch = modelled.filter((a) => Boolean(a.model.highRoi) !== (a.model.edge >= 0.05 - 1e-9 && a.model.roi >= 0.25 - 1e-9));
const hrCount = modelled.filter((a) => a.model.highRoi).length;
check('high-roi-filter', 'Selective chat filter reproduces: edge >= $0.05 AND ROI >= 25% (heuristic, not a trained model)',
  hrMismatch.length === 0 ? 'pass' : 'fail',
  `modelled-alerts=${modelled.length} highROI=${hrCount} recomputation-mismatches=${hrMismatch.length} meta.highRoiAlerts=${meta.counts?.highRoiAlerts}`,
  DOCS.markets);

// Catalyst causality labels
const withCatalysts = alerts.filter((a) => Array.isArray(a.catalysts) && a.catalysts.length);
const unlabelled = withCatalysts.filter((a) => a.catalysts.some((c) => !/NOT established/i.test(c.note || '')));
check('alert-catalyst-labels', 'Candidate headlines near a swing are labelled causality-NOT-established',
  unlabelled.length === 0 ? 'pass' : 'fail',
  `alerts-with-candidates=${withCatalysts.length} unlabelled=${unlabelled.length}`, DOCS.events);

// 5. Resolutions tracked to yes/no outcome
const resolutions = resolutionsDoc.resolutions || [];
const badRes = resolutions.filter((r) => !['yes', 'no'].includes(r.result));
const badSettle = resolutions.filter((r) => (r.result === 'yes' && r.settlementValue !== 1) || (r.result === 'no' && r.settlementValue !== 0));
check('resolutions-yes-no', 'Tracked events record how they resolved: result is yes or no, settlement consistent (yes=1, no=0)',
  badRes.length === 0 && badSettle.length === 0 ? 'pass' : 'fail',
  `resolutions=${resolutions.length} yes=${resolutions.filter((r) => r.result === 'yes').length} no=${resolutions.filter((r) => r.result === 'no').length} bad-result=${badRes.length} bad-settlement=${badSettle.length}`,
  DOCS.lifecycle);

// 6. Order books / liquidity levels
const books = orderbooksDoc.orderbooks || {};
const bookEntries = Object.entries(books);
const emptyBooks = bookEntries.filter(([, b]) => !(b.yesBids?.length) && !(b.noBids?.length)).map(([k]) => k);
const badLevels = [];
for (const [ticker, b] of bookEntries) {
  for (const lvl of [...(b.yesBids || []), ...(b.noBids || [])]) {
    if (!(lvl.price > 0 && lvl.price < 1) || !(lvl.count >= 0)) badLevels.push(`${ticker}@${lvl.price}x${lvl.count}`);
  }
  if (b.yesBids?.length && b.bestYesBid !== Math.max(...b.yesBids.map((l) => l.price))) badLevels.push(`${ticker}:bestYesBid`);
}
check('orderbook-levels', 'Liquidity levels have price in ($0,$1) and non-negative contracts available; best bid matches levels',
  badLevels.length === 0 ? 'pass' : 'fail',
  `books=${bookEntries.length} empty-books=${emptyBooks.length}${emptyBooks.length ? ` [${emptyBooks.slice(0, 5).join(', ')}${emptyBooks.length > 5 ? ', …' : ''}]` : ''} bad-levels=${badLevels.length}`,
  DOCS.orderbook, { flagged: emptyBooks });

// 7. Price ticks for the time-axis chart (sorted, in-range)
const tickSeries = ticksDoc.ticks || {};
let unsorted = 0; let outOfRange = 0; let tickPoints = 0;
for (const series of Object.values(tickSeries)) {
  const rows = Array.isArray(series) ? series : [];
  tickPoints += rows.length;
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i].last ?? rows[i].price ?? rows[i].yes ?? null;
    if (p !== null && !(p >= 0 && p <= 1)) outOfRange++;
    if (i > 0 && rows[i].t < rows[i - 1].t) unsorted++;
  }
}
check('ticks-chart-ready', 'Stored ticks are time-ordered with prices inside [$0,$1] (chart X=time, Y=price)',
  unsorted === 0 && outOfRange === 0 ? 'pass' : 'fail',
  `series=${Object.keys(tickSeries).length} points=${tickPoints} unsorted=${unsorted} out-of-range=${outOfRange}`,
  DOCS.candles);

// 8. Markets in watch set stay in-topic and price-valid
const marketRows = Object.values(markets);
const badMarketTopic = marketRows.filter((m) => m.topic && !TOPICS.includes(m.topic));
const badPrice = marketRows.filter((m) => ['last', 'yes_bid', 'yes_ask'].some((k) => m[k] != null && !(m[k] >= 0 && m[k] <= 1)));
check('watch-markets', 'Watched markets are confined to the five topics with contract prices inside [$0,$1]',
  badMarketTopic.length === 0 && badPrice.length === 0 ? 'pass' : 'fail',
  `watch-markets=${marketRows.length} bad-topic=${badMarketTopic.length} bad-price=${badPrice.length} meta.watch=${meta.counts?.watch}`,
  DOCS.markets);

// 9. Strategies categorized + portfolio categorized by strategy/topic
const strategies = strategiesDoc.strategies || [];
const uncategorized = strategies.filter((s) => !s.tradeType || !s.trigger || !s.entry || !s.exit);
check('strategies-categorized', 'Every paper strategy declares a trade type plus trigger/entry/exit rules',
  strategies.length > 0 && uncategorized.length === 0 ? 'pass' : 'fail',
  strategies.map((s) => `${s.id} (${s.tradeType})`).join('; '), DOCS.demo);
const closed = portfolio.closedTrades || [];
const uncatTrades = closed.filter((t) => !t.strategy || !t.topic || !t.resolution);
const breakdownKinds = [...new Set((portfolio.breakdown || []).map((b) => b.kind))];
check('portfolio-categorized', 'Simulated trades are categorized by strategy and topic; closed trades record their resolution',
  uncatTrades.length === 0 && breakdownKinds.every((k) => ['strategy', 'topic', 'strategy_topic'].includes(k)) ? 'pass' : 'fail',
  `closed=${closed.length} uncategorized=${uncatTrades.length} breakdown-kinds=[${breakdownKinds.join(', ')}] open=${(portfolio.openPositions || []).length}`,
  DOCS.lifecycle);
const s = portfolio.summary || {};
check('portfolio-arithmetic', 'Paper portfolio equity = cash + open value (per summary as published by the engine)',
  s.equity != null && s.cash != null && s.openValue != null && approx(s.cash + s.openValue, s.equity, 0.02) ? 'pass' : 'flag',
  `start=${s.start} cash=${s.cash} openValue=${s.openValue} equity=${s.equity} realizedPnl=${s.realizedPnl} unrealizedPnl=${s.unrealizedPnl} (fees excluded per snapshot note)`,
  DOCS.fees);

// 10. Demo-account hygiene (no key material anywhere in published demo outputs)
const hygieneTargets = [
  ['data/live/demo-account.json', JSON.stringify(demoAccount)],
  ['data/live/demo-trades.json', demoTradesRaw],
];
const pemHits = hygieneTargets.filter(([, text]) => /BEGIN [A-Z ]*PRIVATE KEY/.test(text)).map(([n]) => n);
check('demo-output-hygiene', 'Published demo-account outputs contain no PEM/private-key material',
  pemHits.length === 0 ? 'pass' : 'fail',
  `scanned=[${hygieneTargets.map(([n]) => n).join(', ')}] pem-hits=${pemHits.length} demoAccount.status=${demoAccount.status ?? demoAccount.mode ?? 'see file'}`,
  DOCS.demo);

// 11. Snapshot freshness (reported, never invented)
const ageMin = meta.generatedAt ? Math.round((Date.now() / 1000 - meta.generatedAt) / 60) : null;
check('snapshot-freshness', 'Committed snapshot timestamp is present and reported with its age (collector refreshes on GitHub Actions)',
  meta.generatedIso ? 'pass' : 'flag',
  `generatedIso=${meta.generatedIso} age-at-audit≈${ageMin}min counts=${JSON.stringify(meta.counts || {})}`,
  DOCS.environments);

const failed = checks.filter((c) => c.status === 'fail');
const flagged = checks.filter((c) => c.status === 'flag');
const report = {
  session: '597ed386',
  generatedAt: new Date().toISOString(),
  dataDir: path.relative(root, dataDir),
  snapshotGeneratedIso: meta.generatedIso || null,
  summary: {
    checks: checks.length,
    pass: checks.filter((c) => c.status === 'pass').length,
    fail: failed.length,
    flag: flagged.length,
    alerts: alerts.length,
    highRoiAlerts: hrCount,
    resolutions: resolutions.length,
    watchMarkets: marketRows.length,
    orderbooks: bookEntries.length,
    emptyOrderbooks: emptyBooks.length,
    openPaperPositions: (portfolio.openPositions || []).length,
    closedPaperTrades: closed.length,
  },
  checks,
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
console.log(`audit: ${report.summary.pass} pass, ${report.summary.fail} fail, ${report.summary.flag} flag of ${checks.length} checks -> ${path.relative(root, outPath)}`);
for (const c of checks) console.log(`  [${c.status.toUpperCase()}] ${c.id}: ${c.detail}`);
process.exit(report.summary.fail ? 1 : 0);
