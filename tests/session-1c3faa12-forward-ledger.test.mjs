import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  canonicalBatchHash,
  createForwardLedger,
  processForwardBatch,
  sealForwardBatch,
  validateForwardLedger,
} from '../scripts/session-1c3faa12/forward-ledger.mjs';
import { generateCandidates } from '../scripts/session-1c3faa12/causal-replay.mjs';
import { getStrategy } from '../scripts/strategy-lab/strategies.mjs';

const BASE = Date.parse('2026-12-19T00:00:00Z') / 1000;
const STRATEGY = getStrategy('H2a-favorite-calibration-carry');
const iso = (seconds) => new Date(seconds * 1000).toISOString();
const source = (ticker) => `https://external-api.demo.kalshi.co/trade-api/v2/markets/${ticker}`;
const candleSource = (ticker, interval = 1) => `https://external-api.demo.kalshi.co/trade-api/v2/series/SYNTH/markets/${ticker}/candlesticks?period_interval=${interval}`;

function bar(t, qualifying, side = 'yes') {
  if (!qualifying) return { t, c: 0.50, v: 1, bid: 0.40, ask: 0.60 };
  return side === 'yes'
    ? { t, c: 0.88, v: 1, bid: 0.86, ask: 0.90 }
    : { t, c: 0.12, v: 1, bid: 0.10, ask: 0.14 };
}

function observation({
  ticker = 'SYNTH-YES-1', eventTicker = 'SYNTH-EVENT-1', side = 'yes', interval = 1,
  signalTs = BASE - 30, extraBars = [], orderbook = null, settlement = null,
  historyComplete = true, qualifying = true, closeTs = BASE + 3600,
} = {}) {
  const bars = [
    bar(signalTs - 90, false, side),
    bar(signalTs - 60, false, side),
    bar(signalTs, qualifying, side),
    ...extraBars,
  ].sort((a, b) => a.t - b.t);
  return {
    historyComplete,
    market: {
      ticker,
      event_ticker: eventTicker,
      series_ticker: 'SYNTH',
      topic: 'crypto',
      topic_strict: true,
      title: 'Synthetic forward fixture — not a real market',
      open_ts: bars[0].t,
      close_ts: closeTs,
      period_interval: interval,
      api_url: source(ticker),
      candle_url: candleSource(ticker, interval),
      kalshi_url: `https://kalshi.com/events/${eventTicker}`,
      result: 'no', // Deliberately wrong/enumerable: signal evaluation must strip it.
      settlement_ts: 1,
      settlement_value: 0,
      bars,
    },
    ...(orderbook ? { orderbook: { sourceUrl: `${source(ticker)}/orderbook`, ...orderbook } } : {}),
    ...(settlement ? { settlement: { sourceUrl: source(ticker), ...settlement } } : {}),
  };
}

function batch(id, collectedSeconds, observations) {
  return sealForwardBatch({ batchId: id, collectedAt: iso(collectedSeconds), observations });
}

function book(side = 'yes', overrides = {}) {
  return side === 'yes'
    ? { yesBid: 0.86, yesAsk: 0.90, yesBidDepth: 2, yesAskDepth: 1, ...overrides }
    : { yesBid: 0.10, yesAsk: 0.14, yesBidDepth: 1, yesAskDepth: 2, ...overrides };
}

function startPending(side = 'yes', ticker = `SYNTH-${side.toUpperCase()}-1`) {
  const first = observation({ ticker, eventTicker: `EVENT-${ticker}`, side });
  const ledger = processForwardBatch(createForwardLedger(), batch('batch-1', BASE, [first]));
  assert.equal(ledger.proposals.length, 1);
  assert.equal(ledger.proposals[0].timely, true);
  assert.equal(ledger.paperFills.length, 0);
  assert.equal(validateForwardLedger(ledger), true);
  return { ledger, first };
}

test('checked-in forward ledger is genuinely empty and validates', () => {
  const ledger = JSON.parse(fs.readFileSync('data/session-1c3faa12/forward-ledger.json', 'utf8'));
  assert.equal(validateForwardLedger(ledger), true);
  assert.equal(ledger.status, 'NO_POST_FREEZE_EVIDENCE');
  assert.equal(ledger.batches.length, 0);
  assert.equal(ledger.observations.length, 0);
  assert.equal(ledger.proposals.length, 0);
  assert.equal(ledger.paperFills.length, 0);
  assert.equal(ledger.settlements.length, 0);
  assert.equal(ledger.forwardGatesPassed, false);
  assert.equal(ledger.acceptedPaper, false);
  assert.equal(ledger.acceptedLive, false);
  for (const key of ['balance', 'positions', 'orders', 'fills', 'realizedPnl']) assert.equal(ledger.account[key], null);
});

for (const side of ['yes', 'no']) {
  test(`${side.toUpperCase()} sealed forward batches produce a causal paper-only round trip`, () => {
    const ticker = `SYNTH-${side.toUpperCase()}-ROUND`;
    const { ledger: initial, first } = startPending(side, ticker);
    const proposal = initial.proposals[0];
    assert.equal(proposal.side, side);
    assert.equal(proposal.intendedExecTs, BASE + 30);
    const direct = generateCandidates([first.market], STRATEGY)[0];
    assert.equal(proposal.signalInputSha256, direct.signalInputSha256);

    const secondObservation = observation({
      ticker, eventTicker: proposal.eventTicker, side,
      extraBars: [bar(BASE + 30, false, side)],
      orderbook: book(side),
    });
    const filled = processForwardBatch(initial, batch('batch-2', BASE + 30, [secondObservation]));
    assert.equal(filled.paperFills.length, 1);
    const fill = filled.paperFills[0];
    assert.equal(fill.economicPrice, 0.90);
    assert.equal(fill.yesBookPrice, side === 'yes' ? 0.90 : 0.10);
    assert.equal(fill.mockV2Payload.side, side === 'yes' ? 'bid' : 'ask');
    assert.equal(fill.mockV2Payload.price, side === 'yes' ? '0.9000' : '0.1000');
    assert.equal(fill.fee, 0.01);
    assert.equal(fill.quoteLagSeconds, 0);
    assert.equal(fill.depthVerifiedFromPublicSnapshot, true);
    assert.equal(fill.exchangeFillVerified, false);
    assert.equal(filled.summary.openPaperPositions, 1);
    assert.equal(validateForwardLedger(filled), true);

    const settlementObservation = observation({
      ticker, eventTicker: proposal.eventTicker, side,
      extraBars: [bar(BASE + 30, false, side), bar(BASE + 60, false, side)],
      settlement: { result: side, settlementTs: BASE + 60 },
    });
    const settled = processForwardBatch(filled, batch('batch-3', BASE + 60, [settlementObservation]));
    assert.equal(settled.settlements.length, 1);
    assert.equal(settled.settlements[0].netPnl, 0.09);
    assert.equal(settled.settlements[0].accountFillVerified, false);
    assert.equal(settled.summary.closedEvents, 1);
    assert.equal(settled.summary.openPaperPositions, 0);
    assert.equal(settled.summary.byInterval[1].accepted, false);
    assert.equal(settled.forwardGatesPassed, false);
    assert.equal(validateForwardLedger(settled), true);
  });
}

test('stale first signal is recorded with a reason and never filled', () => {
  const first = observation({ ticker: 'SYNTH-STALE' });
  const ledger = processForwardBatch(createForwardLedger(), batch('stale-1', BASE + 31, [first]));
  assert.equal(ledger.proposals.length, 1);
  assert.equal(ledger.proposals[0].timely, false);
  assert.equal(ledger.executions[0].reasonCode, 'stale_signal_or_invalid_execution_window');
  assert.equal(ledger.paperFills.length, 0);
  assert.equal(ledger.integrityFlags.length, 0);
  assert.equal(validateForwardLedger(ledger), true);
});

test('first execution book with insufficient depth fails closed', () => {
  const { ledger, first } = startPending();
  const next = observation({ ticker: first.market.ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 30, false)], orderbook: book('yes', { yesAskDepth: 0 }) });
  const result = processForwardBatch(ledger, batch('depth-2', BASE + 30, [next]));
  assert.equal(result.executions.at(-1).reasonCode, 'insufficient_depth');
  assert.equal(result.paperFills.length, 0);
  assert.equal(result.summary.openPaperPositions, 0);
  assert.equal(validateForwardLedger(result), true);
});

test('execution observation after 120 seconds expires unfilled', () => {
  const { ledger, first } = startPending();
  const next = observation({ ticker: first.market.ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 151, false)], orderbook: book() });
  const result = processForwardBatch(ledger, batch('late-2', BASE + 151, [next]));
  assert.equal(result.executions.at(-1).reasonCode, 'execution_quote_window_missed');
  assert.equal(result.paperFills.length, 0);
  assert.equal(validateForwardLedger(result), true);
});

test('same-event proposals fill in signal/ticker order and cap the other leg', () => {
  const a = observation({ ticker: 'SYNTH-A', eventTicker: 'SHARED-EVENT' });
  const b = observation({ ticker: 'SYNTH-B', eventTicker: 'SHARED-EVENT' });
  const initial = processForwardBatch(createForwardLedger(), batch('cap-1', BASE, [b, a]));
  assert.equal(initial.proposals.length, 2);
  const nextA = observation({ ticker: 'SYNTH-A', eventTicker: 'SHARED-EVENT', extraBars: [bar(BASE + 30, false)], orderbook: book() });
  const nextB = observation({ ticker: 'SYNTH-B', eventTicker: 'SHARED-EVENT', extraBars: [bar(BASE + 30, false)], orderbook: book() });
  const result = processForwardBatch(initial, batch('cap-2', BASE + 30, [nextB, nextA]));
  assert.equal(result.paperFills.length, 1);
  assert.equal(result.paperFills[0].ticker, 'SYNTH-A');
  assert.equal(result.executions.find((row) => row.ticker === 'SYNTH-B').reasonCode, 'event_cap_already_filled');
  assert.equal(validateForwardLedger(result), true);
});

test('event cap is interval-scoped like the historical cohorts', () => {
  const minute = observation({ ticker: 'SYNTH-MIN', eventTicker: 'SHARED-CROSS-INTERVAL', interval: 1 });
  const first = processForwardBatch(createForwardLedger(), batch('interval-1', BASE, [minute]));
  const minuteBook = observation({ ticker: 'SYNTH-MIN', eventTicker: 'SHARED-CROSS-INTERVAL', interval: 1, extraBars: [bar(BASE + 30, false)], orderbook: book() });
  const filled = processForwardBatch(first, batch('interval-2', BASE + 30, [minuteBook]));
  assert.equal(filled.paperFills.length, 1);
  const hourly = observation({ ticker: 'SYNTH-HOUR', eventTicker: 'SHARED-CROSS-INTERVAL', interval: 60, signalTs: BASE, closeTs: BASE + 7200 });
  const result = processForwardBatch(filled, batch('interval-3', BASE + 60, [hourly]));
  const proposal = result.proposals.find((row) => row.ticker === 'SYNTH-HOUR');
  assert.equal(proposal.timely, true);
  assert.equal(result.executions.some((row) => row.proposalId === proposal.proposalId), false);
  assert.equal(validateForwardLedger(result), true);
});

test('revised history blocks a pending proposal instead of allowing a fill', () => {
  const { ledger, first } = startPending();
  const revised = observation({ ticker: first.market.ticker, eventTicker: first.market.event_ticker });
  revised.market.bars[0].c = 0.49; // same timestamp, changed historical input
  const result = processForwardBatch(ledger, batch('revision-2', BASE + 10, [revised]));
  assert.equal(result.integrityFlags.some((row) => row.code === 'history_revision_detected'), true);
  assert.equal(result.executions.at(-1).reasonCode, 'history_revision_detected');
  assert.equal(result.paperFills.length, 0);
  assert.equal(result.status, 'INTEGRITY_REVIEW_REQUIRED');
  assert.equal(validateForwardLedger(result), true);
});

test('late-arriving older history is flagged even when old bars are unchanged', () => {
  const first = observation({ ticker: 'SYNTH-LATE-HISTORY', qualifying: false });
  const initial = processForwardBatch(createForwardLedger(), batch('late-history-1', BASE, [first]));
  assert.equal(initial.proposals.length, 0);
  const next = observation({ ticker: 'SYNTH-LATE-HISTORY', qualifying: false });
  next.market.bars.push(bar(BASE - 60, true)); // new old bar; prior processed latest was BASE-30
  next.market.bars.sort((a, b) => a.t - b.t);
  const result = processForwardBatch(initial, batch('late-history-2', BASE + 10, [next]));
  assert.equal(result.integrityFlags.some((row) => row.code === 'late_or_revised_signal'), true);
  assert.equal(result.proposals[0].lateHistory, true);
  assert.equal(result.paperFills.length, 0);
  assert.equal(validateForwardLedger(result), true);
});

test('pre-freeze, tampered and non-demo batches are rejected', () => {
  const first = observation({ ticker: 'SYNTH-REJECT' });
  const prefreeze = batch('prefreeze', Date.parse('2026-12-18T00:00:00Z') / 1000, [first]);
  assert.throws(() => processForwardBatch(createForwardLedger(), prefreeze), /post-freeze/);
  const sealed = batch('tamper', BASE, [first]);
  sealed.observations[0].historyComplete = false;
  assert.throws(() => processForwardBatch(createForwardLedger(), sealed), /batch hash mismatch/);
  const production = observation({ ticker: 'SYNTH-PROD' });
  production.market.api_url = 'https://api.elections.kalshi.com/trade-api/v2/markets/SYNTH-PROD';
  assert.throws(() => processForwardBatch(createForwardLedger(), batch('production', BASE, [production])), /non-demo source/);
  const badHash = batch('bad-observation-hash', BASE, [first]);
  badHash.observations[0].inputSha256 = '0'.repeat(64);
  badHash.batchSha256 = canonicalBatchHash(badHash);
  assert.throws(() => processForwardBatch(createForwardLedger(), badHash), /observation hash mismatch/);
});

test('invalid settlement timeline rejects the whole batch atomically', () => {
  const ticker = 'SYNTH-ATOMIC';
  const { ledger: initial, first } = startPending('yes', ticker);
  const second = observation({ ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 30, false)], orderbook: book() });
  const filled = processForwardBatch(initial, batch('atomic-2', BASE + 30, [second]));
  const before = JSON.stringify(filled);
  const invalid = observation({ ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 30, false), bar(BASE + 60, false)], settlement: { result: 'yes', settlementTs: BASE + 20 } });
  assert.throws(() => processForwardBatch(filled, batch('atomic-3', BASE + 60, [invalid])), /batch rejected atomically/);
  assert.equal(JSON.stringify(filled), before);
});

test('conflicting later settlement is flagged without rewriting the original', () => {
  const ticker = 'SYNTH-SETTLE-REVISION';
  const { ledger: initial, first } = startPending('yes', ticker);
  const second = observation({ ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 30, false)], orderbook: book() });
  const filled = processForwardBatch(initial, batch('settle-revision-2', BASE + 30, [second]));
  const third = observation({ ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 30, false), bar(BASE + 60, false)], settlement: { result: 'yes', settlementTs: BASE + 60 } });
  const settled = processForwardBatch(filled, batch('settle-revision-3', BASE + 60, [third]));
  const fourth = observation({ ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 30, false), bar(BASE + 60, false), bar(BASE + 90, false)], settlement: { result: 'no', settlementTs: BASE + 60 } });
  const revised = processForwardBatch(settled, batch('settle-revision-4', BASE + 90, [fourth]));
  assert.equal(revised.settlements.length, 1);
  assert.equal(revised.settlements[0].result, 'yes');
  assert.equal(revised.integrityFlags.some((row) => row.code === 'settlement_revision_detected'), true);
  assert.equal(revised.status, 'INTEGRITY_REVIEW_REQUIRED');
  assert.equal(validateForwardLedger(revised), true);
});

test('missing first orderbook is terminal and cannot shop a later book', () => {
  const { ledger, first } = startPending();
  const missing = observation({ ticker: first.market.ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 30, false)] });
  const rejected = processForwardBatch(ledger, batch('missing-book-2', BASE + 30, [missing]));
  assert.equal(rejected.executions.at(-1).reasonCode, 'execution_orderbook_unavailable');
  const later = observation({ ticker: first.market.ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 30, false), bar(BASE + 40, false)], orderbook: book() });
  const result = processForwardBatch(rejected, batch('missing-book-3', BASE + 40, [later]));
  assert.equal(result.executions.length, 1);
  assert.equal(result.paperFills.length, 0);
  assert.equal(validateForwardLedger(result), true);
});

test('same-batch out-of-order event signals block every execution in that event', () => {
  const a = observation({ ticker: 'SYNTH-ORDER-A', eventTicker: 'ORDER-EVENT', signalTs: BASE });
  const b = observation({ ticker: 'SYNTH-ORDER-B', eventTicker: 'ORDER-EVENT', signalTs: BASE - 30 });
  const initial = processForwardBatch(createForwardLedger(), batch('ordering-1', BASE, [a, b]));
  const late = initial.proposals.find((row) => row.ticker === 'SYNTH-ORDER-B');
  assert.equal(late.lateOrdering, true);
  assert.equal(late.timely, false);
  assert.equal(initial.integrityFlags.some((row) => row.code === 'late_ordering_violation'), true);
  const nextA = observation({ ticker: 'SYNTH-ORDER-A', eventTicker: 'ORDER-EVENT', signalTs: BASE, extraBars: [bar(BASE + 60, false)], orderbook: book() });
  const nextB = observation({ ticker: 'SYNTH-ORDER-B', eventTicker: 'ORDER-EVENT', signalTs: BASE - 30, extraBars: [bar(BASE + 60, false)], orderbook: book() });
  const result = processForwardBatch(initial, batch('ordering-2', BASE + 60, [nextA, nextB]));
  assert.equal(result.paperFills.length, 0);
  assert.equal(result.executions.find((row) => row.ticker === 'SYNTH-ORDER-A').reasonCode, 'late_ordering_violation');
  assert.equal(validateForwardLedger(result), true);
});

test('settlement after scheduled entry but before delayed quote observation is rejected', () => {
  const ticker = 'SYNTH-DELAYED-ENTRY';
  const { ledger: initial, first } = startPending('yes', ticker);
  const delayed = observation({ ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 60, false)], orderbook: book() });
  const filled = processForwardBatch(initial, batch('delayed-entry-2', BASE + 60, [delayed]));
  assert.equal(filled.paperFills[0].scheduledEntryTs, BASE + 30);
  assert.equal(filled.paperFills[0].entryTs, BASE + 60);
  assert.equal(filled.paperFills[0].quoteLagSeconds, 30);
  const leakingSettlement = observation({ ticker, eventTicker: first.market.event_ticker, extraBars: [bar(BASE + 60, false)], settlement: { result: 'yes', settlementTs: BASE + 45 } });
  assert.throws(() => processForwardBatch(filled, batch('delayed-entry-3', BASE + 61, [leakingSettlement])), /batch rejected atomically/);
  assert.equal(validateForwardLedger(filled), true);
});

test('derived-row tampering is detected by deterministic sealed-batch replay', () => {
  const { ledger } = startPending();
  const tampered = JSON.parse(JSON.stringify(ledger));
  tampered.proposals[0].signalPrice = 0.91;
  assert.throws(() => validateForwardLedger(tampered), /deterministic sealed-batch replay/);
});

test('forward processor contains no network or credential path', () => {
  const content = fs.readFileSync('scripts/session-1c3faa12/forward-ledger.mjs', 'utf8');
  assert.doesNotMatch(content, /\bfetch\s*\(/);
  assert.doesNotMatch(content, /BEGIN [A-Z ]*PRIVATE KEY/);
  assert.doesNotMatch(content, /portfolio\/events\/orders/);
});
