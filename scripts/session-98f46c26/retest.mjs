#!/usr/bin/env node
/**
 * Session 98f46c26 strategy re-test — re-runs the pre-registered lab
 * hypotheses (H1–H3, data/strategy-lab/HYPOTHESIS.md) plus this session's
 * pre-registered H4 (docs/session-98f46c26/H4-preregistration.md, committed
 * 5bc420a BEFORE this script's first run) against the LATEST recorded
 * Kalshi DEMO dataset.
 *
 * Pure engine: imports ../strategy/lab-core.mjs read-only. Writes only under
 * docs/session-98f46c26/data/. Never modifies data/strategy-lab/** (owned by
 * session c5c019e5).
 *
 * Usage: node scripts/session-98f46c26/retest.mjs [--reps N] [--seed N] [--quiet]
 *
 * Sources (official):
 *   Markets:     https://docs.kalshi.com/api-reference/market/get-markets
 *   Candles:     https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *   Fees:        https://docs.kalshi.com/getting_started/fee_rounding
 *   Demo env:    https://docs.kalshi.com/getting_started/demo_env
 *   DSR:         https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LAB_VERSION,
  ticksFromState,
  stressTicks,
  replay,
  walkForward,
  walkForwardOptimize,
  bootstrapCI,
  permutationTest,
  deflatedSharpe,
  expandGrid,
} from '../strategy/lab-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** H4 guard: market must carry a recorded 24h volume >= 50 contracts. */
export const H4_MIN_VOLUME_24H = 50;

const HYPOTHESES = [
  {
    id: 'H1',
    strategy: 'swing_fade',
    name: 'Swing mean reversion ("fade the move")',
    claim: 'After a >= $0.10 dislocation, buying the side that just got cheaper at the ask, only when the spread <= $0.06, is profitable after fees within a 15-minute time stop.',
    falsify: 'Permutation p >= 0.05, or bootstrap 95% CI includes 0, or loses money in >= 2 of 4 folds, or 2-tick slip + 1.5x fees flips P&L negative.',
  },
  {
    id: 'H2',
    strategy: 'swing_momentum',
    name: 'Swing momentum ("follow the move")',
    claim: 'After a >= $0.10 move, continuation is profitable: buy the side that moved at the ask, exit +$0.12 / -$0.06 / 30 minutes / resolution.',
    falsify: 'Same criteria as H1.',
  },
  {
    id: 'H3',
    strategy: 'liquid_payoff',
    name: 'Execution-quality filtered moves (high-ROI heuristic)',
    claim: 'Restricting momentum entries to execution-quality candidates (spread <= $0.08, >= 50 contracts 24h volume, <= 72h to close, >= 100% gross winning payoff) raises expectancy versus unfiltered momentum.',
    falsify: 'Same criteria as H1, plus: mean per-trade P&L must exceed H2 after costs or the filter adds no value.',
  },
  {
    id: 'H4',
    strategy: 'swing_fade',
    name: 'Liquidity-guarded swing fade (session pre-registration)',
    claim: 'H1 fade restricted to markets with recorded volume24h >= 50 contracts has higher per-trade expectancy and/or stronger robustness than unfiltered H1.',
    falsify: 'Same criteria as H1. Guard-adds-value claim additionally requires H4 mean P&L per closed trade > H1; otherwise "the guard adds no value" is recorded.',
    // H4 runs on a filtered tick universe (only markets passing the guard).
    volumeGuard: H4_MIN_VOLUME_24H,
  },
];

const GRID = {
  swing_fade: { thresholdTicks: [800, 1000, 1300], spreadMax: [0.04, 0.06, 0.08], maxMinutes: [15, 30], maxEntry: [0.9, 0.95, 1] },
  swing_momentum: { thresholdTicks: [800, 1000, 1300], target: [0.10, 0.12, 0.15], maxMinutes: [30, 60], maxEntry: [0.9, 1] },
  liquid_payoff: { thresholdTicks: [800, 1000, 1300], target: [0.12, 0.15], maxMinutes: [120, 240] },
};

/** Verdict + pass battery, identical semantics to scripts/strategy/run-lab.mjs. */
function score({ base, boot, perm, folds, stress, feeStress }) {
  const foldsPositive = folds.filter((f) => f.realized_pnl > 0).length;
  const passes = {
    permutation_p_lt_0_05: perm.p_value < 0.05,
    bootstrap_ci_excludes_zero: boot.ci95[0] !== null && boot.ci95[0] > 0,
    positive_in_2_of_4_folds: foldsPositive >= 2,
    survives_2tick_slip: (stress.find((s) => s.slip_dollars === 0.02)?.realized_pnl ?? -Infinity) > 0,
    survives_1_5x_fees: (feeStress.find((s) => s.fee_multiplier === 1.5)?.realized_pnl ?? -Infinity) > 0,
  };
  const profitableAfterCosts = base.realized_pnl > 0;
  const verdict = base.trade_count === 0
    ? 'NOT TESTABLE — 0 trades passed the pre-registered rule on recorded data (data gap, not a profit verdict)'
    : profitableAfterCosts && Object.values(passes).every(Boolean)
      ? 'PROVISIONALLY SUPPORTED (small sample — forward testing required)'
      : profitableAfterCosts
        ? 'NOT ROBUST — positive in-sample but fails pre-registered robustness criteria'
        : 'NOT SUPPORTED — negative expected value after costs on recorded data';
  return { passes, foldsPositive, profitable_after_costs: profitableAfterCosts, verdict };
}

/**
 * Run the full battery for one hypothesis on one tick universe.
 * Deterministic given seed. Returns a plain JSON-serializable record.
 */
function testHypothesis(hyp, { ticks, metaByTicker, resByTicker, reps, seed }) {
  const mk = (t) => replay({ strategyKey: hyp.strategy, ticks: t, markets: metaByTicker, resolutions: resByTicker, resolutionMode: 'observed' });
  const base = mk(ticks);
  const baseNoRes = replay({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, resolutionMode: 'none' });

  const boot = bootstrapCI(base.closed_trades.map((t) => t.realized_pnl), { reps: 2000, seed });
  const perm = permutationTest({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, reps, seed: seed + 1 });
  const folds = walkForward({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, folds: 4, resolutionMode: 'observed' });

  const stress = [0.01, 0.02, 0.03].map((slip) => {
    const r = mk(stressTicks(ticks, slip));
    return { slip_dollars: slip, realized_pnl: r.realized_pnl, trades: r.trade_count, ending_equity: r.ending_equity };
  });
  const feeStress = [1.5, 2].map((mult) => {
    let pnl = base.realized_pnl;
    for (const t of base.closed_trades) pnl -= (mult - 1) * (Number(t.entry_fee_estimate || 0) + Number(t.fee || 0));
    return { fee_multiplier: mult, realized_pnl: pnl };
  });

  const grid = expandGrid(GRID[hyp.strategy]);
  const gridRows = grid.map((cell) => {
    const rr = replay({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, params: cell, resolutionMode: 'observed' });
    return {
      params: cell,
      trades: rr.trade_count,
      closed: rr.closed_trade_count,
      realized_pnl: rr.realized_pnl,
      win_rate: rr.win_rate,
      max_drawdown: rr.max_drawdown,
    };
  });
  const wfo = walkForwardOptimize({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, grid: GRID[hyp.strategy], folds: 4, resolutionMode: 'observed' });

  const trialSharpes = gridRows.map((row) => {
    const rets = [];
    const r = replay({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, params: row.params, resolutionMode: 'observed' });
    for (const t of r.closed_trades) {
      const cost = Number(t.quantity) * Number(t.entry_price) + Number(t.entry_fee_estimate || 0);
      if (cost > 0) rets.push(t.realized_pnl / cost);
    }
    const mean = rets.reduce((s, v) => s + v, 0) / (rets.length || 1);
    const sd = Math.sqrt(rets.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, rets.length - 1));
    return sd > 0 ? mean / sd : null;
  }).filter((v) => v !== null);
  const baseReturns = base.closed_trades.map((t) => {
    const cost = Number(t.quantity) * Number(t.entry_price) + Number(t.entry_fee_estimate || 0);
    return cost > 0 ? t.realized_pnl / cost : null;
  }).filter((v) => v !== null);
  const dsr = deflatedSharpe({ tradeReturns: baseReturns, trialSharpes });

  const scored = score({ base, boot, perm, folds, stress, feeStress });

  return {
    hypothesis: { id: hyp.id, name: hyp.name, claim: hyp.claim, falsify: hyp.falsify, volumeGuard: hyp.volumeGuard ?? null },
    base_run: {
      strategy: hyp.strategy,
      params: base.params,
      data_start: base.data_start,
      data_end: base.data_end,
      tick_count: base.tick_count,
      trade_count: base.trade_count,
      closed_trade_count: base.closed_trade_count,
      open_trade_count: base.open_trade_count,
      win_rate: base.win_rate,
      realized_pnl: base.realized_pnl,
      ending_equity: base.ending_equity,
      max_drawdown: base.max_drawdown,
    },
    conservative_no_resolution_run: { realized_pnl: baseNoRes.realized_pnl, trades: baseNoRes.trade_count },
    passes: scored.passes,
    profitable_after_costs: scored.profitable_after_costs,
    verdict: scored.verdict,
    robustness: {
      bootstrap: boot,
      permutation: perm,
      walk_forward_folds: folds,
      walk_forward_positive_folds: scored.foldsPositive,
      slip_stress: stress,
      fee_stress: feeStress,
      walk_forward_optimization: {
        oos: wfo.oos,
        oos_total_pnl: wfo.oos.reduce((s, f) => s + f.test_pnl, 0),
        hindsight_best: wfo.hindsight,
      },
      deflated_sharpe: dsr,
    },
    closed_trades: base.closed_trades.map((t) => ({
      ticker: t.ticker,
      topic: t.topic,
      event_ticker: t.event_ticker || null,
      side: t.side,
      entry_price: t.entry_price,
      quantity: t.quantity,
      opened_at: t.opened_at,
      exit_price: t.exit_price,
      exit_reason: t.reason,
      closed_at: t.at,
      realized_pnl: t.realized_pnl,
      kalshi_url: `https://kalshi.com/events/${t.event_ticker || ''}`,
    })),
    open_trades: base.open_trades.map((t) => ({
      ticker: t.ticker,
      topic: t.topic,
      event_ticker: t.event_ticker || null,
      side: t.side,
      entry_price: t.entry_price,
      quantity: t.quantity,
      opened_at: t.opened_at,
      kalshi_url: `https://kalshi.com/events/${t.event_ticker || ''}`,
    })),
    grid_rows: gridRows,
  };
}

/**
 * Full re-test. `state` and `markets` are parsed JSON values (no I/O here).
 * Returns { report, results } — report is JSON-serializable.
 */
export function runRetest({ state, markets, reps = 300, seed = 42 }) {
  const { ticks, metaByTicker, resByTicker } = ticksFromState(state, markets);

  // H4 universe: markets with a RECORDED 24h volume >= guard (missing => excluded).
  const volumeOf = (t) => Number(metaByTicker.get(t.ticker)?.volume_24h_fp);
  const ticksH4 = ticks.filter((t) => Number.isFinite(volumeOf(t)) && volumeOf(t) >= H4_MIN_VOLUME_24H);
  const guardedTickers = new Set(ticksH4.map((t) => t.ticker));
  for (const tk of guardedTickers) {
    const v = Number(metaByTicker.get(tk)?.volume_24h_fp);
    if (!(Number.isFinite(v) && v >= H4_MIN_VOLUME_24H)) throw new Error(`H4 guard violated for ${tk}`);
  }

  const results = [];
  for (const hyp of HYPOTHESES) {
    const universe = hyp.id === 'H4' ? ticksH4 : ticks;
    results.push(testHypothesis(hyp, { ticks: universe, metaByTicker, resByTicker, reps, seed }));
  }

  const h1 = results.find((r) => r.hypothesis.id === 'H1');
  const h2 = results.find((r) => r.hypothesis.id === 'H2');
  const h3 = results.find((r) => r.hypothesis.id === 'H3');
  const h4 = results.find((r) => r.hypothesis.id === 'H4');
  const meanOf = (r) => (r.base_run.closed_trade_count ? r.base_run.realized_pnl / r.base_run.closed_trade_count : null);

  const comparison = {
    h2_vs_h3_filter_adds_value: meanOf(h2) !== null && meanOf(h3) !== null ? meanOf(h3) > meanOf(h2) : null,
    h3_mean_pnl_per_closed_trade: meanOf(h3),
    h2_mean_pnl_per_closed_trade: meanOf(h2),
    h4_vs_h1_guard_adds_value: meanOf(h4) !== null && meanOf(h1) !== null ? meanOf(h4) > meanOf(h1) : null,
    h4_mean_pnl_per_closed_trade: meanOf(h4),
    h1_mean_pnl_per_closed_trade: meanOf(h1),
    caveat: 'Per-trade means on small samples; read the bootstrap CIs before drawing conclusions.',
  };

  const wfoCandidates = results.flatMap((r) => {
    const wfo = r.robustness.walk_forward_optimization;
    const oosPositive = wfo.oos.filter((f) => f.test_pnl > 0).length;
    const oosTotal = wfo.oos.reduce((s, f) => s + f.test_pnl, 0);
    if (wfo.oos.length && oosTotal > 0 && oosPositive >= 2) {
      return [{
        hypothesis_id: r.hypothesis.id,
        strategy: r.base_run.strategy,
        params: wfo.oos[wfo.oos.length - 1].chosen_params,
        oos_total_pnl: oosTotal,
        oos_positive_folds: oosPositive,
        oos_folds: wfo.oos.length,
        caveat: 'Walk-forward selection on a days-long DEMO sample; provisional until forward demo fills confirm.',
      }];
    }
    return [];
  });

  const anySupported = results.some((r) => r.verdict.startsWith('PROVISIONALLY SUPPORTED'));

  const report = {
    session: '98f46c26',
    lab_version: LAB_VERSION,
    generated_at: new Date().toISOString(),
    seed,
    reps,
    preregistration: {
      h1_h3: 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/data/strategy-lab/HYPOTHESIS.md',
      h4: 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/docs/session-98f46c26/H4-preregistration.md',
      h4_commit: '5bc420a8628143007aa9055b60eec56c7a6ada14 (committed before first run)',
    },
    dataset: {
      ticks: ticks.length,
      ticks_h4_universe: ticksH4.length,
      markets: metaByTicker.size,
      markets_in_h4_universe: guardedTickers.size,
      resolutions: resByTicker.size,
      tick_range: ticks.length ? [ticks[0].observed_at, ticks[ticks.length - 1].observed_at] : [null, null],
      tick_shape: 'merged REST observation + official hourly candle closes per market, [ts, last, yes_bid, yes_ask]',
      h4_guard: `recorded volume24h >= ${H4_MIN_VOLUME_24H} contracts; missing volume excluded`,
      sources: {
        state: 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/data/live/engine-state.json',
        markets: 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/data/live/markets.json',
        candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
        markets_doc: 'https://docs.kalshi.com/api-reference/market/get-markets',
        fees: 'https://docs.kalshi.com/getting_started/fee_rounding',
        demo_env: 'https://docs.kalshi.com/getting_started/demo_env',
      },
    },
    results,
    comparison,
    wfo_forward_test_candidates: wfoCandidates,
    headline: anySupported
      ? 'At least one hypothesis is PROVISIONALLY SUPPORTED on recorded DEMO data — forward demo fills must confirm before any profitability claim.'
      : 'No hypothesis passes all pre-registered falsification criteria on the latest recorded DEMO data — profitability remains NOT DEMONSTRATED.',
    meta: {
      falsification_criteria: 'data/strategy-lab/HYPOTHESIS.md (H1–H3) + docs/session-98f46c26/H4-preregistration.md (H4)',
      limitations: [
        'Recorded REST observations + official hourly candlesticks only — no second-level trade tape (F-06).',
        'Sample is days of DEMO data; demo volumes include test artifacts (D-R7).',
        'Walk-forward folds reset positions at boundaries (conservative).',
        'H4 volume guard uses the snapshot field; markets missing volume are excluded (never inferred).',
        'Multiple testing across H1–H4; DSR rows report selection risk.',
        'Not financial advice; Kalshi demo environment (mock funds).',
      ],
    },
  };
  return { report, results };
}

// ---- CLI ----
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
  };
  const reps = Math.max(50, parseInt(arg('reps', '300'), 10) || 300);
  const seed = parseInt(arg('seed', '42'), 10) || 42;
  const quiet = process.argv.includes('--quiet');
  const log = (...a) => { if (!quiet) console.log(...a); };

  const state = JSON.parse(readFileSync(path.join(ROOT, 'data/live/engine-state.json'), 'utf8'));
  const markets = JSON.parse(readFileSync(path.join(ROOT, 'data/live/markets.json'), 'utf8'));
  log(`[retest] ticks dataset loaded; reps=${reps} seed=${seed}`);
  const { report } = runRetest({ state, markets, reps, seed });
  log(`[retest] dataset: ticks=${report.dataset.ticks} (H4 universe ${report.dataset.ticks_h4_universe}) markets=${report.dataset.markets} resolutions=${report.dataset.resolutions}`);
  for (const r of report.results) {
    log(`  ${r.hypothesis.id}: pnl=${Number(r.base_run.realized_pnl).toFixed(2)} trades=${r.base_run.trade_count} closed=${r.base_run.closed_trade_count} perm_p=${r.robustness.permutation.p_value.toFixed(3)} verdict=${r.verdict.slice(0, 48)}`);
  }
  log(`[retest] comparison: h4_guard_adds_value=${report.comparison.h4_vs_h1_guard_adds_value} h3_filter_adds_value=${report.comparison.h2_vs_h3_filter_adds_value}`);
  log(`[retest] headline: ${report.headline}`);

  const outDir = path.join(ROOT, 'docs/session-98f46c26/data');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'retest.json'), JSON.stringify(report, null, 2));
  log(`[retest] wrote ${path.join(outDir, 'retest.json')}`);
}
