#!/usr/bin/env node
/**
 * Unit + end-to-end integration tests for scripts/strategy-lab/*.mjs.
 * Uses fresh ephemeral Ed25519 keys and a local loopback mock Kalshi V2 HTTP server.
 * Never makes external network calls; never uses any real/pasted API key.
 *
 * Run: node --test scripts/strategy-lab/test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { takerFee, makerFee, breakevenWinProb, seriesMultipliers } from './fees.mjs';
import { STRATEGIES, getStrategy } from './strategies.mjs';
import { runStrategyBacktest } from './backtest.mjs';
import {
  eventBootstrap, eventSignFlipTest, benjaminiHochberg,
  concentrationChecks, chronologicalSplit, calibrationAnalysis, auditLiveLedger,
} from './robustness.mjs';
import {
  assertDemoBase, loadPrivateKey, signMessage, buildAuthHeaders,
  buildV2OrderPayload, deterministicUuid, availableTakerDepth, checkRiskGuards, runTrader,
} from './demo-trader.mjs';

// 1) Official Kalshi July 7, 2026 General Trading Fees Table (all 21 rows, C=1 and C=100)
const OFFICIAL_FEE_ROWS = [
  [0.01, 0.01, 0.07], [0.05, 0.01, 0.34], [0.10, 0.01, 0.63], [0.15, 0.01, 0.90],
  [0.20, 0.02, 1.12], [0.25, 0.02, 1.32], [0.30, 0.02, 1.47], [0.35, 0.02, 1.60],
  [0.40, 0.02, 1.68], [0.45, 0.02, 1.74], [0.50, 0.02, 1.75], [0.55, 0.02, 1.74],
  [0.60, 0.02, 1.68], [0.65, 0.02, 1.60], [0.70, 0.02, 1.47], [0.75, 0.02, 1.32],
  [0.80, 0.02, 1.12], [0.85, 0.01, 0.90], [0.90, 0.01, 0.63], [0.95, 0.01, 0.34],
  [0.99, 0.01, 0.07],
];

test('fees: matches all 21 rows of Kalshi July 7, 2026 official fee table', () => {
  for (const [p, fee1, fee100] of OFFICIAL_FEE_ROWS) {
    assert.equal(takerFee(p, 1), fee1, `C=1 P=${p}`);
    assert.equal(takerFee(p, 100), fee100, `C=100 P=${p}`);
  }
});

test('fees: centicent rounding + maker multipliers + series overrides', () => {
  // 0.07 * 1 * 0.5 * 0.5 = 0.0175
  assert.equal(takerFee(0.50, 1, { rounding: 'centicent' }), 0.0175);
  // Default maker M=0
  assert.equal(makerFee(0.50, 100), 0);
  // KXAAAGASM maker M=1 -> 0.0175 * 100 * 0.25 = 0.4375 -> 0.44
  assert.equal(makerFee(0.50, 100, { seriesTicker: 'KXAAAGASM' }), 0.44);
  // KXBTCY zero-fee series
  assert.equal(takerFee(0.50, 100, { seriesTicker: 'KXBTCY' }), 0);
  assert.deepEqual(seriesMultipliers('KXBTCY'), { taker: 0, maker: 0, knownOverride: true });
  assert.ok(breakevenWinProb({ price: 0.90, contracts: 100 }) > 0.906);
});

// 2) Causal backtest + no-lookahead verification
function mkMarket(overrides = {}) {
  return {
    ticker: 'KXTEST-1', event_ticker: 'KXTEST', series_ticker: 'KXTEST',
    topic: 'crypto', topic_strict: true, title: 'Test',
    strike_type: 'greater', floor_strike: 100, cap_strike: null,
    open_ts: 1000, close_ts: 50000, settlement_ts: 51000,
    result: 'no', settlement_value: 0, volume: 500, open_interest: 100,
    period_interval: 60,
    api_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXTEST-1',
    candle_url: 'https://external-api.demo.kalshi.co/trade-api/v2/series/KXTEST/markets/KXTEST-1/candlesticks',
    kalshi_url: 'https://kalshi.com/events/KXTEST',
    bars: [],
    ...overrides,
  };
}

test('backtest: strategy never sees settlement result/settlement_ts (strict causality)', () => {
  let sawForbidden = false;
  const spy = {
    id: 'spy', group: 'hypothesis', name: 'spy', tradeType: 'test', execution: 'taker', maxPerEvent: 1, params: {},
    evaluate(ctx) {
      if ('result' in ctx.market || 'settlement_ts' in ctx.market || 'settlement_value' in ctx.market) sawForbidden = true;
      return null;
    },
  };
  const m = mkMarket({ bars: [{ t: 2000, c: 0.4, v: 5, bid: 0.39, ask: 0.41 }, { t: 5600, c: 0.55, v: 5, bid: 0.54, ask: 0.56 }] });
  runStrategyBacktest(spy, [m]);
  assert.equal(sawForbidden, false);
});

test('backtest: H1a fades tight-spread jump and rejects wide-spread ghost jump', () => {
  const h1a = getStrategy('H1a-reversion-spread-taker');
  const tight = mkMarket({
    ticker: 'KXT-1', event_ticker: 'KXT', result: 'no',
    bars: [
      { t: 2000, c: 0.40, v: 10, bid: 0.39, ask: 0.41, bid_o: 0.39, ask_o: 0.41, bid_l: 0.39, bid_h: 0.39, ask_l: 0.41, ask_h: 0.41 },
      { t: 5600, c: 0.60, v: 10, bid: 0.58, ask: 0.62, bid_o: 0.58, ask_o: 0.62, bid_l: 0.58, bid_h: 0.58, ask_l: 0.62, ask_h: 0.62 },
    ],
  });
  const wide = mkMarket({
    ticker: 'KXW-1', event_ticker: 'KXW', result: 'yes',
    bars: [
      { t: 2000, c: 0.40, v: 10, bid: 0.20, ask: 0.80, bid_o: 0.20, ask_o: 0.80, bid_l: 0.20, bid_h: 0.20, ask_l: 0.80, ask_h: 0.80 },
      { t: 5600, c: 0.60, v: 10, bid: 0.20, ask: 0.80, bid_o: 0.20, ask_o: 0.80, bid_l: 0.20, bid_h: 0.20, ask_l: 0.80, ask_h: 0.80 },
    ],
  });
  const r = runStrategyBacktest(h1a, [tight, wide], { contracts: 10 });
  assert.equal(r.tradesCount, 1);
  assert.equal(r.trades[0].ticker, 'KXT-1');
  assert.equal(r.trades[0].side, 'no');
  assert.equal(r.trades[0].entryPrice, 0.42); // 1 - 0.58 yes_bid
  assert.equal(r.trades[0].grossPnl, 5.8);    // 10 * (1 - 0.42)
  assert.equal(r.trades[0].totalFee, takerFee(0.42, 10));
});

test('backtest: per-event cap enforces max 1 trade per event_ticker', () => {
  const h2a = getStrategy('H2a-favorite-calibration-carry');
  const bars = [
    { t: 10000, c: 0.85, v: 10, bid: 0.84, ask: 0.86, bid_o: 0.84, ask_o: 0.86, bid_l: 0.84, bid_h: 0.84, ask_l: 0.86, ask_h: 0.86 },
    { t: 20000, c: 0.90, v: 10, bid: 0.89, ask: 0.91, bid_o: 0.89, ask_o: 0.91, bid_l: 0.89, bid_h: 0.89, ask_l: 0.91, ask_h: 0.91 },
  ];
  const m1 = mkMarket({ ticker: 'EV-A', event_ticker: 'EV', result: 'yes', bars });
  const m2 = mkMarket({ ticker: 'EV-B', event_ticker: 'EV', result: 'yes', bars });
  const r = runStrategyBacktest(h2a, [m1, m2], { contracts: 10 });
  assert.equal(r.tradesCount, 1);
  assert.equal(r.skippedCap, 1);
});

test('backtest: 1-bar delay uses bar[i+1] open ask and H1b maker fills only on touch', () => {
  const h1a = getStrategy('H1a-reversion-spread-taker');
  const h1b = getStrategy('H1b-reversion-maker');
  const m = mkMarket({
    result: 'no',
    bars: [
      { t: 2000, c: 0.40, h: 0.40, l: 0.40, v: 10, bid: 0.39, ask: 0.41, bid_o: 0.39, ask_o: 0.41, bid_l: 0.39, bid_h: 0.39, ask_l: 0.41, ask_h: 0.41 },
      { t: 5600, c: 0.60, h: 0.60, l: 0.60, v: 10, bid: 0.58, ask: 0.62, bid_o: 0.58, ask_o: 0.62, bid_l: 0.58, bid_h: 0.58, ask_l: 0.62, ask_h: 0.62 },
      // Bar 2: yes bid opens at 0.52 (so NO ask open = 0.48), and high touches 0.62 -> maker NO limit 0.39 (yes equiv 0.61) fills!
      { t: 9200, c: 0.53, h: 0.62, l: 0.52, v: 5, bid: 0.52, ask: 0.55, bid_o: 0.52, ask_o: 0.55, bid_l: 0.52, bid_h: 0.62, ask_l: 0.55, ask_h: 0.63 },
    ],
  });
  const d1 = runStrategyBacktest(h1a, [m], { delayBars: 1 });
  assert.equal(d1.tradesCount, 1);
  assert.equal(d1.trades[0].entryPrice, 0.48); // delayed open 1 - 0.52

  const mk = runStrategyBacktest(h1b, [m], { contracts: 10 });
  assert.equal(mk.tradesCount, 1);
  assert.equal(mk.trades[0].role, 'maker');
  assert.equal(mk.trades[0].totalFee, 0); // default M_maker = 0
});

test('backtest: H5 detects cross-strike monotonicity inversion', () => {
  const h5 = getStrategy('H5-ladder-monotonicity');
  const low = mkMarket({
    ticker: 'LAD-100', event_ticker: 'LAD', floor_strike: 100, result: 'yes',
    bars: [
      { t: 5000, c: 0.40, v: 5, bid: 0.38, ask: 0.40, bid_o: 0.38, ask_o: 0.40 },
      { t: 8600, c: 0.45, v: 5, bid: 0.44, ask: 0.46, bid_o: 0.44, ask_o: 0.46 },
    ],
  });
  const high = mkMarket({
    ticker: 'LAD-200', event_ticker: 'LAD', floor_strike: 200, result: 'no',
    // Inverted! yes_bid on K=200 is 0.55 -> no_ask = 0.45. 0.40 + 0.45 = 0.85 < 1.00!
    bars: [
      { t: 5000, c: 0.56, v: 5, bid: 0.55, ask: 0.58, bid_o: 0.55, ask_o: 0.58 },
      { t: 8600, c: 0.30, v: 5, bid: 0.28, ask: 0.32, bid_o: 0.28, ask_o: 0.32 },
    ],
  });
  const r = runStrategyBacktest(h5, [low, high], { contracts: 10 });
  assert.equal(r.tradesCount, 1);
  assert.ok(r.netPnl > 10); // cost $8.50, payout $20 (yes + no), minus tiny fees
});

// 3) Robustness stats (deterministic bootstrap, BH-FDR, sign-flip, LOEO, split, audit)
test('robustness: bootstrap deterministic, BH-FDR monotone, sign-flip detects positive drift', () => {
  const clusters = Array.from({ length: 20 }, (_, i) => ({
    event_ticker: `E${i}`, topic: i % 2 ? 'crypto' : 'gas', netPnl: 5.0, exitTs: 1000 + i * 100, trades: 1,
  }));
  const b1 = eventBootstrap(clusters, { iterations: 500, seed: 42 });
  const b2 = eventBootstrap(clusters, { iterations: 500, seed: 42 });
  assert.deepEqual(b1, b2);
  assert.equal(b1.probPositive, 1);
  const sf = eventSignFlipTest(clusters, { iterations: 1000, seed: 42 });
  assert.ok(sf.pOneSided < 0.01);
  const adj = benjaminiHochberg([0.001, 0.04, 0.5, null]);
  assert.equal(adj[0], 0.003);
  assert.equal(adj[1], 0.06);
  assert.equal(adj[2], 0.5);
  assert.equal(adj[3], null);

  const conc = concentrationChecks([{ event_ticker: 'A', topic: 'crypto', netPnl: 10, trades: 1 }, { event_ticker: 'B', topic: 'gas', netPnl: -2, trades: 1 }]);
  assert.equal(conc.loeoNet, -2);
  const sp = chronologicalSplit(clusters, 0.6);
  assert.equal(sp.is.events, 12);
  assert.equal(sp.oos.events, 8);
});

test('robustness: auditLiveLedger flags phantom mark-to-last distortion apples-to-apples', () => {
  const audit = auditLiveLedger({
    portfolio: {
      generatedAt: 1797313808,
      closedTrades: [{ id: 'c1', strategy: 's', ticker: 'T1', event_ticker: 'E1', side: 'no', contracts: 10, entryPrice: 0.17, to: 0.95, cost: 1.7, pnl: -1.7, resolution: 'yes', source_url: 'https://example.com' }],
      openPositions: [{ id: 'o1', strategy: 's', ticker: 'T2', event_ticker: 'E2', side: 'yes', contracts: 10, entryPrice: 0.08, cost: 0.8, markSide: 0.96, unrealized: 8.8, source_url: 'https://example.com' }],
    },
    markets: [{ ticker: 'T2', yes_bid: 0.07, yes_ask: 0.09, no_bid: 0.91 }],
    alerts: { alerts: [] },
    events: { topics: {} },
  });
  assert.equal(audit.summary.allMathReconciled, true);
  assert.equal(audit.summary.askVsModelGapCount, 1);
  assert.equal(audit.summary.sumUnrealizedLastMatched, 8.8);
  assert.equal(audit.summary.sumUnrealizedBid, -0.1);
  assert.equal(audit.summary.markToLastInflation, 8.9);
  assert.equal(audit.phantomMarks.length, 1);
});

// 4) Demo trader: host guard, ephemeral Ed25519 signing, V2 payload, mock E2E server
test('demo-trader: rejects production Kalshi host and accepts demo hosts', () => {
  assert.throws(() => assertDemoBase('https://external-api.kalshi.com/trade-api/v2'), /demo_host_guard/);
  assert.throws(() => assertDemoBase('https://api.elections.kalshi.com/trade-api/v2'), /demo_host_guard/);
  assert.equal(assertDemoBase('https://external-api.demo.kalshi.co/trade-api/v2/'), 'https://external-api.demo.kalshi.co/trade-api/v2');
});

test('demo-trader: ephemeral Ed25519 single-line PEM signing + query stripping + V2 payload', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const singleLine = pem.trim().split('\n').join(' ');
  const loaded = loadPrivateKey(singleLine);
  const headers = buildAuthHeaders({
    keyId: 'ephemeral-test-key',
    privateKey: loaded,
    baseUrl: 'https://external-api.demo.kalshi.co/trade-api/v2',
    method: 'GET',
    pathWithQuery: '/portfolio/positions?limit=100&count_filter=position',
    timestampMs: '1700000000000',
  });
  const ok = crypto.verify(
    null,
    Buffer.from('1700000000000GET/trade-api/v2/portfolio/positions', 'utf8'),
    publicKey,
    Buffer.from(headers['KALSHI-ACCESS-SIGNATURE'], 'base64'),
  );
  assert.equal(ok, true);

  // V2 payload: buy NO at 0.30 -> side="ask", price="0.7000"
  const p = buildV2OrderPayload({ ticker: 'KXTEST-1', outcomeSide: 'no', limitOutcomePrice: 0.30, contracts: 2, postOnly: true, clientOrderId: deterministicUuid('seed-1') });
  assert.equal(p.side, 'ask');
  assert.equal(p.price, '0.7000');
  assert.equal(p.count, '2.00');
  assert.equal(p.post_only, true);
  assert.equal(deterministicUuid('seed-1'), deterministicUuid('seed-1'));

  // Depth check: buy YES at <= 0.60 matches NO bids >= 0.40
  const depth = availableTakerDepth({ orderbook_fp: { no_dollars: [['0.35', '100'], ['0.40', '4'], ['0.42', '3']] } }, 'yes', 0.60);
  assert.equal(depth, 7);
});

test('demo-trader: taker depth fails closed unless a paper scan explicitly opts out', () => {
  const candidate = {
    ticker: 'KXTEST-1', eventTicker: 'KXTEST', seriesTicker: 'KXTEST', outcomeSide: 'yes',
    limitPrice: 0.5, contracts: 1, spread: 0.02, bookDepth: null, role: 'taker', depthRequired: true,
  };
  const state = { ordersThisRun: 0, notionalThisRun: 0, eventsUsed: new Set(), existingTickers: new Set(), demoBalanceDollars: 1500 };
  const limits = { maxContractsPerOrder: 1, maxNotionalPerRun: 5, maxOrdersPerRun: 3, maxSpread: 0.06, minPrice: 0.02, maxPrice: 0.96, minCashReserve: 100 };
  assert.equal(checkRiskGuards(candidate, state, limits).reason, 'depth_unavailable');
  assert.match(checkRiskGuards({ ...candidate, bookDepth: 0 }, state, limits).reason, /insufficient_depth/);
  assert.equal(checkRiskGuards({ ...candidate, bookDepth: 1 }, state, limits).ok, true);
  assert.equal(checkRiskGuards({ ...candidate, depthRequired: false }, state, limits).ok, true, 'paper proposal only');
});

test('demo-trader: end-to-end against local mock Kalshi V2 server (reconcile + gated V2 order)', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const receivedOrders = [];

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname.includes('/portfolio/')) {
        const ts = req.headers['kalshi-access-timestamp'];
        const sig = req.headers['kalshi-access-signature'];
        const msg = Buffer.from(`${ts}${req.method}${url.pathname}`, 'utf8');
        const verified = sig && crypto.verify(null, msg, publicKey, Buffer.from(sig, 'base64'));
        if (!verified) { res.writeHead(401); res.end(JSON.stringify({ code: 'bad_sig' })); return; }
      }
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && url.pathname === '/trade-api/v2/portfolio/balance') {
        return res.end(JSON.stringify({ balance: 150000, balance_dollars: '1500.0000', portfolio_value_dollars: '2.0000', updated_ts: 1700000000 }));
      }
      if (req.method === 'GET' && url.pathname === '/trade-api/v2/portfolio/positions') {
        return res.end(JSON.stringify({ market_positions: [] }));
      }
      if (req.method === 'GET' && url.pathname === '/trade-api/v2/portfolio/orders') {
        return res.end(JSON.stringify({ orders: [] }));
      }
      if (req.method === 'GET' && url.pathname === '/trade-api/v2/portfolio/fills') {
        return res.end(JSON.stringify({ fills: [] }));
      }
      if (req.method === 'GET' && url.pathname.endsWith('/orderbook')) {
        return res.end(JSON.stringify({ orderbook_fp: { no_dollars: [['0.14', '50']], yes_dollars: [['0.84', '50']] } }));
      }
      if (req.method === 'POST' && url.pathname === '/trade-api/v2/portfolio/events/orders') {
        const body = JSON.parse(raw);
        receivedOrders.push(body);
        res.writeHead(201);
        return res.end(JSON.stringify({ order_id: 'ord-1', client_order_id: body.client_order_id, fill_count: '1.00', remaining_count: '0.00', ts_ms: Date.now() }));
      }
      res.writeHead(404);
      res.end(JSON.stringify({ code: 'not_found' }));
    });
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/trade-api/v2`;
  const snapshot = [
    { ticker: 'EV1-A', event_ticker: 'EV1', topic: 'crypto', title: 'Test A', status: 'active', last: 0.85, yes_bid: 0.84, yes_ask: 0.86, volume: 1000, close_time: new Date(Date.now() + 24 * 3600e3).toISOString() },
    { ticker: 'EV1-B', event_ticker: 'EV1', topic: 'crypto', title: 'Test B', status: 'active', last: 0.85, yes_bid: 0.84, yes_ask: 0.86, volume: 900, close_time: new Date(Date.now() + 24 * 3600e3).toISOString() },
    { ticker: 'EV2-A', event_ticker: 'EV2', topic: 'gas', title: 'Test C wide', status: 'active', last: 0.85, yes_bid: 0.70, yes_ask: 0.90, volume: 800, close_time: new Date(Date.now() + 24 * 3600e3).toISOString() },
  ];

  try {
    // Paper mode: reconciles, proposes 1 (EV1-B capped by event, EV2-A rejected by spread), submits 0
    const paper = await runTrader({ baseUrl, mode: 'paper', keyId: 'k', privateKeyPem: pem, marketsSnapshot: snapshot });
    assert.equal(paper.authConfigured, true);
    assert.equal(paper.liveEnabled, false);
    assert.equal(paper.reconciliation.balance.balance_dollars, '1500.0000');
    assert.equal(paper.reconciliation.complete, true);
    assert.deepEqual(paper.reconciliation.reads, { balance: true, positions: true, orders: true, fills: true });
    assert.equal(paper.proposalsCount, 1);
    assert.equal(paper.submittedCount, 0);
    assert.equal(receivedOrders.length, 0);

    // live-demo WITHOUT ALLOW_DEMO_AUTO_TRADE: still blocked
    const blocked = await runTrader({ baseUrl, mode: 'live-demo', allowLiveEnv: false, keyId: 'k', privateKeyPem: pem, marketsSnapshot: snapshot });
    assert.equal(blocked.liveEnabled, false);
    assert.equal(blocked.liveGateReason, 'ALLOW_DEMO_AUTO_TRADE_not_enabled');
    assert.equal(receivedOrders.length, 0);

    // live-demo WITH ALLOW_DEMO_AUTO_TRADE: submits 1 bounded V2 order
    const live = await runTrader({ baseUrl, mode: 'live-demo', allowLiveEnv: true, keyId: 'k', privateKeyPem: pem, marketsSnapshot: snapshot });
    assert.equal(live.liveEnabled, true);
    assert.equal(live.submittedCount, 1);
    assert.equal(live.submitted[0].accepted, true);
    assert.equal(receivedOrders.length, 1);
    assert.equal(receivedOrders[0].side, 'bid');
    assert.equal(receivedOrders[0].price, '0.8600');
    assert.equal(receivedOrders[0].count, '1.00');
  } finally {
    server.close();
  }
});

test('demo-trader: incomplete reconciliation, cursors and missing depth fail closed offline', async () => {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const baseUrl = 'http://127.0.0.1:43117/trade-api/v2';
  const marketsSnapshot = [{
    ticker: 'EV1-A', event_ticker: 'EV1', series_ticker: 'EV1', topic: 'crypto', title: 'Offline fixture',
    status: 'active', last: 0.85, yes_bid: 0.84, yes_ask: 0.86, volume: 1000,
    close_time: '2026-12-19T07:00:00.000Z',
  }];

  async function scenario({ failBalance = false, failFills = false, cursorMode = 'none', missingDepth = false } = {}) {
    const calls = [];
    const posts = [];
    const fetchImpl = async (rawUrl, options = {}) => {
      const url = new URL(rawUrl);
      calls.push({ method: options.method || 'GET', path: `${url.pathname}${url.search}` });
      let status = 200;
      let body = {};
      if (url.pathname === '/trade-api/v2/portfolio/balance') {
        if (failBalance) { status = 500; body = { code: 'mock_balance_failure' }; }
        else body = { balance: 150000, balance_dollars: '1500.0000' };
      } else if (url.pathname === '/trade-api/v2/portfolio/positions') {
        if (cursorMode === 'loop') body = { market_positions: [], cursor: 'loop' };
        else if (cursorMode === 'once' && !url.searchParams.has('cursor')) body = { market_positions: [], cursor: 'next' };
        else body = { market_positions: [] };
      } else if (url.pathname === '/trade-api/v2/portfolio/orders') {
        body = { orders: [] };
      } else if (url.pathname === '/trade-api/v2/portfolio/fills') {
        if (failFills) { status = 500; body = { code: 'mock_fills_failure' }; }
        else body = { fills: [] };
      } else if (url.pathname.endsWith('/orderbook')) {
        body = missingDepth ? {} : { orderbook_fp: { no_dollars: [['0.14', '50']], yes_dollars: [['0.84', '50']] } };
      } else if (url.pathname === '/trade-api/v2/portfolio/events/orders' && options.method === 'POST') {
        const payload = JSON.parse(options.body);
        posts.push(payload);
        status = 201;
        body = { order_id: 'offline-order', client_order_id: payload.client_order_id, fill_count: '0.00', remaining_count: payload.count };
      } else {
        status = 404;
        body = { code: 'unexpected_mock_path' };
      }
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    };
    const result = await runTrader({
      baseUrl, mode: 'live-demo', allowLiveEnv: true, keyId: 'ephemeral-offline-key', privateKeyPem: pem,
      marketsSnapshot, fetchImpl, nowIso: '2026-12-18T07:00:00.000Z', runBucket: 'offline-test',
    });
    return { result, calls, posts };
  }

  const incomplete = await scenario({ failBalance: true, failFills: true });
  assert.equal(incomplete.result.reconciliation.complete, false);
  assert.equal(incomplete.result.liveRequested, true);
  assert.equal(incomplete.result.liveEnabled, false);
  assert.equal(incomplete.result.liveGateReason, 'reconciliation_incomplete');
  assert.equal(incomplete.posts.length, 0);
  assert.ok(incomplete.result.reconciliation.errors.some((e) => e.includes('balance')));
  assert.ok(incomplete.result.reconciliation.errors.some((e) => e.includes('fills')));

  const noDepth = await scenario({ missingDepth: true });
  assert.equal(noDepth.result.reconciliation.complete, true);
  assert.equal(noDepth.result.liveEnabled, true);
  assert.equal(noDepth.posts.length, 0);
  assert.ok(noDepth.result.rejected.some((r) => r.rejectReason === 'depth_unavailable'));

  const paginated = await scenario({ cursorMode: 'once' });
  assert.equal(paginated.result.reconciliation.complete, true);
  assert.equal(paginated.result.reconciliation.pages.positions, 2);
  assert.equal(paginated.calls.filter((c) => c.path.startsWith('/trade-api/v2/portfolio/positions')).length, 2);
  assert.ok(paginated.calls.some((c) => c.path.includes('cursor=next')));
  assert.equal(paginated.posts.length, 1);

  const repeatedCursor = await scenario({ cursorMode: 'loop' });
  assert.equal(repeatedCursor.result.reconciliation.complete, false);
  assert.equal(repeatedCursor.result.liveEnabled, false);
  assert.equal(repeatedCursor.posts.length, 0);
  assert.ok(repeatedCursor.result.reconciliation.errors.some((e) => e.includes('repeated pagination cursor')));
});

test('strategies: every strategy exposes unique id, hypothesis, nullHypothesis, mechanism', () => {
  const ids = new Set();
  for (const s of STRATEGIES) {
    assert.ok(!ids.has(s.id), `duplicate id ${s.id}`);
    ids.add(s.id);
    assert.ok(s.hypothesis && s.hypothesis.length > 20);
    assert.ok(s.nullHypothesis && s.nullHypothesis.length > 20);
    assert.ok(typeof s.evaluate === 'function');
  }
  assert.ok(STRATEGIES.filter((s) => s.group === 'hypothesis').length >= 7);
  assert.ok(STRATEGIES.filter((s) => s.group === 'baseline').length >= 4);
});
