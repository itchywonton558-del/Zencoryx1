/**
 * Strict causal bar-by-bar backtest engine for settled Kalshi demo markets.
 *
 * Input market shape (compact, from collect-history.mjs):
 *   {
 *     ticker, event_ticker, series_ticker, topic, topic_strict, title,
 *     strike_type, floor_strike, cap_strike,
 *     open_ts, close_ts, settlement_ts, result ('yes'|'no'), settlement_value (0|1),
 *     volume, open_interest, period_interval,
 *     api_url, candle_url, kalshi_url,
 *     bars: [{ t, o, h, l, c, v, bid, bid_o, bid_l, bid_h, ask, ask_o, ask_l, ask_h }, ...]
 *   }
 *
 * Guarantees:
 *   1. No lookahead: `result`, `settlement_value`, and `settlement_ts` are never
 *      passed into `strategy.evaluate(ctx)`.
 *   2. Exact execution modeling: taker crosses quoted ask (+ slippage + fee);
 *      maker posts resting limit and only fills if a subsequent bar within
 *      `timeoutBars` trades at/through `limitPrice` (or ask touches it).
 *   3. 1-bar delay stress: when `delayBars = 1`, entry is priced on `bars[i+1]`
 *      (open ask if two-sided, else close ask); skipped if unavailable.
 *   4. Per-event cap (`maxPerEvent`) enforced strictly by `event_ticker` in
 *      chronological signal order (not alphabetical ticker order!).
 *   5. Separate gross P&L, fee cost, and net P&L, with full provenance URLs.
 */

import { calcFee } from './fees.mjs';
import { barQuote, executableAsk, executableBid, ROUND4 } from './strategies.mjs';

function r2(x) { return Math.round(x * 100) / 100; }

/**
 * Strip future-only fields before passing market metadata into a strategy.
 */
function causalMarketView(m) {
  return Object.freeze({
    ticker: m.ticker,
    event_ticker: m.event_ticker,
    series_ticker: m.series_ticker,
    topic: m.topic,
    topic_strict: m.topic_strict,
    title: m.title,
    strike_type: m.strike_type || null,
    floor_strike: m.floor_strike ?? null,
    cap_strike: m.cap_strike ?? null,
    open_ts: m.open_ts ?? null,
    close_ts: m.close_ts ?? null,
    period_interval: m.period_interval ?? 60,
  });
}

function fillTaker({ bars, idx, side, delayBars, slippage, maxSpread }) {
  const execIdx = idx + delayBars;
  if (execIdx >= bars.length) return { filled: false, reason: 'delay_past_end' };
  const b = bars[execIdx];
  const q = barQuote(b);
  if (maxSpread != null && q.twoSided && q.spread > maxSpread) {
    return { filled: false, reason: 'delay_spread_wide' };
  }
  let rawAsk;
  if (delayBars > 0) {
    if (side === 'yes') {
      rawAsk = (b.ask_o > 0 && b.ask_o < 1) ? b.ask_o : q.yesAsk;
    } else {
      rawAsk = (b.bid_o > 0 && b.bid_o < 1) ? ROUND4(1 - b.bid_o) : q.noAsk;
    }
  } else {
    rawAsk = executableAsk(b, side);
  }
  if (!(rawAsk > 0 && rawAsk < 1)) return { filled: false, reason: 'no_ask' };
  const execPrice = ROUND4(Math.min(0.9999, rawAsk + slippage));
  if (!(execPrice > 0 && execPrice < 1)) return { filled: false, reason: 'slippage_cap' };
  return { filled: true, execIdx, execTs: b.t, execPrice, role: 'taker', spreadAtFill: q.spread };
}

function fillMaker({ bars, idx, side, limitPrice, timeoutBars, delayBars, slippage }) {
  const start = idx + 1 + delayBars;
  const end = Math.min(bars.length - 1, start + (timeoutBars || 6) - 1);
  if (start > end) return { filled: false, reason: 'maker_no_future_bars' };
  // For maker slippage stress, simulate adverse fill price (e.g. stepping up 1¢)
  const effectiveLimit = ROUND4(Math.min(0.99, Math.max(0.01, limitPrice + slippage)));
  for (let j = start; j <= end; j++) {
    const b = bars[j];
    const hasTrade = (b.v || 0) > 0 && b.l !== null && b.h !== null;
    if (side === 'yes') {
      const tradeThrough = hasTrade && b.l <= effectiveLimit + 1e-9;
      const askTouch = b.ask_l > 0 && b.ask_l < 1 && b.ask_l <= effectiveLimit + 1e-9;
      if (tradeThrough || askTouch) {
        return { filled: true, execIdx: j, execTs: b.t, execPrice: effectiveLimit, role: 'maker', spreadAtFill: barQuote(b).spread };
      }
    } else {
      // Buying NO at `effectiveLimit` == selling YES at `1 - effectiveLimit`
      const yesEquiv = ROUND4(1 - effectiveLimit);
      const tradeThrough = hasTrade && b.h >= yesEquiv - 1e-9;
      const bidTouch = b.bid_h > 0 && b.bid_h < 1 && b.bid_h >= yesEquiv - 1e-9;
      if (tradeThrough || bidTouch) {
        return { filled: true, execIdx: j, execTs: b.t, execPrice: effectiveLimit, role: 'maker', spreadAtFill: barQuote(b).spread };
      }
    }
  }
  return { filled: false, reason: 'maker_unfilled_timeout' };
}

function exitTrade({ market, bars, execIdx, side, entryPrice, takeProfit, maxHoldBars, contracts, feeMode, rounding, slippage }) {
  if (takeProfit != null || maxHoldBars != null) {
    const maxJ = maxHoldBars != null ? Math.min(bars.length - 1, execIdx + maxHoldBars) : bars.length - 1;
    for (let j = execIdx + 1; j <= maxJ; j++) {
      const b = bars[j];
      const bid = executableBid(b, side);
      if (takeProfit != null && bid !== null && bid >= entryPrice + takeProfit - 1e-9) {
        const exitPrice = ROUND4(Math.max(0.0001, bid - slippage));
        const exitFee = feeMode === 'zero' ? 0 : calcFee({
          price: exitPrice, contracts, role: 'taker',
          multiplier: feeMode === 'flat1' ? 1 : null,
          seriesTicker: market.series_ticker, rounding,
        });
        return { exitTs: b.t, exitPrice, exitFee, exitReason: 'take_profit' };
      }
      if (maxHoldBars != null && j === maxJ && bid !== null && j < bars.length - 1) {
        const exitPrice = ROUND4(Math.max(0.0001, bid - slippage));
        const exitFee = feeMode === 'zero' ? 0 : calcFee({
          price: exitPrice, contracts, role: 'taker',
          multiplier: feeMode === 'flat1' ? 1 : null,
          seriesTicker: market.series_ticker, rounding,
        });
        return { exitTs: b.t, exitPrice, exitFee, exitReason: 'time_stop' };
      }
    }
  }
  // Hold to official binary settlement (no settlement fee per Kalshi fee schedule)
  const sv = market.result === 'yes' ? 1 : 0;
  const exitPrice = side === 'yes' ? sv : 1 - sv;
  return {
    exitTs: market.settlement_ts || market.close_ts || bars[bars.length - 1].t,
    exitPrice,
    exitFee: 0,
    exitReason: 'resolved',
  };
}

/**
 * Specialized cross-strike monotonicity scan for H5.
 * Groups `strike_type === 'greater'` markets in the same `event_ticker` and
 * checks identical candle timestamps for `yes_ask(K_low) + no_ask(K_high) + fees < 1`.
 */
function runLadderArb(strategy, markets, opts) {
  const { contracts, slippage, delayBars, feeMode, rounding, params } = opts;
  const minLocked = params.minLockedProfit ?? 0.01;
  const byEvent = new Map();
  for (const m of markets) {
    if (m.strike_type !== 'greater' || m.floor_strike == null || !Array.isArray(m.bars) || !m.bars.length) continue;
    const arr = byEvent.get(m.event_ticker) || [];
    arr.push(m);
    byEvent.set(m.event_ticker, arr);
  }
  const trades = [];
  let signals = 0;
  let unfilled = 0;
  for (const [eventTicker, group] of byEvent) {
    if (group.length < 2) continue;
    group.sort((a, b) => Number(a.floor_strike) - Number(b.floor_strike));
    // Index bars by timestamp
    const idxMaps = group.map((m) => {
      const mp = new Map();
      m.bars.forEach((b, i) => mp.set(b.t, i));
      return mp;
    });
    const allTs = [...new Set(group.flatMap((m) => m.bars.map((b) => b.t)))].sort((a, b) => a - b);
    let eventTaken = false;
    for (const t of allTs) {
      if (eventTaken) break;
      for (let a = 0; a < group.length && !eventTaken; a++) {
        const ia = idxMaps[a].get(t);
        if (ia === undefined) continue;
        const ba = group[a].bars[ia];
        const qa = barQuote(ba);
        if (qa.yesAsk === null) continue;
        for (let b = a + 1; b < group.length && !eventTaken; b++) {
          if (Number(group[b].floor_strike) <= Number(group[a].floor_strike)) continue;
          const ib = idxMaps[b].get(t);
          if (ib === undefined) continue;
          const bb = group[b].bars[ib];
          const qb = barQuote(bb);
          if (qb.noAsk === null) continue;
          const fa = feeMode === 'zero' ? 0 : calcFee({ price: qa.yesAsk, contracts, role: 'taker', seriesTicker: group[a].series_ticker, rounding });
          const fb = feeMode === 'zero' ? 0 : calcFee({ price: qb.noAsk, contracts, role: 'taker', seriesTicker: group[b].series_ticker, rounding });
          const lockedPerContract = 1 - (qa.yesAsk + qb.noAsk + (fa + fb) / contracts);
          if (lockedPerContract < minLocked) continue;
          signals++;
          // Execute with delay + slippage on both legs
          const fillA = fillTaker({ bars: group[a].bars, idx: ia, side: 'yes', delayBars, slippage, maxSpread: null });
          const fillB = fillTaker({ bars: group[b].bars, idx: ib, side: 'no', delayBars, slippage, maxSpread: null });
          if (!fillA.filled || !fillB.filled) { unfilled++; continue; }
          const feeA = feeMode === 'zero' ? 0 : calcFee({ price: fillA.execPrice, contracts, role: 'taker', seriesTicker: group[a].series_ticker, rounding });
          const feeB = feeMode === 'zero' ? 0 : calcFee({ price: fillB.execPrice, contracts, role: 'taker', seriesTicker: group[b].series_ticker, rounding });
          const cost = ROUND4(contracts * (fillA.execPrice + fillB.execPrice));
          const fees = ROUND4(feeA + feeB);
          const payA = group[a].result === 'yes' ? 1 : 0;
          const payB = group[b].result === 'no' ? 1 : 0;
          const payout = ROUND4(contracts * (payA + payB));
          const grossPnl = ROUND4(payout - cost);
          const netPnl = ROUND4(grossPnl - fees);
          trades.push({
            id: `${strategy.id}|${group[a].ticker}+${group[b].ticker}|${fillA.execTs}`,
            strategy: strategy.id,
            ticker: `${group[a].ticker} + ${group[b].ticker}`,
            event_ticker: eventTicker,
            series_ticker: group[a].series_ticker,
            topic: group[a].topic,
            topic_strict: Boolean(group[a].topic_strict && group[b].topic_strict),
            title: `${group[a].title} (K ${group[a].floor_strike} vs ${group[b].floor_strike})`,
            side: 'pair',
            role: 'taker',
            contracts,
            signalTs: t,
            entryTs: Math.max(fillA.execTs, fillB.execTs),
            entryPrice: ROUND4(fillA.execPrice + fillB.execPrice),
            cost,
            entryFee: fees,
            exitTs: Math.max(group[a].settlement_ts || t, group[b].settlement_ts || t),
            exitPrice: ROUND4(payA + payB),
            exitFee: 0,
            totalFee: fees,
            payout,
            grossPnl,
            netPnl,
            resolution: `${group[a].result}/${group[b].result}`,
            exitReason: 'resolved_pair',
            reason: `K_low=${group[a].floor_strike} yesAsk=${qa.yesAsk.toFixed(2)} + K_high=${group[b].floor_strike} noAsk=${qb.noAsk.toFixed(2)} locked=${lockedPerContract.toFixed(3)}`,
            source_url: group[a].api_url,
            kalshi_url: group[a].kalshi_url,
          });
          eventTaken = true;
        }
      }
    }
  }
  return { trades, signals, unfilled };
}

/**
 * Run one strategy causally over all settled markets.
 * @param {object} strategy
 * @param {object[]} markets
 * @param {object} [options]
 */
export function runStrategyBacktest(strategy, markets, options = {}) {
  const opts = {
    contracts: options.contracts ?? 10,
    slippage: options.slippage ?? 0,       // dollars per contract (e.g. 0.01 = 1¢)
    delayBars: options.delayBars ?? 0,     // 0 = same bar close, 1 = next bar open/close
    feeMode: options.feeMode ?? 'official', // 'official' | 'flat1' | 'zero'
    rounding: options.rounding ?? 'cent',  // 'cent' | 'centicent' | 'none'
    strictTopicsOnly: Boolean(options.strictTopicsOnly),
    topics: options.topics || null,
    params: { ...strategy.params, ...(options.params || {}) },
    maxPerEvent: options.maxPerEvent ?? strategy.maxPerEvent ?? 1,
    startingCash: options.startingCash ?? 10_000,
    maxOpen: options.maxOpen ?? 50,
    drawdownKillPct: options.drawdownKillPct ?? null,
    minVolumeMarket: options.minVolumeMarket ?? 0,
  };

  const eligible = markets.filter((m) => {
    if (m.result !== 'yes' && m.result !== 'no') return false;
    if (!Array.isArray(m.bars) || m.bars.length < 2) return false;
    if (opts.strictTopicsOnly && !m.topic_strict) return false;
    if (opts.topics && !opts.topics.includes(m.topic)) return false;
    if ((m.volume || 0) < opts.minVolumeMarket) return false;
    return true;
  });

  if (strategy.id === 'H5-ladder-monotonicity') {
    const raw = runLadderArb(strategy, eligible, opts);
    return summarizeBacktest(strategy, raw.trades, raw.signals, raw.unfilled, opts);
  }

  // Gather candidate signals independently per market (strictly causal), then
  // sort chronologically by signalTs to enforce per-event caps without ticker-order bias.
  const candidates = [];
  for (const m of eligible) {
    const view = causalMarketView(m);
    const bars = m.bars;
    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i];
      const hoursToClose = view.close_ts != null ? (view.close_ts - bar.t) / 3600 : null;
      if (hoursToClose !== null && hoursToClose < 0) continue; // ignore post-close bars
      const sig = strategy.evaluate({
        bar, bars, barIndex: i, market: view, hoursToClose,
        params: opts.params, contracts: opts.contracts,
      });
      if (sig) {
        candidates.push({ market: m, barIndex: i, signalTs: bar.t, sig });
        break; // at most 1 entry per market (mirrors engine.mjs maxOpenPerMarketPerStrategy=1)
      }
    }
  }
  candidates.sort((a, b) => (a.signalTs - b.signalTs) || a.market.ticker.localeCompare(b.market.ticker));

  const eventCounts = new Map();
  const trades = [];
  let signals = 0;
  let unfilled = 0;
  let skippedCap = 0;

  for (const c of candidates) {
    const evCount = eventCounts.get(c.market.event_ticker) || 0;
    if (evCount >= opts.maxPerEvent) { skippedCap++; continue; }
    signals++;
    const role = c.sig.role || strategy.execution || 'taker';
    const fill = role === 'maker'
      ? fillMaker({
          bars: c.market.bars, idx: c.barIndex, side: c.sig.side,
          limitPrice: c.sig.limitPrice, timeoutBars: c.sig.timeoutBars,
          delayBars: opts.delayBars, slippage: opts.slippage,
        })
      : fillTaker({
          bars: c.market.bars, idx: c.barIndex, side: c.sig.side,
          delayBars: opts.delayBars, slippage: opts.slippage,
          maxSpread: opts.delayBars > 0 ? (opts.params.maxSpread != null ? opts.params.maxSpread + 0.02 : null) : null,
        });

    if (!fill.filled) { unfilled++; continue; }

    const entryFee = opts.feeMode === 'zero' ? 0 : calcFee({
      price: fill.execPrice, contracts: opts.contracts, role: fill.role,
      multiplier: opts.feeMode === 'flat1' ? 1 : null,
      seriesTicker: c.market.series_ticker, rounding: opts.rounding,
    });
    const ex = exitTrade({
      market: c.market, bars: c.market.bars, execIdx: fill.execIdx,
      side: c.sig.side, entryPrice: fill.execPrice,
      takeProfit: c.sig.takeProfit ?? null, maxHoldBars: c.sig.maxHoldBars ?? null,
      contracts: opts.contracts, feeMode: opts.feeMode, rounding: opts.rounding,
      slippage: opts.slippage,
    });
    const cost = ROUND4(opts.contracts * fill.execPrice);
    const payout = ROUND4(opts.contracts * ex.exitPrice);
    const totalFee = ROUND4(entryFee + ex.exitFee);
    const grossPnl = ROUND4(payout - cost);
    const netPnl = ROUND4(grossPnl - totalFee);
    eventCounts.set(c.market.event_ticker, evCount + 1);
    trades.push({
      id: `${strategy.id}|${c.market.ticker}|${fill.execTs}`,
      strategy: strategy.id,
      ticker: c.market.ticker,
      event_ticker: c.market.event_ticker,
      series_ticker: c.market.series_ticker,
      topic: c.market.topic,
      topic_strict: Boolean(c.market.topic_strict),
      title: c.market.title,
      side: c.sig.side,
      role: fill.role,
      contracts: opts.contracts,
      signalTs: c.signalTs,
      entryTs: fill.execTs,
      entryPrice: fill.execPrice,
      spreadAtFill: fill.spreadAtFill,
      cost,
      entryFee,
      exitTs: ex.exitTs,
      exitPrice: ex.exitPrice,
      exitFee: ex.exitFee,
      totalFee,
      payout,
      grossPnl,
      netPnl,
      modelProbYes: c.sig.modelProbYes ?? null,
      resolution: c.market.result,
      exitReason: ex.exitReason,
      reason: c.sig.reason,
      source_url: c.market.api_url,
      kalshi_url: c.market.kalshi_url,
    });
  }

  return summarizeBacktest(strategy, trades, signals, unfilled, opts, skippedCap);
}

export function summarizeBacktest(strategy, trades, signals, unfilled, opts, skippedCap = 0) {
  const ordered = [...trades].sort((a, b) => (a.exitTs - b.exitTs) || (a.entryTs - b.entryTs));
  const eventMap = new Map();
  const topicMap = new Map();
  let grossPnl = 0, netPnl = 0, totalFees = 0, totalCost = 0, wins = 0, losses = 0, grossWin = 0, grossLoss = 0;
  let equity = opts.startingCash, peak = opts.startingCash, maxDrawdown = 0;
  const equityCurve = [{ t: ordered.length ? ordered[0].entryTs : null, equity: r2(equity), netPnl: 0 }];

  for (const t of ordered) {
    grossPnl += t.grossPnl;
    netPnl += t.netPnl;
    totalFees += t.totalFee;
    totalCost += t.cost;
    if (t.netPnl > 0) { wins++; grossWin += t.netPnl; }
    else if (t.netPnl < 0) { losses++; grossLoss += Math.abs(t.netPnl); }
    equity += t.netPnl;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
    equityCurve.push({ t: t.exitTs, equity: r2(equity), netPnl: r2(netPnl) });

    const ev = eventMap.get(t.event_ticker) || { event_ticker: t.event_ticker, topic: t.topic, series_ticker: t.series_ticker, trades: 0, netPnl: 0, grossPnl: 0, cost: 0, exitTs: t.exitTs };
    ev.trades++; ev.netPnl += t.netPnl; ev.grossPnl += t.grossPnl; ev.cost += t.cost; ev.exitTs = Math.max(ev.exitTs, t.exitTs);
    eventMap.set(t.event_ticker, ev);

    const tp = topicMap.get(t.topic || 'unknown') || { topic: t.topic || 'unknown', trades: 0, events: new Set(), wins: 0, netPnl: 0, cost: 0 };
    tp.trades++; tp.events.add(t.event_ticker); if (t.netPnl > 0) tp.wins++; tp.netPnl += t.netPnl; tp.cost += t.cost;
    topicMap.set(t.topic || 'unknown', tp);
  }

  const eventClusters = [...eventMap.values()].sort((a, b) => a.exitTs - b.exitTs);
  const nEvents = eventClusters.length;
  const meanEventPnl = nEvents ? netPnl / nEvents : null;
  let eventSharpe = null;
  if (nEvents >= 2) {
    const v = eventClusters.reduce((s, e) => s + (e.netPnl - meanEventPnl) ** 2, 0) / (nEvents - 1);
    const sd = Math.sqrt(v);
    eventSharpe = sd > 1e-12 ? ROUND4((meanEventPnl / sd) * Math.sqrt(nEvents)) : null; // t-stat across event clusters
  }

  const byTopic = [...topicMap.values()].map((tp) => ({
    topic: tp.topic, trades: tp.trades, events: tp.events.size, wins: tp.wins,
    winRate: tp.trades ? ROUND4(tp.wins / tp.trades) : null,
    cost: r2(tp.cost), netPnl: r2(tp.netPnl),
    roi: tp.cost > 0 ? ROUND4(tp.netPnl / tp.cost) : null,
  })).sort((a, b) => b.trades - a.trades);

  return {
    strategyId: strategy.id,
    group: strategy.group,
    name: strategy.name,
    tradeType: strategy.tradeType,
    execution: strategy.execution,
    signals,
    unfilled,
    skippedCap,
    fillRate: signals > 0 ? ROUND4(ordered.length / signals) : null,
    tradesCount: ordered.length,
    eventCount: nEvents,
    wins,
    losses,
    winRate: ordered.length ? ROUND4(wins / ordered.length) : null,
    totalCost: r2(totalCost),
    grossPnl: r2(grossPnl),
    totalFees: r2(totalFees),
    netPnl: r2(netPnl),
    roiOnCost: totalCost > 0 ? ROUND4(netPnl / totalCost) : null,
    profitFactor: grossLoss > 0 ? ROUND4(grossWin / grossLoss) : (grossWin > 0 ? 99.99 : null),
    maxDrawdown: r2(maxDrawdown),
    meanEventPnl: meanEventPnl !== null ? ROUND4(meanEventPnl) : null,
    eventTStat: eventSharpe,
    byTopic,
    eventClusters,
    equityCurve,
    trades: ordered,
  };
}
