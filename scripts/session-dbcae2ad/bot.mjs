#!/usr/bin/env node
/**
 * Read-only Kalshi DEMO Perps market observer + paper forward-test runner.
 *
 * This module only performs unauthenticated GETs against Kalshi's official DEMO
 * host. It contains no signing code and no order endpoint. Paper positions are
 * local estimates, not Kalshi-account positions, and never call POST /orders.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMapping, SOURCES } from './mapping.mjs';
import { buildLabReport, HYPOTHESIS } from './lab.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DEMO_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
export const BOT_CONFIG = Object.freeze({
  maxMarketsPerAssetClass: 2,
  maxOpenPositions: 12,
  maxOpenPositionsPerAssetClass: 3,
  contractsPerPosition: 1,
  signalLookbackBars: 4,
  signalThresholdPct: 0.005,
  maxHoldingSeconds: 4 * 3600,
  candleWindowSeconds: 30 * 86400,
  pageCandleCount: 72,
  maxDecisions: 2000,
  maxTrades: 5000,
  persistHeartbeatSeconds: 45 * 60,
});

const num = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const iso = (seconds) => Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null;
const round = (value, digits = 8) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const endpointUrl = (pathName) => `${DEMO_BASE}${pathName}`;
const safeTicker = (ticker) => encodeURIComponent(String(ticker || ''));

export function marketSourceUrl(ticker) {
  return `${DEMO_BASE}/margin/markets?tickers=${safeTicker(ticker)}`;
}
export function candleSourceUrl(ticker, startTs = null, endTs = null) {
  const query = new URLSearchParams({ period_interval: '60' });
  if (startTs !== null) query.set('start_ts', String(startTs));
  if (endTs !== null) query.set('end_ts', String(endTs));
  return `${DEMO_BASE}/margin/markets/${safeTicker(ticker)}/candlesticks?${query}`;
}
export function corporateActionSourceUrl(ticker = null) {
  const url = new URL(`${DEMO_BASE}/margin/corporate_actions`);
  if (ticker) url.searchParams.set('ticker', String(ticker));
  return url.toString();
}

/** Select only explicitly active, classified rows with a reported numeric volume. */
export function selectUniverse(markets, { perClass = BOT_CONFIG.maxMarketsPerAssetClass } = {}) {
  const groups = new Map();
  let excluded = 0;
  for (const market of Array.isArray(markets) ? markets : []) {
    const ticker = typeof market?.ticker === 'string' ? market.ticker : '';
    const assetClass = typeof market?.asset_class === 'string' ? market.asset_class : '';
    const volume = num(market?.volume_24h_notional_value_dollars);
    if (!ticker || market?.status !== 'active' || !assetClass || volume === null) { excluded++; continue; }
    if (!groups.has(assetClass)) groups.set(assetClass, []);
    groups.get(assetClass).push({ market, volume });
  }
  const selected = [];
  for (const [assetClass, rows] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    rows.sort((a, b) => b.volume - a.volume || a.market.ticker.localeCompare(b.market.ticker));
    selected.push(...rows.slice(0, perClass).map(({ market }) => market));
  }
  return { selected, assetClasses: [...groups.keys()].sort(), excluded, rankedBy: 'volume_24h_notional_value_dollars (reported API field)' };
}

export function normalizeMarket(raw) {
  const ticker = typeof raw?.ticker === 'string' ? raw.ticker : '';
  const reference = raw?.reference_price;
  const settlementMark = raw?.settlement_mark_price;
  const liquidationMark = raw?.liquidation_mark_price;
  return {
    ticker,
    title: typeof raw?.title === 'string' ? raw.title : '',
    assetClass: typeof raw?.asset_class === 'string' ? raw.asset_class : '',
    underlyingTicker: typeof raw?.underlying_ticker === 'string' ? raw.underlying_ticker : '',
    status: typeof raw?.status === 'string' ? raw.status : '',
    marketVersion: Number.isFinite(raw?.market_version) ? raw.market_version : null,
    exchangeIndex: Number.isFinite(raw?.exchange_index) ? raw.exchange_index : null,
    contractSize: typeof raw?.contract_size === 'string' ? raw.contract_size : '',
    underlyingMultiplier: typeof raw?.underlying_multiplier === 'string' ? raw.underlying_multiplier : '',
    tickSize: typeof raw?.tick_size === 'string' ? raw.tick_size : '',
    fractionalTradingEnabled: typeof raw?.fractional_trading_enabled === 'boolean' ? raw.fractional_trading_enabled : null,
    minimumQuantity: typeof raw?.minimum_quantity === 'string' ? raw.minimum_quantity : '',
    price: typeof raw?.price === 'string' ? raw.price : '',
    bid: typeof raw?.bid === 'string' ? raw.bid : '',
    ask: typeof raw?.ask === 'string' ? raw.ask : '',
    bidSize: typeof raw?.bid_size_fp === 'string' ? raw.bid_size_fp : '',
    askSize: typeof raw?.ask_size_fp === 'string' ? raw.ask_size_fp : '',
    volume24h: typeof raw?.volume_24h === 'string' ? raw.volume_24h : '',
    volume24hNotionalDollars: typeof raw?.volume_24h_notional_value_dollars === 'string' ? raw.volume_24h_notional_value_dollars : '',
    openInterest: typeof raw?.open_interest === 'string' ? raw.open_interest : '',
    openInterestNotionalDollars: typeof raw?.open_interest_notional_value_dollars === 'string' ? raw.open_interest_notional_value_dollars : '',
    scheduleOpen: typeof raw?.schedule?.is_open === 'boolean' ? raw.schedule.is_open : null,
    nextOpenTs: Number.isFinite(raw?.schedule?.next_open_ts) ? raw.schedule.next_open_ts : null,
    nextCloseTs: Number.isFinite(raw?.schedule?.next_close_ts) ? raw.schedule.next_close_ts : null,
    referencePrice: reference && typeof reference.price === 'string' ? { price: reference.price, tsMs: Number.isFinite(reference.ts_ms) ? reference.ts_ms : null } : null,
    settlementMarkPrice: settlementMark && typeof settlementMark.price === 'string' ? { price: settlementMark.price, tsMs: Number.isFinite(settlementMark.ts_ms) ? settlementMark.ts_ms : null } : null,
    liquidationMarkPrice: liquidationMark && typeof liquidationMark.price === 'string' ? { price: liquidationMark.price, tsMs: Number.isFinite(liquidationMark.ts_ms) ? liquidationMark.ts_ms : null } : null,
    // API schema does not provide a Kalshi UI page URL; deliberately leave it blank.
    marketPageUrl: '',
    sourceUrl: ticker ? marketSourceUrl(ticker) : '',
  };
}

export function emptyState() {
  return {
    version: 1,
    initialized: false,
    updatedAt: null,
    lastCommitAt: null,
    lastCandleFetchHour: null,
    lastProcessedBarByTicker: {},
    positions: [],
    trades: [],
    decisions: [],
    lastRunStatus: 'not-run',
  };
}

export function evaluateSignal(rawCandles, {
  lookbackBars = BOT_CONFIG.signalLookbackBars,
  thresholdPct = BOT_CONFIG.signalThresholdPct,
  nowSeconds = Math.floor(Date.now() / 1000),
} = {}) {
  const endBoundary = Math.floor(nowSeconds / 3600) * 3600;
  const candles = (Array.isArray(rawCandles) ? rawCandles : [])
    .map((candle) => ({
      endTs: num(candle?.end_period_ts),
      close: num(candle?.price?.close),
    }))
    .filter((candle) => candle.endTs !== null && candle.endTs <= endBoundary)
    .sort((a, b) => a.endTs - b.endTs)
    .filter((candle, index, all) => index === 0 || candle.endTs !== all[index - 1].endTs);
  if (candles.length < lookbackBars + 1) return { status: 'insufficient-bars', signal: null, candles };
  const signalIndex = candles.length - 1;
  const signalBar = candles[signalIndex];
  const startBar = candles[signalIndex - lookbackBars];
  for (let i = signalIndex - lookbackBars + 1; i <= signalIndex; i++) {
    if (candles[i].endTs - candles[i - 1].endTs !== 3600) return { status: 'hourly-gap', signal: null, candles };
  }
  if (!(signalBar.close > 0) || !(startBar.close > 0)) return { status: 'invalid-price', signal: null, candles };
  const move = signalBar.close / startBar.close - 1;
  if (move >= thresholdPct) return { status: 'signal', signal: { side: 'long', move, signalBarEndTs: signalBar.endTs }, candles };
  if (move <= -thresholdPct) return { status: 'signal', signal: { side: 'short', move, signalBarEndTs: signalBar.endTs }, candles };
  return { status: 'no-signal', signal: null, move, signalBarEndTs: signalBar.endTs, candles };
}

function validTwoSidedQuote(market, quantity = BOT_CONFIG.contractsPerPosition) {
  const bid = num(market?.bid);
  const ask = num(market?.ask);
  const bidSize = num(market?.bidSize ?? market?.bid_size_fp);
  const askSize = num(market?.askSize ?? market?.ask_size_fp);
  if (bid === null || ask === null || bid <= 0 || ask <= 0 || ask < bid) return null;
  if (bidSize === null || askSize === null || bidSize < quantity || askSize < quantity) return null;
  return { bid, ask, bidSize, askSize };
}

function canEnter(market, exchangeStatus) {
  return exchangeStatus?.exchange_active === true
    && exchangeStatus?.trading_active === true
    && market?.status === 'active'
    && market?.scheduleOpen === true;
}

function corporateContext(actions, ticker, nowSeconds, feedStatus = 'unknown') {
  const rows = (Array.isArray(actions) ? actions : []).filter((action) => (action?.market_ticker || action?.ticker) === ticker);
  return rows.map((action) => {
    const executionTime = action.execution_time || action.executionTime || '';
    const updatedTs = action.updated_ts || action.updatedTs || '';
    const time = executionTime ? Date.parse(executionTime) / 1000 : null;
    const updated = updatedTs ? Date.parse(updatedTs) / 1000 : null;
    const nearNow = (time !== null && Number.isFinite(time) && Math.abs(time - nowSeconds) <= 86400)
      || (updated !== null && Number.isFinite(updated) && Math.abs(updated - nowSeconds) <= 86400);
    const currentFeed = feedStatus === 'fresh';
    return {
      id: typeof action.id === 'string' ? action.id : '',
      type: typeof action.type === 'string' ? action.type : '',
      status: typeof action.status === 'string' ? action.status : '',
      executionTime: typeof executionTime === 'string' ? executionTime : '',
      updatedTs: typeof updatedTs === 'string' ? updatedTs : '',
      feedStatus,
      proximity: currentFeed
        ? nearNow ? 'within 24h of current successful read; not causal proof' : 'no time-proximity claim'
        : 'stale or unverified record; current feed unavailable; no timing claim',
      sourceUrl: corporateActionSourceUrl(ticker),
    };
  });
}

function addDecision(state, decision) {
  state.decisions.push(decision);
  state.decisions = state.decisions.slice(-BOT_CONFIG.maxDecisions);
}

/**
 * Advance the one-contract paper ledger using a completed candle and current public
 * top-of-book. No quote is synthesized, and closed/unavailable market schedules block
 * entries and exits. Pure and deterministic for tests.
 */
export function advancePaperState(inputState, {
  markets = [],
  watchlist = [],
  candlesByTicker = {},
  exchangeStatus = {},
  corporateActions = [],
  corporateActionsStatus = 'unknown',
  nowMs = Date.now(),
} = {}) {
  const state = structuredClone(inputState?.version === 1 ? inputState : emptyState());
  const nowSeconds = Math.floor(nowMs / 1000);
  const nowIso = new Date(nowMs).toISOString();
  const marketByTicker = new Map(markets.map((market) => [market.ticker, market]));
  const decisionsBefore = state.decisions.length;
  const tradesBefore = state.trades.length;
  const justClosed = new Set();

  for (const position of state.positions.filter((trade) => trade.status === 'open')) {
    const market = marketByTicker.get(position.ticker);
    if (!market) { position.markStatus = 'unavailable'; position.unrealizedPnl = null; continue; }
    const quote = validTwoSidedQuote(market, position.quantity);
    if (!quote) { position.markStatus = 'unpriced'; position.unrealizedPnl = null; continue; }
    const markPrice = position.side === 'long' ? quote.bid : quote.ask;
    position.markPrice = round(markPrice, 8);
    position.unrealizedPnl = round(position.side === 'long'
      ? (markPrice - position.entryPrice) * position.quantity
      : (position.entryPrice - markPrice) * position.quantity, 8);
    position.markedAt = nowIso;
    position.markStatus = 'two-sided top-of-book; before fees/funding';

    if (nowSeconds < position.expiresAt) continue;
    if (!canEnter(market, exchangeStatus)) {
      const reason = 'four-hour hold elapsed; exchange/market schedule is not verified open, so no simulated exit fill is recorded';
      if (position.exitPendingReason !== reason) {
        position.exitPendingReason = reason;
        addDecision(state, {
          id: `${position.id}:exit-pending:${nowSeconds}`,
          timestamp: nowIso, ticker: position.ticker, assetClass: position.assetClass,
          category: 'exit', result: 'exit-pending', reason,
          sourceUrl: market.sourceUrl || marketSourceUrl(position.ticker),
        });
      }
      continue;
    }
    const exitPrice = position.side === 'long' ? quote.bid : quote.ask;
    const exitSize = position.side === 'long' ? quote.bidSize : quote.askSize;
    if (exitSize < position.quantity) {
      const reason = 'four-hour hold elapsed; reported executable-side size is below paper quantity, so no simulated exit fill is recorded';
      if (position.exitPendingReason !== reason) {
        position.exitPendingReason = reason;
        addDecision(state, {
          id: `${position.id}:exit-pending-size:${nowSeconds}`,
          timestamp: nowIso, ticker: position.ticker, assetClass: position.assetClass,
          category: 'exit', result: 'exit-pending', reason,
          sourceUrl: market.sourceUrl || marketSourceUrl(position.ticker),
        });
      }
      continue;
    }
    const pnl = position.side === 'long'
      ? (exitPrice - position.entryPrice) * position.quantity
      : (position.entryPrice - exitPrice) * position.quantity;
    position.status = 'closed';
    position.exitPrice = round(exitPrice, 8);
    position.exitTime = nowIso;
    position.exitTs = nowSeconds;
    position.realizedPnlBeforeFeesFunding = round(pnl, 8);
    position.exitReason = 'four-hour maximum holding time; executable opposing-side top-of-book quote observed';
    position.feesIncluded = false;
    position.fundingIncluded = false;
    position.exitSourceUrl = market.sourceUrl || marketSourceUrl(position.ticker);
    justClosed.add(position.ticker);
    addDecision(state, {
      id: `${position.id}:close`, timestamp: nowIso, ticker: position.ticker,
      assetClass: position.assetClass, category: 'exit', result: 'closed',
      side: position.side, quantity: position.quantity, price: round(exitPrice, 8),
      pnlBeforeFeesFunding: round(pnl, 8), reason: position.exitReason,
      sourceUrl: position.exitSourceUrl,
    });
  }

  const openByTicker = new Set(state.positions.filter((position) => position.status === 'open').map((position) => position.ticker));
  const sourceMarketMap = new Map(markets.map((market) => [market.ticker, market]));
  for (const candidate of watchlist) {
    const ticker = candidate.ticker;
    const market = sourceMarketMap.get(ticker);
    const raw = candlesByTicker[ticker]?.candlesticks || [];
    const result = evaluateSignal(raw, { nowSeconds });
    const latestEnd = result.candles.at(-1)?.endTs ?? null;
    const lastProcessed = num(state.lastProcessedBarByTicker[ticker]);
    if (!market || latestEnd === null) continue;
    if (lastProcessed === null) {
      state.lastProcessedBarByTicker[ticker] = latestEnd;
      addDecision(state, {
        id: `${ticker}:baseline:${latestEnd}`, timestamp: nowIso, ticker,
        assetClass: market.assetClass || '', category: 'signal', result: 'baseline-initialized',
        reason: 'First complete hourly candle observed for this watchlist entry; no historical signal is replayed into the forward ledger.',
        sourceUrl: candlesByTicker[ticker]?.sourceUrl || candleSourceUrl(ticker),
      });
      continue;
    }
    if (latestEnd <= lastProcessed) continue;
    state.lastProcessedBarByTicker[ticker] = latestEnd;
    if (latestEnd - lastProcessed !== 3600) {
      addDecision(state, {
        id: `${ticker}:gap:${latestEnd}`, timestamp: nowIso, ticker,
        assetClass: market.assetClass || '', category: 'signal', result: 'skipped-data-gap',
        reason: `Latest completed candle is ${latestEnd - lastProcessed} seconds after the last processed candle; no missing bars are interpolated and this signal is discarded.`,
        sourceUrl: candlesByTicker[ticker]?.sourceUrl || candleSourceUrl(ticker),
      });
      continue;
    }
    if (result.status !== 'signal' || !result.signal) continue;
    const side = result.signal.side;
    const movePct = result.signal.move * 100;
    const quote = validTwoSidedQuote(market, BOT_CONFIG.contractsPerPosition);
    const actionContext = corporateContext(corporateActions, ticker, nowSeconds, corporateActionsStatus);
    const catalystStatement = corporateActionsStatus === 'fresh'
      ? actionContext.length
        ? 'Official Kalshi corporate-action notice(s) from the successful current read are attached as time context only; no causal relationship is asserted.'
        : 'No matching official corporate-action notice was returned for this ticker by the successful current read; other catalysts are not evaluated.'
      : 'The current corporate-action read is unavailable; any retained notice is stale context only. No current notice, absence, timing, or causal claim is made.';
    const baseDecision = {
      id: `${ticker}:${side}:${latestEnd}`, timestamp: nowIso, ticker,
      assetClass: market.assetClass || '', category: 'entry', side,
      signalReturnPct: round(movePct, 6), thresholdPct: BOT_CONFIG.signalThresholdPct * 100,
      signalBarEndTs: latestEnd,
      sourceUrl: market.sourceUrl || marketSourceUrl(ticker),
      candleSourceUrl: candlesByTicker[ticker]?.sourceUrl || candleSourceUrl(ticker),
      corporateActionSourceUrl: corporateActionSourceUrl(ticker),
      corporateActionFeedStatus: corporateActionsStatus,
      corporateActionContext: actionContext,
      catalystStatement,
    };
    let skip = '';
    if (!canEnter(market, exchangeStatus)) skip = 'exchange-or-market-not-open';
    else if (!quote) skip = 'two-sided-top-of-book-or-size-unavailable';
    else if (openByTicker.has(ticker) || justClosed.has(ticker)) skip = 'position-already-open-or-closed-this-run';
    else if (state.positions.filter((position) => position.status === 'open').length >= BOT_CONFIG.maxOpenPositions) skip = 'portfolio-position-cap';
    else if (state.positions.filter((position) => position.status === 'open' && position.assetClass === (market.assetClass || '')).length >= BOT_CONFIG.maxOpenPositionsPerAssetClass) skip = 'asset-class-position-cap';
    if (skip) {
      addDecision(state, {
        ...baseDecision, result: `skipped:${skip}`,
        reason: `Signal ${side} is ${round(movePct, 6)}% over four completed hourly closes; skipped by ${skip}. No order or simulated fill is assumed.`,
      });
      continue;
    }
    const entryPrice = side === 'long' ? quote.ask : quote.bid;
    const trade = {
      id: `${ticker}:${side}:${latestEnd}`,
      status: 'open',
      ticker,
      title: market.title || '',
      assetClass: market.assetClass || '',
      underlyingTicker: market.underlyingTicker || '',
      side,
      quantity: BOT_CONFIG.contractsPerPosition,
      entryPrice: round(entryPrice, 8),
      entryBidAtDecision: round(quote.bid, 8),
      entryAskAtDecision: round(quote.ask, 8),
      entryBidSize: round(quote.bidSize, 8),
      entryAskSize: round(quote.askSize, 8),
      entryTime: nowIso,
      entryTs: nowSeconds,
      signalBarEndTs: latestEnd,
      expiresAt: nowSeconds + BOT_CONFIG.maxHoldingSeconds,
      signalReturnPct: round(movePct, 6),
      strategyId: HYPOTHESIS.id,
      entryReason: `H-DBCAE2AD-1: ${side} after a ${round(movePct, 6)}% four-hour close-to-close move crossed the ${BOT_CONFIG.signalThresholdPct * 100}% threshold. Paper entry uses current ${side === 'long' ? 'ask' : 'bid'} at the time of observation; one contract; no real order was sent.`,
      reasoning: {
        hypothesisId: HYPOTHESIS.id,
        signalRule: `4-hour close-to-close return ${side === 'long' ? '>=' : '<='} ${side === 'long' ? '+' : '-'}${BOT_CONFIG.signalThresholdPct * 100}%`,
        measuredMovePct: round(movePct, 6),
        completedSignalBarEndTime: iso(latestEnd),
        currentTopOfBook: { bid: round(quote.bid, 8), ask: round(quote.ask, 8), bidSize: round(quote.bidSize, 8), askSize: round(quote.askSize, 8) },
        scheduleOpen: market.scheduleOpen === true,
        exchangeTradingActive: exchangeStatus.trading_active === true,
        marketVersion: market.marketVersion ?? null,
        corporateActionFeedStatus: baseDecision.corporateActionFeedStatus,
        corporateActionContext: baseDecision.corporateActionContext,
        catalystStatement: baseDecision.catalystStatement,
      },
      sourceUrl: baseDecision.sourceUrl,
      candleSourceUrl: baseDecision.candleSourceUrl,
      corporateActionSourceUrl: baseDecision.corporateActionSourceUrl,
      feesIncluded: false,
      fundingIncluded: false,
      accountTrade: false,
      unrealizedPnl: null,
      markStatus: 'awaiting next public quote',
    };
    state.positions.push(structuredClone(trade));
    state.trades.push(structuredClone(trade));
    openByTicker.add(ticker);
    addDecision(state, {
      ...baseDecision,
      result: 'opened-paper-position',
      price: trade.entryPrice,
      quantity: trade.quantity,
      reason: trade.entryReason,
    });
  }

  // Persist mutable marks/exits into the historical ledger while retaining only open
  // positions in the exposure list. The JSON-backed state does not preserve object aliases.
  for (const position of state.positions) {
    const ledgerIndex = state.trades.findIndex((trade) => trade.id === position.id);
    if (ledgerIndex >= 0) state.trades[ledgerIndex] = structuredClone(position);
    else state.trades.push(structuredClone(position));
  }
  state.positions = state.positions.filter((position) => position.status === 'open');
  state.trades = state.trades.slice(-BOT_CONFIG.maxTrades);
  state.decisions = state.decisions.slice(-BOT_CONFIG.maxDecisions);
  state.initialized = true;
  state.updatedAt = nowIso;
  state.lastRunStatus = 'success';
  const newTradeRows = state.trades.length !== tradesBefore;
  const newDecisionRows = state.decisions.length !== decisionsBefore;
  return { state, newTradeRows, newDecisionRows };
}

function summarizePortfolio(state) {
  const trades = Array.isArray(state.trades) ? state.trades : [];
  const closed = trades.filter((trade) => trade.status === 'closed');
  const open = trades.filter((trade) => trade.status === 'open');
  const realized = closed.map((trade) => num(trade.realizedPnlBeforeFeesFunding)).filter((n) => n !== null);
  const pricedOpen = open.map((trade) => num(trade.unrealizedPnl)).filter((n) => n !== null);
  const missingOpen = open.length - pricedOpen.length;
  const realizedPnl = realized.length === closed.length ? round(realized.reduce((a, b) => a + b, 0), 8) : null;
  const openPnlPartial = round(pricedOpen.reduce((a, b) => a + b, 0), 8);
  const totalPnl = missingOpen === 0 && realizedPnl !== null ? round(realizedPnl + openPnlPartial, 8) : null;
  const wins = realized.filter((value) => value > 0).length;
  return {
    generatedAt: state.updatedAt,
    mode: 'paper-forward-test; public Demo market data only',
    environment: 'demo',
    accountConnected: false,
    accountConnectionStatus: 'not connected; no authenticated API request was made',
    accountBalanceUsd: null,
    accountPositions: null,
    accountOrders: null,
    accountBalanceSourceUrl: 'https://docs.kalshi.com/margin-rest/portfolio/get-balance',
    realOrdersPlaced: 0,
    openPositions: open,
    closedTradeCount: closed.length,
    totalTradeCount: trades.length,
    winRatePct: closed.length ? round(wins / closed.length * 100, 4) : null,
    realizedPnlBeforeFeesFundingUsd: realizedPnl,
    openPnlPricedPositionsOnlyUsd: openPnlPartial,
    openPnlMissingQuoteCount: missingOpen,
    totalPnlBeforeFeesFundingUsd: totalPnl,
    feesIncluded: false,
    fundingIncluded: false,
    startingBalanceUsd: null,
    sourceUrl: 'https://docs.kalshi.com/margin-rest/market/get-markets',
    note: 'This is the local one-contract paper ledger, not a Kalshi Demo account balance or an executed trade. Open-P&L is partial if a market lacks an executable quote.',
  };
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function stateFromFile(file) {
  const state = readJson(file);
  return state?.version === 1 && Array.isArray(state.positions) && Array.isArray(state.trades) ? state : null;
}
function readBestState(runtimePath, durablePath) {
  const runtime = stateFromFile(runtimePath);
  const durable = stateFromFile(durablePath);
  if (!runtime) return durable || emptyState();
  if (!durable) return runtime;
  const a = Date.parse(runtime.updatedAt || '') || 0;
  const b = Date.parse(durable.updatedAt || '') || 0;
  return a >= b ? runtime : durable;
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}
function readMeta(root) { return readJson(path.join(root, 'data/live/meta.json')); }
function pageCopy(root, name) {
  const from = path.join(root, 'data/session-dbcae2ad', name);
  if (!fs.existsSync(from)) return;
  const dest = path.join(root, 'docs/session-dbcae2ad/data', name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(from, dest);
}

async function getJson(fetchImpl, pathName, { attempts = 3 } = {}) {
  const url = endpointUrl(pathName);
  if (!url.startsWith(`${DEMO_BASE}/`)) throw new Error('Refusing non-demo Kalshi URL');
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'zencoryx1-session-dbcae2ad-public-demo-reader/1.0' },
        signal: AbortSignal.timeout(20000),
      });
      const text = await response.text();
      if (!response.ok) {
        const error = new Error(`Kalshi Demo GET returned HTTP ${response.status} for ${new URL(url).pathname}`);
        error.status = response.status;
        throw error;
      }
      let body;
      try { body = JSON.parse(text); } catch { throw new Error(`Kalshi Demo returned non-JSON for ${new URL(url).pathname}`); }
      return body;
    } catch (error) {
      lastError = error;
      if (error.status && error.status >= 400 && error.status < 500 && error.status !== 429) break;
      if (attempt + 1 < attempts) await sleep(350 * (attempt + 1));
    }
  }
  throw lastError || new Error('Kalshi Demo public read failed');
}

function liveMapping(baseMapping, rawMarkets, observedAt) {
  const byTicker = new Map(rawMarkets.map((market) => [market.ticker, market]));
  const rows = baseMapping.markets.map((row) => {
    const market = byTicker.get(row.ticker);
    if (!market) return { ...row, currentDemoStatus: '', currentDemoStatusCode: 'unverified:not-returned', liveObservedAt: observedAt };
    const status = typeof market.status === 'string' ? market.status : '';
    return {
      ...row,
      currentDemoStatus: status,
      currentDemoStatusCode: status ? 'observed-in-demo-response' : 'unverified:status-blank',
      liveObservedAt: observedAt,
      liveSourceUrl: marketSourceUrl(row.ticker),
    };
  });
  const observedCount = rows.filter((row) => row.currentDemoStatusCode === 'observed-in-demo-response').length;
  return {
    ...baseMapping,
    generatedAt: observedAt,
    coverage: {
      ...baseMapping.coverage,
      demoAvailability: `public demo endpoint observed at ${observedAt}; ${observedCount} of ${rows.length} documented rollout tickers appeared in the response; absent rows remain unverified`,
      observedDocumentedTickerCount: observedCount,
    },
    markets: rows,
  };
}

function normalizeCorporateAction(action) {
  const ticker = typeof action?.market_ticker === 'string' ? action.market_ticker : '';
  return {
    id: typeof action?.id === 'string' ? action.id : '',
    ticker,
    type: typeof action?.type === 'string' ? action.type : '',
    status: typeof action?.status === 'string' ? action.status : '',
    updatedTs: typeof action?.updated_ts === 'string' ? action.updated_ts : '',
    executionTime: typeof action?.execution_time === 'string' ? action.execution_time : '',
    cash: action?.cash && typeof action.cash === 'object' ? action.cash : null,
    split: action?.split && typeof action.split === 'object' ? action.split : null,
    finalSettlement: action?.final_settlement && typeof action.final_settlement === 'object' ? action.final_settlement : null,
    tickerChange: action?.ticker_change && typeof action.ticker_change === 'object' ? action.ticker_change : null,
    sourceUrl: ticker ? corporateActionSourceUrl(ticker) : SOURCES.corporateActions,
  };
}

function candidateMarket(raw) {
  return {
    ticker: raw.ticker,
    assetClass: raw.asset_class,
    tickSize: raw.tick_size,
    candlesticks: [],
    sourceUrl: '',
  };
}

/** Execute one cycle; fetchImpl and file paths are injectable for offline regression tests. */
export async function runBot({
  fetchImpl = globalThis.fetch,
  nowMs = Date.now(),
  root = ROOT,
  runtimeStatePath = process.env.SESSION_DBCAE2AD_STATE || path.join(os.tmpdir(), 'session-dbcae2ad-runtime-state.json'),
  durableStatePath = path.join(root, 'data/session-dbcae2ad/state.json'),
} = {}) {
  const outDir = path.join(root, 'data/session-dbcae2ad');
  const nowSeconds = Math.floor(nowMs / 1000);
  const nowIso = new Date(nowMs).toISOString();
  const state = readBestState(runtimeStatePath, durableStatePath);
  const priorRun = readJson(path.join(outDir, 'run.json'));
  const priorCurrent = readJson(path.join(outDir, 'current.json'));
  const wasInitialized = state.initialized === true;
  const previousTradeIds = new Set(state.trades.map((trade) => trade.id));
  const previousClosedIds = new Set(state.trades.filter((trade) => trade.status === 'closed').map((trade) => trade.id));
  const currentHour = Math.floor(nowSeconds / 3600) * 3600;

  try {
    const [exchangeStatus, marketResponse] = await Promise.all([
      getJson(fetchImpl, '/margin/exchange/status'),
      getJson(fetchImpl, '/margin/markets'),
    ]);
    if (!Array.isArray(marketResponse?.markets)) throw new Error('Kalshi Demo /margin/markets response did not contain a markets array');
    const rawMarkets = marketResponse.markets;
    const marketRows = rawMarkets.map(normalizeMarket).filter((market) => market.ticker);
    const selected = selectUniverse(rawMarkets);
    const selectedByTicker = new Map(selected.selected.map((market) => [market.ticker, market]));
    const watchlist = [...selectedByTicker.values()].map((raw) => normalizeMarket(raw));

    // Refresh market candles on every successful cycle so the bot never depends on an
    // Actions cache containing a page-only candle snapshot. Calls are bounded by the
    // registered watchlist (two tickers per returned asset_class).
    const candlesByTicker = {};
    const candleErrors = [];
    const startTs = Math.max(0, nowSeconds - BOT_CONFIG.candleWindowSeconds);
    const endTs = currentHour;
    for (const watch of watchlist) {
      try {
        const query = new URLSearchParams({ start_ts: String(startTs), end_ts: String(endTs), period_interval: '60' });
        const route = `/margin/markets/${safeTicker(watch.ticker)}/candlesticks?${query}`;
        const response = await getJson(fetchImpl, route);
        const rows = Array.isArray(response?.candlesticks) ? response.candlesticks : [];
        const sourceUrl = endpointUrl(route);
        candlesByTicker[watch.ticker] = {
          candlesticks: rows,
          sourceUrl,
          returnedTicker: typeof response.ticker === 'string' ? response.ticker : watch.ticker,
          fetchedAt: nowIso,
        };
      } catch (error) {
        candleErrors.push({ ticker: watch.ticker, reason: String(error.message || error).slice(0, 200), sourceUrl: candleSourceUrl(watch.ticker, startTs, endTs) });
        candlesByTicker[watch.ticker] = {
          candlesticks: [], sourceUrl: candleSourceUrl(watch.ticker, startTs, endTs), fetchedAt: nowIso, fetchStatus: 'failed',
        };
      }
      await sleep(125);
    }
    let corporateActions = priorCurrent?.corporateActions || [];
    let corporateActionsError = null;
    let corporateActionsStatus = 'stale-from-last-good';
    try {
      const response = await getJson(fetchImpl, '/margin/corporate_actions');
      corporateActions = (Array.isArray(response?.corporate_actions) ? response.corporate_actions : []).map(normalizeCorporateAction);
      corporateActionsStatus = 'fresh';
    } catch (error) {
      corporateActionsError = String(error.message || error).slice(0, 200);
    }
    const observedActions = corporateActions.filter((action) => watchlist.some((market) => market.ticker === action.ticker));

    const decision = advancePaperState(state, {
      markets: marketRows,
      watchlist,
      candlesByTicker,
      exchangeStatus,
      corporateActions,
      corporateActionsStatus,
      nowMs,
    });
    const newClosedIds = new Set(decision.state.trades.filter((trade) => trade.status === 'closed').map((trade) => trade.id));
    const newClosed = [...newClosedIds].some((id) => !previousClosedIds.has(id));
    const newTrade = decision.state.trades.some((trade) => !previousTradeIds.has(trade.id));
    const tradeChanged = newTrade || newClosed;

    const allCandlesForLab = watchlist.map((market) => ({
      ticker: market.ticker,
      assetClass: market.assetClass,
      tickSize: market.tickSize,
      candlesticks: candlesByTicker[market.ticker]?.candlesticks || [],
      sourceUrl: candlesByTicker[market.ticker]?.sourceUrl || candleSourceUrl(market.ticker, startTs, endTs),
    }));
    const lab = buildLabReport({ marketSeries: allCandlesForLab, generatedAt: nowIso });
    const mapping = liveMapping(buildMapping({ meta: readMeta(root), generatedAt: nowIso }), rawMarkets, nowIso);
    const marketSet = marketRows.map((row) => row.ticker).sort();
    const priorMarketSet = Array.isArray(priorCurrent?.markets) ? priorCurrent.markets.map((row) => row.ticker).sort() : [];
    const marketSetChanged = marketSet.length !== priorMarketSet.length || marketSet.some((ticker, index) => ticker !== priorMarketSet[index]);
    const oldActionIds = new Set((priorCurrent?.corporateActions || []).map((action) => action.id));
    const actionChanged = corporateActions.some((action) => action.id && !oldActionIds.has(action.id));
    const corporateActionStatusChanged = priorCurrent?.corporateActionsStatus !== corporateActionsStatus
      || (priorCurrent?.corporateActionsError || null) !== corporateActionsError;
    const candleReadStatusChanged = JSON.stringify(priorCurrent?.candleErrors || []) !== JSON.stringify(candleErrors);
    const heartbeatDue = !decision.state.lastCommitAt || nowSeconds - decision.state.lastCommitAt >= BOT_CONFIG.persistHeartbeatSeconds;
    const statusChanged = priorRun?.status !== 'success';
    const decisionChanged = decision.state.decisions.some((row) => !state.decisions.some((prior) => prior.id === row.id));
    const commitReasons = [
      !wasInitialized ? 'first-success' : '',
      tradeChanged ? 'paper-trade-changed' : '',
      decisionChanged ? 'reasoning-ledger-changed' : '',
      actionChanged ? 'corporate-action-changed' : '',
      corporateActionStatusChanged ? 'corporate-action-feed-status-changed' : '',
      candleReadStatusChanged ? 'candle-feed-status-changed' : '',
      marketSetChanged ? 'market-universe-changed' : '',
      statusChanged ? 'run-status-recovered' : '',
      heartbeatDue ? 'heartbeat-due' : '',
    ].filter(Boolean);
    const commitRecommended = commitReasons.length > 0;
    if (commitRecommended) decision.state.lastCommitAt = nowSeconds;

    const summaryMarketSource = `${DEMO_BASE}/margin/markets`;
    const snapshot = {
      generatedAt: nowIso,
      environment: 'demo',
      status: 'success',
      dataSource: 'Kalshi Demo public REST; unauthenticated read-only',
      authUsed: false,
      realOrdersPlaced: 0,
      apiBase: DEMO_BASE,
      exchangeStatus,
      marketCount: marketRows.length,
      activeMarketCount: marketRows.filter((market) => market.status === 'active').length,
      selectedWatchCount: watchlist.length,
      selection: { assetClasses: selected.assetClasses, excludedRows: selected.excluded, rule: selected.rankedBy, perClassLimit: BOT_CONFIG.maxMarketsPerAssetClass },
      markets: marketRows,
      watchlist,
      candles: Object.fromEntries(Object.entries(candlesByTicker).map(([ticker, entry]) => [ticker, {
        ...entry,
        candlesticks: (entry.candlesticks || []).slice(-BOT_CONFIG.pageCandleCount),
      }])),
      corporateActions: observedActions,
      corporateActionsSourceUrl: corporateActionSourceUrl(),
      corporateActionsStatus,
      corporateActionsError,
      sourceUrls: {
        exchangeStatus: 'https://docs.kalshi.com/margin-rest/exchange/get-exchange-status',
        markets: 'https://docs.kalshi.com/margin-rest/market/get-markets',
        candles: 'https://docs.kalshi.com/margin-rest/market/get-market-candlesticks',
        corporateActions: SOURCES.corporateActions,
      },
      marketListSourceUrl: summaryMarketSource,
      candleErrors,
    };
    decision.state.updatedAt = nowIso;
    const portfolio = summarizePortfolio(decision.state);
    const ledger = {
      generatedAt: nowIso,
      mode: 'paper-forward-test; no account orders',
      sourceUrl: 'https://docs.kalshi.com/margin-rest/market/get-markets',
      tradeCount: decision.state.trades.length,
      decisionCount: decision.state.decisions.length,
      trades: decision.state.trades,
      decisions: decision.state.decisions,
    };
    const report = {
      generatedAt: nowIso,
      status: 'success',
      commitRecommended,
      commitReasons,
      marketCount: marketRows.length,
      selectedWatchCount: watchlist.length,
      candleErrors,
      paperOpenPositions: decision.state.positions.length,
      paperTradeCount: decision.state.trades.length,
      paperTradeRowsAdded: tradeChanged,
      corporateActionsObserved: observedActions.length,
      corporateActionsStatus,
      corporateActionsError,
      publicReadsOnly: true,
      sourceUrl: summaryMarketSource,
      workflowCadence: 'GitHub Actions schedule configured for every 15 minutes; schedule reliability is not guaranteed by this script.',
      message: 'No API key read, no authenticated account request, and no POST/order call was made.',
    };

    writeJson(path.join(outDir, 'current.json'), snapshot);
    writeJson(path.join(outDir, 'portfolio.json'), portfolio);
    writeJson(path.join(outDir, 'ledger.json'), ledger);
    writeJson(path.join(outDir, 'lab.json'), lab);
    writeJson(path.join(outDir, 'mapping.json'), mapping);
    writeJson(path.join(outDir, 'run.json'), report);
    writeJson(durableStatePath, decision.state);
    writeJson(runtimeStatePath, decision.state);
    for (const name of ['current.json', 'portfolio.json', 'ledger.json', 'lab.json', 'mapping.json', 'run.json']) pageCopy(root, name);
    return { state: decision.state, snapshot, portfolio, ledger, lab, mapping, run: report };
  } catch (error) {
    const message = String(error?.message || error).slice(0, 240);
    const previousStatus = priorRun?.status || 'not-run';
    const heartbeatDue = !state.lastCommitAt || nowSeconds - state.lastCommitAt >= BOT_CONFIG.persistHeartbeatSeconds;
    const commitRecommended = previousStatus !== 'error' || heartbeatDue;
    const run = {
      generatedAt: nowIso,
      status: 'error',
      commitRecommended,
      commitReasons: commitRecommended ? ['public-read-failed-or-status-transition'] : [],
      publicReadsOnly: true,
      error: message,
      retainedLastGoodSnapshotAt: priorCurrent?.generatedAt || null,
      sourceUrl: SOURCES.perps,
      message: 'No order request was made. Previously published successful market snapshot remains the last-good data.',
    };
    if (commitRecommended) state.lastCommitAt = nowSeconds;
    state.updatedAt = state.updatedAt || null;
    state.lastRunStatus = 'error';
    writeJson(path.join(outDir, 'run.json'), run);
    writeJson(durableStatePath, state);
    writeJson(runtimeStatePath, state);
    pageCopy(root, 'run.json');
    return { state, run, error: message };
  }
}

async function main() {
  const result = await runBot();
  if (result.error) {
    console.error(result.error);
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify({ status: result.run.status, marketCount: result.run.marketCount, watchlist: result.run.selectedWatchCount, paperTrades: result.run.paperTradeCount, commitRecommended: result.run.commitRecommended, verdict: result.lab.verdict }));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(String(error?.message || error).slice(0, 240));
    process.exitCode = 1;
  });
}
