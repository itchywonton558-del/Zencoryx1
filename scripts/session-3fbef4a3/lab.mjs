#!/usr/bin/env node
/**
 * session 3fbef4a3 — H4-FL favorite-side carry lab.
 *
 * Implements the pre-registered rules in ./HYPOTHESIS.md (frozen 2026-12-18
 * before the first outcome run). Reads the committed demo history dataset
 * read-only and writes deterministic results to data/session-3fbef4a3/.
 *
 * Inputs (read-only):
 *   docs/strategy-lab/data/history-dataset.json  (public demo collector output;
 *     official candlesticks + yes_bid/yes_ask closes; every market carries its
 *     official api_url/candle_url/kalshi_url)
 *
 * Outputs:
 *   data/session-3fbef4a3/fl-lab.json      verdict matrix + robustness battery
 *   data/session-3fbef4a3/fl-trades.json   every computed trade row (source-linked)
 *
 * Usage:
 *   node scripts/session-3fbef4a3/lab.mjs [--dataset <path>] [--out-dir <path>]
 *
 * No network access, no credentials, no inference of missing values.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takerFee, FEE_SCHEDULE_URL, FEE_PAGE_URL, FEE_EFFECTIVE_DATE } from './fees.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const flag = (name, def = null) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};

const DATASET_PATH = path.resolve(ROOT, String(flag('dataset', 'docs/strategy-lab/data/history-dataset.json')));
const OUT_DIR = path.resolve(ROOT, String(flag('out-dir', 'data/session-3fbef4a3')));

const HYPOTHESIS_DOC = 'scripts/session-3fbef4a3/HYPOTHESIS.md';
const DATASET_URL = 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/docs/strategy-lab/data/history-dataset.json';
const CANDLE_DOCS = 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks';
const MARKETS_DOCS = 'https://docs.kalshi.com/api-reference/market/get-markets';
const DEMO_DOCS = 'https://docs.kalshi.com/getting_started/demo_env';
const FL_PAPER = 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=1611497';
const DSR_PAPER = 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551';
const PERM_DOCS = 'https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html';

const STAKE = 10;
const MAX_OPEN = 10;
const ENTRY_BUFFER_SEC = 30 * 60; // entry at least 30 min before settlement
const PERM_DRAWS = 200;
const PERM_SEED = 43;
const BOOT_REPS = 2000;
const BOOT_SEED = 42;
const MIN_CLOSED = 10;

// ---------------------------------------------------------------- utilities
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const round2 = (x) => Math.round(x * 100) / 100;
const round4 = (x) => Math.round(x * 10000) / 10000;
const sum = (arr) => arr.reduce((s, x) => s + x, 0);

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function validQuote(b) {
  return Number.isFinite(b.bid) && Number.isFinite(b.ask) && b.bid > 0 && b.ask < 1 && b.ask > b.bid;
}

// ---------------------------------------------------------------- variants
const VARIANTS = [
  { id: 'primary', label: 'Primary (24h, mid ≥ 0.85, spread ≤ 0.06)', windowH: 24, minMid: 0.85, maxSpread: 0.06 },
  { id: 'A', label: 'Fallback A (72h, mid ≥ 0.85, spread ≤ 0.06)', windowH: 72, minMid: 0.85, maxSpread: 0.06 },
  { id: 'B', label: 'Fallback B (24h, mid ≥ 0.75, spread ≤ 0.08)', windowH: 24, minMid: 0.75, maxSpread: 0.08 },
  { id: 'AB', label: 'Fallback A+B (72h, mid ≥ 0.75, spread ≤ 0.08)', windowH: 72, minMid: 0.75, maxSpread: 0.08 },
];

// ---------------------------------------------------------------- backtest
function buildTrade({ market, bar, side, price, qty, fee, variant, category, favoriteMid, spread }) {
  const result = market.result;
  const win = side === result;
  const payout = win ? qty : 0;
  const cost = round4(price * qty);
  const pnl = round4(payout - cost - fee);
  return {
    variant,
    strategy: 'H4-FL',
    category,
    ticker: market.ticker,
    event_ticker: market.event_ticker || null,
    series_ticker: market.series_ticker || null,
    topic: market.topic || 'unknown',
    title: market.title || market.ticker,
    side,
    entry: price,
    qty,
    cost,
    fee,
    favoriteMid: round4(favoriteMid),
    spread: round4(spread),
    entryTs: bar.t,
    entryIso: new Date(bar.t * 1000).toISOString(),
    timeToSettlementMin: Math.round((market.settlement_ts - bar.t) / 60),
    settlementTs: market.settlement_ts,
    settlementIso: market.settlement_iso || new Date(market.settlement_ts * 1000).toISOString(),
    result,
    win,
    payout,
    pnl,
    kalshi_url: market.kalshi_url || `https://kalshi.com/events/${market.event_ticker || market.ticker}`,
    sources: {
      dataset: DATASET_URL,
      candles: market.candle_url || CANDLE_DOCS,
      api: market.api_url || MARKETS_DOCS,
      fee_schedule: FEE_SCHEDULE_URL,
      hypothesis: HYPOTHESIS_DOC,
    },
  };
}

function selectEntryBar(market, windowH) {
  const from = market.settlement_ts - windowH * 3600;
  const to = market.settlement_ts - ENTRY_BUFFER_SEC;
  const bars = (market.bars || []).filter((b) => b.t >= from && b.t <= to && validQuote(b));
  if (!bars.length) return null;
  return bars.reduce((best, b) => (b.t > best.t ? b : best));
}

function runVariant(markets, variant) {
  const candidates = [];
  const excluded = { no_result_or_settlement: 0, no_window_quote: 0, not_qualifying: 0, skipped_cap: 0 };

  for (const m of markets) {
    if (!m.settlement_ts || !['yes', 'no'].includes(m.result)) { excluded.no_result_or_settlement++; continue; }
    const bar = selectEntryBar(m, variant.windowH);
    if (!bar) { excluded.no_window_quote++; continue; }
    const mid = (bar.bid + bar.ask) / 2;
    const spread = bar.ask - bar.bid;
    const favYes = mid >= 0.5;
    const favoriteMid = favYes ? mid : 1 - mid;
    if (favoriteMid < variant.minMid || spread > variant.maxSpread) { excluded.not_qualifying++; continue; }
    candidates.push({ m, bar, favYes, favoriteMid, spread });
  }

  candidates.sort((a, b) => a.bar.t - b.bar.t || String(a.m.ticker).localeCompare(String(b.m.ticker)));

  // concurrency cap (hold-to-resolution positions)
  const opened = [];
  const openList = [];
  let skipped = 0;
  for (const c of candidates) {
    while (openList.length && openList[0].settlementTs <= c.bar.t) openList.shift();
    if (openList.length >= MAX_OPEN) { skipped++; continue; }
    const favEntry = round2(c.favYes ? c.bar.ask : 1 - c.bar.bid);
    const longEntry = round2(c.favYes ? 1 - c.bar.bid : c.bar.ask);
    const entry = Math.min(0.99, Math.max(0.01, favEntry));
    const entryL = Math.min(0.99, Math.max(0.01, longEntry));
    const qty = Math.max(1, Math.floor(STAKE / entry));
    const qtyL = Math.max(1, Math.floor(STAKE / entryL));
    const fee = takerFee(entry, qty, { seriesTicker: c.m.series_ticker });
    const feeL = takerFee(entryL, qtyL, { seriesTicker: c.m.series_ticker });
    const common = { market: c.m, bar: c.bar, variant: variant.id, favoriteMid: c.favoriteMid, spread: c.spread };
    const favTrade = buildTrade({ ...common, side: c.favYes ? 'yes' : 'no', price: entry, qty, fee, category: 'favorite-carry' });
    const longTrade = buildTrade({ ...common, side: c.favYes ? 'no' : 'yes', price: entryL, qty: qtyL, fee: feeL, category: 'longshot-contrast' });
    opened.push({ favTrade, longTrade });
    openList.push({ settlementTs: c.m.settlement_ts });
  }
  excluded.skipped_cap = skipped;

  const fav = opened.map((o) => o.favTrade);
  const long = opened.map((o) => o.longTrade);
  const favPnl = fav.map((t) => t.pnl);
  const longPnl = long.map((t) => t.pnl);
  const net = round4(sum(favPnl));
  const contrastNet = round4(sum(longPnl));
  const n = fav.length;

  // ---- battery
  let permutation = null;
  let bootstrap = null;
  let folds = [];
  let positiveFolds = 0;
  let costStress = null;
  let feeStress = null;

  if (n > 0) {
    // 1) permutation: coin flip between favorite and longshot side per market
    const rng = mulberry32(PERM_SEED);
    let ge = 0;
    const nullSums = [];
    for (let d = 0; d < PERM_DRAWS; d++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += rng() < 0.5 ? favPnl[i] : longPnl[i];
      nullSums.push(s);
      if (s >= net) ge++;
    }
    permutation = {
      actual: net,
      nullMean: round4(sum(nullSums) / nullSums.length),
      nullP95: round4(quantile([...nullSums].sort((a, b) => a - b), 0.95)),
      pValue: (1 + ge) / (1 + PERM_DRAWS),
      draws: PERM_DRAWS,
      seed: PERM_SEED,
      source: PERM_DOCS,
    };

    // 2) bootstrap CI of mean per-trade PnL
    const rngB = mulberry32(BOOT_SEED);
    const means = [];
    for (let r = 0; r < BOOT_REPS; r++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += favPnl[Math.floor(rngB() * n)];
      means.push(s / n);
    }
    means.sort((a, b) => a - b);
    const ci = [quantile(means, 0.025), quantile(means, 0.975)];
    bootstrap = {
      n,
      mean: round4(sum(favPnl) / n),
      ci95: [round4(ci[0]), round4(ci[1])],
      pMeanLe0: round4(means.filter((m) => m <= 0).length / means.length),
      reps: BOOT_REPS,
      seed: BOOT_SEED,
    };

    // 3) walk-forward: 4 contiguous entry-time folds
    const ts = fav.map((t) => t.entryTs);
    const t0 = Math.min(...ts);
    const t1 = Math.max(...ts);
    const span = Math.max(1, t1 - t0);
    const foldSums = [0, 0, 0, 0];
    const foldCounts = [0, 0, 0, 0];
    for (const t of fav) {
      const f = Math.min(3, Math.floor(((t.entryTs - t0) / span) * 4));
      foldSums[f] += t.pnl;
      foldCounts[f]++;
    }
    folds = foldSums.map((s, i) => ({ fold: i + 1, trades: foldCounts[i], pnl: round4(s) }));
    positiveFolds = folds.filter((f) => f.pnl > 0).length;

    // 4) cost stress: +$0.02 entry, same qty, fees recomputed
    let costSum = 0;
    for (const t of fav) {
      const p2 = Math.min(0.99, round2(t.entry + 0.02));
      const f2 = takerFee(p2, t.qty, { seriesTicker: t.series_ticker });
      costSum += (t.win ? t.qty : 0) - p2 * t.qty - f2;
    }
    costStress = { entrySlip: 0.02, pnl: round4(costSum) };

    // 5) fee stress: 1.5x taker fees
    feeStress = { multiplier: 1.5, pnl: round4(net - 0.5 * sum(fav.map((t) => t.fee))) };
  }

  const passes = n >= MIN_CLOSED && permutation && {
    permutation_p_lt_0_05: permutation.pValue < 0.05,
    bootstrap_ci_excludes_zero: bootstrap.ci95[0] > 0,
    positive_in_2_of_4_folds: positiveFolds >= 2,
    survives_cost_stress: costStress.pnl > 0,
    survives_1_5x_fees: feeStress.pnl > 0,
  };

  let verdict;
  if (n < MIN_CLOSED) verdict = 'NOT TESTABLE';
  else if (net <= 0) verdict = 'NOT SUPPORTED — negative expected value after costs on recorded data';
  else if (Object.values(passes).every(Boolean)) verdict = 'PROVISIONALLY SUPPORTED';
  else verdict = 'NOT ROBUST — positive net PnL but fails >=1 pre-registered criterion';

  return {
    variant,
    closedTrades: n,
    skippedAtCap: skipped,
    excluded,
    netPnl: net,
    longshotContrastNetPnl: contrastNet,
    winRate: n ? round4(fav.filter((t) => t.win).length / n) : null,
    meanPnlPerTrade: n ? round4(net / n) : null,
    totalFees: round4(sum(fav.map((t) => t.fee))),
    maxDrawdown: null, // carry-to-resolution: drawdown defined per fold below
    permutation,
    bootstrap,
    walkForwardFolds: folds,
    walkForwardPositiveFolds: positiveFolds,
    costStress,
    feeStress,
    selectionBiasContext: {
      trials: VARIANTS.length,
      note: 'Full Deflated Sharpe Ratio not computed: 4 pre-declared trials and n far below the T the method needs; reported as a recorded limitation (Bailey & Lopez de Prado 2014).',
      source: DSR_PAPER,
    },
    verdict,
    passes,
    trades: fav,
    contrastTrades: long,
  };
}

// ---------------------------------------------------------------- analyses
function calibrationTable(trades) {
  const buckets = [
    { label: '[0.85, 0.90)', lo: 0.85, hi: 0.9 },
    { label: '[0.90, 0.95)', lo: 0.9, hi: 0.95 },
    { label: '[0.95, 1.00]', lo: 0.95, hi: 1.01 },
  ];
  return buckets.map((b) => {
    const rows = trades.filter((t) => t.favoriteMid >= b.lo && t.favoriteMid < b.hi);
    const wins = rows.filter((t) => t.win).length;
    return {
      bucket: b.label,
      n: rows.length,
      observedWinRate: rows.length ? round4(wins / rows.length) : null,
      meanEntryAsk: rows.length ? round4(sum(rows.map((t) => t.entry)) / rows.length) : null,
      meanFavoriteMid: rows.length ? round4(sum(rows.map((t) => t.favoriteMid)) / rows.length) : null,
    };
  });
}

function topicBreakdown(trades) {
  const by = {};
  for (const t of trades) {
    const cell = (by[t.topic] ||= { n: 0, wins: 0, pnl: 0, fees: 0 });
    cell.n++;
    if (t.win) cell.wins++;
    cell.pnl = round4(cell.pnl + t.pnl);
    cell.fees = round4(cell.fees + t.fee);
  }
  for (const k of Object.keys(by)) {
    by[k].winRate = round4(by[k].wins / by[k].n);
    by[k].pnl = round4(by[k].pnl);
  }
  return by;
}

// ---------------------------------------------------------------- main
function main() {
  if (!existsSync(DATASET_PATH)) {
    console.error(`Dataset not found: ${DATASET_PATH}`);
    process.exit(1);
  }
  const doc = JSON.parse(readFileSync(DATASET_PATH, 'utf8'));
  const markets = Array.isArray(doc.markets) ? doc.markets : [];

  const variants = VARIANTS.map((v) => runVariant(markets, v));

  // select verdict variant: first in pre-declared order with >= MIN_CLOSED trades
  const selected = variants.find((v) => v.closedTrades >= MIN_CLOSED) || null;

  const result = {
    lab_version: 'session-3fbef4a3-fl-v1',
    generatedAt: new Date().toISOString(),
    hypothesisDoc: HYPOTHESIS_DOC,
    frozenBeforeFirstRun: true,
    dataset: {
      path: 'docs/strategy-lab/data/history-dataset.json',
      url: DATASET_URL,
      environment: doc.environment || null,
      apiBase: doc.apiBase || null,
      authUsed: doc.authUsed ?? null,
      collectedAt: doc.collectedAt || null,
      markets: markets.length,
      resolvedWithSettlement: markets.filter((m) => m.settlement_ts && ['yes', 'no'].includes(m.result)).length,
      topics: [...new Set(markets.map((m) => m.topic))].sort(),
    },
    selectedVariant: selected ? selected.variant.id : null,
    verdict: selected ? selected.verdict : 'NOT TESTABLE — fewer than 10 closed trades in all four pre-registered variants (data gap, not a profit verdict)',
    variants: variants.map((v) => ({
      variant: v.variant.id,
      label: v.variant.label,
      windowH: v.variant.windowH,
      minMid: v.variant.minMid,
      maxSpread: v.variant.maxSpread,
      closedTrades: v.closedTrades,
      skippedAtCap: v.skippedAtCap,
      excluded: v.excluded,
      netPnl: v.netPnl,
      longshotContrastNetPnl: v.longshotContrastNetPnl,
      winRate: v.winRate,
      meanPnlPerTrade: v.meanPnlPerTrade,
      totalFees: v.totalFees,
      permutation: v.permutation,
      bootstrap: v.bootstrap,
      walkForwardFolds: v.walkForwardFolds,
      walkForwardPositiveFolds: v.walkForwardPositiveFolds,
      costStress: v.costStress,
      feeStress: v.feeStress,
      selectionBiasContext: v.selectionBiasContext,
      verdict: v.verdict,
      passes: v.passes,
    })),
    calibration: selected ? calibrationTable(selected.trades) : [],
    topicBreakdown: selected ? topicBreakdown(selected.trades) : {},
    contrastCheck: selected
      ? {
          question: 'Is the longshot contrast negative as the favorite-longshot bias predicts?',
          longshotNetPnl: selected.longshotContrastNetPnl,
          favoriteNetPnl: selected.netPnl,
          bothSidesPositive: selected.longshotContrastNetPnl > 0 && selected.netPnl > 0,
          artifactFlag: selected.longshotContrastNetPnl > 0 && selected.netPnl > 0,
          note: 'If both sides are positive the primary result is flagged as a probable quote/staleness artifact per the frozen pre-registration.',
        }
      : null,
    sources: {
      hypothesis: HYPOTHESIS_DOC,
      dataset: DATASET_URL,
      candles: CANDLE_DOCS,
      markets: MARKETS_DOCS,
      demo_env: DEMO_DOCS,
      fee_schedule: FEE_SCHEDULE_URL,
      fee_rounding: FEE_PAGE_URL,
      fee_effective: FEE_EFFECTIVE_DATE,
      favorite_longshot: FL_PAPER,
      permutation: PERM_DOCS,
      deflated_sharpe: DSR_PAPER,
    },
    limitations: [
      'Demo environment: volumes include test artifacts; not production data.',
      'Hourly candlestick yes_bid/yes_ask closes — intra-hour path unknown (no second-level tape).',
      'Entries modeled at the ask (taker); no queue or partial-fill modeling.',
      'Four pre-declared variants only; full Deflated Sharpe not computed (recorded limitation).',
      'Carry-to-resolution PnL is heavy-tailed at small n (single loss ≈ -$9 on $10 notional).',
    ],
  };

  const allTrades = [];
  for (const v of variants) {
    for (const t of v.trades) allTrades.push(t);
    for (const t of v.contrastTrades) allTrades.push({ ...t, variant: v.variant.id, category: 'longshot-contrast' });
  }

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, 'fl-lab.json'), JSON.stringify(result, null, 2));
  writeFileSync(path.join(OUT_DIR, 'fl-trades.json'), JSON.stringify({ generatedAt: result.generatedAt, trades: allTrades }, null, 2));

  console.log(`H4-FL lab: dataset=${markets.length} markets`);
  for (const v of variants) {
    console.log(`  ${v.variant.id}: n=${v.closedTrades} net=$${v.netPnl} contrast=$${v.longshotContrastNetPnl} → ${v.verdict}`);
  }
  console.log(`SELECTED: ${result.selectedVariant || 'none'} → ${result.verdict}`);
}

main();
