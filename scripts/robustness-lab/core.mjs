/**
 * Robustness Lab core — pure, deterministic logic (session 3bd8709b).
 *
 * Implements the pre-registered rules in scripts/robustness-lab/HYPOTHESIS.md
 * (committed BEFORE the first run). The lab reads ONLY the committed official
 * Kalshi DEMO candlestick dataset (docs/strategy-lab/data/history-dataset.json;
 * GET /series/{series}/markets/{ticker}/candlesticks,
 * https://docs.kalshi.com/api-reference/market/get-market-candlesticks) and the
 * official fee-schedule calculator in scripts/strategy-lab/fees.mjs
 * (https://kalshi.com/docs/kalshi-fee-schedule.pdf, effective 2026-07-07).
 *
 * No network, no I/O, no look-ahead:
 *   - entries use the quote of the bar at the signal time only,
 *   - exits use the market's recorded settlement result (hold-to-resolution),
 *   - missing bars are missing (no trade), never inferred.
 */
import { takerFee } from '../strategy-lab/fees.mjs';

export const LAB_VERSION = 'robustness-lab-3bd8709b.1';
export const CONTRACTS = 10;
export const R1 = Object.freeze({ bandLo: 0.70, bandHi: 0.95, maxSpread: 0.06, windowHours: 24 });
export const R2R3 = Object.freeze({ moveLo: 0.10, maxGapMinutes: 61 });

/** Deterministic LCG (Numerical Recipes constants). Returns fn() -> [0,1). */
export function lcg(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const r4 = (x) => Math.round(x * 1e4) / 1e4;

/**
 * Valid bars per market (pre-registered definition): bid > 0, ask < 1,
 * ask > bid, t <= close_ts, sorted ascending by t. Returned with the market's
 * recorded result and series ticker.
 */
export function validBars(market) {
  const closeTs = Number(market.close_ts);
  return (market.bars || [])
    .filter((b) => Number.isFinite(b.t) && b.t <= closeTs && b.bid > 0 && b.ask < 1 && b.ask > b.bid)
    .sort((a, b) => a.t - b.t);
}

export function midOf(bar) {
  return (Number(bar.bid) + Number(bar.ask)) / 2;
}

/**
 * YES-leg economics: buying side 'yes' pays yes_ask at the bar; buying 'no'
 * pays no_ask = 1 - yes_bid (single-book identity, Create Order V2 docs).
 */
export function sideAsk(bar, side) {
  return side === 'yes' ? Number(bar.ask) : r4(1 - Number(bar.bid));
}

export function sidePayout(result, side) {
  return String(result) === side ? 1 : 0;
}

/**
 * P&L for one trade in dollars (CONTRACTS contracts, taker fee on entry at the
 * fill price, $0 settlement fee per the official fee schedule). `slip` worsens
 * the entry (cost stress); `feeMult` scales the taker fee (fee stress).
 */
export function tradePnl({ entryPrice, result, side, seriesTicker, contracts = CONTRACTS, slip = 0, feeMult = 1 }) {
  const price = Math.min(0.99, Math.max(0.01, r4(entryPrice + slip)));
  const fee = takerFee(price, contracts, { seriesTicker }) * feeMult;
  const payout = sidePayout(result, side);
  const gross = contracts * (payout - price);
  return { price, fee: Math.round(fee * 1e4) / 1e4, payout, pnl: Math.round((gross - fee) * 1e4) / 1e4 };
}

/** R1 signal for one market: first valid bar in the final 24h inside the band and spread cap. */
export function r1Signal(market) {
  const bars = validBars(market);
  const closeTs = Number(market.close_ts);
  const from = closeTs - R1.windowHours * 3600;
  for (const b of bars) {
    if (b.t > from && b.t <= closeTs) {
      const spread = r4(Number(b.ask) - Number(b.bid));
      if (Number(b.ask) >= R1.bandLo && Number(b.ask) <= R1.bandHi && spread <= R1.maxSpread) {
        return { bar: b, ask: Number(b.ask), spread, windowFrom: from };
      }
    }
  }
  return null;
}

/** R1 random-time placebo: uniform valid bar inside the same final-24h window (seeded RNG). */
export function r1PlaceboTrade(market, rng) {
  const bars = validBars(market);
  const closeTs = Number(market.close_ts);
  const from = closeTs - R1.windowHours * 3600;
  const win = bars.filter((b) => b.t > from && b.t <= closeTs);
  if (!win.length) return null;
  const b = win[Math.floor(rng() * win.length)];
  return { entryPrice: Number(b.ask), result: market.result, side: 'yes', seriesTicker: market.series_ticker, barT: b.t };
}

/**
 * R2/R3 signals for one market: every consecutive valid-bar pair with
 * 0 < dt <= 61 min and |Δmid| >= 0.10. Returns the signal bar and direction.
 */
export function swingSignals(market) {
  const bars = validBars(market);
  const out = [];
  for (let i = 1; i < bars.length; i++) {
    const a = bars[i - 1];
    const b = bars[i];
    const dtMin = (b.t - a.t) / 60;
    if (!(dtMin > 0 && dtMin <= R2R3.maxGapMinutes)) continue;
    const dm = r4(midOf(b) - midOf(a));
    if (Math.abs(dm) >= R2R3.moveLo - 1e-9) out.push({ bar: b, prev: a, move: dm, direction: dm > 0 ? 'up' : 'down' });
  }
  return out;
}

/**
 * Build trades for a hypothesis over the dataset. `mode`:
 *   'primary'   — R1: one trade per market; R2/R3: first eligible signal per market.
 *   'all'       — R2/R3 only: every eligible signal (secondary diagnostic, not gated).
 * Each trade keeps both sides' entry prices at the signal bar so the side-flip
 * permutation null can be evaluated without re-reading bars.
 */
export function buildTrades(markets, hypothesis, { mode = 'primary' } = {}) {
  const trades = [];
  const events = new Set();
  for (const m of markets) {
    if (!m || (m.result !== 'yes' && m.result !== 'no')) continue;
    if (hypothesis === 'R1') {
      const sig = r1Signal(m);
      if (!sig) continue;
      const tp = tradePnl({ entryPrice: sig.ask, result: m.result, side: 'yes', seriesTicker: m.series_ticker });
      trades.push({
        hypothesis, ticker: m.ticker, event_ticker: m.event_ticker, topic: m.topic,
        settlement_ts: m.settlement_ts, signal_ts: sig.bar.t, side: 'yes', result: m.result,
        entry_price: tp.price, fee: tp.fee, pnl: tp.pnl, spread: sig.spread,
        yes_ask: Number(sig.bar.ask), no_ask: r4(1 - Number(sig.bar.bid)),
        series_ticker: m.series_ticker, period_interval: m.period_interval,
      });
    } else if (hypothesis === 'R2' || hypothesis === 'R3') {
      const sigs = swingSignals(m);
      const chosen = mode === 'all' ? sigs : sigs.slice(0, 1);
      for (const s of chosen) {
        const side = hypothesis === 'R2'
          ? (s.direction === 'up' ? 'no' : 'yes') // fade: buy the side that got cheaper
          : (s.direction === 'up' ? 'yes' : 'no'); // momentum: buy the side that moved
        const ask = sideAsk(s.bar, side);
        if (!(ask > 0 && ask < 1)) continue;
        const tp = tradePnl({ entryPrice: ask, result: m.result, side, seriesTicker: m.series_ticker });
        trades.push({
          hypothesis, ticker: m.ticker, event_ticker: m.event_ticker, topic: m.topic,
          settlement_ts: m.settlement_ts, signal_ts: s.bar.t, side, result: m.result,
          entry_price: tp.price, fee: tp.fee, pnl: tp.pnl, move: s.move, direction: s.direction,
          yes_ask: Number(s.bar.ask), no_ask: r4(1 - Number(s.bar.bid)),
          series_ticker: m.series_ticker, period_interval: m.period_interval,
        });
      }
    }
    if (trades.length && trades[trades.length - 1].event_ticker === m.event_ticker) events.add(m.event_ticker);
  }
  trades.sort((a, b) => a.settlement_ts - b.settlement_ts || (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0));
  // distinct events computed over the returned trades (independent of iteration order)
  for (const t of trades) events.add(t.event_ticker);
  return { trades, events: [...events].sort() };
}

export function sumPnl(trades) {
  return Math.round(trades.reduce((s, t) => s + t.pnl, 0) * 1e4) / 1e4;
}

/** Event-clustered bootstrap on the mean per-trade P&L (resamples events with replacement). */
export function eventBootstrap(trades, { reps = 2000, seed = 42 } = {}) {
  const byEvent = new Map();
  for (const t of trades) {
    const key = t.event_ticker || t.ticker;
    if (!byEvent.has(key)) byEvent.set(key, []);
    byEvent.get(key).push(t.pnl);
  }
  const clusters = [...byEvent.values()];
  if (!clusters.length) return { n: 0, n_events: 0, mean: null, ci95: [null, null], pMeanLe0: null, reps, seed };
  const rng = lcg(seed);
  const means = [];
  for (let r = 0; r < reps; r++) {
    let s = 0;
    let c = 0;
    for (let i = 0; i < clusters.length; i++) {
      const cl = clusters[Math.floor(rng() * clusters.length)];
      for (const v of cl) { s += v; c++; }
    }
    means.push(s / c);
  }
  means.sort((a, b) => a - b);
  const q = (p) => means[Math.min(means.length - 1, Math.max(0, Math.floor(p * means.length)))];
  const mean = trades.reduce((s, t) => s + t.pnl, 0) / trades.length;
  return {
    n: trades.length,
    n_events: clusters.length,
    mean: Math.round(mean * 1e4) / 1e4,
    ci95: [Math.round(q(0.025) * 1e4) / 1e4, Math.round(q(0.975) * 1e4) / 1e4],
    pMeanLe0: means.filter((v) => v <= 0).length / means.length,
    reps,
    seed,
  };
}

/**
 * Side-flip permutation null for R2/R3 (pre-registered): each trade's economic
 * side is flipped with probability 0.5; P&L is recomputed from the stored
 * yes_ask / no_ask at the same signal bar (fee rules identical).
 */
export function sideFlipPermutation(trades, { reps = 2000, seed = 7 } = {}) {
  const actual = sumPnl(trades);
  if (!trades.length) return { actual_pnl: 0, null_mean: 0, null_p95: null, p_value: 1, reps, seed };
  const rng = lcg(seed);
  const nullTotals = [];
  for (let r = 0; r < reps; r++) {
    let total = 0;
    for (const t of trades) {
      const flip = rng() < 0.5;
      const side = flip ? (t.side === 'yes' ? 'no' : 'yes') : t.side;
      const price = side === 'yes' ? t.yes_ask : t.no_ask;
      const ok = price > 0 && price < 1;
      const tp = tradePnl({ entryPrice: ok ? price : t.entry_price, result: t.result, side, seriesTicker: t.series_ticker });
      total += tp.pnl;
    }
    nullTotals.push(total);
  }
  const ge = nullTotals.filter((v) => v >= actual).length;
  nullTotals.sort((a, b) => a - b);
  return {
    actual_pnl: actual,
    null_mean: Math.round((nullTotals.reduce((s, v) => s + v, 0) / reps) * 1e4) / 1e4,
    null_p95: Math.round(nullTotals[Math.floor(0.95 * reps)] * 1e4) / 1e4,
    p_value: (1 + ge) / (reps + 1),
    reps,
    seed,
  };
}

/**
 * Random-time placebo null for R1 (pre-registered): for each actual trade's
 * market, enter YES at a uniformly random valid bar in the same final-24h
 * window; total P&L over the same number of markets is the null statistic.
 */
export function randomTimePlacebo(markets, actualTrades, { reps = 2000, seed = 11 } = {}) {
  const actual = sumPnl(actualTrades);
  const tickers = new Set(actualTrades.map((t) => t.ticker));
  const chosen = markets.filter((m) => tickers.has(m.ticker));
  if (!chosen.length) return { actual_pnl: actual, null_mean: 0, null_p95: null, p_value: 1, reps, seed };
  const rng = lcg(seed);
  const nullTotals = [];
  for (let r = 0; r < reps; r++) {
    let total = 0;
    for (const m of chosen) {
      const p = r1PlaceboTrade(m, rng);
      if (!p) continue;
      total += tradePnl({ entryPrice: p.entryPrice, result: p.result, side: 'yes', seriesTicker: p.seriesTicker }).pnl;
    }
    nullTotals.push(total);
  }
  const ge = nullTotals.filter((v) => v >= actual).length;
  nullTotals.sort((a, b) => a - b);
  return {
    actual_pnl: actual,
    null_mean: Math.round((nullTotals.reduce((s, v) => s + v, 0) / reps) * 1e4) / 1e4,
    null_p95: Math.round(nullTotals[Math.floor(0.95 * reps)] * 1e4) / 1e4,
    p_value: (1 + ge) / (reps + 1),
    reps,
    seed,
  };
}

/** Four contiguous time folds by settlement_ts, equal trade count. */
export function timeFolds(trades, folds = 4) {
  const n = trades.length;
  if (!n) return [];
  const out = Array.from({ length: folds }, (_, i) => ({ fold: i + 1, n: 0, pnl: 0, tickers: [] }));
  for (let i = 0; i < n; i++) {
    // fold boundary at ceil(i * folds / n) - 1: for n=10, [3,3,2,2] (contiguous, equal within 1)
    const f = Math.min(folds - 1, Math.floor(((i + 1) * folds - 1) / n));
    out[f].n++;
    out[f].pnl = Math.round((out[f].pnl + trades[i].pnl) * 1e4) / 1e4;
    if (out[f].tickers.length < 5) out[f].tickers.push(trades[i].ticker);
  }
  return out;
}

export function costStress(trades, slip = 0.02, feeMult = 1) {
  let total = 0;
  for (const t of trades) {
    total += tradePnl({ entryPrice: t.entry_price, result: t.result, side: t.side, seriesTicker: t.series_ticker, slip, feeMult }).pnl;
  }
  return Math.round(total * 1e4) / 1e4;
}

/** Simple per-trade Sharpe used for the (reported, non-gating) Deflated Sharpe input. */
export function sharpeOf(trades) {
  const rs = trades.map((t) => (t.entry_price > 0 ? t.pnl / (CONTRACTS * t.entry_price) : 0));
  if (rs.length < 3) return null;
  const mean = rs.reduce((s, v) => s + v, 0) / rs.length;
  const varr = rs.reduce((s, v) => s + (v - mean) ** 2, 0) / (rs.length - 1);
  if (!(varr > 0)) return null;
  return { sharpe: mean / Math.sqrt(varr), returns: rs };
}

export function byTopic(trades) {
  const out = {};
  for (const t of trades) {
    const s = (out[t.topic] ||= { n: 0, pnl: 0, wins: 0 });
    s.n++;
    s.pnl = Math.round((s.pnl + t.pnl) * 1e4) / 1e4;
    if (t.pnl > 0) s.wins++;
  }
  return out;
}

/**
 * Verdict per the pre-registered rules. `power.ok` false → NOT TESTABLE.
 * Otherwise PROVISIONALLY SUPPORTED when every gate passes; NOT ROBUST when
 * total P&L > 0 but a gate fails; NOT SUPPORTED when total P&L <= 0.
 */
export function verdictOf({ power, gates, totalPnl }) {
  if (!power.ok) return 'NOT TESTABLE';
  if (totalPnl <= 0) return 'NOT SUPPORTED';
  if (gates.permutation && gates.bootstrap && gates.walk_forward && gates.cost_stress && gates.fee_stress) {
    return 'PROVISIONALLY SUPPORTED';
  }
  return 'NOT ROBUST';
}
