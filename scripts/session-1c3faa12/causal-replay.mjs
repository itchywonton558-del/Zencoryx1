#!/usr/bin/env node
/**
 * Session 1c3faa12 frozen, outcome-blind historical replay.
 *
 * No network, credentials, orders, or collector writes. The strategy receives
 * only an allowlisted market view and bars sliced through the current bar. Open
 * quote execution is simulated separately; recorded outcomes are read only when
 * scoring an already-filled row. See HYPOTHESIS.md and protocol.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { getStrategy, ROUND4 } from '../strategy-lab/strategies.mjs';
import { takerFee } from '../strategy-lab/fees.mjs';
import { mulberry32 } from '../strategy-lab/robustness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const PROTOCOL = JSON.parse(fs.readFileSync(path.join(HERE, 'protocol.json'), 'utf8'));
const MARKET_KEYS = [
  'ticker', 'event_ticker', 'series_ticker', 'topic', 'topic_strict', 'title',
  'strike_type', 'floor_strike', 'cap_strike', 'open_ts', 'close_ts',
  'period_interval', 'api_url', 'candle_url', 'kalshi_url',
];
const BAR_KEYS = [
  't', 'o', 'h', 'l', 'c', 'v', 'bid', 'bid_o', 'bid_l', 'bid_h',
  'ask', 'ask_o', 'ask_l', 'ask_h',
];
const round6 = (x) => Math.round((Number(x) + Number.EPSILON) * 1e6) / 1e6;
const sum = (rows, key = 'netPnl') => rows.reduce((a, row) => a + Number(row[key] || 0), 0);
const iso = (ts) => Number.isFinite(ts) ? new Date(ts * 1000).toISOString() : null;
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const hashFile = (file) => sha256(fs.readFileSync(file));
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function frozenNumberOrNull(value) {
  return value === undefined ? null : value;
}

/** Only scheduled/public metadata; never result or actual settlement fields. */
export function causalMarketView(market) {
  const view = {};
  for (const key of MARKET_KEYS) view[key] = frozenNumberOrNull(market[key]);
  return Object.freeze(view);
}

function causalBar(bar) {
  const view = {};
  for (const key of BAR_KEYS) view[key] = frozenNumberOrNull(bar[key]);
  return Object.freeze(view);
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function validateStrategySignal(signal) {
  if (!signal || typeof signal !== 'object') throw new Error('Strategy returned a non-object signal');
  if (!['yes', 'no'].includes(signal.side)) throw new Error('Strategy signal side must be yes|no');
  if ((signal.role || 'taker') !== 'taker') throw new Error('Frozen H2a replay accepts taker signals only');
  if (!Number.isFinite(Number(signal.limitPrice))) throw new Error('Strategy signal limitPrice must be finite');
  return deepFreeze(JSON.parse(JSON.stringify(signal)));
}

/**
 * Generate at most the first qualifying signal per market. The input hash covers
 * the exact frozen context, making later outcome-blindness audits reproducible.
 */
export function generateCandidates(markets, strategy, contracts = PROTOCOL.contracts) {
  const candidates = [];
  const params = deepFreeze({ ...strategy.params });
  for (const market of markets) {
    if (!Array.isArray(market.bars) || !market.bars.length) continue;
    const view = causalMarketView(market);
    for (let i = 0; i < market.bars.length; i++) {
      const bars = Object.freeze(market.bars.slice(0, i + 1).map(causalBar));
      const bar = bars[i];
      const hoursToClose = Number.isFinite(view.close_ts) ? (view.close_ts - bar.t) / 3600 : null;
      const context = Object.freeze({
        bar, bars, barIndex: i, market: view, hoursToClose, params, contracts,
      });
      const signalInputSha256 = sha256(JSON.stringify({
        market: view, bars, barIndex: i, hoursToClose, params, contracts,
      }));
      const rawSignal = strategy.evaluate(context);
      if (!rawSignal) continue;
      const signal = validateStrategySignal(rawSignal);
      candidates.push({
        market,
        marketView: view,
        barIndex: i,
        interval: Number(market.period_interval),
        signalTs: bar.t,
        hoursToClose,
        signal,
        signalInputSha256,
      });
      break; // An unfilled first signal is never replaced within this market.
    }
  }
  return candidates.sort((a, b) => (a.signalTs - b.signalTs) || a.market.ticker.localeCompare(b.market.ticker));
}

function unavailable(reason, details = {}) {
  return { filled: false, reason, ...details };
}

/** Read only explicit open fields; compacted/missing opens never fall back to close. */
export function openQuote(bar) {
  if (!hasOwn(bar, 'bid_o') || !hasOwn(bar, 'ask_o')) {
    return { ok: false, reason: 'open_quote_unavailable' };
  }
  const yesBid = Number(bar.bid_o);
  const yesAsk = Number(bar.ask_o);
  if (![yesBid, yesAsk].every(Number.isFinite) || !(yesBid > 0 && yesAsk > 0 && yesBid < 1 && yesAsk < 1 && yesAsk >= yesBid)) {
    return { ok: false, reason: 'open_quote_invalid', yesBid, yesAsk };
  }
  return {
    ok: true,
    yesBid: ROUND4(yesBid),
    yesAsk: ROUND4(yesAsk),
    noBid: ROUND4(1 - yesAsk),
    noAsk: ROUND4(1 - yesBid),
    spread: ROUND4(yesAsk - yesBid),
  };
}

export function mockV2Payload({ ticker, side, economicPrice, scenarioId, signalInputSha256 }) {
  const yesPrice = side === 'yes' ? economicPrice : ROUND4(1 - economicPrice);
  return {
    ticker,
    client_order_id: `zcx1c3-${scenarioId}-${signalInputSha256.slice(0, 12)}`,
    side: side === 'yes' ? 'bid' : 'ask',
    count: '1.00',
    price: yesPrice.toFixed(4),
    time_in_force: 'fill_or_kill',
    self_trade_prevention_type: 'taker_at_cross',
    post_only: false,
    cancel_order_on_pause: false,
    reduce_only: false,
    subaccount: 0,
    exchange_index: 0,
  };
}

/** Execution uses scheduled close and public bars only, never recorded outcome. */
export function attemptOpenFill(candidate, scenario, strategy) {
  const { market, barIndex, signalTs, signal } = candidate;
  const bars = market.bars;
  const intervalMinutes = Number(market.period_interval);
  if (![1, 60, 1440].includes(intervalMinutes)) return unavailable('invalid_period_interval');
  const intervalSeconds = intervalMinutes * 60;
  const execIdx = barIndex + scenario.offset;
  if (execIdx >= bars.length) return unavailable('delay_past_end', { execIdx });
  const execTs = Number(bars[execIdx].t) - intervalSeconds;
  const requiredFullIntervals = scenario.offset - 1;
  if (!Number.isFinite(execTs) || execTs <= signalTs || execTs - signalTs < requiredFullIntervals * intervalSeconds) {
    return unavailable('insufficient_full_candle_delay', { execTs, requiredFullIntervals });
  }
  for (let j = 1; j < scenario.offset; j++) {
    const skippedTs = Number(bars[barIndex + j].t);
    if (!(skippedTs > signalTs && skippedTs <= execTs)) {
      return unavailable('incomplete_skipped_candle', { skippedIndex: barIndex + j, skippedTs, execTs });
    }
  }
  if (Number.isFinite(market.close_ts) && execTs >= market.close_ts) {
    return unavailable('market_closed_at_execution', { execTs, closeTs: market.close_ts });
  }

  const executionBar = bars[execIdx];
  const quote = openQuote(executionBar);
  if (!quote.ok) return unavailable(quote.reason, { execTs, execIdx });
  if (quote.spread > Number(strategy.params.maxSpread) + 1e-9) {
    return unavailable('execution_spread_wide', { execTs, execIdx, spread: quote.spread });
  }
  const rawAsk = signal.side === 'yes' ? quote.yesAsk : quote.noAsk;
  const entryBid = signal.side === 'yes' ? quote.yesBid : quote.noBid;
  const askMin = Number(strategy.params.askMin);
  const askMax = Number(strategy.params.askMax);
  if (!(rawAsk >= askMin - 1e-9 && rawAsk <= askMax + 1e-9)) {
    return unavailable('execution_price_out_of_range', { execTs, execIdx, rawAsk, askMin, askMax });
  }
  const execPrice = ROUND4(rawAsk + Number(scenario.slippage || 0));
  if (!(execPrice >= askMin - 1e-9 && execPrice <= askMax + 1e-9 && execPrice > 0 && execPrice < 1)) {
    return unavailable('stress_price_out_of_range', { execTs, execIdx, rawAsk, execPrice, askMin, askMax });
  }
  if (!(entryBid > 0 && entryBid <= rawAsk && entryBid < 1)) {
    return unavailable('liquidation_open_bid_invalid', { execTs, execIdx, entryBid, rawAsk });
  }

  return {
    filled: true,
    execIdx,
    execTs,
    execBarEndTs: Number(executionBar.t),
    execPrice,
    rawAsk,
    entryBid,
    quote,
    hoursToCloseAtExecution: Number.isFinite(market.close_ts) ? (market.close_ts - execTs) / 3600 : null,
    mockPayload: mockV2Payload({
      ticker: market.ticker,
      side: signal.side,
      economicPrice: execPrice,
      scenarioId: scenario.id,
      signalInputSha256: candidate.signalInputSha256,
    }),
  };
}

/** Outcome fields are accessed here only after attemptOpenFill returned filled. */
function scoreFilledTrade(candidate, fill, scenario, strategy) {
  const { market, signal } = candidate;
  if (!['yes', 'no'].includes(market.result)) throw new Error(`Missing settled result for ${market.ticker}`);
  const yesSettlement = market.result === 'yes' ? 1 : 0;
  if (hasOwn(market, 'settlement_value') && Number(market.settlement_value) !== yesSettlement) {
    throw new Error(`Settlement value/result mismatch for ${market.ticker}`);
  }
  const settlementTs = Number(market.settlement_ts);
  if (!Number.isFinite(settlementTs) || settlementTs <= fill.execTs) {
    throw new Error(`Invalid settlement timeline for ${market.ticker}: ${settlementTs} <= ${fill.execTs}`);
  }
  const contracts = PROTOCOL.contracts;
  const cost = round6(contracts * fill.execPrice);
  const baseFee = takerFee(fill.execPrice, contracts, {
    seriesTicker: market.series_ticker,
    rounding: 'cent',
  });
  const entryFee = round6(baseFee * Number(scenario.feeMultiplier || 1));
  const exitPrice = signal.side === market.result ? 1 : 0;
  const payout = round6(contracts * exitPrice);
  const grossPnl = round6(payout - cost);
  const netPnl = round6(grossPnl - entryFee);
  return {
    id: `${strategy.id}|${scenario.id}|${market.ticker}|${candidate.signalInputSha256.slice(0, 16)}`,
    scenario: scenario.id,
    strategy: strategy.id,
    ticker: market.ticker,
    event_ticker: market.event_ticker,
    series_ticker: market.series_ticker,
    topic: market.topic || 'unknown',
    topic_strict: Boolean(market.topic_strict),
    title: market.title,
    interval: Number(market.period_interval),
    side: signal.side,
    role: 'taker',
    contracts,
    signalTs: candidate.signalTs,
    signalIso: iso(candidate.signalTs),
    signalInputSha256: candidate.signalInputSha256,
    entryTs: fill.execTs,
    entryIso: iso(fill.execTs),
    entryBarEndTs: fill.execBarEndTs,
    entryPrice: fill.execPrice,
    rawOpenAsk: fill.rawAsk,
    entryLiquidationBid: fill.entryBid,
    openQuote: fill.quote,
    spreadAtFill: fill.quote.spread,
    hoursToCloseAtSignal: candidate.hoursToClose,
    hoursToCloseAtExecution: fill.hoursToCloseAtExecution,
    slippage: Number(scenario.slippage || 0),
    cost,
    baseModeledFee: round6(baseFee),
    feeMultiplier: Number(scenario.feeMultiplier || 1),
    entryFee,
    exitTs: settlementTs,
    exitIso: iso(settlementTs),
    exitPrice,
    exitFee: 0,
    totalFee: entryFee,
    payout,
    grossPnl,
    netPnl,
    resolution: market.result,
    exitReason: 'recorded_settlement_after_entry',
    reason: signal.reason || 'H2a qualifying favorite ask',
    signalDetail: signal.signal || null,
    mockV2Payload: fill.mockPayload,
    fillType: 'historical_candle_simulation_not_an_exchange_fill',
    depthVerified: false,
    assumedDepthContracts: 1,
    feeEvidenceStatus: 'modeled_not_account_reconciled',
    source_url: market.api_url,
    candle_url: market.candle_url,
    kalshi_url: market.kalshi_url,
  };
}

function ledgerBase(candidate, scenario) {
  return {
    scenario: scenario.id,
    interval: candidate.interval,
    ticker: candidate.market.ticker,
    event_ticker: candidate.market.event_ticker,
    series_ticker: candidate.market.series_ticker,
    topic: candidate.market.topic || 'unknown',
    signalTs: candidate.signalTs,
    signalIso: iso(candidate.signalTs),
    signalInputSha256: candidate.signalInputSha256,
    side: candidate.signal.side,
    signalPrice: candidate.signal.limitPrice,
    signalReason: candidate.signal.reason || null,
    source_url: candidate.market.api_url,
    candle_url: candidate.market.candle_url,
  };
}

export function runScenario(candidates, strategy, scenario) {
  const eventFilled = new Set();
  const trades = [];
  const ledger = [];
  let capSkipped = 0;
  let unfilled = 0;
  const ordered = [...candidates].sort((a, b) => (a.signalTs - b.signalTs) || a.market.ticker.localeCompare(b.market.ticker));
  for (const candidate of ordered) {
    const base = ledgerBase(candidate, scenario);
    if (eventFilled.has(candidate.market.event_ticker)) {
      capSkipped++;
      ledger.push({ ...base, status: 'cap_skipped', reasonCode: 'event_cap_already_filled' });
      continue;
    }
    const fill = attemptOpenFill(candidate, scenario, strategy);
    if (!fill.filled) {
      unfilled++;
      ledger.push({
        ...base,
        status: 'unfilled',
        reasonCode: fill.reason,
        executionTs: fill.execTs ?? null,
        executionIso: iso(fill.execTs),
        detail: Object.fromEntries(Object.entries(fill).filter(([key]) => !['filled', 'reason', 'execTs'].includes(key))),
      });
      continue;
    }
    const trade = scoreFilledTrade(candidate, fill, scenario, strategy);
    eventFilled.add(candidate.market.event_ticker);
    trades.push(trade);
    ledger.push({
      ...base,
      status: 'simulated_filled',
      reasonCode: 'explicit_two_sided_open_quote',
      executionTs: fill.execTs,
      executionIso: iso(fill.execTs),
      economicPrice: trade.entryPrice,
      modeledFee: trade.entryFee,
      mockV2Payload: trade.mockV2Payload,
      depthVerified: false,
      note: 'Simulation only; payload never sent and candle depth is not proof of executable size.',
    });
  }
  return { scenario: { ...scenario }, trades, ledger, capSkipped, unfilled, firstSignals: candidates.length };
}

export function eventClusters(trades) {
  const map = new Map();
  for (const trade of trades) {
    const row = map.get(trade.event_ticker) || {
      event_ticker: trade.event_ticker,
      topic: trade.topic,
      interval: trade.interval,
      trades: 0,
      netPnl: 0,
      grossPnl: 0,
      cost: 0,
      signalTs: trade.signalTs,
      exitTs: trade.exitTs,
    };
    row.trades++;
    row.netPnl = round6(row.netPnl + trade.netPnl);
    row.grossPnl = round6(row.grossPnl + trade.grossPnl);
    row.cost = round6(row.cost + trade.cost);
    row.signalTs = Math.min(row.signalTs, trade.signalTs);
    row.exitTs = Math.max(row.exitTs, trade.exitTs);
    map.set(trade.event_ticker, row);
  }
  return [...map.values()].sort((a, b) => (a.signalTs - b.signalTs) || a.event_ticker.localeCompare(b.event_ticker));
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function bootstrapEvents(clusters, { iterations = 2000, seed = 20261218 } = {}) {
  const n = clusters.length;
  if (!n) return { n, iterations: 0, mean: null, ci95Low: null, ci95High: null, totalCi95Low: null, totalCi95High: null };
  const values = clusters.map((row) => row.netPnl);
  const rng = mulberry32(seed);
  const means = [];
  const totals = [];
  for (let b = 0; b < iterations; b++) {
    let total = 0;
    for (let i = 0; i < n; i++) total += values[Math.floor(rng() * n)];
    totals.push(total);
    means.push(total / n);
  }
  means.sort((a, b) => a - b);
  totals.sort((a, b) => a - b);
  const mean = sum(clusters) / n;
  return {
    n, iterations, seed,
    mean: round6(mean),
    ci95Low: round6(quantile(means, 0.025)),
    ci95High: round6(quantile(means, 0.975)),
    totalCi95Low: round6(quantile(totals, 0.025)),
    totalCi95High: round6(quantile(totals, 0.975)),
  };
}

export function signFlipEvents(clusters, { iterations = 2000, seed = 20261219 } = {}) {
  const n = clusters.length;
  if (!n) return { n, iterations: 0, observed: null, pOneSided: null, pTwoSided: null };
  const values = clusters.map((row) => row.netPnl);
  const observed = sum(clusters);
  const rng = mulberry32(seed);
  let geOne = 0;
  let geTwo = 0;
  for (let b = 0; b < iterations; b++) {
    let total = 0;
    for (let i = 0; i < n; i++) total += rng() < 0.5 ? values[i] : -values[i];
    if (total >= observed - 1e-12) geOne++;
    if (Math.abs(total) >= Math.abs(observed) - 1e-12) geTwo++;
  }
  return {
    n, iterations, seed,
    observed: round6(observed),
    pOneSided: (geOne + 1) / (iterations + 1),
    pTwoSided: (geTwo + 1) / (iterations + 1),
  };
}

export function bhAdjust(pValues) {
  const valid = pValues.map((p, index) => ({ p, index })).filter((row) => Number.isFinite(row.p));
  const out = Array(pValues.length).fill(null);
  valid.sort((a, b) => a.p - b.p);
  let running = 1;
  for (let i = valid.length - 1; i >= 0; i--) {
    const rank = i + 1;
    running = Math.min(running, valid[i].p * valid.length / rank);
    out[valid[i].index] = Math.min(1, running);
  }
  return out;
}

export function chronologicalSignalSplit(clusters, fraction = 0.6) {
  const ordered = [...clusters].sort((a, b) => (a.signalTs - b.signalTs) || a.event_ticker.localeCompare(b.event_ticker));
  const n = ordered.length;
  if (n < 2) return { splitTs: null, splitIso: null, earlier: { events: n, netPnl: round6(sum(ordered)) }, later: { events: 0, netPnl: null } };
  const cut = Math.max(1, Math.min(n - 1, Math.floor(n * fraction)));
  const earlier = ordered.slice(0, cut);
  const later = ordered.slice(cut);
  return {
    splitTs: later[0].signalTs,
    splitIso: iso(later[0].signalTs),
    basis: 'first signal time per event_ticker; diagnostic because prior full-sample review occurred',
    earlier: { events: earlier.length, netPnl: round6(sum(earlier)), mean: round6(sum(earlier) / earlier.length) },
    later: { events: later.length, netPnl: round6(sum(later)), mean: round6(sum(later) / later.length) },
  };
}

export function leaveOneEventOut(clusters) {
  const total = sum(clusters);
  const rows = clusters.map((cluster) => ({
    event_ticker: cluster.event_ticker,
    omittedNetPnl: round6(cluster.netPnl),
    remainingNetPnl: round6(total - cluster.netPnl),
  }));
  return {
    totalNetPnl: round6(total),
    rows,
    minRemainingNetPnl: rows.length ? Math.min(...rows.map((row) => row.remainingNetPnl)) : null,
    maxRemainingNetPnl: rows.length ? Math.max(...rows.map((row) => row.remainingNetPnl)) : null,
    allPositive: rows.length > 1 && rows.every((row) => row.remainingNetPnl > 0),
  };
}

function liquidationMark(trade, bar) {
  if (trade.side === 'yes') {
    const bid = Number(bar.bid);
    return Number.isFinite(bid) && bid > 0 && bid < 1 ? bid : null;
  }
  const ask = Number(bar.ask);
  return Number.isFinite(ask) && ask > 0 && ask < 1 ? ROUND4(1 - ask) : null;
}

/** Portfolio liquidation equity with explicit entry spread/fee and conservative missing marks. */
export function markToMarketDrawdown(trades, markets, startingCash = PROTOCOL.startingCash) {
  const marketByTicker = new Map(markets.map((market) => [market.ticker, market]));
  const events = [];
  for (const trade of trades) {
    const market = marketByTicker.get(trade.ticker);
    if (!market) throw new Error(`Missing market for drawdown: ${trade.ticker}`);
    events.push({ ts: trade.entryTs, priority: 2, type: 'entry', trade });
    events.push({ ts: trade.exitTs, priority: 1, type: 'settlement', trade });
    for (const bar of market.bars) {
      if (bar.t > trade.entryTs && bar.t < trade.exitTs) {
        events.push({ ts: Number(bar.t), priority: 0, type: 'mark', trade, bar });
      }
    }
  }
  events.sort((a, b) => (a.ts - b.ts) || (a.priority - b.priority) || a.trade.id.localeCompare(b.trade.id));
  const open = new Map();
  let cash = 0;
  let peakEquity = startingCash;
  let maxDrawdown = 0;
  let maxDrawdownObserved = 0;
  let peakObservedEquity = startingCash;
  let peakOpen = 0;
  let validMarks = 0;
  let missingMarks = 0;
  let minEquity = startingCash;
  const curve = [{ ts: null, iso: null, equity: startingCash, openPositions: 0 }];

  function equity(conservative = true) {
    let value = startingCash + cash;
    for (const position of open.values()) {
      const mark = conservative ? position.conservativeMark : position.observedMark;
      if (mark !== null) value += position.trade.contracts * mark;
    }
    return value;
  }
  function record(ts) {
    const value = equity(true);
    const observed = equity(false);
    peakEquity = Math.max(peakEquity, value);
    peakObservedEquity = Math.max(peakObservedEquity, observed);
    maxDrawdown = Math.max(maxDrawdown, peakEquity - value);
    maxDrawdownObserved = Math.max(maxDrawdownObserved, peakObservedEquity - observed);
    minEquity = Math.min(minEquity, value);
    peakOpen = Math.max(peakOpen, open.size);
    curve.push({ ts, iso: iso(ts), equity: round6(value), observedOnlyEquity: round6(observed), openPositions: open.size });
  }

  for (const event of events) {
    const { trade } = event;
    if (event.type === 'entry') {
      cash -= trade.cost + trade.entryFee;
      open.set(trade.id, {
        trade,
        conservativeMark: trade.entryLiquidationBid,
        observedMark: trade.entryLiquidationBid,
      });
    } else if (event.type === 'mark') {
      const position = open.get(trade.id);
      if (!position) continue;
      const mark = liquidationMark(trade, event.bar);
      if (mark === null) {
        missingMarks++;
        position.conservativeMark = 0;
      } else {
        validMarks++;
        position.conservativeMark = mark;
        position.observedMark = mark;
      }
    } else if (event.type === 'settlement') {
      const position = open.get(trade.id);
      if (!position) continue;
      cash += trade.payout;
      open.delete(trade.id);
    }
    record(event.ts);
  }
  if (open.size) throw new Error(`Drawdown ended with ${open.size} unclosed positions`);
  const finalEquity = equity(true);
  const expectedEquity = startingCash + sum(trades);
  if (Math.abs(finalEquity - expectedEquity) > 1e-6) {
    throw new Error(`Drawdown cash reconciliation failed: ${finalEquity} != ${expectedEquity}`);
  }
  return {
    startingCash,
    finalEquity: round6(finalEquity),
    maxDrawdown: round6(maxDrawdown),
    maxDrawdownObservedOnly: round6(maxDrawdownObserved),
    minEquity: round6(minEquity),
    peakOpenPositions: peakOpen,
    validMarks,
    missingMarks,
    missingMarkPolicy: 'primary conservative mark=0; observed-only sensitivity carries last valid mark',
    entryMarkPolicy: 'cash cost + modeled fee and explicit open liquidation bid (immediate spread/fee included)',
    curve,
  };
}

function topicSummary(clusters) {
  const map = new Map();
  for (const cluster of clusters) {
    const row = map.get(cluster.topic) || { topic: cluster.topic, events: 0, netPnl: 0, positiveEvents: 0 };
    row.events++;
    row.netPnl = round6(row.netPnl + cluster.netPnl);
    if (cluster.netPnl > 0) row.positiveEvents++;
    map.set(cluster.topic, row);
  }
  return [...map.values()].sort((a, b) => a.topic.localeCompare(b.topic));
}

function scenarioSummary(run, markets) {
  const clusters = eventClusters(run.trades);
  const totalCost = round6(sum(run.trades, 'cost'));
  const netPnl = round6(sum(run.trades));
  const drawdown = markToMarketDrawdown(run.trades, markets);
  return {
    id: run.scenario.id,
    offset: run.scenario.offset,
    slippage: run.scenario.slippage,
    feeMultiplier: run.scenario.feeMultiplier,
    firstSignals: run.firstSignals,
    capSkipped: run.capSkipped,
    unfilled: run.unfilled,
    fills: run.trades.length,
    fillRate: run.firstSignals - run.capSkipped > 0 ? round6(run.trades.length / (run.firstSignals - run.capSkipped)) : null,
    eventCount: clusters.length,
    wins: run.trades.filter((trade) => trade.netPnl > 0).length,
    losses: run.trades.filter((trade) => trade.netPnl < 0).length,
    totalCost,
    grossPnl: round6(sum(run.trades, 'grossPnl')),
    totalFees: round6(sum(run.trades, 'totalFee')),
    netPnl,
    meanEventPnl: clusters.length ? round6(netPnl / clusters.length) : null,
    roiOnCost: totalCost > 0 ? round6(netPnl / totalCost) : null,
    topics: topicSummary(clusters),
    drawdown: { ...drawdown, curve: undefined },
    drawdownCurve: drawdown.curve,
  };
}

function gate(id, label, pass, value, requiredFor = 'DIAGNOSTIC_PASS') {
  return { id, label, pass: Boolean(pass), value, requiredFor };
}

function evaluateCohortGates(cohort, qValue) {
  const base = cohort.scenarios.find((scenario) => scenario.id === 'base');
  const analysis = cohort.baseAnalysis;
  const n = base.eventCount;
  const stress = Object.fromEntries(cohort.scenarios.map((scenario) => [scenario.id, scenario]));
  const gates = [
    gate('minimum_30_events', 'At least 30 event_ticker clusters', n >= 30, n),
    gate('base_net_positive', 'Base net P&L > 0', base.netPnl > 0, base.netPnl),
    gate('later_split_positive', 'Later diagnostic split net P&L > 0', analysis.split.later.netPnl !== null && analysis.split.later.netPnl > 0, analysis.split.later),
    gate('bootstrap_lower_positive', 'Bootstrap 95% lower bound of mean event net > 0', analysis.bootstrap.ci95Low !== null && analysis.bootstrap.ci95Low > 0, analysis.bootstrap.ci95Low),
    gate('sign_flip_bh_q', 'BH-adjusted one-sided sign-flip q < 0.05 across three cohorts', qValue !== null && qValue < 0.05, qValue === null ? null : round6(qValue)),
    gate('all_loeo_positive', 'Every leave-one-event-out remainder > 0', analysis.leaveOneEventOut.allPositive, analysis.leaveOneEventOut.minRemainingNetPnl),
    gate('slippage_1c_positive', '+$0.01 adverse slippage net > 0', stress.slippage_1c.netPnl > 0, stress.slippage_1c.netPnl),
    gate('slippage_2c_positive', '+$0.02 adverse slippage net > 0', stress.slippage_2c.netPnl > 0, stress.slippage_2c.netPnl),
    gate('fee_1_5x_positive', '1.5× modeled entry fee net > 0', stress.fee_1_5x.netPnl > 0, stress.fee_1_5x.netPnl),
    gate('fee_2x_positive', '2× modeled entry fee net > 0', stress.fee_2x.netPnl > 0, stress.fee_2x.netPnl),
    gate('extra_delay_positive', 'One additional skipped candle net > 0', stress.extra_delay.netPnl > 0, stress.extra_delay.netPnl),
    gate('production_200_events', 'Production target of at least 200 historical events', n >= 200, n, 'ACCEPTED_PAPER'),
  ];
  const diagnosticGates = gates.filter((row) => row.requiredFor === 'DIAGNOSTIC_PASS');
  const computable = n >= 30 && analysis.bootstrap.ci95Low !== null && qValue !== null && analysis.split.later.netPnl !== null;
  const verdict = !computable ? 'INSUFFICIENT_DATA' : diagnosticGates.every((row) => row.pass) ? 'DIAGNOSTIC_PASS' : 'FAIL';
  return { verdict, computable, gates, diagnosticPassed: diagnosticGates.filter((row) => row.pass).length, diagnosticTotal: diagnosticGates.length };
}

function datasetSummary(markets, history) {
  const eventIntervals = new Map();
  for (const market of markets) {
    if (!eventIntervals.has(market.event_ticker)) eventIntervals.set(market.event_ticker, new Set());
    eventIntervals.get(market.event_ticker).add(Number(market.period_interval));
  }
  const intervals = PROTOCOL.intervals.map((interval) => {
    const rows = markets.filter((market) => Number(market.period_interval) === interval);
    return {
      interval,
      markets: rows.length,
      events: new Set(rows.map((market) => market.event_ticker)).size,
      bars: rows.reduce((total, market) => total + market.bars.length, 0),
    };
  });
  const topics = {};
  for (const market of markets) {
    const row = topics[market.topic] || { markets: 0, events: new Set(), bars: 0 };
    row.markets++;
    row.events.add(market.event_ticker);
    row.bars += market.bars.length;
    topics[market.topic] = row;
  }
  return {
    path: 'docs/strategy-lab/data/history-dataset.json',
    sha256: hashFile(path.join(ROOT, 'docs/strategy-lab/data/history-dataset.json')),
    collectedAt: history.collectedAt,
    apiBase: history.apiBase,
    authUsed: history.authUsed,
    markets: markets.length,
    events: new Set(markets.map((market) => market.event_ticker)).size,
    bars: markets.reduce((total, market) => total + market.bars.length, 0),
    intervals,
    crossIntervalEvents: [...eventIntervals.values()].filter((set) => set.size > 1).length,
    topics: Object.entries(topics).map(([topic, row]) => ({ topic, markets: row.markets, events: row.events.size, bars: row.bars })).sort((a, b) => a.topic.localeCompare(b.topic)),
    selectionLimitations: [
      'Settled, curated, high-volume/recent sample selected by the legacy collector; not a complete market universe.',
      'event_ticker is the clustering proxy; economic independence across related events is not guaranteed.',
      'Interval cohorts differ by market selection as well as candle frequency; cross-cohort effects are confounded.',
    ],
  };
}

function legacySummary(report) {
  const row = report.strategies.find((strategy) => strategy.id === PROTOCOL.strategyId);
  if (!row) throw new Error('Pinned legacy report does not contain H2a');
  return {
    source: 'docs/strategy-lab/data/report.json',
    sha256: hashFile(path.join(ROOT, 'docs/strategy-lab/data/report.json')),
    generatedIso: report.generatedIso,
    headlineVerdict: report.headlineVerdict,
    h2a: {
      contracts: report.contractsPerTrade,
      verdict: row.verdict,
      trades: row.metrics.tradesCount,
      events: row.metrics.eventCount,
      netPnl: row.metrics.netPnl,
      maxDrawdown: row.metrics.maxDrawdown,
      netPnlPerContractNormalized: round6(row.metrics.netPnl / report.contractsPerTrade),
    },
    comparability: 'Legacy uses 10 contracts, same-signal-bar close/ask fills, mixed intervals and realized-exit drawdown. This replay uses 1 contract, delayed explicit opens, separate intervals and liquidation marks; net totals are not directly comparable.',
  };
}

export function runCausalReplay(history, legacyReport, strategy = getStrategy(PROTOCOL.strategyId)) {
  if (!strategy) throw new Error(`Strategy not found: ${PROTOCOL.strategyId}`);
  const markets = history.markets;
  const candidates = generateCandidates(markets, strategy);
  const cohorts = [];
  const allRuns = [];
  for (let cohortIndex = 0; cohortIndex < PROTOCOL.intervals.length; cohortIndex++) {
    const interval = PROTOCOL.intervals[cohortIndex];
    const intervalMarkets = markets.filter((market) => Number(market.period_interval) === interval);
    const intervalCandidates = candidates.filter((candidate) => candidate.interval === interval);
    const runs = PROTOCOL.scenarios.map((scenario) => runScenario(intervalCandidates, strategy, scenario));
    allRuns.push(...runs);
    const scenarios = runs.map((run) => scenarioSummary(run, intervalMarkets));
    const baseRun = runs.find((run) => run.scenario.id === 'base');
    const clusters = eventClusters(baseRun.trades);
    const seedOffset = cohortIndex;
    const baseAnalysis = {
      split: chronologicalSignalSplit(clusters, PROTOCOL.gates.chronologicalEarlierFraction),
      bootstrap: bootstrapEvents(clusters, {
        iterations: PROTOCOL.gates.bootstrapIterations,
        seed: PROTOCOL.gates.bootstrapSeed + seedOffset,
      }),
      signFlip: signFlipEvents(clusters, {
        iterations: PROTOCOL.gates.signFlipIterations,
        seed: PROTOCOL.gates.signFlipSeed + seedOffset,
      }),
      leaveOneEventOut: leaveOneEventOut(clusters),
      eventClusters: clusters,
    };
    cohorts.push({
      interval,
      intervalSeconds: interval * 60,
      datasetMarkets: intervalMarkets.length,
      datasetEvents: new Set(intervalMarkets.map((market) => market.event_ticker)).size,
      firstSignals: intervalCandidates.length,
      scenarios,
      baseAnalysis,
      fdrQ: null,
      verdict: 'INSUFFICIENT_DATA',
      gates: [],
      forward: { status: 'NO_POST_FREEZE_EVIDENCE', events: 0, netPnl: null, bootstrapCi95Low: null, accepted: false },
      acceptedPaper: false,
    });
  }
  const qValues = bhAdjust(cohorts.map((cohort) => cohort.baseAnalysis.signFlip.pOneSided));
  cohorts.forEach((cohort, index) => {
    cohort.fdrQ = qValues[index] === null ? null : round6(qValues[index]);
    const evaluation = evaluateCohortGates(cohort, qValues[index]);
    cohort.verdict = evaluation.verdict;
    cohort.gates = evaluation.gates;
    cohort.gateSummary = {
      computable: evaluation.computable,
      diagnosticPassed: evaluation.diagnosticPassed,
      diagnosticTotal: evaluation.diagnosticTotal,
    };
  });
  const overallVerdict = cohorts.some((cohort) => cohort.verdict === 'FAIL') ? 'FAIL'
    : cohorts.every((cohort) => cohort.verdict === 'DIAGNOSTIC_PASS') ? 'DIAGNOSTIC_PASS' : 'INSUFFICIENT_DATA';
  const acceptedPaper = cohorts.every((cohort) => cohort.acceptedPaper);
  const results = {
    version: 1,
    session: PROTOCOL.session,
    protocol: PROTOCOL,
    strategy: {
      id: strategy.id,
      name: strategy.name,
      params: strategy.params,
      hypothesis: strategy.hypothesis,
      nullHypothesis: strategy.nullHypothesis,
      source: 'scripts/strategy-lab/strategies.mjs',
      sha256: hashFile(path.join(ROOT, 'scripts/strategy-lab/strategies.mjs')),
      feeSource: 'scripts/strategy-lab/fees.mjs',
      feeSha256: hashFile(path.join(ROOT, 'scripts/strategy-lab/fees.mjs')),
    },
    dataset: datasetSummary(markets, history),
    legacy: legacySummary(legacyReport),
    overall: {
      verdict: overallVerdict,
      siteHeadline: acceptedPaper ? 'PAPER_ACCEPTANCE_REQUIRES_INTEGRATION_REVIEW' : 'NO_STRATEGY_PROVEN_PROFITABLE',
      acceptedPaper,
      acceptedLive: false,
      forwardStatus: 'NO_POST_FREEZE_EVIDENCE',
      note: 'Diagnostic historical simulation only. No authenticated account read, exchange order, actual fill, or forward return is claimed.',
    },
    cohorts,
    sources: [
      { id: 'create-v2', url: 'https://docs.kalshi.com/api-reference/orders/create-order-v2', fetchedAt: '2026-12-18', use: 'YES-leg side and complementary YES price; mock payload only' },
      { id: 'orderbook', url: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook', fetchedAt: '2026-12-18', use: 'YES/NO complement and empty-book limitation' },
      { id: 'candles', url: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks', fetchedAt: '2026-12-18', use: 'end_period_ts seconds, interval and recent-candle lag limitations' },
      { id: 'fee-pdf', url: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf', fetchedAt: '2026-12-18', use: 'July 7, 2026 general formula, printed table and no settlement fee' },
      { id: 'fee-rounding', url: 'https://docs.kalshi.com/getting_started/fee_rounding', fetchedAt: '2026-12-18', use: 'Six-decimal trade fee, balance precision, rounding fees/rebates and order accumulator' },
      { id: 'fee-page', url: 'https://kalshi.com/fee-schedule', fetchedAt: '2026-12-18', use: 'Current standard/non-standard fee page; exhaustive 160-series review not completed' },
      { id: 'environments', url: 'https://docs.kalshi.com/getting_started/api_environments', fetchedAt: '2026-12-18', use: 'Demo hosts and separate demo/production credentials' },
      { id: 'actions-schedule', url: 'https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule', fetchedAt: '2026-12-18', use: 'Workflow trigger reference; no continuous-availability inference' },
    ],
    limitations: [
      'Historical candle opens do not prove orderbook depth, queue position, quote freshness or a real fill; every fill is simulated.',
      'Compact data omits some open fields when open equals close; absent explicit opens are conservatively unfilled, causing availability loss.',
      'The strategy and legacy full-sample results were reviewed before this freeze; chronological splits are diagnostic, not pristine holdouts.',
      'BH adjustment covers three interval cohorts in this replay only, not all hypotheses ever reviewed in the project.',
      'Repository fee calculations are modeled assumptions, not fill-level account reconstruction; current series coverage and rounding/rebate accumulation require reconciliation.',
      'No post-freeze forward observations are embedded in this artifact; paper and live acceptance remain unearned.',
      'Recorded settlement-hold P&L is not account performance and excludes taxes, funding, cash-flow timing and other account effects.',
    ],
  };
  return {
    results,
    reasonLedger: {
      version: 1,
      session: PROTOCOL.session,
      protocolFrozenAt: PROTOCOL.frozenAt,
      strategyId: strategy.id,
      rowCount: allRuns.reduce((total, run) => total + run.ledger.length, 0),
      rows: allRuns.flatMap((run) => run.ledger),
    },
    trades: {
      version: 1,
      session: PROTOCOL.session,
      protocolFrozenAt: PROTOCOL.frozenAt,
      strategyId: strategy.id,
      rowCount: allRuns.reduce((total, run) => total + run.trades.length, 0),
      rows: allRuns.flatMap((run) => run.trades),
    },
  };
}

export function verifyPinnedInputs(root = ROOT) {
  for (const [name, expected] of Object.entries(PROTOCOL.sources)) {
    const relative = PROTOCOL.sourcePaths[name];
    const actual = hashFile(path.join(root, relative));
    if (actual !== expected) throw new Error(`Pinned input changed: ${relative}\nexpected ${expected}\nactual   ${actual}\nStop and record a protocol erratum; do not silently rebase the experiment.`);
  }
  return true;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function main() {
  const args = process.argv.slice(2);
  const flag = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const check = args.includes('--check');
  const historyPath = path.resolve(ROOT, flag('history', 'docs/strategy-lab/data/history-dataset.json'));
  const reportPath = path.resolve(ROOT, flag('legacy-report', 'docs/strategy-lab/data/report.json'));
  const outDir = path.resolve(ROOT, flag('out-dir', 'data/session-1c3faa12'));
  verifyPinnedInputs();
  const history = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
  const legacyReport = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  const generated = runCausalReplay(history, legacyReport);
  const files = {
    'results.json': generated.results,
    'reason-ledger.json': generated.reasonLedger,
    'trades.json': generated.trades,
  };
  for (const [name, value] of Object.entries(files)) {
    const file = path.join(outDir, name);
    const serialized = `${JSON.stringify(value, null, 2)}\n`;
    if (check) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== serialized) throw new Error(`Stale generated artifact: ${file}; rerun without --check`);
    } else {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(file, serialized);
    }
  }
  const summary = {
    ok: true,
    check,
    overall: generated.results.overall,
    cohorts: generated.results.cohorts.map((cohort) => ({
      interval: cohort.interval,
      verdict: cohort.verdict,
      firstSignals: cohort.firstSignals,
      base: (({ fills, eventCount, netPnl, unfilled, capSkipped }) => ({ fills, eventCount, netPnl, unfilled, capSkipped }))(cohort.scenarios.find((scenario) => scenario.id === 'base')),
      fdrQ: cohort.fdrQ,
    })),
    reasonRows: generated.reasonLedger.rowCount,
    tradeRows: generated.trades.rowCount,
  };
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.stack || error);
    process.exitCode = 1;
  }
}
