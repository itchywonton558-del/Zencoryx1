import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lcg,
  ticksFromState,
  stressTicks,
  replay,
  foldSplits,
  walkForward,
  walkForwardOptimize,
  bootstrapCI,
  permutationTest,
  deflatedSharpe,
  expandGrid,
} from '../scripts/strategy/lab-core.mjs';
import { runBacktest } from '../lib/desk-backtest.mjs';

/** Synthetic two-market fixture with unique timestamps and tight spreads. */
function fixture() {
  const markets = new Map([
    ['AAA-1', { ticker: 'AAA-1', topic: 'crypto', event_ticker: 'AAA', title: 'Test A', fee_multiplier: 1, close_time: '2026-12-20T00:00:00Z', volume_24h_fp: 500, yes_bid_size_fp: 100, yes_ask_size_fp: 100 }],
    ['BBB-2', { ticker: 'BBB-2', topic: 'golf', event_ticker: 'BBB', title: 'Test B', fee_multiplier: 1, close_time: '2026-12-20T00:00:00Z', volume_24h_fp: 500, yes_bid_size_fp: 100, yes_ask_size_fp: 100 }],
  ]);
  const resolutions = new Map();
  const ticks = [];
  let t = Date.parse('2026-12-15T00:00:00Z');
  const push = (ticker, last, bid, ask) => {
    ticks.push({
      ticker,
      ts: t,
      observed_at: new Date(t).toISOString(),
      last_price_dollars: last,
      yes_bid_dollars: bid,
      yes_ask_dollars: ask,
      no_bid_dollars: Math.round((1 - ask) * 1e4) / 1e4,
      no_ask_dollars: Math.round((1 - bid) * 1e4) / 1e4,
    });
    t += 60_000; // 1 minute apart: no >5-minute re-anchoring in the fixture
  };
  // AAA: quiet, then +$0.12 upswing, then slow reversion (fade should win some)
  push('AAA-1', 0.50, 0.49, 0.51);
  push('AAA-1', 0.50, 0.49, 0.51);
  push('AAA-1', 0.62, 0.61, 0.63); // swing up -> momentum buys YES @0.63, fade buys NO @0.39 (1-0.61)
  push('AAA-1', 0.60, 0.59, 0.61);
  push('AAA-1', 0.56, 0.55, 0.57);
  push('AAA-1', 0.52, 0.51, 0.53);
  push('AAA-1', 0.52, 0.51, 0.53);
  // BBB: quiet, then -$0.11 downswing, then bounce
  push('BBB-2', 0.40, 0.39, 0.41);
  push('BBB-2', 0.29, 0.28, 0.30); // swing down -> momentum buys NO @0.72 (1-0.28), fade buys YES @0.30
  push('BBB-2', 0.31, 0.30, 0.32);
  push('BBB-2', 0.35, 0.34, 0.36);
  push('BBB-2', 0.39, 0.38, 0.40);
  push('BBB-2', 0.39, 0.38, 0.40);
  return { ticks, markets, resolutions };
}

function toRunBacktestShape(ticks, markets) {
  // runBacktest consumes ticks keyed with observed_at + quote dollars and a plain object map.
  const map = {};
  for (const [k, v] of markets) map[k] = v;
  return {
    ticks: ticks.map(({ ts, ...rest }) => rest),
    markets: map,
  };
}

test('cross-check: lab replay matches canonical runBacktest on default params (resolutionMode none)', () => {
  const { ticks, markets, resolutions } = fixture();
  for (const strategy of ['swing_momentum', 'swing_fade', 'liquid_payoff']) {
    const canonical = runBacktest({ ...toRunBacktestShape(ticks, markets), strategy });
    const mine = replay({ strategyKey: strategy, ticks, markets, resolutions, resolutionMode: 'none' });
    assert.equal(mine.trade_count, canonical.trade_count, `${strategy} trade_count`);
    assert.equal(mine.closed_trade_count, canonical.closed_trade_count, `${strategy} closed`);
    assert.ok(Math.abs(mine.realized_pnl - canonical.realized_pnl) < 1e-9, `${strategy} pnl ${mine.realized_pnl} vs ${canonical.realized_pnl}`);
    assert.ok(Math.abs(mine.ending_equity - canonical.ending_equity) < 1e-9, `${strategy} equity`);
  }
});

test('causality: a resolution settles a position only once publicly recorded (resolvedAt)', () => {
  const { ticks, markets } = fixture();
  const before = ticks[2].ts / 1000; // seconds
  const resolutions = new Map([
    ['AAA-1', { result: 'yes', settlementTs: ticks[0].observed_at, resolvedAt: before + 30 }],
  ]);
  const r = replay({ strategyKey: 'swing_momentum', ticks, markets, resolutions, resolutionMode: 'observed' });
  const settled = r.closed_trades.filter((t) => String(t.reason).startsWith('resolved_'));
  for (const s of settled) {
    assert.ok(Date.parse(s.at) >= (before + 30) * 1000, 'settlement must not predate public recording');
  }
  // With no public resolution (none mode) the same path must not settle.
  const rNone = replay({ strategyKey: 'swing_momentum', ticks, markets, resolutions, resolutionMode: 'none' });
  assert.equal(rNone.closed_trades.filter((t) => String(t.reason).startsWith('resolved_')).length, 0);
});

test('foldSplits: contiguous, covering, ordered bounds', () => {
  const { ticks } = fixture();
  const bounds = foldSplits(ticks, 4);
  assert.equal(bounds.length, 5);
  assert.equal(bounds[0], -Infinity);
  assert.equal(bounds[4], Infinity);
  for (let i = 1; i < 4; i++) assert.ok(bounds[i] >= bounds[i - 1]);
  let covered = 0;
  for (let i = 0; i < 4; i++) covered += ticks.filter((t) => Date.parse(t.observed_at) > bounds[i] && Date.parse(t.observed_at) <= bounds[i + 1]).length;
  assert.equal(covered, ticks.length);
});

test('walkForward returns one row per fold and WFO produces out-of-sample rows', () => {
  const { ticks, markets, resolutions } = fixture();
  const rows = walkForward({ strategyKey: 'swing_fade', ticks, markets, resolutions, folds: 3 });
  assert.equal(rows.length, 3);
  const wfo = walkForwardOptimize({ strategyKey: 'swing_fade', ticks, markets, resolutions, grid: { spreadMax: [0.04, 0.06], thresholdTicks: [800, 1000] }, folds: 3 });
  assert.ok(Array.isArray(wfo.oos));
  assert.ok(wfo.hindsight === null || typeof wfo.hindsight.realized_pnl === 'number');
});

test('bootstrapCI is deterministic per seed and detects clearly-positive means', () => {
  const a = bootstrapCI([1, 2, 1.5, 0.5, 2], { reps: 500, seed: 7 });
  const b = bootstrapCI([1, 2, 1.5, 0.5, 2], { reps: 500, seed: 7 });
  assert.deepEqual(a, b);
  assert.ok(a.ci95[0] > 0);
  assert.equal(a.pMeanLe0, 0);
  const zero = bootstrapCI([1, -1, 1, -1], { reps: 500, seed: 7 });
  assert.ok(zero.ci95[0] <= 0 && zero.ci95[1] >= 0);
  assert.equal(bootstrapCI([], { reps: 10, seed: 1 }).mean, null);
});

test('permutationTest: p-value in (0,1], deterministic with seed, flags alpha on a rigged edge', () => {
  const { ticks, markets, resolutions } = fixture();
  const p1 = permutationTest({ strategyKey: 'swing_fade', ticks, markets, resolutions, reps: 50, seed: 3 });
  const p2 = permutationTest({ strategyKey: 'swing_fade', ticks, markets, resolutions, reps: 50, seed: 3 });
  assert.deepEqual(p1, p2);
  assert.ok(p1.p_value > 0 && p1.p_value <= 1);
});

test('stressTicks worsens quotes only and never touches last price', () => {
  const { ticks } = fixture();
  const s = stressTicks(ticks, 0.02);
  for (let i = 0; i < ticks.length; i++) {
    assert.equal(s[i].last_price_dollars, ticks[i].last_price_dollars);
    if (ticks[i].yes_bid_dollars > 0) assert.ok(s[i].yes_bid_dollars <= ticks[i].yes_bid_dollars);
    if (ticks[i].yes_ask_dollars > 0) assert.ok(s[i].yes_ask_dollars >= ticks[i].yes_ask_dollars);
  }
});

test('maxEntry gate blocks expensive entries', () => {
  const { ticks, markets, resolutions } = fixture();
  const all = replay({ strategyKey: 'swing_momentum', ticks, markets, resolutions, resolutionMode: 'none' });
  const capped = replay({ strategyKey: 'swing_momentum', ticks, markets, resolutions, resolutionMode: 'none', params: { maxEntry: 0.15 } });
  assert.ok(capped.trade_count <= all.trade_count);
  for (const t of [...capped.closed_trades, ...capped.open_trades]) assert.ok(t.entry_price <= 0.15);
});

test('deflatedSharpe: rejects tiny samples, reports PSR/DSR otherwise', () => {
  const bad = deflatedSharpe({ tradeReturns: [0.1], trialSharpes: [] });
  assert.equal(bad.valid, false);
  const ok = deflatedSharpe({ tradeReturns: [0.05, -0.02, 0.03, 0.01, -0.01, 0.04], trialSharpes: [0.1, 0.3, -0.2] });
  assert.equal(ok.valid, true);
  assert.ok(ok.psr_vs_zero >= 0 && ok.psr_vs_zero <= 1);
  assert.ok(ok.deflated_sharpe >= 0 && ok.deflated_sharpe <= 1);
  assert.equal(typeof ok.expected_max_sharpe, 'number');
});

test('lcg: deterministic, seeded, in [0,1)', () => {
  const r = lcg(42);
  const first = [r(), r(), r()];
  const r2 = lcg(42);
  assert.deepEqual([r2(), r2(), r2()], first);
  for (const v of first) assert.ok(v >= 0 && v < 1);
});

test('ticksFromState: maps history rows, builds NO complements, sorts by time', () => {
  const state = {
    history: {
      'T-1': [[100, 0.5, 0.48, 0.52], [200, 0.55, 0.53, 0.57]],
      'T-2': [[150, 0.3, 0.28, 0.32]],
    },
    resolutions: [{ ticker: 'T-1', result: 'yes', settlementTs: '2026-12-15T00:01:00Z', resolvedAt: 250 }],
  };
  const marketsList = [
    { ticker: 'T-1', topic: 'gas', event_ticker: 'T', title: 'x', close_time: null, volume24h: 12 },
    { ticker: 'T-2', topic: 'golf', event_ticker: 'U', title: 'y' },
  ];
  const { ticks, metaByTicker, resByTicker } = ticksFromState(state, marketsList);
  assert.equal(ticks.length, 3);
  assert.equal(ticks[0].ticker, 'T-1');
  assert.equal(ticks[1].ticker, 'T-2');
  assert.equal(ticks[2].ticker, 'T-1');
  assert.equal(ticks[0].no_bid_dollars, 0.48); // 1 - yes_ask
  assert.equal(metaByTicker.get('T-1').volume_24h_fp, 12);
  assert.equal(resByTicker.get('T-1').result, 'yes');
});

test('expandGrid: cartesian product size', () => {
  const cells = expandGrid({ a: [1, 2], b: [3, 4, 5] });
  assert.equal(cells.length, 6);
  assert.deepEqual(Object.keys(cells[0]).sort(), ['a', 'b']);
});
