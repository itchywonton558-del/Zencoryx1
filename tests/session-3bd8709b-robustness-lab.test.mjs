// Session 3bd8709b — offline tests for the pre-registered Robustness Lab.
// Synthetic markets only; the real dataset result is pinned separately.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validBars, sideAsk, sidePayout, tradePnl, r1Signal, swingSignals, buildTrades,
  sumPnl, eventBootstrap, sideFlipPermutation, randomTimePlacebo, timeFolds,
  costStress, verdictOf, lcg, R1,
} from '../scripts/robustness-lab/core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const T0 = 1_800_000_000;
function mk(over = {}) {
  return {
    ticker: 'KXT-A', event_ticker: 'KXT', series_ticker: 'KXT', topic: 'gas',
    result: 'yes', close_ts: T0 + 50 * 3600, settlement_ts: T0 + 51 * 3600, period_interval: 60,
    bars: [
      { t: T0, bid: 0.70, ask: 0.71 },
      { t: T0 + 3600, bid: 0.71, ask: 0.72 },
      { t: T0 + 30 * 3600, bid: 0.74, ask: 0.75 },
      { t: T0 + 31 * 3600, bid: 0.80, ask: 0.81 },
    ],
    ...over,
  };
}

test('validBars: bars strictly after close, one-sided, crossed or zero-volume-dead are excluded', () => {
  const m = mk({
    bars: [
      { t: T0, bid: 0, ask: 1 },                 // one-sided -> invalid
      { t: T0 + 1, bid: 0.5, ask: 0.5 },          // locked -> invalid (ask > bid required)
      { t: T0 + 2, bid: 0.6, ask: 0.5 },          // crossed -> invalid
      { t: T0 + 3, bid: 0.4, ask: 0.45 },         // valid
      { t: T0 + 50 * 3600 + 1, bid: 0.9, ask: 0.95 }, // after close_ts -> invalid
    ],
  });
  const v = validBars(m);
  assert.equal(v.length, 1);
  assert.equal(v[0].t, T0 + 3);
});

test('sideAsk / sidePayout: NO ask is 1 - YES bid (single-book identity), payouts 1/0', () => {
  const b = { bid: 0.36, ask: 0.40 };
  assert.equal(sideAsk(b, 'yes'), 0.40);
  assert.equal(sideAsk(b, 'no'), 0.64);
  assert.equal(sidePayout('yes', 'yes'), 1);
  assert.equal(sidePayout('yes', 'no'), 0);
  assert.equal(sidePayout('no', 'no'), 1);
});

test('tradePnl: fee charged on entry price, settlement fee zero, slip/feeMult monotone', () => {
  const base = tradePnl({ entryPrice: 0.75, result: 'yes', side: 'yes', seriesTicker: 'KXT' });
  // 10 contracts at 0.75 -> payout 10, cost 7.5; taker fee = ceil(0.07*10*0.75*0.25)=ceil(0.13125)=0.14
  assert.equal(base.fee, 0.14);
  assert.equal(base.pnl, Math.round((10 * (1 - 0.75) - 0.14) * 1e4) / 1e4);
  const lose = tradePnl({ entryPrice: 0.75, result: 'no', side: 'yes', seriesTicker: 'KXT' });
  assert.equal(lose.pnl, -7.64);
  const slip = tradePnl({ entryPrice: 0.75, result: 'yes', side: 'yes', seriesTicker: 'KXT', slip: 0.02 });
  assert.equal(slip.price, 0.77);
  assert.ok(slip.pnl < base.pnl);
  const fee15 = tradePnl({ entryPrice: 0.75, result: 'yes', side: 'yes', seriesTicker: 'KXT', feeMult: 1.5 });
  assert.ok(fee15.pnl < base.pnl);
  // zero-fee series override (official fee schedule: KXBTCY has M_taker = 0)
  const zero = tradePnl({ entryPrice: 0.75, result: 'yes', side: 'yes', seriesTicker: 'KXBTCY' });
  assert.equal(zero.fee, 0);
});

test('r1Signal: first valid bar in final 24h within band and spread cap; boundaries inclusive', () => {
  const inside = mk();
  const sig = r1Signal(inside);
  assert.equal(sig.bar.t, T0 + 30 * 3600);
  assert.equal(sig.ask, 0.75);

  // window = (close_ts - 24h, close_ts]: a bar exactly 24h before close is OUTSIDE,
  // the next bar (inside the window) is the signal bar.
  const edge = mk({
    close_ts: T0 + 30 * 3600,
    bars: [
      { t: T0 + 6 * 3600, bid: 0.74, ask: 0.75 },     // exactly close - 24h -> outside
      { t: T0 + 6 * 3600 + 1, bid: 0.60, ask: 0.62 }, // inside but below the band
      { t: T0 + 24 * 3600, bid: 0.74, ask: 0.75 },    // inside and in band -> first signal
    ],
  });
  const edgeSig = r1Signal(edge);
  assert.equal(edgeSig.bar.t, T0 + 24 * 3600);

  const wide = mk({ bars: [{ t: T0 + 30 * 3600, bid: 0.60, ask: 0.75 }] }); // spread 0.15 > 0.06
  assert.equal(r1Signal(wide), null);
  const low = mk({ bars: [{ t: T0 + 30 * 3600, bid: 0.64, ask: 0.65 }] }); // ask 0.65 < 0.70
  assert.equal(r1Signal(low), null);
  const hi = mk({ bars: [{ t: T0 + 30 * 3600, bid: 0.95, ask: 0.96 }] }); // ask 0.96 > 0.95
  assert.equal(r1Signal(hi), null);
  const boundary = mk({ bars: [{ t: T0 + 30 * 3600, bid: 0.69, ask: 0.70 - 0.001 + 0.001 }] });
  assert.equal(r1Signal(boundary).ask, 0.7);
});

test('swingSignals: >= $0.10 mid move between consecutive bars <= 61 min, both directions', () => {
  const up = mk({
    bars: [
      { t: T0, bid: 0.40, ask: 0.42 },        // mid 0.41
      { t: T0 + 3600, bid: 0.52, ask: 0.54 }, // mid 0.53 -> +0.12
      { t: T0 + 2 * 3600, bid: 0.30, ask: 0.32 }, // mid 0.31 -> -0.22
      { t: T0 + 2 * 3600 + 3 * 3600, bid: 0.10, ask: 0.12 }, // gap 3h -> no signal
    ],
  });
  const sigs = swingSignals(up);
  assert.equal(sigs.length, 2);
  assert.deepEqual(sigs.map((s) => [s.direction, s.move]), [['up', 0.12], ['down', -0.22]]);
  assert.equal(sigs[0].bar.t, T0 + 3600);

  // gap of exactly 61 minutes is allowed; 62 is not
  const gap61 = mk({ bars: [{ t: T0, bid: 0.4, ask: 0.42 }, { t: T0 + 61 * 60, bid: 0.52, ask: 0.54 }] });
  assert.equal(swingSignals(gap61).length, 1);
  const gap62 = mk({ bars: [{ t: T0, bid: 0.4, ask: 0.42 }, { t: T0 + 62 * 60, bid: 0.52, ask: 0.54 }] });
  assert.equal(swingSignals(gap62).length, 0);
  // a 0.099 move does not trigger
  const small = mk({ bars: [{ t: T0, bid: 0.40, ask: 0.42 }, { t: T0 + 3600, bid: 0.499, ask: 0.519 }] });
  assert.equal(swingSignals(small).length, 0);
});

test('buildTrades: R1 buys YES; R2 fades (buys the cheaper side); R3 follows the move', () => {
  const upMove = mk({
    result: 'yes',
    bars: [
      { t: T0, bid: 0.40, ask: 0.42 },
      { t: T0 + 3600, bid: 0.52, ask: 0.54 }, // up move; signal bar
    ],
  });
  const r2 = buildTrades([upMove], 'R2').trades;
  const r3 = buildTrades([upMove], 'R3').trades;
  assert.equal(r2.length, 1);
  assert.equal(r2[0].side, 'no');                 // fade an up-move -> buy NO
  assert.equal(r2[0].entry_price, Math.round((1 - 0.52) * 1e4) / 1e4); // no_ask = 1 - yes_bid at signal bar
  assert.equal(r3.length, 1);
  assert.equal(r3[0].side, 'yes');
  assert.equal(r3[0].entry_price, 0.54);
  // R3 wins here (result yes), R2 loses
  assert.ok(r3[0].pnl > 0);
  assert.ok(r2[0].pnl < 0);

  // R2: exactly one trade per market in primary mode, every signal in 'all' mode
  const twoSignals = mk({
    bars: [
      { t: T0, bid: 0.40, ask: 0.42 },
      { t: T0 + 3600, bid: 0.52, ask: 0.54 },
      { t: T0 + 2 * 3600, bid: 0.30, ask: 0.32 },
    ],
  });
  const one = buildTrades([twoSignals], 'R2');
  assert.equal(one.trades.length, 1);
  assert.equal(one.events.length, 1);
  const all = buildTrades([twoSignals], 'R2', { mode: 'all' });
  assert.equal(all.trades.length, 2);
});

test('eventBootstrap: resamples events as clusters; CI brackets the mean; deterministic', () => {
  const trades = [
    { event_ticker: 'E1', pnl: 5 }, { event_ticker: 'E1', pnl: -1 },
    { event_ticker: 'E2', pnl: 2 }, { event_ticker: 'E3', pnl: -3 },
  ];
  const a = eventBootstrap(trades, { reps: 500, seed: 42 });
  const b = eventBootstrap(trades, { reps: 500, seed: 42 });
  assert.deepEqual(a, b);
  assert.equal(a.n_events, 3);
  assert.ok(a.ci95[0] <= a.mean && a.mean <= a.ci95[1], 'mean inside CI');
  const empty = eventBootstrap([], { reps: 10 });
  assert.equal(empty.n, 0);
});

test('sideFlipPermutation: a strong, one-sided winner gets a small p; deterministic', () => {
  const trades = Array.from({ length: 40 }, (_, i) => ({
    hypothesis: 'R3', ticker: `T${i}`, event_ticker: `E${i}`, topic: 'crypto',
    settlement_ts: T0 + i, signal_ts: T0, side: 'yes', result: 'yes',
    entry_price: 0.30, fee: 0.1, pnl: 6.9, yes_ask: 0.30, no_ask: 0.72, series_ticker: 'KXT',
  }));
  const p = sideFlipPermutation(trades, { reps: 300, seed: 7 });
  assert.equal(p.actual_pnl, 276);
  assert.ok(p.p_value < 0.05, `p=${p.p_value}`);
  assert.deepEqual(sideFlipPermutation(trades, { reps: 300, seed: 7 }), p);
});

test('randomTimePlacebo (R1 null): entering at random times in the same window has the same structure', () => {
  const m = mk({
    bars: [
      { t: T0 + 26 * 3600, bid: 0.50, ask: 0.52 },
      { t: T0 + 30 * 3600, bid: 0.74, ask: 0.75 },
      { t: T0 + 40 * 3600, bid: 0.60, ask: 0.62 },
    ],
  });
  const trades = buildTrades([m], 'R1').trades;
  assert.equal(trades.length, 1);
  const pl = randomTimePlacebo([m], trades, { reps: 200, seed: 11 });
  assert.equal(pl.actual_pnl, trades[0].pnl);
  assert.ok(pl.p_value >= 0 && pl.p_value <= 1);
  assert.deepEqual(randomTimePlacebo([m], trades, { reps: 200, seed: 11 }), pl);
});

test('timeFolds: 4 contiguous equal-count folds; empty trades -> []', () => {
  const trades = Array.from({ length: 10 }, (_, i) => ({ settlement_ts: T0 + i, pnl: i - 4, ticker: `T${i}` }));
  const folds = timeFolds(trades, 4);
  assert.equal(folds.length, 4);
  assert.equal(folds.reduce((s, f) => s + f.n, 0), 10);
  assert.deepEqual(folds.map((f) => f.n), [2, 3, 2, 3]); // balanced within 1, contiguous
  assert.equal(timeFolds([], 4).length, 0);
});

test('costStress: slip and fee multiplier both reduce P&L', () => {
  const trades = buildTrades([mk()], 'R1').trades;
  const base = sumPnl(trades);
  assert.ok(costStress(trades, 0.02, 1) < base);
  assert.ok(costStress(trades, 0, 1.5) < base);
});

test('verdictOf: power gate first; then all gates -> PROVISIONALLY SUPPORTED; positive-but-fragile -> NOT ROBUST', () => {
  const allPass = { permutation: true, bootstrap: true, walk_forward: true, cost_stress: true, fee_stress: true };
  assert.equal(verdictOf({ power: { ok: false }, gates: allPass, totalPnl: 999 }), 'NOT TESTABLE');
  assert.equal(verdictOf({ power: { ok: true }, gates: allPass, totalPnl: 100 }), 'PROVISIONALLY SUPPORTED');
  assert.equal(verdictOf({ power: { ok: true }, gates: { ...allPass, bootstrap: false }, totalPnl: 100 }), 'NOT ROBUST');
  assert.equal(verdictOf({ power: { ok: true }, gates: allPass, totalPnl: -5 }), 'NOT SUPPORTED');
});

test('lcg: deterministic, uniform-ish in [0,1)', () => {
  const a = lcg(42);
  const b = lcg(42);
  let sum = 0;
  for (let i = 0; i < 1000; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
    sum += x;
  }
  assert.ok(Math.abs(sum / 1000 - 0.5) < 0.05);
});

test('committed result artifact (data/session-3bd8709b/robustness-lab.json): pinned verdicts + shape', () => {
  const p = path.join(ROOT, 'data/session-3bd8709b/robustness-lab.json');
  const out = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.equal(out.lab_version, 'robustness-lab-3bd8709b.1');
  assert.equal(out.preregistration.committed_before_first_run, '835b68ee98b39ab3bbe44b6582355b64db96c40a');
  assert.equal(out.preregistration.hypothesis_file, 'scripts/robustness-lab/HYPOTHESIS.md');
  for (const k of ['R1', 'R2', 'R3', 'R2_all', 'R3_all']) {
    const r = out.results[k];
    assert.ok(['NOT TESTABLE', 'NOT ROBUST', 'NOT SUPPORTED', 'PROVISIONALLY SUPPORTED'].includes(r.verdict), k);
    assert.equal(typeof r.total_pnl, 'number');
    assert.ok(r.permutation && r.bootstrap && r.folds.length === 4);
    assert.equal(r.gates.permutation, r.permutation.p_value < 0.05);
    assert.equal(r.power.ok, r.n >= 30 && r.n_events >= 20);
  }
  // Pinned on the 2026-12-15 dataset (378 settled demo markets): no hypothesis is supported.
  assert.deepEqual(out.verdicts, { R1: 'NOT SUPPORTED', R2: 'NOT SUPPORTED', R3: 'NOT SUPPORTED', R2_all: 'NOT SUPPORTED', R3_all: 'NOT SUPPORTED' });
  assert.equal(out.results.R1.n, 42);
  assert.equal(out.results.R2.n, 113);
  assert.equal(out.results.R3.n, 113);
});
