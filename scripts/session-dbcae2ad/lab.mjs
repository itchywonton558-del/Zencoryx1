#!/usr/bin/env node
/**
 * H-DBCAE2AD-1: pre-registered, no-lookahead replay of Kalshi demo Perps hourly candles.
 * The report is research/paper evidence only; it never places an order.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SOURCE = Object.freeze({
  market: 'https://docs.kalshi.com/margin-rest/market/get-markets',
  candles: 'https://docs.kalshi.com/margin-rest/market/get-market-candlesticks',
  overview: 'https://docs.kalshi.com/margin',
  fees: 'https://docs.kalshi.com/margin-rest/fees/get-fee-tiers',
  funding: 'https://docs.kalshi.com/margin-rest/funding/get-historical-funding-rates',
  demo: 'https://docs.kalshi.com/getting_started/demo_env',
  dsr: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551',
});

export const HYPOTHESIS = Object.freeze({
  id: 'H-DBCAE2AD-1',
  title: 'Four-hour continuation after a four-hour Perps move',
  registeredAt: '2026-12-18',
  primary: Object.freeze({ lookbackBars: 4, thresholdPct: 0.005, holdingBars: 4, contracts: 1 }),
  universe: 'For each raw asset_class value returned by GET /margin/markets, select at most the two active tickers with the highest reported 24-hour notional volume; require a valid reported volume. The sample is current-market-only and may have survivorship/selection bias.',
  entry: 'At completed hourly close i, long if close(i)/close(i-4)-1 >= 0.005; short if <= -0.005. Backtest enters at the next bar open: ask.open for long, bid.open for short. Live paper entries use the then-current reported top of book after the signal bar is complete.',
  exit: 'Backtest exits after four full hourly periods at the opposite top-of-book close: bid.close for long, ask.close for short. Live paper positions are held at most four hours and close only when a current executable two-sided quote and open market schedule are observed.',
  size: 'One contract per trade; one open paper position per ticker; 12-position and 3-per-asset-class caps. These are experiment controls, not Kalshi limits or account settings.',
  costModel: 'Bid/ask crossing is represented by the bid/ask OHLC where available. Reported P&L is before account-specific fees and funding. An additional one-tick-per-side stress is shown using the market tick_size. Unknown fee/funding values are not filled in.',
  falsification: [
    'At least 100 closed trades overall and 20 in each claimed asset class.',
    'One-tick-per-side stressed total P&L is positive and the daily-block bootstrap 95% interval for average daily P&L excludes zero.',
    'At least 3 of 4 chronological walk-forward folds remain positive under one-tick-per-side stress.',
    'Paired direction-reversal randomization test has p < 0.05 against the reversed-signal alternative.',
    'Exact applicable margin fees and realized funding are included and the result remains positive after costs.',
    'Forward paper run covers at least 30 calendar days and 100 closed trades without data gaps or account actions.',
    'Deflated Sharpe Ratio is reported with a defensible, predeclared trial count; no winning parameter is selected from the sensitivity grid.',
  ],
});

const numberOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const round = (value, digits = 8) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;

/** Deterministic PRNG for reproducible bootstrap/permutation summaries. */
export function mulberry32(seed = 0xDBCAE2AD) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeCandle(candle) {
  return {
    endTs: numberOrNull(candle?.end_period_ts),
    close: numberOrNull(candle?.price?.close),
    bidOpen: numberOrNull(candle?.bid?.open),
    askOpen: numberOrNull(candle?.ask?.open),
    bidClose: numberOrNull(candle?.bid?.close),
    askClose: numberOrNull(candle?.ask?.close),
  };
}

function tradableBar(bar) {
  return bar.endTs !== null && bar.close !== null && bar.close > 0
    && bar.bidOpen !== null && bar.askOpen !== null
    && bar.bidClose !== null && bar.askClose !== null
    && bar.bidOpen > 0 && bar.askOpen > 0 && bar.bidClose > 0 && bar.askClose > 0
    && bar.askOpen >= bar.bidOpen && bar.askClose >= bar.bidClose;
}

function consecutiveHourlyBars(bars, from, to) {
  if (from < 0 || to >= bars.length) return false;
  for (let i = from + 1; i <= to; i++) {
    if (bars[i].endTs === null || bars[i - 1].endTs === null || bars[i].endTs - bars[i - 1].endTs !== 3600) return false;
  }
  return true;
}

function pnlFor(side, entry, exit, quantity = 1) {
  return (side === 'long' ? exit - entry : entry - exit) * quantity;
}

/**
 * Replay one market without look-ahead. Missing/gapped candles and missing bid/ask
 * fields are skipped rather than interpolated or replaced with a midpoint.
 */
export function simulateStrategy(marketSeries, {
  lookbackBars = HYPOTHESIS.primary.lookbackBars,
  thresholdPct = HYPOTHESIS.primary.thresholdPct,
  holdingBars = HYPOTHESIS.primary.holdingBars,
  quantity = HYPOTHESIS.primary.contracts,
  reverse = false,
} = {}) {
  const rawCandles = Array.isArray(marketSeries?.candlesticks) ? marketSeries.candlesticks : [];
  const bars = rawCandles.map(normalizeCandle)
    .filter((bar) => bar.endTs !== null)
    .sort((a, b) => a.endTs - b.endTs)
    .filter((bar, index, all) => index === 0 || bar.endTs !== all[index - 1].endTs);
  const tickSize = numberOrNull(marketSeries?.tickSize);
  const trades = [];
  const skipped = { missingTopOfBook: 0, timeGap: 0, belowThreshold: 0, invalidPrice: 0 };
  let lastExitIndex = -1;

  for (let i = lookbackBars; i + holdingBars < bars.length; i++) {
    const entryIndex = i + 1;
    const exitIndex = i + holdingBars;
    if (entryIndex <= lastExitIndex) continue;
    const firstRequired = i - lookbackBars;
    if (!consecutiveHourlyBars(bars, firstRequired, exitIndex)) { skipped.timeGap++; continue; }
    const signalBar = bars[i];
    const entryBar = bars[entryIndex];
    const exitBar = bars[exitIndex];
    if (![signalBar, entryBar, exitBar].every(tradableBar)) { skipped.missingTopOfBook++; continue; }
    const momentum = signalBar.close / bars[firstRequired].close - 1;
    if (!Number.isFinite(momentum) || Math.abs(momentum) < thresholdPct) { skipped.belowThreshold++; continue; }
    let side = momentum > 0 ? 'long' : 'short';
    if (reverse) side = side === 'long' ? 'short' : 'long';
    const entryPrice = side === 'long' ? entryBar.askOpen : entryBar.bidOpen;
    const exitPrice = side === 'long' ? exitBar.bidClose : exitBar.askClose;
    if (!(entryPrice > 0) || !(exitPrice > 0)) { skipped.invalidPrice++; continue; }
    const rawPnl = pnlFor(side, entryPrice, exitPrice, quantity);
    const oneTickStress = tickSize !== null && tickSize >= 0
      ? rawPnl - 2 * tickSize * quantity
      : null;
    const candidate = {
      ticker: String(marketSeries?.ticker || ''),
      assetClass: String(marketSeries?.assetClass || ''),
      side,
      signalReturnPct: round(momentum * 100, 6),
      thresholdPct: round(thresholdPct * 100, 6),
      entryTs: entryBar.endTs - 3600,
      entryBarEndTs: entryBar.endTs,
      exitTs: exitBar.endTs,
      entryPrice: round(entryPrice, 8),
      exitPrice: round(exitPrice, 8),
      quantity,
      tickSize: tickSize === null ? null : round(tickSize, 8),
      pnlAfterSpreadBeforeFeesFunding: round(rawPnl, 8),
      pnlOneTickPerSideBeforeFeesFunding: round(oneTickStress, 8),
      sourceUrl: String(marketSeries?.sourceUrl || ''),
      feeIncluded: false,
      fundingIncluded: false,
      reason: `${side} after ${round(momentum * 100, 6)}% ${lookbackBars}-hour close-to-close move; entered at next-bar ${side === 'long' ? 'ask.open' : 'bid.open'}, exited at opposite-side close after ${holdingBars} hourly periods.`,
    };
    if (reverse) candidate.directionReversalPlacebo = true;
    trades.push(candidate);
    lastExitIndex = exitIndex;
    i = Math.max(i, entryIndex - 1);
  }
  return { trades, skipped, bars: bars.length, tickSize };
}

export function summarizeTrades(trades, pnlKey = 'pnlAfterSpreadBeforeFeesFunding') {
  const values = trades.map((trade) => numberOrNull(trade[pnlKey])).filter((n) => n !== null);
  if (!values.length) return {
    n: 0, wins: 0, losses: 0, winRate: null, totalPnl: null, meanPnl: null, medianPnl: null,
    profitFactor: null, maxDrawdown: null,
  };
  const sorted = [...values].sort((a, b) => a - b);
  const wins = values.filter((n) => n > 0).length;
  const positive = values.filter((n) => n > 0).reduce((a, b) => a + b, 0);
  const negative = values.filter((n) => n < 0).reduce((a, b) => a + b, 0);
  let running = 0, peak = 0, maxDrawdown = 0;
  for (const value of values) {
    running += value;
    peak = Math.max(peak, running);
    maxDrawdown = Math.max(maxDrawdown, peak - running);
  }
  const middle = Math.floor(sorted.length / 2);
  return {
    n: values.length,
    wins,
    losses: values.length - wins,
    winRate: round(wins / values.length * 100, 4),
    totalPnl: round(values.reduce((a, b) => a + b, 0), 8),
    meanPnl: round(values.reduce((a, b) => a + b, 0) / values.length, 8),
    medianPnl: round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2, 8),
    profitFactor: negative < 0 ? round(positive / Math.abs(negative), 8) : null,
    maxDrawdown: round(maxDrawdown, 8),
  };
}

function pnlByUtcDay(trades, pnlKey) {
  const pnlByDay = new Map();
  const timestamps = [];
  for (const trade of trades) {
    const pnl = numberOrNull(trade[pnlKey]);
    const ts = numberOrNull(trade.exitTs);
    if (pnl === null || ts === null) continue;
    const date = new Date(ts * 1000);
    const day = date.toISOString().slice(0, 10);
    const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    timestamps.push(midnight);
    pnlByDay.set(day, (pnlByDay.get(day) || 0) + pnl);
  }
  if (!timestamps.length) return [];
  const first = Math.min(...timestamps);
  const last = Math.max(...timestamps);
  const days = [];
  for (let ts = first; ts <= last; ts += 86400000) {
    const day = new Date(ts).toISOString().slice(0, 10);
    days.push({ day, pnl: pnlByDay.get(day) || 0 });
  }
  return days;
}

/** Nonparametric bootstrap over UTC-day P&L blocks, including zero-trade UTC dates within the observed interval. */
export function dailyBlockBootstrap(trades, {
  pnlKey = 'pnlOneTickPerSideBeforeFeesFunding', iterations = 2000, seed = 0xDBCAE2AD,
} = {}) {
  const blocks = pnlByUtcDay(trades, pnlKey).map((row) => row.pnl);
  if (blocks.length < 2 || blocks.some((n) => !Number.isFinite(n))) {
    return { blockUnit: 'UTC day', blocks: blocks.length, iterations: 0, meanDailyPnl: null, ci95Low: null, ci95High: null, probabilityMeanAtOrBelowZero: null };
  }
  const random = mulberry32(seed);
  const means = new Array(iterations);
  let nonpositive = 0;
  for (let i = 0; i < iterations; i++) {
    let sum = 0;
    for (let j = 0; j < blocks.length; j++) sum += blocks[Math.floor(random() * blocks.length)];
    const mean = sum / blocks.length;
    means[i] = mean;
    if (mean <= 0) nonpositive++;
  }
  means.sort((a, b) => a - b);
  const originalMean = blocks.reduce((a, b) => a + b, 0) / blocks.length;
  return {
    blockUnit: 'UTC day',
    blocks: blocks.length,
    iterations,
    meanDailyPnl: round(originalMean, 8),
    ci95Low: round(means[Math.floor(iterations * 0.025)], 8),
    ci95High: round(means[Math.min(iterations - 1, Math.floor(iterations * 0.975))], 8),
    probabilityMeanAtOrBelowZero: round(nonpositive / iterations, 6),
  };
}

/** Paired sign-flip test: compare each primary trade to the same-time opposite-side replay. */
export function pairedDirectionPermutation(primaryTrades, reverseTrades, { iterations = 5000, seed = 0xC0FFEE } = {}) {
  const reversedByKey = new Map(reverseTrades.map((trade) => [`${trade.ticker}|${trade.entryTs}|${trade.exitTs}`, trade]));
  const dailyDifferences = new Map();
  let pairs = 0;
  for (const trade of primaryTrades) {
    const alt = reversedByKey.get(`${trade.ticker}|${trade.entryTs}|${trade.exitTs}`);
    const a = numberOrNull(trade.pnlAfterSpreadBeforeFeesFunding);
    const b = numberOrNull(alt?.pnlAfterSpreadBeforeFeesFunding);
    const ts = numberOrNull(trade.entryTs);
    if (a === null || b === null || ts === null) continue;
    const day = new Date(ts * 1000).toISOString().slice(0, 10);
    dailyDifferences.set(day, (dailyDifferences.get(day) || 0) + (a - b));
    pairs++;
  }
  const blocks = [...dailyDifferences.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value);
  if (blocks.length < 2) return { pairs, dayBlocks: blocks.length, iterations: 0, observedMeanDifference: null, pValueOneSided: null };
  const observed = blocks.reduce((a, b) => a + b, 0) / blocks.length;
  const random = mulberry32(seed);
  let atLeastAsLarge = 0;
  for (let i = 0; i < iterations; i++) {
    let sum = 0;
    for (const diff of blocks) sum += random() < 0.5 ? diff : -diff;
    if (sum / blocks.length >= observed) atLeastAsLarge++;
  }
  return {
    pairs,
    dayBlocks: blocks.length,
    blockUnit: 'UTC day',
    iterations,
    observedMeanDifference: round(observed, 8),
    pValueOneSided: round((atLeastAsLarge + 1) / (iterations + 1), 6),
  };
}

export function chronologicalFolds(trades, { foldCount = 4, pnlKey = 'pnlOneTickPerSideBeforeFeesFunding' } = {}) {
  const sorted = [...trades].sort((a, b) => (a.entryTs || 0) - (b.entryTs || 0));
  if (!sorted.length) return [];
  const folds = [];
  for (let fold = 0; fold < foldCount; fold++) {
    const start = Math.floor(fold * sorted.length / foldCount);
    const end = Math.floor((fold + 1) * sorted.length / foldCount);
    const sample = sorted.slice(start, end);
    const metrics = summarizeTrades(sample, pnlKey);
    folds.push({
      fold: fold + 1,
      n: sample.length,
      from: sample.length ? new Date(sample[0].entryTs * 1000).toISOString() : null,
      through: sample.length ? new Date(sample[sample.length - 1].exitTs * 1000).toISOString() : null,
      totalPnl: metrics.totalPnl,
      meanPnl: metrics.meanPnl,
      positive: metrics.totalPnl !== null && metrics.totalPnl > 0,
    });
  }
  return folds;
}

function makeSourceUrl(ticker, base = 'https://external-api.demo.kalshi.co/trade-api/v2') {
  return `${base}/margin/markets/${encodeURIComponent(ticker)}/candlesticks?period_interval=60`;
}

export function buildLabReport({ marketSeries = [], generatedAt = new Date().toISOString(), sources = {} } = {}) {
  const primaryOptions = HYPOTHESIS.primary;
  const primaryByMarket = marketSeries.map((series) => ({
    ticker: String(series.ticker || ''),
    assetClass: String(series.assetClass || ''),
    series: { ...series, sourceUrl: series.sourceUrl || makeSourceUrl(series.ticker) },
  }));
  const primaryRuns = primaryByMarket.map(({ series }) => simulateStrategy(series, primaryOptions));
  const primaryTrades = primaryRuns.flatMap((run) => run.trades).sort((a, b) => a.entryTs - b.entryTs);
  const reverseRuns = primaryByMarket.map(({ series }) => simulateStrategy(series, { ...primaryOptions, reverse: true }));
  const reverseTrades = reverseRuns.flatMap((run) => run.trades).sort((a, b) => a.entryTs - b.entryTs);
  const primarySummary = summarizeTrades(primaryTrades);
  const stressSummary = summarizeTrades(primaryTrades, 'pnlOneTickPerSideBeforeFeesFunding');
  const reverseSummary = summarizeTrades(reverseTrades);
  const bootstrap = dailyBlockBootstrap(primaryTrades);
  const permutation = pairedDirectionPermutation(primaryTrades, reverseTrades);
  const folds = chronologicalFolds(primaryTrades);
  const positiveFolds = folds.filter((fold) => fold.positive).length;

  const byAssetClass = {};
  for (const trade of primaryTrades) {
    const key = trade.assetClass || 'unclassified';
    (byAssetClass[key] ||= []).push(trade);
  }
  const byAssetClassMetrics = Object.fromEntries(Object.entries(byAssetClass).map(([key, trades]) => [key, {
    n: trades.length,
    summary: summarizeTrades(trades),
    oneTickStress: summarizeTrades(trades, 'pnlOneTickPerSideBeforeFeesFunding'),
    sourceUrl: trades[0]?.sourceUrl || SOURCE.candles,
  }]));

  const grid = [];
  for (const thresholdPct of [0.0025, 0.005, 0.01]) {
    for (const holdingBars of [2, 4, 8]) {
      const runs = primaryByMarket.map(({ series }) => simulateStrategy(series, {
        lookbackBars: 4, thresholdPct, holdingBars, quantity: 1,
      }));
      const trades = runs.flatMap((run) => run.trades).sort((a, b) => a.entryTs - b.entryTs);
      grid.push({
        thresholdPct: thresholdPct * 100,
        lookbackBars: 4,
        holdingBars,
        summary: summarizeTrades(trades),
        oneTickStress: summarizeTrades(trades, 'pnlOneTickPerSideBeforeFeesFunding'),
        sourceUrl: SOURCE.candles,
        selectedForPromotion: false,
      });
    }
  }

  const validSeriesCount = marketSeries.filter((series) => Array.isArray(series.candlesticks) && series.candlesticks.length).length;
  const enoughTrades = primaryTrades.length >= 100;
  const claimedClasses = [...new Set(marketSeries.map((series) => String(series.assetClass || 'unclassified')))].sort();
  const perClassTradeCounts = Object.fromEntries(claimedClasses.map((assetClass) => [assetClass, byAssetClassMetrics[assetClass]?.n || 0]));
  const enoughPerClass = claimedClasses.length > 0 && Object.values(perClassTradeCounts).every((count) => count >= 20);
  const sampleSufficient = enoughTrades && enoughPerClass;
  const stressMeasurable = primaryTrades.length > 0 && stressSummary.n === primaryTrades.length && stressSummary.totalPnl !== null;
  const stressPositive = stressMeasurable && stressSummary.totalPnl > 0;
  const bootstrapMeasurable = bootstrap.ci95Low !== null;
  const bootstrapExcludesZero = bootstrapMeasurable && bootstrap.ci95Low > 0;
  const foldsMeasurable = folds.length === 4 && folds.every((fold) => fold.n > 0 && fold.totalPnl !== null);
  const failedFolds = foldsMeasurable && positiveFolds < 3;
  const placeboMeasurable = permutation.pValueOneSided !== null;
  const placeboPass = placeboMeasurable && permutation.pValueOneSided < 0.05;
  const statisticalGateFailed = (stressMeasurable && !stressPositive)
    || (bootstrapMeasurable && !bootstrapExcludesZero)
    || failedFolds
    || (placeboMeasurable && !placeboPass);
  const statisticalEvidenceComplete = stressMeasurable && bootstrapMeasurable && foldsMeasurable && placeboMeasurable;
  const sampleGateStatus = (pass) => pass ? 'pass' : 'not-met';
  const evidenceGateStatus = (measurable, pass) => !sampleSufficient || !measurable ? 'not-testable' : pass ? 'pass' : 'fail';
  const gates = [
    { id: 'G1', criterion: 'At least 100 closed trades overall', status: sampleGateStatus(enoughTrades), result: primaryTrades.length, sourceUrl: SOURCE.candles },
    { id: 'G1b', criterion: 'At least 20 closed trades in every claimed asset_class', status: sampleGateStatus(enoughPerClass), result: perClassTradeCounts, sourceUrl: SOURCE.candles },
    { id: 'G2', criterion: 'One-tick-per-side stress total remains positive before account fees/funding', status: evidenceGateStatus(stressMeasurable, stressPositive), result: stressSummary.totalPnl, sourceUrl: SOURCE.market },
    { id: 'G3', criterion: 'UTC-calendar-day block-bootstrap 95% lower bound > 0 under one-tick stress', status: evidenceGateStatus(bootstrapMeasurable, bootstrapExcludesZero), result: bootstrap.ci95Low, sourceUrl: SOURCE.candles },
    { id: 'G4', criterion: 'At least 3 of 4 chronological folds positive under one-tick stress', status: evidenceGateStatus(foldsMeasurable, foldsMeasurable && !failedFolds), result: { positiveFolds, totalFolds: folds.length }, sourceUrl: SOURCE.candles },
    { id: 'G5', criterion: 'Day-blocked paired direction-reversal randomization p < 0.05', status: evidenceGateStatus(placeboMeasurable, placeboPass), result: permutation.pValueOneSided, sourceUrl: SOURCE.candles },
    { id: 'G6', criterion: 'Exact user/account margin fees included', status: 'not-testable', result: '', reason: 'User-specific fee schedule requires authenticated account access; this run is public read-only.', sourceUrl: SOURCE.fees },
    { id: 'G7', criterion: 'Realized funding cash flows included', status: 'not-testable', result: '', reason: 'No authenticated account fills/positions or reconciled funding cash flows were read; no rate-to-cash assumption is made.', sourceUrl: SOURCE.funding },
    { id: 'G8', criterion: 'Forward paper evidence: at least 30 days and 100 closed trades', status: 'not-testable', result: '', reason: 'Forward paper period is reported separately; not yet established.', sourceUrl: SOURCE.demo },
    { id: 'G9', criterion: 'Deflated Sharpe Ratio computed with a defensible frozen trial count', status: 'not-testable', result: '', reason: 'Not calculated; the strategy has not passed cost-completeness and sample requirements. No parameter is promoted from the sensitivity grid.', sourceUrl: SOURCE.dsr },
    { id: 'G10', criterion: 'Universe survivorship/selection bias removed', status: 'not-met', result: '', reason: 'The observable demo universe and volume-ranked watchlist are current-market-only; historical membership is not available from this workflow.', sourceUrl: SOURCE.market },
  ];

  const costComplete = false;
  const verdict = !validSeriesCount
    ? 'NOT TESTABLE — no candle history'
    : !sampleSufficient
      ? 'NOT TESTABLE — sample below pre-registered minimum'
      : statisticalGateFailed
        ? 'NOT SUPPORTED — gross/spread-aware evidence fails at least one registered gate'
        : !statisticalEvidenceComplete
          ? 'NOT TESTABLE — one or more statistical inputs unavailable'
          : (costComplete ? 'SUPPORTED FOR PAPER TEST ONLY — not a profit guarantee' : 'NOT TESTABLE — pre-fee/funding evidence only');

  return {
    hypothesis: HYPOTHESIS,
    generatedAt,
    environment: 'demo',
    execution: 'read-only candle replay; no orders placed',
    primary: {
      parameters: primaryOptions,
      sourceUrl: SOURCE.candles,
      inputMarkets: marketSeries.length,
      marketsWithCandles: validSeriesCount,
      trades: primaryTrades,
      summary: primarySummary,
      oneTickStress: stressSummary,
      reverseDirectionPlacebo: { summary: reverseSummary, sourceUrl: SOURCE.candles },
      dailyBlockBootstrap: bootstrap,
      pairedPermutation: permutation,
      walkForward: { folds, positiveFolds, sourceUrl: SOURCE.candles },
      byAssetClass: byAssetClassMetrics,
      skipped: primaryRuns.reduce((acc, run) => {
        for (const [key, value] of Object.entries(run.skipped)) acc[key] = (acc[key] || 0) + value;
        return acc;
      }, {}),
    },
    sensitivityGrid: grid,
    costCoverage: {
      spread: 'represented using public bid/ask OHLC when present',
      additionalSlippageStress: 'one market tick adverse on entry and one on exit; experiment stress only',
      userSpecificFees: null,
      realizedFunding: null,
      netAfterAllCosts: null,
      sourceUrls: [SOURCE.fees, SOURCE.funding],
      complete: false,
    },
    falsificationGates: gates,
    verdict,
    noProfitClaim: true,
    irregularities: [
      'A demo-market result is not evidence of live-market profitability; Kalshi warns demo prices/behavior may not reflect real markets.',
      'Current-market universe selection can introduce survivorship and volume-selection bias.',
      'Perps historical endpoints are not listed in the Perps API overview; this replay uses current market candlesticks and cannot establish archived-universe coverage.',
      'Fees, realized funding, margin, liquidation, corporate-action cash flows and account eligibility are not included in the replay.',
    ],
    sourceUrls: [SOURCE.overview, SOURCE.market, SOURCE.candles, SOURCE.fees, SOURCE.funding, SOURCE.demo, SOURCE.dsr],
    inputs: marketSeries.map((series) => ({
      ticker: String(series.ticker || ''),
      assetClass: String(series.assetClass || ''),
      candleCount: Array.isArray(series.candlesticks) ? series.candlesticks.length : 0,
      sourceUrl: series.sourceUrl || makeSourceUrl(series.ticker),
    })),
  };
}

export function buildFromSnapshot(snapshot) {
  const watch = Array.isArray(snapshot?.watchlist) ? snapshot.watchlist : [];
  const candleMap = snapshot?.candles || {};
  const marketSeries = watch.map((market) => {
    const entry = candleMap[market.ticker] || {};
    return {
      ticker: market.ticker,
      assetClass: market.assetClass || market.asset_class || '',
      tickSize: market.tickSize ?? market.tick_size,
      candlesticks: entry.candlesticks || [],
      sourceUrl: entry.sourceUrl || makeSourceUrl(market.ticker),
    };
  });
  return buildLabReport({ marketSeries, generatedAt: snapshot?.generatedAt || new Date().toISOString(), sources: snapshot?.sources || {} });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const input = process.argv.includes('--input') ? process.argv[process.argv.indexOf('--input') + 1] : 'data/session-dbcae2ad/current.json';
  const output = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'data/session-dbcae2ad/lab.json';
  const inputPath = path.resolve(ROOT, input);
  const outputPath = path.resolve(ROOT, output);
  const snapshot = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const report = buildFromSnapshot(snapshot);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Wrote ${report.primary.summary.n} H-DBCAE2AD-1 trades; verdict: ${report.verdict}`);
}
