/**
 * Vigorous quantitative robustness critique suite + existing live-ledger audit.
 *
 * Tests applied to every strategy:
 *   1. Chronological Walk-Forward / Holdout Split (60% IS / 40% OOS by exitTs)
 *   2. Event-Clustered Bootstrap (2,000 resamples by event_ticker, deterministic PRNG)
 *   3. Event-Clustered Sign-Flip Permutation Test (2,000 flips) -> two-sided & one-sided p
 *   4. Benjamini-Hochberg FDR & Bonferroni multiple-testing adjustment
 *   5. Leave-One-Event-Out (LOEO), Leave-Top-3-Events-Out, Leave-One-Topic-Out
 *   6. Execution-Cost & Delay Stress Grid (official/zero fees x 0/1/2/3/5¢ slip x 0/1-bar delay)
 *   7. Parameter Sensitivity Plateau (% of nearby parameter grid cells profitable)
 *   8. Market Calibration & Brier Score / Skill Score across settled markets
 *   9. Statistical Power / Minimum Independent Events required (α=0.05, 80% power)
 *  10. Strict Gate Matrix (PASS / FAIL / INSUFFICIENT_DATA — never claims profit lightly)
 *  11. Forensic audit of the existing live paper ledger (`data/live/portfolio.json`)
 */

import { runStrategyBacktest } from './backtest.mjs';
import { takerFee, FEE_SCHEDULE_URL } from './fees.mjs';
import { ROUND4 } from './strategies.mjs';

function r2(x) { return Math.round(x * 100) / 100; }

/** Deterministic Mulberry32 PRNG (reproducible across runs & platforms). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Event-clustered bootstrap of total and mean-per-event net P&L. */
export function eventBootstrap(eventClusters, { iterations = 2000, seed = 20261215 } = {}) {
  const n = eventClusters.length;
  if (n < 3) {
    return { n, iterations: 0, mean: null, ci95Low: null, ci95High: null, totalCi95Low: null, totalCi95High: null, probPositive: null };
  }
  const vals = eventClusters.map((e) => e.netPnl);
  const rng = mulberry32(seed);
  const means = new Array(iterations);
  const totals = new Array(iterations);
  let pos = 0;
  for (let b = 0; b < iterations; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += vals[Math.floor(rng() * n)];
    totals[b] = s;
    means[b] = s / n;
    if (s > 0) pos++;
  }
  means.sort((a, b) => a - b);
  totals.sort((a, b) => a - b);
  const obsMean = vals.reduce((s, v) => s + v, 0) / n;
  return {
    n,
    iterations,
    mean: ROUND4(obsMean),
    ci95Low: ROUND4(quantile(means, 0.025)),
    ci95High: ROUND4(quantile(means, 0.975)),
    totalCi95Low: r2(quantile(totals, 0.025)),
    totalCi95High: r2(quantile(totals, 0.975)),
    probPositive: ROUND4(pos / iterations),
  };
}

/**
 * Paired event-clustered sign-flip permutation test (H0: median/mean event P&L = 0
 * with symmetric errors under no edge). Uses +1 Phipson-Smyth pseudocount.
 */
export function eventSignFlipTest(eventClusters, { iterations = 2000, seed = 20261216 } = {}) {
  const n = eventClusters.length;
  if (n < 5) return { n, iterations: 0, observed: null, pOneSided: null, pTwoSided: null };
  const vals = eventClusters.map((e) => e.netPnl);
  const obs = vals.reduce((s, v) => s + v, 0);
  const rng = mulberry32(seed);
  let geOne = 0, geTwo = 0;
  for (let b = 0; b < iterations; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += rng() < 0.5 ? vals[i] : -vals[i];
    if (s >= obs - 1e-12) geOne++;
    if (Math.abs(s) >= Math.abs(obs) - 1e-12) geTwo++;
  }
  return {
    n,
    iterations,
    observed: r2(obs),
    pOneSided: ROUND4((geOne + 1) / (iterations + 1)),
    pTwoSided: ROUND4((geTwo + 1) / (iterations + 1)),
  };
}

/** Benjamini-Hochberg FDR adjustment preserving original index order. */
export function benjaminiHochberg(pValues) {
  const valid = pValues.map((p, idx) => ({ p, idx })).filter((x) => x.p !== null && Number.isFinite(x.p));
  const m = valid.length;
  const out = new Array(pValues.length).fill(null);
  if (!m) return out;
  valid.sort((a, b) => a.p - b.p);
  let runningMin = 1;
  for (let i = m - 1; i >= 0; i--) {
    const rank = i + 1;
    const adj = Math.min(1, (valid[i].p * m) / rank);
    runningMin = Math.min(runningMin, adj);
    out[valid[i].idx] = ROUND4(runningMin);
  }
  return out;
}

/** Leave-one-event-out, leave-top-3-events-out, and leave-one-topic-out checks. */
export function concentrationChecks(eventClusters) {
  const n = eventClusters.length;
  if (!n) {
    return { totalNet: 0, bestEvent: null, loeoNet: null, leaveTop3Net: null, topEventShare: null, byTopicDrop: [], hhi: null };
  }
  const totalNet = eventClusters.reduce((s, e) => s + e.netPnl, 0);
  const sorted = [...eventClusters].sort((a, b) => b.netPnl - a.netPnl);
  const best = sorted[0];
  const top3Sum = sorted.slice(0, Math.min(3, n)).reduce((s, e) => s + e.netPnl, 0);
  const absTotal = eventClusters.reduce((s, e) => s + Math.abs(e.netPnl), 0);
  const hhi = absTotal > 0 ? ROUND4(eventClusters.reduce((s, e) => s + (Math.abs(e.netPnl) / absTotal) ** 2, 0)) : null;

  const topicSums = new Map();
  for (const e of eventClusters) {
    topicSums.set(e.topic || 'unknown', (topicSums.get(e.topic || 'unknown') || 0) + e.netPnl);
  }
  const byTopicDrop = [...topicSums.entries()].map(([topic, pnl]) => ({
    droppedTopic: topic,
    topicNetPnl: r2(pnl),
    remainingNetPnl: r2(totalNet - pnl),
  })).sort((a, b) => a.remainingNetPnl - b.remainingNetPnl);

  return {
    totalNet: r2(totalNet),
    bestEvent: { event_ticker: best.event_ticker, topic: best.topic, netPnl: r2(best.netPnl), trades: best.trades },
    loeoNet: n >= 2 ? r2(totalNet - best.netPnl) : null,
    leaveTop3Net: n >= 4 ? r2(totalNet - top3Sum) : null,
    topEventShare: totalNet > 0 ? ROUND4(best.netPnl / totalNet) : null,
    worstTopicDropNet: byTopicDrop.length >= 2 ? byTopicDrop[0].remainingNetPnl : null,
    byTopicDrop,
    hhi,
  };
}

/** Chronological 60/40 train (IS) vs holdout (OOS) split by event cluster exitTs. */
export function chronologicalSplit(eventClusters, trainFrac = 0.6) {
  const n = eventClusters.length;
  if (n < 5) {
    return { splitTs: null, is: { events: n, netPnl: r2(eventClusters.reduce((s, e) => s + e.netPnl, 0)), mean: null }, oos: { events: 0, netPnl: null, mean: null } };
  }
  const ordered = [...eventClusters].sort((a, b) => a.exitTs - b.exitTs);
  const cut = Math.max(1, Math.min(n - 1, Math.floor(n * trainFrac)));
  const is = ordered.slice(0, cut);
  const oos = ordered.slice(cut);
  const isSum = is.reduce((s, e) => s + e.netPnl, 0);
  const oosSum = oos.reduce((s, e) => s + e.netPnl, 0);
  return {
    splitTs: oos[0].exitTs,
    splitIso: new Date(oos[0].exitTs * 1000).toISOString(),
    is: { events: is.length, netPnl: r2(isSum), mean: ROUND4(isSum / is.length), winEvents: is.filter((e) => e.netPnl > 0).length },
    oos: { events: oos.length, netPnl: r2(oosSum), mean: ROUND4(oosSum / oos.length), winEvents: oos.filter((e) => e.netPnl > 0).length },
  };
}

/**
 * Sample-size power: minimum independent events needed to detect the observed
 * positive effect size (Cohen's d = mean / sd) at 1-sided α=0.05 (z=1.645),
 * 80% power (z=0.842): N >= ((1.645 + 0.842) / d)^2.
 * Also reports N needed to detect a benchmark $0.05/event or $0.20/event edge.
 */
export function samplePower(eventClusters) {
  const n = eventClusters.length;
  if (n < 5) return { n, mean: null, sd: null, cohenD: null, nRequired80Pct: null };
  const vals = eventClusters.map((e) => e.netPnl);
  const mean = vals.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
  const d = sd > 1e-9 ? mean / sd : 0;
  const zSum = 1.6449 + 0.8416;
  const nReq = d > 0 ? Math.min(1_000_000, Math.ceil((zSum / d) ** 2)) : null;
  return { n, mean: ROUND4(mean), sd: ROUND4(sd), cohenD: ROUND4(d), nRequired80Pct: nReq };
}

/** Execution cost & delay stress matrix for one strategy. */
export function stressMatrix(strategy, markets, baseOpts = {}) {
  const scenarios = [
    { id: 'gross_0c_d0', label: 'Gross (no fee, 0¢ slip, 0-bar)', feeMode: 'zero', slippage: 0, delayBars: 0 },
    { id: 'base_0c_d0', label: 'Base (official fee, 0¢ slip, 0-bar)', feeMode: 'official', slippage: 0, delayBars: 0 },
    { id: 'centicent_0c_d0', label: 'Official centicent rounding, 0¢ slip', feeMode: 'official', rounding: 'centicent', slippage: 0, delayBars: 0 },
    { id: 'slip_1c_d0', label: 'Official fee + 1¢ slip, 0-bar', feeMode: 'official', slippage: 0.01, delayBars: 0 },
    { id: 'slip_2c_d0', label: 'Official fee + 2¢ slip, 0-bar', feeMode: 'official', slippage: 0.02, delayBars: 0 },
    { id: 'slip_3c_d0', label: 'Official fee + 3¢ slip, 0-bar', feeMode: 'official', slippage: 0.03, delayBars: 0 },
    { id: 'slip_5c_d0', label: 'Official fee + 5¢ slip, 0-bar', feeMode: 'official', slippage: 0.05, delayBars: 0 },
    { id: 'delay1_0c', label: 'Official fee + 1-bar delay, 0¢ slip', feeMode: 'official', slippage: 0, delayBars: 1 },
    { id: 'delay1_1c', label: 'Official fee + 1-bar delay + 1¢ slip', feeMode: 'official', slippage: 0.01, delayBars: 1 },
    { id: 'delay1_2c', label: 'Official fee + 1-bar delay + 2¢ slip', feeMode: 'official', slippage: 0.02, delayBars: 1 },
  ];
  return scenarios.map((sc) => {
    const r = runStrategyBacktest(strategy, markets, { ...baseOpts, ...sc });
    return {
      id: sc.id, label: sc.label,
      feeMode: sc.feeMode, slippage: sc.slippage, delayBars: sc.delayBars,
      trades: r.tradesCount, events: r.eventCount, fillRate: r.fillRate,
      netPnl: r.netPnl, roiOnCost: r.roiOnCost, maxDrawdown: r.maxDrawdown,
    };
  });
}

/** Parameter sensitivity grid (plateau vs overfit spike) for hypotheses. */
export function parameterGrid(strategy, markets, baseOpts = {}) {
  const grids = {
    'H1a-reversion-spread-taker': {
      xName: 'swingMin', xVals: [0.06, 0.08, 0.10, 0.12, 0.15],
      yName: 'maxSpread', yVals: [0.03, 0.05, 0.06, 0.08, 0.12],
    },
    'H1b-reversion-maker': {
      xName: 'swingMin', xVals: [0.06, 0.08, 0.10, 0.12, 0.15],
      yName: 'maxSpread', yVals: [0.04, 0.06, 0.08, 0.12, 0.18],
    },
    'H2a-favorite-calibration-carry': {
      xName: 'askMin', xVals: [0.72, 0.76, 0.80, 0.84, 0.88],
      yName: 'maxSpread', yVals: [0.02, 0.04, 0.06, 0.08, 0.12],
    },
    'H2b-extreme-longshot-fade': {
      xName: 'askMin', xVals: [0.84, 0.86, 0.88, 0.90, 0.92],
      yName: 'maxSpread', yVals: [0.02, 0.03, 0.05, 0.08, 0.10],
    },
    'H3-near-close-momentum': {
      xName: 'swingMin', xVals: [0.06, 0.08, 0.10, 0.12, 0.15],
      yName: 'maxHoursToClose', yVals: [6, 12, 24, 48, 72],
    },
    'H4-zscore-reversion-tp': {
      xName: 'zMin', xVals: [1.5, 2.0, 2.5, 3.0, 3.5],
      yName: 'takeProfit', yVals: [0.04, 0.06, 0.08, 0.10, 0.14],
    },
  };
  const spec = grids[strategy.id];
  if (!spec) return null;
  const cells = [];
  let tested = 0, positive = 0;
  for (const y of spec.yVals) {
    for (const x of spec.xVals) {
      const r = runStrategyBacktest(strategy, markets, { ...baseOpts, params: { [spec.xName]: x, [spec.yName]: y } });
      if (r.eventCount > 0) tested++;
      if (r.eventCount > 0 && r.netPnl > 0) positive++;
      cells.push({ x, y, trades: r.tradesCount, events: r.eventCount, netPnl: r.netPnl, roi: r.roiOnCost });
    }
  }
  return {
    ...spec,
    cells,
    testedCells: tested,
    positiveCells: positive,
    plateauPct: tested > 0 ? ROUND4(positive / tested) : null,
  };
}

/**
 * Market calibration bins across settled markets using each market's midpoint
 * (two-sided, spread <= 0.10) taken ~24h before close (or earliest valid bar
 * within 7 days before close, strictly pre-close). Computes Brier score.
 */
export function calibrationAnalysis(markets) {
  const bins = Array.from({ length: 10 }, (_, i) => ({
    lo: ROUND4(i * 0.1), hi: ROUND4((i + 1) * 0.1), label: `${i * 10}–${(i + 1) * 10}%`,
    count: 0, sumPred: 0, sumOutcome: 0, events: new Set(),
  }));
  let brierSum = 0, baseRateSum = 0, total = 0;
  for (const m of markets) {
    if (m.result !== 'yes' && m.result !== 'no' || !Array.isArray(m.bars)) continue;
    // Choose a single representative pre-close two-sided bar per market (preferring ~6–48h before close)
    let pick = null;
    for (const b of m.bars) {
      if (!(b.bid > 0 && b.ask > 0 && b.ask < 1 && b.ask >= b.bid && (b.ask - b.bid) <= 0.12)) continue;
      if (m.close_ts && b.t >= m.close_ts - 1800) continue;
      const htc = m.close_ts ? (m.close_ts - b.t) / 3600 : 24;
      if (!pick || Math.abs(htc - 24) < Math.abs(pick.htc - 24)) {
        pick = { mid: (b.bid + b.ask) / 2, htc };
      }
    }
    if (!pick) continue;
    const y = m.result === 'yes' ? 1 : 0;
    const idx = Math.min(9, Math.floor(pick.mid * 10));
    bins[idx].count++;
    bins[idx].sumPred += pick.mid;
    bins[idx].sumOutcome += y;
    bins[idx].events.add(m.event_ticker);
    brierSum += (pick.mid - y) ** 2;
    baseRateSum += y;
    total++;
  }
  const brier = total ? ROUND4(brierSum / total) : null;
  const baseRate = total ? baseRateSum / total : null;
  const brierClimatology = baseRate !== null ? ROUND4(baseRate * (1 - baseRate)) : null;
  const brierSkill = (brier !== null && brierClimatology > 0) ? ROUND4(1 - brier / brierClimatology) : null;
  const rows = bins.map((b) => ({
    lo: b.lo, hi: b.hi, label: b.label,
    count: b.count, events: b.events.size,
    avgPred: b.count ? ROUND4(b.sumPred / b.count) : null,
    avgOutcome: b.count ? ROUND4(b.sumOutcome / b.count) : null,
    gap: b.count ? ROUND4((b.sumOutcome - b.sumPred) / b.count) : null,
  }));
  return { totalMarkets: total, baseRate: baseRate !== null ? ROUND4(baseRate) : null, brier, brierClimatology, brierSkill, bins: rows };
}

/**
 * Evaluate strict robustness gates for a strategy.
 * Returns { verdict: 'PASS'|'FAIL'|'INSUFFICIENT_DATA', gates: [...] }.
 */
export function evaluateGates({ backtest, split, boot, perm, fdrQ, conc, stress, grid }) {
  const slip1 = stress.find((s) => s.id === 'slip_1c_d0');
  const delay1 = stress.find((s) => s.id === 'delay1_1c');
  const gates = [
    { id: 'G1_min_events_prod', label: 'Production sample size (≥ 200 independent events)', value: `${backtest.eventCount} events`, threshold: '≥ 200', pass: backtest.eventCount >= 200, severity: 'sample' },
    { id: 'G2_min_events_exp', label: 'Exploratory sample size (≥ 30 independent events)', value: `${backtest.eventCount} events`, threshold: '≥ 30', pass: backtest.eventCount >= 30, severity: 'sample' },
    { id: 'G3_net_base', label: 'Base net P&L > $0 (after official Kalshi fees)', value: `$${backtest.netPnl.toFixed(2)}`, threshold: '> $0', pass: backtest.netPnl > 0, severity: 'core' },
    { id: 'G4_oos_net', label: 'Chronological OOS holdout (40%) net P&L > $0', value: split.oos.netPnl === null ? 'n/a' : `$${split.oos.netPnl.toFixed(2)} (${split.oos.events} ev)`, threshold: '> $0', pass: split.oos.netPnl !== null && split.oos.netPnl > 0, severity: 'core' },
    { id: 'G5_boot_ci', label: 'Event-clustered bootstrap 95% CI lower bound > $0', value: boot.totalCi95Low === null ? 'n/a' : `[$${boot.totalCi95Low.toFixed(2)}, $${boot.totalCi95High.toFixed(2)}]`, threshold: 'low > $0', pass: boot.totalCi95Low !== null && boot.totalCi95Low > 0, severity: 'stat' },
    { id: 'G6_fdr', label: 'BH-FDR adjusted sign-flip p-value < 0.05', value: fdrQ === null ? 'n/a' : `q=${fdrQ.toFixed(4)}`, threshold: '< 0.05', pass: fdrQ !== null && fdrQ < 0.05, severity: 'stat' },
    { id: 'G7_loeo', label: 'Leave-one-event-out net P&L > $0', value: conc.loeoNet === null ? 'n/a' : `$${conc.loeoNet.toFixed(2)}`, threshold: '> $0', pass: conc.loeoNet !== null && conc.loeoNet > 0, severity: 'conc' },
    { id: 'G8_slip_1c', label: 'Survives official fee + 1¢ adverse slippage', value: slip1 ? `$${slip1.netPnl.toFixed(2)}` : 'n/a', threshold: '> $0', pass: Boolean(slip1 && slip1.netPnl > 0), severity: 'cost' },
    { id: 'G9_delay1', label: 'Survives 1-bar execution delay + 1¢ slippage', value: delay1 ? `$${delay1.netPnl.toFixed(2)}` : 'n/a', threshold: '> $0', pass: Boolean(delay1 && delay1.netPnl > 0), severity: 'cost' },
    { id: 'G10_plateau', label: 'Parameter plateau ≥ 60% of tested cells profitable', value: grid && grid.plateauPct !== null ? `${(grid.plateauPct * 100).toFixed(0)}% (${grid.positiveCells}/${grid.testedCells})` : 'n/a', threshold: '≥ 60%', pass: grid ? (grid.plateauPct !== null && grid.plateauPct >= 0.60) : true, severity: 'overfit' },
  ];
  const passed = gates.filter((g) => g.pass).length;
  let verdict = 'FAIL';
  if (backtest.eventCount < 30) verdict = 'INSUFFICIENT_DATA';
  else if (gates.every((g) => g.pass)) verdict = 'PASS';
  else if (gates.filter((g) => g.id !== 'G1_min_events_prod').every((g) => g.pass)) verdict = 'EXPLORATORY_PASS';
  return { verdict, passed, total: gates.length, gates };
}

/**
 * Forensic audit of the existing live paper ledger (`data/live/portfolio.json`)
 * cross-checked with `data/live/markets.json` and `data/live/alerts.json`.
 */
export function auditLiveLedger({ portfolio, markets, alerts, events }) {
  if (!portfolio) return { available: false, findings: [] };
  const mktByTicker = new Map((markets || []).map((m) => [m.ticker, m]));
  const closed = portfolio.closedTrades || [];
  const open = portfolio.openPositions || [];

  // 1. Re-price closed trades with official Kalshi taker fees
  const closedEvents = new Set();
  const closedTickers = new Set();
  let grossClosed = 0, estFeesClosed = 0, askVsModelGapCount = 0;
  const closedRepriced = closed.map((t) => {
    closedEvents.add(t.event_ticker);
    closedTickers.add(t.ticker);
    const series = String(t.event_ticker || '').split('-')[0];
    const fee = takerFee(t.entryPrice, t.contracts, { seriesTicker: series });
    grossClosed += t.pnl;
    estFeesClosed += fee;
    const expectedPnl = (t.side === t.resolution ? t.contracts : 0) - t.cost;
    const mathOk = Math.abs(expectedPnl - t.pnl) < 1e-4;
    const modelSidePrice = t.to != null ? ROUND4(t.side === 'yes' ? t.to : 1 - t.to) : null;
    const askGap = modelSidePrice !== null ? ROUND4(t.entryPrice - modelSidePrice) : null;
    if (askGap !== null && askGap >= 0.02) askVsModelGapCount++;
    return {
      id: t.id, strategy: t.strategy, ticker: t.ticker, event_ticker: t.event_ticker,
      side: t.side, contracts: t.contracts, entryPrice: t.entryPrice, modelSidePrice, askGap,
      cost: t.cost, grossPnl: r2(t.pnl), estTakerFee: r2(fee), netPnlAfterFee: r2(t.pnl - fee),
      resolution: t.resolution, mathOk, source_url: t.source_url,
    };
  });

  // 2. Compare mark-to-last vs mark-to-liquidation-bid on open positions
  let sumLastUnrealized = 0, sumLastUnrealizedMatched = 0, sumBidUnrealized = 0, matchedBidCount = 0, unmatchedBidCount = 0, zeroBidCount = 0;
  const phantomMarks = [];
  for (const p of open) {
    const m = mktByTicker.get(p.ticker);
    const bid = m ? (p.side === 'yes' ? Number(m.yes_bid || 0) : Number(m.no_bid || 0)) : null;
    const spread = m && m.yes_bid > 0 && m.yes_ask > 0 && m.yes_ask < 1 ? ROUND4(m.yes_ask - m.yes_bid) : null;
    const bidUnrealized = bid !== null ? r2(p.contracts * bid - p.cost) : null;
    sumLastUnrealized += Number(p.unrealized || 0);
    if (bidUnrealized !== null) {
      sumBidUnrealized += bidUnrealized;
      sumLastUnrealizedMatched += Number(p.unrealized || 0);
      matchedBidCount++;
    } else {
      unmatchedBidCount++;
    }
    if (bid === 0) zeroBidCount++;
    const diff = bidUnrealized !== null ? r2(Number(p.unrealized || 0) - bidUnrealized) : null;
    if (diff !== null && Math.abs(diff) >= 1.0) {
      phantomMarks.push({
        id: p.id, strategy: p.strategy, ticker: p.ticker, side: p.side,
        entryPrice: p.entryPrice, markLast: p.markSide, currentBid: bid, spread,
        unrealizedLast: r2(p.unrealized), unrealizedBid: bidUnrealized, distortion: diff,
        source_url: p.source_url,
      });
    }
  }
  phantomMarks.sort((a, b) => Math.abs(b.distortion) - Math.abs(a.distortion));

  // 3. Per-strategy event concentration on open positions
  const stratConc = {};
  for (const p of open) {
    const sc = stratConc[p.strategy] || (stratConc[p.strategy] = { open: 0, events: new Map() });
    sc.open++;
    sc.events.set(p.event_ticker, (sc.events.get(p.event_ticker) || 0) + 1);
  }
  const concentrationRows = Object.entries(stratConc).map(([strategy, sc]) => {
    const top = [...sc.events.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      strategy, openPositions: sc.open, uniqueEvents: sc.events.size,
      topEvent: top ? top[0] : null, topEventCount: top ? top[1] : 0,
      topEventShare: sc.open ? ROUND4(top[1] / sc.open) : 0,
    };
  });

  // 4. Topic spillover audit on `events.json` (broad category rules in scripts/kalshi/lib.mjs)
  const spillover = [];
  const topicsObj = (events && events.topics) || {};
  const strictElectionRe = /(election|presiden|senate|senator|congress|house|governor|mayor|parliament|prime minister|nominee|primary|midterm|ballot|caucus|referendum|vote|voter|vp |vice pres|speaker)/i;
  const strictCultureRe = /(oscar|grammy|emmy|tony|box office|movie|film|album|billboard|song|rotten tomatoes|spotify|netflix|tv|series|gta|game|video game|festival|coachella|eurovision|celebrity|taylor swift|nobel|book|music|award|super bowl halftime)/i;
  for (const [topic, obj] of Object.entries(topicsObj)) {
    for (const ev of (obj.events || [])) {
      const text = `${ev.title || ''} ${ev.series_ticker || ''}`;
      if (topic === 'elections' && !strictElectionRe.test(text)) {
        spillover.push({ topic, event_ticker: ev.event_ticker, series_ticker: ev.series_ticker, title: ev.title, category: ev.category, reason: `Kalshi category "${ev.category || 'unknown'}" — non-election wording in title/series`, source_url: ev.api_url });
      } else if (topic === 'culture' && /TRUMPADMINLEAVE|CABINET|LEAVE OFFICE/i.test(ev.series_ticker || ev.title || '') && !strictCultureRe.test(text)) {
        spillover.push({ topic, event_ticker: ev.event_ticker, series_ticker: ev.series_ticker, title: ev.title, category: ev.category, reason: 'Political cabinet departure mapped into Culture', source_url: ev.api_url });
      }
    }
  }

  return {
    available: true,
    generatedIso: portfolio.generatedAt ? new Date(portfolio.generatedAt * 1000).toISOString() : null,
    summary: {
      closedTrades: closed.length,
      uniqueClosedTickers: closedTickers.size,
      uniqueClosedEvents: closedEvents.size,
      grossClosedPnl: r2(grossClosed),
      estTakerFeesClosed: r2(estFeesClosed),
      netClosedPnlAfterFees: r2(grossClosed - estFeesClosed),
      allMathReconciled: closedRepriced.every((x) => x.mathOk),
      askVsModelGapCount,
      openPositions: open.length,
      matchedBidCount,
      unmatchedBidCount,
      sumUnrealizedLast: r2(sumLastUnrealized),
      sumUnrealizedLastMatched: r2(sumLastUnrealizedMatched),
      sumUnrealizedBid: r2(sumBidUnrealized),
      markToLastInflation: r2(sumLastUnrealizedMatched - sumBidUnrealized),
      zeroBidOpenCount: zeroBidCount,
      alertsTotal: (alerts && alerts.alerts ? alerts.alerts.length : 0),
    },
    feeScheduleUrl: FEE_SCHEDULE_URL,
    closedRepriced,
    phantomMarks: phantomMarks.slice(0, 20),
    concentrationRows,
    spillover,
  };
}

/** Run full robustness critique across all strategies and apply BH-FDR. */
export function critiqueAll(strategies, markets, baseOpts = {}) {
  const raw = strategies.map((strategy) => {
    const bt = runStrategyBacktest(strategy, markets, baseOpts);
    const split = chronologicalSplit(bt.eventClusters, 0.6);
    const boot = eventBootstrap(bt.eventClusters, { iterations: 2000, seed: 20261215 + strategy.id.length * 97 });
    const perm = eventSignFlipTest(bt.eventClusters, { iterations: 2000, seed: 20261216 + strategy.id.length * 131 });
    const conc = concentrationChecks(bt.eventClusters);
    const power = samplePower(bt.eventClusters);
    const stress = stressMatrix(strategy, markets, baseOpts);
    const grid = strategy.group === 'hypothesis' ? parameterGrid(strategy, markets, baseOpts) : null;
    return { strategy, backtest: bt, split, boot, perm, conc, power, stress, grid };
  });

  // Multiple-testing correction over one-sided p-values across ALL tested strategies
  const pVals = raw.map((x) => x.perm.pOneSided);
  const fdr = benjaminiHochberg(pVals);
  const mValid = pVals.filter((p) => p !== null).length;

  return raw.map((item, idx) => {
    const fdrQ = fdr[idx];
    const bonfP = item.perm.pOneSided !== null && mValid > 0 ? ROUND4(Math.min(1, item.perm.pOneSided * mValid)) : null;
    const gateResult = evaluateGates({ ...item, fdrQ });
    return {
      ...item,
      multipleTesting: { mTested: mValid, fdrQ, bonferroniP: bonfP },
      gates: gateResult,
    };
  });
}
