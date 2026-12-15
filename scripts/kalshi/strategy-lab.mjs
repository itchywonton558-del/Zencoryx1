#!/usr/bin/env node
/**
 * Kalshi Demo Strategy Hypothesis Lab & 7-Axis Robustness Critique Engine.
 *
 * Strictly causal, deterministic, and zero-look-ahead:
 *   - Reads real observations from data/live/ (engine-state.json, alerts.json,
 *     markets.json, orderbooks.json, portfolio.json, resolutions.json).
 *   - Compares 4 legacy baselines (H0–H3) against 3 falsifiable challenger
 *     hypotheses (H4–H6) that add liquidity/flicker filters, official Kalshi
 *     taker/maker fees (July 7, 2026 fee schedule), executable bid/ask fills,
 *     risk-managed exits, and event-cluster caps.
 *   - Runs a 7-axis robustness critique battery on EVERY strategy:
 *       1. Fee stress (0x, 0.25x maker, 1.0x official taker, 1.5x, 2.0x)
 *       2. Spread & adverse slippage stress (mid, crossing, +1c, +2c, +5c/leg)
 *       3. Illiquid-flicker & spread-gate ablation
 *       4. Execution latency stress (t0 vs next-observation fill)
 *       5. Event-cluster concentration (HHI, Effective N, top-event & crypto share)
 *       6. Parameter sensitivity grid (4x4 retrace x maxSpread net of fees)
 *       7. Statistical power, Wilson 95% CI, seeded bootstrap CI, random-direction
 *          placebo test, and chronological 60/40 in-sample / out-of-sample split.
 *
 * Official sources:
 *   Fee schedule (July 7, 2026): https://kalshi.com/docs/kalshi-fee-schedule.pdf
 *   Per-series fees:             https://kalshi.com/fee-schedule
 *   Fee rounding:                https://docs.kalshi.com/getting_started/fee_rounding
 *   Calibration research:        https://kalshi.com/research/kalshi-research-calibration.pdf
 *   Orderbook endpoint:          https://docs.kalshi.com/api-reference/market/get-market-orderbook
 *   Candlesticks endpoint:       https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *
 * Usage:
 *   node scripts/kalshi/strategy-lab.mjs
 *   node scripts/kalshi/strategy-lab.mjs --data data/live --out data/live/strategy-lab.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  num,
  round,
  clamp,
  modelScore,
  kalshiFee,
  classifyAlertQuality,
  seriesFromTicker,
  SERIES_FEE_OVERRIDES,
} from './lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

export const HYPOTHESES = Object.freeze([
  {
    id: 'H0-swing-reversion',
    legacyId: 'swing-reversion',
    name: 'Legacy Swing Reversion (Naive Baseline)',
    group: 'baseline',
    tradeType: 'mean-reversion',
    thesis: 'Unfiltered ≥$0.10 swings overreact and revert 100% by binary settlement.',
    falsification: 'Fails if net P&L ≤ 0 after official taker fees, crossing spreads, or removing dead-book flickers.',
    entryRule: 'Every ≥$0.10 swing; buy cheaper side at quoted ask; NO spread/flicker/event cap.',
    exitRule: 'Hold to resolution',
    feeMode: 'none',
    sourceUrl: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
    cfg: { kind: 'reversion', minAbsDelta: 0.10, maxAbsDelta: 1.0, maxSpread: 1.0, requireTwoSided: false, minPrice: 0.01, maxPrice: 0.99, minVolume: 0, maxOpenPerEvent: 99, maxOpen: 12, contracts: 10, takeProfit: null, stopLoss: null, maxHoldSec: null, highRoiOnly: false, retrace: 0.35, edgeMin: 0.05, roiMin: 0.25 },
  },
  {
    id: 'H1-model-high-roi',
    legacyId: 'model-high-roi',
    name: 'Legacy High-ROI Heuristic (Naive Baseline)',
    group: 'baseline',
    tradeType: 'model-selected',
    thesis: 'Reversion heuristic (edge ≥$0.05, ROI ≥25%) isolates high-EV fades.',
    falsification: 'Fails if high-ROI selections are dominated by extreme 1¢↔97¢ dead-book flickers or lose money net of fees.',
    entryRule: '≥$0.10 swing with edge ≥$0.05 & ROI ≥25%; NO liquidity/flicker filter.',
    exitRule: 'Hold to resolution',
    feeMode: 'none',
    sourceUrl: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
    cfg: { kind: 'reversion', minAbsDelta: 0.10, maxAbsDelta: 1.0, maxSpread: 1.0, requireTwoSided: false, minPrice: 0.01, maxPrice: 0.99, minVolume: 0, maxOpenPerEvent: 99, maxOpen: 12, contracts: 10, takeProfit: null, stopLoss: null, maxHoldSec: null, highRoiOnly: true, retrace: 0.35, edgeMin: 0.05, roiMin: 0.25 },
  },
  {
    id: 'H2-momentum',
    legacyId: 'momentum',
    name: 'Legacy Swing Momentum (Naive Baseline)',
    group: 'baseline',
    tradeType: 'momentum',
    thesis: 'Large ≥$0.10 jumps signal real information arrival and continue toward settlement.',
    falsification: 'Fails if moves reverse immediately (noise), lose after fees/spreads, or underperform random-direction placebo.',
    entryRule: 'Every ≥$0.10 swing; buy the side that just jumped; NO liquidity filter.',
    exitRule: 'Hold to resolution',
    feeMode: 'none',
    sourceUrl: 'https://docs.kalshi.com/api-reference/market/get-markets',
    cfg: { kind: 'momentum', minAbsDelta: 0.10, maxAbsDelta: 1.0, maxSpread: 1.0, requireTwoSided: false, minPrice: 0.01, maxPrice: 0.99, minVolume: 0, maxOpenPerEvent: 99, maxOpen: 12, contracts: 10, takeProfit: null, stopLoss: null, maxHoldSec: null, highRoiOnly: false, retrace: 0.35, edgeMin: 0.05, roiMin: 0.25 },
  },
  {
    id: 'H3-resolution-hold',
    legacyId: 'resolution-hold',
    name: 'Legacy Favorite Hold (Naive Baseline)',
    group: 'baseline',
    tradeType: 'resolution-carry',
    thesis: 'Favorites ≥$0.70 closing within 7d settle YES more often than implied price.',
    falsification: 'Fails if correlated single-event strike clustering inflates drawdown or fees erase thin 3–20% carry.',
    entryRule: 'First sight last ≥$0.70, close ≤7d; buy YES; NO per-event cap.',
    exitRule: 'Hold to resolution',
    feeMode: 'none',
    sourceUrl: 'https://kalshi.com/research/kalshi-research-calibration.pdf',
    cfg: { kind: 'carry', minFavPrice: 0.70, maxFavPrice: 0.99, maxDaysToClose: 7, maxSpread: 1.0, requireTwoSided: false, maxOpenPerEvent: 99, maxOpen: 12, contracts: 10, stopLoss: null },
  },
  {
    id: 'H4-liquid-reversion-tp',
    legacyId: null,
    name: 'Liquid Mean-Reversion w/ TP/SL (Challenger A)',
    group: 'challenger',
    tradeType: 'microstructure-reversion',
    thesis: 'Once illiquid dead-book flickers (|Δ|≥$0.60, wide/one-sided spreads) are removed, genuine ≥$0.10 order-flow shocks on active markets partially mean-revert; exiting early (+$0.08 TP / -$0.05 SL / 6h) harvests liquidity premium without holding binary tail risk.',
    falsification: 'Fails if net P&L ≤ 0 after official Kalshi taker fees + crossing spreads, or fails to beat random-direction placebo / out-of-sample split.',
    entryRule: 'Two-sided spread ≤$0.08, 0.10 ≤ |Δ| < 0.60, 0.08 ≤ entry ≤ 0.92, max 1 open/event.',
    exitRule: 'TP +$0.08 · SL -$0.05 · 6h time stop · or resolution',
    feeMode: 'taker',
    sourceUrl: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
    cfg: { kind: 'reversion', minAbsDelta: 0.10, maxAbsDelta: 0.60, maxSpread: 0.08, requireTwoSided: true, minPrice: 0.08, maxPrice: 0.92, minVolume: 0, maxOpenPerEvent: 1, maxOpen: 12, contracts: 10, takeProfit: 0.08, stopLoss: 0.05, maxHoldSec: 6 * 3600, highRoiOnly: false, retrace: 0.35, edgeMin: 0.05, roiMin: 0.25 },
  },
  {
    id: 'H5-decorrelated-carry',
    legacyId: null,
    name: 'Decorrelated Favorite Carry (Challenger B)',
    group: 'challenger',
    tradeType: 'diversified-carry',
    thesis: 'Capping exposure to 1 position per event_ticker, requiring tight two-sided spreads (≤$0.05), restricting entry to $0.72–$0.93, and adding a -$0.12 stop cuts correlated blow-up risk (e.g. 9 simultaneous BTC strikes) while keeping carry positive net of fees.',
    falsification: 'Fails if net carry turns negative after fees/spreads, or max event share stays >50%.',
    entryRule: 'Two-sided spread ≤$0.05, $0.72 ≤ entry ≤ $0.93, close ≤7d, max 1 open/event.',
    exitRule: 'SL -$0.12 or resolution',
    feeMode: 'taker',
    sourceUrl: 'https://kalshi.com/fee-schedule',
    cfg: { kind: 'carry', minFavPrice: 0.72, maxFavPrice: 0.93, maxDaysToClose: 7, maxSpread: 0.05, requireTwoSided: true, maxOpenPerEvent: 1, maxOpen: 12, contracts: 10, stopLoss: 0.12 },
  },
  {
    id: 'H6-liquid-momentum-tp',
    legacyId: null,
    name: 'Liquid Momentum Breakout w/ TP/SL (Challenger C)',
    group: 'challenger',
    tradeType: 'filtered-momentum',
    thesis: 'On active two-sided markets (spread ≤$0.08, no dead-book bounce), ≥$0.10 price jumps reflect information drift that continues before settling; exiting on +$0.10 TP / -$0.06 SL / 4h captures momentum while bounding whipsaws.',
    falsification: 'Fails if net P&L ≤ 0 after taker fees + spreads, or OOS / placebo test shows no edge over fading.',
    entryRule: 'Two-sided spread ≤$0.08, 0.10 ≤ |Δ| < 0.60, 0.08 ≤ entry ≤ 0.92, max 1 open/event.',
    exitRule: 'TP +$0.10 · SL -$0.06 · 4h time stop · or resolution',
    feeMode: 'taker',
    sourceUrl: 'https://docs.kalshi.com/getting_started/fee_rounding',
    cfg: { kind: 'momentum', minAbsDelta: 0.10, maxAbsDelta: 0.60, maxSpread: 0.08, requireTwoSided: true, minPrice: 0.08, maxPrice: 0.92, minVolume: 0, maxOpenPerEvent: 1, maxOpen: 12, contracts: 10, takeProfit: 0.10, stopLoss: 0.06, maxHoldSec: 4 * 3600, highRoiOnly: false, retrace: 0.35, edgeMin: 0.05, roiMin: 0.25 },
  },
]);

/** Deterministic seeded PRNG (Mulberry32) so bootstrap/placebo runs are 100% reproducible. */
export function mulberry32(seed = 0x5A17C0DE) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Wilson score 95% confidence interval for a binomial proportion (z = 1.959964). */
export function wilsonInterval(wins, total, z = 1.959964) {
  if (!(total > 0)) return { p: null, low: null, high: null };
  const p = wins / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  return {
    p: round(p, 4),
    low: round(clamp(center - margin, 0, 1), 4),
    high: round(clamp(center + margin, 0, 1), 4),
  };
}

/** Sample mean and sample standard deviation (returns null SD for n < 2). */
export function meanStd(xs) {
  if (!xs.length) return { n: 0, mean: 0, std: null };
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  if (xs.length < 2) return { n: xs.length, mean: round(mean, 4), std: null };
  const variance = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1);
  return { n: xs.length, mean: round(mean, 4), std: round(Math.sqrt(variance), 4) };
}

/** Approximate trades needed for 80% power at alpha=0.05 (one-sided t-approx, z_a+z_b ≈ 2.486). */
export function minSampleForPower(mean, std, { zAlphaPlusBeta = 2.486 } = {}) {
  if (std == null || !(std > 0) || !(mean > 0)) return null;
  const n = Math.ceil((zAlphaPlusBeta * std / mean) ** 2);
  return Math.min(Math.max(n, 2), 100000);
}

/** Seeded bootstrap over closed trade P&Ls (returns 95% CI, P(mean<=0), and histogram bins). */
export function seededBootstrap(pnls, { iterations = 1000, seed = 42 } = {}) {
  if (!pnls.length) {
    return { iterations: 0, mean: null, ci95Low: null, ci95High: null, probLoss: null, bins: [] };
  }
  const rng = mulberry32(seed);
  const n = pnls.length;
  const means = new Array(iterations);
  let losses = 0;
  for (let i = 0; i < iterations; i++) {
    let sum = 0;
    for (let j = 0; j < n; j++) {
      sum += pnls[Math.floor(rng() * n)];
    }
    const m = sum / n;
    means[i] = m;
    if (m <= 0) losses++;
  }
  means.sort((a, b) => a - b);
  const lo = means[Math.floor(iterations * 0.025)];
  const hi = means[Math.min(iterations - 1, Math.floor(iterations * 0.975))];
  const mean = means.reduce((s, x) => s + x, 0) / iterations;
  const binCount = 12;
  const minV = means[0], maxV = means[iterations - 1];
  const bins = [];
  if (maxV - minV < 1e-9) {
    bins.push({ from: round(minV, 4), to: round(maxV, 4), count: iterations });
  } else {
    const step = (maxV - minV) / binCount;
    for (let b = 0; b < binCount; b++) {
      bins.push({ from: round(minV + b * step, 4), to: round(minV + (b + 1) * step, 4), count: 0 });
    }
    for (const v of means) {
      const idx = Math.min(binCount - 1, Math.max(0, Math.floor((v - minV) / step)));
      bins[idx].count++;
    }
  }
  return {
    iterations,
    mean: round(mean, 4),
    ci95Low: round(lo, 4),
    ci95High: round(hi, 4),
    probLoss: round(losses / iterations, 4),
    bins,
  };
}

/** Event-cluster concentration metrics: HHI, effective independent bets N_eff, top event & crypto share. */
export function computeConcentration(trades) {
  if (!trades.length) {
    return { count: 0, uniqueEvents: 0, uniqueTopics: 0, hhi: 0, effectiveBets: 0, topEvent: null, topEventShare: 0, cryptoShare: 0, byEvent: [], byTopic: {} };
  }
  const eventCounts = {};
  const topicCounts = {};
  for (const t of trades) {
    const ev = t.event_ticker || t.ticker || 'unknown';
    const tp = t.topic || 'unknown';
    eventCounts[ev] = (eventCounts[ev] || 0) + 1;
    topicCounts[tp] = (topicCounts[tp] || 0) + 1;
  }
  const n = trades.length;
  let hhi = 0;
  const byEvent = Object.entries(eventCounts)
    .map(([event_ticker, count]) => ({ event_ticker, count, share: round(count / n, 4) }))
    .sort((a, b) => b.count - a.count);
  for (const row of byEvent) {
    const w = row.count / n;
    hhi += w * w;
  }
  return {
    count: n,
    uniqueEvents: byEvent.length,
    uniqueTopics: Object.keys(topicCounts).length,
    hhi: round(hhi, 4),
    effectiveBets: hhi > 0 ? round(1 / hhi, 2) : 0,
    topEvent: byEvent[0] ? byEvent[0].event_ticker : null,
    topEventShare: byEvent[0] ? byEvent[0].share : 0,
    cryptoShare: round((topicCounts.crypto || 0) / n, 4),
    byEvent: byEvent.slice(0, 8),
    byTopic: topicCounts,
  };
}

/** Extract quote metadata from a history tuple [ts, last, yesBid, yesAsk]. */
function parseObs(pt) {
  const [ts, last, bid, ask] = pt;
  const l = num(last);
  const b = num(bid);
  const a = num(ask);
  const twoSided = b > 0 && a > 0 && a < 1 && a >= b;
  const spread = twoSided ? round(a - b, 4) : null;
  const mid = twoSided ? round((b + a) / 2, 4) : (l > 0 && l < 1 ? round(l, 4) : null);
  return { ts: num(ts), last: l, yesBid: b, yesAsk: a, twoSided, spread, mid };
}

/**
 * Determine entry/exit executable price under a fill model.
 *   fillMode: 'mid' | 'cross' (default crossing bid/ask when two-sided, else last ± 0)
 *   slippage: adverse dollars per contract per leg (e.g. 0.01 = 1¢ worse)
 */
function execSidePrice(obs, side, isEntry, { fillMode = 'cross', slippage = 0 } = {}) {
  let base;
  if (fillMode === 'mid' && obs.twoSided) {
    base = side === 'yes' ? obs.mid : 1 - obs.mid;
  } else if (obs.twoSided) {
    if (isEntry) base = side === 'yes' ? obs.yesAsk : 1 - obs.yesBid;
    else base = side === 'yes' ? obs.yesBid : 1 - obs.yesAsk;
  } else {
    const ref = obs.last > 0 && obs.last < 1 ? obs.last : null;
    if (ref == null) return null;
    base = side === 'yes' ? ref : 1 - ref;
  }
  const adj = isEntry ? base + slippage : base - slippage;
  if (!(adj > 0 && adj < 1)) return null;
  return round(clamp(adj, 0.01, 0.99), 4);
}

/** Build chronological observation stream across all markets with zero look-ahead. */
export function buildTimeline(history = {}, tracked = {}, marketsByTicker = {}, resolutionsByTicker = {}) {
  const events = [];
  const resMap = {};
  for (const [tk, r] of Object.entries(resolutionsByTicker)) {
    const ts = r.settlementTs ? Math.floor(Date.parse(r.settlementTs) / 1000) : num(r.resolvedAt);
    if (ts > 0 && (r.result === 'yes' || r.result === 'no')) {
      resMap[tk] = { ...r, settleEpoch: ts, sv: r.result === 'yes' ? 1 : 0 };
    }
  }
  for (const [tk, arr] of Object.entries(history)) {
    if (!Array.isArray(arr) || arr.length < 1) continue;
    const sorted = [...arr].sort((a, b) => a[0] - b[0]);
    const meta = marketsByTicker[tk] || tracked[tk] || {};
    const eventTicker = meta.event_ticker || tk.split('-').slice(0, 2).join('-');
    const topic = meta.topic || 'unknown';
    const closeEpoch = meta.close_time ? Math.floor(Date.parse(meta.close_time) / 1000) : null;
    for (let i = 0; i < sorted.length; i++) {
      const obs = parseObs(sorted[i]);
      if (!obs.ts) continue;
      const prev = i > 0 ? parseObs(sorted[i - 1]) : null;
      const next = i + 1 < sorted.length ? parseObs(sorted[i + 1]) : null;
      events.push({
        ticker: tk,
        event_ticker: eventTicker,
        series_ticker: seriesFromTicker(tk),
        topic,
        title: meta.title || meta.event_title || tk,
        closeEpoch: Number.isFinite(closeEpoch) ? closeEpoch : null,
        volume: num(meta.volume),
        obs,
        prev,
        next,
        idx: i,
        totalLen: sorted.length,
        kalshi_url: meta.kalshi_url || `https://kalshi.com/events/${eventTicker}`,
        api_url: meta.api_url || `https://external-api.demo.kalshi.co/trade-api/v2/markets/${encodeURIComponent(tk)}`,
      });
    }
  }
  events.sort((a, b) => (a.obs.ts - b.obs.ts) || a.ticker.localeCompare(b.ticker));
  return { events, resMap };
}

/**
 * Causal tick-by-tick replay of one hypothesis over the real timeline.
 * Supports stress overrides: feeScale, feeMode, fillMode, slippage, delayOneTick,
 * directionOverride ('random' for placebo with seeded RNG), and param overrides.
 */
export function replayStrategy(hypothesis, timeline, {
  feeScale = 1,
  feeMode = 'taker',
  feeMultiplier = null,
  roundTo = 'centicent',
  overrideMode = 'verified',
  fillMode = 'cross',
  slippage = 0,
  delayOneTick = false,
  startCash = 10000,
  directionRng = null,
  cfgOverride = null,
  minTs = -Infinity,
  maxTs = Infinity,
} = {}) {
  const cfg = { ...hypothesis.cfg, ...(cfgOverride || {}) };
  const { events, resMap } = timeline;
  let cash = startCash;
  const open = new Map(); // ticker -> pos
  const enteredCarry = new Set();
  const closed = [];
  const lastObsByTicker = new Map();
  let signalsSeen = 0;
  let signalsSkipped = 0;

  const closePos = (pos, ts, exitPrice, reason, resLabel = null) => {
    const exitFee = reason === 'resolved'
      ? 0
      : kalshiFee(exitPrice, pos.contracts, { mode: feeMode, multiplier: feeMultiplier, seriesTicker: pos.series_ticker, feeScale, roundTo, overrideMode });
    const payout = round(pos.contracts * exitPrice, 4);
    const grossPnl = round(payout - pos.grossCost, 4);
    const totalFee = round(pos.entryFee + exitFee, 4);
    const netPnl = round(grossPnl - totalFee, 4);
    cash = round(cash + payout - exitFee, 4);
    open.delete(pos.ticker);
    closed.push({
      ticker: pos.ticker,
      event_ticker: pos.event_ticker,
      topic: pos.topic,
      side: pos.side,
      contracts: pos.contracts,
      openedAt: pos.openedAt,
      closedAt: ts,
      holdHours: round((ts - pos.openedAt) / 3600, 2),
      entryPrice: pos.entryPrice,
      exitPrice: round(exitPrice, 4),
      grossCost: pos.grossCost,
      entryFee: pos.entryFee,
      exitFee,
      totalFee,
      grossPnl,
      netPnl,
      reason,
      resolution: resLabel,
      spreadAtEntry: pos.spreadAtEntry,
      delta: pos.delta,
      source_url: pos.source_url,
      kalshi_url: pos.kalshi_url,
    });
  };

  for (const ev of events) {
    const ts = ev.obs.ts;
    lastObsByTicker.set(ev.ticker, ev.obs);

    // 1) Process settlements strictly once ts >= settleEpoch (zero look-ahead)
    for (const pos of [...open.values()]) {
      const r = resMap[pos.ticker];
      if (r && ts >= r.settleEpoch) {
        const exitPx = pos.side === 'yes' ? r.sv : 1 - r.sv;
        closePos(pos, r.settleEpoch, exitPx, 'resolved', r.result);
      }
    }

    // 2) Check active exit rules for an open position on THIS ticker
    const existing = open.get(ev.ticker);
    if (existing && ts >= existing.openedAt) {
      const curPx = execSidePrice(ev.obs, existing.side, false, { fillMode, slippage });
      if (curPx != null) {
        const move = curPx - existing.entryPrice;
        if (cfg.takeProfit != null && move >= cfg.takeProfit - 1e-9) {
          closePos(existing, ts, curPx, 'take_profit');
        } else if (cfg.stopLoss != null && move <= -cfg.stopLoss + 1e-9) {
          closePos(existing, ts, curPx, 'stop_loss');
        } else if (cfg.maxHoldSec != null && ts - existing.openedAt >= cfg.maxHoldSec) {
          closePos(existing, ts, curPx, 'time_stop');
        }
      }
    }

    // Skip new entries outside the evaluation window (still allow exits above)
    if (ts < minTs || ts > maxTs) continue;
    if (open.has(ev.ticker)) continue;
    if (open.size >= cfg.maxOpen) continue;

    // 3) Evaluate entry signal using ONLY information available at ts
    let side = null;
    let delta = 0;

    if (cfg.kind === 'carry') {
      if (enteredCarry.has(ev.ticker)) continue;
      if (!ev.closeEpoch) continue;
      const days = (ev.closeEpoch - ts) / 86400;
      if (!(days > 0 && days <= cfg.maxDaysToClose)) continue;
      if (cfg.requireTwoSided && !ev.obs.twoSided) { signalsSkipped++; continue; }
      if (ev.obs.spread != null && ev.obs.spread > cfg.maxSpread + 1e-9) { signalsSkipped++; continue; }
      const refPrice = ev.obs.last > 0 && ev.obs.last < 1 ? ev.obs.last : ev.obs.mid;
      if (refPrice == null || refPrice < cfg.minFavPrice - 1e-9 || refPrice > cfg.maxFavPrice + 1e-9) continue;
      signalsSeen++;
      side = 'yes';
    } else {
      if (!ev.prev) continue;
      if (!(ev.prev.last > 0 && ev.obs.last > 0 && ev.prev.last < 1 && ev.obs.last < 1)) continue;
      delta = round(ev.obs.last - ev.prev.last, 4);
      const absD = Math.abs(delta);
      if (absD < cfg.minAbsDelta - 1e-9) continue;
      signalsSeen++;
      if (absD >= cfg.maxAbsDelta - 1e-9) { signalsSkipped++; continue; }
      if (cfg.requireTwoSided && !ev.obs.twoSided) { signalsSkipped++; continue; }
      if (ev.obs.spread != null && ev.obs.spread > cfg.maxSpread + 1e-9) { signalsSkipped++; continue; }
      if (cfg.minVolume > 0 && ev.volume < cfg.minVolume) { signalsSkipped++; continue; }
      const ms = modelScore(ev.obs.last, delta, { retrace: cfg.retrace, edgeMin: cfg.edgeMin, roiMin: cfg.roiMin });
      if (cfg.highRoiOnly && !ms.highRoi) { signalsSkipped++; continue; }
      side = cfg.kind === 'momentum' ? (delta > 0 ? 'yes' : 'no') : (delta > 0 ? 'no' : 'yes');
    }

    if (directionRng) {
      side = directionRng() < 0.5 ? 'yes' : 'no';
    }

    // Event-cluster cap
    let openSameEvent = 0;
    for (const p of open.values()) if (p.event_ticker === ev.event_ticker) openSameEvent++;
    if (openSameEvent >= cfg.maxOpenPerEvent) { signalsSkipped++; continue; }

    // Fill execution: immediate t0 vs delayed next observation (latency stress)
    const fillObs = delayOneTick ? ev.next : ev.obs;
    const fillTs = fillObs ? fillObs.ts : ts;
    if (!fillObs || fillTs > maxTs) { signalsSkipped++; continue; }
    const entryPrice = execSidePrice(fillObs, side, true, { fillMode, slippage });
    if (entryPrice == null) { signalsSkipped++; continue; }
    if (cfg.kind !== 'carry' && (entryPrice < cfg.minPrice - 1e-9 || entryPrice > cfg.maxPrice + 1e-9)) { signalsSkipped++; continue; }
    if (cfg.kind === 'carry' && (entryPrice < cfg.minFavPrice - 1e-9 || entryPrice > cfg.maxFavPrice + 1e-9)) { signalsSkipped++; continue; }

    const contracts = cfg.contracts;
    const grossCost = round(contracts * entryPrice, 4);
    const entryFee = kalshiFee(entryPrice, contracts, { mode: feeMode, multiplier: feeMultiplier, seriesTicker: ev.series_ticker, feeScale, roundTo, overrideMode });
    if (cash < grossCost + entryFee) { signalsSkipped++; continue; }

    cash = round(cash - grossCost - entryFee, 4);
    if (cfg.kind === 'carry') enteredCarry.add(ev.ticker);
    open.set(ev.ticker, {
      ticker: ev.ticker,
      event_ticker: ev.event_ticker,
      series_ticker: ev.series_ticker,
      topic: ev.topic,
      side,
      contracts,
      entryPrice,
      grossCost,
      entryFee,
      openedAt: fillTs,
      spreadAtEntry: fillObs.spread,
      delta,
      source_url: ev.api_url,
      kalshi_url: ev.kalshi_url,
    });
  }

  // Final pass: settle any still-open position whose market resolved before end of sample,
  // and mark remaining open positions at their latest observation (without fabricating closes).
  const maxSeenTs = events.length ? events[events.length - 1].obs.ts : 0;
  for (const pos of [...open.values()]) {
    const r = resMap[pos.ticker];
    if (r && maxSeenTs >= r.settleEpoch) {
      const exitPx = pos.side === 'yes' ? r.sv : 1 - r.sv;
      closePos(pos, r.settleEpoch, exitPx, 'resolved', r.result);
    }
  }

  let openMarkValue = 0;
  let openCost = 0;
  let openFees = 0;
  const openList = [];
  for (const pos of open.values()) {
    const obs = lastObsByTicker.get(pos.ticker);
    const markPx = obs ? execSidePrice(obs, pos.side, false, { fillMode: 'mid', slippage: 0 }) : pos.entryPrice;
    const effMark = markPx != null ? markPx : pos.entryPrice;
    const val = round(pos.contracts * effMark, 4);
    openMarkValue += val;
    openCost += pos.grossCost;
    openFees += pos.entryFee;
    openList.push({ ...pos, markPrice: effMark, value: val, unrealizedNet: round(val - pos.grossCost - pos.entryFee, 4) });
  }

  const grossPnl = round(closed.reduce((s, t) => s + t.grossPnl, 0), 4);
  const closedFees = round(closed.reduce((s, t) => s + t.totalFee, 0), 4);
  const totalFees = round(closedFees + openFees, 4);
  const realizedNetPnl = round(closed.reduce((s, t) => s + t.netPnl, 0), 4);
  const unrealizedNetPnl = round(openMarkValue - openCost - openFees, 4);
  const equity = round(cash + openMarkValue, 2);
  const wins = closed.filter((t) => t.netPnl > 0).length;
  const losses = closed.filter((t) => t.netPnl < 0).length;
  const grossWin = closed.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
  const grossLoss = Math.abs(closed.filter((t) => t.netPnl < 0).reduce((s, t) => s + t.netPnl, 0));

  // Equity curve + max drawdown over closed trades
  let peak = startCash;
  let maxDrawdown = 0;
  let running = startCash;
  const curve = [{ ts: events.length ? events[0].obs.ts : 0, equity: startCash, grossEquity: startCash }];
  let runningGross = startCash;
  const sortedClosed = [...closed].sort((a, b) => a.closedAt - b.closedAt);
  for (const t of sortedClosed) {
    running = round(running + t.netPnl, 4);
    runningGross = round(runningGross + t.grossPnl, 4);
    if (running > peak) peak = running;
    const dd = peak - running;
    if (dd > maxDrawdown) maxDrawdown = dd;
    curve.push({ ts: t.closedAt, equity: round(running, 2), grossEquity: round(runningGross, 2) });
  }

  const netPnls = closed.map((t) => t.netPnl);
  const stats = meanStd(netPnls);
  const ci = wilsonInterval(wins, closed.length);
  const concentration = computeConcentration([...closed, ...openList]);
  const exitBreakdown = {};
  for (const t of closed) exitBreakdown[t.reason] = (exitBreakdown[t.reason] || 0) + 1;

  return {
    signalsSeen,
    signalsSkipped,
    closedCount: closed.length,
    openCount: openList.length,
    wins,
    losses,
    winRate: ci.p,
    wilsonCi95: ci,
    grossPnl: round(grossPnl, 2),
    closedFees: round(closedFees, 2),
    openFees: round(openFees, 2),
    totalFees: round(totalFees, 2),
    realizedNetPnl: round(realizedNetPnl, 2),
    unrealizedNetPnl: round(unrealizedNetPnl, 2),
    totalNetPnl: round(realizedNetPnl + unrealizedNetPnl, 2),
    equity,
    returnPct: round((equity - startCash) / startCash, 6),
    maxDrawdown: round(maxDrawdown, 2),
    profitFactor: grossLoss > 0 ? round(grossWin / grossLoss, 2) : (grossWin > 0 ? null : 0),
    meanTradePnl: stats.mean,
    stdTradePnl: stats.std,
    minTradesFor80Power: minSampleForPower(stats.mean, stats.std),
    exitBreakdown,
    concentration,
    equityCurve: curve,
    closedTrades: closed.slice(-40),
    openPositions: openList.slice(-30),
  };
}

/** Deterministic random-direction placebo test over the exact same signal timestamps & rules. */
export function placeboTest(hypothesis, timeline, actualNetPnl, { runs = 200, seed = 1337, feeScale = 1 } = {}) {
  const rng = mulberry32(seed);
  const sims = [];
  let geActual = 0;
  for (let i = 0; i < runs; i++) {
    const r = replayStrategy(hypothesis, timeline, { feeScale, feeMode: 'taker', fillMode: 'cross', directionRng: rng });
    sims.push(r.realizedNetPnl);
    if (r.realizedNetPnl >= actualNetPnl - 1e-9) geActual++;
  }
  const st = meanStd(sims);
  return {
    runs,
    meanPlaceboPnl: st.mean,
    stdPlaceboPnl: st.std,
    pValue: round((geActual + 1) / (runs + 1), 4),
    beatsMeanPlacebo: actualNetPnl > st.mean,
  };
}

/** Full 7-axis robustness critique for one hypothesis. */
export function buildCritiqueBattery(hypothesis, timeline) {
  const baseNet = replayStrategy(hypothesis, timeline, { feeScale: 1, feeMode: 'taker', fillMode: 'cross', slippage: 0 });
  const baseGross = replayStrategy(hypothesis, timeline, { feeScale: 0, feeMode: 'taker', fillMode: 'cross', slippage: 0 });

  // Axis 1: Fee stress (verified series overrides vs forced standard; official maker coeff = 0.0175 = 0.25x taker 0.07)
  const feeStress = [
    { label: '0x (gross)', feeScale: 0, feeMode: 'taker', overrideMode: 'verified', feeMultiplier: null },
    { label: 'maker (0.0175, M=1)', feeScale: 1, feeMode: 'maker', overrideMode: 'standard', feeMultiplier: 1 },
    { label: '1.0x taker (official)', feeScale: 1, feeMode: 'taker', overrideMode: 'verified', feeMultiplier: null },
    { label: '1.5x taker', feeScale: 1.5, feeMode: 'taker', overrideMode: 'standard', feeMultiplier: 1 },
    { label: '2.0x taker', feeScale: 2, feeMode: 'taker', overrideMode: 'standard', feeMultiplier: 1 },
  ].map((s) => {
    const r = replayStrategy(hypothesis, timeline, { feeScale: s.feeScale, feeMode: s.feeMode, feeMultiplier: s.feeMultiplier, overrideMode: s.overrideMode, fillMode: 'cross' });
    return { label: s.label, closed: r.closedCount, grossPnl: r.grossPnl, closedFees: r.closedFees, openFees: r.openFees, fees: r.totalFees, realizedNetPnl: r.realizedNetPnl, totalNetPnl: r.totalNetPnl };
  });

  // Axis 2: Spread & slippage stress
  const slippageStress = [
    { label: 'mid (optimistic)', fillMode: 'mid', slippage: 0 },
    { label: 'crossing bid/ask', fillMode: 'cross', slippage: 0 },
    { label: 'cross +1¢/leg', fillMode: 'cross', slippage: 0.01 },
    { label: 'cross +2¢/leg', fillMode: 'cross', slippage: 0.02 },
    { label: 'cross +5¢/leg', fillMode: 'cross', slippage: 0.05 },
  ].map((s) => {
    const r = replayStrategy(hypothesis, timeline, { feeScale: 1, feeMode: 'taker', fillMode: s.fillMode, slippage: s.slippage });
    return { label: s.label, closed: r.closedCount, realizedNetPnl: r.realizedNetPnl, totalNetPnl: r.totalNetPnl };
  });

  // Axis 3: Flicker / spread ablation (compare filtered vs raw)
  const unfiltered = replayStrategy(hypothesis, timeline, {
    feeScale: 1, feeMode: 'taker', fillMode: 'cross',
    cfgOverride: { maxAbsDelta: 1.0, maxSpread: 1.0, requireTwoSided: false, maxOpenPerEvent: 99 },
  });
  const flickerAblation = {
    rawClosed: unfiltered.closedCount,
    rawNetPnl: unfiltered.realizedNetPnl,
    filteredClosed: baseNet.closedCount,
    filteredNetPnl: baseNet.realizedNetPnl,
    deltaNetPnl: round(baseNet.realizedNetPnl - unfiltered.realizedNetPnl, 2),
  };

  // Axis 4: Execution latency (t0 vs next observation)
  const delayed = replayStrategy(hypothesis, timeline, { feeScale: 1, feeMode: 'taker', fillMode: 'cross', delayOneTick: true });
  const latencyStress = {
    t0NetPnl: baseNet.realizedNetPnl,
    t0Closed: baseNet.closedCount,
    tPlus1NetPnl: delayed.realizedNetPnl,
    tPlus1Closed: delayed.closedCount,
    deltaNetPnl: round(delayed.realizedNetPnl - baseNet.realizedNetPnl, 2),
  };

  // Axis 5: Event-cluster concentration
  const concentration = baseNet.concentration;

  // Axis 6: Parameter sensitivity sweep (only meaningful for swing strategies; carry sweeps minFavPrice x maxSpread)
  const grid = [];
  if (hypothesis.cfg.kind === 'carry') {
    const favs = [0.65, 0.70, 0.75, 0.80];
    const spreads = [0.03, 0.05, 0.10, 1.00];
    for (const minFavPrice of favs) {
      for (const maxSpread of spreads) {
        const r = replayStrategy(hypothesis, timeline, { feeScale: 1, feeMode: 'taker', fillMode: 'cross', cfgOverride: { minFavPrice, maxSpread } });
        grid.push({ rowLabel: `fav≥$${minFavPrice.toFixed(2)}`, colLabel: maxSpread >= 1 ? 'any' : `≤$${maxSpread.toFixed(2)}`, closed: r.closedCount, netPnl: r.realizedNetPnl, totalNetPnl: r.totalNetPnl });
      }
    }
  } else {
    const tps = [0.04, 0.08, 0.12, null];
    const spreads = [0.04, 0.08, 0.15, 1.00];
    for (const tp of tps) {
      for (const maxSpread of spreads) {
        const r = replayStrategy(hypothesis, timeline, { feeScale: 1, feeMode: 'taker', fillMode: 'cross', cfgOverride: { takeProfit: tp, maxSpread } });
        grid.push({ rowLabel: tp == null ? 'hold' : `TP +$${tp.toFixed(2)}`, colLabel: maxSpread >= 1 ? 'any' : `≤$${maxSpread.toFixed(2)}`, closed: r.closedCount, netPnl: r.realizedNetPnl, totalNetPnl: r.totalNetPnl });
      }
    }
  }
  const activeCells = grid.filter((c) => c.closed > 0);
  const positiveCells = activeCells.filter((c) => c.netPnl > 0);
  const sensitivitySummary = {
    grid,
    totalCells: grid.length,
    activeCells: activeCells.length,
    positiveCells: positiveCells.length,
    pctPositive: activeCells.length ? round(positiveCells.length / activeCells.length, 4) : null,
  };

  // Axis 7: OOS split (60/40 chronological) + bootstrap CI + random-direction placebo
  const timestamps = timeline.events.map((e) => e.obs.ts);
  const minT = timestamps.length ? timestamps[0] : 0;
  const maxT = timestamps.length ? timestamps[timestamps.length - 1] : 0;
  const splitTs = minT + (maxT - minT) * 0.6;
  const isRes = replayStrategy(hypothesis, timeline, { feeScale: 1, feeMode: 'taker', fillMode: 'cross', minTs: -Infinity, maxTs: splitTs });
  const oosRes = replayStrategy(hypothesis, timeline, { feeScale: 1, feeMode: 'taker', fillMode: 'cross', minTs: splitTs + 1, maxTs: Infinity });
  const bootstrap = seededBootstrap(baseNet.closedTrades.map((t) => t.netPnl), { iterations: 1000, seed: 20261215 });
  const placebo = placeboTest(hypothesis, timeline, baseNet.realizedNetPnl, { runs: 200, seed: 2026 + hypothesis.id.charCodeAt(1) });

  // Honest, conservative verdict
  const flags = [];
  if (baseNet.closedCount < 5) flags.push(`Low sample (N=${baseNet.closedCount} closed < 5)`);
  else if (baseNet.closedCount < 30) flags.push(`Underpowered sample (N=${baseNet.closedCount} < 30)`);
  if (baseNet.realizedNetPnl < 0) flags.push(`Negative realized net P&L ($${baseNet.realizedNetPnl.toFixed(2)})`);
  const fee15 = feeStress.find((f) => f.label === '1.5x taker');
  if (fee15 && fee15.realizedNetPnl < 0 && baseNet.realizedNetPnl > 0) flags.push('Edge disappears at 1.5x taker fee');
  if (baseGross.realizedNetPnl > 0 && baseNet.realizedNetPnl <= 0) flags.push('Gross positive but net negative after official fees');
  if (concentration.topEventShare >= 0.5 && concentration.count >= 2) flags.push(`Event concentration: ${(concentration.topEventShare * 100).toFixed(0)}% in ${concentration.topEvent}`);
  if (oosRes.closedCount > 0 && oosRes.realizedNetPnl < 0) flags.push(`Out-of-sample loss ($${oosRes.realizedNetPnl.toFixed(2)})`);
  if (placebo.pValue > 0.1 && baseNet.closedCount >= 5) flags.push(`Does not beat random-direction placebo (p=${placebo.pValue})`);
  if (sensitivitySummary.pctPositive != null && sensitivitySummary.pctPositive < 0.5 && activeCells.length >= 4) flags.push(`Sensitive parameters: only ${Math.round(sensitivitySummary.pctPositive * 100)}% of active cells profitable`);

  let verdict = 'INSUFFICIENT_SAMPLE';
  if (baseNet.closedCount >= 5 && baseNet.realizedNetPnl < 0) verdict = 'REJECTED';
  else if (baseNet.closedCount >= 30 && baseNet.realizedNetPnl > 0 && oosRes.realizedNetPnl > 0 && (fee15 ? fee15.realizedNetPnl > 0 : true) && (bootstrap.ci95Low != null && bootstrap.ci95Low > 0) && placebo.pValue < 0.05) {
    verdict = 'ROBUST';
  } else if (baseNet.closedCount >= 5 && baseNet.realizedNetPnl > 0 && (fee15 ? fee15.realizedNetPnl > 0 : true) && concentration.topEventShare < 0.5) {
    verdict = 'PROMISING_LOW_N';
  } else if (baseNet.closedCount >= 5) {
    verdict = 'FRAGILE';
  }

  return {
    id: hypothesis.id,
    legacyId: hypothesis.legacyId,
    name: hypothesis.name,
    group: hypothesis.group,
    tradeType: hypothesis.tradeType,
    thesis: hypothesis.thesis,
    falsification: hypothesis.falsification,
    entryRule: hypothesis.entryRule,
    exitRule: hypothesis.exitRule,
    sourceUrl: hypothesis.sourceUrl,
    verdict,
    critiqueFlags: flags,
    baseline: baseNet,
    axes: {
      feeStress,
      slippageStress,
      flickerAblation,
      latencyStress,
      concentration,
      sensitivitySummary,
      outOfSample: {
        splitIso: splitTs ? new Date(splitTs * 1000).toISOString() : null,
        inSample: { closed: isRes.closedCount, realizedNetPnl: isRes.realizedNetPnl, winRate: isRes.winRate },
        outOfSample: { closed: oosRes.closedCount, realizedNetPnl: oosRes.realizedNetPnl, winRate: oosRes.winRate },
      },
      bootstrap,
      placebo,
    },
  };
}

/** Audit the real collector paper portfolio (data/live/portfolio.json) with official fees & liquidity flags. */
export function auditLivePortfolio(portfolio = {}, alerts = [], marketsByTicker = {}, orderbooks = {}) {
  const closed = portfolio.closedTrades || [];
  const open = portfolio.openPositions || [];

  const auditedClosed = closed.map((t) => {
    const entryFeeStd = kalshiFee(t.entryPrice, t.contracts, { mode: 'taker', seriesTicker: t.ticker, overrideMode: 'standard' });
    const entryFeeVerified = kalshiFee(t.entryPrice, t.contracts, { mode: 'taker', seriesTicker: t.ticker, overrideMode: 'verified' });
    const ob = orderbooks[t.ticker] || null;
    const q = classifyAlertQuality({ from: t.from, to: t.to, delta: t.delta }, marketsByTicker[t.ticker] || null, ob);
    return {
      strategy: t.strategy,
      ticker: t.ticker,
      event_ticker: t.event_ticker,
      topic: t.topic,
      side: t.side,
      entryPrice: t.entryPrice,
      exitPrice: t.exitPrice,
      grossPnl: t.pnl,
      entryFeeVerified,
      entryFeeStd,
      netPnlVerified: round(t.pnl - entryFeeVerified, 4),
      netPnlStd: round(t.pnl - entryFeeStd, 4),
      liquidityFlag: q.liquidityFlag,
      spreadAtAudit: q.spread,
      isFlicker: q.isFlicker,
      source_url: t.source_url,
      kalshi_url: t.kalshi_url,
    };
  });

  const auditedOpen = open.map((p) => {
    const entryFeeVerified = kalshiFee(p.entryPrice, p.contracts, { mode: 'taker', seriesTicker: p.ticker, overrideMode: 'verified' });
    const ob = orderbooks[p.ticker] || null;
    const q = classifyAlertQuality({ from: p.from, to: p.to, delta: p.delta }, marketsByTicker[p.ticker] || null, ob);
    const mirage = p.basis === 'quote_mid' || q.liquidityFlag === 'wide_spread' || q.liquidityFlag === 'one_sided' || q.isFlicker;
    return {
      strategy: p.strategy,
      ticker: p.ticker,
      event_ticker: p.event_ticker,
      topic: p.topic,
      side: p.side,
      entryPrice: p.entryPrice,
      markSide: p.markSide,
      unrealizedGross: p.unrealized,
      entryFeeVerified,
      unrealizedNet: round(p.unrealized - entryFeeVerified, 4),
      liquidityFlag: q.liquidityFlag,
      spreadAtAudit: q.spread,
      mirageWarning: mirage,
      source_url: p.source_url,
      kalshi_url: p.kalshi_url,
    };
  });

  // Audit all alerts for dead-book flickers vs liquid signals
  const alertQualityCounts = { liquid: 0, wide_spread: 0, one_sided: 0, illiquid_flicker: 0, no_book: 0 };
  let highRoiTotal = 0;
  let highRoiFlicker = 0;
  const flickerExamples = [];
  for (const a of alerts) {
    const q = classifyAlertQuality(a, marketsByTicker[a.ticker] || null, a.orderbook || orderbooks[a.ticker] || null);
    alertQualityCounts[q.liquidityFlag] = (alertQualityCounts[q.liquidityFlag] || 0) + 1;
    if (a.model && a.model.highRoi) {
      highRoiTotal++;
      if (q.isFlicker || q.liquidityFlag === 'one_sided' || q.liquidityFlag === 'wide_spread') highRoiFlicker++;
    }
    if ((q.isFlicker || q.liquidityFlag === 'wide_spread') && flickerExamples.length < 15) {
      flickerExamples.push({
        id: a.id,
        iso: a.iso,
        ticker: a.ticker,
        topic: a.topic,
        origin: a.origin || 'live',
        basis: a.basis,
        from: a.from,
        to: a.to,
        delta: a.delta,
        highRoi: Boolean(a.model && a.model.highRoi),
        liquidityFlag: q.liquidityFlag,
        spread: q.spread,
        reason: q.reason,
        source_url: a.source_url,
        kalshi_url: a.kalshi_url,
      });
    }
  }

  // Per-strategy concentration on real open positions
  const openByStrategy = {};
  for (const p of open) {
    if (!openByStrategy[p.strategy]) openByStrategy[p.strategy] = [];
    openByStrategy[p.strategy].push(p);
  }
  const strategyConcentration = {};
  for (const [id, list] of Object.entries(openByStrategy)) {
    strategyConcentration[id] = computeConcentration(list);
  }

  const grossClosed = round(auditedClosed.reduce((s, t) => s + t.grossPnl, 0), 2);
  const feeDragVerified = round(auditedClosed.reduce((s, t) => s + t.entryFeeVerified, 0), 2);
  const feeDragStd = round(auditedClosed.reduce((s, t) => s + t.entryFeeStd, 0), 2);

  return {
    legacySummary: portfolio.summary || null,
    grossClosedPnl: grossClosed,
    feeDragVerified,
    feeDragStd,
    netClosedPnlVerified: round(grossClosed - feeDragVerified, 2),
    netClosedPnlStd: round(grossClosed - feeDragStd, 2),
    alertsAudited: alerts.length,
    alertQualityCounts,
    highRoiTotal,
    highRoiSuspectCount: highRoiFlicker,
    highRoiSuspectShare: highRoiTotal > 0 ? round(highRoiFlicker / highRoiTotal, 4) : 0,
    flickerExamples,
    strategyConcentration,
    auditedClosed,
    auditedOpen,
    mirageOpenCount: auditedOpen.filter((p) => p.mirageWarning).length,
  };
}

/** Empirical resolution base-rate check across the 99 real settled demo markets. */
export function calibrationCheck(resolutions = []) {
  const byTopic = {};
  let totalYes = 0;
  let total = 0;
  for (const r of resolutions) {
    if (r.result !== 'yes' && r.result !== 'no') continue;
    total++;
    const isYes = r.result === 'yes' ? 1 : 0;
    totalYes += isYes;
    const tp = r.topic || 'unknown';
    if (!byTopic[tp]) byTopic[tp] = { topic: tp, count: 0, yes: 0, no: 0 };
    byTopic[tp].count++;
    if (isYes) byTopic[tp].yes++;
    else byTopic[tp].no++;
  }
  const topics = Object.values(byTopic)
    .map((x) => {
      const ci = wilsonInterval(x.yes, x.count);
      return { ...x, yesRate: ci.p, ci95Low: ci.low, ci95High: ci.high };
    })
    .sort((a, b) => b.count - a.count);
  return {
    total,
    yes: totalYes,
    no: total - totalYes,
    overallYesRate: wilsonInterval(totalYes, total),
    byTopic: topics,
    note: 'Pre-existing demo resolutions lacked pre-settlement entry quotes (firstTrackedAt == resolvedAt), so Brier calibration vs market price is deferred until prospective snapshots accumulate pre-settlement quotes. No prices are inferred.',
  };
}

/** Compute live orderbook spread summary across markets.json. */
export function marketMicrostructure(markets = []) {
  const spreads = [];
  const byTopic = {};
  for (const m of markets) {
    const tp = m.topic || 'unknown';
    if (!byTopic[tp]) byTopic[tp] = { total: 0, twoSided: 0, tight5c: 0, wide20c: 0, zeroQuote: 0 };
    byTopic[tp].total++;
    const two = m.yes_bid > 0 && m.yes_ask > 0 && m.yes_ask < 1 && m.yes_ask >= m.yes_bid;
    if (!two) { byTopic[tp].zeroQuote++; continue; }
    const sp = round(m.yes_ask - m.yes_bid, 4);
    spreads.push(sp);
    byTopic[tp].twoSided++;
    if (sp <= 0.05 + 1e-9) byTopic[tp].tight5c++;
    if (sp >= 0.20 - 1e-9) byTopic[tp].wide20c++;
  }
  spreads.sort((a, b) => a - b);
  const pct = (p) => (spreads.length ? round(spreads[Math.min(spreads.length - 1, Math.floor(spreads.length * p))], 4) : null);
  return {
    totalMarkets: markets.length,
    twoSidedCount: spreads.length,
    medianSpread: pct(0.5),
    p75Spread: pct(0.75),
    p90Spread: pct(0.9),
    maxSpread: spreads.length ? spreads[spreads.length - 1] : null,
    byTopic,
  };
}

/** Run the complete Strategy Lab pipeline on loaded data objects. */
export function runStrategyLab({ engineState, alertsData, marketsData, orderbooksData, portfolioData, resolutionsData, metaData }) {
  const markets = Array.isArray(marketsData) ? marketsData : (marketsData?.markets || []);
  const marketsByTicker = Object.fromEntries(markets.map((m) => [m.ticker, m]));
  const alerts = alertsData?.alerts || engineState?.alerts || [];
  const resolutions = resolutionsData?.resolutions || engineState?.resolutions || [];
  const resByTicker = Object.fromEntries(resolutions.map((r) => [r.ticker, r]));
  const orderbooks = orderbooksData?.orderbooks || {};

  const timeline = buildTimeline(engineState?.history || {}, engineState?.tracked || {}, marketsByTicker, resByTicker);
  const timestamps = timeline.events.map((e) => e.obs.ts);
  const startTs = timestamps.length ? timestamps[0] : 0;
  const endTs = timestamps.length ? timestamps[timestamps.length - 1] : 0;

  const hypotheses = HYPOTHESES.map((h) => buildCritiqueBattery(h, timeline));
  const liveAudit = auditLivePortfolio(portfolioData || {}, alerts, marketsByTicker, orderbooks);
  const calibration = calibrationCheck(resolutions);
  const microstructure = marketMicrostructure(markets);

  // Rank purely for readability — never crowns a low-sample or negative strategy as "winner".
  const ranked = [...hypotheses].sort((a, b) => {
    const score = { ROBUST: 4, PROMISING_LOW_N: 3, FRAGILE: 2, INSUFFICIENT_SAMPLE: 1, REJECTED: 0 };
    if (score[b.verdict] !== score[a.verdict]) return score[b.verdict] - score[a.verdict];
    return b.baseline.realizedNetPnl - a.baseline.realizedNetPnl;
  });

  const robustCount = hypotheses.filter((h) => h.verdict === 'ROBUST').length;
  const executiveFinding = robustCount > 0
    ? `${robustCount} strategy passed every 7-axis robustness gate (N≥30, OOS>0, 1.5× fees>0, bootstrap 95% CI>0, placebo p<0.05).`
    : `Zero strategies earn a ROBUST verdict on the current Kalshi demo dataset (${timeline.events.length} observations across ${Object.keys(engineState?.history || {}).length} markets, ${resolutions.length} pre-existing resolutions). Do not deploy real capital on these signals until prospective two-sided ticks reach statistical power (N≥30 closed trades per hypothesis).`;

  return {
    schema: 'zencoryx-strategy-lab-v1',
    generatedAt: Math.floor(Date.now() / 1000),
    generatedIso: new Date().toISOString(),
    snapshotIso: metaData?.generatedIso || null,
    environment: 'demo',
    dataSummary: {
      historyMarkets: Object.keys(engineState?.history || {}).length,
      observations: timeline.events.length,
      spanHours: startTs && endTs ? round((endTs - startTs) / 3600, 1) : 0,
      startIso: startTs ? new Date(startTs * 1000).toISOString() : null,
      endIso: endTs ? new Date(endTs * 1000).toISOString() : null,
      resolutions: resolutions.length,
      alerts: alerts.length,
      orderbooks: Object.keys(orderbooks).length,
      marketsScanned: markets.length,
    },
    feeSchedule: {
      takerFormula: 'round_up(M × 0.07 × C × P × (1 − P))',
      makerFormula: 'round_up(M × 0.0175 × C × P × (1 − P))',
      roundingNote: 'Centicent ($0.0001) per July 7, 2026 official Kalshi Fee Schedule PDF; cent rounding available as conservative bound.',
      verifiedOverrides: SERIES_FEE_OVERRIDES,
      sources: [
        'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
        'https://kalshi.com/fee-schedule',
        'https://docs.kalshi.com/getting_started/fee_rounding',
        'https://kalshi.com/research/kalshi-research-calibration.pdf',
      ],
    },
    executiveFinding,
    verdictCounts: hypotheses.reduce((acc, h) => { acc[h.verdict] = (acc[h.verdict] || 0) + 1; return acc; }, {}),
    microstructure,
    calibration,
    liveAudit,
    hypotheses: ranked,
  };
}

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function main() {
  const args = process.argv.slice(2);
  const flag = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] ? args[i + 1] : def;
  };
  const dataDir = path.resolve(ROOT, flag('data', 'data/live'));
  const outPrimary = path.resolve(ROOT, flag('out', 'data/live/strategy-lab.json'));
  const outDocs = path.resolve(ROOT, flag('docs-out', 'docs/kalshi-live/data/strategy-lab.json'));

  const engineState = readJsonSafe(path.join(dataDir, 'engine-state.json'), { history: {}, tracked: {}, alerts: [], resolutions: [] });
  const alertsData = readJsonSafe(path.join(dataDir, 'alerts.json'), { alerts: [] });
  const marketsData = readJsonSafe(path.join(dataDir, 'markets.json'), []);
  const orderbooksData = readJsonSafe(path.join(dataDir, 'orderbooks.json'), { orderbooks: {} });
  const portfolioData = readJsonSafe(path.join(dataDir, 'portfolio.json'), {});
  const resolutionsData = readJsonSafe(path.join(dataDir, 'resolutions.json'), { resolutions: [] });
  const metaData = readJsonSafe(path.join(dataDir, 'meta.json'), {});

  const result = runStrategyLab({ engineState, alertsData, marketsData, orderbooksData, portfolioData, resolutionsData, metaData });
  const json = JSON.stringify(result, null, 2);

  fs.mkdirSync(path.dirname(outPrimary), { recursive: true });
  fs.writeFileSync(outPrimary, json + '\n');
  if (!args.includes('--no-docs')) {
    fs.mkdirSync(path.dirname(outDocs), { recursive: true });
    fs.writeFileSync(outDocs, json + '\n');
  }

  console.log(`Strategy Lab complete (${result.dataSummary.observations} obs, ${result.dataSummary.historyMarkets} mkts, ${result.dataSummary.resolutions} resolutions)`);
  console.log(`Executive finding: ${result.executiveFinding}`);
  for (const h of result.hypotheses) {
    console.log(`  ${h.id.padEnd(24)} | ${h.verdict.padEnd(19)} | N=${String(h.baseline.closedCount).padStart(2)} | net=${String(h.baseline.realizedNetPnl.toFixed(2)).padStart(7)} | fees=${h.baseline.totalFees.toFixed(2)} | HHI=${h.axes.concentration.hhi}`);
  }
  console.log(`High-ROI suspect/flicker alerts: ${result.liveAudit.highRoiSuspectCount}/${result.liveAudit.highRoiTotal} (${Math.round(result.liveAudit.highRoiSuspectShare * 100)}%)`);
  console.log(`Wrote ${path.relative(ROOT, outPrimary)}${args.includes('--no-docs') ? '' : ' and ' + path.relative(ROOT, outDocs)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
