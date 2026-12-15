/**
 * Strategy Lab core — hypothesis testing over recorded Kalshi DEMO observations.
 *
 * Pure logic, no I/O. Everything here is deterministic given a seed so results are
 * reproducible and testable (`tests/lab-strategy.test.mjs`).
 *
 * Causality rules (mirroring lib/desk-backtest.mjs):
 *  - Signals are evaluated strictly at observation time; a market's final result is
 *    applied only when the resolution was publicly recorded (resolutionMode:'observed'
 *    uses the collector's `resolvedAt` timestamp — the first time the result was known).
 *  - Entries fill at the displayed ask of the first observation after the signal.
 *  - Exits are target / stop / time-stop at the liquidation bid, resolution payout,
 *    or an end-of-sample mark.
 *
 * Official references:
 *  - Candlesticks: https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *  - Markets:      https://docs.kalshi.com/api-reference/market/get-markets
 *  - Fees:         https://docs.kalshi.com/getting_started/fee_rounding
 *  - Deflated Sharpe / PSR: Bailey & López de Prado (2014)
 *    https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551
 *  - Permutation tests: https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html
 */
import {
  STRATEGIES,
  quoteOf,
  swingBetween,
  takerFee,
  executableEntry,
  liquidationPrice,
  scoreSwingCandidate,
  priceTicks,
} from '../../lib/desk-core.mjs';

export const LAB_VERSION = 'strategy-lab-v1';

/** Deterministic LCG (Numerical Recipes constants). Returns fn() -> [0,1). */
export function lcg(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function round4(x) {
  return Math.round(x * 1e4) / 1e4;
}

/**
 * Convert collector engine state + market snapshot into the tick/meta shapes the
 * replay consumes. History points are `[tsSeconds, last, yesBid, yesAsk]` (the
 * collector merges REST observations and official hourly candle closes into one
 * series keyed by timestamp).
 */
export function ticksFromState(state, marketsList) {
  const metaByTicker = new Map();
  for (const m of marketsList || []) {
    if (!m || !m.ticker) continue;
    metaByTicker.set(m.ticker, {
      ticker: m.ticker,
      topic: m.topic ?? null,
      event_ticker: m.event_ticker ?? null,
      title: m.title ?? m.ticker,
      close_time: m.close_time ?? null,
      fee_multiplier: m.fee_multiplier ?? 1,
      // desk-core field names (mapped, never invented: null when the snapshot lacks them)
      volume_24h_fp: m.volume24h ?? m.volume_24h_fp ?? null,
      yes_bid_size_fp: m.yes_bid_size_fp ?? null,
      yes_ask_size_fp: m.yes_ask_size_fp ?? null,
      kalshi_url: m.kalshi_url || `https://kalshi.com/events/${m.event_ticker || ''}`,
    });
  }
  const resByTicker = new Map();
  for (const r of state?.resolutions || []) {
    if (!r || !r.ticker) continue;
    resByTicker.set(r.ticker, {
      result: String(r.result || '').toLowerCase(),
      settlementTs: r.settlementTs || null,
      resolvedAt: r.resolvedAt || null,
    });
  }
  const ticks = [];
  for (const [ticker, pts] of Object.entries(state?.history || {})) {
    if (!Array.isArray(pts)) continue;
    for (const p of pts) {
      const [ts, last, bid, ask] = p;
      if (!Number.isFinite(ts) || !Number.isFinite(last)) continue;
      ticks.push({
        ticker,
        ts: ts * 1000,
        observed_at: new Date(ts * 1000).toISOString(),
        last_price_dollars: last,
        yes_bid_dollars: bid > 0 ? bid : 0,
        yes_ask_dollars: ask > 0 ? ask : 0,
        // Single-book identity (official Create Order V2 note: everything quotes
        // from the YES side; NO = 1 - YES): complements only when a real quote exists.
        no_bid_dollars: ask > 0 ? round4(1 - ask) : 0,
        no_ask_dollars: bid > 0 ? round4(1 - bid) : 0,
      });
    }
  }
  ticks.sort((a, b) => a.ts - b.ts || (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0));
  return { ticks, metaByTicker, resByTicker };
}

/** Worsen both sides of every quote by `slip` dollars (adverse fills / wider spread). */
export function stressTicks(ticks, slip) {
  if (!slip) return ticks;
  return ticks.map((t) => ({
    ...t,
    yes_bid_dollars: t.yes_bid_dollars > 0 ? Math.max(0, round4(t.yes_bid_dollars - slip)) : 0,
    yes_ask_dollars: t.yes_ask_dollars > 0 ? Math.min(1, round4(t.yes_ask_dollars + slip)) : 0,
    no_bid_dollars: t.no_bid_dollars > 0 ? Math.max(0, round4(t.no_bid_dollars - slip)) : 0,
    no_ask_dollars: t.no_ask_dollars > 0 ? Math.min(1, round4(t.no_ask_dollars + slip)) : 0,
  }));
}

export const BASE_RULES = Object.freeze({
  swing_fade: { thresholdTicks: 1000, spreadMax: 0.06, target: 0.08, stop: 0.05, maxMinutes: 15, maxEntry: 1 },
  swing_momentum: { thresholdTicks: 1000, spreadMax: 1, target: 0.12, stop: 0.06, maxMinutes: 30, maxEntry: 1 },
  liquid_payoff: { thresholdTicks: 1000, spreadMax: 1, target: 0.15, stop: 0.08, maxMinutes: 240, maxEntry: 1 },
});

function rulesFor(strategyKey, params = {}) {
  const base = BASE_RULES[strategyKey] || BASE_RULES.swing_fade;
  return {
    ...base,
    stake: params.stake ?? STRATEGIES[strategyKey]?.stake ?? 10,
    maxOpen: params.maxOpen ?? 20,
    ...Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null)),
  };
}

/**
 * Parametrized causal replay. Same semantics as lib/desk-backtest.mjs runBacktest
 * (cross-checked on default params by tests/lab-strategy.test.mjs) plus:
 *  - adjustable rule parameters (for sensitivity grids),
 *  - resolutionMode 'observed' (settle at recorded, publicly-known resolutions),
 *  - sideFlipRng (permutation null: coin-flip the entry side).
 */
export function replay({ strategyKey, ticks, markets, resolutions, params = {}, resolutionMode = 'none', sideFlipRng = null }) {
  if (!STRATEGIES[strategyKey]) throw new Error(`Unknown strategy: ${strategyKey}`);
  const R = rulesFor(strategyKey, params);
  const ordered = [...ticks].sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at) || (a.ticker < b.ticker ? -1 : 1));
  const latest = new Map();
  const open = new Map();
  const closed = [];
  const anchors = new Map();
  const startingEquity = params.startingEquity ?? 10_000;
  let cash = startingEquity;
  let peak = startingEquity;
  let maxDrawdown = 0;
  let tradeCount = 0;

  const settleIfResolved = (ticker, atMs) => {
    if (resolutionMode !== 'observed') return null;
    const res = resolutions?.get ? resolutions.get(ticker) : null;
    if (!res || !['yes', 'no'].includes(res.result)) return null;
    const knownAt = res.resolvedAt ? Date.parse(typeof res.resolvedAt === 'number' ? new Date(res.resolvedAt > 1e12 ? res.resolvedAt : res.resolvedAt * 1000).toISOString() : res.resolvedAt) : NaN;
    if (!Number.isFinite(knownAt) || knownAt > atMs) return null; // not public yet
    return res.result;
  };

  for (const tick of ordered) {
    const meta = markets?.get ? markets.get(tick.ticker) : markets?.[tick.ticker];
    if (!meta) continue;
    const atMs = Date.parse(tick.observed_at);
    const market = { ...meta, ...tick };
    latest.set(tick.ticker, market);

    const existing = open.get(tick.ticker);
    let exitedOnThisObservation = false;
    if (existing) {
      let exit = null;
      const resolved = settleIfResolved(tick.ticker, atMs);
      if (resolved) {
        const payout = resolved === existing.side ? 1 : 0;
        exit = { exit_price: payout, reason: `resolved_${resolved}`, fee: 0, resolved: true, at: tick.observed_at };
      } else {
        const exitPrice = liquidationPrice(market, existing.side);
        if (exitPrice !== null) {
          const move = exitPrice - Number(existing.entry_price);
          const ageMinutes = (atMs - Date.parse(existing.opened_at)) / 60_000;
          if (move >= R.target) exit = { exit_price: exitPrice, reason: 'target', fee: takerFee(exitPrice, existing.quantity), at: tick.observed_at };
          else if (move <= -R.stop) exit = { exit_price: exitPrice, reason: 'stop', fee: takerFee(exitPrice, existing.quantity), at: tick.observed_at };
          else if (ageMinutes >= R.maxMinutes) exit = { exit_price: exitPrice, reason: 'time_exit', fee: takerFee(exitPrice, existing.quantity), at: tick.observed_at };
        }
      }
      if (exit) {
        const proceeds = Number(existing.quantity) * Number(exit.exit_price);
        const cost = Number(existing.quantity) * Number(existing.entry_price);
        const pnl = proceeds - cost - Number(existing.entry_fee_estimate || 0) - Number(exit.fee || 0);
        cash += proceeds - Number(exit.fee || 0);
        closed.push({ ...existing, ...exit, realized_pnl: pnl });
        open.delete(tick.ticker);
        exitedOnThisObservation = true; // canonical engine skips new signals on an exit tick
      }
    }

    // Entry signal: same anchor cadence as lib/desk-backtest.mjs.
    const lastTicks = exitedOnThisObservation ? null : priceTicks(tick.last_price_dollars);
    if (lastTicks !== null && lastTicks > 0 && lastTicks < 10_000 && !open.has(tick.ticker)) {
      let anchor = anchors.get(tick.ticker);
      if (!anchor) {
        anchors.set(tick.ticker, { price: lastTicks, at: tick.observed_at, lastSeen: lastTicks });
      } else if (anchor.lastSeen !== lastTicks) {
        if (Date.parse(tick.observed_at) - Date.parse(anchor.at) > 300_000) {
          anchor = { price: anchor.lastSeen, at: tick.observed_at, lastSeen: anchor.lastSeen };
        }
        const swing = swingBetween(anchor.price / 10_000, lastTicks / 10_000, R.thresholdTicks);
        if (swing) {
          let side = null;
          if (strategyKey === 'swing_fade') {
            side = swing.direction === 'up' ? 'no' : 'yes';
            if ((quoteOf(market).spread ?? 1) > R.spreadMax) side = null;
          } else if (strategyKey === 'swing_momentum') {
            side = swing.direction === 'up' ? 'yes' : 'no';
          } else if (strategyKey === 'liquid_payoff') {
            const model = scoreSwingCandidate(market, swing, atMs);
            if (model?.model_liked && model.candidate_entry !== null && (quoteOf(market).spread ?? 1) <= R.spreadMax) {
              side = model.candidate_side;
            }
          }
          if (side && sideFlipRng && sideFlipRng() < 0.5) side = side === 'yes' ? 'no' : 'yes';
          if (side && open.size < R.maxOpen) {
            const entry = executableEntry(market, side);
            const quantity = entry ? Math.floor(R.stake / entry) : 0;
            if (entry !== null && quantity >= 1 && !(R.maxEntry && entry > R.maxEntry)) {
              const fee = takerFee(entry, quantity, meta.fee_multiplier || 1) || 0;
              const debit = quantity * entry + fee;
              if (debit <= cash) {
                cash -= debit;
                open.set(tick.ticker, {
                  strategy: strategyKey,
                  trade_type: STRATEGIES[strategyKey].tradeType,
                  side,
                  entry_price: entry,
                  quantity,
                  entry_fee_estimate: fee,
                  opened_at: tick.observed_at,
                  ticker: tick.ticker,
                  topic: meta.topic ?? null,
                  event_ticker: meta.event_ticker ?? null,
                  swing_delta: swing.delta,
                });
                tradeCount += 1;
              }
            }
          }
          anchors.set(tick.ticker, { price: lastTicks, at: tick.observed_at, lastSeen: lastTicks });
        } else {
          anchors.set(tick.ticker, { ...anchor, lastSeen: lastTicks });
        }
      }
    }

    // Mark-to-market for drawdown.
    let marked = cash;
    for (const [ticker, trade] of open) {
      const current = latest.get(ticker);
      const resolved = settleIfResolved(ticker, atMs);
      const value = resolved ? (resolved === trade.side ? 1 : 0)
        : (liquidationPrice(current, trade.side) ?? quoteOf(current).mark ?? Number(trade.entry_price));
      marked += Number(trade.quantity) * value;
    }
    peak = Math.max(peak, marked);
    maxDrawdown = Math.max(maxDrawdown, peak - marked);
  }

  let endingEquity = cash;
  for (const [ticker, trade] of open) {
    const current = latest.get(ticker);
    const value = liquidationPrice(current, trade.side) ?? quoteOf(current).mark ?? Number(trade.entry_price);
    endingEquity += Number(trade.quantity) * value;
  }
  const wins = closed.filter((t) => t.realized_pnl > 0).length;
  const realizedPnl = closed.reduce((s, t) => s + t.realized_pnl, 0);
  const timestamps = ordered.map((t) => Date.parse(t.observed_at)).filter(Number.isFinite);
  return {
    strategy: strategyKey,
    params: R,
    data_start: timestamps.length ? new Date(Math.min(...timestamps)).toISOString() : null,
    data_end: timestamps.length ? new Date(Math.max(...timestamps)).toISOString() : null,
    tick_count: ordered.length,
    trade_count: tradeCount,
    closed_trade_count: closed.length,
    open_trade_count: open.size,
    win_count: closed.length ? wins : null,
    win_rate: closed.length ? wins / closed.length : null,
    starting_equity: startingEquity,
    ending_equity: endingEquity,
    realized_pnl: realizedPnl,
    max_drawdown: maxDrawdown,
    closed_trades: closed,
    open_trades: [...open.values()],
  };
}

/** Fold boundaries: split the sorted unique timestamps into `folds` contiguous blocks. */
export function foldSplits(ticks, folds) {
  const times = [...new Set(ticks.map((t) => Date.parse(t.observed_at)))].sort((a, b) => a - b);
  const n = Math.max(1, folds);
  const bounds = [];
  for (let i = 0; i <= n; i++) bounds.push(times[Math.min(times.length - 1, Math.floor((i * times.length) / n))]);
  bounds[0] = -Infinity;
  bounds[n] = Infinity;
  return bounds;
}

function ticksBetween(ticks, lo, hi) {
  return ticks.filter((t) => {
    const ts = Date.parse(t.observed_at);
    return ts > lo && ts <= hi;
  });
}

/** Per-fold out-of-sample results (state resets at each fold boundary). */
export function walkForward({ strategyKey, ticks, markets, resolutions, params, folds = 4, resolutionMode = 'observed' }) {
  const bounds = foldSplits(ticks, folds);
  const rows = [];
  for (let i = 0; i < folds; i++) {
    const slice = ticksBetween(ticks, bounds[i], bounds[i + 1]);
    const run = replay({ strategyKey, ticks: slice, markets, resolutions, params, resolutionMode });
    rows.push({
      fold: i + 1,
      from: run.data_start,
      to: run.data_end,
      ticks: run.tick_count,
      trades: run.trade_count,
      closed: run.closed_trade_count,
      realized_pnl: run.realized_pnl,
      ending_equity: run.ending_equity,
      max_drawdown: run.max_drawdown,
    });
  }
  return rows;
}

/**
 * Walk-forward optimization over a parameter grid: for each fold k >= 2 the cell is
 * chosen on folds 1..k-1 (cumulative history) and evaluated on fold k only.
 * Returns out-of-sample per-fold P&L and the in-hindsight best cell (overfit benchmark).
 */
export function walkForwardOptimize({ strategyKey, ticks, markets, resolutions, grid, folds = 4, resolutionMode = 'observed' }) {
  const bounds = foldSplits(ticks, folds);
  const cells = expandGrid(grid);
  const oos = [];
  for (let k = 1; k < folds; k++) {
    const trainTicks = ticksBetween(ticks, -Infinity, bounds[k]);
    const testTicks = ticksBetween(ticks, bounds[k], bounds[k + 1]);
    if (!trainTicks.length || !testTicks.length) continue;
    let best = null;
    for (const cell of cells) {
      const r = replay({ strategyKey, ticks: trainTicks, markets, resolutions, params: cell, resolutionMode });
      if (!best || r.realized_pnl > best.result.realized_pnl) best = { cell, result: r };
    }
    const test = replay({ strategyKey, ticks: testTicks, markets, resolutions, params: best.cell, resolutionMode });
    oos.push({
      fold: k + 1,
      chosen_params: best.cell,
      train_pnl: best.result.realized_pnl,
      test_pnl: test.realized_pnl,
      test_trades: test.trade_count,
      test_equity: test.ending_equity,
    });
  }
  // Hindsight best cell on the full sample — the overfit benchmark, never the claim.
  let hindsight = null;
  for (const cell of cells) {
    const r = replay({ strategyKey, ticks, markets, resolutions, params: cell, resolutionMode });
    if (!hindsight || r.realized_pnl > hindsight.result.realized_pnl) hindsight = { cell, result: r };
  }
  return { oos, hindsight: hindsight ? { cell: hindsight.cell, realized_pnl: hindsight.result.realized_pnl, trades: hindsight.result.trade_count } : null };
}

export function expandGrid(grid) {
  const keys = Object.keys(grid);
  if (!keys.length) return [{}];
  let combos = [{}];
  for (const key of keys) {
    const next = [];
    for (const combo of combos) {
      for (const value of grid[key]) next.push({ ...combo, [key]: value });
    }
    combos = next;
  }
  return combos;
}

/** Percentile bootstrap CI for the mean of `values`, plus P(mean <= 0). */
export function bootstrapCI(values, { reps = 2000, seed = 42 } = {}) {
  const vals = values.filter((v) => Number.isFinite(v));
  if (!vals.length) return { n: 0, mean: null, ci95: [null, null], pMeanLe0: null, reps, seed };
  const rng = lcg(seed);
  const means = [];
  for (let r = 0; r < reps; r++) {
    let s = 0;
    for (let i = 0; i < vals.length; i++) s += vals[Math.floor(rng() * vals.length)];
    means.push(s / vals.length);
  }
  means.sort((a, b) => a - b);
  const q = (p) => means[Math.min(means.length - 1, Math.max(0, Math.floor(p * means.length)))];
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  const le0 = means.filter((m) => m <= 0).length / means.length;
  return { n: vals.length, mean, ci95: [q(0.025), q(0.975)], pMeanLe0: le0, reps, seed };
}

/**
 * Permutation test against the "directions are noise" null: each entry side is
 * flipped with probability 0.5 by a seeded RNG. p = (1 + #{null >= actual}) / (reps + 1).
 */
export function permutationTest({ strategyKey, ticks, markets, resolutions, params = {}, reps = 200, seed = 7, resolutionMode = 'observed' }) {
  const actual = replay({ strategyKey, ticks, markets, resolutions, params, resolutionMode });
  const rng = lcg(seed);
  const nullPnls = [];
  for (let i = 0; i < reps; i++) {
    const coin = lcg(Math.floor(rng() * 2 ** 31) + 1);
    const run = replay({ strategyKey, ticks, markets, resolutions, params, resolutionMode, sideFlipRng: coin });
    nullPnls.push(run.realized_pnl);
  }
  const ge = nullPnls.filter((p) => p >= actual.realized_pnl).length;
  return {
    actual_pnl: actual.realized_pnl,
    null_mean: nullPnls.reduce((s, v) => s + v, 0) / (nullPnls.length || 1),
    null_p95: [...nullPnls].sort((a, b) => a - b)[Math.floor(0.95 * nullPnls.length)] ?? null,
    p_value: (1 + ge) / (reps + 1),
    reps,
    seed,
  };
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26 erf approximation, |err| < 1.5e-7). */
export function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p = d * t * (1.330274429 - t * (1.821255978 - t * (1.781477937 - t * (0.356563782 + t * 0.319381530))));
  return x >= 0 ? 1 - p : p;
}

/** Inverse standard normal CDF — Acklam's rational approximation (max |err| ~1.15e-9). */
export function normInv(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let q, r;
  if (p < pl) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pl) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  q = p - 0.5;
  r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * Deflated Sharpe Ratio (Bailey & López de Prado 2014, SSRN 2460551).
 * - tradeReturns: per-trade returns (pnl / cost),
 * - trialSharpes: Sharpe ratios of every variant tried (selection-bias correction),
 * - annualization is deliberately NOT applied: these are per-trade statistics.
 */
export function deflatedSharpe({ tradeReturns, trialSharpes }) {
  const rs = tradeReturns.filter((v) => Number.isFinite(v));
  const T = rs.length;
  if (T < 3) return { valid: false, reason: 'needs >= 3 trade returns', T };
  const mean = rs.reduce((s, v) => s + v, 0) / T;
  const varr = rs.reduce((s, v) => s + (v - mean) ** 2, 0) / (T - 1);
  const sd = Math.sqrt(varr);
  if (!(sd > 0)) return { valid: false, reason: 'zero variance of trade returns', T };
  const skew = rs.reduce((s, v) => s + ((v - mean) / sd) ** 3, 0) / T;
  const kurt = rs.reduce((s, v) => s + ((v - mean) / sd) ** 4, 0) / T;
  const sr = mean / sd;
  const denom = Math.sqrt(Math.max(1e-12, 1 - skew * sr + ((kurt - 1) / 4) * sr * sr));
  const psr0 = normCdf(((sr - 0) * Math.sqrt(T - 1)) / denom);

  const trials = (trialSharpes || []).filter((v) => Number.isFinite(v));
  let dsr = null;
  let expectedMaxSr = null;
  if (trials.length >= 2) {
    const N = trials.length;
    const tMean = trials.reduce((s, v) => s + v, 0) / N;
    const vSr = trials.reduce((s, v) => s + (v - tMean) ** 2, 0) / (N - 1) || 1;
    const eg = 0.5772156649015329;
    expectedMaxSr = Math.sqrt(vSr) * ((1 - eg) * normInv(1 - 1 / N) + eg * normInv(1 - 1 / (N * Math.E)));
    dsr = normCdf(((sr - expectedMaxSr) * Math.sqrt(T - 1)) / denom);
  }
  return {
    valid: true,
    T,
    mean_trade_return: mean,
    sharpe_per_trade: sr,
    skew,
    kurtosis: kurt,
    psr_vs_zero: psr0,
    trials: trials.length,
    expected_max_sharpe: expectedMaxSr,
    deflated_sharpe: dsr,
    source: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551',
  };
}
