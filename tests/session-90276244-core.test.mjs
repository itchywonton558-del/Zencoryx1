import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { STRATEGIES } from '../scripts/strategy-lab/strategies.mjs';
import { scopeTopic as canonicalScope } from '../scripts/research/collect.mjs';
import {
  PREREGISTRATION_SHA256, clientIdFor, conservativeFee, evaluateFreshMarket, fixedPointOnGrid,
  freshBookQuote, inspectConfirmedHourly, prepareUniverse, publicOrder, publicPaper,
  reconcileFillTotals, resolutionPnl, scopeTopic,
} from '../scripts/session-90276244/core.mjs';

const NOW = Date.parse('2026-12-15T19:05:00Z');
const END = Math.floor(NOW / 1000) - 300;
const PREV = END - 3600;
const candle = (t, c, bid, ask, v = 5) => ({ end_period_ts: t, volume_fp: String(v), price: { close_dollars: c?.toFixed(4) }, yes_bid: { close_dollars: bid?.toFixed(4) }, yes_ask: { close_dollars: ask?.toFixed(4) } });
const candles = (from = 0.59, to = 0.25, bid = 0.24, ask = 0.26, v = 5) => ({ candlesticks: [candle(PREV, from, from - 0.01, from + 0.01, 8), candle(END, to, bid, ask, v)] });
const meta = (over = {}) => ({ ticker: 'KXAAAGASW-26DEC21-3.3200', event_ticker: 'KXAAAGASW-26DEC21', series_ticker: 'KXAAAGASW', title: 'Will average gas prices be above $3.3200?', close_time: '2026-12-21T04:59:00Z', ...over });
const market = (over = {}) => ({ ...meta(), status: 'active', market_type: 'binary', exchange_index: 0, yes_bid_dollars: '0.2100', yes_ask_dollars: '0.2400', price_ranges: [{ start: '0.0000', end: '1.0000', step: '0.0100' }], ...over });
const book = (yesBid = 0.21, noBid = 0.76, yesDepth = 10, noDepth = 12) => ({ orderbook_fp: { yes_dollars: [[yesBid.toFixed(4), yesDepth.toFixed(2)]], no_dollars: [[noBid.toFixed(4), noDepth.toFixed(2)]] } });

test('pre-registration canonical JSON hash is immutable and predates enablement', () => {
  const raw = fs.readFileSync(new URL('../data/session-90276244/preregistration.json', import.meta.url));
  assert.equal(crypto.createHash('sha256').update(raw).digest('hex'), PREREGISTRATION_SHA256);
  const doc = JSON.parse(raw);
  assert.equal(doc.real_demo_execution_pilot.max_attempts_per_utc_day, 2);
  assert.equal(doc.evaluation_plan.minimum_independent_event_clusters, 200);
});

test('strict topic helper matches canonical scope decisions and excludes lookalikes', () => {
  const rows = [
    { ticker: 'KXWTIMAX-26DEC31-T180', title: 'How high will WTI oil get?' },
    { ticker: 'KXAAAGASW-26DEC21-3.3200', title: 'Will average gas prices be above $3.32?' },
    { series_ticker: 'KXCITRINI', title: 'Will the Citrini scenario happen?' },
    { series_ticker: 'KXNATGAS', title: 'Natural gas price' },
    { series_ticker: 'KXRT', title: 'Rotten Tomatoes score' },
    { series_ticker: 'KXPGATOUR', title: 'PGA golf winner' },
  ];
  for (const row of rows) assert.equal(scopeTopic(row), canonicalScope(row));
  assert.equal(scopeTopic(rows[0]), null);
  assert.equal(scopeTopic(rows[1]), 'gas');
  assert.equal(scopeTopic(rows[2]), null);
});

test('confirmed H1a candidate uses exact canonical rule and V2 order', () => {
  const result = evaluateFreshMarket(meta(), market(), book(), candles(), NOW, NOW);
  assert.equal(result.error, undefined);
  assert.equal(result.side, 'yes');
  assert.equal(result.ask, 0.24);
  assert.equal(result.fee, 0.02);
  assert.equal(result.evaluation.netEdge, 0.109);
  assert.deepEqual(result.order, {
    ticker: meta().ticker, side: 'bid', count: '1.00', price: '0.2400',
    time_in_force: 'immediate_or_cancel', self_trade_prevention_type: 'taker_at_cross',
    client_order_id: clientIdFor(result.signalKey), exchange_index: 0,
  });
  assert.deepEqual(result.paper.map((p) => p.arm).sort(), ['h1a_filtered_fade', 'unfiltered_fade', 'unfiltered_momentum']);
});

test('exact ten-cent move is inclusive; zero volume and stale/unfinished bars fail closed', () => {
  const exact = candles(0.50, 0.40, 0.36, 0.38);
  assert.equal(inspectConfirmedHourly(meta(), exact, NOW).rawSwing.delta, -0.1);
  const passed = evaluateFreshMarket(meta(), market({ yes_bid_dollars: '0.3700', yes_ask_dollars: '0.3800' }), book(0.37, 0.62), exact, NOW, NOW);
  assert.equal(passed.error, undefined);
  assert.equal(inspectConfirmedHourly(meta(), candles(0.59, 0.25, 0.24, 0.26, 0), NOW).reason, 'signal_bar_not_traded');
  assert.equal(inspectConfirmedHourly(meta(), candles(), NOW + 21 * 60_000).reason, 'no_fresh_confirmed_bar');
  const unfinished = { candlesticks: [candle(PREV, 0.59, 0.58, 0.60), candle(END + 3600, 0.25, 0.24, 0.26)] };
  assert.equal(inspectConfirmedHourly(meta(), unfinished, NOW).reason, 'no_fresh_confirmed_bar');
});

test('fresh NO order is reciprocal single-book ASK with valid YES grid price', () => {
  const m = market({ yes_bid_dollars: '0.5500', yes_ask_dollars: '0.5700' });
  const result = evaluateFreshMarket(meta(), m, book(0.55, 0.43), candles(0.25, 0.59, 0.58, 0.60), NOW, NOW);
  assert.equal(result.error, undefined);
  assert.equal(result.side, 'no');
  assert.equal(result.ask, 0.45);
  assert.equal(result.order.side, 'ask');
  assert.equal(result.order.price, '0.5500');
  assert.ok(Math.abs((1 - Number(result.order.price)) - result.ask) < 1e-12);
});

test('conservative fee reserve ignores KXBTCY published exemption', () => {
  const btcMeta = meta({ ticker: 'KXBTCY-27JAN0100-B37500', event_ticker: 'KXBTCY-27JAN0100', series_ticker: 'KXBTCY', title: 'Bitcoin price range' });
  const result = evaluateFreshMarket(btcMeta, market({ ...btcMeta, status: 'active', market_type: 'binary' }), book(), candles(), NOW, NOW);
  assert.equal(result.error, undefined);
  assert.equal(result.fee, conservativeFee(result.ask));
  assert.ok(result.fee > 0);
  assert.equal(result.evaluation.netEdge, Math.round((result.evaluation.modelProbYes - result.ask - result.fee) * 1e4) / 1e4);
});

test('spread, depth, freshness and market/book mismatch cannot be bypassed', () => {
  assert.equal(evaluateFreshMarket(meta(), market({ yes_bid_dollars: '0.1800', yes_ask_dollars: '0.2500' }), book(0.18, 0.75), candles(), NOW, NOW).error, 'fresh_h1a_gate_failed');
  assert.equal(evaluateFreshMarket(meta(), market(), book(0.21, 0.76, 10, 0.5), candles(), NOW, NOW).error, 'insufficient_top_depth');
  assert.equal(evaluateFreshMarket(meta(), market(), book(), candles(), NOW, NOW - 10_001).error, 'stale_execution_observation');
  assert.equal(evaluateFreshMarket(meta(), market({ yes_ask_dollars: '0.2500' }), book(), candles(), NOW, NOW).error, 'market_book_disagree');
  const wide = evaluateFreshMarket(meta(), market({ yes_bid_dollars: '0.1800', yes_ask_dollars: '0.2500' }), book(0.18, 0.75), candles(), NOW, NOW);
  assert.deepEqual(wide.paper.map((p) => p.arm).sort(), ['unfiltered_fade', 'unfiltered_momentum']);
});

test('dynamic fixed-point grids accept sub-cent only when declared and reject missing/off-grid', () => {
  assert.equal(fixedPointOnGrid('0.2450', [{ start: '0.00', end: '1.00', step: '0.0100' }]), false);
  assert.equal(fixedPointOnGrid('0.2450', [{ start: '0.00', end: '0.10', step: '0.0010' }, { start: '0.10', end: '1.00', step: '0.0010' }]), true);
  assert.equal(fixedPointOnGrid(null, [{ start: '0', end: '1', step: '0.01' }]), false);
  assert.equal(fixedPointOnGrid('0.25', []), false);
  const subcentMarket = market({ yes_bid_dollars: '0.2350', yes_ask_dollars: '0.2450' });
  assert.equal(evaluateFreshMarket(meta(), subcentMarket, book(0.235, 0.755), candles(), NOW, NOW).error, 'missing_or_off_grid_price');
  const fine = { ...subcentMarket, price_ranges: [{ start: '0', end: '1', step: '0.001' }] };
  assert.equal(evaluateFreshMarket(meta(), fine, book(0.235, 0.755), candles(), NOW, NOW).error, undefined);
});

test('randomized valid fixtures match canonical H1a edge and side decisions', () => {
  const canonical = STRATEGIES.find((s) => s.id === 'H1a-reversion-spread-taker');
  let seed = 90276244;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32);
  for (let i = 0; i < 150; i++) {
    const from = Math.round((0.12 + rand() * 0.76) * 100) / 100;
    const delta = (rand() > 0.5 ? 1 : -1) * (0.10 + Math.floor(rand() * 25) / 100);
    const to = Math.round((from + delta) * 100) / 100;
    if (to <= 0.03 || to >= 0.97) continue;
    const bid = Math.max(0.01, Math.round((to - 0.01) * 100) / 100), ask = Math.min(0.99, Math.round((bid + 0.02) * 100) / 100);
    const payload = candles(from, to, bid, ask);
    const m = market({ yes_bid_dollars: bid.toFixed(4), yes_ask_dollars: ask.toFixed(4), price_ranges: [{ start: '0', end: '1', step: '0.0001' }] });
    const actual = evaluateFreshMarket(meta(), m, book(bid, Math.round((1 - ask) * 10000) / 10000), payload, NOW, NOW);
    const bars = payload.candlesticks.map((c) => ({ t: c.end_period_ts, c: Number(c.price.close_dollars), v: 5, bid: Number(c.yes_bid.close_dollars), ask: Number(c.yes_ask.close_dollars) }));
    const expected = canonical.evaluate({ bar: bars[1], bars, barIndex: 1, market: { series_ticker: 'KXAAAGASW' }, params: canonical.params, contracts: 1, hoursToClose: 120 });
    assert.equal(actual.evaluation?.netEdge ?? null, expected?.netEdge ?? null);
    assert.equal(actual.side ?? null, expected?.side ?? null);
  }
});

test('empty and unknown books never invent an executable quote', () => {
  assert.equal(freshBookQuote({ orderbook_fp: { yes_dollars: [], no_dollars: [] } }, market()).error, 'book_not_two_sided');
  assert.equal(evaluateFreshMarket(meta({ ticker: 'UNKNOWN-1-A' }), market({ ticker: 'UNKNOWN-1-A' }), { orderbook_fp: { yes_dollars: [], no_dollars: [] } }, candles(), NOW, NOW).error, 'book_not_two_sided');
});

test('actual six-decimal fill fees and fractional fills reconcile; resolution P&L uses actual side', () => {
  const row = { ticker: 'KXBTCY-27JAN0100-B42500', order_id: null };
  const remote = { order_id: 'private-order', fill_count_fp: '5.00' };
  const fills = [{ order_id: 'private-order', ticker: row.ticker, side: 'yes', count_fp: '5.00', yes_price_dollars: '0.2600', no_price_dollars: '0.7400', fee_cost: '0.067400' }];
  assert.deepEqual(reconcileFillTotals(row, remote, fills), { incomplete: false, orderId: 'private-order', matched: 1, contracts: 5, grossCost: 1.3, feeCost: 0.0674, averagePrice: 0.26 });
  const partial = reconcileFillTotals(row, { order_id: 'o', fill_count_fp: '1.00' }, [
    { order_id: 'o', ticker: row.ticker, side: 'no', count_fp: '0.40', yes_price_dollars: '0.6100', no_price_dollars: '0.3900', fee_cost: '0.0060' },
    { order_id: 'o', ticker: row.ticker, side: 'no', count_fp: '0.60', yes_price_dollars: '0.6000', no_price_dollars: '0.4000', fee_cost: '0.0096' },
  ]);
  assert.equal(partial.grossCost, 0.396);
  assert.equal(partial.feeCost, 0.0156);
  assert.deepEqual(resolutionPnl('no', 'no', 1, 0.39, 0.02), { payout: 1, realizedPnl: 0.59 });
  assert.deepEqual(resolutionPnl('no', 'yes', 1, 0.39, 0.02), { payout: 0, realizedPnl: -0.41 });
  assert.equal(resolutionPnl('no', '', 1, 0.39, 0.02), null);
});

test('complete-scan scanner is bounded, rotates without duplicates and rejects stale artifacts', () => {
  const snapshot = JSON.parse(fs.readFileSync(new URL('../docs/terminal/data/live-markets.json', import.meta.url)));
  const contracts = JSON.parse(fs.readFileSync(new URL('../docs/terminal/data/live-contracts.json', import.meta.url)));
  const now = Date.parse(snapshot.meta.generated_at) + 1000;
  const a = prepareUniverse(snapshot, contracts, now, 0), b = prepareUniverse(snapshot, contracts, now, a.nextCursor);
  const eventTickers = new Set((snapshot.events || []).map((event) => event.event_ticker));
  const eligibleLeaderEvents = new Set([
    ...(snapshot.markets || []),
    ...Object.values(contracts.contracts || {}).flat(),
  ].filter((row) => row?.ticker && row.status === 'active' && row.market_type === 'binary' &&
    eventTickers.has(row.event_ticker) && scopeTopic(row)).map((row) => row.event_ticker));
  assert.equal(a.leaders, eligibleLeaderEvents.size);
  assert.ok(a.leaders > 0 && a.leaders <= snapshot.events.length);
  assert.equal(new Set(a.markets.slice(0, a.leaders).map((m) => m.event_ticker)).size, a.leaders);
  assert.ok(a.universe > 500 && a.markets.length <= 60);
  assert.equal(new Set(a.markets.map((m) => m.ticker)).size, a.markets.length);
  assert.ok(a.markets.every((m) => scopeTopic(m)));
  const firstRotatingBatch = a.markets.slice(a.leaders);
  const secondRotatingBatch = b.markets.slice(b.leaders);
  assert.ok(secondRotatingBatch.every((m) => !firstRotatingBatch.some((x) => x.ticker === m.ticker)));
  assert.throws(() => prepareUniverse(snapshot, contracts, now + 11 * 60_000, 0), /stale/);
});

test('public projections cannot leak raw exchange or subaccount identifiers', () => {
  const order = publicOrder({ id: 7, ticker: 'KXAAAGASW-26DEC21-3.3200', event_ticker: 'KXAAAGASW-26DEC21', topic: 'gas', side: 'yes', status: 'executed', order_id: 'RAW_ORDER', client_order_id: 'RAW_CLIENT', request_payload: { secret: true }, response_payload: { subaccount_number: 4 }, fill_id: 'RAW_FILL' });
  const paper = publicPaper({ ticker: 'KXAAAGASW-26DEC21-3.3200', arm: 'unfiltered_fade', order_id: 'RAW_ORDER' });
  for (const value of [order, paper]) {
    const text = JSON.stringify(value);
    for (const forbidden of ['RAW_ORDER', 'RAW_CLIENT', 'RAW_FILL', 'subaccount_number', 'request_payload', 'response_payload', 'order_id', 'client_order_id', 'fill_id']) assert.ok(!text.includes(forbidden), forbidden);
  }
  assert.equal(order.ref, 'Z902-0007');
});

test('migration is fail-closed, isolated, fenced and atomically capped', () => {
  const sql = fs.readFileSync(new URL('../supabase/migrations/20261215_90276244_demo_autopilot.sql', import.meta.url), 'utf8');
  assert.match(sql, /execute_enabled boolean not null default false/);
  assert.match(sql, /pg_advisory_xact_lock\(90276244/);
  assert.match(sql, /event_ticker text not null unique/);
  assert.match(sql, /unique \(event_ticker, arm\)/);
  assert.match(sql, /status in \('submitting','reconcile_required','accepted','resting'\)/);
  assert.match(sql, /interval '20 minutes'/);
  assert.match(sql, /enable row level security/);
  assert.doesNotMatch(sql, /alter table public\.z7_/i);
});
