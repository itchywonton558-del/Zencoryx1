// Session b1bf3569 — small, dependency-free statistics helpers (deterministic).
import { rng } from './core.mjs';

export const sum = (a) => a.reduce((s, x) => s + x, 0);
export const mean = (a) => (a.length ? sum(a) / a.length : 0);
export function sampleSd(a) {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
}
export function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q; const lo = Math.floor(pos); const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Moving-block bootstrap of the mean of a (daily) series.
 * Returns the one-sided p-value for H0: mean <= 0 (share of resampled means <= 0)
 * and a 95% percentile interval. Deterministic for a given seed.
 */
export function blockBootstrapMean(series, { block = 3, resamples = 10000, seed = 1 } = {}) {
  const n = series.length;
  if (n < 2) return { n, mean: mean(series), p_le_zero: null, ci95: [null, null], resamples: 0, block };
  const b = Math.max(1, Math.min(block, n));
  const starts = n - b + 1;
  const rand = rng(seed);
  const means = new Float64Array(resamples);
  const blocksNeeded = Math.ceil(n / b);
  for (let r = 0; r < resamples; r += 1) {
    let s = 0; let count = 0;
    for (let k = 0; k < blocksNeeded && count < n; k += 1) {
      const st = Math.floor(rand() * starts);
      for (let j = 0; j < b && count < n; j += 1) { s += series[st + j]; count += 1; }
    }
    means[r] = s / n;
  }
  const sorted = Array.from(means).sort((x, y) => x - y);
  let le = 0; for (const m of sorted) { if (m <= 0) le += 1; else break; }
  return { n, mean: mean(series), p_le_zero: le / resamples, ci95: [quantile(sorted, 0.025), quantile(sorted, 0.975)], resamples, block: b };
}

/** Holm–Bonferroni step-down adjusted p-values (same order as the input). */
export function holm(pvals) {
  const idx = pvals.map((p, i) => [p, i]).filter((x) => x[0] !== null && x[0] !== undefined).sort((a, b) => a[0] - b[0]);
  const m = idx.length; const out = pvals.map(() => null);
  let running = 0;
  idx.forEach(([p, i], k) => {
    const adj = Math.min(1, (m - k) * p);
    running = Math.max(running, adj);
    out[i] = running;
  });
  return out;
}

export function sharpeDaily(series, periodsPerYear = 365) {
  const sd = sampleSd(series);
  return sd > 0 ? (mean(series) / sd) * Math.sqrt(periodsPerYear) : null;
}

export function maxDrawdown(series) {
  let peak = 0; let cum = 0; let mdd = 0;
  for (const x of series) { cum += x; if (cum > peak) peak = cum; if (peak - cum > mdd) mdd = peak - cum; }
  return mdd;
}

export function tStat(series) {
  const sd = sampleSd(series);
  return sd > 0 ? mean(series) / (sd / Math.sqrt(series.length)) : null;
}
