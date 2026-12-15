/**
 * Formal, pre-registered catalog of falsifiable trading hypotheses and null
 * baselines for Kalshi demo prediction markets (5 scoped topics only).
 *
 * Every strategy is strictly CAUSAL: `evaluate(ctx)` receives only bars up to
 * and including `ctx.barIndex`, current/prior two-sided quotes, rolling stats,
 * and same-event sibling quotes at timestamp `<= ctx.bar.t`. Settlement
 * outcome (`result`, `settlement_ts`) is NEVER passed to `evaluate`.
 */

import { breakevenWinProb } from './fees.mjs';

export const ROUND4 = (x) => Math.round(x * 1e4) / 1e4;

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

/**
 * Helper: rolling mean and sample std of close-to-close price deltas over the
 * prior `lookback` traded bars strictly BEFORE index `idx`.
 */
export function rollingDeltaStats(bars, idx, lookback = 12) {
  const deltas = [];
  let prevClose = null;
  const start = Math.max(0, idx - lookback - 24);
  for (let i = start; i <= idx; i++) {
    const c = bars[i].c;
    if (c !== null && c > 0 && c < 1) {
      if (prevClose !== null) deltas.push(c - prevClose);
      prevClose = c;
    }
  }
  if (deltas.length < 3) return null;
  // Exclude the latest delta when estimating baseline volatility
  const hist = deltas.slice(0, -1).slice(-lookback);
  if (hist.length < 2) return null;
  const mean = hist.reduce((s, v) => s + v, 0) / hist.length;
  const variance = hist.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, hist.length - 1);
  const std = Math.sqrt(variance);
  const latest = deltas[deltas.length - 1];
  return { count: hist.length, mean, std, latest, prevClose: bars[idx].c - latest };
}

/** Last traded close strictly before `idx` (with optional max bar gap). */
export function lastTradedBefore(bars, idx, maxGapBars = 24) {
  const lo = Math.max(0, idx - maxGapBars);
  for (let i = idx - 1; i >= lo; i--) {
    if (bars[i].c !== null && bars[i].c > 0 && bars[i].c < 1) {
      return { price: bars[i].c, t: bars[i].t, idx: i };
    }
  }
  return null;
}

/** Previous two-sided midpoint strictly before `idx`. */
export function lastMidBefore(bars, idx, maxGapBars = 24) {
  const lo = Math.max(0, idx - maxGapBars);
  for (let i = idx - 1; i >= lo; i--) {
    if (bars[i].bid > 0 && bars[i].ask > 0 && bars[i].ask < 1 && bars[i].ask >= bars[i].bid) {
      return { mid: (bars[i].bid + bars[i].ask) / 2, spread: bars[i].ask - bars[i].bid, t: bars[i].t, idx: i };
    }
  }
  return null;
}

/** Executable spread / quote helper for a bar. */
export function barQuote(bar) {
  const twoSided = bar.bid > 0 && bar.ask > 0 && bar.ask < 1 && bar.ask >= bar.bid;
  const spread = twoSided ? ROUND4(bar.ask - bar.bid) : null;
  const yesAsk = bar.ask > 0 && bar.ask < 1 ? bar.ask : null;
  const yesBid = bar.bid > 0 && bar.bid < 1 ? bar.bid : null;
  const noAsk = yesBid !== null ? ROUND4(1 - yesBid) : null;
  const noBid = yesAsk !== null ? ROUND4(1 - yesAsk) : null;
  const mid = twoSided ? ROUND4((yesBid + yesAsk) / 2) : null;
  return { twoSided, spread, yesAsk, yesBid, noAsk, noBid, mid };
}

export function executableAsk(bar, side) {
  const q = barQuote(bar);
  return side === 'yes' ? q.yesAsk : q.noAsk;
}

export function executableBid(bar, side) {
  const q = barQuote(bar);
  return side === 'yes' ? q.yesBid : q.noBid;
}

/**
 * Strategy definitions. Each entry carries:
 *   id, group ('hypothesis'|'baseline'), name, tradeType, execution ('taker'|'maker'),
 *   maxPerEvent, hypothesis, nullHypothesis, mechanism, ruleSummary, params, evaluate(ctx)
 */
export const STRATEGIES = [
  {
    id: 'H1a-reversion-spread-taker',
    group: 'hypothesis',
    name: 'H1a: Spread- & Fee-Filtered Swing Reversion (Taker)',
    tradeType: 'mean-reversion',
    execution: 'taker',
    maxPerEvent: 1,
    hypothesis: 'Large single-bar trade-price jumps (|Δ| ≥ $0.10) on two-sided, liquid, tight-spread books (spread ≤ $0.06) contain transient liquidity-shock overreaction that retraces by enough to exceed the executable ask plus official Kalshi taker fee.',
    nullHypothesis: 'After paying the quoted ask and official taker fee (0.07 × C × P × (1−P)), mean P&L per independent event cluster is ≤ 0.',
    mechanism: 'Fixes three defects in the live engine’s naive swing-reversion: (1) rejects wide/ghost spreads, (2) computes expected edge against the actual executable ask rather than last_price, and (3) deducts the official taker fee before gating edge ≥ $0.03 and caps exposure at 1 contract family per event.',
    ruleSummary: '|Δ last| ≥ $0.10 (prior traded bar, volume > 0), two-sided spread ≤ $0.06, fade to cheap side, require fair_side(retrace=0.35) − breakeven_taker(ask) ≥ $0.03, max 1/event, hold to resolution.',
    params: { swingMin: 0.10, retrace: 0.35, maxSpread: 0.06, minNetEdge: 0.03, minHoursToClose: 1 },
    evaluate(ctx) {
      const { bar, bars, barIndex, market, params, contracts } = ctx;
      if (bar.c === null || !(bar.v > 0)) return null;
      const q = barQuote(bar);
      if (!q.twoSided || q.spread > params.maxSpread) return null;
      if (ctx.hoursToClose !== null && ctx.hoursToClose < params.minHoursToClose) return null;
      const prev = lastTradedBefore(bars, barIndex, 12);
      if (!prev) return null;
      const delta = ROUND4(bar.c - prev.price);
      if (Math.abs(delta) < params.swingMin - 1e-9) return null;
      const side = delta > 0 ? 'no' : 'yes';
      const ask = executableAsk(bar, side);
      if (ask === null || ask <= 0.02 || ask >= 0.98) return null;
      const fairYes = clamp(bar.c - params.retrace * delta, 0.01, 0.99);
      const fairSide = side === 'yes' ? fairYes : 1 - fairYes;
      const be = breakevenWinProb({ price: ask, contracts, role: 'taker', seriesTicker: market.series_ticker });
      if (be === null) return null;
      const netEdge = ROUND4(fairSide - be);
      if (netEdge < params.minNetEdge) return null;
      return {
        side, role: 'taker', limitPrice: ask,
        modelProbYes: ROUND4(fairYes), netEdge,
        reason: `|Δ|=${Math.abs(delta).toFixed(2)} spread=${q.spread.toFixed(2)} ask=${ask.toFixed(2)} be=${be.toFixed(3)} netEdge=+${netEdge.toFixed(3)}`,
        signal: { from: prev.price, to: bar.c, delta, spread: q.spread },
      };
    },
  },
  {
    id: 'H1b-reversion-maker',
    group: 'hypothesis',
    name: 'H1b: Passive Maker Swing Reversion (Resting Limit)',
    tradeType: 'mean-reversion-maker',
    execution: 'maker',
    maxPerEvent: 1,
    hypothesis: 'Because Kalshi’s general taker fee is 4× higher than its maker fee (0.07 vs 0.0175, and 0 on most series) and crossing the bid-ask spread immediately destroys $0.02–$0.08/contract, posting a passive resting limit order on the faded side captures overreaction without paying taker costs or crossing the spread.',
    nullHypothesis: 'Conditioned on orders that actually get filled by a later bar trading through the limit price, adverse selection dominates fee/spread savings so net P&L per event is ≤ 0.',
    mechanism: 'Posts a resting bid at current side bid (+$0.01 if spread ≥ $0.03) after |Δ| ≥ $0.10. Fill is simulated conservatively: ONLY filled if a subsequent bar within 6 bars trades at/below our limit (or ask drops to/below our limit). Queue priority cannot be proven from candle data (flagged caveat).',
    ruleSummary: '|Δ last| ≥ $0.10, two-sided spread ≤ $0.12, post passive limit at side_bid (or +1¢ if spread ≥ 3¢), timeout 6 bars, maker fee schedule, max 1/event.',
    params: { swingMin: 0.10, maxSpread: 0.12, timeoutBars: 6, minHoursToClose: 2 },
    evaluate(ctx) {
      const { bar, bars, barIndex, params } = ctx;
      if (bar.c === null || !(bar.v > 0)) return null;
      const q = barQuote(bar);
      if (!q.twoSided || q.spread > params.maxSpread) return null;
      if (ctx.hoursToClose !== null && ctx.hoursToClose < params.minHoursToClose) return null;
      const prev = lastTradedBefore(bars, barIndex, 12);
      if (!prev) return null;
      const delta = ROUND4(bar.c - prev.price);
      if (Math.abs(delta) < params.swingMin - 1e-9) return null;
      const side = delta > 0 ? 'no' : 'yes';
      const bid = executableBid(bar, side);
      const ask = executableAsk(bar, side);
      if (bid === null || ask === null) return null;
      const improve = q.spread >= 0.03 ? 0.01 : 0;
      const limitPrice = ROUND4(Math.min(ask - 0.01, bid + improve));
      if (!(limitPrice >= 0.02 && limitPrice <= 0.96)) return null;
      const fairYes = clamp(bar.c - 0.35 * delta, 0.01, 0.99);
      return {
        side, role: 'maker', limitPrice, timeoutBars: params.timeoutBars,
        modelProbYes: ROUND4(fairYes), netEdge: null,
        reason: `maker passive |Δ|=${Math.abs(delta).toFixed(2)} spread=${q.spread.toFixed(2)} limit=${limitPrice.toFixed(2)}`,
        signal: { from: prev.price, to: bar.c, delta, spread: q.spread },
      };
    },
  },
  {
    id: 'H2a-favorite-calibration-carry',
    group: 'hypothesis',
    name: 'H2a: Two-Sided Favorite-Longshot Carry (Diversified)',
    tradeType: 'calibration-carry',
    execution: 'taker',
    maxPerEvent: 1,
    hypothesis: 'Prediction markets often exhibit favorite-longshot bias (retail demand overpays for low-probability lottery tickets and underprices high-probability outcomes). Buying the favorite side (YES or NO, not YES-only) at ask ∈ [$0.80, $0.96] where the Kalshi parabolic fee P(1−P) shrinks to ≤ $0.011/contract yields positive expected value per event.',
    nullHypothesis: 'High-probability Kalshi demo contracts are efficiently calibrated (or under-win due to surprise jumps), so realized win rate ≤ ask + taker fee and net P&L per event is ≤ 0.',
    mechanism: 'Fixes the live resolution-hold defects: (1) trades BOTH YES and NO favorites, (2) strictly caps at 1 contract per event_ticker to prevent correlated wipeout, (3) skips ask > $0.96 where fee + single-tail risk cannot be compensated, and (4) requires active two-sided spread ≤ $0.06.',
    ruleSummary: 'First qualifying bar per event with 1 ≤ hoursToClose ≤ 168, spread ≤ $0.06, executable ask of favored side ∈ [$0.80, $0.96], taker fee deducted, max 1/event.',
    params: { askMin: 0.80, askMax: 0.96, maxSpread: 0.06, minHoursToClose: 1, maxHoursToClose: 168, minVolume: 0 },
    evaluate(ctx) {
      const { bar, market, params, contracts } = ctx;
      const q = barQuote(bar);
      if (!q.twoSided || q.spread > params.maxSpread) return null;
      if (ctx.hoursToClose === null || ctx.hoursToClose < params.minHoursToClose || ctx.hoursToClose > params.maxHoursToClose) return null;
      if ((bar.v || 0) < params.minVolume) return null;
      // Check YES favorite first, then NO favorite (equivalently fading extreme YES longshot)
      let side = null, ask = null;
      if (q.yesAsk >= params.askMin && q.yesAsk <= params.askMax) { side = 'yes'; ask = q.yesAsk; }
      else if (q.noAsk >= params.askMin && q.noAsk <= params.askMax) { side = 'no'; ask = q.noAsk; }
      if (!side) return null;
      const be = breakevenWinProb({ price: ask, contracts, role: 'taker', seriesTicker: market.series_ticker });
      if (be === null || be >= 0.995) return null;
      return {
        side, role: 'taker', limitPrice: ask,
        modelProbYes: side === 'yes' ? ROUND4(be) : ROUND4(1 - be),
        netEdge: ROUND4(1 - be),
        reason: `fav ${side.toUpperCase()} ask=${ask.toFixed(2)} be=${be.toFixed(3)} htc=${ctx.hoursToClose.toFixed(1)}h spread=${q.spread.toFixed(2)}`,
        signal: { ask, spread: q.spread, hoursToClose: ROUND4(ctx.hoursToClose) },
      };
    },
  },
  {
    id: 'H2b-extreme-longshot-fade',
    group: 'hypothesis',
    name: 'H2b: Extreme Longshot Fade (Maker/Tight Ask ≥ $0.88)',
    tradeType: 'longshot-fade',
    execution: 'taker',
    maxPerEvent: 1,
    hypothesis: 'Fading only extreme longshots (opposite side ≤ $0.12, so favored ask ∈ [$0.88, $0.96]) concentrates exposure in the tail where Kalshi’s P(1−P) fee is smallest (≤ $0.0074/contract) and favorite-longshot mispricing is empirically strongest.',
    nullHypothesis: 'Extreme demo favorites suffer tail reversals at a rate ≥ (1 − ask − fee), yielding net P&L per event ≤ 0.',
    mechanism: 'Stricter tail slice of H2a requiring a real traded bar (volume > 0) confirming someone actually bought the longshot, spread ≤ $0.05, and max 1/event.',
    ruleSummary: 'Traded bar (volume > 0), 1 ≤ hoursToClose ≤ 336, spread ≤ $0.05, favored side ask ∈ [$0.88, $0.96], max 1/event.',
    params: { askMin: 0.88, askMax: 0.96, maxSpread: 0.05, minHoursToClose: 1, maxHoursToClose: 336 },
    evaluate(ctx) {
      const { bar, market, params, contracts } = ctx;
      if (!(bar.v > 0) || bar.c === null) return null;
      const q = barQuote(bar);
      if (!q.twoSided || q.spread > params.maxSpread) return null;
      if (ctx.hoursToClose !== null && (ctx.hoursToClose < params.minHoursToClose || ctx.hoursToClose > params.maxHoursToClose)) return null;
      let side = null, ask = null;
      if (q.yesAsk >= params.askMin && q.yesAsk <= params.askMax && bar.c >= params.askMin - 0.03) { side = 'yes'; ask = q.yesAsk; }
      else if (q.noAsk >= params.askMin && q.noAsk <= params.askMax && bar.c <= (1 - params.askMin) + 0.03) { side = 'no'; ask = q.noAsk; }
      if (!side) return null;
      const be = breakevenWinProb({ price: ask, contracts, role: 'taker', seriesTicker: market.series_ticker });
      if (be === null || be >= 0.99) return null;
      return {
        side, role: 'taker', limitPrice: ask,
        modelProbYes: side === 'yes' ? ROUND4(be) : ROUND4(1 - be),
        netEdge: ROUND4(1 - be),
        reason: `fade longshot ${side.toUpperCase()} ask=${ask.toFixed(2)} vol=${bar.v} spread=${q.spread.toFixed(2)}`,
        signal: { ask, spread: q.spread, volume: bar.v },
      };
    },
  },
  {
    id: 'H3-near-close-momentum',
    group: 'hypothesis',
    name: 'H3: Near-Resolution Information Drift (Momentum)',
    tradeType: 'momentum-near-close',
    execution: 'taker',
    maxPerEvent: 1,
    hypothesis: 'Within 24 hours of close, large traded jumps (|Δ| ≥ $0.10) backed by tight spreads represent genuine fundamental/index information arrival (e.g., BTC approaching strike, poll/review release), NOT noise — so following the move outperforms fading it.',
    nullHypothesis: 'Near-close jumps are already fully priced into the post-jump ask, so following the jump yields net P&L per event ≤ 0 after spread and taker fee.',
    mechanism: 'Direct economic falsification test of H1a in the late-life regime: buys the moving side when 0.5 ≤ hoursToClose ≤ 24, |Δ| ≥ $0.10, volume ≥ 5, spread ≤ $0.06, and post-jump price is still in [0.15, 0.85] (room to drift).',
    ruleSummary: '0.5 ≤ hoursToClose ≤ 24, |Δ last| ≥ $0.10, volume ≥ 5, spread ≤ $0.06, ask ∈ [$0.15, $0.85], buy moving side, max 1/event.',
    params: { swingMin: 0.10, maxSpread: 0.06, minHoursToClose: 0.5, maxHoursToClose: 24, minVolume: 5, askMin: 0.15, askMax: 0.85 },
    evaluate(ctx) {
      const { bar, bars, barIndex, params } = ctx;
      if (bar.c === null || (bar.v || 0) < params.minVolume) return null;
      const q = barQuote(bar);
      if (!q.twoSided || q.spread > params.maxSpread) return null;
      if (ctx.hoursToClose === null || ctx.hoursToClose < params.minHoursToClose || ctx.hoursToClose > params.maxHoursToClose) return null;
      const prev = lastTradedBefore(bars, barIndex, 6);
      if (!prev) return null;
      const delta = ROUND4(bar.c - prev.price);
      if (Math.abs(delta) < params.swingMin - 1e-9) return null;
      const side = delta > 0 ? 'yes' : 'no';
      const ask = executableAsk(bar, side);
      if (ask === null || ask < params.askMin || ask > params.askMax) return null;
      return {
        side, role: 'taker', limitPrice: ask,
        modelProbYes: ROUND4(clamp(bar.c + 0.15 * delta, 0.01, 0.99)),
        netEdge: null,
        reason: `near-close momo Δ=${delta.toFixed(2)} htc=${ctx.hoursToClose.toFixed(1)}h vol=${bar.v} ask=${ask.toFixed(2)}`,
        signal: { from: prev.price, to: bar.c, delta, spread: q.spread, hoursToClose: ROUND4(ctx.hoursToClose) },
      };
    },
  },
  {
    id: 'H4-zscore-reversion-tp',
    group: 'hypothesis',
    name: 'H4: Volatility-Normalized Z-Score Reversion + Take-Profit',
    tradeType: 'stat-reversion-tp',
    execution: 'taker',
    maxPerEvent: 1,
    hypothesis: 'A $0.10 jump in a volatile 15-minute crypto market is routine noise, whereas a $0.10 jump that is ≥ 2.5σ above the market’s own causal rolling volatility (with ≥ 24h left to close) is an abnormal dislocation. Taking profit at +$0.08 (or after 24h) reduces binary resolution variance.',
    nullHypothesis: 'High-Z early-life moves reflect permanent regime shifts rather than mean-reverting shocks; net P&L after round-trip taker fees and spreads is ≤ 0.',
    mechanism: 'Computes causal rolling std of prior traded bar deltas (no lookahead). Triggers fade when |Δ| ≥ $0.10 and |z| ≥ 2.5, spread ≤ $0.06, hoursToClose ≥ 24. Exits early when liquidation bid ≥ entry + $0.08 or holds up to 48 bars / resolution.',
    ruleSummary: '|Δ| ≥ $0.10 & |z| ≥ 2.5 (causal lookback 12), spread ≤ $0.06, htc ≥ 24h, fade side, take-profit +$0.08 at bid (with exit fee) or 48-bar / resolution exit.',
    params: { swingMin: 0.10, zMin: 2.5, lookback: 12, maxSpread: 0.06, minHoursToClose: 24, takeProfit: 0.08, maxHoldBars: 48 },
    evaluate(ctx) {
      const { bar, bars, barIndex, params } = ctx;
      if (bar.c === null || !(bar.v > 0)) return null;
      const q = barQuote(bar);
      if (!q.twoSided || q.spread > params.maxSpread) return null;
      if (ctx.hoursToClose !== null && ctx.hoursToClose < params.minHoursToClose) return null;
      const st = rollingDeltaStats(bars, barIndex, params.lookback);
      if (!st || !(st.std > 0.005)) return null;
      const delta = st.latest;
      const z = (delta - st.mean) / st.std;
      if (Math.abs(delta) < params.swingMin - 1e-9 || Math.abs(z) < params.zMin) return null;
      const side = delta > 0 ? 'no' : 'yes';
      const ask = executableAsk(bar, side);
      if (ask === null || ask <= 0.05 || ask >= 0.92) return null;
      return {
        side, role: 'taker', limitPrice: ask,
        takeProfit: params.takeProfit, maxHoldBars: params.maxHoldBars,
        modelProbYes: ROUND4(clamp(bar.c - 0.35 * delta, 0.01, 0.99)),
        netEdge: null,
        reason: `z=${z.toFixed(2)} σ=${st.std.toFixed(3)} Δ=${delta.toFixed(2)} ask=${ask.toFixed(2)}`,
        signal: { delta: ROUND4(delta), z: ROUND4(z), std: ROUND4(st.std), spread: q.spread },
      };
    },
  },
  {
    id: 'H5-ladder-monotonicity',
    group: 'hypothesis',
    name: 'H5: Cross-Strike Ladder Monotonicity / Inversion Arb',
    tradeType: 'relative-value-arb',
    execution: 'taker',
    maxPerEvent: 1,
    hypothesis: 'Within threshold-ladder events (e.g. "above K₁" vs "above K₂" where K₁ < K₂, strike_type="greater"), {X > K₂} ⊆ {X > K₁} implies P(YES K₂) ≤ P(YES K₁) strictly at settlement. When stale demo quotes invert such that yes_ask(K₁) + no_ask(K₂) + fees < $1.00, buying YES K₁ + NO K₂ locks in a risk-free $1.00–$2.00 payoff.',
    nullHypothesis: 'Executable ask-side monotonicity inversions (after fees) do not exist or have zero depth/fail to persist past a 1-bar delay.',
    mechanism: 'Pure structural arbitrage scan across sibling `strike_type="greater"` markets in the same `event_ticker` at identical candle timestamp `t`. Evaluates locked payoff `min(payoff) = $1.00` minus `yes_ask(low) + (1 - yes_bid(high)) + fees` (if both resolve on the same underlying index).',
    ruleSummary: 'Same event_ticker, two strike_type="greater" markets K_low < K_high at same timestamp t, yes_ask(K_low) + no_ask(K_high) + both taker fees < $1.00 − $0.01.',
    params: { minLockedProfit: 0.01 },
    // Executed via specialized paired scan in backtest.mjs (returns null on single-market loop)
    evaluate() { return null; },
  },
  // ---------------- BASELINES / NULL CONTROLS ----------------
  {
    id: 'B1-naive-reversion',
    group: 'baseline',
    name: 'B1 (Baseline): Naive Unfiltered Swing Reversion',
    tradeType: 'baseline-reversion',
    execution: 'taker',
    maxPerEvent: 999,
    hypothesis: 'Replicates the existing live desk `swing-reversion` rule (fade every |Δ| ≥ $0.10 at ask, no spread cap, no fee filter, no per-event cap) as a benchmark to test whether H1a/H1b actually improve on it.',
    nullHypothesis: 'Net P&L per event after real taker fees is ≤ 0.',
    mechanism: 'Control strategy mirroring scripts/kalshi/engine.mjs `swing-reversion` with real Kalshi fees applied post-entry.',
    ruleSummary: '|Δ last| ≥ $0.10, buy cheaper side at quoted ask (0 < ask < 1), no spread filter, no per-event cap.',
    params: { swingMin: 0.10 },
    evaluate(ctx) {
      const { bar, bars, barIndex, params } = ctx;
      if (bar.c === null) return null;
      const prev = lastTradedBefore(bars, barIndex, 1000);
      if (!prev) return null;
      const delta = ROUND4(bar.c - prev.price);
      if (Math.abs(delta) < params.swingMin - 1e-9) return null;
      const side = delta > 0 ? 'no' : 'yes';
      const ask = executableAsk(bar, side);
      if (ask === null) return null;
      const fairYes = clamp(bar.c - 0.35 * delta, 0.01, 0.99);
      return {
        side, role: 'taker', limitPrice: ask,
        modelProbYes: ROUND4(fairYes), netEdge: null,
        reason: `naive rev Δ=${delta.toFixed(2)} ask=${ask.toFixed(2)}`,
        signal: { from: prev.price, to: bar.c, delta },
      };
    },
  },
  {
    id: 'B2-naive-high-roi',
    group: 'baseline',
    name: 'B2 (Baseline): Naive High-ROI Heuristic (Existing Rule)',
    tradeType: 'baseline-model',
    execution: 'taker',
    maxPerEvent: 999,
    hypothesis: 'Replicates the existing live desk `model-high-roi` rule (retrace=0.35, edge ≥ $0.05, ROI ≥ 25% computed vs last_price, filled at ask, no per-event cap) as a direct benchmark.',
    nullHypothesis: 'Net P&L per event after real taker fees is ≤ 0.',
    mechanism: 'Control mirroring scripts/kalshi/lib.mjs `modelScore` + `engine.mjs`.',
    ruleSummary: '|Δ last| ≥ $0.10, edge = 0.35|Δ| ≥ $0.05, ROI = edge/last_side ≥ 25%, fill at ask, no per-event cap.',
    params: { swingMin: 0.10, retrace: 0.35, edgeMin: 0.05, roiMin: 0.25 },
    evaluate(ctx) {
      const { bar, bars, barIndex, params } = ctx;
      if (bar.c === null) return null;
      const prev = lastTradedBefore(bars, barIndex, 1000);
      if (!prev) return null;
      const delta = ROUND4(bar.c - prev.price);
      if (Math.abs(delta) < params.swingMin - 1e-9) return null;
      const side = delta > 0 ? 'no' : 'yes';
      const fairYes = clamp(bar.c - params.retrace * delta, 0.01, 0.99);
      const priceSide = side === 'yes' ? bar.c : 1 - bar.c;
      const fairSide = side === 'yes' ? fairYes : 1 - fairYes;
      const edge = fairSide - priceSide;
      const roi = priceSide > 0 ? edge / priceSide : 0;
      if (edge < params.edgeMin - 1e-9 || roi < params.roiMin - 1e-9) return null;
      const ask = executableAsk(bar, side);
      if (ask === null) return null;
      return {
        side, role: 'taker', limitPrice: ask,
        modelProbYes: ROUND4(fairYes), netEdge: ROUND4(edge),
        reason: `naive hi-roi Δ=${delta.toFixed(2)} modelRoi=${(roi * 100).toFixed(0)}% ask=${ask.toFixed(2)}`,
        signal: { from: prev.price, to: bar.c, delta, modelPrice: ROUND4(priceSide), ask },
      };
    },
  },
  {
    id: 'B3-naive-momentum',
    group: 'baseline',
    name: 'B3 (Baseline): Naive Unfiltered Swing Momentum',
    tradeType: 'baseline-momentum',
    execution: 'taker',
    maxPerEvent: 999,
    hypothesis: 'Replicates the existing live desk `momentum` rule (follow every |Δ| ≥ $0.10 at ask) to test raw drift without regime/spread filters.',
    nullHypothesis: 'Net P&L per event after real taker fees is ≤ 0.',
    mechanism: 'Control mirroring scripts/kalshi/engine.mjs `momentum`.',
    ruleSummary: '|Δ last| ≥ $0.10, buy moving side at ask (0 < ask < 1), no spread filter, no per-event cap.',
    params: { swingMin: 0.10 },
    evaluate(ctx) {
      const { bar, bars, barIndex, params } = ctx;
      if (bar.c === null) return null;
      const prev = lastTradedBefore(bars, barIndex, 1000);
      if (!prev) return null;
      const delta = ROUND4(bar.c - prev.price);
      if (Math.abs(delta) < params.swingMin - 1e-9) return null;
      const side = delta > 0 ? 'yes' : 'no';
      const ask = executableAsk(bar, side);
      if (ask === null) return null;
      return {
        side, role: 'taker', limitPrice: ask,
        modelProbYes: null, netEdge: null,
        reason: `naive momo Δ=${delta.toFixed(2)} ask=${ask.toFixed(2)}`,
        signal: { from: prev.price, to: bar.c, delta },
      };
    },
  },
  {
    id: 'B4-naive-yes-hold',
    group: 'baseline',
    name: 'B4 (Baseline): Naive YES-Only Favorite Hold (Existing Rule)',
    tradeType: 'baseline-carry',
    execution: 'taker',
    maxPerEvent: 999,
    hypothesis: 'Replicates the existing live desk `resolution-hold` rule (YES ≥ $0.70, ≤ 7 days to close, no spread cap, no per-event cap) as benchmark for H2a/H2b.',
    nullHypothesis: 'Net P&L per event after real taker fees is ≤ 0.',
    mechanism: 'Control mirroring scripts/kalshi/engine.mjs `resolution-hold`.',
    ruleSummary: 'First bar with last ≥ $0.70, 0 ≤ htc ≤ 168h, buy YES at ask, no spread cap, no per-event cap.',
    params: { holdMin: 0.70, maxHoursToClose: 168 },
    evaluate(ctx) {
      const { bar, params } = ctx;
      if (bar.c === null || bar.c < params.holdMin) return null;
      if (ctx.hoursToClose === null || ctx.hoursToClose < 0 || ctx.hoursToClose > params.maxHoursToClose) return null;
      const ask = executableAsk(bar, 'yes');
      if (ask === null) return null;
      return {
        side: 'yes', role: 'taker', limitPrice: ask,
        modelProbYes: null, netEdge: null,
        reason: `naive hold YES last=${bar.c.toFixed(2)} ask=${ask.toFixed(2)}`,
        signal: { last: bar.c, ask },
      };
    },
  },
];

export function getStrategy(id) {
  return STRATEGIES.find((s) => s.id === id) || null;
}
