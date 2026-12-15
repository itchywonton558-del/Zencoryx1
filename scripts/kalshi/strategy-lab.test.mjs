/**
 * Offline unit tests for the Strategy Hypothesis Lab & Robustness Critique suite
 * (scripts/kalshi/strategy-lab.mjs) and additive fee/liquidity helpers in
 * scripts/kalshi/lib.mjs.
 *
 * Run: node scripts/kalshi/strategy-lab.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  kalshiFee,
  classifyAlertQuality,
  seriesFromTicker,
} from './lib.mjs';
import {
  HYPOTHESES,
  buildTimeline,
  replayStrategy,
  buildCritiqueBattery,
  computeConcentration,
  wilsonInterval,
  seededBootstrap,
  runStrategyLab,
} from './strategy-lab.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok   ${name}`);
}

test('seriesFromTicker extracts official series prefix', () => {
  assert.equal(seriesFromTicker('KXBTCY-27JAN0100-B97500'), 'KXBTCY');
  assert.equal(seriesFromTicker('kxaaagasm-26dec31-3.30'), 'KXAAAGASM');
  assert.equal(seriesFromTicker(''), '');
});

test('kalshiFee matches official July 7, 2026 taker & maker formulas', () => {
  // 100 contracts at $0.50: 0.07 * 100 * 0.5 * 0.5 = $1.75 taker; 0.0175 * 100 * 0.5 * 0.5 = $0.4375 maker
  assert.equal(kalshiFee(0.5, 100, { mode: 'taker', multiplier: 1, roundTo: 'centicent' }), 1.75);
  assert.equal(kalshiFee(0.5, 100, { mode: 'maker', multiplier: 1, roundTo: 'centicent' }), 0.4375);
  assert.equal(kalshiFee(0.5, 100, { mode: 'maker', multiplier: 1, roundTo: 'cent' }), 0.44);
  // 10 contracts at $0.20: 0.07 * 10 * 0.2 * 0.8 = $0.112
  assert.equal(kalshiFee(0.2, 10, { mode: 'taker', multiplier: 1, roundTo: 'centicent' }), 0.112);
  assert.equal(kalshiFee(0.2, 10, { mode: 'taker', multiplier: 1, roundTo: 'cent' }), 0.12);
  // Verified fee-free series override (KXBTCY on kalshi.com/fee-schedule)
  assert.equal(kalshiFee(0.5, 100, { mode: 'taker', seriesTicker: 'KXBTCY-27JAN0100-B97500', overrideMode: 'verified' }), 0);
  // Forced standard mode ignores override for conservative stress testing
  assert.equal(kalshiFee(0.5, 100, { mode: 'taker', seriesTicker: 'KXBTCY-27JAN0100-B97500', overrideMode: 'standard' }), 1.75);
  // Edge prices return 0
  assert.equal(kalshiFee(0, 10), 0);
  assert.equal(kalshiFee(1, 10), 0);
});

test('classifyAlertQuality separates liquid alerts from dead-book flickers', () => {
  const flicker = classifyAlertQuality({ from: 0.01, to: 0.97, delta: 0.96 }, { yes_bid: 0, yes_ask: 1 }, null);
  assert.equal(flicker.isFlicker, true);
  assert.equal(flicker.liquidityFlag, 'illiquid_flicker');

  const liquid = classifyAlertQuality(
    { from: 0.41, to: 0.56, delta: 0.15 },
    { yes_bid: 0.52, yes_ask: 0.56 },
    { bestYesBid: 0.52, impliedYesAsk: 0.56, yesBids: [{ price: 0.52, count: 315 }], noBids: [{ price: 0.44, count: 218 }] },
  );
  assert.equal(liquid.isFlicker, false);
  assert.equal(liquid.liquidityFlag, 'liquid');
  assert.equal(liquid.spread, 0.04);

  const wide = classifyAlertQuality({ from: 0.5, to: 0.35, delta: -0.15 }, { yes_bid: 0.25, yes_ask: 0.45 }, null);
  assert.equal(wide.liquidityFlag, 'wide_spread');

  const oneSided = classifyAlertQuality({ from: 0.57, to: 0.19, delta: -0.38 }, { yes_bid: 0, yes_ask: 0.53 }, null);
  assert.equal(oneSided.liquidityFlag, 'one_sided');
});

test('computeConcentration computes exact HHI and effective independent bets', () => {
  const c1 = computeConcentration([
    { event_ticker: 'E1', topic: 'crypto' },
    { event_ticker: 'E1', topic: 'crypto' },
    { event_ticker: 'E2', topic: 'gas' },
    { event_ticker: 'E3', topic: 'golf' },
  ]);
  // weights: 0.5, 0.25, 0.25 -> HHI = 0.25 + 0.0625 + 0.0625 = 0.375
  assert.equal(c1.hhi, 0.375);
  assert.equal(c1.effectiveBets, 2.67);
  assert.equal(c1.topEvent, 'E1');
  assert.equal(c1.topEventShare, 0.5);
  assert.equal(c1.cryptoShare, 0.5);
});

test('wilsonInterval returns sensible bounds across edge proportions', () => {
  const zero = wilsonInterval(0, 10);
  assert.equal(zero.p, 0);
  assert.equal(zero.low, 0);
  assert.ok(zero.high > 0.25 && zero.high < 0.35);

  const full = wilsonInterval(10, 10);
  assert.equal(full.p, 1);
  assert.equal(full.high, 1);
  assert.ok(full.low > 0.65 && full.low < 0.75);

  assert.equal(wilsonInterval(0, 0).p, null);
});

test('seededBootstrap is 100% deterministic and reports valid CI', () => {
  const a = seededBootstrap([1, 2, -1, 3, 0.5], { iterations: 500, seed: 99 });
  const b = seededBootstrap([1, 2, -1, 3, 0.5], { iterations: 500, seed: 99 });
  assert.deepEqual(a, b);
  assert.ok(a.ci95Low <= a.mean && a.mean <= a.ci95High);
  assert.ok(a.probLoss >= 0 && a.probLoss <= 1);
});

test('causal replay respects settlement timestamp, fees, and accounting invariant', () => {
  const t0 = 1797000000;
  const history = {
    'KXTEST-1': [
      [t0, 0.50, 0.49, 0.51],
      [t0 + 60, 0.35, 0.34, 0.36], // -0.15 downswing -> reversion buys YES at 0.36
      [t0 + 120, 0.47, 0.46, 0.48], // +0.10 move -> TP hits at 0.46 (+0.10 >= +0.08)
    ],
  };
  const tracked = { 'KXTEST-1': { event_ticker: 'KXTEST', topic: 'crypto', title: 'Test' } };
  const resolutions = {
    // Settles BEFORE t0 + 120? No, settles at t0 + 600, so TP closes first at t0 + 120!
    'KXTEST-1': { result: 'no', settlementTs: new Date((t0 + 600) * 1000).toISOString() },
  };
  const timeline = buildTimeline(history, tracked, {}, resolutions);
  const h4 = HYPOTHESES.find((h) => h.id === 'H4-liquid-reversion-tp');
  const rTaker = replayStrategy(h4, timeline, { feeScale: 1, feeMode: 'taker', overrideMode: 'standard', feeMultiplier: 1 });
  const rMaker = replayStrategy(h4, timeline, { feeScale: 1, feeMode: 'maker', overrideMode: 'standard', feeMultiplier: 1 });
  const rGross = replayStrategy(h4, timeline, { feeScale: 0, feeMode: 'taker', overrideMode: 'standard', feeMultiplier: 1 });

  assert.equal(rTaker.closedCount, 1);
  assert.equal(rTaker.closedTrades[0].reason, 'take_profit');
  assert.equal(rTaker.closedTrades[0].entryPrice, 0.36);
  assert.equal(rTaker.closedTrades[0].exitPrice, 0.46);
  assert.equal(rTaker.grossPnl, 1.0); // 10 * (0.46 - 0.36)
  assert.ok(rTaker.closedFees > rMaker.closedFees && rMaker.closedFees > 0);
  assert.equal(Math.round((rTaker.grossPnl - rTaker.closedFees) * 100), Math.round(rTaker.realizedNetPnl * 100));
  assert.equal(rGross.closedFees, 0);
  assert.equal(rGross.realizedNetPnl, 1.0);
});

test('event-cluster cap prevents multiple simultaneous positions in the same event', () => {
  const t0 = 1797000000;
  const closeIso = new Date((t0 + 2 * 86400) * 1000).toISOString();
  const history = {
    'KXBTCD-X-1': [[t0, 0.80, 0.79, 0.81]],
    'KXBTCD-X-2': [[t0 + 10, 0.82, 0.81, 0.83]],
    'KXBTCD-X-3': [[t0 + 20, 0.85, 0.84, 0.86]],
  };
  const tracked = {
    'KXBTCD-X-1': { event_ticker: 'KXBTCD-X', topic: 'crypto', close_time: closeIso },
    'KXBTCD-X-2': { event_ticker: 'KXBTCD-X', topic: 'crypto', close_time: closeIso },
    'KXBTCD-X-3': { event_ticker: 'KXBTCD-X', topic: 'crypto', close_time: closeIso },
  };
  const timeline = buildTimeline(history, tracked, {}, {});
  const h3 = HYPOTHESES.find((h) => h.id === 'H3-resolution-hold');
  const h5 = HYPOTHESES.find((h) => h.id === 'H5-decorrelated-carry');
  assert.equal(replayStrategy(h3, timeline).openCount, 3);
  assert.equal(replayStrategy(h5, timeline).openCount, 1);
});

test('strategy-lab battery executes cleanly on real committed data/live snapshot', () => {
  const read = (f, fb) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/live', f), 'utf8') || JSON.stringify(fb));
  const out = runStrategyLab({
    engineState: read('engine-state.json', {}),
    alertsData: read('alerts.json', {}),
    marketsData: read('markets.json', []),
    orderbooksData: read('orderbooks.json', {}),
    portfolioData: read('portfolio.json', {}),
    resolutionsData: read('resolutions.json', {}),
    metaData: read('meta.json', {}),
  });
  assert.equal(out.schema, 'zencoryx-strategy-lab-v1');
  assert.equal(out.hypotheses.length, 7);
  for (const h of out.hypotheses) {
    assert.ok(['ROBUST', 'PROMISING_LOW_N', 'FRAGILE', 'INSUFFICIENT_SAMPLE', 'REJECTED'].includes(h.verdict));
    assert.equal(h.axes.feeStress.length, 5);
    assert.equal(h.axes.slippageStress.length, 5);
    const gross = h.baseline.grossPnl;
    const cf = h.baseline.closedFees;
    const net = h.baseline.realizedNetPnl;
    assert.ok(Math.abs((gross - cf) - net) <= 0.02, `${h.id}: gross(${gross}) - closedFees(${cf}) != net(${net})`);
  }
});

console.log(`\nstrategy-lab tests: ${passed} passed`);
