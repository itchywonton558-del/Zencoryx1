#!/usr/bin/env node
/**
 * Offline post-freeze paper-forward ledger processor.
 * Input is a sealed batch of public snapshots; this module makes no network requests.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { generateCandidates, bootstrapEvents, mockV2Payload } from './causal-replay.mjs';
import { getStrategy, ROUND4 } from '../strategy-lab/strategies.mjs';
import { takerFee } from '../strategy-lab/fees.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const PROTOCOL = JSON.parse(fs.readFileSync(path.join(HERE, 'protocol.json'), 'utf8'));
const DEFAULT_OUT = path.join(ROOT, 'data/session-1c3faa12/forward-ledger.json');
const FREEZE_MS = Date.parse(PROTOCOL.frozenAt);
const PUBLIC_MARKET_KEYS = [
  'ticker', 'event_ticker', 'series_ticker', 'topic', 'topic_strict', 'title',
  'strike_type', 'floor_strike', 'cap_strike', 'open_ts', 'close_ts',
  'period_interval', 'api_url', 'candle_url', 'kalshi_url',
];
const PUBLIC_BAR_KEYS = [
  't', 'o', 'h', 'l', 'c', 'v', 'bid', 'bid_o', 'bid_l', 'bid_h',
  'ask', 'ask_o', 'ask_l', 'ask_h',
];
const round6 = (value) => Math.round((value + Number.EPSILON) * 1e6) / 1e6;
const clone = (value) => JSON.parse(JSON.stringify(value));
const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
const eventKey = (row) => `${row.interval}|${row.eventTicker ?? row.event_ticker}`;

function stable(value) {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('non-finite number in canonical input');
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
}
const digest = (value) => crypto.createHash('sha256').update(stable(value)).digest('hex');

export function canonicalObservationHash(observation) {
  const { inputSha256, _batchId, _collectedAt, ...rest } = observation;
  return digest(rest);
}

export function canonicalBatchHash(batch) {
  return digest({
    batchId: batch.batchId,
    collectedAt: batch.collectedAt,
    observations: batch.observations,
  });
}

/** Seal canonical hashes locally; sealing is not collection and proves no API origin by itself. */
export function sealForwardBatch(batch) {
  if (!batch || typeof batch.batchId !== 'string' || !batch.batchId.trim()) throw new Error('batchId required');
  if (!Number.isFinite(Date.parse(batch.collectedAt))) throw new Error('valid collectedAt required');
  if (!Array.isArray(batch.observations) || !batch.observations.length) throw new Error('observations required');
  const observations = batch.observations.map((observation) => {
    if (Object.hasOwn(observation, '_batchId') || Object.hasOwn(observation, '_collectedAt')) throw new Error('reserved ledger metadata in input');
    const cleaned = clone(observation);
    return { ...cleaned, inputSha256: canonicalObservationHash(cleaned) };
  });
  const sealed = { batchId: batch.batchId, collectedAt: batch.collectedAt, observations };
  return { ...sealed, batchSha256: canonicalBatchHash(sealed) };
}

function validSource(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      ['external-api.demo.kalshi.co', 'demo-api.kalshi.co'].includes(url.hostname) &&
      !url.username && !url.password && url.pathname.startsWith('/trade-api/v2/');
  } catch { return false; }
}

function publicMarket(market) {
  const output = {};
  for (const key of PUBLIC_MARKET_KEYS) output[key] = market[key] === undefined ? null : clone(market[key]);
  output.bars = (market.bars || []).map((bar) => {
    const row = {};
    for (const key of PUBLIC_BAR_KEYS) row[key] = bar[key] === undefined ? null : bar[key];
    return row;
  });
  return output;
}

function event(ledger, type, reasonCode, details = {}) {
  ledger.events.push({
    sequence: ledger.events.length + 1,
    type,
    reasonCode,
    mode: 'offline_public_snapshot_paper_simulation',
    ...clone(details),
  });
}

function flag(ledger, code, details = {}) {
  const row = { code, ...clone(details) };
  if (!ledger.integrityFlags.some((existing) => stable(existing) === stable(row))) ledger.integrityFlags.push(row);
  event(ledger, 'integrity_flag', code, details);
}

export function createForwardLedger() {
  const ledger = {
    version: 1,
    session: PROTOCOL.session,
    protocolFrozenAt: PROTOCOL.frozenAt,
    strategyId: PROTOCOL.strategyId,
    mode: 'offline_sealed_public_snapshots_paper_only',
    batches: [],
    observations: [],
    proposals: [],
    executions: [],
    paperFills: [],
    settlements: [],
    integrityFlags: [],
    events: [],
    marketStates: {},
    eventStates: {},
    account: {
      balance: null,
      positions: null,
      orders: null,
      fills: null,
      realizedPnl: null,
      note: 'Intentionally blank: no authenticated account read or real order occurred.',
    },
  };
  return finalizeForwardLedger(ledger);
}

function executionFor(ledger, proposalId) {
  return ledger.executions.find((row) => row.proposalId === proposalId);
}

function fillForProposal(ledger, proposalId) {
  return ledger.paperFills.find((row) => row.proposalId === proposalId);
}

function recordExecution(ledger, proposal, reasonCode, status, details = {}) {
  if (executionFor(ledger, proposal.proposalId)) throw new Error(`Duplicate execution for ${proposal.proposalId}`);
  const row = {
    proposalId: proposal.proposalId,
    ticker: proposal.ticker,
    eventTicker: proposal.eventTicker,
    interval: proposal.interval,
    status,
    reasonCode,
    observedAt: details.observedAt || null,
    sourceUrl: details.sourceUrl || proposal.sourceUrl,
    ...clone(details),
  };
  ledger.executions.push(row);
  event(ledger, status, reasonCode, { proposalId: proposal.proposalId, ticker: proposal.ticker, sourceUrl: row.sourceUrl });
  return row;
}

function addProposal(ledger, candidate, observation, batch, priorEventLatest, lateHistory = false) {
  const interval = Number(observation.market.period_interval);
  const intervalSeconds = interval * 60;
  const collectedSeconds = Date.parse(batch.collectedAt) / 1000;
  const intendedExecTs = candidate.signalTs + intervalSeconds;
  const maximumLag = Math.min(300, intervalSeconds);
  const signalLagSeconds = collectedSeconds - candidate.signalTs;
  const eventTicker = observation.market.event_ticker;
  const cohortEventKey = eventKey({ interval, eventTicker });
  const previousLatest = priorEventLatest[cohortEventKey];
  const lateOrdering = Number.isFinite(previousLatest) && candidate.signalTs < previousLatest;
  const timely = !lateHistory && !lateOrdering && signalLagSeconds >= 0 && signalLagSeconds <= maximumLag &&
    collectedSeconds < intendedExecTs && intendedExecTs < Number(observation.market.close_ts);
  const proposalId = `forward-${candidate.signalInputSha256.slice(0, 20)}`;
  if (ledger.proposals.some((row) => row.proposalId === proposalId)) throw new Error(`Duplicate proposal ${proposalId}`);
  const proposal = {
    proposalId,
    ticker: candidate.market.ticker,
    eventTicker,
    seriesTicker: candidate.market.series_ticker,
    interval,
    side: candidate.signal.side,
    signalTs: candidate.signalTs,
    signalIso: new Date(candidate.signalTs * 1000).toISOString(),
    signalInputSha256: candidate.signalInputSha256,
    signalPrice: candidate.signal.limitPrice,
    reason: candidate.signal.reason || null,
    closeTs: Number(observation.market.close_ts),
    intendedExecTs,
    intendedExecIso: new Date(intendedExecTs * 1000).toISOString(),
    collectedAt: batch.collectedAt,
    signalLagSeconds: round6(signalLagSeconds),
    maximumSignalLagSeconds: maximumLag,
    timely,
    lateOrdering,
    sourceUrl: observation.market.api_url,
    candleUrl: observation.market.candle_url,
    batchId: batch.batchId,
    inputSha256: observation.inputSha256,
    paper: true,
  };
  ledger.proposals.push(proposal);
  event(ledger, 'signal_proposal', timely ? 'causal_signal_recorded' : 'signal_recorded_but_not_executable', {
    proposalId, ticker: proposal.ticker, signalInputSha256: proposal.signalInputSha256, sourceUrl: proposal.sourceUrl,
  });
  if (lateHistory) {
    recordExecution(ledger, proposal, 'late_or_revised_signal', 'unfilled', { observedAt: batch.collectedAt });
  } else if (lateOrdering) {
    flag(ledger, 'late_ordering_violation', { proposalId, eventTicker, interval, signalTs: candidate.signalTs, previousLatest });
    recordExecution(ledger, proposal, 'late_ordering_violation', 'unfilled', { observedAt: batch.collectedAt });
  } else if (!timely) {
    recordExecution(ledger, proposal, 'stale_signal_or_invalid_execution_window', 'unfilled', { observedAt: batch.collectedAt });
  } else if (ledger.paperFills.some((fill) => eventKey(fill) === cohortEventKey)) {
    recordExecution(ledger, proposal, 'event_cap_already_filled', 'cap_skipped', { observedAt: batch.collectedAt });
  }
  return proposal;
}

function validateObservation(ledger, observation, batch) {
  const collectedMs = Date.parse(batch.collectedAt);
  if (!(collectedMs > FREEZE_MS)) throw new Error(`Pre-freeze observation rejected: ${batch.collectedAt}`);
  const market = observation?.market;
  if (!market || typeof market.ticker !== 'string' || !market.ticker) throw new Error('market ticker required');
  if (observation.inputSha256 !== canonicalObservationHash(observation)) throw new Error(`observation hash mismatch for ${market.ticker}`);
  if (!Array.isArray(market.bars) || !market.bars.length) throw new Error(`bars required for ${market.ticker}`);
  if (![1, 60, 1440].includes(Number(market.period_interval))) throw new Error(`invalid interval for ${market.ticker}`);
  if (!validSource(market.api_url) || !validSource(market.candle_url)) throw new Error(`non-demo source for ${market.ticker}`);
  const collectedSeconds = collectedMs / 1000;
  let previous = -Infinity;
  for (const bar of market.bars) {
    if (!Number.isFinite(Number(bar.t)) || Number(bar.t) <= previous) throw new Error(`invalid bar ordering for ${market.ticker}`);
    if (Number(bar.t) > collectedSeconds) throw new Error(`future-dated bar for ${market.ticker}`);
    previous = Number(bar.t);
  }
  if (observation.orderbook && !validSource(observation.orderbook.sourceUrl)) throw new Error(`non-demo orderbook source for ${market.ticker}`);
  if (observation.settlement) {
    if (!['yes', 'no'].includes(observation.settlement.result) || !Number.isFinite(Number(observation.settlement.settlementTs))) {
      throw new Error(`invalid settlement for ${market.ticker}`);
    }
    if (!validSource(observation.settlement.sourceUrl)) throw new Error(`non-demo settlement source for ${market.ticker}`);
    if (Number(observation.settlement.settlementTs) > collectedSeconds) throw new Error(`future settlement for ${market.ticker}`);
  }
  if (observation.historyComplete !== true) {
    flag(ledger, 'incomplete_history', { ticker: market.ticker, interval: Number(market.period_interval), batchId: batch.batchId });
    return false;
  }
  return true;
}

function processMarketState(ledger, observation, batch, strategy, priorEventLatest) {
  const market = observation.market;
  const ticker = market.ticker;
  const interval = Number(market.period_interval);
  const existing = ledger.marketStates[ticker];
  const hadPriorObservation = Boolean(existing);
  const priorProcessedTs = existing?.processedBarTs ?? null;
  const previous = existing || { barHashes: {}, processedBarTs: null, firstProposalId: null };
  for (const bar of market.bars) {
    const barHash = digest(bar);
    if (previous.barHashes[bar.t] && previous.barHashes[bar.t] !== barHash) {
      flag(ledger, 'history_revision_detected', { ticker, interval, barTs: bar.t, batchId: batch.batchId });
      previous.revisionBlocked = true;
    }
    previous.barHashes[bar.t] = barHash;
  }
  previous.processedBarTs = Math.max(previous.processedBarTs ?? -Infinity, ...market.bars.map((bar) => Number(bar.t)));
  ledger.marketStates[ticker] = previous;
  if (previous.revisionBlocked || previous.firstProposalId) return;

  // Outcome fields are absent from this object, not merely hidden from the strategy.
  const candidate = generateCandidates([publicMarket(market)], strategy)[0];
  if (!candidate) return;
  const lateHistory = hadPriorObservation && priorProcessedTs !== null && candidate.signalTs <= priorProcessedTs;
  const proposal = addProposal(ledger, candidate, observation, batch, priorEventLatest, lateHistory);
  if (lateHistory) {
    proposal.lateHistory = true;
    flag(ledger, 'late_or_revised_signal', { ticker, interval, proposalId: proposal.proposalId, signalTs: candidate.signalTs, priorProcessedTs, batchId: batch.batchId });
    previous.revisionBlocked = true;
  }
  previous.firstProposalId = proposal.proposalId;
}

function executeDueProposals(ledger, batch, observationsByTicker) {
  const collectedSeconds = Date.parse(batch.collectedAt) / 1000;
  let pending = ledger.proposals.filter((proposal) => proposal.timely && !executionFor(ledger, proposal.proposalId));
  for (const proposal of pending) {
    if (ledger.marketStates[proposal.ticker]?.revisionBlocked) {
      recordExecution(ledger, proposal, 'history_revision_detected', 'unfilled', { observedAt: batch.collectedAt });
    }
  }
  pending = pending.filter((proposal) => !executionFor(ledger, proposal.proposalId));
  const due = pending.filter((proposal) => {
    const observation = observationsByTicker.get(proposal.ticker);
    return observation && collectedSeconds >= proposal.intendedExecTs && collectedSeconds <= proposal.intendedExecTs + PROTOCOL.forward.maximumExecutionObservationLagSeconds;
  }).sort((a, b) => (a.signalTs - b.signalTs) || a.ticker.localeCompare(b.ticker));

  for (const proposal of due) {
    const observation = observationsByTicker.get(proposal.ticker);
    const book = observation.orderbook;
    if (ledger.integrityFlags.some((row) => row.code === 'late_ordering_violation' && eventKey(row) === eventKey(proposal))) {
      recordExecution(ledger, proposal, 'late_ordering_violation', 'unfilled', { observedAt: batch.collectedAt });
      continue;
    }
    if (!book) {
      recordExecution(ledger, proposal, 'execution_orderbook_unavailable', 'unfilled', { observedAt: batch.collectedAt, sourceUrl: observation.market.api_url });
      continue;
    }
    if (ledger.paperFills.some((fill) => eventKey(fill) === eventKey(proposal))) {
      recordExecution(ledger, proposal, 'event_cap_already_filled', 'cap_skipped', { observedAt: batch.collectedAt, sourceUrl: book.sourceUrl });
      continue;
    }
    const yesBid = Number(book.yesBid);
    const yesAsk = Number(book.yesAsk);
    const validBook = [yesBid, yesAsk].every(Number.isFinite) && yesBid > 0 && yesAsk > 0 && yesBid < 1 && yesAsk < 1 && yesAsk >= yesBid;
    if (!validBook) {
      recordExecution(ledger, proposal, 'invalid_execution_orderbook', 'unfilled', { observedAt: batch.collectedAt, sourceUrl: book.sourceUrl });
      continue;
    }
    const spread = ROUND4(yesAsk - yesBid);
    const economicPrice = proposal.side === 'yes' ? ROUND4(yesAsk) : ROUND4(1 - yesBid);
    const depth = Number(proposal.side === 'yes' ? book.yesAskDepth : book.yesBidDepth);
    let reason = null;
    if (spread > 0.06 + 1e-9) reason = 'execution_spread_wide';
    else if (!(economicPrice >= 0.80 && economicPrice <= 0.96)) reason = 'execution_price_out_of_range';
    else if (!Number.isFinite(depth) || depth < PROTOCOL.forward.requiredDepthContracts) reason = 'insufficient_depth';
    else if (!(proposal.intendedExecTs < proposal.closeTs)) reason = 'market_closed_at_execution';
    if (reason) {
      recordExecution(ledger, proposal, reason, 'unfilled', { observedAt: batch.collectedAt, sourceUrl: book.sourceUrl });
      continue;
    }
    const fee = takerFee(economicPrice, 1, { seriesTicker: proposal.seriesTicker, rounding: 'cent' });
    const fill = {
      fillId: `paper-fill-${proposal.proposalId}`,
      proposalId: proposal.proposalId,
      ticker: proposal.ticker,
      eventTicker: proposal.eventTicker,
      seriesTicker: proposal.seriesTicker,
      interval: proposal.interval,
      side: proposal.side,
      contracts: 1,
      scheduledEntryTs: proposal.intendedExecTs,
      scheduledEntryIso: new Date(proposal.intendedExecTs * 1000).toISOString(),
      entryTs: collectedSeconds,
      entryIso: new Date(collectedSeconds * 1000).toISOString(),
      observedAt: batch.collectedAt,
      quoteLagSeconds: round6(collectedSeconds - proposal.intendedExecTs),
      economicPrice,
      yesBookPrice: proposal.side === 'yes' ? economicPrice : ROUND4(1 - economicPrice),
      yesBid,
      yesAsk,
      spread,
      observedDepthContracts: depth,
      depthVerifiedFromPublicSnapshot: true,
      exchangeFillVerified: false,
      cost: economicPrice,
      fee: round6(fee),
      feeEvidenceStatus: 'modeled_not_account_reconciled',
      mockV2Payload: mockV2Payload({
        ticker: proposal.ticker,
        side: proposal.side,
        economicPrice,
        scenarioId: 'forward',
        signalInputSha256: proposal.signalInputSha256,
      }),
      sourceUrl: book.sourceUrl,
      signalSourceUrl: proposal.sourceUrl,
      inputSha256: observation.inputSha256,
      paper: true,
    };
    ledger.paperFills.push(fill);
    recordExecution(ledger, proposal, 'public_quote_paper_fill_depth_observed', 'paper_filled', {
      observedAt: batch.collectedAt, sourceUrl: book.sourceUrl, fillId: fill.fillId, economicPrice, fee: fill.fee,
    });
  }

  for (const proposal of pending) {
    if (executionFor(ledger, proposal.proposalId)) continue;
    if (collectedSeconds <= proposal.intendedExecTs + PROTOCOL.forward.maximumExecutionObservationLagSeconds) continue;
    if (ledger.paperFills.some((fill) => eventKey(fill) === eventKey(proposal))) {
      recordExecution(ledger, proposal, 'event_cap_already_filled', 'cap_skipped', { observedAt: batch.collectedAt });
    } else {
      recordExecution(ledger, proposal, 'execution_quote_window_missed', 'unfilled', { observedAt: batch.collectedAt });
    }
  }
}

function processSettlements(ledger, batch, observationsByTicker) {
  for (const observation of observationsByTicker.values()) {
    if (!observation.settlement) continue;
    const settlement = observation.settlement;
    for (const fill of ledger.paperFills.filter((row) => row.ticker === observation.market.ticker)) {
      const existing = ledger.settlements.find((row) => row.fillId === fill.fillId);
      if (existing) {
        if (existing.result !== settlement.result || existing.settlementTs !== Number(settlement.settlementTs)) {
          flag(ledger, 'settlement_revision_detected', { ticker: fill.ticker, interval: fill.interval, fillId: fill.fillId, batchId: batch.batchId });
        }
        continue;
      }
      if (Number(settlement.settlementTs) <= fill.entryTs) {
        throw new Error(`Invalid forward settlement timeline for ${fill.ticker}; batch rejected atomically`);
      }
      const payout = fill.side === settlement.result ? 1 : 0;
      const row = {
        settlementId: `paper-settlement-${fill.fillId}`,
        fillId: fill.fillId,
        proposalId: fill.proposalId,
        ticker: fill.ticker,
        eventTicker: fill.eventTicker,
        interval: fill.interval,
        result: settlement.result,
        settlementTs: Number(settlement.settlementTs),
        settlementIso: new Date(Number(settlement.settlementTs) * 1000).toISOString(),
        observedAt: batch.collectedAt,
        payout,
        cost: fill.cost,
        fee: fill.fee,
        netPnl: round6(payout - fill.cost - fill.fee),
        sourceUrl: settlement.sourceUrl,
        accountFillVerified: false,
        paper: true,
      };
      ledger.settlements.push(row);
      event(ledger, 'paper_settlement', 'recorded_result_after_paper_entry', {
        fillId: fill.fillId, ticker: fill.ticker, netPnl: row.netPnl, sourceUrl: row.sourceUrl,
      });
    }
  }
}

export function processForwardBatch(ledger, batch, strategy = getStrategy(PROTOCOL.strategyId)) {
  if (!batch || typeof batch.batchId !== 'string' || !Array.isArray(batch.observations) || !batch.observations.length) throw new Error('sealed non-empty batch required');
  if (!Number.isFinite(Date.parse(batch.collectedAt)) || Date.parse(batch.collectedAt) <= FREEZE_MS) throw new Error('post-freeze collectedAt required');
  if (batch.batchSha256 !== canonicalBatchHash(batch)) throw new Error('batch hash mismatch');
  if (ledger.batches.some((row) => row.batchId === batch.batchId)) {
    const prior = ledger.batches.find((row) => row.batchId === batch.batchId);
    if (prior.batchSha256 === batch.batchSha256 && prior.collectedAt === batch.collectedAt) return ledger;
    throw new Error(`Conflicting duplicate batch ${batch.batchId}`);
  }
  if (ledger.batches.some((row) => Date.parse(row.collectedAt) >= Date.parse(batch.collectedAt))) throw new Error('batch collection times must be strictly increasing');
  const tickers = new Set();
  for (const observation of batch.observations) {
    if (Object.hasOwn(observation, '_batchId') || Object.hasOwn(observation, '_collectedAt')) throw new Error('reserved ledger metadata in input');
    const ticker = observation.market?.ticker;
    if (!ticker || tickers.has(ticker)) throw new Error(`duplicate/missing ticker in batch: ${ticker}`);
    tickers.add(ticker);
  }

  const next = clone(ledger);
  const priorEventLatest = Object.fromEntries(Object.entries(next.eventStates).map(([key, value]) => [key, value.latestSignalTs]));
  const orderedObservations = [...batch.observations].sort((a, b) => a.market.ticker.localeCompare(b.market.ticker));
  const usableObservations = [];
  for (const observation of orderedObservations) {
    const usable = validateObservation(next, observation, batch);
    next.observations.push({ ...clone(observation), _batchId: batch.batchId, _collectedAt: batch.collectedAt });
    if (!usable) continue;
    usableObservations.push(observation);
    const proposalCount = next.proposals.length;
    processMarketState(next, observation, batch, strategy, priorEventLatest);
    if (next.proposals.length > proposalCount) {
      const proposal = next.proposals.at(-1);
      const key = eventKey(proposal);
      priorEventLatest[key] = Math.max(priorEventLatest[key] ?? -Infinity, proposal.signalTs);
    }
  }
  next.batches.push({
    batchId: batch.batchId,
    collectedAt: batch.collectedAt,
    batchSha256: batch.batchSha256,
    tickers: batch.observations.map((observation) => observation.market.ticker),
  });
  for (const proposal of next.proposals.filter((row) => row.batchId === batch.batchId)) {
    const key = eventKey(proposal);
    const state = next.eventStates[key] || { latestSignalTs: null };
    state.latestSignalTs = Math.max(state.latestSignalTs ?? -Infinity, proposal.signalTs);
    next.eventStates[key] = state;
  }
  const observationsByTicker = new Map(usableObservations.map((observation) => [observation.market.ticker, observation]));
  executeDueProposals(next, batch, observationsByTicker);
  processSettlements(next, batch, observationsByTicker);
  return finalizeForwardLedger(next);
}

export function summarizeForwardLedger(ledger) {
  const byInterval = {};
  for (const interval of PROTOCOL.intervals) {
    const proposals = ledger.proposals.filter((row) => row.interval === interval);
    const fills = ledger.paperFills.filter((row) => row.interval === interval);
    const settlements = ledger.settlements.filter((row) => row.interval === interval);
    const closedEvents = new Set(settlements.map((row) => row.eventTicker));
    const settledFillIds = new Set(settlements.map((row) => row.fillId));
    const clusters = [...closedEvents].map((eventTicker) => ({
      event_ticker: eventTicker,
      netPnl: round6(sum(settlements.filter((row) => row.eventTicker === eventTicker), 'netPnl')),
    }));
    const bootstrap = bootstrapEvents(clusters, {
      iterations: PROTOCOL.gates.bootstrapIterations,
      seed: PROTOCOL.gates.bootstrapSeed + PROTOCOL.intervals.indexOf(interval),
    });
    const netPnl = round6(sum(settlements, 'netPnl'));
    const intervalFlags = ledger.integrityFlags.filter((flagRow) => !flagRow.interval || flagRow.interval === interval);
    const accepted = closedEvents.size >= PROTOCOL.gates.forwardMinimumEventsPerInterval && netPnl > 0 &&
      bootstrap.ci95Low !== null && bootstrap.ci95Low > 0 && intervalFlags.length === 0;
    byInterval[interval] = {
      proposals: proposals.length,
      timelyProposals: proposals.filter((row) => row.timely).length,
      paperFills: fills.length,
      closedEvents: closedEvents.size,
      openPaperPositions: fills.filter((row) => !settledFillIds.has(row.fillId)).length,
      netPnl,
      bootstrapCi95Low: bootstrap.ci95Low,
      bootstrapCi95High: bootstrap.ci95High,
      integrityFlags: intervalFlags.length,
      accepted,
    };
  }
  return {
    batches: ledger.batches.length,
    observations: ledger.observations.length,
    proposals: ledger.proposals.length,
    paperFills: ledger.paperFills.length,
    closedEvents: new Set(ledger.settlements.map(eventKey)).size,
    openPaperPositions: ledger.paperFills.length - ledger.settlements.length,
    integrityFlags: ledger.integrityFlags.length,
    byInterval,
  };
}

export function finalizeForwardLedger(ledger) {
  ledger.summary = summarizeForwardLedger(ledger);
  const intervalRows = Object.values(ledger.summary.byInterval);
  ledger.status = ledger.batches.length === 0 ? 'NO_POST_FREEZE_EVIDENCE'
    : ledger.integrityFlags.length ? 'INTEGRITY_REVIEW_REQUIRED'
      : intervalRows.every((row) => row.accepted) ? 'FORWARD_GATES_PASSED' : 'INSUFFICIENT_DATA';
  ledger.forwardGatesPassed = ledger.status === 'FORWARD_GATES_PASSED';
  ledger.acceptedPaper = false; // Historical gates and integrator review are evaluated separately.
  ledger.acceptedLive = false;
  return ledger;
}

export function validateForwardLedger(ledger) {
  const expected = summarizeForwardLedger(ledger);
  if (stable(expected) !== stable(ledger.summary)) throw new Error('forward summary does not reconcile');
  let joinedObservationCount = 0;
  const batchIds = new Set();
  let priorBatchMs = -Infinity;
  for (const batch of ledger.batches) {
    if (batchIds.has(batch.batchId)) throw new Error(`duplicate stored batch ${batch.batchId}`);
    batchIds.add(batch.batchId);
    const batchMs = Date.parse(batch.collectedAt);
    if (batchMs <= FREEZE_MS) throw new Error('pre-freeze stored batch');
    if (batchMs <= priorBatchMs) throw new Error('stored batch times are not strictly increasing');
    priorBatchMs = batchMs;
    const observations = batch.tickers.map((ticker) => {
      const matches = ledger.observations.filter((row) => row._batchId === batch.batchId && row.market.ticker === ticker);
      if (matches.length !== 1) throw new Error(`observation join failed for ${batch.batchId}/${ticker}`);
      const { _batchId, _collectedAt, ...original } = matches[0];
      joinedObservationCount++;
      return original;
    });
    const reconstructed = { batchId: batch.batchId, collectedAt: batch.collectedAt, observations };
    if (batch.batchSha256 !== canonicalBatchHash(reconstructed)) throw new Error(`stored batch hash mismatch: ${batch.batchId}`);
  }
  if (joinedObservationCount !== ledger.observations.length) throw new Error('unjoined stored observation');
  for (const observation of ledger.observations) {
    if (observation.inputSha256 !== canonicalObservationHash(observation)) throw new Error('stored observation hash mismatch');
    const batch = ledger.batches.find((row) => row.batchId === observation._batchId);
    if (!batch || observation._collectedAt !== batch.collectedAt || !batch.tickers.includes(observation.market.ticker)) throw new Error('invalid observation batch join');
  }

  const proposalIds = new Set();
  const proposalTickers = new Set();
  for (const proposal of ledger.proposals) {
    if (proposalIds.has(proposal.proposalId) || proposalTickers.has(proposal.ticker)) throw new Error(`duplicate proposal ${proposal.proposalId}`);
    proposalIds.add(proposal.proposalId);
    proposalTickers.add(proposal.ticker);
    const batch = ledger.batches.find((row) => row.batchId === proposal.batchId);
    if (!batch || proposal.collectedAt !== batch.collectedAt || Date.parse(proposal.collectedAt) <= FREEZE_MS) throw new Error('invalid proposal batch/post-freeze join');
  }
  const executionIds = new Set();
  for (const execution of ledger.executions) {
    if (!proposalIds.has(execution.proposalId) || executionIds.has(execution.proposalId)) throw new Error('invalid/duplicate execution');
    executionIds.add(execution.proposalId);
  }
  const fillIds = new Set();
  const filledEvents = new Set();
  for (const fill of ledger.paperFills) {
    const proposal = ledger.proposals.find((row) => row.proposalId === fill.proposalId);
    if (!proposal || fillIds.has(fill.fillId)) throw new Error('invalid/duplicate paper fill');
    const key = eventKey(fill);
    if (filledEvents.has(key)) throw new Error(`event cap violated for ${key}`);
    filledEvents.add(key);
    fillIds.add(fill.fillId);
    if (fill.exchangeFillVerified !== false || fill.paper !== true || fill.scheduledEntryTs !== proposal.intendedExecTs) throw new Error('paper fill mislabeled');
    if (fill.entryTs !== Date.parse(fill.observedAt) / 1000 || fill.entryTs < proposal.intendedExecTs) throw new Error('paper entry is not the actual quote observation time');
    if (!(fill.quoteLagSeconds >= 0 && fill.quoteLagSeconds <= PROTOCOL.forward.maximumExecutionObservationLagSeconds)) throw new Error('stale paper fill');
    const execution = ledger.executions.find((row) => row.proposalId === fill.proposalId);
    if (!execution || execution.status !== 'paper_filled' || execution.fillId !== fill.fillId) throw new Error('paper fill execution join failed');
  }
  for (const proposal of ledger.proposals) {
    if (!proposal.timely && !executionIds.has(proposal.proposalId)) throw new Error(`stale proposal lacks terminal reason: ${proposal.proposalId}`);
  }
  const settlementFillIds = new Set();
  for (const settlement of ledger.settlements) {
    const fill = ledger.paperFills.find((row) => row.fillId === settlement.fillId);
    if (!fill || settlementFillIds.has(settlement.fillId) || settlement.settlementTs <= fill.entryTs) throw new Error('invalid settlement join');
    settlementFillIds.add(settlement.fillId);
    const expectedNet = round6(settlement.payout - fill.cost - fill.fee);
    if (settlement.netPnl !== expectedNet || settlement.accountFillVerified !== false) throw new Error('settlement net/account label mismatch');
    if (Date.parse(settlement.observedAt) < settlement.settlementTs * 1000) throw new Error('settlement observed before its timestamp');
  }
  for (const value of Object.values(ledger.account)) {
    if (value !== null && typeof value !== 'string') throw new Error('account fields must remain blank');
  }
  if (ledger.acceptedPaper !== false || ledger.acceptedLive !== false) throw new Error('forward ledger cannot grant paper/live acceptance alone');
  const finalized = finalizeForwardLedger(clone(ledger));
  if (finalized.status !== ledger.status || finalized.forwardGatesPassed !== ledger.forwardGatesPassed) throw new Error('forward status does not reconcile');

  // Rebuild every derived field from the sealed observations. This detects manual
  // edits to reason rows, event state, fills, flags, and summaries, not just hashes.
  let replayed = createForwardLedger();
  for (const batch of ledger.batches) {
    const observations = batch.tickers.map((ticker) => {
      const stored = ledger.observations.find((row) => row._batchId === batch.batchId && row.market.ticker === ticker);
      const { _batchId, _collectedAt, ...original } = stored;
      return original;
    });
    replayed = processForwardBatch(replayed, {
      batchId: batch.batchId,
      collectedAt: batch.collectedAt,
      observations,
      batchSha256: batch.batchSha256,
    });
  }
  if (stable(replayed) !== stable(ledger)) throw new Error('stored ledger differs from deterministic sealed-batch replay');
  return true;
}

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function writeJson(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`); }

function main() {
  const args = process.argv.slice(2);
  const flag = (name, fallback = null) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const out = path.resolve(ROOT, flag('out', 'data/session-1c3faa12/forward-ledger.json'));
  const input = flag('input');
  const check = args.includes('--check');
  const empty = args.includes('--empty');
  const seal = args.includes('--seal');
  if (seal) {
    if (!input) throw new Error('--seal requires --input');
    const sealed = sealForwardBatch(readJson(input));
    writeJson(out, sealed);
    console.log(JSON.stringify({ ok: true, sealed: out, batchSha256: sealed.batchSha256 }, null, 2));
    return;
  }
  if (check) {
    const ledger = readJson(out);
    validateForwardLedger(ledger);
    console.log(JSON.stringify({ ok: true, check: true, status: ledger.status, summary: ledger.summary }, null, 2));
    return;
  }
  if (empty) {
    if (fs.existsSync(out)) throw new Error(`Refusing to overwrite existing ledger: ${out}`);
    const ledger = createForwardLedger();
    writeJson(out, ledger);
    console.log(JSON.stringify({ ok: true, status: ledger.status }, null, 2));
    return;
  }
  const ledger = fs.existsSync(out) ? readJson(out) : createForwardLedger();
  validateForwardLedger(ledger);
  if (!input) {
    console.log(JSON.stringify({ ok: true, status: ledger.status, summary: ledger.summary }, null, 2));
    return;
  }
  const next = processForwardBatch(ledger, readJson(input));
  validateForwardLedger(next);
  writeJson(out, next);
  console.log(JSON.stringify({ ok: true, status: next.status, summary: next.summary }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.stack || error); process.exitCode = 1; }
}
