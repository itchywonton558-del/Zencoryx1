// Session d20b602f — shared helpers: official Kalshi fee math, seeded RNG,
// bootstrap / permutation statistics. No dependencies. Deterministic.
//
// Fee formula source (verified 2026-12-18 via fetch_page):
// https://kalshi.com/docs/kalshi-fee-schedule.pdf
//   fees = round_up(M x 0.07 x C x P x (1-P))
//   "round up = rounds up such that the fee + positionCost is rounded to a centicent"
//   P = price of a contract in dollars, C = contracts, M = multiplier (default 1).
// Maker fee (0.0175 x ...) is not modeled: the replay labs assume taker fills.

export const OFFICIAL_SOURCES = {
  feeSchedule: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  demoEnv: 'https://docs.kalshi.com/getting_started/demo_env',
  candlesticks: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  apiEnvironments: 'https://docs.kalshi.com/getting_started/api_environments',
  createOrder: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
};

export const REPO_BLOB_BASE = 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/';

// Fee multipliers explicitly legible in the official fee schedule PDF
// ("Non-Standard Fees" table, last updated July 7, 2026). Only series whose
// row was unambiguously readable in the fetched document are listed; every
// other series falls back to the documented default multiplier of 1 and is
// flagged as such in the output (never inferred).
export const VERIFIED_FEE_MULTIPLIERS = {
  KXAAAGASM: 1,
  KXBTCY: 0,
  KXETHY: 0,
  KXFED: 1,
  KXFEDDECISION: 1,
  KXGDP: 1,
  KXINXY: 1,
  KXBTCMAX150: 1,
  KXCPI: 1,
  KXCPIYOY: 1,
  KXEGGS: 1,
  KXHEISMAN: 1,
  KXIPO: 1,
  KXLLM1: 1,
};

export function feeMultiplierFor(seriesTicker) {
  if (seriesTicker && Object.prototype.hasOwnProperty.call(VERIFIED_FEE_MULTIPLIERS, seriesTicker)) {
    return { multiplier: VERIFIED_FEE_MULTIPLIERS[seriesTicker], source: 'official-schedule' };
  }
  return { multiplier: 1, source: 'default-1' }; // official rule: "default is 1 unless otherwise indicated"
}

// Round half-up to the nearest 1e-4 (centicent) AFTER adding fee to position
// cost, per the official rounding statement. Returns the fee in dollars.
export function takerFee(price, count = 1, multiplier = 1) {
  const cost = price * count;
  const raw = multiplier * 0.07 * count * price * (1 - price);
  const totalCenticents = (cost + raw) * 10000;
  const rounded = Math.ceil(totalCenticents - 1e-9);
  const fee = (rounded - cost * 10000) / 10000;
  return round4(fee);
}

// The official display table rounds the per-contract fee UP to whole cents.
export function displayFeeCents(fee) {
  return Math.ceil(Math.round(fee * 1e8) / 1e8 * 100 - 1e-9);
}

export function round4(x) {
  return Math.round((x + Number.EPSILON) * 1e4) / 1e4;
}

export function round(x, dp) {
  const f = 10 ** dp;
  return Math.round((x + Number.EPSILON) * f) / f;
}

// Deterministic PRNG (mulberry32). Same seed => same stream on every platform.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mean(xs) {
  if (!xs.length) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

// Percentile bootstrap CI for the mean. Returns {lo, hi} at 95% (or null).
export function bootstrapMeanCI(values, seed, reps = 2000) {
  if (!values.length) return { lo: null, hi: null, reps: 0 };
  const rng = mulberry32(seed);
  const means = [];
  for (let r = 0; r < reps; r++) {
    let s = 0;
    for (let i = 0; i < values.length; i++) {
      s += values[Math.floor(rng() * values.length)];
    }
    means.push(s / values.length);
  }
  means.sort((a, b) => a - b);
  const lo = means[Math.floor(0.025 * reps)];
  const hi = means[Math.min(means.length - 1, Math.floor(0.975 * reps))];
  return { lo: round4(lo), hi: round4(hi), reps };
}

// Permutation test against the null "entry side was a coin flip".
// Each trade provides: entryYes (price of the YES side at entry) and result
// ('yes'|'no'). Actual mean net vs distribution of mean nets when each entry
// side is drawn with p=0.5. One-sided p-value P(null mean >= actual mean).
export function permutationP(trades, seed, draws = 500) {
  if (!trades.length) return { p: null, draws: 0 };
  const fee = (price) => takerFee(price, 1, 1);
  const netYes = (t) => (t.result === 'yes' ? 1 : 0) - t.entryYes - fee(t.entryYes);
  const netNo = (t) => (t.result === 'no' ? 1 : 0) - (1 - t.entryYes) - fee(1 - t.entryYes);
  const actual = mean(trades.map((t, i) => (t.actualSide === 'yes' ? netYes(t) : netNo(t))));
  const rng = mulberry32(seed);
  let ge = 0;
  for (let d = 0; d < draws; d++) {
    let s = 0;
    for (const t of trades) {
      s += rng() < 0.5 ? netYes(t) : netNo(t);
    }
    if (s / trades.length >= actual - 1e-12) ge++;
  }
  return { p: round((1 + ge) / (1 + draws), 4), draws, actualMean: round4(actual) };
}

import { createHash } from 'node:crypto';

export function sha256Hex(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function nowIso() {
  return new Date().toISOString();
}

export const CATEGORY_VOCABULARY = [
  'momentum',
  'mean-reversion',
  'favorite-longshot',
  'overreaction-fade',
  'consensus-fade',
  'liquidity-fade',
  'unknown',
];

// Frozen mapping from recorded strategy identifiers to trade categories.
export function normalizeCategory(strategyId, declaredCategory) {
  const s = String(strategyId || '').toLowerCase();
  const d = String(declaredCategory || '').toLowerCase();
  if (s === 'demo-swing-fade' || s === 'fade' || s === 'swing_fade' || d.includes('mean_reversion') || d.includes('mean-reversion') || d === 'fade') return 'mean-reversion';
  if (s === 'demo-swing-momentum' || s === 'momentum' || s === 'swing_momentum' || d.includes('trend_continuation') || d === 'momentum') return 'momentum';
  if (d.includes('favorite-longshot') || s === 'h-79-1') return 'favorite-longshot';
  if (d.includes('overreaction') || s === 'h-79-2') return 'overreaction-fade';
  if (s === 'h-eed-1' || d.includes('consensus')) return 'consensus-fade';
  if (s === 'h-eed-2' || d.includes('liquidity')) return 'liquidity-fade';
  return 'unknown';
}
