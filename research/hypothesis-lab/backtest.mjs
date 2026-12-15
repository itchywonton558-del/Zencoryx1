#!/usr/bin/env node
/**
 * Zencoryx1 — Reproducible Strategy Hypothesis & Robustness Backtest Engine.
 *
 * Reads ONLY real captured Kalshi DEMO datasets already committed in this repo:
 *   - docs/kalshi-live/data/ticks.json       (111 markets, 1,650 7d hourly candles + live ticks)
 *   - data/live/markets.json                 (watch market metadata + topic + event_ticker)
 *   - data/live/alerts.json                  (live + candlestick >= $0.10 alerts)
 *   - data/live/orderbooks.json              (orderbook bid depth snapshots)
 *   - data/live/resolutions.json             (settled YES/NO outcomes)
 *   - data/live/portfolio.json               (collector simulated paper ledger)
 *
 * Zero network calls, zero fabricated prices, deterministic PRNG.
 *
 * Usage:
 *   node research/hypothesis-lab/backtest.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FEE_SCHEDULE_VERSION,
  FEE_SCHEDULE_PDF_URL,
  FEE_SCHEDULE_WEB_URL,
  PDF_GENERAL_TABLE_100,
  calcKalshiFee,
  getSeriesFeeConfig,
} from './fees.mjs';
import { runOfflineDryRun } from './v2-dryrun.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

export const CONTRACTS_PER_TRADE = 10;
export const DEFAULT_HORIZON_BARS = 3;
export const BOOTSTRAP_ITERS = 2000;
export const BOOTSTRAP_SEED = 20261215;
export const MIN_INDEPENDENT_EVENTS_GATE = 200;

export const FILL_MODELS = [
  { id: 'naive_signal_close', label: 'Naive Signal Close (Biased)', role: 'none', slippage: 0, sameBar: true, fees: false },
  { id: 'next_bar_mid', label: 'Next-Bar Mid (Maker)', role: 'maker', slippage: 0, sameBar: false, fees: true },
  { id: 'next_bar_ask', label: 'Next-Bar Ask/Bid (Taker)', role: 'taker', slippage: 0, sameBar: false, fees: true },
  { id: 'next_bar_ask_plus_2c', label: 'Next-Bar Ask/Bid + 2¢ Slip (Taker)', role: 'taker', slippage: 0.02, sameBar: false, fees: true },
  { id: 'next_bar_ask_plus_5c', label: 'Next-Bar Ask/Bid + 5¢ Slip (Taker)', role: 'taker', slippage: 0.05, sameBar: false, fees: true },
];

export const STRATEGIES = [
  {
    id: 'H0-random-matched',
    name: 'Matched Random Baseline (Null)',
    hypothesis: 'Same |Δ| ≥ $0.10 signal timestamps and horizons as H1, with seeded random YES/NO side (null benchmark).',
    isBaseline: true,
    family: 'baseline',
  },
  {
    id: 'H1-fade-raw',
    name: 'H1 · Swing Reversion (Current Repo Rule)',
    hypothesis: 'Fade every |Δ last| ≥ $0.10 move (buy cheaper side: NO after upswing, YES after downswing).',
    isBaseline: false,
    family: 'mean-reversion',
  },
  {
    id: 'H2-momentum-raw',
    name: 'H2 · Swing Momentum (Follow Move)',
    hypothesis: 'Follow every |Δ last| ≥ $0.10 move (buy moving side: YES after upswing, NO after downswing).',
    isBaseline: false,
    family: 'momentum',
  },
  {
    id: 'H3-model-high-roi',
    name: 'H3 · Reversion Heuristic (High-ROI Filter)',
    hypothesis: 'Repo heuristic: fade |Δ last| ≥ $0.10 only when 35% retracement yields edge ≥ $0.05 and ROI ≥ 25%.',
    isBaseline: false,
    family: 'model-selected',
  },
  {
    id: 'H4-fade-tight-spread',
    name: 'H4 · Spread-Gated Fade (Spread ≤ $0.08)',
    hypothesis: 'Wide spreads generate phantom ≥$0.10 print bounces. Fade only when two-sided quote spread ≤ $0.08 at entry.',
    isBaseline: false,
    family: 'filtered-reversion',
  },
  {
    id: 'H5-fade-extreme-tail',
    name: 'H5 · Extreme Tail Fade (|Δ| ≥ $0.15, Side $0.05–$0.35)',
    hypothesis: 'Larger jumps into tail prices ($0.05–$0.35) overreact more than mid-range moves and revert on passive fills.',
    isBaseline: false,
    family: 'tail-reversion',
  },
  {
    id: 'H6-favorite-carry',
    name: 'H6 · Favorite Carry (Last ≥ $0.70, Cooldown 24h)',
    hypothesis: 'Buying favorites (price ≥ $0.70, spread ≤ $0.08) captures slow resolution drift unless tail losses dominate.',
    isBaseline: false,
    family: 'carry',
  },
];

function round(x, d = 4) {
  if (!Number.isFinite(x)) return 0;
  const m = 10 ** d;
  return Math.round(x * m) / m;
}

/** Deterministic Mulberry32 PRNG (no Math.random anywhere). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Two-sided normal p-value approximation using Abramowitz & Stegun 7.1.26 erfc. */
export function normalTwoSidedP(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erfc = poly * Math.exp(-x * x);
  return Math.min(1, Math.max(0, erfc));
}

export function isTwoSided(pt) {
  if (!pt) return false;
  const [, , bid, ask] = pt;
  return Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0 && ask < 1 && ask >= bid;
}

export function sideQuote(pt, side) {
  const [, last, bid, ask] = pt;
  const two = isTwoSided(pt);
  const spread = two ? round(ask - bid, 4) : null;
  if (side === 'yes') {
    return {
      last: last > 0 && last < 1 ? last : null,
      bid: two ? bid : null,
      ask: two ? ask : null,
      mid: two ? round((bid + ask) / 2, 4) : null,
      spread,
      twoSided: two,
    };
  }
  return {
    last: last > 0 && last < 1 ? round(1 - last, 4) : null,
    bid: two ? round(1 - ask, 4) : null,
    ask: two ? round(1 - bid, 4) : null,
    mid: two ? round(1 - (bid + ask) / 2, 4) : null,
    spread,
    twoSided: two,
  };
}

/** Match the repo's exact reversion heuristic (`scripts/kalshi/lib.mjs`). */
function heuristicHighRoi(to, delta) {
  if (!(to > 0 && to < 1) || delta === 0) return false;
  const side = delta > 0 ? 'no' : 'yes';
  const fairYes = Math.min(0.99, Math.max(0.01, to - 0.35 * delta));
  const priceSide = side === 'yes' ? to : 1 - to;
  const fairSide = side === 'yes' ? fairYes : 1 - fairYes;
  const edge = fairSide - priceSide;
  const roi = priceSide > 0 ? edge / priceSide : 0;
  return priceSide > 0 && priceSide < 1 && edge >= 0.05 - 1e-9 && roi >= 0.25 - 1e-9;
}

/**
 * Simulate one trade under a chosen fill model.
 * Guarantees NO look-ahead for all `sameBar === false` fill models (entry index strictly > signal index).
 */
export function simulateTrade({
  pts,
  signalIdx,
  side,
  horizonBars,
  fillModel,
  ticker,
  eventTicker,
  topic,
  delta,
  contracts = CONTRACTS_PER_TRADE,
  resolution = null,
  holdToResolution = false,
}) {
  const entryIdx = fillModel.sameBar ? signalIdx : signalIdx + 1;
  if (entryIdx >= pts.length) return { skip: 'no_entry_bar' };
  const entryPt = pts[entryIdx];
  const sigPt = pts[signalIdx];
  if (!fillModel.sameBar && entryPt[0] <= sigPt[0]) return { skip: 'non_monotonic_ts' };

  const eq = sideQuote(entryPt, side);
  let entryPrice = null;
  if (fillModel.id === 'naive_signal_close') {
    entryPrice = eq.last;
  } else if (fillModel.id === 'next_bar_mid') {
    if (!eq.twoSided) return { skip: 'missing_two_sided_entry' };
    entryPrice = eq.mid;
  } else {
    if (!eq.twoSided) return { skip: 'missing_two_sided_entry' };
    entryPrice = Math.min(0.99, eq.ask + fillModel.slippage);
  }
  if (!(entryPrice > 0 && entryPrice < 1)) return { skip: 'invalid_entry_price' };

  let exitIdx = null;
  let exitTs = null;
  let exitPrice = null;
  let settledExit = false;

  if (holdToResolution && resolution && (resolution.result === 'yes' || resolution.result === 'no')) {
    const sv = resolution.result === 'yes' ? 1 : 0;
    exitPrice = side === 'yes' ? sv : 1 - sv;
    exitTs = resolution.resolvedAt || entryPt[0];
    settledExit = true;
  } else {
    exitIdx = entryIdx + horizonBars;
    if (exitIdx >= pts.length) return { skip: 'no_exit_bar' };
    const exitPt = pts[exitIdx];
    if (exitPt[0] <= entryPt[0]) return { skip: 'non_monotonic_exit' };
    exitTs = exitPt[0];
    const xq = sideQuote(exitPt, side);
    if (fillModel.id === 'naive_signal_close') {
      exitPrice = xq.last;
    } else if (fillModel.id === 'next_bar_mid') {
      if (!xq.twoSided) return { skip: 'missing_two_sided_exit' };
      exitPrice = xq.mid;
    } else {
      if (!xq.twoSided) return { skip: 'missing_two_sided_exit' };
      exitPrice = Math.max(0.01, xq.bid - fillModel.slippage);
    }
    if (!(exitPrice >= 0 && exitPrice <= 1)) return { skip: 'invalid_exit_price' };
  }

  const entryFee = fillModel.fees
    ? calcKalshiFee({ price: entryPrice, contracts, role: fillModel.role, ticker, rounding: 'cent' }).fee
    : 0;
  // Official Kalshi Fee Schedule (July 7, 2026): "There is no settlement fee."
  const exitFee = (fillModel.fees && !settledExit)
    ? calcKalshiFee({ price: exitPrice, contracts, role: fillModel.role, ticker, rounding: 'cent' }).fee
    : 0;

  const grossPnl = round((exitPrice - entryPrice) * contracts, 4);
  const totalFee = round(entryFee + exitFee, 4);
  const netPnl = round(grossPnl - totalFee, 4);

  return {
    trade: {
      ticker,
      eventTicker,
      topic: topic || 'unknown',
      side,
      signalTs: sigPt[0],
      entryTs: entryPt[0],
      exitTs,
      delta: round(delta, 4),
      entryPrice: round(entryPrice, 4),
      exitPrice: round(exitPrice, 4),
      entrySpread: eq.spread,
      contracts,
      costUsd: round(entryPrice * contracts, 4),
      grossPnl,
      feeUsd: totalFee,
      entryFeeUsd: entryFee,
      exitFeeUsd: exitFee,
      netPnl,
      netCentsPerContract: round((netPnl / contracts) * 100, 4),
      settledExit,
      sourceUrl: `https://external-api.demo.kalshi.co/trade-api/v2/markets/${encodeURIComponent(ticker)}`,
    },
  };
}

/**
 * Deterministic event-clustered bootstrap of mean net P&L per trade.
 * Preserves within-event correlation across multiple strikes/contracts.
 */
export function clusterBootstrapMean(trades, { iters = BOOTSTRAP_ITERS, seed = BOOTSTRAP_SEED } = {}) {
  const clusters = new Map();
  for (const t of trades) {
    const k = t.eventTicker || t.ticker;
    const prev = clusters.get(k) || { sum: 0, n: 0 };
    prev.sum += t.netPnl;
    prev.n += 1;
    clusters.set(k, prev);
  }
  const arr = [...clusters.values()];
  const k = arr.length;
  if (k === 0) return { clusterCount: 0, ci95Low: null, ci95High: null, stdErr: null, zScore: null, rawPValue: null };
  const totalSum = arr.reduce((s, c) => s + c.sum, 0);
  const totalN = arr.reduce((s, c) => s + c.n, 0);
  const mean = totalSum / totalN;
  if (k < 2) return { clusterCount: k, ci95Low: null, ci95High: null, stdErr: null, zScore: null, rawPValue: null };

  const rng = mulberry32(seed);
  const means = new Float64Array(iters);
  for (let b = 0; b < iters; b++) {
    let s = 0;
    let n = 0;
    for (let j = 0; j < k; j++) {
      const pick = arr[Math.floor(rng() * k)];
      s += pick.sum;
      n += pick.n;
    }
    means[b] = n > 0 ? s / n : 0;
  }
  means.sort();
  const lo = means[Math.floor(iters * 0.025)];
  const hi = means[Math.min(iters - 1, Math.floor(iters * 0.975))];
  let varSum = 0;
  for (let b = 0; b < iters; b++) varSum += (means[b] - mean) ** 2;
  const stdErr = Math.sqrt(varSum / Math.max(1, iters - 1));
  const zScore = stdErr > 1e-9 ? mean / stdErr : 0;
  const rawPValue = normalTwoSidedP(zScore);
  return {
    clusterCount: k,
    ci95Low: round(lo, 4),
    ci95High: round(hi, 4),
    stdErr: round(stdErr, 4),
    zScore: round(zScore, 3),
    rawPValue: round(rawPValue, 5),
  };
}

/** Summarize an array of simulated trades with full robustness diagnostics. */
export function summarizeTrades(trades, { seed = BOOTSTRAP_SEED } = {}) {
  const n = trades.length;
  const byEvent = new Map();
  let grossPnl = 0;
  let fees = 0;
  let netPnl = 0;
  let wins = 0;
  let winSum = 0;
  let lossSum = 0;
  let eq = 0;
  let peak = 0;
  let maxDd = 0;
  const ordered = [...trades].sort((a, b) => a.entryTs - b.entryTs || a.ticker.localeCompare(b.ticker));
  const markets = new Set();
  for (const t of ordered) {
    markets.add(t.ticker);
    grossPnl += t.grossPnl;
    fees += t.feeUsd;
    netPnl += t.netPnl;
    if (t.netPnl > 0) { wins++; winSum += t.netPnl; }
    else if (t.netPnl < 0) { lossSum += Math.abs(t.netPnl); }
    eq += t.netPnl;
    if (eq > peak) peak = eq;
    const dd = peak - eq;
    if (dd > maxDd) maxDd = dd;
    const ek = t.eventTicker || t.ticker;
    byEvent.set(ek, (byEvent.get(ek) || 0) + t.netPnl);
  }
  const eventPnls = [...byEvent.entries()].sort((a, b) => b[1] - a[1]);
  const eventCount = eventPnls.length;
  const withoutBestEvent = eventCount >= 2 ? round(netPnl - eventPnls[0][1], 4) : null;
  const withoutWorstEvent = eventCount >= 2 ? round(netPnl - eventPnls[eventCount - 1][1], 4) : null;
  const topEventTicker = eventCount ? eventPnls[0][0] : null;
  const topEventPnl = eventCount ? round(eventPnls[0][1], 4) : null;
  const boot = clusterBootstrapMean(trades, { seed });

  const byTopic = {};
  for (const t of ordered) {
    const g = byTopic[t.topic] || (byTopic[t.topic] = { trades: 0, netPnl: 0, grossPnl: 0, fees: 0, wins: 0 });
    g.trades++; g.netPnl += t.netPnl; g.grossPnl += t.grossPnl; g.fees += t.feeUsd; if (t.netPnl > 0) g.wins++;
  }
  for (const v of Object.values(byTopic)) {
    v.netPnl = round(v.netPnl, 4);
    v.grossPnl = round(v.grossPnl, 4);
    v.fees = round(v.fees, 4);
    v.winRate = v.trades ? round(v.wins / v.trades, 4) : null;
  }

  return {
    trades: n,
    uniqueMarkets: markets.size,
    eventClusters: eventCount,
    sampleAdequate200: eventCount >= MIN_INDEPENDENT_EVENTS_GATE,
    grossPnl: round(grossPnl, 2),
    fees: round(fees, 2),
    netPnl: round(netPnl, 2),
    avgNetUsd: n ? round(netPnl / n, 4) : null,
    avgNetCentsPerContract: n ? round((netPnl / (n * CONTRACTS_PER_TRADE)) * 100, 3) : null,
    winRate: n ? round(wins / n, 4) : null,
    profitFactor: lossSum > 0 ? round(winSum / lossSum, 3) : (winSum > 0 ? null : 0),
    maxDrawdownUsd: round(maxDd, 2),
    withoutBestEvent,
    withoutWorstEvent,
    topEventTicker,
    topEventPnl,
    bootstrap: boot,
    byTopic,
  };
}

/** Apply Holm-Bonferroni step-down adjustment across an array of raw p-values. */
export function holmAdjust(items) {
  const indexed = items.map((p, idx) => ({ p: p == null ? 1 : p, idx })).sort((a, b) => a.p - b.p);
  const m = indexed.length;
  const out = new Array(m).fill(1);
  let runningMax = 0;
  for (let i = 0; i < m; i++) {
    const adj = Math.min(1, indexed[i].p * (m - i));
    runningMax = Math.max(runningMax, adj);
    out[indexed[i].idx] = round(runningMax, 5);
  }
  return out;
}

/** Audit orderbook depth for C=10, 50, 100 taker YES buys (walking resting NO bids). */
export function auditOrderbooks(orderbooksObj) {
  const entries = Object.entries(orderbooksObj || {});
  let twoSided = 0;
  let oneSided = 0;
  let empty = 0;
  const spreads = [];
  const sizes = [10, 50, 100];
  const capacity = {};
  for (const sz of sizes) capacity[sz] = { fillable: 0, total: entries.length, slippageSumCents: 0, slipCount: 0 };

  const sampleBooks = [];
  for (const [ticker, ob] of entries) {
    const yesBids = [...(ob.yesBids || [])].filter((x) => x.price > 0 && x.price < 1 && x.count > 0).sort((a, b) => b.price - a.price);
    const noBids = [...(ob.noBids || [])].filter((x) => x.price > 0 && x.price < 1 && x.count > 0).sort((a, b) => b.price - a.price);
    if (!yesBids.length && !noBids.length) empty++;
    else if (yesBids.length && noBids.length) {
      twoSided++;
      const bestYesAsk = round(1 - noBids[0].price, 4);
      const spread = round(bestYesAsk - yesBids[0].price, 4);
      if (spread >= 0) spreads.push(spread);
    } else oneSided++;

    // YES ask ladder derived from NO bids sorted ascending by implied YES ask price.
    const yesAsks = noBids.map((n) => ({ price: round(1 - n.price, 4), count: n.count })).sort((a, b) => a.price - b.price);
    const totalYesAskDepth = round(yesAsks.reduce((s, l) => s + l.count, 0), 2);
    const totalYesBidDepth = round(yesBids.reduce((s, l) => s + l.count, 0), 2);
    const bestAsk = yesAsks.length ? yesAsks[0].price : null;
    const bestBid = yesBids.length ? yesBids[0].price : null;

    const fillMap = {};
    for (const sz of sizes) {
      let rem = sz;
      let cost = 0;
      for (const lvl of yesAsks) {
        const take = Math.min(rem, lvl.count);
        cost += take * lvl.price;
        rem -= take;
        if (rem <= 1e-9) break;
      }
      if (rem <= 1e-9 && bestAsk != null) {
        const vwap = cost / sz;
        const slipCents = (vwap - bestAsk) * 100;
        capacity[sz].fillable++;
        capacity[sz].slippageSumCents += slipCents;
        capacity[sz].slipCount++;
        fillMap[sz] = { filled: true, vwap: round(vwap, 4), slipCents: round(slipCents, 3) };
      } else {
        fillMap[sz] = { filled: false, shortBy: round(rem, 2) };
      }
    }
    sampleBooks.push({
      ticker,
      state: (!yesBids.length && !noBids.length) ? 'empty' : (yesBids.length && noBids.length ? 'two_sided' : 'one_sided'),
      bestYesBid: bestBid,
      bestYesAsk: bestAsk,
      spread: (bestBid != null && bestAsk != null) ? round(bestAsk - bestBid, 4) : null,
      yesBidDepth: totalYesBidDepth,
      yesAskDepth: totalYesAskDepth,
      fill10: fillMap[10],
      fill100: fillMap[100],
      sourceUrl: ob.source_url || `https://external-api.demo.kalshi.co/trade-api/v2/markets/${encodeURIComponent(ticker)}/orderbook`,
    });
  }

  spreads.sort((a, b) => a - b);
  const pct = (q) => spreads.length ? spreads[Math.min(spreads.length - 1, Math.floor(q * spreads.length))] : null;
  const capacitySummary = {};
  for (const sz of sizes) {
    const c = capacity[sz];
    capacitySummary[sz] = {
      fillable: c.fillable,
      total: c.total,
      fillRate: c.total ? round(c.fillable / c.total, 4) : 0,
      avgWalkSlipCents: c.slipCount ? round(c.slippageSumCents / c.slipCount, 3) : null,
    };
  }
  sampleBooks.sort((a, b) => (b.yesBidDepth + b.yesAskDepth) - (a.yesBidDepth + a.yesAskDepth));

  return {
    total: entries.length,
    twoSided,
    oneSided,
    empty,
    twoSidedRate: entries.length ? round(twoSided / entries.length, 4) : 0,
    medianSpread: pct(0.5),
    p75Spread: pct(0.75),
    p90Spread: pct(0.9),
    capacity: capacitySummary,
    books: sampleBooks,
  };
}

/** Audit multi-basis duplicate alerts (same ticker + same timestamp). */
export function auditAlerts(alertsArr) {
  const arr = alertsArr || [];
  const byKey = new Map();
  const byOrigin = {};
  for (const a of arr) {
    const key = `${a.ticker}|${a.ts}`;
    const list = byKey.get(key) || [];
    list.push(a.basis || a.origin || 'unknown');
    byKey.set(key, list);
    const o = a.origin || a.basis || 'unknown';
    byOrigin[o] = (byOrigin[o] || 0) + 1;
  }
  const duplicates = [];
  for (const [k, bases] of byKey.entries()) {
    if (bases.length > 1) {
      const [ticker, tsStr] = k.split('|');
      duplicates.push({ ticker, ts: Number(tsStr), iso: new Date(Number(tsStr) * 1000).toISOString(), bases });
    }
  }
  return {
    totalAlerts: arr.length,
    uniqueTickerTs: byKey.size,
    duplicatePairs: duplicates.length,
    inflationPct: byKey.size ? round(((arr.length - byKey.size) / byKey.size) * 100, 1) : 0,
    byOrigin,
    sampleDuplicates: duplicates.slice(0, 10),
  };
}

/** Reconcile the collector's live paper ledger with exact official Kalshi fees & concentration. */
export function auditLivePortfolio(portfolio) {
  const closed = portfolio.closedTrades || [];
  const open = portfolio.openPositions || [];
  let totalGrossClosed = 0;
  let totalTakerFeesCent = 0;
  let totalTakerFeesCenticent = 0;
  let totalMakerFeesCent = 0;
  const closedRows = closed.map((t) => {
    const fc = calcKalshiFee({ price: t.entryPrice, contracts: t.contracts, role: 'taker', ticker: t.ticker, rounding: 'cent' });
    const fcc = calcKalshiFee({ price: t.entryPrice, contracts: t.contracts, role: 'taker', ticker: t.ticker, rounding: 'centicent' });
    const fm = calcKalshiFee({ price: t.entryPrice, contracts: t.contracts, role: 'maker', ticker: t.ticker, rounding: 'cent' });
    totalGrossClosed += t.pnl;
    totalTakerFeesCent += fc.fee;
    totalTakerFeesCenticent += fcc.fee;
    totalMakerFeesCent += fm.fee;
    return {
      strategy: t.strategy,
      ticker: t.ticker,
      eventTicker: t.event_ticker,
      side: t.side,
      contracts: t.contracts,
      entryPrice: t.entryPrice,
      resolution: t.resolution,
      grossPnl: round(t.pnl, 2),
      takerFeeCent: fc.fee,
      takerFeeCenticent: fcc.fee,
      makerFeeCent: fm.fee,
      netAfterTakerFee: round(t.pnl - fc.fee, 2),
      netAfterMakerFee: round(t.pnl - fm.fee, 2),
      feeScheduleDefault: fc.defaultSchedule,
      sourceUrl: t.source_url || `https://external-api.demo.kalshi.co/trade-api/v2/markets/${encodeURIComponent(t.ticker)}`,
    };
  });

  const eventCounts = new Map();
  const topicCounts = new Map();
  let totalOpenCost = 0;
  for (const p of open) {
    const ek = p.event_ticker || p.ticker;
    const prev = eventCounts.get(ek) || { eventTicker: ek, topic: p.topic || 'unknown', positions: 0, cost: 0 };
    prev.positions += 1;
    prev.cost += p.cost || 0;
    eventCounts.set(ek, prev);
    topicCounts.set(p.topic || 'unknown', (topicCounts.get(p.topic || 'unknown') || 0) + 1);
    totalOpenCost += p.cost || 0;
  }
  const topEvents = [...eventCounts.values()]
    .map((e) => ({ ...e, cost: round(e.cost, 2), shareOfPositions: open.length ? round(e.positions / open.length, 4) : 0, shareOfCost: totalOpenCost ? round(e.cost / totalOpenCost, 4) : 0 }))
    .sort((a, b) => b.positions - a.positions || b.cost - a.cost);
  const top3PositionsShare = open.length ? round(topEvents.slice(0, 3).reduce((s, e) => s + e.positions, 0) / open.length, 4) : 0;

  return {
    closedCount: closed.length,
    openCount: open.length,
    totalOpenCost: round(totalOpenCost, 2),
    grossRealizedPnl: round(totalGrossClosed, 2),
    takerFeesCent: round(totalTakerFeesCent, 2),
    takerFeesCenticent: round(totalTakerFeesCenticent, 4),
    makerFeesCent: round(totalMakerFeesCent, 2),
    netRealizedAfterTakerFees: round(totalGrossClosed - totalTakerFeesCent, 2),
    netRealizedAfterMakerFees: round(totalGrossClosed - totalMakerFeesCent, 2),
    roundingGapUsd: round(totalTakerFeesCent - totalTakerFeesCenticent, 4),
    top3EventShareOfOpenPositions: top3PositionsShare,
    topOpenEvents: topEvents.slice(0, 8),
    openByTopic: Object.fromEntries(topicCounts.entries()),
    closedRows,
  };
}

function auditResolutions(resolutionsArr) {
  const arr = resolutionsArr || [];
  let yes = 0;
  let no = 0;
  const byTopic = {};
  for (const r of arr) {
    if (r.result === 'yes') yes++;
    else if (r.result === 'no') no++;
    const tp = r.topic || 'unknown';
    const g = byTopic[tp] || (byTopic[tp] = { yes: 0, no: 0, total: 0 });
    g.total++;
    if (r.result === 'yes') g.yes++;
    else if (r.result === 'no') g.no++;
  }
  for (const g of Object.values(byTopic)) g.noRate = g.total ? round(g.no / g.total, 4) : null;
  return {
    total: arr.length,
    yes,
    no,
    noRate: arr.length ? round(no / arr.length, 4) : null,
    byTopic,
  };
}

/** Generate candidate signals from a single market's tick history. */
function collectSignals(ticker, pts, meta) {
  const signals = {
    'H0-random-matched': [],
    'H1-fade-raw': [],
    'H2-momentum-raw': [],
    'H3-model-high-roi': [],
    'H4-fade-tight-spread': [],
    'H5-fade-extreme-tail': [],
    'H6-favorite-carry': [],
  };
  const randRng = mulberry32(BOOTSTRAP_SEED ^ [...ticker].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261));
  let lastFavTs = -Infinity;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const pLast = prev[1];
    const cLast = cur[1];
    if (pLast > 0 && cLast > 0 && pLast < 1 && cLast < 1) {
      const delta = round(cLast - pLast, 4);
      const absD = Math.abs(delta);
      if (absD >= 0.10 - 1e-9) {
        const fadeSide = delta > 0 ? 'no' : 'yes';
        const momSide = delta > 0 ? 'yes' : 'no';
        const randSide = randRng() < 0.5 ? 'yes' : 'no';
        signals['H0-random-matched'].push({ i, side: randSide, delta });
        signals['H1-fade-raw'].push({ i, side: fadeSide, delta });
        signals['H2-momentum-raw'].push({ i, side: momSide, delta });
        if (heuristicHighRoi(cLast, delta)) {
          signals['H3-model-high-roi'].push({ i, side: fadeSide, delta });
        }
        // Check entry-bar spread (at i+1 if available) for H4 tight-spread gate.
        const nextPt = pts[i + 1];
        if (nextPt && isTwoSided(nextPt) && (nextPt[3] - nextPt[2]) <= 0.08 + 1e-9) {
          signals['H4-fade-tight-spread'].push({ i, side: fadeSide, delta });
        }
        const sidePrice = fadeSide === 'yes' ? cLast : 1 - cLast;
        if (absD >= 0.15 - 1e-9 && sidePrice >= 0.05 && sidePrice <= 0.35) {
          signals['H5-fade-extreme-tail'].push({ i, side: fadeSide, delta });
        }
      }
    }
    // H6: Favorite carry (cooldown 24h per market to prevent stacking every hour).
    if (cLast >= 0.70 && cLast < 0.99 && isTwoSided(cur) && (cur[3] - cur[2]) <= 0.08 + 1e-9 && (cur[0] - lastFavTs) >= 86400) {
      signals['H6-favorite-carry'].push({ i, side: 'yes', delta: 0 });
      lastFavTs = cur[0];
    }
  }
  return signals;
}

export function runFullAnalysis(data) {
  const { ticksObj, marketsArr, alertsObj, orderbooksObj, resolutionsObj, portfolioObj } = data;
  const ticks = ticksObj.ticks || {};
  const marketsByTk = new Map((marketsArr || []).map((m) => [m.ticker, m]));
  const resByTk = new Map(((resolutionsObj && resolutionsObj.resolutions) || []).map((r) => [r.ticker, r]));

  // Derive split timestamp across all observed |Δ| >= $0.10 events for strict chronological walk-forward.
  const allSwingTs = [];
  let totalPoints = 0;
  let twoSidedPoints = 0;
  let minTs = Infinity;
  let maxTs = -Infinity;
  const eventSet = new Set();
  const topicMarketCount = {};
  const perMarketSignals = {};

  for (const [ticker, rawPts] of Object.entries(ticks)) {
    const pts = [...rawPts].sort((a, b) => a[0] - b[0]);
    const meta = marketsByTk.get(ticker) || null;
    const res = resByTk.get(ticker) || null;
    const eventTicker = (meta && meta.event_ticker) || (res && res.event_ticker) || ticker.split('-').slice(0, 2).join('-');
    const topic = (meta && meta.topic) || (res && res.topic) || 'unmatched';
    eventSet.add(eventTicker);
    topicMarketCount[topic] = (topicMarketCount[topic] || 0) + 1;
    totalPoints += pts.length;
    for (const pt of pts) {
      if (pt[0] < minTs) minTs = pt[0];
      if (pt[0] > maxTs) maxTs = pt[0];
      if (isTwoSided(pt)) twoSidedPoints++;
    }
    const sigs = collectSignals(ticker, pts, meta);
    perMarketSignals[ticker] = { pts, meta, res, eventTicker, topic, sigs };
    for (const s of sigs['H1-fade-raw']) allSwingTs.push(pts[s.i][0]);
  }
  allSwingTs.sort((a, b) => a - b);
  const splitTs = allSwingTs.length ? allSwingTs[Math.floor(allSwingTs.length / 2)] : 0;

  // Evaluate every strategy × fill model at DEFAULT_HORIZON_BARS (3 bars ≈ 3 hours).
  const resultsMatrix = {};
  const equitySeries = {};
  for (const st of STRATEGIES) {
    resultsMatrix[st.id] = {};
    for (const fm of FILL_MODELS) {
      const trades = [];
      const skips = {};
      for (const [ticker, pack] of Object.entries(perMarketSignals)) {
        for (const sig of pack.sigs[st.id] || []) {
          const out = simulateTrade({
            pts: pack.pts,
            signalIdx: sig.i,
            side: sig.side,
            horizonBars: DEFAULT_HORIZON_BARS,
            fillModel: fm,
            ticker,
            eventTicker: pack.eventTicker,
            topic: pack.topic,
            delta: sig.delta,
            resolution: pack.res,
            holdToResolution: false,
          });
          if (out.skip) skips[out.skip] = (skips[out.skip] || 0) + 1;
          else trades.push(out.trade);
        }
      }
      const inSample = trades.filter((t) => t.signalTs <= splitTs);
      const outOfSample = trades.filter((t) => t.signalTs > splitTs);
      resultsMatrix[st.id][fm.id] = {
        full: summarizeTrades(trades, { seed: BOOTSTRAP_SEED + 1 }),
        inSample: summarizeTrades(inSample, { seed: BOOTSTRAP_SEED + 2 }),
        outOfSample: summarizeTrades(outOfSample, { seed: BOOTSTRAP_SEED + 3 }),
        skips,
      };
      if (fm.id === 'next_bar_ask' || fm.id === 'next_bar_mid' || fm.id === 'naive_signal_close') {
        const sorted = [...trades].sort((a, b) => a.entryTs - b.entryTs || a.ticker.localeCompare(b.ticker));
        let cum = 0;
        equitySeries[`${st.id}|${fm.id}`] = sorted.map((t) => {
          cum = round(cum + t.netPnl, 2);
          return { ts: t.entryTs, iso: new Date(t.entryTs * 1000).toISOString(), cumNetUsd: cum, ticker: t.ticker };
        });
      }
    }
  }

  // Holm-Bonferroni adjustment across non-baseline strategies on next_bar_ask (realistic taker) & next_bar_mid (maker).
  const nonBase = STRATEGIES.filter((s) => !s.isBaseline);
  for (const fmId of ['next_bar_ask', 'next_bar_mid', 'next_bar_ask_plus_2c']) {
    const rawPs = nonBase.map((s) => resultsMatrix[s.id][fmId].full.bootstrap.rawPValue);
    const adjPs = holmAdjust(rawPs);
    nonBase.forEach((s, idx) => {
      resultsMatrix[s.id][fmId].full.bootstrap.holmPValue = adjPs[idx];
    });
  }

  // Horizon sensitivity curve (1, 2, 3, 6, 12 bars + settlement) for H1, H2, H4, H5 on next_bar_ask & next_bar_mid.
  const horizons = [1, 2, 3, 6, 12, 'settlement'];
  const horizonCurves = {};
  for (const stId of ['H1-fade-raw', 'H2-momentum-raw', 'H4-fade-tight-spread', 'H5-fade-extreme-tail', 'H6-favorite-carry']) {
    horizonCurves[stId] = {};
    for (const fmId of ['next_bar_mid', 'next_bar_ask']) {
      const fm = FILL_MODELS.find((x) => x.id === fmId);
      horizonCurves[stId][fmId] = horizons.map((h) => {
        const trades = [];
        for (const [ticker, pack] of Object.entries(perMarketSignals)) {
          for (const sig of pack.sigs[stId] || []) {
            if (h === 'settlement' && !pack.res) continue;
            const out = simulateTrade({
              pts: pack.pts,
              signalIdx: sig.i,
              side: sig.side,
              horizonBars: h === 'settlement' ? 0 : h,
              fillModel: fm,
              ticker,
              eventTicker: pack.eventTicker,
              topic: pack.topic,
              delta: sig.delta,
              resolution: pack.res,
              holdToResolution: h === 'settlement',
            });
            if (out.trade) trades.push(out.trade);
          }
        }
        const sum = summarizeTrades(trades, { seed: BOOTSTRAP_SEED + 7 });
        return {
          horizon: h,
          trades: sum.trades,
          events: sum.eventClusters,
          netPnl: sum.netPnl,
          avgNetCents: sum.avgNetCentsPerContract,
          winRate: sum.winRate,
          fees: sum.fees,
        };
      });
    }
  }

  // Automated verdict gate per strategy (strictly anti-overfitting).
  const verdicts = nonBase.map((st) => {
    const taker = resultsMatrix[st.id].next_bar_ask;
    const slip2 = resultsMatrix[st.id].next_bar_ask_plus_2c;
    const checks = {
      oosPositiveTaker: taker.outOfSample.netPnl > 0,
      oosPositiveSlip2c: slip2.outOfSample.netPnl > 0,
      clusterCiAboveZero: taker.full.bootstrap.ci95Low != null && taker.full.bootstrap.ci95Low > 0,
      holmSignificant: taker.full.bootstrap.holmPValue != null && taker.full.bootstrap.holmPValue < 0.05,
      survivesLeaveOneOut: taker.full.withoutBestEvent != null && taker.full.withoutBestEvent > 0,
      sampleAdequate200Events: taker.full.eventClusters >= MIN_INDEPENDENT_EVENTS_GATE,
    };
    const passed = Object.values(checks).filter(Boolean).length;
    const verdict = passed === 6
      ? 'PASS'
      : (!checks.oosPositiveTaker && taker.full.netPnl < 0 ? 'FAIL' : 'INCONCLUSIVE');
    return { id: st.id, name: st.name, verdict, checksPassed: passed, checksTotal: 6, checks };
  });

  // Fee curve comparison for 10 contracts across prices.
  const feeCurve = PDF_GENERAL_TABLE_100.map((row) => ({
    price: row.price,
    takerFee10: calcKalshiFee({ price: row.price, contracts: 10, role: 'taker', ticker: 'KXBTCD-SAMPLE', rounding: 'cent' }).fee,
    makerFee10_M1: calcKalshiFee({ price: row.price, contracts: 10, role: 'maker', ticker: 'KXAAAGASM-SAMPLE', rounding: 'cent' }).fee,
    makerFee10_M0: calcKalshiFee({ price: row.price, contracts: 10, role: 'maker', ticker: 'KXBTCD-SAMPLE', rounding: 'cent' }).fee,
    zeroFeeSeries10: calcKalshiFee({ price: row.price, contracts: 10, role: 'taker', ticker: 'KXBTCY-SAMPLE', rounding: 'cent' }).fee,
    roundTripTakerCentsPerContract: round((calcKalshiFee({ price: row.price, contracts: 100, role: 'taker', ticker: 'KXBTCD-SAMPLE', rounding: 'cent' }).fee * 2) / 100 * 100, 2),
  }));

  // Dataset fee-tier breakdown (how many tick markets are 0-fee vs maker-fee M=1 vs default).
  const feeTierCounts = { zeroFee: 0, makerAndTakerM1: 0, defaultTakerOnly: 0 };
  for (const tk of Object.keys(ticks)) {
    const cfg = getSeriesFeeConfig(tk);
    if (cfg.takerM === 0 && cfg.makerM === 0) feeTierCounts.zeroFee++;
    else if (cfg.makerM === 1) feeTierCounts.makerAndTakerM1++;
    else feeTierCounts.defaultTakerOnly++;
  }

  // Apples-to-apples matched cohort: evaluate naive_signal_close, next_bar_mid, and next_bar_ask*
  // on the EXACT same (ticker, signalTs) entries that pass two-sided quote requirements,
  // eliminating sample-composition mismatch from skipped illiquid bars.
  const matchedCohort = {};
  for (const st of STRATEGIES) {
    const takerPack = resultsMatrix[st.id].next_bar_ask;
    const eligibleKeys = new Set();
    for (const [ticker, pack] of Object.entries(perMarketSignals)) {
      for (const sig of pack.sigs[st.id] || []) {
        const probe = simulateTrade({
          pts: pack.pts,
          signalIdx: sig.i,
          side: sig.side,
          horizonBars: DEFAULT_HORIZON_BARS,
          fillModel: FILL_MODELS.find((x) => x.id === 'next_bar_ask'),
          ticker,
          eventTicker: pack.eventTicker,
          topic: pack.topic,
          delta: sig.delta,
          resolution: pack.res,
          holdToResolution: false,
        });
        if (probe.trade) eligibleKeys.add(`${ticker}|${probe.trade.signalTs}`);
      }
    }
    matchedCohort[st.id] = {};
    for (const fm of FILL_MODELS) {
      const trades = [];
      for (const [ticker, pack] of Object.entries(perMarketSignals)) {
        for (const sig of pack.sigs[st.id] || []) {
          const k = `${ticker}|${pack.pts[sig.i][0]}`;
          if (!eligibleKeys.has(k)) continue;
          const out = simulateTrade({
            pts: pack.pts,
            signalIdx: sig.i,
            side: sig.side,
            horizonBars: DEFAULT_HORIZON_BARS,
            fillModel: fm,
            ticker,
            eventTicker: pack.eventTicker,
            topic: pack.topic,
            delta: sig.delta,
            resolution: pack.res,
            holdToResolution: false,
          });
          if (out.trade) trades.push(out.trade);
        }
      }
      matchedCohort[st.id][fm.id] = summarizeTrades(trades, { seed: BOOTSTRAP_SEED + 19 });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    sourceSnapshotIso: new Date((ticksObj.generatedAt || 0) * 1000).toISOString(),
    feeScheduleVersion: FEE_SCHEDULE_VERSION,
    feeSources: { pdf: FEE_SCHEDULE_PDF_URL, web: FEE_SCHEDULE_WEB_URL },
    parameters: {
      contractsPerTrade: CONTRACTS_PER_TRADE,
      defaultHorizonBars: DEFAULT_HORIZON_BARS,
      bootstrapIters: BOOTSTRAP_ITERS,
      bootstrapSeed: BOOTSTRAP_SEED,
      minIndependentEventsGate: MIN_INDEPENDENT_EVENTS_GATE,
      walkForwardSplitTs: splitTs,
      walkForwardSplitIso: splitTs ? new Date(splitTs * 1000).toISOString() : null,
    },
    dataset: {
      tickMarkets: Object.keys(ticks).length,
      totalPoints,
      twoSidedPoints,
      nonTwoSidedPoints: totalPoints - twoSidedPoints,
      uniqueEventClusters: eventSet.size,
      swingsGe10c: allSwingTs.length,
      timeStartIso: Number.isFinite(minTs) ? new Date(minTs * 1000).toISOString() : null,
      timeEndIso: Number.isFinite(maxTs) ? new Date(maxTs * 1000).toISOString() : null,
      marketsByTopic: topicMarketCount,
      feeTierCounts,
    },
    strategies: STRATEGIES,
    fillModels: FILL_MODELS,
    matrix: resultsMatrix,
    matchedCohort,
    equitySeries,
    horizonCurves,
    verdicts,
    feeCurve,
    audits: {
      orderbooks: auditOrderbooks(orderbooksObj.orderbooks),
      alerts: auditAlerts(alertsObj.alerts),
      livePortfolio: auditLivePortfolio(portfolioObj),
      resolutions: auditResolutions(resolutionsObj.resolutions),
    },
    v2DryRun: runOfflineDryRun(),
  };
}

function loadRepoDatasets() {
  const rd = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  return {
    ticksObj: rd('docs/kalshi-live/data/ticks.json'),
    marketsArr: rd('data/live/markets.json'),
    alertsObj: rd('data/live/alerts.json'),
    orderbooksObj: rd('data/live/orderbooks.json'),
    resolutionsObj: rd('data/live/resolutions.json'),
    portfolioObj: rd('data/live/portfolio.json'),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const res = runFullAnalysis(loadRepoDatasets());
  const outPath = path.join(__dirname, 'results.json');
  fs.writeFileSync(outPath, JSON.stringify(res, null, 2));
  console.log('=== Zencoryx1 Hypothesis Lab Summary ===');
  console.log(`Dataset: ${res.dataset.tickMarkets} markets | ${res.dataset.totalPoints} pts | ${res.dataset.uniqueEventClusters} events | ${res.dataset.swingsGe10c} swings >= $0.10`);
  console.log(`Walk-forward split: ${res.parameters.walkForwardSplitIso}`);
  console.log(`Alert audit: ${res.audits.alerts.totalAlerts} raw -> ${res.audits.alerts.uniqueTickerTs} unique (${res.audits.alerts.duplicatePairs} multi-basis dupes)`);
  console.log(`Orderbook audit: ${res.audits.orderbooks.twoSided}/${res.audits.orderbooks.total} two-sided | ${res.audits.orderbooks.empty} empty | med spread $${res.audits.orderbooks.medianSpread}`);
  console.log(`Live portfolio (closed=${res.audits.livePortfolio.closedCount}): gross $${res.audits.livePortfolio.grossRealizedPnl} | taker fees $${res.audits.livePortfolio.takerFeesCent} | net $${res.audits.livePortfolio.netRealizedAfterTakerFees}`);
  console.log(`Resolutions: ${res.audits.resolutions.total} (${res.audits.resolutions.no} NO / ${res.audits.resolutions.yes} YES)`);
  console.log('\n--- 3-bar Horizon: Naive Close vs Next-Bar Mid (Maker) vs Next-Bar Ask (Taker) ---');
  for (const s of res.strategies) {
    const naive = res.matrix[s.id].naive_signal_close.full;
    const mid = res.matrix[s.id].next_bar_mid.full;
    const ask = res.matrix[s.id].next_bar_ask.full;
    const oos = res.matrix[s.id].next_bar_ask.outOfSample;
    console.log(
      `${s.id.padEnd(22)} n=${String(ask.trades).padStart(3)} ev=${String(ask.eventClusters).padStart(2)} | naive=$${String(naive.netPnl).padStart(6)} | mid=$${String(mid.netPnl).padStart(6)} | taker=$${String(ask.netPnl).padStart(6)} | OOS_taker=$${String(oos.netPnl).padStart(6)} | fee=$${ask.fees}`,
    );
  }
  console.log('\n--- Verdicts ---');
  for (const v of res.verdicts) {
    console.log(`${v.id.padEnd(22)} ${v.verdict.padEnd(12)} (${v.checksPassed}/${v.checksTotal})`, JSON.stringify(v.checks));
  }
  console.log(`\nWrote ${outPath}`);
}
