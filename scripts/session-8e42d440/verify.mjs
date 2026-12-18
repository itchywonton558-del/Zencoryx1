#!/usr/bin/env node
// Offline, reproducible audit of the frozen replay. This verifies the frozen
// input copies (byte-identical to what the replay consumed) and every stored
// trade against its source rows; it does not make authenticated requests or
// turn a quote into an account fill.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'data/session-8e42d440');
const results = JSON.parse(fs.readFileSync(path.join(OUT, 'frozen/results.json'), 'utf8'));
const inputManifest = JSON.parse(fs.readFileSync(path.join(OUT, 'frozen/inputs.json'), 'utf8'));
const manifestBySource = new Map(inputManifest.inputs.map((input) => [input.sourcePath, input]));
const snapshotPath = (sourcePath) => {
  const input = manifestBySource.get(sourcePath);
  if (!input) throw new Error(`No frozen input snapshot for ${sourcePath}`);
  return path.join(ROOT, input.snapshotPath);
};
const read = (sourcePath) => JSON.parse(fs.readFileSync(snapshotPath(sourcePath), 'utf8'));
const alertsDoc = read('data/live/alerts.json');
const resolutionsDoc = read('data/live/resolutions.json');
const history = read('docs/strategy-lab/data/history-dataset.json');
const generatedMs = process.env.VERIFY_NOW ? Number(process.env.VERIFY_NOW) : Date.now();
const generatedIso = new Date(generatedMs).toISOString();
const checks = [];
const inputChecks = [];
const rows = [];
const failures = [];

const num = (value) => value == null || value === '' || typeof value === 'boolean' ? null : Number.isFinite(Number(value)) ? Number(value) : null;
const round4 = (value) => Math.round((value + Number.EPSILON) * 10000) / 10000;
const same = (a, b) => typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-8 : JSON.stringify(a) === JSON.stringify(b);
function fee(price) {
  const p = Number(price);
  if (!(p > 0 && p < 1)) return 0;
  // Official PDF: round up M * 0.07 * C * P * (1-P), M=C=1 here.
  return Math.ceil(0.07 * p * (1 - p) * 10000 - 1e-9) / 10000;
}
function check(hypothesis, ticker, field, expected, actual, source, note = '') {
  const pass = same(expected, actual);
  const row = { hypothesis, ticker, field, expected: expected ?? null, actual: actual ?? null, status: pass ? 'pass' : 'fail', source: source || null, note };
  checks.push(row);
  if (!pass) failures.push(row);
  return pass;
}
function tradeNet(t) { return t.payout - t.entry - t.fee; }
function netOf(list) { return round4(list.reduce((sum, t) => sum + tradeNet(t), 0)); }
function quantile(sorted, q) {
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * q;
  const lo = Math.floor(index), hi = Math.ceil(index);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
}

for (const input of results.inputs) {
  const manifestInput = manifestBySource.get(input.path);
  if (!manifestInput) throw new Error(`Missing frozen input manifest entry for ${input.path}`);
  const bytes = fs.readFileSync(snapshotPath(input.path));
  const actualHash = crypto.createHash('sha256').update(bytes).digest('hex');
  inputChecks.push({ path: input.path, snapshotPath: manifestInput.snapshotPath, expectedSha256: input.sha256, actualSha256: actualHash, expectedBytes: input.bytes, actualBytes: bytes.length, status: actualHash === input.sha256 && bytes.length === input.bytes && actualHash === manifestInput.sha256 && bytes.length === manifestInput.bytes ? 'pass' : 'fail', source: `../../${manifestInput.snapshotPath}`, provenance: input.path });
}

// H-EED-1: independently follow the frozen first-alert/resolution joins.
const firstAlerts = new Map();
for (const alert of [...(alertsDoc.alerts || [])].sort((a, b) => (a.ts || 0) - (b.ts || 0))) if (!firstAlerts.has(alert.ticker)) firstAlerts.set(alert.ticker, alert);
const resolutions = new Map((resolutionsDoc.resolutions || []).filter((r) => r && ['yes', 'no'].includes(r.result)).map((r) => [r.ticker, r]));
const h1 = results.hypotheses.find((h) => h.id === 'H-EED-1');
for (const trade of h1.trades) {
  const alert = firstAlerts.get(trade.ticker), resolution = resolutions.get(trade.ticker);
  const source = alert?.source_url || trade.source_url || null;
  if (!alert || !resolution) {
    check(h1.id, trade.ticker, 'source_join', true, false, source, 'Missing first alert or finalized resolution');
    continue;
  }
  const price = num(alert.model?.price);
  const fadeSide = alert.direction === 'up' ? 'no' : 'yes';
  const yesLast = num(alert.to);
  const fadeEntryLast = alert.direction === 'up' ? (yesLast != null ? 1 - yesLast : null) : yesLast;
  const expected = {
    ts: alert.ts, topic: alert.topic, side: alert.model?.side, modelPrice: price == null ? null : round4(price),
    fadeSide, agree: alert.model?.side === fadeSide,
    fadeEntryLast: fadeEntryLast != null && fadeEntryLast > 0 && fadeEntryLast < 1 ? round4(fadeEntryLast) : null,
    entry: price == null ? null : round4(price), result: resolution.result,
    settlementTs: resolution.settlementTs ?? null, payout: resolution.result === alert.model?.side ? 1 : 0,
    fee: fee(price), source_url: alert.source_url ?? null, kalshi_url: alert.kalshi_url ?? null,
  };
  for (const [field, value] of Object.entries(expected)) check(h1.id, trade.ticker, field, value, trade[field], source);
  rows.push({ ...trade, hypothesis: h1.id, sourceUrl: trade.source_url || source, candleUrl: null, sourceJoin: 'first committed alert + finalized committed resolution' });
}

// H-EED-2: independently recompute volume thresholds, first swing, next-bar
// entry, settlement, fee, and payout from the committed candlestick records.
const byTopic = {};
for (const market of history.markets || []) {
  if (!market.topic_strict) continue;
  for (const bar of market.bars || []) {
    const volume = num(bar.v);
    if (volume != null && volume >= 0) (byTopic[market.topic] ||= []).push(volume);
  }
}
const thresholds = {};
for (const [topic, values] of Object.entries(byTopic)) { values.sort((a, b) => a - b); thresholds[topic] = quantile(values, 0.75); }
const markets = new Map((history.markets || []).map((market) => [market.ticker, market]));
function firstSwing(market, threshold) {
  const bars = [...(market.bars || [])].sort((a, b) => a.t - b.t);
  let previous = null;
  for (let i = 0; i < bars.length; i++) {
    const bid = num(bars[i].bid), ask = num(bars[i].ask);
    const valid = bid != null && ask != null && ask > bid && bid >= 0 && ask <= 1;
    const mid = valid ? (bid + ask) / 2 : null;
    if (previous != null && mid != null && Math.abs(mid - previous) >= 0.10) return { i, bar: bars[i], mid, previous, direction: mid > previous ? 'up' : 'down', volume: num(bars[i].v), threshold };
    previous = mid;
  }
  return null;
}
const h2 = results.hypotheses.find((h) => h.id === 'H-EED-2');
for (const trade of h2.trades) {
  const market = markets.get(trade.ticker), source = market?.api_url || trade.api_url || null;
  if (!market) { check(h2.id, trade.ticker, 'source_join', true, false, source, 'Missing committed history market'); continue; }
  const threshold = thresholds[market.topic] ?? null;
  const swing = firstSwing(market, threshold);
  if (!swing) { check(h2.id, trade.ticker, 'source_join', true, false, source, 'No independently reproduced swing'); continue; }
  const bars = [...(market.bars || [])].sort((a, b) => a.t - b.t);
  const next = bars[swing.i + 1];
  const bid = num(next?.bid), ask = num(next?.ask);
  const filtered = threshold != null && !(swing.volume >= threshold);
  let excluded = null, side = null, entry = null;
  if (filtered) excluded = 'volume-below-tercile';
  else if (!next) excluded = 'no-next-bar';
  else if (bid == null || ask == null || ask <= bid) excluded = 'next-bar-quotes-missing';
  else if (ask - bid > 0.06) excluded = 'next-bar-spread-over-0.06';
  else {
    side = swing.direction === 'up' ? 'no' : 'yes';
    const price = side === 'yes' ? ask : 1 - bid;
    if (!(price > 0 && price < 1)) excluded = 'entry-price-out-of-range';
    else if (price > 0.99) excluded = 'entry-price-over-0.99';
    else entry = round4(price);
  }
  const expected = {
    topic: market.topic, result: market.result, swingTs: swing.bar.t, swingMid: round4(swing.mid), prevMid: round4(swing.previous),
    delta: round4(swing.mid - swing.previous), direction: swing.direction, swingVolume: swing.volume, volThreshold: threshold,
    excluded, side, entry, entryTs: excluded ? null : next?.t ?? null, settlementTs: market.settlement_ts ?? null,
    settlementIso: market.settlement_iso ?? null, api_url: market.api_url ?? null, kalshi_url: market.kalshi_url ?? null,
    title: market.title ?? null, fee: fee(entry), payout: market.result === side ? 1 : 0, ts: excluded ? null : next?.t ?? null,
  };
  for (const [field, value] of Object.entries(expected)) check(h2.id, trade.ticker, field, value, trade[field], source);
  rows.push({ ...trade, hypothesis: h2.id, sourceUrl: trade.api_url || source, candleUrl: market.candle_url || null, sourceJoin: 'committed candlestick history + next-bar quote + settlement' });
}

// Recompute the aggregate accounting rather than trusting the report's totals.
for (const hypothesis of [h1, h2]) {
  const list = hypothesis.trades, n = list.length;
  const wins = list.filter((t) => tradeNet(t) > 0).length;
  const net = netOf(list), stake = round4(list.reduce((sum, t) => sum + t.entry, 0));
  const expected = {
    n, wins, losses: n - wins, winRate: n ? round4(wins / n) : null, net,
    meanPerTrade: n ? round4(net / n) : null,
    grossPayout: round4(list.reduce((sum, t) => sum + t.payout, 0)),
    totalFees: round4(list.reduce((sum, t) => sum + t.fee, 0)), totalStake: stake,
    roiOnStake: stake > 0 ? round4(net / stake) : null,
  };
  for (const [field, value] of Object.entries(expected)) check(hypothesis.id, 'AGGREGATE', field, value, hypothesis.base[field], null, 'Recomputed from stored trade rows');
}
for (const row of rows) {
  const own = checks.filter((check) => check.hypothesis === row.hypothesis && check.ticker === row.ticker);
  row.verification = { status: own.length && own.every((check) => check.status === 'pass') ? 'pass' : 'fail', checks: own.length, failed: own.filter((check) => check.status === 'fail').length };
}

// These are public, unauthenticated Demo API reads fetched during this session.
// They confirm resolution fields only; current responses do not prove a historical
// entry quote, an executable fill, or any account ownership.
const spotChecks = [
  { ticker: 'KXBTCD-26DEC1503-T44299.99', hypothesis: 'H-EED-1', url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTCD-26DEC1503-T44299.99', status: 'finalized', result: 'no', settlementValue: '0.0000', settlementTs: '2026-12-15T08:25:08.221699Z' },
  { ticker: 'KXBTCD-26DEC1503-T44099.99', hypothesis: 'H-EED-1', url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTCD-26DEC1503-T44099.99', status: 'finalized', result: 'no', settlementValue: '0.0000', settlementTs: '2026-12-15T08:25:08.221699Z' },
  { ticker: 'KXBRENTD-26DEC1517-T82.50', hypothesis: 'H-EED-1', url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBRENTD-26DEC1517-T82.50', status: 'finalized', result: 'no', settlementValue: '0.0000', settlementTs: '2026-12-15T23:56:34.491376Z' },
  { ticker: 'KXWTIMAX-26DEC31-T100', hypothesis: 'H-EED-2', url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXWTIMAX-26DEC31-T100', status: 'finalized', result: 'yes', settlementValue: '1.0000', settlementTs: '2026-03-31T17:48:09.625995Z' },
  { ticker: 'KXOSCARPIC-26-SIN', hypothesis: 'H-EED-2', url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXOSCARPIC-26-SIN', status: 'finalized', result: 'no', settlementValue: '0.0000', settlementTs: '2026-03-16T04:29:01.420976Z' },
  { ticker: 'KXBTC15M-26DEC171900-00', hypothesis: 'H-EED-2', url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTC15M-26DEC171900-00', status: 'finalized', result: 'yes', settlementValue: '1.0000', settlementTs: '2026-12-18T00:00:04.046063Z' },
].map((spot) => {
  const trade = rows.find((row) => row.ticker === spot.ticker);
  const settlementMatches = trade ? (spot.hypothesis === 'H-EED-1' ? trade.settlementTs === spot.settlementTs : String(trade.settlementTs) === String(Math.floor(new Date(spot.settlementTs).getTime() / 1000))) : false;
  return { ...spot, checkedOn: '2026-12-18', retrieval: 'official public Demo API via fetch_page', resolutionMatchesReplay: Boolean(trade && trade.result === spot.result && settlementMatches), payoutMatchesReplay: Boolean(trade && trade.payout === (spot.result === trade.side ? 1 : 0)), historicalEntryQuoteVerified: false, accountFillVerified: false, scope: 'Resolution/status fields only; not an entry quote, fill, or account reconciliation.' };
});

const verification = {
  schema: 'zencoryx-8e42d440-verification-v1', generatedAt: generatedMs, generatedIso, replayGeneratedIso: results.generatedIso,
  scope: 'Offline line-by-line audit of the frozen input copies (byte-identical to the inputs the replay consumed) and six public Demo resolution spot checks. No authenticated account call or order.',
  officialSources: {
    feeSchedule: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf', markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
    events: 'https://docs.kalshi.com/api-reference/events/get-events', candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
    positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions', orders: 'https://docs.kalshi.com/api-reference/orders/get-orders', fills: 'https://docs.kalshi.com/api-reference/portfolio/get-fills',
    perps: 'https://docs.kalshi.com/margin', websocket: 'https://docs.kalshi.com/websockets/websocket-connection',
  },
  feeFormula: { formula: 'round_up(0.07 * P * (1 - P)) per contract; M=C=1; $0.0001 units', source: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf', checked: true, caveat: 'Frozen replay does not apply every series-specific exemption or actual fill-level rounding/rebate; actual account fees remain unverified.' },
  inputs: inputChecks, checks, rows, spotChecks,
  summary: { inputChecks: inputChecks.length, inputFailures: inputChecks.filter((x) => x.status === 'fail').length, tradeRows: rows.length, checks: checks.length, failedChecks: failures.length, spotChecks: spotChecks.length, spotResolutionMatches: spotChecks.filter((x) => x.resolutionMatchesReplay).length, spotPayoutMatches: spotChecks.filter((x) => x.payoutMatchesReplay).length },
  limitations: [
    'This is a replay of committed records, not a fresh full-market download. Six resolution spot checks do not verify every historical entry quote.',
    'Assumed entries and payouts are paper calculations, not Demo account fills. Actual balance, positions, orders, fills, fees, and P&L remain blank until a safe signed read succeeds.',
    'The H-EED-1 agreement filter is structurally vacuous; H-EED-1 topic breadth fails and its LOW_N label is not a profitability finding.',
    'H-EED-2 is rejected by the frozen robustness gates; no strategy is promoted or deployed.',
    'Event-contract coverage does not establish stocks/perps/futures/commodities coverage. Perps use a separate margin API; WebSocket market channels require authentication.',
  ],
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify(verification, null, 2));
fs.writeFileSync(path.join(OUT, 'rows.json'), JSON.stringify({ generatedIso: results.generatedIso, rows, hypotheses: results.hypotheses.map((h) => ({ id: h.id, name: h.name, verdict: h.verdict, base: h.base, gates: h.gates, battery: h.battery, critique: h.id === 'H-EED-1' ? h.agreement.structuralNote : null })) }, null, 2));
const md = [
  '# Frozen replay verification', '', `Generated: ${generatedIso}`, '', `Scope: ${verification.scope}`, '',
  `Input checks: ${verification.summary.inputChecks - verification.summary.inputFailures}/${verification.summary.inputChecks} passed.`,
  `Trade-row checks: ${checks.length - failures.length}/${checks.length} passed across ${rows.length} rows; failures: ${failures.length}.`,
  `Public Demo resolution spot checks: ${verification.summary.spotResolutionMatches}/${spotChecks.length} matched the replay resolution and settlement.`, '', '## Input hashes', '', '| Input | SHA-256 | Bytes | Status |', '|---|---|---:|---|',
  ...inputChecks.map((x) => `| \`${x.path}\` | \`${x.actualSha256}\` | ${x.actualBytes} | ${x.status} |`),
  '', '## Official spot checks', '', '| Market | Official status | Result | Settlement value | Replay resolution match | Entry/fill scope |', '|---|---|---|---|---|---|',
  ...spotChecks.map((x) => `| [${x.ticker}](${x.url}) | ${x.status} | ${x.result} | $${x.settlementValue} | ${x.resolutionMatchesReplay ? 'yes' : 'no'} | entry quote and account fill not verified |`),
  '', '## Limitations', '', ...verification.limitations.map((x) => `- ${x}`), '',
];
fs.writeFileSync(path.join(OUT, 'verification.md'), md.join('\n'));
console.log(JSON.stringify(verification.summary, null, 2));
if (failures.length || inputChecks.some((x) => x.status === 'fail')) { console.error('Verification failures:', failures.slice(0, 20)); process.exitCode = 1; }
