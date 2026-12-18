import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  attemptOpenFill,
  bhAdjust,
  bootstrapEvents,
  chronologicalSignalSplit,
  eventClusters,
  generateCandidates,
  leaveOneEventOut,
  markToMarketDrawdown,
  openQuote,
  runScenario,
  signFlipEvents,
  verifyPinnedInputs,
} from '../scripts/session-1c3faa12/causal-replay.mjs';

const strategy = {
  id: 'synthetic-h2a',
  params: { maxSpread: 0.06, askMin: 0.80, askMax: 0.96 },
};
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

function market(ticker = 'TEST-1', overrides = {}) {
  return {
    ticker,
    event_ticker: overrides.event_ticker || 'TEST-EVENT',
    series_ticker: 'TEST',
    topic: 'crypto',
    topic_strict: true,
    title: 'Synthetic test market',
    open_ts: 0,
    close_ts: 10000,
    settlement_ts: 9000,
    result: 'yes',
    settlement_value: 1,
    period_interval: 1,
    api_url: `https://example.invalid/${ticker}`,
    candle_url: `https://example.invalid/${ticker}/candles`,
    kalshi_url: `https://example.invalid/${ticker}/event`,
    bars: [60, 120, 180, 240, 300].map((t) => ({ t, c: 0.5, v: 1, bid: 0.49, ask: 0.51 })),
    ...overrides,
  };
}

function candidate(overrides = {}) {
  const m = overrides.market || market(overrides.ticker || 'TEST-1', overrides.marketOverrides);
  return {
    market: m,
    marketView: {},
    barIndex: 0,
    interval: 1,
    signalTs: m.bars[0].t,
    hoursToClose: 1,
    signal: { side: 'no', role: 'taker', limitPrice: 0.90, reason: 'synthetic', signal: {} },
    signalInputSha256: 'a'.repeat(64),
    ...overrides,
    market: m,
  };
}

function withOpenBars(m, open = { bid_o: 0.10, ask_o: 0.14 }, index = 2) {
  m.bars[index] = { ...m.bars[index], ...open };
  return m;
}

test('pinned protocol inputs match the checked-out strategy, fees, dataset and legacy report', () => {
  assert.equal(verifyPinnedInputs(), true);
  const protocol = JSON.parse(fs.readFileSync('scripts/session-1c3faa12/protocol.json', 'utf8'));
  assert.equal(protocol.firstScoredRunCompletedAtFreeze, false);
  assert.deepEqual(protocol.intervals, [1, 60, 1440]);
  assert.equal(protocol.scenarios.length, 6);
});

test('strategy context is frozen, outcome-blind and sliced at the current bar', () => {
  const m = market();
  const contexts = [];
  const spy = {
    params: {},
    evaluate(ctx) {
      contexts.push(ctx);
      assert.equal(ctx.bars.length, ctx.barIndex + 1);
      assert.equal(ctx.bars.at(-1).t, ctx.bar.t);
      assert.equal(ctx.bars[ctx.barIndex + 1], undefined);
      assert.equal(Object.isFrozen(ctx), true);
      assert.equal(Object.isFrozen(ctx.bars), true);
      assert.equal(Object.isFrozen(ctx.market), true);
      assert.equal('result' in ctx.market, false);
      assert.equal('settlement_ts' in ctx.market, false);
      assert.equal('settlement_value' in ctx.market, false);
      assert.throws(() => { ctx.market.result = 'no'; }, TypeError);
      assert.throws(() => { ctx.bars.push({}); }, TypeError);
      return null;
    },
  };
  assert.deepEqual(generateCandidates([m], spy), []);
  assert.equal(contexts.length, m.bars.length);
});

test('signal input hash covers the exact causal context and only first signal is retained', () => {
  const m = market();
  let captured;
  let evaluations = 0;
  const spy = {
    params: { askMin: 0.8 },
    evaluate(ctx) {
      evaluations++;
      if (ctx.barIndex === 0) return null;
      if (ctx.barIndex === 1) {
        captured = ctx;
        return { side: 'yes', role: 'taker', limitPrice: 0.9, reason: 'first' };
      }
      throw new Error('a later signal replaced the first qualifying signal');
    },
  };
  const rows = generateCandidates([m], spy);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].barIndex, 1);
  assert.equal(evaluations, 2);
  assert.equal(rows[0].signal.reason, 'first');
  const expected = hash(JSON.stringify({
    market: captured.market,
    bars: captured.bars,
    barIndex: captured.barIndex,
    hoursToClose: captured.hoursToClose,
    params: captured.params,
    contracts: captured.contracts,
  }));
  assert.equal(rows[0].signalInputSha256, expected);
});

test('open quote reader never substitutes close and computes economic NO from YES bid', () => {
  assert.deepEqual(openQuote({ bid: 0.86, ask: 0.90 }), { ok: false, reason: 'open_quote_unavailable' });
  const quote = openQuote({ bid_o: 0.10, ask_o: 0.14, bid: 0.80, ask: 0.95 });
  assert.equal(quote.ok, true);
  assert.equal(quote.noAsk, 0.90);
  assert.equal(quote.noBid, 0.86);
  assert.equal(quote.spread, 0.04);
  assert.equal(openQuote({ bid_o: 0, ask_o: 0.14 }).reason, 'open_quote_invalid');
});

test('base fill waits one full candle, uses i+2 open and maps NO to complementary V2 ask', () => {
  const m = withOpenBars(market());
  // Outcome getters prove execution does not read recorded settlement fields.
  Object.defineProperty(m, 'result', { get() { throw new Error('outcome read during execution'); } });
  Object.defineProperty(m, 'settlement_ts', { get() { throw new Error('settlement read during execution'); } });
  const fill = attemptOpenFill(candidate({ market: m }), { id: 'base', offset: 2, slippage: 0, feeMultiplier: 1 }, strategy);
  assert.equal(fill.filled, true);
  assert.equal(fill.execTs, 120);
  assert.equal(fill.execBarEndTs, 180);
  assert.equal(fill.execPrice, 0.90);
  assert.equal(fill.entryBid, 0.86);
  assert.equal(fill.mockPayload.side, 'ask');
  assert.equal(fill.mockPayload.price, '0.1000');
  assert.equal(fill.mockPayload.count, '1.00');
  assert.equal(fill.mockPayload.time_in_force, 'fill_or_kill');
});

test('YES mock payload uses bid and the economic YES price', () => {
  const m = withOpenBars(market(), { bid_o: 0.86, ask_o: 0.90 });
  const c = candidate({ market: m });
  c.signal.side = 'yes';
  const fill = attemptOpenFill(c, { id: 'base', offset: 2, slippage: 0, feeMultiplier: 1 }, strategy);
  assert.equal(fill.filled, true);
  assert.equal(fill.execPrice, 0.90);
  assert.equal(fill.mockPayload.side, 'bid');
  assert.equal(fill.mockPayload.price, '0.9000');
});

test('execution fails closed on short delay, missing skipped bars, close, wide spread and missing opens', () => {
  const base = { id: 'base', offset: 2, slippage: 0, feeMultiplier: 1 };
  assert.equal(attemptOpenFill(candidate(), { ...base, offset: 1 }, strategy).reason, 'insufficient_full_candle_delay');
  assert.equal(attemptOpenFill(candidate(), base, strategy).reason, 'open_quote_unavailable');

  const missingSkipped = withOpenBars(market());
  missingSkipped.bars[1].t = 60;
  assert.equal(attemptOpenFill(candidate({ market: missingSkipped }), base, strategy).reason, 'incomplete_skipped_candle');

  const closed = withOpenBars(market(), undefined, 2);
  closed.close_ts = 120;
  assert.equal(attemptOpenFill(candidate({ market: closed }), base, strategy).reason, 'market_closed_at_execution');

  const wide = withOpenBars(market(), { bid_o: 0.10, ask_o: 0.20 });
  assert.equal(attemptOpenFill(candidate({ market: wide }), base, strategy).reason, 'execution_spread_wide');

  const pastEnd = withOpenBars(market());
  pastEnd.bars = pastEnd.bars.slice(0, 3);
  assert.equal(attemptOpenFill(candidate({ market: pastEnd }), { ...base, offset: 3 }, strategy).reason, 'delay_past_end');

  const slipped = withOpenBars(market(), { bid_o: 0.04, ask_o: 0.08 }); // NO ask 0.96
  assert.equal(attemptOpenFill(candidate({ market: slipped }), { ...base, slippage: 0.02 }, strategy).reason, 'stress_price_out_of_range');
});

test('extra-delay stress uses i+3 open after two full skipped candles', () => {
  const m = withOpenBars(market(), { bid_o: 0.10, ask_o: 0.14 }, 3);
  const fill = attemptOpenFill(candidate({ market: m }), { id: 'extra_delay', offset: 3, slippage: 0, feeMultiplier: 1 }, strategy);
  assert.equal(fill.filled, true);
  assert.equal(fill.execTs, 180);
  assert.equal(fill.execBarEndTs, 240);
});

test('unfilled signal does not consume event cap; later market can fill and next is capped', () => {
  const first = candidate({ ticker: 'A', market: market('A') });
  Object.defineProperty(first.market, 'result', { get() { throw new Error('unfilled outcome read'); } });
  const second = candidate({ ticker: 'B', market: withOpenBars(market('B')) });
  second.signal.side = 'yes';
  second.market.bars[2] = { ...second.market.bars[2], bid_o: 0.86, ask_o: 0.90 };
  const third = candidate({ ticker: 'C', market: withOpenBars(market('C')) });
  Object.defineProperty(third.market, 'result', { get() { throw new Error('capped outcome read'); } });
  const run = runScenario([third, first, second], strategy, { id: 'base', offset: 2, slippage: 0, feeMultiplier: 1 });
  assert.deepEqual(run.ledger.map((row) => row.ticker), ['A', 'B', 'C']);
  assert.deepEqual(run.ledger.map((row) => row.status), ['unfilled', 'simulated_filled', 'cap_skipped']);
  assert.equal(run.unfilled, 1);
  assert.equal(run.capSkipped, 1);
  assert.equal(run.trades.length, 1);
  assert.equal(run.trades[0].ticker, 'B');
  assert.equal(run.trades[0].netPnl, 0.09);
});

test('invalid post-fill settlement timeline fails closed instead of scoring', () => {
  const m = withOpenBars(market());
  m.bars[2] = { ...m.bars[2], bid_o: 0.86, ask_o: 0.90 };
  m.settlement_ts = 120;
  const c = candidate({ market: m });
  c.signal.side = 'yes';
  assert.throws(() => runScenario([c], strategy, { id: 'base', offset: 2, slippage: 0, feeMultiplier: 1 }), /Invalid settlement timeline/);
});

test('mark-to-market drawdown includes entry spread/fee, missing-mark sensitivity and final cash reconciliation', () => {
  const trade = {
    id: 'trade-1', ticker: 'TEST-1', side: 'yes', contracts: 1,
    entryTs: 120, exitTs: 300, cost: 0.90, entryFee: 0.01,
    entryLiquidationBid: 0.86, payout: 1, netPnl: 0.09,
  };
  const m = market('TEST-1', {
    bars: [
      { t: 60, bid: 0.86, ask: 0.90 },
      { t: 180, bid: 0.80, ask: 0.90 },
      { t: 240, bid: 0, ask: 0.90 },
      { t: 300, bid: 0.99, ask: 1 },
    ],
  });
  const result = markToMarketDrawdown([trade], [m], 10000);
  assert.equal(result.finalEquity, 10000.09);
  assert.equal(result.maxDrawdown, 0.91);
  assert.equal(result.maxDrawdownObservedOnly, 0.11);
  assert.equal(result.validMarks, 1);
  assert.equal(result.missingMarks, 1);
  assert.equal(result.peakOpenPositions, 1);
  const entry = result.curve.find((row) => row.ts === 120);
  assert.equal(entry.equity, 9999.95);
});

test('event clustering, signal-time split and complete leave-one-out are deterministic', () => {
  const trades = [
    { event_ticker: 'E1', topic: 'gas', interval: 60, netPnl: 3, grossPnl: 4, cost: 1, signalTs: 30, exitTs: 100 },
    { event_ticker: 'E2', topic: 'gas', interval: 60, netPnl: -1, grossPnl: 0, cost: 1, signalTs: 10, exitTs: 300 },
    { event_ticker: 'E3', topic: 'crypto', interval: 60, netPnl: 2, grossPnl: 3, cost: 1, signalTs: 20, exitTs: 200 },
  ];
  const clusters = eventClusters(trades);
  assert.deepEqual(clusters.map((row) => row.event_ticker), ['E2', 'E3', 'E1']);
  const split = chronologicalSignalSplit(clusters, 0.6);
  assert.equal(split.earlier.events, 1);
  assert.equal(split.earlier.netPnl, -1);
  assert.equal(split.later.events, 2);
  assert.equal(split.later.netPnl, 5);
  const loeo = leaveOneEventOut(clusters);
  assert.equal(loeo.rows.length, 3);
  assert.equal(loeo.totalNetPnl, 4);
  assert.equal(loeo.minRemainingNetPnl, 1);
  assert.equal(loeo.allPositive, true);
});

test('bootstrap and sign flip are repeatable; BH adjustment is monotone', () => {
  const clusters = [{ netPnl: 1 }, { netPnl: -2 }, { netPnl: 4 }, { netPnl: 3 }];
  const a = bootstrapEvents(clusters, { iterations: 2000, seed: 20261218 });
  const b = bootstrapEvents(clusters, { iterations: 2000, seed: 20261218 });
  assert.deepEqual(a, b);
  assert.equal(a.iterations, 2000);
  const p1 = signFlipEvents(clusters, { iterations: 2000, seed: 20261219 });
  const p2 = signFlipEvents(clusters, { iterations: 2000, seed: 20261219 });
  assert.deepEqual(p1, p2);
  assert.equal(p1.iterations, 2000);
  const adjusted = bhAdjust([0.01, 0.04, 0.03]);
  assert.deepEqual(adjusted, [0.03, 0.04, 0.04]);
  assert.deepEqual(bhAdjust([null, 0.01]), [null, 0.01]);
});
