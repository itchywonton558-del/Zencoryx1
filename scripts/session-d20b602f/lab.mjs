// Session d20b602f — pre-registered candidate lab (H-D-1 / H-D-2).
// Rules are frozen in scripts/session-d20b602f/HYPOTHESIS.md; this runner
// embeds exactly those constants, hashes its inputs, and computes every gate
// and verdict from the trade rows. No verdict is hand-written.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OFFICIAL_SOURCES,
  bootstrapMeanCI,
  feeMultiplierFor,
  mean,
  mulberry32,
  permutationP,
  round4,
  sha256Hex,
  takerFee,
  nowIso,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = path.join(ROOT, 'data', 'session-d20b602f');

// ---- frozen constants (HYPOTHESIS.md) ----
const SEEDS = { lab: 20261218, bootstrap: 20261219, permutation: 20261220, placebo: 20261221 };
const K = 4;
const MIN_MOVE = 0.12;
const BAND_LO = 0.20;
const BAND_HI = 0.80;
const WINDOW_START_OFFSET = 86400; // final 24h
const WINDOW_END_OFFSET = 1800; // exclude last 30 minutes
const MIN_BARS = 6;
const SPLIT_FLOOR = -0.02;
const MIN_N = 30;

const DATASET_REL = 'docs/strategy-lab/data/history-dataset.json';
const HYP_REL = 'scripts/session-d20b602f/HYPOTHESIS.md';
const datasetText = fs.readFileSync(path.join(ROOT, DATASET_REL), 'utf8');
const hypText = fs.readFileSync(path.join(ROOT, HYP_REL), 'utf8');
const dataset = JSON.parse(datasetText);

function yesEntryFromBar(bar) {
  if (typeof bar.ask === 'number' && bar.ask > 0 && bar.ask < 1) return { price: bar.ask, basis: 'bar ask' };
  if (typeof bar.c === 'number' && bar.c > 0 && bar.c < 1) return { price: bar.c, basis: 'bar close' };
  return null;
}
function noEntryFromBar(bar) {
  if (typeof bar.bid === 'number' && bar.bid > 0 && bar.bid < 1) return { price: round4(1 - bar.bid), basis: '1 - bar bid' };
  if (typeof bar.c === 'number' && bar.c > 0 && bar.c < 1) return { price: round4(1 - bar.c), basis: '1 - bar close' };
  return null;
}

function driftAt(bars, i) {
  // strict monotonic K-bar run ending at index i; returns 'up' | 'down' | null
  if (i - (K - 1) < 0) return null;
  let up = true;
  let down = true;
  for (let j = i - (K - 2); j <= i; j++) {
    const a = bars[j - 1].c;
    const b = bars[j].c;
    if (!(b > a)) up = false;
    if (!(b < a)) down = false;
  }
  const move = Math.abs(bars[i].c - bars[i - (K - 1)].c);
  if (move < MIN_MOVE - 1e-12) return null;
  if (up && !down) return { dir: 'up', move: round4(move) };
  if (down && !up) return { dir: 'down', move: round4(move) };
  return null;
}

function makeTrade(market, bar, side, entry, extra = {}) {
  const { multiplier, source: msrc } = feeMultiplierFor(market.series_ticker);
  const fee = takerFee(entry.price, 1, multiplier);
  const result = market.result; // 'yes' | 'no'
  const payout = result === side ? 1 : 0;
  const net = round4(payout - entry.price - fee);
  const drift = extra.drift || null;
  return {
    hypothesis: extra.hypothesis || 'H-D-1',
    category: 'momentum',
    ticker: market.ticker,
    event_ticker: market.event_ticker,
    series_ticker: market.series_ticker,
    topic: market.topic,
    title: market.title,
    side,
    entry: entry.price,
    entry_basis: entry.basis,
    trigger_ts: bar.t,
    trigger_iso: new Date(bar.t * 1000).toISOString(),
    fee,
    fee_multiplier: multiplier,
    fee_multiplier_source: msrc,
    result,
    payout,
    net,
    outcome: net > 0 ? 'win' : (net < 0 ? 'loss' : 'flat'),
    settle_iso: market.settlement_iso ?? null,
    kalshi_url: market.kalshi_url ?? null,
    source_url: market.api_url ?? null,
    reasoning: `${extra.hypothesis || 'H-D-1'} near-expiry drift continuation: ` +
      (drift ? `${drift.dir === 'up' ? 'rising' : 'falling'} strict ${K}-bar run (${drift.move >= 0 ? '+' : ''}${drift.move})` : `${side.toUpperCase()} side at selected bar`) +
      ` in final 24h, close ${bar.c.toFixed(2)} in [${BAND_LO},${BAND_HI}]; enter ${side.toUpperCase()} at ${entry.price} (${entry.basis}), hold to resolution; result '${result}' → ${net >= 0 ? '+' : ''}${net}/contract after fee ${fee}`,
    exit_reasoning: 'held to resolution (payout $1/$0)',
  };
}

function buildUniverse(markets) {
  const universe = [];
  for (const m of markets) {
    if (!['yes', 'no'].includes(m.result)) continue;
    if (typeof m.close_ts !== 'number') continue;
    const bars = (m.bars || [])
      .filter((b) => typeof b.t === 'number' && typeof b.c === 'number' && b.c > 0 && b.c < 1)
      .sort((a, b) => a.t - b.t);
    if (bars.length < MIN_BARS) continue;
    const wStart = m.close_ts - WINDOW_START_OFFSET;
    const wEnd = m.close_ts - WINDOW_END_OFFSET;
    universe.push({ m, bars, wStart, wEnd });
  }
  return universe;
}

function runStrategy(universe, { hypothesis, topics = null, rngPlacebo }) {
  const trades = [];
  const placeboTrades = [];
  let excluded = { no_qualifying_trigger: 0, no_window_bars: 0, no_entry: 0 };

  for (const { m, bars, wStart, wEnd } of universe) {
    if (topics && !topics.includes(m.topic)) continue;
    const windowIdx = [];
    bars.forEach((b, i) => {
      if (b.t >= wStart && b.t <= wEnd) windowIdx.push(i);
    });
    if (!windowIdx.length) {
      excluded.no_window_bars += 1;
      continue;
    }

    // primary: LAST qualifying index
    let chosen = null;
    for (const i of windowIdx) {
      const d = driftAt(bars, i);
      if (!d) continue;
      if (bars[i].c < BAND_LO - 1e-12 || bars[i].c > BAND_HI + 1e-12) continue;
      chosen = { i, d };
    }
    if (chosen) {
      const side = chosen.d.dir === 'up' ? 'yes' : 'no';
      const entry = side === 'yes' ? yesEntryFromBar(bars[chosen.i]) : noEntryFromBar(bars[chosen.i]);
      if (!entry) excluded.no_entry += 1;
      else trades.push(makeTrade(m, bars[chosen.i], side, entry, { drift: chosen.d, hypothesis }));
    } else {
      excluded.no_qualifying_trigger += 1;
    }

    // placebo: seeded uniform random bar in the same window
    const j = windowIdx[Math.floor(rngPlacebo() * windowIdx.length)];
    const pd = driftAt(bars, j);
    let pSide;
    if (pd) pSide = pd.dir === 'up' ? 'yes' : 'no';
    else pSide = rngPlacebo() < 0.5 ? 'yes' : 'no';
    const pEntry = pSide === 'yes' ? yesEntryFromBar(bars[j]) : noEntryFromBar(bars[j]);
    if (pEntry) {
      placeboTrades.push(makeTrade(m, bars[j], pSide, pEntry, { hypothesis: `${hypothesis}-placebo` }));
    }
  }
  return { trades, placeboTrades, excluded };
}

function gatesFor(trades, placeboTrades, seedBase) {
  const settled = trades.filter((t) => typeof t.net === 'number');
  const nets = settled.map((t) => t.net);
  const meanNet = settled.length ? round4(mean(nets)) : null;

  // G1
  const g1 = meanNet !== null && meanNet > 0;

  // G2 permutation on side-randomization
  const perm = permutationP(
    settled.map((t) => ({
      entryYes: t.side === 'yes' ? t.entry : round4(1 - t.entry),
      result: t.result,
      actualSide: t.side,
    })),
    seedBase.permutation,
    500,
  );
  const g2 = perm.p !== null && perm.p < 0.05;

  // G3 fee stress 2x
  const stressed = settled.map((t) => round4(t.payout - t.entry - t.fee * 2));
  const meanStressed = stressed.length ? round4(mean(stressed)) : null;
  const g3 = meanStressed !== null && meanStressed > 0;

  // G4 split-half by settle date
  const sorted = [...settled].sort((a, b) => String(a.settle_iso).localeCompare(String(b.settle_iso)));
  const half = Math.floor(sorted.length / 2);
  const first = sorted.slice(0, half);
  const second = sorted.slice(half);
  const firstMean = first.length ? round4(mean(first.map((t) => t.net))) : null;
  const secondMean = second.length ? round4(mean(second.map((t) => t.net))) : null;
  const g4 = sorted.length >= 2 && firstMean > SPLIT_FLOOR && secondMean > SPLIT_FLOOR;

  // G5 sample size
  const g5 = settled.length >= MIN_N;

  // G6 placebo
  const pSettled = placeboTrades.filter((t) => typeof t.net === 'number');
  const placeboMean = pSettled.length ? round4(mean(pSettled.map((t) => t.net))) : null;
  const g6 = placeboMean !== null && meanNet !== null && placeboMean <= meanNet;

  let verdict;
  if (!g1) verdict = 'NOT SUPPORTED';
  else if (!(g2 && g3 && g4 && g6)) verdict = 'NOT ROBUST';
  else if (!g5) verdict = 'LOW_N';
  else verdict = 'SUPPORTED';

  return {
    mean_net_per_contract: meanNet,
    n_settled: settled.length,
    flags: [
      ...(!g5 ? ['LOW_N'] : []),
      ...(g1 && !g2 ? ['PERMUTATION_MISS'] : []),
    ],
    gates: {
      G1_profitability: { pass: g1, mean_net: meanNet, criterion: 'mean net > 0' },
      G2_permutation: { pass: g2, p: perm.p, draws: perm.draws, criterion: 'p < 0.05 (500 seeded draws)' },
      G3_fee_stress_2x: { pass: g3, mean_net_2x_fees: meanStressed, criterion: 'mean net at 2x fees > 0' },
      G4_split_half: { pass: g4, first_half_mean: firstMean, second_half_mean: secondMean, split_date: sorted[Math.min(half, sorted.length - 1)]?.settle_iso ?? null, criterion: 'each half > -0.02' },
      G5_sample_size: { pass: g5, n_settled: settled.length, criterion: `n >= ${MIN_N}` },
      G6_placebo: { pass: g6, placebo_mean_net: placeboMean, placebo_n: pSettled.length, criterion: 'placebo mean <= strategy mean' },
    },
    verdict,
    bootstrap_ci95: bootstrapMeanCI(nets, seedBase.bootstrap, 2000),
  };
}

function benchmarks(universe) {
  let yes = 0;
  let total = 0;
  const alwaysYes = [];
  const alwaysNo = [];
  for (const { m, bars, wStart, wEnd } of universe) {
    total += 1;
    if (m.result === 'yes') yes += 1;
    const windowIdx = bars.map((b, i) => [b, i]).filter(([b]) => b.t >= wStart && b.t <= wEnd);
    if (!windowIdx.length) continue;
    const [lastBar] = windowIdx[windowIdx.length - 1];
    const { multiplier } = feeMultiplierFor(m.series_ticker);
    const ye = yesEntryFromBar(lastBar);
    const ne = noEntryFromBar(lastBar);
    if (ye) alwaysYes.push(round4((m.result === 'yes' ? 1 : 0) - ye.price - takerFee(ye.price, 1, multiplier)));
    if (ne) alwaysNo.push(round4((m.result === 'no' ? 1 : 0) - ne.price - takerFee(ne.price, 1, multiplier)));
  }
  return {
    universe_markets: total,
    yes_base_rate: total ? round4(yes / total) : null,
    always_yes_last_preclose_mean_net: alwaysYes.length ? round4(mean(alwaysYes)) : null,
    always_no_last_preclose_mean_net: alwaysNo.length ? round4(mean(alwaysNo)) : null,
    note: 'benchmarks are descriptive controls, not gates',
  };
}

// ------------------------------------------------------------------ run -----
const universe = buildUniverse(dataset.markets);

const run1 = runStrategy(universe, {
  hypothesis: 'H-D-1',
  rngPlacebo: mulberry32(SEEDS.placebo),
});
const g1 = gatesFor(run1.trades, run1.placeboTrades, SEEDS);

const derivationPath = path.join(DATA, 'derivation.json');
const derivation = fs.existsSync(derivationPath) ? JSON.parse(fs.readFileSync(derivationPath, 'utf8')) : null;
const topics2 = (derivation?.h_d2_topic_restriction ?? []).slice(0, 2);
const run2 = runStrategy(universe, {
  hypothesis: 'H-D-2',
  topics: topics2.length ? topics2 : null,
  rngPlacebo: mulberry32(SEEDS.placebo + 100),
});
const g2 = gatesFor(run2.trades, run2.placeboTrades, SEEDS);

const results = {
  schema: 'zencoryx-candidate-lab-v1',
  generatedAt: Date.now(),
  generatedIso: nowIso(),
  session: 'd20b602f',
  environment: 'kalshi-demo (offline replay over committed history)',
  preRegistration: HYP_REL,
  hypothesisSha256: sha256Hex(hypText),
  inputs: [{ path: DATASET_REL, sha256: sha256Hex(datasetText) }],
  seeds: SEEDS,
  feeFormula: {
    formula: 'round_up(M x 0.07 x C x P x (1-P)), fee + positionCost rounded to a centicent',
    source: OFFICIAL_SOURCES.feeSchedule,
    feeFreeSeriesNoted: 'per-series multipliers from the official Non-Standard Fees table where legible; default M=1 per the official general rule',
  },
  frozenConstants: {
    K: K, min_move: MIN_MOVE, band: [BAND_LO, BAND_HI],
    window_seconds: [WINDOW_START_OFFSET, WINDOW_END_OFFSET], min_bars: MIN_BARS,
  },
  h_d1: {
    id: 'H-D-1',
    label: 'near-expiry drift continuation (primary, mechanism-first)',
    trades: run1.trades,
    placeboTrades: run1.placeboTrades,
    excluded: run1.excluded,
    ...g1,
  },
  h_d2: {
    id: 'H-D-2',
    label: `H-D-1 restricted to topics [${topics2.join(', ') || 'none'}] (DERIVED-DATA-DEPENDENT)`,
    derivedFrom: 'data/session-d20b602f/derivation.json (forward_execution rows only)',
    topics: topics2,
    trades: run2.trades,
    placeboTrades: run2.placeboTrades,
    excluded: run2.excluded,
    ...g2,
  },
  benchmarks: benchmarks(universe),
  priorArt: [
    { id: 'H1/H2/H3', verdict: 'NOT SUPPORTED', record: 'data/strategy-lab/report.json' },
    { id: 'H-EED-1', verdict: 'REJECTED', record: 'data/session-eed557b7/results.json' },
    { id: 'H-EED-2', verdict: 'REJECTED', record: 'data/session-eed557b7/results.json' },
    { id: 'H-79-1', verdict: 'in flight (session 79dbc82d)', record: 'data/session-79dbc82d/paper-ledger.json' },
    { id: 'H-79-2', verdict: 'in flight (session 79dbc82d)', record: 'data/session-79dbc82d/paper-ledger.json' },
  ],
  officialDocs: OFFICIAL_SOURCES,
};

fs.mkdirSync(DATA, { recursive: true });
// Preserve prior scored runs (sequential-testing honesty): if the previous run
// used a different dataset hash, record its summary in run_history.
let runHistory = [];
const prevPath = path.join(DATA, 'results.json');
const currentInputSha = sha256Hex(datasetText);
if (fs.existsSync(prevPath)) {
  try {
    const prev = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
    runHistory = Array.isArray(prev.run_history) ? prev.run_history : [];
    const prevSha = prev.inputs?.[0]?.sha256;
    if (prev.generatedIso && prevSha && prevSha !== currentInputSha) {
      runHistory.push({
        generatedIso: prev.generatedIso,
        inputSha256: prevSha,
        h_d1: { verdict: prev.h_d1?.verdict, n_settled: prev.h_d1?.n_settled, mean_net: prev.h_d1?.mean_net_per_contract },
        h_d2: { verdict: prev.h_d2?.verdict, n_settled: prev.h_d2?.n_settled, mean_net: prev.h_d2?.mean_net_per_contract },
      });
    }
  } catch { /* unreadable previous results: start a fresh history */ }
}
results.run_history = runHistory;
fs.writeFileSync(path.join(DATA, 'results.json'), JSON.stringify(results, null, 1) + '\n');
console.log(`H-D-1: n=${g1.n_settled} mean=${g1.mean_net_per_contract} verdict=${g1.verdict}`);
console.log(`H-D-2: n=${g2.n_settled} mean=${g2.mean_net_per_contract} verdict=${g2.verdict}`);
console.log(`benchmarks: ${JSON.stringify(results.benchmarks)}`);
