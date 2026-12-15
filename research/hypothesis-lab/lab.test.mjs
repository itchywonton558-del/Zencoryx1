import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PDF_GENERAL_TABLE_100,
  calcKalshiFee,
  getSeriesFeeConfig,
} from './fees.mjs';
import {
  simulateTrade,
  clusterBootstrapMean,
  holmAdjust,
  auditOrderbooks,
  auditAlerts,
  FILL_MODELS,
} from './backtest.mjs';
import {
  assertDemoBase,
  buildValidatedV2Order,
  runOfflineDryRun,
} from './v2-dryrun.mjs';

test('fees.mjs matches every row of official July 7, 2026 PDF General Trading Fees Table (100 contracts)', () => {
  for (const row of PDF_GENERAL_TABLE_100) {
    const res = calcKalshiFee({
      price: row.price,
      contracts: 100,
      role: 'taker',
      ticker: 'KXTEST-26DEC31',
      rounding: 'cent',
    });
    assert.equal(res.fee, row.fee100, `price=${row.price}: expected ${row.fee100}, got ${res.fee}`);
  }
});

test('fees.mjs applies official non-standard series multipliers', () => {
  assert.equal(getSeriesFeeConfig('KXBTCY-27JAN0100-B42500').takerM, 0);
  assert.equal(getSeriesFeeConfig('KXETHY-27JAN0100-B3000').makerM, 0);
  assert.equal(getSeriesFeeConfig('KXAAAGASM-26DEC31-3.30').makerM, 1);
  assert.equal(getSeriesFeeConfig('KXPGATOUR-MAST27-RMCI').makerM, 1);
  assert.equal(getSeriesFeeConfig('KXUNLISTED-XYZ').makerM, 0);
  assert.equal(getSeriesFeeConfig('KXUNLISTED-XYZ').takerM, 1);
  assert.equal(calcKalshiFee({ price: 0.50, contracts: 100, role: 'taker', ticker: 'KXBTCY-27JAN0100-B42500' }).fee, 0);
  assert.equal(calcKalshiFee({ price: 0.50, contracts: 100, role: 'maker', ticker: 'KXAAAGASM-26DEC31-3.30' }).fee, 0.44);
  assert.equal(calcKalshiFee({ price: 0.50, contracts: 100, role: 'maker', ticker: 'KXBTCD-26DEC1517-T42499.99' }).fee, 0);
});

test('fees.mjs distinguishes cent vs centicent rounding', () => {
  const cent = calcKalshiFee({ price: 0.25, contracts: 100, role: 'taker', ticker: 'KXBTCD-1', rounding: 'cent' });
  const centi = calcKalshiFee({ price: 0.25, contracts: 100, role: 'taker', ticker: 'KXBTCD-1', rounding: 'centicent' });
  assert.equal(cent.fee, 1.32);
  assert.equal(centi.fee, 1.3125);
});

test('simulateTrade enforces strict no-look-ahead timestamps on realistic fill models', () => {
  const pts = [
    [1000, 0.50, 0.48, 0.52],
    [2000, 0.35, 0.33, 0.37],
    [3000, 0.40, 0.38, 0.42],
    [4000, 0.45, 0.43, 0.47],
    [5000, 0.50, 0.48, 0.52],
  ];
  const takerModel = FILL_MODELS.find((f) => f.id === 'next_bar_ask');
  const out = simulateTrade({
    pts,
    signalIdx: 1,
    side: 'yes',
    horizonBars: 2,
    fillModel: takerModel,
    ticker: 'KXBTCD-1',
    eventTicker: 'KXBTCD',
    topic: 'crypto',
    delta: -0.15,
    contracts: 10,
  });
  assert.ok(out.trade);
  assert.equal(out.trade.signalTs, 2000);
  assert.equal(out.trade.entryTs, 3000);
  assert.equal(out.trade.exitTs, 5000);
  assert.equal(out.trade.entryPrice, 0.42);
  assert.equal(out.trade.exitPrice, 0.48);
  assert.equal(out.trade.grossPnl, 0.6);
  assert.ok(out.trade.feeUsd > 0);
  assert.ok(out.trade.netPnl < out.trade.grossPnl);
});

test('simulateTrade applies zero settlement fee on binary resolution', () => {
  const pts = [
    [1000, 0.50, 0.48, 0.52],
    [2000, 0.35, 0.33, 0.37],
    [3000, 0.40, 0.38, 0.42],
  ];
  const takerModel = FILL_MODELS.find((f) => f.id === 'next_bar_ask');
  const out = simulateTrade({
    pts,
    signalIdx: 1,
    side: 'yes',
    horizonBars: 0,
    fillModel: takerModel,
    ticker: 'KXBTCD-1',
    eventTicker: 'KXBTCD',
    topic: 'crypto',
    delta: -0.15,
    contracts: 10,
    resolution: { result: 'yes', resolvedAt: 4000 },
    holdToResolution: true,
  });
  assert.equal(out.trade.exitFeeUsd, 0);
  assert.ok(out.trade.entryFeeUsd > 0);
  assert.equal(out.trade.exitPrice, 1);
  assert.equal(out.trade.grossPnl, 5.8);
});

test('clusterBootstrapMean is deterministic and respects event clusters', () => {
  const trades = [
    { eventTicker: 'E1', ticker: 'T1', netPnl: 1 },
    { eventTicker: 'E1', ticker: 'T2', netPnl: 1 },
    { eventTicker: 'E2', ticker: 'T3', netPnl: -1 },
    { eventTicker: 'E3', ticker: 'T4', netPnl: 0.5 },
  ];
  const a = clusterBootstrapMean(trades, { iters: 400, seed: 42 });
  const b = clusterBootstrapMean(trades, { iters: 400, seed: 42 });
  assert.deepEqual(a, b);
  assert.equal(a.clusterCount, 3);
  assert.ok(a.ci95Low <= a.ci95High);
});

test('holmAdjust enforces monotonic step-down adjusted p-values', () => {
  const adj = holmAdjust([0.01, 0.04, 0.20]);
  assert.deepEqual(adj, [0.03, 0.08, 0.2]);
});

test('auditOrderbooks computes exact VWAP walking slippage for YES buys', () => {
  const ob = {
    'MKT-1': {
      yesBids: [{ price: 0.40, count: 20 }],
      // NO bids at 0.50 (= YES ask 0.50) qty 5, and 0.40 (= YES ask 0.60) qty 10
      noBids: [{ price: 0.50, count: 5 }, { price: 0.40, count: 10 }],
    },
    'MKT-EMPTY': { yesBids: [], noBids: [] },
  };
  const r = auditOrderbooks(ob);
  assert.equal(r.total, 2);
  assert.equal(r.twoSided, 1);
  assert.equal(r.empty, 1);
  assert.equal(r.medianSpread, 0.1);
  const b = r.books.find((x) => x.ticker === 'MKT-1');
  assert.equal(b.fill10.filled, true);
  assert.equal(b.fill10.vwap, 0.55); // 5@0.50 + 5@0.60 = 5.50 / 10
  assert.equal(b.fill10.slipCents, 5);
  assert.equal(b.fill100.filled, false);
});

test('auditAlerts flags multi-basis duplicate ticker+ts alerts', () => {
  const r = auditAlerts([
    { ticker: 'A', ts: 100, basis: 'last_price' },
    { ticker: 'A', ts: 100, basis: 'quote_mid' },
    { ticker: 'B', ts: 200, basis: 'last_price' },
  ]);
  assert.equal(r.totalAlerts, 3);
  assert.equal(r.uniqueTickerTs, 2);
  assert.equal(r.duplicatePairs, 1);
});

test('v2-dryrun rejects production hosts, enforces risk caps, and verifies Ed25519 signature', () => {
  assert.throws(() => assertDemoBase('https://api.elections.kalshi.com/trade-api/v2'), /Refused non-demo host/);
  assert.throws(() => assertDemoBase('http://external-api.demo.kalshi.co/trade-api/v2'), /https/);
  assert.throws(() => buildValidatedV2Order({ ticker: 'KXBTCD-1', side: 'yes', contracts: 5, price: 0.4 }), /bid/);
  assert.throws(() => buildValidatedV2Order({ ticker: 'KXBTCD-1', side: 'bid', contracts: 50, price: 0.4 }), /guardrail/);
  const r = runOfflineDryRun();
  assert.equal(r.verifiedSignature, true);
  assert.equal(r.networkCallMade, false);
  assert.equal(r.pathSigned, '/trade-api/v2/portfolio/events/orders');
});
