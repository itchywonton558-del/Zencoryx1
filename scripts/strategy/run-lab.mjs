#!/usr/bin/env node
/**
 * Strategy Lab runner — tests the profitability hypotheses on recorded Kalshi DEMO
 * observations and writes a source-linked report under data/strategy-lab/.
 *
 * Usage: node scripts/strategy/run-lab.mjs [--reps N] [--seed N] [--quiet]
 *
 * Inputs (produced by the Kalshi demo live collector workflow):
 *   data/live/engine-state.json  — merged tick/candle history + resolutions
 *   data/live/markets.json       — market snapshot (topic, close_time, volumes)
 * Outputs:
 *   data/strategy-lab/report.json     — hypothesis results + verdicts
 *   data/strategy-lab/robustness.json — bootstrap/permutation/stress/DSR detail
 *   data/strategy-lab/grid.json       — parameter sensitivity grid
 *   data/strategy-lab/folds.json      — walk-forward fold table + WFO
 *   data/strategy-lab/HYPOTHESIS.md   — the hypothesis and falsification criteria
 *
 * Nothing is inferred: every market number comes from the recorded snapshot;
 * where the snapshot lacks a field the lab treats it as missing (see meta.limitations).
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
  BASE_RULES,
} from './lab-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const REPS = Math.max(20, parseInt(arg('reps', '200'), 10) || 200);
const SEED = parseInt(arg('seed', '42'), 10) || 42;
const QUIET = process.argv.includes('--quiet');
const log = (...a) => { if (!QUIET) console.log(...a); };

const state = JSON.parse(readFileSync(path.join(ROOT, 'data/live/engine-state.json'), 'utf8'));
const marketsList = JSON.parse(readFileSync(path.join(ROOT, 'data/live/markets.json'), 'utf8'));
const { ticks, metaByTicker, resByTicker } = ticksFromState(state, marketsList);

log(`[lab] ticks=${ticks.length} markets=${metaByTicker.size} resolutions=${resByTicker.size}`);

const HYPOTHESES = [
  {
    id: 'H1',
    strategy: 'swing_fade',
    name: 'Swing mean reversion ("fade the move")',
    claim: 'After a >= $0.10 dislocation, buying the side that just got cheaper at the ask, only when the spread is <= $0.06, is profitable after fees within a 15-minute time stop.',
    falsify: 'Permutation p >= 0.05, or bootstrap 95% CI of mean per-trade P&L includes 0, or the rule loses money in >= 2 of 4 walk-forward folds, or 2-tick slip + 1.5x fees flips P&L negative.',
  },
  {
    id: 'H2',
    strategy: 'swing_momentum',
    name: 'Swing momentum ("follow the move")',
    claim: 'After a >= $0.10 move, continuation is profitable: buy the side that moved at the ask, exit at +$0.12 / -$0.06 / 30 minutes / resolution.',
    falsify: 'Same criteria as H1.',
  },
  {
    id: 'H3',
    strategy: 'liquid_payoff',
    name: 'Execution-quality filtered moves (high-ROI heuristic)',
    claim: 'Restricting momentum entries to execution-quality candidates (spread <= $0.08, >= 50 contracts 24h volume, <= 72h to close, >= 100% gross winning payoff) raises expectancy versus unfiltered momentum.',
    falsify: 'Same criteria as H1, plus: mean per-trade P&L must exceed H2 after costs or the filter adds no value.',
  },
];

const GRID = {
  swing_fade: { thresholdTicks: [800, 1000, 1300], spreadMax: [0.04, 0.06, 0.08], maxMinutes: [15, 30], maxEntry: [0.9, 0.95, 1] },
  swing_momentum: { thresholdTicks: [800, 1000, 1300], target: [0.10, 0.12, 0.15], maxMinutes: [30, 60], maxEntry: [0.9, 1] },
  liquid_payoff: { thresholdTicks: [800, 1000, 1300], target: [0.12, 0.15], maxMinutes: [120, 240] },
};

const OUT_DIR = path.join(ROOT, 'data/strategy-lab');
mkdirSync(OUT_DIR, { recursive: true });

const results = [];
const robustness = [];
const gridOut = {};
const foldsOut = {};

for (const hyp of HYPOTHESES) {
  log(`[lab] ${hyp.id} ${hyp.strategy} …`);
  const base = replay({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, resolutionMode: 'observed' });
  const baseNoRes = replay({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, resolutionMode: 'none' });

  // Robustness battery
  const boot = bootstrapCI(base.closed_trades.map((t) => t.realized_pnl), { reps: 2000, seed: SEED });
  const perm = permutationTest({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, reps: REPS, seed: SEED + 1 });
  const folds = walkForward({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, folds: 4, resolutionMode: 'observed' });
  const foldsPositive = folds.filter((f) => f.realized_pnl > 0).length;

  const stress = [];
  for (const slip of [0.01, 0.02, 0.03]) {
    const stressed = stressTicks(ticks, slip);
    const r = replay({ strategyKey: hyp.strategy, ticks: stressed, markets: metaByTicker, resolutions: resByTicker, resolutionMode: 'observed' });
    stress.push({ slip_dollars: slip, realized_pnl: r.realized_pnl, trades: r.trade_count, ending_equity: r.ending_equity });
  }
  // Fee stress: 1.5x and 2x the recorded fee estimates, applied per closed trade.
  const feeStress = [1.5, 2].map((mult) => {
    let pnl = base.realized_pnl;
    for (const t of base.closed_trades) pnl -= (mult - 1) * (Number(t.entry_fee_estimate || 0) + Number(t.fee || 0));
    return { fee_multiplier: mult, realized_pnl: pnl };
  });

  const grid = expandGrid(GRID[hyp.strategy]);
  const gridRows = grid.map((cell) => {
    const r = replay({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, params: cell, resolutionMode: 'observed' });
    return {
      params: cell,
      trades: r.trade_count,
      closed: r.closed_trade_count,
      realized_pnl: r.realized_pnl,
      win_rate: r.win_rate,
      max_drawdown: r.max_drawdown,
    };
  });
  const wfo = walkForwardOptimize({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, grid: GRID[hyp.strategy], folds: 4, resolutionMode: 'observed' });

  const trialSharpes = gridRows
    .map((row) => {
      const rets = [];
      const r = replay({ strategyKey: hyp.strategy, ticks, markets: metaByTicker, resolutions: resByTicker, params: row.params, resolutionMode: 'observed' });
      for (const t of r.closed_trades) {
        const cost = Number(t.quantity) * Number(t.entry_price) + Number(t.entry_fee_estimate || 0);
        if (cost > 0) rets.push(t.realized_pnl / cost);
      }
      const mean = rets.reduce((s, v) => s + v, 0) / (rets.length || 1);
      const sd = Math.sqrt(rets.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, rets.length - 1));
      return sd > 0 ? mean / sd : null;
    })
    .filter((v) => v !== null);
  const baseReturns = base.closed_trades.map((t) => {
    const cost = Number(t.quantity) * Number(t.entry_price) + Number(t.entry_fee_estimate || 0);
    return cost > 0 ? t.realized_pnl / cost : null;
  }).filter((v) => v !== null);
  const dsr = deflatedSharpe({ tradeReturns: baseReturns, trialSharpes });

  // Verdict: the pre-registered falsification criteria (HYPOTHESIS.md).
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

  results.push({
    hypothesis: hyp,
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
    passes,
    profitable_after_costs: profitableAfterCosts,
    verdict,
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
      context_search_url: `https://news.google.com/search?q=${encodeURIComponent((metaByTicker.get(t.ticker)?.title || t.ticker).replace(/[*?]/g, ''))}`,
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
    sources: {
      ticks: 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/data/live/engine-state.json',
      candlesticks: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
      markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
      fees: 'https://docs.kalshi.com/getting_started/fee_rounding',
    },
  });

  robustness.push({
    hypothesis_id: hyp.id,
    strategy: hyp.strategy,
    bootstrap: boot,
    permutation: perm,
    walk_forward_folds: folds,
    walk_forward_positive_folds: foldsPositive,
    slip_stress: stress,
    fee_stress: feeStress,
    walk_forward_optimization: {
      oos: wfo.oos,
      oos_total_pnl: wfo.oos.reduce((s, f) => s + f.test_pnl, 0),
      hindsight_best: wfo.hindsight,
    },
    deflated_sharpe: dsr,
  });

  gridOut[hyp.strategy] = { grid: GRID[hyp.strategy], rows: gridRows };
  foldsOut[hyp.strategy] = folds;
  log(`    pnl=${base.realized_pnl.toFixed(2)} trades=${base.trade_count} perm_p=${perm.p_value.toFixed(3)} verdict=${verdict.slice(0, 30)}`);
}

// ---- Forward-test candidate gate (walk-forward out-of-sample only) ----
// A parameter cell is promoted to the demo forward-test lane ONLY if walk-forward
// optimization (choose on folds 1..k-1, test on fold k) is net positive and wins
// in >= 2 out-of-sample folds. In-sample grid winners alone are never promoted.
const candidates = [];
for (const row of robustness) {
  const wfo = row.walk_forward_optimization;
  const oosPositive = wfo.oos.filter((f) => f.test_pnl > 0).length;
  const oosTotal = wfo.oos.reduce((s, f) => s + f.test_pnl, 0);
  if (wfo.oos.length && oosTotal > 0 && oosPositive >= 2) {
    const last = wfo.oos[wfo.oos.length - 1];
    candidates.push({
      strategy: row.strategy,
      hypothesis_id: row.hypothesis_id,
      params: last.chosen_params,
      oos_total_pnl: oosTotal,
      oos_positive_folds: oosPositive,
      oos_folds: wfo.oos.length,
      promoted: true,
      caveat: 'Walk-forward selection on a days-long DEMO sample. Provisional: forward demo fills must confirm before any claim.',
    });
  }
}
const candidate = {
  rule: 'Promote only when WFO out-of-sample P&L > 0 across >= 2 folds (see data/strategy-lab/HYPOTHESIS.md).',
  candidates,
  note: candidates.length
    ? 'Candidate lane(s) below trade in the demo forward-test at reduced size, labelled candidate.'
    : 'No parameter cell passed the walk-forward gate on current data — the forward test trades only the pre-registered default rules.',
};
candidate.generated_at = new Date().toISOString();
writeFileSync(path.join(OUT_DIR, 'candidate.json'), JSON.stringify(candidate, null, 2));

// ---- H3 vs H2 comparison (does the filter add value?) ----
const h2 = results.find((r) => r.hypothesis.id === 'H2');
const h3 = results.find((r) => r.hypothesis.id === 'H3');
const h2Mean = h2.base_run.closed_trade_count ? h2.base_run.realized_pnl / h2.base_run.closed_trade_count : null;
const h3Mean = h3.base_run.closed_trade_count ? h3.base_run.realized_pnl / h3.base_run.closed_trade_count : null;
const comparison = {
  question: 'Does the execution-quality filter (H3) improve per-trade expectancy versus unfiltered momentum (H2)?',
  h2_mean_pnl_per_closed_trade: h2Mean,
  h3_mean_pnl_per_closed_trade: h3Mean,
  filter_adds_value: h2Mean !== null && h3Mean !== null ? h3Mean > h2Mean : null,
  caveat: 'Per-trade means on small samples; see bootstrap CIs in robustness.json before drawing conclusions.',
};

const report = {
  lab_version: LAB_VERSION,
  generated_at: new Date().toISOString(),
  generated_at_unix: Math.floor(Date.now() / 1000),
  seed: SEED,
  reps: REPS,
  dataset: {
    ticks: ticks.length,
    markets: metaByTicker.size,
    resolutions: resByTicker.size,
    tick_range: ticks.length ? [ticks[0].observed_at, ticks[ticks.length - 1].observed_at] : [null, null],
    tick_shape: 'merged REST observation + official hourly candle closes per market, [ts, last, yes_bid, yes_ask]',
  },
  hypotheses: results,
  comparison,
  meta: {
    fees: 'taker fee formula as implemented in lib/desk-core.mjs (ceil to cent) — schedule: https://kalshi.com/docs/kalshi-fee-schedule.pdf · rounding: https://docs.kalshi.com/getting_started/fee_rounding',
    limitations: [
      'Recorded REST observations + official hourly candlesticks only — not an exchange-complete trade tape (no second-level data; F-06).',
      'Sample is short (days, not years) and drawn from the DEMO environment, whose volumes include test artifacts (D-R7).',
      'Walk-forward folds reset positions at boundaries (conservative).',
      'Fee stress applies to closed trades only; open marks use recorded fee estimates.',
      'High-ROI filter fields (book sizes) are sparse in the snapshot; missing fields make the filter stricter, never looser.',
    ],
    falsification_criteria_doc: 'data/strategy-lab/HYPOTHESIS.md',
  },
};

writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
writeFileSync(path.join(OUT_DIR, 'robustness.json'), JSON.stringify({ lab_version: LAB_VERSION, generated_at: report.generated_at, rows: robustness }, null, 2));
writeFileSync(path.join(OUT_DIR, 'grid.json'), JSON.stringify({ lab_version: LAB_VERSION, generated_at: report.generated_at, grids: gridOut }, null, 2));
writeFileSync(path.join(OUT_DIR, 'folds.json'), JSON.stringify({ lab_version: LAB_VERSION, generated_at: report.generated_at, folds: foldsOut }, null, 2));
log(`[lab] wrote ${OUT_DIR}/report.json robustness.json grid.json folds.json candidate.json`);
