#!/usr/bin/env node
/**
 * Robustness Lab runner — session 3bd8709b.
 *
 * Reads ONLY committed, official-source data:
 *   docs/strategy-lab/data/history-dataset.json  (Kalshi DEMO candlesticks of
 *     settled markets; https://docs.kalshi.com/api-reference/market/get-market-candlesticks)
 *   docs/strategy-lab/data/report.json           (dataset date window metadata)
 * Scores the pre-registered hypotheses in scripts/robustness-lab/HYPOTHESIS.md
 * (committed at 835b68e BEFORE this runner first executed) and writes:
 *   data/session-3bd8709b/robustness-lab.json  — full machine-readable results
 * Deterministic: seeded RNGs, no network, no clock dependence beyond generated_at.
 *
 * Usage: node scripts/robustness-lab/lab.mjs [--quiet]
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LAB_VERSION, CONTRACTS, R1, R2R3,
  validBars, buildTrades, sumPnl, eventBootstrap, sideFlipPermutation, randomTimePlacebo,
  timeFolds, costStress, byTopic, verdictOf, sharpeOf, tradePnl,
} from './core.mjs';
import { deflatedSharpe } from '../strategy/lab-core.mjs';
import { FEE_SCHEDULE_URL, FEE_EFFECTIVE_DATE } from '../strategy-lab/fees.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const QUIET = process.argv.includes('--quiet');
const log = (...a) => { if (!QUIET) console.log(...a); };

const DATASET_PATH = path.join(ROOT, 'docs/strategy-lab/data/history-dataset.json');
const OUT_DIR = path.join(ROOT, 'data/session-3bd8709b');
const OUT_PATH = path.join(OUT_DIR, 'robustness-lab.json');
const PREREG_COMMIT = '835b68ee98b39ab3bbe44b6582355b64db96c40a';

const dataset = JSON.parse(readFileSync(DATASET_PATH, 'utf8'));
const markets = (dataset.markets || []).filter((m) => m && (m.result === 'yes' || m.result === 'no'));
const settled = markets.length;

const REPS = { permutation: 2000, bootstrap: 2000, placebo: 2000 };
const SEEDS = { permutation: 7, bootstrap: 42, placebo: 11 };

const barCounts = { total: 0, valid: 0 };
for (const m of markets) {
  barCounts.total += (m.bars || []).length;
  barCounts.valid += validBars(m).length;
}

function score(hypothesis, { mode = 'primary' } = {}) {
  const { trades, events } = buildTrades(markets, hypothesis, { mode });
  const n = trades.length;
  const nEvents = events.length;
  const totalPnl = sumPnl(trades);
  const power = { n, n_events: nEvents, ok: n >= 30 && nEvents >= 20, rule: 'n >= 30 trades AND >= 20 distinct event_ticker' };
  const boot = eventBootstrap(trades, { reps: REPS.bootstrap, seed: SEEDS.bootstrap });
  const perm = hypothesis === 'R1'
    ? randomTimePlacebo(markets, trades, { reps: REPS.placebo, seed: SEEDS.placebo })
    : sideFlipPermutation(trades, { reps: REPS.permutation, seed: SEEDS.permutation });
  const folds = timeFolds(trades, 4);
  const positiveFolds = folds.filter((f) => f.pnl > 0).length;
  const slipPnl = costStress(trades, 0.02, 1);
  const feePnl = costStress(trades, 0, 1.5);
  const gates = {
    permutation: perm.p_value < 0.05,
    bootstrap: boot.ci95[0] !== null && boot.ci95[0] > 0,
    walk_forward: positiveFolds >= 2,
    cost_stress: slipPnl > 0,
    fee_stress: feePnl > 0,
  };
  const verdict = verdictOf({ power, gates, totalPnl });
  const wins = trades.filter((t) => t.pnl > 0).length;
  const avgEntry = n ? Math.round((trades.reduce((s, t) => s + t.entry_price, 0) / n) * 1e4) / 1e4 : null;
  const avgFee = n ? Math.round((trades.reduce((s, t) => s + t.fee, 0) / n) * 1e4) / 1e4 : null;
  return {
    hypothesis,
    mode,
    verdict,
    total_pnl: totalPnl,
    mean_pnl: n ? Math.round((totalPnl / n) * 1e4) / 1e4 : null,
    n,
    n_events: nEvents,
    wins,
    win_rate: n ? Math.round((wins / n) * 1e4) / 1e4 : null,
    avg_entry_price: avgEntry,
    avg_fee_per_trade: avgFee,
    power,
    gates,
    permutation: perm,
    bootstrap: boot,
    folds,
    positive_folds: positiveFolds,
    stress: { slip_0_02_pnl: slipPnl, fee_x1_5_pnl: feePnl },
    by_topic: byTopic(trades),
    trades: trades.map((t) => ({
      ticker: t.ticker, event_ticker: t.event_ticker, topic: t.topic, side: t.side,
      result: t.result, entry_price: t.entry_price, fee: t.fee, pnl: t.pnl,
      signal_ts: t.signal_ts, settlement_ts: t.settlement_ts,
      ...(t.move !== undefined ? { move: t.move, direction: t.direction } : {}),
      ...(t.spread !== undefined ? { spread: t.spread } : {}),
    })),
  };
}

const results = {
  R1: score('R1'),
  R2: score('R2'),
  R3: score('R3'),
  R2_all: score('R2', { mode: 'all' }),
  R3_all: score('R3', { mode: 'all' }),
};

// Deflated Sharpe (reported, not gating): trials = 3 hypotheses × 2 stressed variants
const trialSharpes = [];
const primaryReturns = [];
for (const key of ['R1', 'R2', 'R3']) {
  const r = results[key];
  const sh = sharpeOf(r.trades.map((t) => ({ ...t, entry_price: t.entry_price })));
  if (sh) {
    trialSharpes.push(sh.sharpe);
    primaryReturns.push(...sh.returns);
  }
  for (const stressKey of ['slip_0_02_pnl', 'fee_x1_5_pnl']) {
    const stressed = r.trades.map((t) => {
      const slip = stressKey === 'slip_0_02_pnl' ? 0.02 : 0;
      const feeMult = stressKey === 'fee_x1_5_pnl' ? 1.5 : 1;
      return { ...t, pnl: tradePnl({ entryPrice: t.entry_price, result: t.result, side: t.side, seriesTicker: t.ticker.replace(/-.*$/, ''), slip, feeMult }).pnl };
    });
    const sh = sharpeOf(stressed);
    if (sh) trialSharpes.push(sh.sharpe);
  }
}
const dsr = deflatedSharpe({ tradeReturns: primaryReturns, trialSharpes });

const out = {
  lab_version: LAB_VERSION,
  generated_at: new Date().toISOString(),
  environment: 'Kalshi DEMO (mock funds) — https://docs.kalshi.com/getting_started/demo_env',
  preregistration: {
    hypothesis_file: 'scripts/robustness-lab/HYPOTHESIS.md',
    committed_before_first_run: PREREG_COMMIT,
    note: 'HYPOTHESIS.md was committed in 835b68e before lab.mjs was executed for the first time; the rules and verdict logic cannot change at run time.',
  },
  dataset: {
    source: 'docs/strategy-lab/data/history-dataset.json',
    collected_at: dataset.collectedAt,
    api_base: dataset.apiBase,
    settled_markets: settled,
    total_markets_in_file: (dataset.markets || []).length,
    bars_total: barCounts.total,
    bars_valid: barCounts.valid,
    earliest_settlement: dataset.stats && dataset.stats.earliestSettlementIso,
    latest_settlement: dataset.stats && dataset.stats.latestSettlementIso,
    source_docs: dataset.sourceDocs || [],
  },
  parameters: {
    contracts_per_trade: CONTRACTS,
    R1, R2R3,
    reps: REPS,
    seeds: SEEDS,
    fee_schedule: { url: FEE_SCHEDULE_URL, effective: FEE_EFFECTIVE_DATE, calculator: 'scripts/strategy-lab/fees.mjs', settlement_fee: 0, rounding: 'cent' },
    settlement: 'hold to resolution; YES pays 1, NO pays 0; per-trade P&L = contracts*(payout - entry) - taker fee',
  },
  verdicts: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.verdict])),
  results,
  deflated_sharpe: {
    ...dsr,
    note: 'Reported only; the sample is far below what the DSR needs for a hard verdict (pre-declared limitation).',
  },
  limitations: [
    'Hourly/1-minute bar-end quotes; the executable quote at signal time may differ from the bar close.',
    'Hold-to-resolution only: no 15/30-minute time stops (not representable with hourly bars).',
    'Demo exchange data (mock funds). One week of settled contracts; small N; the power gate may fail.',
    'Selection of markets is the collector\'s (candidate sweep) and is taken as given.',
    'Trades in the same event_ticker are correlated; the bootstrap resamples events, not trades.',
  ],
};

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT_PATH, JSON.stringify(out, null, 2));
log(`[robustness-lab] settled=${settled} bars=${barCounts.valid}/${barCounts.total} -> ${path.relative(ROOT, OUT_PATH)}`);
for (const key of ['R1', 'R2', 'R3', 'R2_all', 'R3_all']) {
  const r = results[key];
  log(`  ${key.padEnd(6)} ${String(r.verdict).padEnd(22)} n=${r.n} events=${r.n_events} pnl=${r.total_pnl} mean=${r.mean_pnl} p=${r.permutation.p_value} ci95=[${r.bootstrap.ci95.join(', ')}] folds+=${r.positive_folds}/4 slip=${r.stress.slip_0_02_pnl} fee1.5x=${r.stress.fee_x1_5_pnl}`);
}
