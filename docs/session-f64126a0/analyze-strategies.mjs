/**
 * Deterministic strategy hypothesis, fee, mark-to-market, concentration, and
 * statistical-power audit over the committed live demo snapshot.
 *
 * Official fee schedule (effective July 7, 2026):
 *   Taker: fees = round_up(M * 0.07 * C * P * (1 - P))   (to centicent, $0.0001)
 *   Maker: fees = round_up(M * 0.0175 * C * P * (1 - P)) (to centicent, where M > 0)
 *   Source: https://kalshi.com/docs/kalshi-fee-schedule.pdf
 *   Note: lib/desk-core.mjs rounds up conservatively to the next cent ($0.01).
 */
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = 'docs/kalshi-live/data';
const OUT_FILE = 'docs/session-f64126a0/analysis.json';

const read = (name) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
const meta = read('meta.json');
const alertsDoc = read('alerts.json');
const portfolio = read('portfolio.json');
const resolutionsDoc = read('resolutions.json');
const markets = read('markets.json');
const orderbooksDoc = read('orderbooks.json');
const runsDoc = read('runs.json');

const marketMap = new Map(markets.map((m) => [m.ticker, m]));
const alerts = alertsDoc.alerts || [];
const resolutions = resolutionsDoc.resolutions || [];
const openPositions = portfolio.openPositions || [];
const closedTrades = portfolio.closedTrades || [];

const round = (x, d = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
const takerFeeCenticent = (price, contracts, m = 1) => Math.ceil(m * 0.07 * contracts * price * (1 - price) * 10000 - 1e-12) / 10000;
const takerFeeCent = (price, contracts, m = 1) => Math.ceil(m * 0.07 * contracts * price * (1 - price) * 100 - 1e-12) / 100;
const makerFeeCenticent = (price, contracts, m = 1) => Math.ceil(m * 0.0175 * contracts * price * (1 - price) * 10000 - 1e-12) / 10000;

function wilson95(k, n) {
  if (!n) return { low: null, high: null };
  const z = 1.959963984540054;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return { low: round(Math.max(0, center - half), 4), high: round(Math.min(1, center + half), 4) };
}

function logFact(n) {
  let s = 0;
  for (let i = 2; i <= n; i += 1) s += Math.log(i);
  return s;
}
function binomPmf(k, n, p) {
  if (p <= 0) return k === 0 ? 1 : 0;
  if (p >= 1) return k === n ? 1 : 0;
  return Math.exp(logFact(n) - logFact(k) - logFact(n - k) + k * Math.log(p) + (n - k) * Math.log(1 - p));
}
function binomTwoSidedP(k, n, p0) {
  if (!n || p0 <= 0 || p0 >= 1) return null;
  const obs = binomPmf(k, n, p0);
  let total = 0;
  for (let i = 0; i <= n; i += 1) {
    const pmf = binomPmf(i, n, p0);
    if (pmf <= obs + 1e-12) total += pmf;
  }
  return round(Math.min(1, total), 4);
}
function requiredNForPower(p0, p1, alpha = 0.05, power = 0.80) {
  // Two-sided normal approximation for H0: p = p0 vs H1: p = p1
  const zA = 1.959963984540054; // two-sided alpha=0.05
  const zB = 0.8416212335729143; // power=0.80
  const num = zA * Math.sqrt(p0 * (1 - p0)) + zB * Math.sqrt(p1 * (1 - p1));
  return Math.ceil((num / (p1 - p0)) ** 2);
}

// 1. Closed-trades fee & statistical power audit
const strategyOrder = ['swing-reversion', 'model-high-roi', 'momentum', 'resolution-hold'];
const closedByStrategy = {};
for (const sid of strategyOrder) {
  const rows = closedTrades.filter((t) => t.strategy === sid);
  const wins = rows.filter((t) => t.pnl > 0).length;
  const cost = rows.reduce((s, t) => s + t.cost, 0);
  const grossPnl = rows.reduce((s, t) => s + t.pnl, 0);
  const feeExact = rows.reduce((s, t) => s + takerFeeCenticent(t.entryPrice, t.contracts), 0);
  const feeCent = rows.reduce((s, t) => s + takerFeeCent(t.entryPrice, t.contracts), 0);
  const makerExact = rows.reduce((s, t) => s + makerFeeCenticent(t.entryPrice, t.contracts), 0);
  const avgBreakEven = rows.length
    ? rows.reduce((s, t) => s + (t.entryPrice + takerFeeCenticent(t.entryPrice, t.contracts) / t.contracts), 0) / rows.length
    : null;
  const events = new Set(rows.map((t) => t.event_ticker));
  closedByStrategy[sid] = {
    closedTrades: rows.length,
    uniqueEvents: events.size,
    wins,
    losses: rows.length - wins,
    winRate: rows.length ? round(wins / rows.length, 4) : null,
    wilson95: wilson95(wins, rows.length),
    cost: round(cost, 4),
    grossPnl: round(grossPnl, 4),
    grossRoi: cost > 0 ? round(grossPnl / cost, 4) : null,
    takerFeeCenticent: round(feeExact, 4),
    takerFeeCent: round(feeCent, 4),
    makerFeeCenticentIfCharged: round(makerExact, 4),
    netPnlAfterTakerExact: round(grossPnl - feeExact, 4),
    netPnlAfterTakerCent: round(grossPnl - feeCent, 4),
    avgBreakevenWinProbAfterTaker: avgBreakEven == null ? null : round(avgBreakEven, 4),
    binomTwoSidedPvsBreakeven: avgBreakEven == null ? null : binomTwoSidedP(wins, rows.length, avgBreakEven),
  };
}
const allWins = closedTrades.filter((t) => t.pnl > 0).length;
const allCost = closedTrades.reduce((s, t) => s + t.cost, 0);
const allGross = closedTrades.reduce((s, t) => s + t.pnl, 0);
const allFeeExact = closedTrades.reduce((s, t) => s + takerFeeCenticent(t.entryPrice, t.contracts), 0);
const allFeeCent = closedTrades.reduce((s, t) => s + takerFeeCent(t.entryPrice, t.contracts), 0);
const allAvgBE = closedTrades.length
  ? closedTrades.reduce((s, t) => s + (t.entryPrice + takerFeeCenticent(t.entryPrice, t.contracts) / t.contracts), 0) / closedTrades.length
  : null;
const closedAggregate = {
  closedTrades: closedTrades.length,
  uniqueEvents: new Set(closedTrades.map((t) => t.event_ticker)).size,
  uniqueTickers: new Set(closedTrades.map((t) => t.ticker)).size,
  wins: allWins,
  losses: closedTrades.length - allWins,
  winRate: closedTrades.length ? round(allWins / closedTrades.length, 4) : null,
  wilson95: wilson95(allWins, closedTrades.length),
  cost: round(allCost, 4),
  grossPnl: round(allGross, 4),
  takerFeeCenticent: round(allFeeExact, 4),
  takerFeeCent: round(allFeeCent, 4),
  netPnlAfterTakerExact: round(allGross - allFeeExact, 4),
  netPnlAfterTakerCent: round(allGross - allFeeCent, 4),
  avgBreakevenWinProbAfterTaker: allAvgBE == null ? null : round(allAvgBE, 4),
  binomTwoSidedPvsBreakeven: allAvgBE == null ? null : binomTwoSidedP(allWins, closedTrades.length, allAvgBE),
};

// 2. Open positions: last-price MtM vs executable liquidation-bid MtM + stale-quote outliers
const mtmRows = openPositions.map((p) => {
  const m = marketMap.get(p.ticker) || null;
  const bidPrice = m ? (p.side === 'yes' ? m.yes_bid : m.no_bid) : null;
  const askPrice = m ? (p.side === 'yes' ? m.yes_ask : m.no_ask) : null;
  const spread = m && m.yes_bid > 0 && m.yes_ask > 0 && m.yes_ask >= m.yes_bid ? round(m.yes_ask - m.yes_bid, 4) : null;
  const entryFeeExact = takerFeeCenticent(p.entryPrice, p.contracts);
  const exitFeeIfLiquidated = bidPrice > 0 && bidPrice < 1 ? takerFeeCenticent(bidPrice, p.contracts) : 0;
  const bidValue = bidPrice > 0 ? round(p.contracts * bidPrice, 4) : null;
  const bidUnrealized = bidValue != null ? round(bidValue - p.cost, 4) : null;
  const bidUnrealizedAfterFees = bidUnrealized != null ? round(bidUnrealized - entryFeeExact - exitFeeIfLiquidated, 4) : null;
  const biasLastMinusBid = bidValue != null ? round(p.value - bidValue, 4) : null;
  return {
    strategy: p.strategy,
    ticker: p.ticker,
    event_ticker: p.event_ticker,
    topic: p.topic,
    side: p.side,
    contracts: p.contracts,
    entryPrice: p.entryPrice,
    cost: p.cost,
    lastMarkPrice: p.markSide,
    lastValue: p.value,
    lastUnrealized: p.unrealized,
    liqBidPrice: bidPrice > 0 ? bidPrice : null,
    sideAskPrice: askPrice > 0 ? askPrice : null,
    spread,
    volume24h: m ? m.volume24h : null,
    marketLastYes: m ? m.last : null,
    bidValue,
    bidUnrealized,
    entryFeeExact: round(entryFeeExact, 4),
    exitFeeIfLiquidated: round(exitFeeIfLiquidated, 4),
    bidUnrealizedAfterFees,
    biasLastMinusBid,
    api_url: p.source_url,
  };
});

const mtmByStrategy = {};
for (const sid of strategyOrder) {
  const rows = mtmRows.filter((r) => r.strategy === sid);
  const lastUn = rows.reduce((s, r) => s + r.lastUnrealized, 0);
  const bidUn = rows.reduce((s, r) => s + (r.bidUnrealized ?? r.lastUnrealized), 0);
  const bidUnNet = rows.reduce((s, r) => s + (r.bidUnrealizedAfterFees ?? r.lastUnrealized), 0);
  const totalCost = rows.reduce((s, r) => s + r.cost, 0);
  const byEvent = {};
  for (const r of rows) byEvent[r.event_ticker] = (byEvent[r.event_ticker] || 0) + r.cost;
  const hhi = totalCost > 0 ? Object.values(byEvent).reduce((s, c) => s + (c / totalCost) ** 2, 0) : 0;
  const topEvent = Object.entries(byEvent).sort((a, b) => b[1] - a[1])[0] || null;
  mtmByStrategy[sid] = {
    openPositions: rows.length,
    uniqueEvents: Object.keys(byEvent).length,
    totalCost: round(totalCost, 2),
    lastUnrealized: round(lastUn, 2),
    bidUnrealized: round(bidUn, 2),
    bidUnrealizedAfterRoundTripFees: round(bidUnNet, 2),
    phantomBiasLastMinusBid: round(lastUn - bidUn, 2),
    hhiByCost: round(hhi, 4),
    effectiveIndependentBets: hhi > 0 ? round(1 / hhi, 2) : 0,
    topEvent: topEvent ? { event_ticker: topEvent[0], cost: round(topEvent[1], 2), sharePct: round((topEvent[1] / totalCost) * 100, 1) } : null,
    eventBreakdown: Object.entries(byEvent).sort((a, b) => b[1] - a[1]).map(([event_ticker, cost]) => ({
      event_ticker,
      positions: rows.filter((r) => r.event_ticker === event_ticker).length,
      cost: round(cost, 2),
      sharePct: round((cost / totalCost) * 100, 1),
    })),
  };
}

const mtmOutliers = mtmRows.filter((r) => r.biasLastMinusBid != null && Math.abs(r.biasLastMinusBid) >= 0.5)
  .sort((a, b) => Math.abs(b.biasLastMinusBid) - Math.abs(a.biasLastMinusBid));

// 3. Alert channel & orderbook spread audit
const alertByBasis = {};
const alertByTopic = {};
const alertByDir = {};
let highRoiCount = 0;
for (const a of alerts) {
  alertByBasis[a.basis || 'unknown'] = (alertByBasis[a.basis || 'unknown'] || 0) + 1;
  alertByTopic[a.topic || 'unknown'] = (alertByTopic[a.topic || 'unknown'] || 0) + 1;
  alertByDir[a.direction || 'unknown'] = (alertByDir[a.direction || 'unknown'] || 0) + 1;
  if (a.model && a.model.highRoi) highRoiCount += 1;
}

const obEntries = Object.entries(orderbooksDoc.orderbooks || {}).map(([ticker, ob]) => {
  const spread = ob.bestYesBid > 0 && ob.impliedYesAsk > 0 && ob.impliedYesAsk >= ob.bestYesBid
    ? round(ob.impliedYesAsk - ob.bestYesBid, 4)
    : null;
  const topYes = ob.yesBids && ob.yesBids.length ? ob.yesBids[0].count : 0;
  const topNo = ob.noBids && ob.noBids.length ? ob.noBids[0].count : 0;
  return { ticker, spread, topYes, topNo };
});
const spreads = obEntries.map((x) => x.spread).filter((x) => x != null).sort((a, b) => a - b);
const medianSpread = spreads.length ? spreads[Math.floor(spreads.length / 2)] : null;
const wideBooks = obEntries.filter((x) => x.spread != null && x.spread > 0.08).length;

// 4. Stale-last-outside-quote detector across ALL 898 watched markets
const staleLastOutsideBook = [];
for (const m of markets) {
  if (m.yes_bid > 0 && m.yes_ask > 0 && m.yes_ask < 1 && m.last > 0) {
    if (m.last < m.yes_bid - 0.10 || m.last > m.yes_ask + 0.10) {
      staleLastOutsideBook.push({
        ticker: m.ticker,
        topic: m.topic,
        last: m.last,
        yes_bid: m.yes_bid,
        yes_ask: m.yes_ask,
        volume24h: m.volume24h,
        gapFromMid: round(Math.abs(m.last - (m.yes_bid + m.yes_ask) / 2), 4),
        api_url: m.api_url,
      });
    }
  }
}
staleLastOutsideBook.sort((a, b) => b.gapFromMid - a.gapFromMid);

// 5. Power table (independent resolved events needed for 80% power, alpha=0.05 two-sided)
const powerTable = [
  { p0: 0.50, p1: 0.55, edgePct: 5.0, nRequired: requiredNForPower(0.50, 0.55) },
  { p0: 0.50, p1: 0.60, edgePct: 10.0, nRequired: requiredNForPower(0.50, 0.60) },
  { p0: 0.85, p1: 0.90, edgePct: 5.0, nRequired: requiredNForPower(0.85, 0.90) },
  { p0: 0.92, p1: 0.95, edgePct: 3.0, nRequired: requiredNForPower(0.92, 0.95) },
  { p0: 0.92, p1: 0.97, edgePct: 5.0, nRequired: requiredNForPower(0.92, 0.97) },
];

// 6. Fee impact table across entry prices (10 contracts, M=1)
const feeCurve = [0.05, 0.10, 0.25, 0.50, 0.75, 0.90, 0.95].map((p) => {
  const c = 10;
  const takerExact = takerFeeCenticent(p, c);
  const takerCent = takerFeeCent(p, c);
  const makerExact = makerFeeCenticent(p, c);
  const cost = round(p * c, 2);
  return {
    price: p,
    contracts: c,
    notionalCost: cost,
    takerFeeCenticent: round(takerExact, 4),
    takerFeeCent: round(takerCent, 4),
    takerPctOfCost: round((takerExact / cost) * 100, 2),
    makerFeeCenticentIfCharged: round(makerExact, 4),
    breakevenProbAfterTaker: round(p + takerExact / c, 4),
  };
});

// 7. Output summary JSON
const output = {
  generatedFromSnapshotIso: meta.generatedIso,
  snapshotCounts: meta.counts,
  runsObserved: (runsDoc.runs || []).length,
  resolutionsTracked: resolutions.length,
  officialFeeScheduleRef: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  closedAggregate,
  closedByStrategy,
  mtmAggregate: {
    openPositions: openPositions.length,
    totalLastUnrealized: round(mtmRows.reduce((s, r) => s + r.lastUnrealized, 0), 2),
    totalBidUnrealized: round(mtmRows.reduce((s, r) => s + (r.bidUnrealized ?? r.lastUnrealized), 0), 2),
    totalBidUnrealizedAfterRoundTripFees: round(mtmRows.reduce((s, r) => s + (r.bidUnrealizedAfterFees ?? r.lastUnrealized), 0), 2),
    totalPhantomBiasLastMinusBid: round(mtmRows.reduce((s, r) => s + (r.biasLastMinusBid || 0), 0), 2),
  },
  mtmByStrategy,
  mtmOutliers,
  alertsAudit: {
    total: alerts.length,
    highRoi: highRoiCount,
    byBasis: alertByBasis,
    byTopic: alertByTopic,
    byDirection: alertByDir,
  },
  orderbooksAudit: {
    count: obEntries.length,
    withTwoSidedSpread: spreads.length,
    medianSpread,
    wideBooksGt8Cents: wideBooks,
  },
  staleLastOutsideBook: {
    count: staleLastOutsideBook.length,
    top10: staleLastOutsideBook.slice(0, 10),
  },
  powerTable,
  feeCurve,
};

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(output, null, 2) + '\n');
console.log('Wrote', OUT_FILE);
console.log('Closed aggregate:', closedAggregate);
console.log('MtM aggregate:', output.mtmAggregate);
console.log('MtM outliers (>= $0.50 gap):', mtmOutliers.length);
console.log('Stale last outside bid/ask (> $0.10):', staleLastOutsideBook.length);
console.log('Resolution-hold concentration:', mtmByStrategy['resolution-hold'].topEvent, 'HHI:', mtmByStrategy['resolution-hold'].hhiByCost, 'N_eff:', mtmByStrategy['resolution-hold'].effectiveIndependentBets);
console.log('Orderbooks:', output.orderbooksAudit);
console.log('Alerts:', output.alertsAudit);
