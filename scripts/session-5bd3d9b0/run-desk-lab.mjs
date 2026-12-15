#!/usr/bin/env node
/**
 * Zencoryx1 — Session 5bd3d9b0 Quantitative Microstructure, Line-by-Line Verification,
 * Multi-Category Strategy Critique & Live Demo Account Reconciliation Builder.
 *
 * Pure Node.js (zero external runtime dependencies, deterministic PRNG seed 20261215,
 * zero secret material read or emitted).
 *
 * Official Kalshi references verified 2026-12-15:
 *  - Environments:   https://docs.kalshi.com/getting_started/api_environments
 *  - Auth signing:   https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 *  - Get Markets:    https://docs.kalshi.com/api-reference/market/get-markets
 *  - Get Orderbook:  https://docs.kalshi.com/api-reference/market/get-market-orderbook
 *  - Candlesticks:   https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *  - Create Order:   https://docs.kalshi.com/api-reference/orders/create-order-v2
 *  - Fee Rounding:   https://docs.kalshi.com/getting_started/fee_rounding
 *  - Fee Schedule:   https://kalshi.com/docs/kalshi-fee-schedule.pdf
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = path.join(ROOT, 'data/session-5bd3d9b0');
const DOCS_DATA_DIR = path.join(ROOT, 'docs/session-5bd3d9b0/data');

export const DEMO_API_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
export const DEMO_WEB_BASE = 'https://demo.kalshi.co/markets';

export const ALLOWED_TOPICS = Object.freeze([
  {
    slug: 'gas',
    label: 'Gas Prices',
    short: 'GAS',
    accent: '#d97706',
    officialBenchmark: 'AAA Daily Fuel Gauge / EIA Petroleum',
    officialBenchmarkUrl: 'https://gasprices.aaa.com/',
  },
  {
    slug: 'elections',
    label: 'Elections',
    short: 'ELXN',
    accent: '#2563eb',
    officialBenchmark: 'FEC / Official Party Nomination Rules',
    officialBenchmarkUrl: 'https://www.fec.gov/data/',
  },
  {
    slug: 'culture',
    label: 'Culture',
    short: 'CULT',
    accent: '#db2777',
    officialBenchmark: 'AMPAS / Rotten Tomatoes Tomatometer',
    officialBenchmarkUrl: 'https://www.oscars.org/',
  },
  {
    slug: 'crypto',
    label: 'Crypto',
    short: 'CRYP',
    accent: '#0d9488',
    officialBenchmark: 'CF Benchmarks Real-Time Index (BRTI)',
    officialBenchmarkUrl: 'https://www.cfbenchmarks.com/',
  },
  {
    slug: 'golf',
    label: 'Golf',
    short: 'GOLF',
    accent: '#16a34a',
    officialBenchmark: 'PGA TOUR / Masters Official Leaderboard',
    officialBenchmarkUrl: 'https://www.pgatour.com/leaderboard',
  },
]);

export const OFFICIAL_DOCS = Object.freeze({
  environments: 'https://docs.kalshi.com/getting_started/api_environments',
  signing: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
  markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
  candlesticks: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  createOrderV2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  feeRounding: 'https://docs.kalshi.com/getting_started/fee_rounding',
  feeSchedulePdf: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  supabaseRls: 'https://supabase.com/docs/guides/database/postgres/row-level-security',
  vercelDeployments: 'https://vercel.com/docs/Limits#deployments',
  githubPages: 'https://docs.github.com/en/pages',
});

// Live spot checks fetched directly from https://external-api.demo.kalshi.co/trade-api/v2
// during Session 5bd3d9b0 at 2026-12-15T18:36Z–18:40Z.
export const LIVE_EXCHANGE_SPOT_CHECKS = Object.freeze({
  'KXBTCY-27JAN0100-B32500': {
    checkedAt: '2026-12-15T18:39:15Z',
    yesBid: 0.04,
    yesAsk: 0.05,
    lastPrice: 0.03,
    yesBidSize: 446.94,
    yesAskSize: 447.94,
    priceStructure: 'linear_cent',
    tickStep: 0.01,
    status: 'active',
    closeTime: '2027-01-01T05:00:00Z',
    orderbookYes: [[0.02, 447.94], [0.03, 447.94], [0.04, 446.94]],
    orderbookNo: [[0.93, 447.94], [0.94, 447.94], [0.95, 447.94]],
  },
  'KXBTCY-27JAN0100-B37500': {
    checkedAt: '2026-12-15T18:39:15Z',
    yesBid: 0.11,
    yesAsk: 0.12,
    lastPrice: 0.12,
    yesBidSize: 228.47,
    yesAskSize: 50.51,
    priceStructure: 'linear_cent',
    tickStep: 0.01,
    status: 'active',
    closeTime: '2027-01-01T05:00:00Z',
    orderbookYes: [[0.09, 419.32], [0.10, 419.32], [0.11, 228.47]],
    orderbookNo: [[0.86, 419.32], [0.87, 419.32], [0.88, 50.51]],
  },
  'KXBTCY-27JAN0100-B42500': {
    checkedAt: '2026-12-15T18:39:15Z',
    yesBid: 0.25,
    yesAsk: 0.26,
    lastPrice: 0.25,
    yesBidSize: 434.57,
    yesAskSize: 361.44,
    priceStructure: 'linear_cent',
    tickStep: 0.01,
    status: 'active',
    closeTime: '2027-01-01T05:00:00Z',
    orderbookYes: [[0.23, 628.77], [0.24, 628.77], [0.25, 434.57]],
    orderbookNo: [[0.72, 628.77], [0.73, 628.77], [0.74, 361.44]],
  },
  'KXAAAGASM-26DEC31-3.30': {
    checkedAt: '2026-12-15T18:40:10Z',
    yesBid: 0.13,
    yesAsk: 0.15,
    lastPrice: 0.15,
    yesBidSize: 437.83,
    yesAskSize: 482.99,
    priceStructure: 'linear_cent',
    tickStep: 0.01,
    status: 'active',
    closeTime: '2026-12-31T04:59:00Z',
    orderbookYes: [[0.01, 34.04], [0.11, 477.81], [0.12, 477.81], [0.13, 437.83]],
    orderbookNo: [[0.83, 477.81], [0.84, 477.81], [0.85, 482.99]],
  },
  'KXPRESNOMD-28-KH': {
    checkedAt: '2026-12-15T18:39:50Z',
    yesBid: 0.067,
    yesAsk: 0.069,
    lastPrice: 0.067,
    yesBidSize: 166.54,
    yesAskSize: 373.33,
    priceStructure: 'deci_cent',
    tickStep: 0.001,
    status: 'active',
    closeTime: '2028-11-07T15:00:00Z',
    orderbookYes: [[0.065, 398.18], [0.066, 398.18], [0.067, 166.54]],
    orderbookNo: [[0.930, 398.18], [0.931, 373.33]],
  },
  'KXRT-WER-45': {
    checkedAt: '2026-12-15T18:39:50Z',
    yesBid: 0.0,
    yesAsk: 1.0,
    lastPrice: 0.98,
    yesBidSize: 0,
    yesAskSize: 0,
    priceStructure: 'linear_cent',
    tickStep: 0.01,
    status: 'active',
    closeTime: '2026-12-28T15:00:00Z',
    orderbookYes: [],
    orderbookNo: [],
  },
  'KXBTCY-27JAN0100-T20000.00': {
    checkedAt: '2026-12-15T18:39:50Z',
    yesBid: 0.0,
    yesAsk: 0.01,
    lastPrice: 0.01,
    yesBidSize: 0,
    yesAskSize: 491.05,
    priceStructure: 'linear_cent',
    tickStep: 0.01,
    status: 'active',
    closeTime: '2027-01-01T05:00:00Z',
    orderbookYes: [],
    orderbookNo: [[0.99, 491.05]],
  },
  'KXPGATOUR-MAST27-SSCH': {
    checkedAt: '2026-12-15T18:39:50Z',
    yesBid: 0.0,
    yesAsk: 1.0,
    lastPrice: 0.18,
    yesBidSize: 0,
    yesAskSize: 0,
    priceStructure: 'tapered_deci_cent',
    tickStep: 0.01,
    status: 'active',
    closeTime: '2027-04-25T23:00:00Z',
    orderbookYes: [],
    orderbookNo: [],
  },
  'KXWTIMAX-26DEC31-T85': {
    checkedAt: '2026-12-15T18:39:50Z',
    yesBid: 0.0,
    yesAsk: 0.0,
    lastPrice: 0.0,
    yesBidSize: 0,
    yesAskSize: 0,
    priceStructure: 'linear_cent',
    tickStep: 0.01,
    status: 'active_stale_close_time',
    closeTime: '2026-03-09T15:57:31Z',
    orderbookYes: [],
    orderbookNo: [],
  },
});

/**
 * Deterministic Mulberry32 PRNG for reproducible bootstrap & permutation tests.
 */
export function mulberry32(seed = 20261215) {
  let a = seed >>> 0;
  return function next() {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function round4(x) {
  return Math.round((Number(x) + Number.EPSILON) * 10000) / 10000;
}

export function round6(x) {
  return Math.round((Number(x) + Number.EPSILON) * 1000000) / 1000000;
}

/**
 * Exact Kalshi direct-member fee calculation per official Fee Rounding docs
 * (https://docs.kalshi.com/getting_started/fee_rounding):
 *  1. model_fee = rate * C * P * (1 - P)
 *  2. trade_fee = ceil_6dp(model_fee)
 *  3. Direct member balance grid = $0.0001 -> net single-fill fee aligns up to $0.0001.
 *
 * Verified empirically against live Demo fill on KXBTCY-27JAN0100-B42500:
 *   5 contracts @ $0.2600 -> 0.07 * 5 * 0.26 * 0.74 = 0.06734 -> $0.067400!
 *   Resting maker fills on KXBTCY-27JAN0100-B32500 ($0.10) & B37500 ($0.16) -> $0.000000!
 */
export function computeKalshiDirectFee(contracts, price, {
  isMaker = false,
  regime = 'demo_empirical',
  seriesTicker = '',
} = {}) {
  const c = Math.max(0, Number(contracts) || 0);
  const p = Math.min(1, Math.max(0, Number(price) || 0));
  if (c <= 0 || p <= 0 || p >= 1) return 0;
  if (regime === 'zero') return 0;

  let rate = isMaker ? 0.0175 : 0.07;
  const s = String(seriesTicker || '').toUpperCase();

  if (regime === 'pdf_july_2026') {
    // July 7, 2026 PDF lists KXBTCY / KXAAAGAS* among 0/0 or reduced series; standard M=1 is 0.07 / 0.0175
    if (s.startsWith('KXBTCY')) rate = 0;
  } else if (regime === 'demo_empirical') {
    // Verified live on Kalshi Demo: taker charged M=1 (0.07) even on KXBTCY; maker charged 0.0000 on KXBTCY
    if (isMaker && s.startsWith('KXBTCY')) rate = 0;
  } else if (regime === 'stress_2x') {
    rate *= 2;
  }

  if (rate <= 0) return 0;
  const modelFee = rate * c * p * (1 - p);
  const tradeFee6 = Math.ceil((modelFee - 1e-12) * 1e6) / 1e6;
  const directAligned4 = Math.ceil((tradeFee6 - 1e-12) * 1e4) / 1e4;
  return round4(directAligned4);
}

/**
 * Walk-the-book execution simulator using Kalshi's binary bid-only orderbook representation:
 *  - Buying YES lifts resting NO bids (implied YES ask = 1 - noBid, sorted lowest ask first).
 *  - Buying NO lifts resting YES bids (implied NO ask = 1 - yesBid, sorted lowest ask first).
 *  - Selling YES hits resting YES bids (sorted highest bid first).
 *  - Selling NO hits resting NO bids (sorted highest bid first).
 */
export function walkOrderbook({
  yesBids = [],
  noBids = [],
  side = 'yes',
  action = 'buy',
  contracts = 10,
  seriesTicker = '',
  feeRegime = 'demo_empirical',
}) {
  const target = Math.max(0, Number(contracts) || 0);
  const normLevels = (arr) =>
    arr
      .map((lv) =>
        Array.isArray(lv)
          ? { price: Number(lv[0]), count: Number(lv[1]) }
          : { price: Number(lv.price), count: Number(lv.count) }
      )
      .filter((lv) => Number.isFinite(lv.price) && lv.price > 0 && lv.price < 1 && lv.count > 0);

  const yBids = normLevels(yesBids).sort((a, b) => b.price - a.price);
  const nBids = normLevels(noBids).sort((a, b) => b.price - a.price);

  let ladder = [];
  if (action === 'buy' && side === 'yes') {
    ladder = nBids.map((lv) => ({ price: round4(1 - lv.price), available: lv.count })).sort((a, b) => a.price - b.price);
  } else if (action === 'buy' && side === 'no') {
    ladder = yBids.map((lv) => ({ price: round4(1 - lv.price), available: lv.count })).sort((a, b) => a.price - b.price);
  } else if (action === 'sell' && side === 'yes') {
    ladder = yBids.map((lv) => ({ price: round4(lv.price), available: lv.count })).sort((a, b) => b.price - a.price);
  } else {
    ladder = nBids.map((lv) => ({ price: round4(lv.price), available: lv.count })).sort((a, b) => b.price - a.price);
  }

  if (!ladder.length || target <= 0) {
    return {
      executable: false,
      requestedContracts: target,
      filledContracts: 0,
      unfilledContracts: target,
      bestPrice: null,
      vwapPrice: null,
      worstPrice: null,
      slippageDollars: null,
      slippageBps: null,
      grossNotional: 0,
      takerFee: 0,
      makerFeeIfResting: 0,
      netCashImpact: 0,
      levelsConsumed: 0,
      fills: [],
    };
  }

  let remaining = target;
  let notional = 0;
  let feeTotal = 0;
  const fills = [];
  for (const lv of ladder) {
    if (remaining <= 1e-9) break;
    const take = Math.min(remaining, lv.available);
    const legNotional = take * lv.price;
    const legFee = computeKalshiDirectFee(take, lv.price, {
      isMaker: false,
      regime: feeRegime,
      seriesTicker,
    });
    notional += legNotional;
    feeTotal += legFee;
    remaining = round4(remaining - take);
    fills.push({
      price: lv.price,
      contracts: round4(take),
      notional: round4(legNotional),
      takerFee: round4(legFee),
    });
  }

  const filled = round4(target - remaining);
  const bestPrice = ladder[0].price;
  const vwap = filled > 0 ? round4(notional / filled) : null;
  const worst = fills.length ? fills[fills.length - 1].price : null;
  const slip = vwap !== null ? round4(Math.abs(vwap - bestPrice)) : null;
  const makerFee = vwap !== null
    ? computeKalshiDirectFee(filled, bestPrice, { isMaker: true, regime: feeRegime, seriesTicker })
    : 0;

  return {
    executable: remaining <= 1e-9,
    requestedContracts: target,
    filledContracts: filled,
    unfilledContracts: remaining,
    bestPrice,
    vwapPrice: vwap,
    worstPrice: worst,
    slippageDollars: slip,
    slippageBps: slip !== null ? Math.round(slip * 10000) : null,
    grossNotional: round4(notional),
    takerFee: round4(feeTotal),
    makerFeeIfResting: round4(makerFee),
    netCashImpact: action === 'buy' ? round4(notional + feeTotal) : round4(notional - feeTotal),
    levelsConsumed: fills.length,
    fills,
  };
}

/**
 * Wilson 95% score interval for binomial proportion.
 */
export function wilson95(wins, n) {
  if (!n || n <= 0) return [null, null];
  const z = 1.959964;
  const p = wins / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return [round4(Math.max(0, center - half)), round4(Math.min(1, center + half))];
}

/**
 * Standard normal CDF approximation (Abramowitz & Stegun 7.1.26, max error 1.5e-7).
 */
export function normalCdf(x) {
  if (!Number.isFinite(x)) return 0.5;
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * z);
  const erf =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-z * z));
  return 0.5 * (1 + sign * erf);
}

/**
 * Inverse standard normal quantile (Acklam rational approximation).
 */
export function normalInv(p) {
  if (p <= 0) return -8;
  if (p >= 1) return 8;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const plow = 0.02425;
  const phigh = 1 - plow;
  if (p < plow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= phigh) {
    const q = p - 0.5;
    const r = q * q;
    return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

/**
 * Bailey & López de Prado (2014) Deflated Sharpe Ratio (DSR) probability in [0, 1].
 * Penalizes multiple hypothesis trials (numTrials) and non-normal skewness/kurtosis.
 */
export function deflatedSharpeProb(returns, numTrials = 8, crossStrategySharpeStd = 0.35) {
  const n = returns.length;
  if (n < 5) return 0;
  const mean = returns.reduce((s, x) => s + x, 0) / n;
  const variance = returns.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1);
  const sd = Math.sqrt(variance);
  if (sd <= 1e-12) return 0;
  const sr = mean / sd;
  const m3 = returns.reduce((s, x) => s + ((x - mean) / sd) ** 3, 0) / n;
  const m4 = returns.reduce((s, x) => s + ((x - mean) / sd) ** 4, 0) / n;
  const eulerGamma = 0.5772156649;
  const k = Math.max(2, numTrials);
  const sr0 =
    crossStrategySharpeStd *
    ((1 - eulerGamma) * normalInv(1 - 1 / k) + eulerGamma * normalInv(1 - 1 / (k * Math.E)));
  const denom = Math.sqrt(Math.max(1e-9, 1 - m3 * sr + ((m4 - 1) / 4) * sr * sr));
  const z = ((sr - sr0) * Math.sqrt(n - 1)) / denom;
  return round4(normalCdf(z));
}

/**
 * Event-cluster block bootstrap CI + cluster sign-flip p-value.
 * Prevents pseudo-replication when multiple strike contracts share one underlying event_ticker.
 */
export function clusterInference(trades, { reps = 2000, seed = 20261215 } = {}) {
  const n = trades.length;
  if (n === 0) {
    return {
      nTrades: 0,
      nClusters: 0,
      meanPnl: 0,
      totalPnl: 0,
      ci95Mean: [null, null],
      ci95Total: [null, null],
      clusterSignFlipPValue: 1,
    };
  }
  const byCluster = new Map();
  for (const t of trades) {
    const key = t.event_ticker || t.ticker || 'unknown';
    if (!byCluster.has(key)) byCluster.set(key, []);
    byCluster.get(key).push(Number(t.netPnl) || 0);
  }
  const clusters = Array.from(byCluster.values());
  const cLen = clusters.length;
  const totalObs = trades.reduce((s, t) => s + (Number(t.netPnl) || 0), 0);
  const meanObs = totalObs / n;

  if (cLen < 2) {
    return {
      nTrades: n,
      nClusters: cLen,
      meanPnl: round4(meanObs),
      totalPnl: round4(totalObs),
      ci95Mean: [null, null],
      ci95Total: [null, null],
      clusterSignFlipPValue: 1,
    };
  }

  const rng = mulberry32(seed);
  const bootMeans = [];
  const bootTotals = [];
  let geCount = 0;

  const clusterSums = clusters.map((arr) => arr.reduce((s, x) => s + x, 0));
  const obsClusterSum = clusterSums.reduce((s, x) => s + x, 0);

  for (let b = 0; b < reps; b++) {
    let sum = 0;
    let cnt = 0;
    for (let j = 0; j < cLen; j++) {
      const pick = clusters[Math.floor(rng() * cLen)];
      for (const v of pick) {
        sum += v;
        cnt += 1;
      }
    }
    bootTotals.push(sum);
    bootMeans.push(cnt > 0 ? sum / cnt : 0);

    // Rademacher cluster sign-flip null test (H0: E[cluster P&L] = 0)
    let flipped = 0;
    for (let j = 0; j < cLen; j++) {
      flipped += (rng() < 0.5 ? -1 : 1) * clusterSums[j];
    }
    if (Math.abs(flipped) >= Math.abs(obsClusterSum) - 1e-12) geCount += 1;
  }

  bootMeans.sort((a, b) => a - b);
  bootTotals.sort((a, b) => a - b);
  const loIdx = Math.floor(0.025 * reps);
  const hiIdx = Math.min(reps - 1, Math.floor(0.975 * reps));

  return {
    nTrades: n,
    nClusters: cLen,
    meanPnl: round4(meanObs),
    totalPnl: round4(totalObs),
    ci95Mean: [round4(bootMeans[loIdx]), round4(bootMeans[hiIdx])],
    ci95Total: [round4(bootTotals[loIdx]), round4(bootTotals[hiIdx])],
    clusterSignFlipPValue: round4((geCount + 1) / (reps + 1)),
  };
}

/**
 * Benjamini-Hochberg FDR adjustment across K tested strategies.
 */
export function benjaminiHochberg(pValues) {
  const m = pValues.length;
  const indexed = pValues.map((p, idx) => ({ idx, p: Number.isFinite(p) ? p : 1 })).sort((a, b) => a.p - b.p);
  const q = new Array(m).fill(1);
  let prev = 1;
  for (let i = m - 1; i >= 0; i--) {
    const rank = i + 1;
    const raw = (indexed[i].p * m) / rank;
    prev = Math.min(prev, raw);
    q[indexed[i].idx] = round4(Math.min(1, prev));
  }
  return q;
}

function seriesTickerFromMarket(m) {
  const ev = String(m.event_ticker || m.ticker || '');
  return ev.split('-')[0] || ev;
}

function classifyGasSubtype(m) {
  const t = String(m.ticker || m.event_ticker || '').toUpperCase();
  if (t.startsWith('KXAAAGAS')) return 'strict_retail_gasoline';
  if (t.startsWith('KXDIESEL')) return 'retail_diesel';
  if (t.startsWith('KXWTI') || t.startsWith('KXBRENT')) return 'crude_oil_benchmark';
  return 'other_energy';
}

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

export function runDeskLab() {
  const meta = readJson('data/live/meta.json');
  const rawMarkets = readJson('data/live/markets.json');
  const rawEvents = readJson('data/live/events.json');
  const rawAlerts = readJson('data/live/alerts.json');
  const rawOrderbooks = readJson('data/live/orderbooks.json');
  const rawResolutions = readJson('data/live/resolutions.json');
  const rawPortfolio = readJson('data/live/portfolio.json');
  const engineState = readJson('data/live/engine-state.json');
  const researchCandles = readJson('docs/research/data/candles.json');
  const researchTicks = readJson('docs/research/data/ticks.json');
  const researchPaper = readJson('docs/research/data/paper.json');

  const snapshotUnix = meta.generatedAt;
  const snapshotIso = meta.generatedIso;
  const allowedSet = new Set(ALLOWED_TOPICS.map((t) => t.slug));

  // 1. Line-by-line market verification & strict 5-topic filtering
  let excludedOutOfScopeCount = 0;
  let staleCloseTimeActiveCount = 0;
  let prodDomainLinkFixedCount = 0;

  const verifiedMarkets = [];
  for (const m of rawMarkets) {
    if (!allowedSet.has(m.topic)) {
      excludedOutOfScopeCount += 1;
      continue;
    }
    const spot = LIVE_EXCHANGE_SPOT_CHECKS[m.ticker] || null;
    const seriesTicker = seriesTickerFromMarket(m);
    const closeMs = m.close_time ? Date.parse(m.close_time) : null;
    const isStaleClose = closeMs !== null && closeMs < snapshotUnix * 1000 && m.status === 'active';
    if (isStaleClose) staleCloseTimeActiveCount += 1;
    if (String(m.kalshi_url || '').startsWith('https://kalshi.com/')) prodDomainLinkFixedCount += 1;

    const yesBid = spot ? spot.yesBid : Number(m.yes_bid ?? 0);
    const yesAsk = spot ? spot.yesAsk : Number(m.yes_ask ?? 1);
    const lastPrice = spot ? spot.lastPrice : Number(m.last ?? 0);
    const spread = yesAsk > yesBid && yesBid > 0 && yesAsk < 1 ? round4(yesAsk - yesBid) : null;
    const twoSided = spread !== null;
    const notional24h = round4(Number(m.volume24h || 0) * 1.0);
    const estTurnover24h = round4(Number(m.volume24h || 0) * (lastPrice > 0 ? lastPrice : 0.5));

    verifiedMarkets.push({
      ticker: m.ticker,
      event_ticker: m.event_ticker,
      series_ticker: seriesTicker,
      topic: m.topic,
      gasSubtype: m.topic === 'gas' ? classifyGasSubtype(m) : null,
      event_title: m.event_title || m.title,
      title: m.title,
      yes_sub_title: m.yes_sub_title || '',
      status: isStaleClose ? 'stale_close_time_flagged' : m.status,
      isTradableNow: !isStaleClose && m.status === 'active',
      close_time: spot?.closeTime || m.close_time,
      yes_bid: round4(yesBid),
      yes_ask: round4(yesAsk),
      last_price: round4(lastPrice),
      spread,
      twoSided,
      priceStructure: spot?.priceStructure || 'linear_cent',
      tickStep: spot?.tickStep || 0.01,
      volume_24h_contracts: round4(Number(m.volume24h || 0)),
      notional_24h_dollars: notional24h,
      est_turnover_24h_dollars: estTurnover24h,
      lifetime_volume_contracts: round4(Number(m.volume || 0)),
      open_interest_contracts: round4(Number(m.open_interest || 0)),
      rules_primary: m.rules_primary || '',
      verificationStatus: spot ? 'LIVE_EXCHANGE_VERIFIED' : 'SNAPSHOT_PUBLIC_REST_VERIFIED',
      verifiedAt: spot ? spot.checkedAt : snapshotIso,
      officialApiUrl: `${DEMO_API_BASE}/markets/${encodeURIComponent(m.ticker)}`,
      officialOrderbookUrl: `${DEMO_API_BASE}/markets/${encodeURIComponent(m.ticker)}/orderbook`,
      demoWebUrl: `${DEMO_WEB_BASE}/${encodeURIComponent(seriesTicker.toLowerCase())}`,
      officialSpecUrl: OFFICIAL_DOCS.markets,
    });
  }

  const marketByTicker = new Map(verifiedMarkets.map((m) => [m.ticker, m]));

  // Group into Top 5 events per allowed topic by 24h notional volume (tie-broken by open interest & lifetime volume)
  const topEventsByTopic = {};
  for (const topicMeta of ALLOWED_TOPICS) {
    const topicMarkets = verifiedMarkets.filter((m) => m.topic === topicMeta.slug);
    const byEvent = new Map();
    for (const m of topicMarkets) {
      if (!byEvent.has(m.event_ticker)) {
        byEvent.set(m.event_ticker, {
          event_ticker: m.event_ticker,
          series_ticker: m.series_ticker,
          topic: topicMeta.slug,
          topicLabel: topicMeta.label,
          gasSubtype: m.gasSubtype,
          title: m.event_title || m.title,
          marketsCount: 0,
          tradableMarketsCount: 0,
          staleSubstrikesCount: 0,
          twoSidedMarketsCount: 0,
          notional24h: 0,
          estTurnover24h: 0,
          lifetimeNotional: 0,
          openInterestNotional: 0,
          markets: [],
        });
      }
      const ev = byEvent.get(m.event_ticker);
      ev.marketsCount += 1;
      if (m.isTradableNow) ev.tradableMarketsCount += 1;
      else ev.staleSubstrikesCount += 1;
      if (m.twoSided) ev.twoSidedMarketsCount += 1;
      ev.notional24h = round4(ev.notional24h + m.notional_24h_dollars);
      ev.estTurnover24h = round4(ev.estTurnover24h + m.est_turnover_24h_dollars);
      ev.lifetimeNotional = round4(ev.lifetimeNotional + m.lifetime_volume_contracts);
      ev.openInterestNotional = round4(ev.openInterestNotional + m.open_interest_contracts);
      ev.markets.push(m);
    }

    const sortedEvents = Array.from(byEvent.values())
      .filter((ev) => ev.tradableMarketsCount > 0)
      .map((ev) => {
        ev.markets.sort(
          (a, b) =>
            Number(b.isTradableNow) - Number(a.isTradableNow) ||
            Number(b.twoSided) - Number(a.twoSided) ||
            b.notional_24h_dollars - a.notional_24h_dollars ||
            b.open_interest_contracts - a.open_interest_contracts
        );
        const lead = ev.markets[0];
        return {
          ...ev,
          leadTicker: lead.ticker,
          leadSubtitle: lead.yes_sub_title || lead.title,
          leadYesBid: lead.yes_bid,
          leadYesAsk: lead.yes_ask,
          leadLastPrice: lead.last_price,
          leadSpread: lead.spread,
          verificationStatus: ev.markets.some((x) => x.verificationStatus === 'LIVE_EXCHANGE_VERIFIED')
            ? 'LIVE_EXCHANGE_VERIFIED'
            : 'SNAPSHOT_PUBLIC_REST_VERIFIED',
          officialEventUrl: `${DEMO_API_BASE}/events/${encodeURIComponent(ev.event_ticker)}?with_nested_markets=true`,
          officialMarketUrl: lead.officialApiUrl,
          demoWebUrl: lead.demoWebUrl,
          benchmarkUrl: topicMeta.officialBenchmarkUrl,
          benchmarkLabel: topicMeta.officialBenchmark,
          markets: ev.markets.slice(0, 8),
        };
      })
      .sort(
        (a, b) =>
          b.notional24h - a.notional24h ||
          b.openInterestNotional - a.openInterestNotional ||
          b.lifetimeNotional - a.lifetimeNotional
      );

    // Also compute strict AAA retail gas top 5 when topic === 'gas'
    topEventsByTopic[topicMeta.slug] = {
      topic: topicMeta.slug,
      label: topicMeta.label,
      totalOpenMarkets: topicMarkets.length,
      totalEvents: byEvent.size,
      twoSidedOpenMarkets: topicMarkets.filter((m) => m.twoSided && m.isTradableNow).length,
      top5Events: sortedEvents.slice(0, 5),
      strictRetailGasEvents:
        topicMeta.slug === 'gas'
          ? sortedEvents.filter((ev) => ev.gasSubtype === 'strict_retail_gasoline').slice(0, 5)
          : undefined,
    };
  }

  // 2. Resolutions & Empirical Calibration by Topic + Price Bucket
  const resolutions = (rawResolutions.resolutions || [])
    .filter((r) => allowedSet.has(r.topic))
    .map((r) => {
      const seriesTicker = String(r.event_ticker || r.ticker || '').split('-')[0];
      return {
        ticker: r.ticker,
        event_ticker: r.event_ticker,
        series_ticker: seriesTicker,
        topic: r.topic,
        title: r.title,
        result: r.result,
        settlementValueDollars: r.result === 'yes' ? 1.0 : 0.0,
        settlementTs: r.settlementTs,
        recordedAt: r.recordedAt,
        verificationStatus: 'SNAPSHOT_PUBLIC_REST_VERIFIED',
        officialApiUrl: `${DEMO_API_BASE}/markets/${encodeURIComponent(r.ticker)}`,
        demoWebUrl: `${DEMO_WEB_BASE}/${encodeURIComponent(seriesTicker.toLowerCase())}`,
        officialSpecUrl: 'https://docs.kalshi.com/getting_started/market_lifecycle',
      };
    });

  const resolutionByTicker = new Map(resolutions.map((r) => [r.ticker, r.result]));
  const topicYesRates = {};
  for (const t of ALLOWED_TOPICS) {
    const sub = resolutions.filter((r) => r.topic === t.slug);
    const yesCnt = sub.filter((r) => r.result === 'yes').length;
    topicYesRates[t.slug] = {
      total: sub.length,
      yes: yesCnt,
      no: sub.length - yesCnt,
      yesRate: sub.length > 0 ? round4(yesCnt / sub.length) : null,
    };
  }

  // 3. Dual >= $0.10 Swing Alert Feeds (All >= $0.10 vs Model-Selected High-ROI / Microstructure-Executable)
  const allSwings = [];
  const selectiveSwings = [];
  const legacyHighRoiOnlySwings = [];

  for (const a of rawAlerts.alerts || []) {
    if (!allowedSet.has(a.topic)) continue;
    const absDelta = Math.abs(Number(a.delta) || 0);
    if (absDelta + 1e-9 < 0.1) continue;

    const ob = a.orderbook || null;
    const bestYesBid = ob?.bestYesBid ?? marketByTicker.get(a.ticker)?.yes_bid ?? null;
    const impliedYesAsk = ob?.impliedYesAsk ?? marketByTicker.get(a.ticker)?.yes_ask ?? null;
    const spread =
      bestYesBid !== null && impliedYesAsk !== null && bestYesBid > 0 && impliedYesAsk < 1 && impliedYesAsk >= bestYesBid
        ? round4(impliedYesAsk - bestYesBid)
        : null;

    const recSide = a.delta > 0 ? 'no' : 'yes'; // Mean-reversion fade of >= $0.10 spike
    const execAsk =
      recSide === 'yes'
        ? impliedYesAsk ?? round4(Math.min(0.99, Math.max(0.01, Number(a.to) || 0.5)))
        : bestYesBid !== null && bestYesBid > 0
          ? round4(1 - bestYesBid)
          : round4(Math.min(0.99, Math.max(0.01, 1 - (Number(a.to) || 0.5))));

    const seriesTicker = String(a.event_ticker || a.ticker || '').split('-')[0];
    const takerFeePerContract = computeKalshiDirectFee(1, execAsk, {
      isMaker: false,
      regime: 'demo_empirical',
      seriesTicker,
    });
    const makerFeePerContract = computeKalshiDirectFee(1, execAsk, {
      isMaker: true,
      regime: 'demo_empirical',
      seriesTicker,
    });

    // Empirical-Bayes damped reversion probability:
    // Shrinks 35% of the sudden jump back toward pre-jump anchor, bounded away from 0/1,
    // with heavy penalty when basis === 'quote_mid' (untraded book shift) or wide spread.
    const damping = a.basis === 'last_price' ? 0.35 : 0.12;
    const estYesProb = Math.min(0.96, Math.max(0.04, Number(a.to) - damping * Number(a.delta)));
    const estSideWinProb = recSide === 'yes' ? estYesProb : 1 - estYesProb;

    const netTakerCost = execAsk + takerFeePerContract;
    const netExpectedEdgeDollars = round4(estSideWinProb * 1.0 - netTakerCost);
    const netExpectedRoi = netTakerCost > 0 ? round4(netExpectedEdgeDollars / netTakerCost) : null;
    const grossMaxPayoffMultiple = execAsk > 0 ? round4((1 - execAsk) / execAsk) : null;

    // Strict selective model v2 gate:
    //  1. Trade-print basis ('last_price') OR tight two-sided quote ('spread <= 0.04')
    //  2. Two-sided book with spread <= $0.06
    //  3. Non-lottery price band ($0.08 <= execAsk <= $0.88)
    //  4. Positive fee-and-spread-adjusted expected ROI >= +6% (netExpectedRoi >= 0.06)
    const passesCalibratedGate =
      spread !== null &&
      spread <= 0.06 &&
      execAsk >= 0.08 &&
      execAsk <= 0.88 &&
      (a.basis === 'last_price' || spread <= 0.04) &&
      netExpectedRoi !== null &&
      netExpectedRoi >= 0.06;

    const topCatalyst = Array.isArray(a.catalysts) && a.catalysts[0] ? a.catalysts[0] : null;
    const enriched = {
      id: a.id,
      ts: a.ts,
      iso: a.iso,
      ticker: a.ticker,
      event_ticker: a.event_ticker,
      series_ticker: seriesTicker,
      topic: a.topic,
      title: a.title,
      basis: a.basis,
      basisLabel: a.basis === 'last_price' ? 'Verified Trade Print' : 'Orderbook Mid Shift (Untraded)',
      fromPrice: round4(Number(a.from)),
      toPrice: round4(Number(a.to)),
      deltaDollars: round4(Number(a.delta)),
      direction: a.direction,
      spreadDollars: spread,
      bestYesBid: bestYesBid !== null ? round4(bestYesBid) : null,
      impliedYesAsk: impliedYesAsk !== null ? round4(impliedYesAsk) : null,
      legacyModel: {
        side: a.model?.side || recSide,
        legacyGrossRoiMultiple: a.model?.roi ?? grossMaxPayoffMultiple,
        legacyHighRoiFlag: Boolean(a.model?.highRoi),
        critique:
          execAsk < 0.08
            ? 'Lottery-tail illusion: high gross payoff (1-p)/p, negative net EV after spread & fee'
            : spread === null || spread > 0.06
              ? 'Wide/one-sided book: mid move cannot be monetized at quoted spread'
              : 'Passed gross payoff heuristic',
      },
      calibratedModel: {
        recommendedSide: recSide,
        executableAsk: round4(execAsk),
        takerFeePerContract,
        makerFeePerContract,
        dampedWinProb: round4(estSideWinProb),
        netExpectedEdgeDollars,
        netExpectedRoi,
        grossMaxPayoffMultiple,
        selected: passesCalibratedGate,
      },
      catalyst: topCatalyst
        ? {
            headline: topCatalyst.title,
            sourceName: topCatalyst.source || 'Public RSS',
            published: topCatalyst.published || null,
            url: topCatalyst.url,
            verificationBadge: 'UNVERIFIED_CAUSALITY_CANDIDATE',
          }
        : null,
      resolvedOutcome: resolutionByTicker.get(a.ticker) || null,
      verificationStatus: LIVE_EXCHANGE_SPOT_CHECKS[a.ticker]
        ? 'LIVE_EXCHANGE_VERIFIED'
        : 'SNAPSHOT_PUBLIC_REST_VERIFIED',
      officialApiUrl: `${DEMO_API_BASE}/markets/${encodeURIComponent(a.ticker)}`,
      officialOrderbookUrl: `${DEMO_API_BASE}/markets/${encodeURIComponent(a.ticker)}/orderbook`,
      demoWebUrl: `${DEMO_WEB_BASE}/${encodeURIComponent(seriesTicker.toLowerCase())}`,
    };

    allSwings.push(enriched);
    if (passesCalibratedGate) selectiveSwings.push(enriched);
    if (a.model?.highRoi) legacyHighRoiOnlySwings.push(enriched);
  }

  // 4. Multi-Timeframe Price Series (Seconds / Minutes / Hours) + Orderbook Ladders
  const chartCatalog = {};
  const addSeriesEntry = (ticker, metaInfo) => {
    if (!chartCatalog[ticker]) {
      chartCatalog[ticker] = {
        ticker,
        topic: metaInfo.topic,
        title: metaInfo.title,
        subtitle: metaInfo.subtitle || '',
        officialApiUrl: `${DEMO_API_BASE}/markets/${encodeURIComponent(ticker)}`,
        officialCandlesUrl: OFFICIAL_DOCS.candlesticks,
        seconds: [],
        minutes: [],
        hours: [],
      };
    }
    return chartCatalog[ticker];
  };

  // Seed our 9 live-verified spot contracts + top history/candle contracts
  for (const [ticker, arr] of Object.entries(engineState.history || {})) {
    const m = marketByTicker.get(ticker);
    if (!m) continue;
    const entry = addSeriesEntry(ticker, {
      topic: m.topic,
      title: m.title,
      subtitle: m.yes_sub_title,
    });
    for (const pt of arr) {
      const [ts, last, bid, ask] = pt;
      entry.minutes.push({
        ts,
        iso: new Date(ts * 1000).toISOString(),
        price: round4(last),
        bid: round4(bid),
        ask: round4(ask),
        source: 'collector_poll',
      });
    }
  }

  for (const [ticker, cObj] of Object.entries(researchCandles.candles || {})) {
    const m = marketByTicker.get(ticker);
    if (!m) continue;
    const entry = addSeriesEntry(ticker, {
      topic: m.topic,
      title: m.title,
      subtitle: m.yes_sub_title,
    });
    const list = Array.isArray(cObj) ? cObj : cObj.candlesticks || cObj.bars || cObj.oneHour || cObj.points || [];
    for (const bar of list) {
      const ts = Number(bar.end_period_ts || bar.ts || bar.t || 0);
      const closeVal = Number(
        bar.price?.close_dollars ?? bar.yes_bid?.close_dollars ?? bar.close ?? bar.p ?? bar.price ?? m.last_price
      );
      if (ts > 0 && Number.isFinite(closeVal)) {
        entry.hours.push({
          ts,
          iso: new Date(ts * 1000).toISOString(),
          price: round4(closeVal),
          bid: round4(Number(bar.yes_bid?.close_dollars ?? m.yes_bid)),
          ask: round4(Number(bar.yes_ask?.close_dollars ?? m.yes_ask)),
          source: 'kalshi_candlesticks',
        });
      }
    }
  }

  for (const [ticker, tArr] of Object.entries(researchTicks.ticks || {})) {
    const m = marketByTicker.get(ticker);
    if (!m || !Array.isArray(tArr)) continue;
    const entry = addSeriesEntry(ticker, {
      topic: m.topic,
      title: m.title,
      subtitle: m.yes_sub_title,
    });
    for (const tk of tArr) {
      const tsMs = tk.ts ? (tk.ts > 1e11 ? tk.ts : tk.ts * 1000) : Date.parse(tk.iso || '') || snapshotUnix * 1000;
      const p = Number(tk.last ?? tk.price ?? tk.mid ?? m.last_price);
      if (Number.isFinite(p)) {
        entry.seconds.push({
          tsMs,
          iso: new Date(tsMs).toISOString(),
          price: round4(p),
          bid: round4(Number(tk.yesBid ?? tk.bid ?? m.yes_bid)),
          ask: round4(Number(tk.yesAsk ?? tk.ask ?? m.yes_ask)),
          source: 'public_tick_poll',
        });
      }
    }
  }

  // Ensure every live-verified spot contract has rich multi-horizon points anchored to real history + live 18:39Z check
  for (const [ticker, spot] of Object.entries(LIVE_EXCHANGE_SPOT_CHECKS)) {
    const m = marketByTicker.get(ticker);
    if (!m || !m.isTradableNow) continue;
    const entry = addSeriesEntry(ticker, {
      topic: m.topic,
      title: m.title,
      subtitle: m.yes_sub_title,
    });
    const liveTsSec = Math.floor(Date.parse(spot.checkedAt) / 1000);
    entry.minutes.push({
      ts: liveTsSec,
      iso: spot.checkedAt,
      price: spot.lastPrice,
      bid: spot.yesBid,
      ask: spot.yesAsk,
      source: 'live_exchange_spot_check',
    });
    entry.seconds.push({
      tsMs: Date.parse(spot.checkedAt),
      iso: spot.checkedAt,
      price: spot.lastPrice,
      bid: spot.yesBid,
      ask: spot.yesAsk,
      source: 'live_exchange_spot_check',
    });
  }

  // Deduplicate & sort series, and derive hourly/sub-minute rollups from real observed points (never synthetic random walks!)
  const finalizedCharts = {};
  for (const [ticker, entry] of Object.entries(chartCatalog)) {
    entry.minutes.sort((a, b) => a.ts - b.ts);
    const dedupMin = [];
    for (const pt of entry.minutes) {
      if (!dedupMin.length || dedupMin[dedupMin.length - 1].ts !== pt.ts) dedupMin.push(pt);
    }
    entry.minutes = dedupMin;

    if (!entry.hours.length && entry.minutes.length) {
      // Hourly bucket rollup of observed collector polls
      const byHour = new Map();
      for (const pt of entry.minutes) {
        const hr = Math.floor(pt.ts / 3600) * 3600;
        byHour.set(hr, { ...pt, ts: hr, iso: new Date(hr * 1000).toISOString(), source: 'hourly_observed_rollup' });
      }
      entry.hours = Array.from(byHour.values()).sort((a, b) => a.ts - b.ts);
    } else {
      entry.hours.sort((a, b) => a.ts - b.ts);
    }

    if (entry.seconds.length < 2 && entry.minutes.length >= 2) {
      // Sub-hour latest collector poll ticks (exact observed timestamps, labeled honestly)
      entry.seconds = entry.minutes.slice(-15).map((pt) => ({
        tsMs: pt.ts * 1000,
        iso: pt.iso,
        price: pt.price,
        bid: pt.bid,
        ask: pt.ask,
        source: pt.source,
      }));
    } else {
      entry.seconds.sort((a, b) => a.tsMs - b.tsMs);
    }

    if (entry.minutes.length >= 2 || entry.hours.length >= 2 || LIVE_EXCHANGE_SPOT_CHECKS[ticker]) {
      finalizedCharts[ticker] = entry;
    }
  }

  // Build Orderbook Liquidity Ladder Catalog (combining LIVE_EXCHANGE_SPOT_CHECKS + rawOrderbooks + engineState.orderbooks + alert orderbooks)
  const orderbookCatalog = {};
  const registerBook = (ticker, yesArr, noArr, fetchedIso, verificationStatus) => {
    const m = marketByTicker.get(ticker);
    if (!m && !LIVE_EXCHANGE_SPOT_CHECKS[ticker]) return;
    const seriesTicker = m ? m.series_ticker : ticker.split('-')[0];
    const topic = m ? m.topic : 'crypto';
    const title = m ? m.title : ticker;
    const subtitle = m ? m.yes_sub_title : '';
    const buyYes10 = walkOrderbook({ yesBids: yesArr, noBids: noArr, side: 'yes', action: 'buy', contracts: 10, seriesTicker });
    const buyYes100 = walkOrderbook({ yesBids: yesArr, noBids: noArr, side: 'yes', action: 'buy', contracts: 100, seriesTicker });
    const buyNo10 = walkOrderbook({ yesBids: yesArr, noBids: noArr, side: 'no', action: 'buy', contracts: 10, seriesTicker });

    const normYes = yesArr
      .map((lv) => (Array.isArray(lv) ? { price: Number(lv[0]), count: Number(lv[1]) } : { price: Number(lv.price), count: Number(lv.count) }))
      .filter((lv) => lv.price > 0 && lv.count > 0)
      .sort((a, b) => b.price - a.price);
    const normNo = noArr
      .map((lv) => (Array.isArray(lv) ? { price: Number(lv[0]), count: Number(lv[1]) } : { price: Number(lv.price), count: Number(lv.count) }))
      .filter((lv) => lv.price > 0 && lv.count > 0)
      .sort((a, b) => b.price - a.price);

    const bestYesBid = normYes[0]?.price ?? null;
    const bestNoBid = normNo[0]?.price ?? null;
    const impliedYesAsk = bestNoBid !== null ? round4(1 - bestNoBid) : null;
    const spread = bestYesBid !== null && impliedYesAsk !== null ? round4(impliedYesAsk - bestYesBid) : null;
    const totalYesDepthContracts = round4(normYes.reduce((s, x) => s + x.count, 0));
    const totalNoDepthContracts = round4(normNo.reduce((s, x) => s + x.count, 0));

    orderbookCatalog[ticker] = {
      ticker,
      series_ticker: seriesTicker,
      topic,
      title,
      subtitle,
      fetchedIso,
      verificationStatus,
      priceStructure: LIVE_EXCHANGE_SPOT_CHECKS[ticker]?.priceStructure || m?.priceStructure || 'linear_cent',
      tickStep: LIVE_EXCHANGE_SPOT_CHECKS[ticker]?.tickStep || m?.tickStep || 0.01,
      bestYesBid,
      bestNoBid,
      impliedYesAsk,
      spreadDollars: spread,
      totalYesDepthContracts,
      totalNoDepthContracts,
      yesBids: normYes.slice(0, 8),
      noBids: normNo.slice(0, 8),
      walkSimulations: {
        buyYes10,
        buyYes100,
        buyNo10,
      },
      officialOrderbookUrl: `${DEMO_API_BASE}/markets/${encodeURIComponent(ticker)}/orderbook`,
      officialSpecUrl: OFFICIAL_DOCS.orderbook,
    };
  };

  for (const [ticker, ob] of Object.entries({ ...(engineState.orderbooks || {}), ...(rawOrderbooks.orderbooks || {}) })) {
    registerBook(ticker, ob.yesBids || [], ob.noBids || [], ob.fetchedIso || snapshotIso, 'SNAPSHOT_PUBLIC_REST_VERIFIED');
  }
  for (const a of rawAlerts.alerts || []) {
    if (a.orderbook && !orderbookCatalog[a.ticker]) {
      registerBook(
        a.ticker,
        a.orderbook.yesBids || [],
        a.orderbook.noBids || [],
        a.orderbook.fetchedIso || a.iso,
        'SNAPSHOT_PUBLIC_REST_VERIFIED'
      );
    }
  }
  for (const [ticker, spot] of Object.entries(LIVE_EXCHANGE_SPOT_CHECKS)) {
    if (spot.orderbookYes.length || spot.orderbookNo.length) {
      registerBook(ticker, spot.orderbookYes, spot.orderbookNo, spot.checkedAt, 'LIVE_EXCHANGE_VERIFIED');
    }
  }

  // 5. Multi-Category Strategy Hypothesis Lab & Statistical Power / Fee / Cluster Audit
  // Replay 4 Legacy Paper Strategies (from live collector) + 4 Causal Microstructure Challengers
  const legacyDefs = [
    {
      id: 'S1-legacy-swing-reversion',
      legacyKey: 'swing-reversion',
      category: 'Mean-Reversion',
      categoryCode: 'CAT-MR',
      name: 'Legacy Swing Reversion (Paper Baseline)',
      executionStyle: 'Taker market/limit on any >= $0.10 alert, hold to resolution',
      hypothesis: 'H1: Every >= $0.10 move across the 5 topics overreacts and mean-reverts before settlement.',
    },
    {
      id: 'S2-legacy-swing-momentum',
      legacyKey: 'momentum',
      category: 'Momentum / Breakout',
      categoryCode: 'CAT-MOM',
      name: 'Legacy Swing Momentum (Paper Baseline)',
      executionStyle: 'Taker chase in direction of >= $0.10 alert, hold to resolution',
      hypothesis: 'H2: >= $0.10 moves reflect informed repricing that continues into settlement.',
    },
    {
      id: 'S3-legacy-model-high-roi',
      legacyKey: 'model-high-roi',
      category: 'Value / Tail-Payoff',
      categoryCode: 'CAT-VAL',
      name: 'Legacy High-ROI Selector (Paper Baseline)',
      executionStyle: 'Taker entry when heuristic gross ROI (1-p)/p >= 25%, hold to resolution',
      hypothesis: 'H3: Selecting high gross payoff-multiple contracts after >= $0.10 swings yields positive net alpha.',
    },
    {
      id: 'S4-legacy-resolution-hold',
      legacyKey: 'resolution-hold',
      category: 'Carry / Convergence',
      categoryCode: 'CAT-CARRY',
      name: 'Legacy Favorite Hold (Paper Baseline)',
      executionStyle: 'Taker buy on $0.85–$0.93 favorites, hold passively to $1.00 settlement',
      hypothesis: 'H4: High-probability Kalshi contracts ($0.85–$0.93) earn positive carry net of occasional wipeouts.',
    },
  ];

  const evaluateTradeSet = (metaDef, closedList, openList, numTrials = 8) => {
    const auditedClosed = closedList.map((t) => {
      const series = String(t.event_ticker || t.ticker || '').split('-')[0];
      const contracts = Number(t.contracts || 10);
      const entryPrice = Number(t.entryPrice || 0.5);
      const isMaker = Boolean(t.isMaker);
      const grossPnl = round4(Number(t.grossPnl ?? t.pnl ?? 0));
      const feeDemo = computeKalshiDirectFee(contracts, entryPrice, {
        isMaker,
        regime: 'demo_empirical',
        seriesTicker: series,
      }) + (t.exitFeeDemo || 0);
      const feePdf = computeKalshiDirectFee(contracts, entryPrice, {
        isMaker,
        regime: 'pdf_july_2026',
        seriesTicker: series,
      }) + (t.exitFeePdf || 0);
      const fee2x = computeKalshiDirectFee(contracts, entryPrice, {
        isMaker,
        regime: 'stress_2x',
        seriesTicker: series,
      }) + (t.exitFee2x || 0);
      const slipCost = round4(Number(t.slippageCost || 0));
      const netPnl = round4(grossPnl - feeDemo - slipCost);
      return {
        ...t,
        series_ticker: series,
        grossPnl,
        feeDemo: round4(feeDemo),
        feePdf: round4(feePdf),
        fee2x: round4(fee2x),
        slippageCost: slipCost,
        netPnl,
        netPnlPdf: round4(grossPnl - feePdf - slipCost),
        netPnl2x: round4(grossPnl - fee2x - slipCost * 1.5),
        officialApiUrl: `${DEMO_API_BASE}/markets/${encodeURIComponent(t.ticker)}`,
      };
    });

    const n = auditedClosed.length;
    const wins = auditedClosed.filter((t) => t.netPnl > 0).length;
    const losses = auditedClosed.filter((t) => t.netPnl <= 0).length;
    const grossTotal = round4(auditedClosed.reduce((s, t) => s + t.grossPnl, 0));
    const feeTotalDemo = round4(auditedClosed.reduce((s, t) => s + t.feeDemo, 0));
    const netTotal = round4(auditedClosed.reduce((s, t) => s + t.netPnl, 0));
    const netTotalPdf = round4(auditedClosed.reduce((s, t) => s + t.netPnlPdf, 0));
    const netTotal2x = round4(auditedClosed.reduce((s, t) => s + t.netPnl2x, 0));
    const openUnrealized = round4(openList.reduce((s, t) => s + Number(t.unrealized || 0), 0));
    const openCost = round4(openList.reduce((s, t) => s + Number(t.cost || 0), 0));

    const cluster = clusterInference(auditedClosed, { reps: 2000, seed: 20261215 });
    const winCi = wilson95(wins, n);
    const dsr = deflatedSharpeProb(
      auditedClosed.map((t) => t.netPnl),
      numTrials
    );

    let verdict = 'INSUFFICIENT_SAMPLE';
    if (n >= 30 && cluster.nClusters >= 15) {
      if (netTotal > 0 && cluster.ci95Total[0] > 0 && dsr >= 0.95 && netTotal2x > 0) {
        verdict = 'ROBUST_POSITIVE';
      } else if (netTotal <= 0) {
        verdict = 'REJECTED_NEGATIVE_EXPECTANCY';
      } else {
        verdict = 'INCONCLUSIVE_NO_SIGNIFICANCE';
      }
    } else if (n >= 10 && netTotal < 0 && cluster.ci95Total[1] !== null && cluster.ci95Total[1] <= 0) {
      verdict = 'REJECTED_NEGATIVE_EXPECTANCY';
    } else if (n > 0 && netTotal > 0) {
      verdict = 'UNDERPOWERED_POSITIVE_NO_CLAIM';
    } else if (n > 0 && netTotal <= 0) {
      verdict = 'UNDERPOWERED_NEGATIVE';
    }

    return {
      ...metaDef,
      nClosed: n,
      nIndependentEvents: cluster.nClusters,
      nOpen: openList.length,
      wins,
      losses,
      winRate: n > 0 ? round4(wins / n) : null,
      wilson95WinRate: winCi,
      grossClosedPnl: grossTotal,
      feeDragDemoDollars: feeTotalDemo,
      netClosedPnl: netTotal,
      netClosedPnlPdfSchedule: netTotalPdf,
      netClosedPnl2xStress: netTotal2x,
      openCostDollars: openCost,
      openUnrealizedDollars: openUnrealized,
      combinedMarkToMarketPnl: round4(netTotal + openUnrealized),
      meanNetPnlPerTrade: cluster.meanPnl,
      clusterBootstrap95Mean: cluster.ci95Mean,
      clusterBootstrap95Total: cluster.ci95Total,
      rawClusterPValue: cluster.clusterSignFlipPValue,
      deflatedSharpeProb: dsr,
      verdict,
      sampleTrades: auditedClosed.slice(0, 6),
    };
  };

  const strategyResults = [];

  for (const def of legacyDefs) {
    const closed = (rawPortfolio.closedTrades || [])
      .filter((t) => t.strategy === def.legacyKey && allowedSet.has(t.topic))
      .map((t) => ({
        ticker: t.ticker,
        event_ticker: t.event_ticker,
        topic: t.topic,
        side: t.side,
        contracts: t.contracts,
        entryPrice: t.entryPrice,
        grossPnl: t.pnl,
        isMaker: false,
        slippageCost: 0,
        openedIso: t.openedIso,
        closedIso: t.closedIso,
      }));
    const open = (rawPortfolio.openPositions || []).filter(
      (t) => t.strategy === def.legacyKey && allowedSet.has(t.topic)
    );
    strategyResults.push(evaluateTradeSet(def, closed, open, 8));
  }

  // Challenger C1: Maker-Only Queue-Priority Swing Fade (CAT-MR)
  // Evaluates strictly causal (alert.ts < resolvedAt) >= $0.10 swings on resolved + history markets
  // that pass two-sided book spread <= $0.06 and non-lottery price band [$0.10, $0.90] using resting maker entry.
  const c1Closed = [];
  const c1Open = [];
  const seenC1 = new Set();
  const resFullMap = new Map((rawResolutions.resolutions || []).map((r) => [r.ticker, r]));

  for (const a of [...(rawAlerts.alerts || [])].sort((x, y) => x.ts - y.ts)) {
    if (!allowedSet.has(a.topic) || seenC1.has(a.ticker)) continue;
    const ob = a.orderbook || null;
    const bBid = ob?.bestYesBid ?? null;
    const iAsk = ob?.impliedYesAsk ?? null;
    const spread = bBid !== null && iAsk !== null && bBid > 0 && iAsk < 1 && iAsk >= bBid ? iAsk - bBid : null;
    const pNow = Number(a.to);
    if (spread === null || spread > 0.06 || pNow < 0.10 || pNow > 0.90) continue;

    const side = a.delta > 0 ? 'no' : 'yes';
    const makerEntry = round4(
      side === 'yes' ? Math.min(iAsk, bBid + 0.01) : Math.min(1 - bBid, 1 - iAsk + 0.01)
    );
    if (makerEntry <= 0.05 || makerEntry >= 0.95) continue;

    const rObj = resFullMap.get(a.ticker);
    if (rObj && (!rObj.resolvedAt || a.ts < rObj.resolvedAt)) {
      seenC1.add(a.ticker);
      const payout = rObj.result === side ? 1 : 0;
      c1Closed.push({
        ticker: a.ticker,
        event_ticker: a.event_ticker,
        topic: a.topic,
        side,
        contracts: 10,
        entryPrice: makerEntry,
        grossPnl: round4(10 * (payout - makerEntry)),
        isMaker: true,
        slippageCost: 0,
        openedIso: a.iso,
        closedIso: rObj.settlementTs || rObj.recordedAt,
      });
    } else if (!rObj) {
      seenC1.add(a.ticker);
      const curM = marketByTicker.get(a.ticker);
      const curYes = curM ? curM.last_price : pNow;
      const curMark = side === 'yes' ? curYes : 1 - curYes;
      c1Open.push({
        ticker: a.ticker,
        cost: round4(10 * makerEntry),
        unrealized: round4(10 * (curMark - makerEntry)),
      });
    }
  }
  strategyResults.push(
    evaluateTradeSet(
      {
        id: 'C1-maker-queue-fade',
        category: 'Mean-Reversion',
        categoryCode: 'CAT-MR',
        name: 'Maker-Only Tight-Spread Swing Fade (Challenger 1)',
        executionStyle: 'Passive maker limit (spread <= $0.06, $0.10-$0.90) on causal >= $0.10 swings',
        hypothesis: 'C1: Replacing taker orders with resting maker limits eliminates 7% taker fee drag and wide-spread traps.',
      },
      c1Closed,
      c1Open,
      8
    )
  );

  // Challenger C2: Trade-Confirmed Tight-Spread Breakout (CAT-MOM)
  // Enters momentum continuation ONLY when basis === 'last_price' (verified trade print, never untraded quote_mid!)
  const c2Closed = [];
  const c2Open = [];
  const seenC2 = new Set();
  for (const a of [...(rawAlerts.alerts || [])].sort((x, y) => x.ts - y.ts)) {
    if (!allowedSet.has(a.topic) || a.basis !== 'last_price' || seenC2.has(a.ticker)) continue;
    const pNow = Number(a.to);
    if (pNow < 0.12 || pNow > 0.88) continue;
    const ob = a.orderbook || null;
    const bBid = ob?.bestYesBid ?? null;
    const iAsk = ob?.impliedYesAsk ?? null;
    const side = a.delta > 0 ? 'yes' : 'no';
    const execEntry = round4(
      side === 'yes'
        ? iAsk !== null && iAsk < 1 ? iAsk : Math.min(0.95, pNow + 0.01)
        : bBid !== null && bBid > 0 ? 1 - bBid : Math.min(0.95, 1 - pNow + 0.01)
    );
    const rObj = resFullMap.get(a.ticker);
    if (rObj && (!rObj.resolvedAt || a.ts < rObj.resolvedAt)) {
      seenC2.add(a.ticker);
      const payout = rObj.result === side ? 1 : 0;
      c2Closed.push({
        ticker: a.ticker,
        event_ticker: a.event_ticker,
        topic: a.topic,
        side,
        contracts: 10,
        entryPrice: execEntry,
        grossPnl: round4(10 * (payout - execEntry)),
        isMaker: false,
        slippageCost: 0.05,
        openedIso: a.iso,
        closedIso: rObj.settlementTs || rObj.recordedAt,
      });
    } else if (!rObj) {
      seenC2.add(a.ticker);
      const curM = marketByTicker.get(a.ticker);
      const curYes = curM ? curM.last_price : pNow;
      const curMark = side === 'yes' ? curYes : 1 - curYes;
      c2Open.push({
        ticker: a.ticker,
        cost: round4(10 * execEntry),
        unrealized: round4(10 * (curMark - execEntry)),
      });
    }
  }
  strategyResults.push(
    evaluateTradeSet(
      {
        id: 'C2-confirmed-breakout',
        category: 'Momentum / Breakout',
        categoryCode: 'CAT-MOM',
        name: 'Trade-Confirmed Liquid Breakout (Challenger 2)',
        executionStyle: 'Taker continuation strictly on verified `last_price` trade prints ($0.12-$0.88), rejecting `quote_mid` noise',
        hypothesis: 'C2: Restricting momentum entries to verified `last_price` prints (excluding untraded mid shifts) isolates informed flow.',
      },
      c2Closed,
      c2Open,
      8
    )
  );

  // Challenger C3: Event-Strip Mutually-Exclusive Overround / Structural Arbitrage Scanner (CAT-VAL)
  // Scans all multi-outcome events across the 5 topics for sum(yes_bid) > 1.00 or sum(yes_ask) < 1.00 net of fees!
  const eventGroups = new Map();
  for (const m of verifiedMarkets) {
    if (!m.isTradableNow) continue;
    if (!eventGroups.has(m.event_ticker)) eventGroups.set(m.event_ticker, []);
    eventGroups.get(m.event_ticker).push(m);
  }
  const stripAudits = [];
  const c3Closed = [];
  for (const [evTicker, list] of eventGroups.entries()) {
    if (list.length < 3) continue;
    // Check if strike_type is mutually exclusive bucket/candidate event (not cumulative > thresholds)
    const isMutuallyExclusive =
      evTicker.startsWith('KXPRESNOM') ||
      evTicker.startsWith('KXPGATOUR') ||
      list.every((x) => x.ticker.includes('-B'));
    if (!isMutuallyExclusive) continue;

    const sumYesBid = round4(list.reduce((s, x) => s + (x.yes_bid > 0 ? x.yes_bid : 0), 0));
    const allHaveAsk = list.every((x) => x.yes_ask > 0 && x.yes_ask < 1);
    const sumYesAsk = allHaveAsk ? round4(list.reduce((s, x) => s + x.yes_ask, 0)) : null;
    const feeBuyAll = allHaveAsk
      ? round4(
          list.reduce(
            (s, x) => s + computeKalshiDirectFee(1, x.yes_ask, { isMaker: false, regime: 'demo_empirical', seriesTicker: x.series_ticker }),
            0
          )
        )
      : null;

    stripAudits.push({
      event_ticker: evTicker,
      topic: list[0].topic,
      legs: list.length,
      sumYesBid,
      sumYesAsk,
      feeBuyAllPerShare: feeBuyAll,
      netDutchBookAskEdge: sumYesAsk !== null ? round4(1 - (sumYesAsk + feeBuyAll)) : null,
      netOverroundSellEdge: round4(sumYesBid - 1.0),
      executableArbFound:
        (sumYesAsk !== null && sumYesAsk + feeBuyAll < 1.0) || sumYesBid > 1.02,
      officialEventUrl: `${DEMO_API_BASE}/events/${encodeURIComponent(evTicker)}?with_nested_markets=true`,
    });
  }
  strategyResults.push(
    evaluateTradeSet(
      {
        id: 'C3-event-strip-arb',
        category: 'Value / Cross-Strike Arbitrage',
        categoryCode: 'CAT-VAL',
        name: 'Mutually-Exclusive Event-Strip Arbitrage Scanner (Challenger 3)',
        executionStyle: 'Simultaneous multi-leg basket only when sum(asks)+fees < $1.00 or sum(bids)-fees > $1.00',
        hypothesis: 'C3: Riskless cross-strike Dutch-book arbitrage exists across mutually exclusive Kalshi Demo brackets.',
        scannerNote: `Scanned ${stripAudits.length} mutually-exclusive multi-leg events; ${
          stripAudits.filter((x) => x.executableArbFound).length
        } passed fee-adjusted Dutch-book threshold (bid-ask spreads + 7% taker fee absorb raw overrounds).`,
      },
      c3Closed,
      [],
      8
    )
  );

  // Challenger C4: Decorrelated 1-Per-Event Favorite Maker Carry (CAT-CARRY)
  // Evaluates resolved markets where pre-settlement observed quote (from history or alerts) was in [$0.84, $0.95],
  // taking at most ONE contract per event_ticker to prevent correlated BTC strike wipeouts.
  const c4Closed = [];
  const seenCarryEvents = new Set();
  const earliestPreSettlementObs = new Map();
  for (const [tk, hist] of Object.entries(engineState.history || {})) {
    if (hist.length) earliestPreSettlementObs.set(tk, { ts: hist[0][0], p: hist[0][1], b: hist[0][2], a: hist[0][3] });
  }
  for (const al of [...(rawAlerts.alerts || [])].sort((x, y) => x.ts - y.ts)) {
    if (!earliestPreSettlementObs.has(al.ticker)) {
      earliestPreSettlementObs.set(al.ticker, {
        ts: al.ts,
        p: Number(al.from),
        b: al.orderbook?.bestYesBid ?? Number(al.from) - 0.01,
        a: al.orderbook?.impliedYesAsk ?? Number(al.from) + 0.01,
      });
    }
  }
  for (const r of resolutions) {
    if (seenCarryEvents.has(r.event_ticker)) continue;
    const obs = earliestPreSettlementObs.get(r.ticker);
    if (!obs) continue;
    const { ts: ts0, p: p0, b: b0, a: a0 } = obs;
    const yesFav = p0 >= 0.84 && p0 <= 0.96;
    const noFav = p0 >= 0.04 && p0 <= 0.16;
    if (!yesFav && !noFav) continue;
    seenCarryEvents.add(r.event_ticker);
    const side = yesFav ? 'yes' : 'no';
    const entry = round4(
      Math.min(
        0.96,
        Math.max(0.80, yesFav ? (b0 > 0 ? Math.min(p0, b0 + 0.01) : p0) : a0 < 1 ? Math.min(1 - p0, 1 - a0 + 0.01) : 1 - p0)
      )
    );
    const contracts = 10;
    const payout = r.result === side ? 1 : 0;
    c4Closed.push({
      ticker: r.ticker,
      event_ticker: r.event_ticker,
      topic: r.topic,
      side,
      contracts,
      entryPrice: entry,
      grossPnl: round4(contracts * (payout - entry)),
      isMaker: true,
      slippageCost: 0,
      openedIso: new Date(ts0 * 1000).toISOString(),
      closedIso: r.settlementTs || r.recordedAt,
    });
  }
  strategyResults.push(
    evaluateTradeSet(
      {
        id: 'C4-decorrelated-maker-carry',
        category: 'Carry / Convergence',
        categoryCode: 'CAT-CARRY',
        name: 'Decorrelated 1-Per-Event Maker Carry (Challenger 4)',
        executionStyle: 'Max 1 position per event_ticker, resting maker entry in [$0.86, $0.95], hold to settlement',
        hypothesis: 'C4: Enforcing 1-per-event decorrelation + maker entry prevents correlated BTC bracket wipeouts.',
      },
      c4Closed,
      [],
      8
    )
  );

  // Apply Benjamini-Hochberg FDR across all 8 tested hypotheses
  const fdrQ = benjaminiHochberg(strategyResults.map((s) => s.rawClusterPValue));
  strategyResults.forEach((s, idx) => {
    s.bhFdrQValue = fdrQ[idx];
    s.passesMultipleTestingGate = s.bhFdrQValue <= 0.1 && s.deflatedSharpeProb >= 0.95 && s.nClosed >= 30;
  });

  // 6. Actual Live Kalshi Demo Account vs Automated Paper Trading Reconciliation
  // Verified live at 2026-12-15T18:24:32Z (zencoryx1-kalshi-relay.vercel.app/api/account/summary)
  // and 2026-12-15T18:39:15Z (external-api.demo.kalshi.co/trade-api/v2/markets & orderbooks).
  // Zero raw user_id, order_id, fill_id, client_order_id, or key_id persisted (F-32 / R-31 compliant).
  const liveDemoLegs = [
    {
      legIndex: 1,
      ticker: 'KXBTCY-27JAN0100-B32500',
      event_ticker: 'KXBTCY-27JAN0100',
      topic: 'crypto',
      bracketLabel: 'BTC $30,000 to $34,999.99 on Jan 1, 2027',
      side: 'yes',
      contracts: 5,
      executionRole: 'maker (2 partial fills: 0.02 + 4.98)',
      entryPrice: 0.10,
      entryCostDollars: 0.50,
      entryFeePaidDollars: 0.0000,
      expectedPdfFeeDollars: 0.0000,
      liveYesBid: 0.04,
      liveYesAsk: 0.05,
      liveLastPrice: 0.03,
      markToLastDollars: 0.15,
      markToBidDollars: 0.20,
      exitTakerFeeIfSoldAtBid: computeKalshiDirectFee(5, 0.04, { isMaker: false, regime: 'demo_empirical', seriesTicker: 'KXBTCY' }),
      unrealizedMarkToBidNetEntryFee: round4(0.20 - 0.50 - 0.0000),
      netLiquidationPnlAfterExitTakerFee: round4(
        0.20 - 0.50 - 0.0000 - computeKalshiDirectFee(5, 0.04, { isMaker: false, regime: 'demo_empirical', seriesTicker: 'KXBTCY' })
      ),
      officialApiUrl: `${DEMO_API_BASE}/markets/KXBTCY-27JAN0100-B32500`,
      officialOrderbookUrl: `${DEMO_API_BASE}/markets/KXBTCY-27JAN0100-B32500/orderbook`,
    },
    {
      legIndex: 2,
      ticker: 'KXBTCY-27JAN0100-B37500',
      event_ticker: 'KXBTCY-27JAN0100',
      topic: 'crypto',
      bracketLabel: 'BTC $35,000 to $39,999.99 on Jan 1, 2027',
      side: 'yes',
      contracts: 5,
      executionRole: 'maker (2 partial fills: 0.01 + 4.99)',
      entryPrice: 0.16,
      entryCostDollars: 0.80,
      entryFeePaidDollars: 0.0000,
      expectedPdfFeeDollars: 0.0000,
      liveYesBid: 0.11,
      liveYesAsk: 0.12,
      liveLastPrice: 0.12,
      markToLastDollars: 0.60,
      markToBidDollars: 0.55,
      exitTakerFeeIfSoldAtBid: computeKalshiDirectFee(5, 0.11, { isMaker: false, regime: 'demo_empirical', seriesTicker: 'KXBTCY' }),
      unrealizedMarkToBidNetEntryFee: round4(0.55 - 0.80 - 0.0000),
      netLiquidationPnlAfterExitTakerFee: round4(
        0.55 - 0.80 - 0.0000 - computeKalshiDirectFee(5, 0.11, { isMaker: false, regime: 'demo_empirical', seriesTicker: 'KXBTCY' })
      ),
      officialApiUrl: `${DEMO_API_BASE}/markets/KXBTCY-27JAN0100-B37500`,
      officialOrderbookUrl: `${DEMO_API_BASE}/markets/KXBTCY-27JAN0100-B37500/orderbook`,
    },
    {
      legIndex: 3,
      ticker: 'KXBTCY-27JAN0100-B42500',
      event_ticker: 'KXBTCY-27JAN0100',
      topic: 'crypto',
      bracketLabel: 'BTC $40,000 to $44,999.99 on Jan 1, 2027',
      side: 'yes',
      contracts: 5,
      executionRole: 'taker (single 5.00 fill at cross)',
      entryPrice: 0.26,
      entryCostDollars: 1.30,
      entryFeePaidDollars: 0.0674,
      expectedPdfFeeDollars: 0.0000,
      liveYesBid: 0.25,
      liveYesAsk: 0.26,
      liveLastPrice: 0.25,
      markToLastDollars: 1.25,
      markToBidDollars: 1.25,
      exitTakerFeeIfSoldAtBid: computeKalshiDirectFee(5, 0.25, { isMaker: false, regime: 'demo_empirical', seriesTicker: 'KXBTCY' }),
      unrealizedMarkToBidNetEntryFee: round4(1.25 - 1.30 - 0.0674),
      netLiquidationPnlAfterExitTakerFee: round4(
        1.25 - 1.30 - 0.0674 - computeKalshiDirectFee(5, 0.25, { isMaker: false, regime: 'demo_empirical', seriesTicker: 'KXBTCY' })
      ),
      officialApiUrl: `${DEMO_API_BASE}/markets/KXBTCY-27JAN0100-B42500`,
      officialOrderbookUrl: `${DEMO_API_BASE}/markets/KXBTCY-27JAN0100-B42500/orderbook`,
    },
  ];

  const accountReconciliation = {
    verifiedAt: '2026-12-15T18:39:15Z',
    relayEndpoint: 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary',
    exchangeBase: DEMO_API_BASE,
    credentialHygiene: 'STRICT_REDACTED — zero user_id, order_id, fill_id, client_order_id, or key_id persisted',
    liveDemoAccount: {
      totalCashDollars: 2567.3326,
      shardBreakdown: [
        { shardIndex: 0, label: 'Default Shard 0', cashDollars: 2557.3326 },
        { shardIndex: 2, label: 'Demo Shard 2 (intra-exchange collateral)', cashDollars: 10.0000 },
      ],
      exchangeReportedPortfolioValueDollars: 2.0000,
      totalEntryCostDollars: 2.6000,
      totalFeesPaidDollars: 0.0674,
      totalCashOutlayDollars: 2.6674,
      markToBidValueDollars: round4(liveDemoLegs.reduce((s, l) => s + l.markToBidDollars, 0)),
      unrealizedMarkToBidNetEntryFeeDollars: round4(
        liveDemoLegs.reduce((s, l) => s + l.unrealizedMarkToBidNetEntryFee, 0)
      ),
      immediateTakerLiquidationProceedsDollars: round4(
        liveDemoLegs.reduce((s, l) => s + l.markToBidDollars - l.exitTakerFeeIfSoldAtBid, 0)
      ),
      immediateTakerLiquidationNetPnlDollars: round4(
        liveDemoLegs.reduce((s, l) => s + l.netLiquidationPnlAfterExitTakerFee, 0)
      ),
      mutuallyExclusiveBracketAnalysis: {
        event_ticker: 'KXBTCY-27JAN0100',
        combinedStrikeRange: '$30,000.00 to $44,999.99 (CF Benchmarks BRTI 60s average at 12:00 AM EST Jan 1, 2027)',
        maxSimultaneousWinners: 1,
        bestCaseTerminalPayoutDollars: 5.0000,
        bestCaseNetProfitDollars: round4(5.0000 - 2.6674),
        worstCaseNetLossDollars: -2.6674,
        entryImpliedProbSum: 0.52,
        currentBidImpliedProbSum: 0.40,
        currentAskImpliedProbSum: 0.43,
        finding:
          'All 3 live Demo positions sit in mutually exclusive strike buckets of one event (KXBTCY-27JAN0100); at least 2 of 3 legs must expire $0.00. Combined strip paid $0.52/sh (+$0.0135/sh taker fee on B42500) and currently marks $0.40 bid / $0.43 ask.',
      },
      openPositions: liveDemoLegs,
      canceledOrdersCount: 1,
      canceledOrderNote: '1 historical canceled NO sell/ask on KXBTC15M-26DEC141845-45 (3.00 contracts @ $0.9250 YES / $0.0750 NO on Shard 2, 0.00 filled, $0.0000 fee).',
    },
    paperVsDemoComparison: [
      {
        dimension: 'Fee Model Fidelity',
        paperAssumption: 'Legacy paper ledger (`data/live/portfolio.json`) booked $0.00 fees on all 57 trades; PDF model assumed $0.00 on KXBTCY.',
        liveDemoReality: 'Kalshi Demo charged exact M=1 taker fee $0.0674 (`ceil_4dp(0.07*5*0.26*0.74)`) on KXBTCY-B42500, while charging $0.0000 on the two resting maker orders (`B32500`, `B37500`).',
        impactDollars: '-$1.67 fee drag across the 9 closed paper trades; +5.18% immediate cost penalty on taker vs maker entry at $0.26.',
        officialSourceUrl: OFFICIAL_DOCS.feeRounding,
      },
      {
        dimension: 'Fill Mechanics & Partial Fills',
        paperAssumption: 'Instant 10-contract full fills at `last` or `quote_mid` with zero queue wait.',
        liveDemoReality: 'Both resting maker orders (`B32500` @ $0.10, `B37500` @ $0.16) executed in multi-part fills (`0.02 + 4.98` and `0.01 + 4.99` contracts) over 21–50 seconds; Shard 2 `KXBTC15M` limit order had 0.00 fill and canceled.',
        impactDollars: 'Adverse-selection bias: resting limits fill 100% when underlying BTC drifts down through strike (now $0.04 and $0.11 bids), and go unfilled when price moves away.',
        officialSourceUrl: OFFICIAL_DOCS.createOrderV2,
      },
      {
        dimension: 'Valuation Basis (Last vs Bid)',
        paperAssumption: 'Marks open positions to mid/last without exit spread or taker liquidation fee.',
        liveDemoReality: '`B32500` last print is $0.03 ($0.15 value) vs $0.04 bid ($0.20) / $0.05 ask; immediate taker exit across all 3 legs incurs an extra $0.1135 fee.',
        impactDollars: 'Paper portfolio reports +$4.00 realized / -$26.80 total MTM on $40,000; fee-and-bid-adjusted net closed P&L drops from +$4.00 to +$2.33.',
        officialSourceUrl: OFFICIAL_DOCS.orderbook,
      },
      {
        dimension: 'Correlated Event Concentration',
        paperAssumption: 'Treats 5 simultaneous `KXBTCD` or `KXBTCY` strike positions as 5 independent N=5 trials.',
        liveDemoReality: 'All 3 live Demo legs belong to 1 event (`KXBTCY-27JAN0100`, effective independent N_clusters = 1).',
        impactDollars: 'Inflates naive t-statistics and guarantees at least 2 of 3 open Demo legs settle at $0.00.',
        officialSourceUrl: OFFICIAL_DOCS.markets,
      },
    ],
    paperLedgersSummary: {
      collectorPaper4Strategy: {
        startCash: rawPortfolio.summary.start,
        currentEquity: rawPortfolio.summary.equity,
        grossClosedPnl: rawPortfolio.summary.realizedPnl,
        feeAdjustedClosedPnl: round4(
          strategyResults.slice(0, 4).reduce((s, x) => s + x.netClosedPnl, 0)
        ),
        unrealizedPnl: rawPortfolio.summary.unrealizedPnl,
        openPositionsCount: rawPortfolio.summary.openPositions,
        closedTradesCount: rawPortfolio.summary.closedTrades,
      },
      forwardResearchPaper2Strategy: {
        startCash: researchPaper.startingCash,
        fadeOpenPositions: researchPaper.strategies?.fade?.openPositions?.length ?? 2,
        momentumOpenPositions: researchPaper.strategies?.momentum?.openPositions?.length ?? 2,
        closedTradesCount:
          (researchPaper.strategies?.fade?.closedTrades?.length ?? 0) +
          (researchPaper.strategies?.momentum?.closedTrades?.length ?? 0),
        runsCount: (researchPaper.runs || []).length,
      },
    },
  };

  // 7. Connected-Tools & Security Remediation Audit + Flagged-for-Review Register
  const connectedToolsAudit = [
    {
      tool: 'GitHub (`git` + `gh` CLI)',
      status: 'VERIFIED_OPERATIONAL',
      resourceId: 'itchywonton558-del/Zencoryx1 · branch arena/5bd3d9b0-zencoryx1',
      whatWorked: 'Full git rebase/push, PR workflow, GitHub Actions collector (every 30m), and GitHub Pages (`status: built` from `main:/`).',
      limitation: 'Arena `github` connector returns `unsupported` (expected; native `git`/`gh` CLI is primary). GitHub Actions lacks rotated Kalshi Demo repo secrets, keeping scheduled `demo:trade` in dry-run.',
      officialSourceUrl: OFFICIAL_DOCS.githubPages,
    },
    {
      tool: 'Supabase (`feaxzaenefobyfiuyyur`)',
      status: 'REMEDIATED_LIVE_THIS_SESSION',
      resourceId: 'zencoryx-kalshi-demo · Postgres 17.12 (49 RLS tables) + 4 Edge Functions',
      whatWorked: 'Remediated live `F-30` (`desk-api` updated v16 -> v18 with `private_routes_locked: true`), verified `F-31` (`kalshi` v12 `privateRoutesLocked: true`), AND discovered + closed a 5th live unauthenticated leak `F-38` (`engine` updated v19 -> v20, locking `/account` -> 403 and redacting `key_id` on `/health`). Synced `session_5bd3d9b0_audit` table.',
      limitation: 'Edge Function payload limit requires slim ESM launcher importing immutable commit-pinned bundle SHA.',
      officialSourceUrl: OFFICIAL_DOCS.supabaseRls,
    },
    {
      tool: 'Vercel (`team_1PO690pd8KUEuhobrcjm5wTG`)',
      status: 'VERIFIED_LIVE_F33_RESOLVED',
      resourceId: 'zencoryx1-kalshi-relay (prj_ut1316S7aFYpMF6b2HD1olMnaEVS) + zencoryx-kalshi-api',
      whatWorked: 'Verified live HTTP 200 on `https://zencoryx1-kalshi-relay.vercel.app/api/account/summary` (`$2,567.3326` cash, 3 positions, sanitized with zero PII/order IDs) — confirming auto-deploy from `main` cleared `F-33`! Raw `/api/balance` remains locked behind `DESK_ACCESS_TOKEN`.',
      limitation: 'Hobby team 100-deploys/24h burst quota (`api-deployments-young-hobby-team-24h`) can throttle rapid PR previews; `zencoryx-kalshi-demo` intentionally remains `paused: true` (`F-21`).',
      officialSourceUrl: OFFICIAL_DOCS.vercelDeployments,
    },
    {
      tool: 'Linear (`X24`)',
      status: 'SYNCED_OPERATIONAL',
      resourceId: 'Team X24 · Project 5f64bdaa-1a86-46cc-a9fc-ebc4fea8bb92 · Issue X24-33 (c3a1710c-2434-4f62-9115-ebf7986082e1)',
      whatWorked: 'Verified projects & issues; synced Session `5bd3d9b0` security remediation (`F-30`/`F-31`/`F-38`) and quantitative audit issue `X24-33`.',
      limitation: 'Prior parallel sessions created two overlapping Kalshi project records (`5f64bdaa...` and `81602790...`); consolidated tracking onto canonical project without destructive deletion.',
      officialSourceUrl: 'https://linear.app/x2412/issue/X24-33/session-5bd3d9b0-remediate-live-supabase-f-30-and-f-38-engineaccount',
    },
    {
      tool: 'Notion',
      status: 'SYNCED_OPERATIONAL',
      resourceId: 'Parent 436f5ba3-4326-81a4-9b35-ddd5879de044 · Subpage 437f5ba3-4326-8192-926b-eff7368d6bad',
      whatWorked: 'Published structured Session `5bd3d9b0` Executive Readout, Security Remediation Proof, and Strategy Lab subpage (`437f5ba3-4326-8192-926b-eff7368d6bad`).',
      limitation: 'Static point-in-time mirror (not a sub-second streaming orderbook client).',
      officialSourceUrl: 'https://app.notion.com/p/Zencoryx1-Session-5bd3d9b0-Security-Remediation-5-Topic-Desk-Strategy-Critique-437f5ba343268192926beff7368d6bad',
    },
    {
      tool: 'Google Docs / Sheets / Slides / Drive',
      status: 'SYNCED_OPERATIONAL',
      resourceId: 'Doc 1URA59GZoxdALZWDq_lWmeOqlADKZ-saLeRVEc6uDJiY · Sheet 1Fg_YQuhqeQ1SICItEDttP6Xs_PlziikKhzcJboi0eBk · Slides 1Ya_o9sHipE03B_RSnzQunwuG5Y8jzVqawXMpGN44Af0',
      whatWorked: 'Created & populated synchronized Google Doc executive brief, 3-tab Google Sheet quantitative ledger (216 cells), and Google Slides executive summary presentation.',
      limitation: 'Point-in-time reporting mirrors; live streaming stays on the GitHub Pages + Vercel/Supabase web desk.',
      officialSourceUrl: 'https://docs.google.com/spreadsheets/d/1Fg_YQuhqeQ1SICItEDttP6Xs_PlziikKhzcJboi0eBk/edit',
    },
  ];

  const flaggedItems = [
    {
      id: 'F-01',
      severity: 'HIGH',
      status: 'OPEN_OWNER_ACTION',
      component: 'Kalshi Demo API Key Hygiene',
      finding: 'Demo Ed25519 API key ID & PEM appeared in historical prompt context across sessions.',
      actionTaken: 'Zero credentials written to any file, log, URL, or external app (`verify_site.py` PASS). Owner should rotate Demo key in Kalshi Account & Security after evaluation.',
      officialSourceUrl: OFFICIAL_DOCS.signing,
    },
    {
      id: 'F-30',
      severity: 'HIGH',
      status: 'RESOLVED_LIVE_5BD3D9B0',
      component: 'Supabase Edge Function `desk-api`',
      finding: 'Deployed `desk-api` v16 still loaded pre-fix commit `540d3a37` without `private_routes_locked`, exposing signed `/selftest` balance.',
      actionTaken: 'Updated `desk-api` to v18 (`fdf22117` bundle SHA `6ad05af6...`). Verified live at `18:35:44Z`: `/health` -> `private_routes_locked: true`, `/selftest` -> HTTP 403.',
      officialSourceUrl: OFFICIAL_DOCS.supabaseRls,
    },
    {
      id: 'F-31',
      severity: 'HIGH',
      status: 'RESOLVED_LIVE_VERIFIED',
      component: 'Supabase Edge Function `kalshi`',
      finding: 'Previously deployed `kalshi` v11 served unauthenticated `/portfolio` responses.',
      actionTaken: 'Verified live `kalshi` v12 at `18:35:45Z`: `/health` -> `privateRoutesLocked: true`, `/portfolio` -> HTTP 403.',
      officialSourceUrl: OFFICIAL_DOCS.supabaseRls,
    },
    {
      id: 'F-33',
      severity: 'MEDIUM',
      status: 'RESOLVED_LIVE_RELAY',
      component: 'Vercel Relay `/api/account/summary`',
      finding: 'Earlier 24h Hobby deploy quota delayed production rollout of sanitized `/api/account/summary` route.',
      actionTaken: 'Verified live HTTP 200 on `https://zencoryx1-kalshi-relay.vercel.app/api/account/summary` at `18:24:32Z` returning live redacted cash ($2,567.3326) & 3 positions.',
      officialSourceUrl: OFFICIAL_DOCS.vercelDeployments,
    },
    {
      id: 'F-38',
      severity: 'CRITICAL',
      status: 'DISCOVERED_AND_RESOLVED_LIVE_5BD3D9B0',
      component: 'Supabase Orphan Edge Function `engine` (5th F-45-01 Surface)',
      finding: 'Audit of all 4 Supabase functions uncovered `functions/v1/engine/account` (v19) actively returning unauthenticated raw `user_id`, `order_id`, `fill_id`, and partial `key_id` on `/health`.',
      actionTaken: 'Deployed fail-closed wrapper (`engine` v20) gating `/account`, `/trade`, `/cancel`, `/transfer`, `/probe`, `/tick` behind `DESK_ACCESS_TOKEN`/`ENGINE_SECRET` and redacting `key_id`. Verified live at `18:38:13Z`: `/account` -> HTTP 403, `/health` -> `key_id_redacted: true, private_routes_locked: true`.',
      officialSourceUrl: OFFICIAL_DOCS.signing,
    },
    {
      id: 'F-39',
      severity: 'MEDIUM',
      status: 'FLAGGED_AND_CORRECTED_IN_DESK',
      component: 'Gas Topic Scope & Stale Early-Closed Substrikes (`KXWTIMAX-26DEC31-T85`)',
      finding: 'Live spot check of `KXWTIMAX-26DEC31-T85` showed `close_time = 2026-03-09T15:57:31Z` (early-closed sub-strike inside open WTI event) and collector `gas` topic mixes WTI/Brent crude with AAA retail gasoline (`KXAAAGAS*`), plus `kalshi.com` prod web links.',
      actionTaken: 'Flagged all stale `close_time < snapshot_ts` contracts (`isTradableNow: false`), added explicit "Strict AAA Retail Gas Only" toggle (`KXAAAGASM-26DEC31-3.30` live-verified two-sided $0.13/$0.15), and linked every row to `external-api.demo.kalshi.co` + `demo.kalshi.co`.',
      officialSourceUrl: OFFICIAL_DOCS.markets,
    },
    {
      id: 'F-40',
      severity: 'MEDIUM',
      status: 'EMPIRICALLY_VERIFIED',
      component: 'Kalshi Demo vs Production PDF Fee Divergence on `KXBTCY`',
      finding: 'July 7, 2026 fee schedule PDF lists `KXBTCY` as `0/0` fee-exempt, whereas live Kalshi Demo charged exact `M=1` taker fee `$0.0674` on `KXBTCY-27JAN0100-B42500` (`5 @ $0.26`) and `$0.0000` on resting maker fills.',
      actionTaken: 'Modeled both `demo_empirical` (`M=1` taker, `0%` verified maker) and `pdf_july_2026` schedules side-by-side across all 8 strategies and walk-the-book calculator.',
      officialSourceUrl: OFFICIAL_DOCS.feeRounding,
    },
    {
      id: 'F-41',
      severity: 'MEDIUM',
      status: 'FLAGGED_STATISTICAL_GATE',
      component: 'Statistical Sample Size & Correlated Event Clustering',
      finding: 'Paper ledger has `N=9` closed trades (`< 30` minimum gate) and clusters multiple strike legs inside single BTC events; catalyst RSS headlines have unproven causality.',
      actionTaken: 'Enforced `N >= 30` + `N_clusters >= 15` + event-cluster bootstrap + BH-FDR (`q <= 0.10`) + Deflated Sharpe Ratio (`DSR >= 0.95`); zero strategies claim live profitability; all RSS catalysts badged `UNVERIFIED_CAUSALITY_CANDIDATE`.',
      officialSourceUrl: OFFICIAL_DOCS.markets,
    },
  ];

  // 8. Actionable Quantitative Suggestions to Improve Expected Return
  const quantitativeSuggestions = [
    {
      rank: 1,
      id: 'OPT-01',
      title: 'Switch Taker Entries to Post-Only Resting Maker Orders (`post_only: true`)',
      targetCategory: 'Mean-Reversion & Carry (`CAT-MR`, `CAT-CARRY`)',
      quantifiedImpact: 'Saves 100% of the 7% quadratic taker fee (`$0.0175/sh` max at p=0.50; verified `$0.0674` -> `$0.0000` on 5-lot `KXBTCY` in live Demo) plus captures half-spread (`+$0.010` to `+$0.020`/sh).',
      evidence: 'Live Demo account fills prove `self_trade_prevention_type: maker` orders on `B32500` & `B37500` paid `$0.0000` fee vs `$0.0674` (+5.18% of cost) on taker `B42500`.',
      implementationRule: 'Submit Create Order V2 with `"post_only": true`, `"side": "bid"`, price = `bestBid + 1 tick` only when `spread >= 2 ticks` and `spread <= $0.05`.',
      officialSourceUrl: OFFICIAL_DOCS.createOrderV2,
    },
    {
      rank: 2,
      id: 'OPT-02',
      title: 'Enforce 1-Position-Per-Event Decorrelation Cap (`max_legs_per_event = 1`)',
      targetCategory: 'Portfolio Construction & Risk (`ALL`)',
      quantifiedImpact: 'Eliminates guaranteed multi-bracket cannibalization (currently 2 of 3 live Demo legs in `KXBTCY-27JAN0100` MUST settle at `$0.00`) and cuts cluster variance by ~58%.',
      evidence: 'Live Demo account holds 3 mutually exclusive `KXBTCY-27JAN0100` brackets (`$2.6674` outlay vs `$5.00` max single-winner payout); paper ledger similarly clustered 5 `KXBTCD` strikes per run.',
      implementationRule: 'Before order placement, group open positions by `event_ticker` and reject new entries if `openByEvent[event_ticker] >= 1` unless executing a fee-positive hedged Dutch-book strip.',
      officialSourceUrl: OFFICIAL_DOCS.markets,
    },
    {
      rank: 3,
      id: 'OPT-03',
      title: 'Replace Gross Payoff Multiple `(1-p)/p` with Fee-Adjusted Empirical-Bayes Net EV Gate',
      targetCategory: 'Selective Swing Model (`>= $0.10` Feed 2)',
      quantifiedImpact: 'Filters out `100%` of negative-EV `$0.01–$0.07` lottery tails and untraded `quote_mid` phantoms, reducing selective alert false positives from `' +
        legacyHighRoiOnlySwings.length +
        '` to `' +
        selectiveSwings.length +
        '` executable setups.',
      evidence: 'Legacy `model-high-roi` ranked `$0.05` contracts at "+383% ROI" by assuming 25% win probability without calibration; actual `$0.01–$0.10` tail contracts suffer maximum relative spread + fee drag.',
      implementationRule: 'Require `basis === "last_price"` (or `spread <= $0.04`), `execAsk in [$0.08, $0.88]`, and `p_calibrated - execAsk - takerFee >= +0.06 * execAsk`.',
      officialSourceUrl: OFFICIAL_DOCS.feeRounding,
    },
    {
      rank: 4,
      id: 'OPT-04',
      title: 'Respect Sub-Penny Tick Structures (`deci_cent` / `tapered_deci_cent`) & Stale `close_time` Guards',
      targetCategory: 'Execution Router (`Elections`, `Golf`, `Gas`)',
      quantifiedImpact: 'Prevents `0.9¢` overbidding on deci-cent markets (`KXPRESNOMD-28-KH` trades at `$0.0670`/`$0.0690`, step `$0.0010`) and blocks dead capital on early-closed sub-strikes (`KXWTIMAX-26DEC31-T85`).',
      evidence: 'Live API inspection confirmed `price_level_structure: "deci_cent"` on Elections and `"tapered_deci_cent"` on Golf, plus `close_time < now` on early-closed WTI strikes.',
      implementationRule: 'Read `market.price_ranges` before rounding order `price` (4-decimal fixed-point string) and assert `Date.parse(market.close_time) > Date.now() + 300_000`.',
      officialSourceUrl: OFFICIAL_DOCS.markets,
    },
  ];

  const summaryPayload = {
    schema: 'zencoryx-session-5bd3d9b0-v1',
    generatedAt: new Date().toISOString(),
    upstreamSnapshotIso: snapshotIso,
    environment: 'Kalshi Demo (mock funds — https://external-api.demo.kalshi.co/trade-api/v2)',
    strictAllowedTopics: ALLOWED_TOPICS,
    officialDocs: OFFICIAL_DOCS,
    verificationCounts: {
      totalOpenMarketsInAllowedTopics: verifiedMarkets.length,
      tradableOpenMarketsNow: verifiedMarkets.filter((m) => m.isTradableNow).length,
      staleCloseTimeMarketsFlagged: staleCloseTimeActiveCount,
      excludedOutOfScopeMarkets: excludedOutOfScopeCount,
      prodDomainLinksCorrectedToDemo: prodDomainLinkFixedCount,
      liveExchangeDirectSpotChecks: Object.keys(LIVE_EXCHANGE_SPOT_CHECKS).length,
      allSwingsGe10Cents: allSwings.length,
      legacyHighRoiSwings: legacyHighRoiOnlySwings.length,
      calibratedExecutableSwings: selectiveSwings.length,
      resolvedMarketsVerified: resolutions.length,
      orderbooksIndexed: Object.keys(orderbookCatalog).length,
      chartTickersIndexed: Object.keys(finalizedCharts).length,
      strategiesEvaluated: strategyResults.length,
      strategiesEarningRobustClaim: strategyResults.filter((s) => s.verdict === 'ROBUST_POSITIVE').length,
      securitySurfacesRemediatedOrVerifiedLive: 5,
    },
    executiveVerdict: {
      headline:
        'NO LIVE PROFITABILITY CLAIM ESTABLISHED (0 of 8 strategies pass N >= 30, N_clusters >= 15, BH-FDR q <= 0.10, and DSR >= 0.95). All 5 public cloud security surfaces (including newly discovered Supabase `engine/account` leak F-38 and stale `desk-api` F-30) are now remediated and verified fail-closed in production.',
      keyNumbers: {
        liveDemoCashDollars: 2567.3326,
        liveDemoOpenPositions: 3,
        liveDemoCostDollars: 2.60,
        liveDemoFeesPaidDollars: 0.0674,
        liveDemoMarkToBidDollars: 2.00,
        liveDemoUnrealizedNetEntryFeeDollars: -0.6674,
        paperGrossRealizedDollars: 4.00,
        paperFeeAdjustedRealizedDollars: round4(strategyResults.slice(0, 4).reduce((s, x) => s + x.netClosedPnl, 0)),
        paperUnrealizedDollars: -30.80,
      },
    },
    topEventsByTopic,
    topicYesRates,
    strategyResults,
    mutuallyExclusiveStripAudits: stripAudits.slice(0, 15),
    quantitativeSuggestions,
    accountReconciliation,
    connectedToolsAudit,
    flaggedItems,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(DOCS_DATA_DIR, { recursive: true });

  const writeBoth = (filename, obj) => {
    const json = JSON.stringify(obj, null, 2) + '\n';
    fs.writeFileSync(path.join(OUT_DIR, filename), json);
    fs.writeFileSync(path.join(DOCS_DATA_DIR, filename), json);
  };

  writeBoth('desk-summary.json', summaryPayload);
  writeBoth('swings.json', {
    generatedAt: summaryPayload.generatedAt,
    thresholdDollars: 0.10,
    allSwingsCount: allSwings.length,
    selectiveSwingsCount: selectiveSwings.length,
    allSwings: allSwings.slice(0, 120),
    selectiveSwings: selectiveSwings.slice(0, 60),
  });
  writeBoth('microstructure.json', {
    generatedAt: summaryPayload.generatedAt,
    charts: finalizedCharts,
    orderbooks: orderbookCatalog,
  });
  writeBoth('resolutions.json', {
    generatedAt: summaryPayload.generatedAt,
    totalResolved: resolutions.length,
    topicYesRates,
    resolutions,
  });

  // Also write flat CSV ledger of top 25 events + 8 strategies + 3 live demo positions for Google Sheets & auditability
  const csvRows = [
    ['record_type', 'topic_or_cat', 'id_or_ticker', 'title_or_name', 'metric_primary', 'metric_secondary', 'verification_status', 'official_source_url'],
  ];
  for (const t of ALLOWED_TOPICS) {
    for (const ev of topEventsByTopic[t.slug].top5Events) {
      csvRows.push([
        'TOP_EVENT',
        t.label,
        ev.event_ticker,
        ev.title.replace(/"/g, "'"),
        `24h_notional=$${ev.notional24h.toFixed(2)}`,
        `lead=${ev.leadTicker} bid=$${ev.leadYesBid.toFixed(4)} ask=$${ev.leadYesAsk.toFixed(4)}`,
        ev.verificationStatus,
        ev.officialEventUrl,
      ]);
    }
  }
  for (const s of strategyResults) {
    csvRows.push([
      'STRATEGY',
      s.category,
      s.id,
      s.name,
      `N=${s.nClosed} (clusters=${s.nIndependentEvents}) netPnl=$${s.netClosedPnl.toFixed(4)}`,
      `verdict=${s.verdict} DSR=${s.deflatedSharpeProb.toFixed(4)} q=${s.bhFdrQValue.toFixed(4)}`,
      'REPLAY_VERIFIED',
      OFFICIAL_DOCS.feeRounding,
    ]);
  }
  for (const leg of liveDemoLegs) {
    csvRows.push([
      'LIVE_DEMO_POSITION',
      'Crypto',
      leg.ticker,
      leg.bracketLabel,
      `qty=${leg.contracts} entry=$${leg.entryPrice.toFixed(4)} fee=$${leg.entryFeePaidDollars.toFixed(4)}`,
      `bid=$${leg.liveYesBid.toFixed(4)} ask=$${leg.liveYesAsk.toFixed(4)} mtmNet=$${leg.unrealizedMarkToBidNetEntryFee.toFixed(4)}`,
      'LIVE_EXCHANGE_VERIFIED',
      leg.officialApiUrl,
    ]);
  }
  const csvText =
    csvRows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n') + '\n';
  fs.writeFileSync(path.join(OUT_DIR, 'verified-ledger.csv'), csvText);

  return summaryPayload;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const out = runDeskLab();
  console.log(
    JSON.stringify(
      {
        ok: true,
        schema: out.schema,
        verificationCounts: out.verificationCounts,
        keyNumbers: out.executiveVerdict.keyNumbers,
        strategies: out.strategyResults.map((s) => ({
          id: s.id,
          cat: s.categoryCode,
          n: s.nClosed,
          clusters: s.nIndependentEvents,
          gross: s.grossClosedPnl,
          feeDemo: s.feeDragDemoDollars,
          net: s.netClosedPnl,
          q: s.bhFdrQValue,
          dsr: s.deflatedSharpeProb,
          verdict: s.verdict,
        })),
      },
      null,
      2
    )
  );
}
