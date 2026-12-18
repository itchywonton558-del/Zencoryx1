// Session d20b602f — fundamental challenge generator.
// Produces the challenge log demanded by the brief: "analyze results and
// challenge existing ideas using basic fundamental reasoning". Each challenge
// states WHY an observed edge might be illusory, cites evidence links, and is
// machine-regenerated as evidence accrues (the 24/7 refresh re-runs this).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nowIso, OFFICIAL_SOURCES, REPO_BLOB_BASE } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = path.join(ROOT, 'data', 'session-d20b602f');

const results = JSON.parse(fs.readFileSync(path.join(DATA, 'results.json'), 'utf8'));
const stats = JSON.parse(fs.readFileSync(path.join(DATA, 'category-stats.json'), 'utf8'));
const derivation = JSON.parse(fs.readFileSync(path.join(DATA, 'derivation.json'), 'utf8'));
const histStats = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'strategy-lab', 'data', 'history-dataset.json'), 'utf8')).stats;

const h1 = results.h_d1;
const h2 = results.h_d2;

const challenges = [];

function add(c) {
  challenges.push({ id: `C-${String(challenges.length + 1).padStart(2, '0')}`, ...c });
}

add({
  severity: 'high',
  title: 'Sample size is far below any inference threshold',
  statement: `H-D-1 settled only ${h1.n_settled} trades (gate G5 requires >= 30). A mean of ${h1.mean_net_per_contract} on ${h1.n_settled} trades has a bootstrap interval wide enough to include large losses. The correct reading is "mechanism untested", not "mechanism profitable".`,
  evidence: [{ label: 'results.json gates', url: REPO_BLOB_BASE + 'data/session-d20b602f/results.json' }],
  status: 'open',
  mitigation: '24/7 scheduled refresh keeps re-running the frozen rules as the committed history dataset grows; verdict may only upgrade through the same gates.',
});

add({
  severity: 'high',
  title: 'Permutation gate did not pass',
  statement: `G2 required p < 0.05 against coin-flip entry sides; the observed p is ${h1.gates.G2_permutation.p}. With ${h1.n_settled} trades, four wins can arise from the positive-skew structure of binary payoffs alone (a 0.66-price NO win pays +0.32 while a loss costs −0.68 — the asymmetry is the price you paid, not skill).`,
  evidence: [{ label: 'permutation gate', url: REPO_BLOB_BASE + 'data/session-d20b602f/results.json' }],
  status: 'open',
  mitigation: 'none — the gate stands as pre-registered.',
});

add({
  severity: 'high',
  title: 'Multiple-testing and repeated-looks risk (data snooping)',
  statement: `This is the ninth-and-tenth hypothesis tested on the same dataset family (H1/H2/H3, H-EED-1/2, H-79-1/2, H-D-1/2). Even pre-registered rules accumulate false-positive risk across a research program; worse, the scheduled pipeline will re-look at H-D-1 as data accrues. Any future SUPPORTED verdict must survive a Bonferroni-style discount for the number of looks before it is believed.`,
  evidence: [{ label: 'prior art register', url: REPO_BLOB_BASE + 'data/session-d20b602f/results.json' }],
  status: 'open',
  mitigation: 'verdicts are only reported through the frozen gates; no parameter tuning is performed after seeing results.',
});

add({
  severity: 'medium',
  title: 'H-D-2 is data-dependent by construction',
  statement: `H-D-2's topic restriction [${(h2.topics || []).join(', ')}] was derived from forward-execution trade outcomes (derivation.json) before the rules were frozen — disjoint data from the candle history test set, but the selection is still outcome-informed. Its evidential value is strictly weaker than H-D-1's and it should never out-rank the primary claim. Derivation basis: best forward category '${derivation.best_category?.category ?? 'unknown'}' on ${derivation.best_category?.settled ?? 0} settled forward rows — a handful of trades.`,
  evidence: [{ label: 'derivation.json', url: REPO_BLOB_BASE + 'data/session-d20b602f/derivation.json' }],
  status: 'open',
  mitigation: 'labelled DERIVED-DATA-DEPENDENT in every output; H-D-2 identical to H-D-1 on current data because all qualifying trades already fall in the derived topics.',
});

add({
  severity: 'medium',
  title: 'Execution assumptions may be optimistic',
  statement: 'Entries price at the trigger bar ask (or close fallback). A real taker order at that moment may fill worse or not at all; the 15-minute collector cadence also means the "trigger bar" is only observable after the hour closes. Fee stress at 2x helps but does not model queue position, partial fills, or latency.',
  evidence: [{ label: 'candlestick endpoint semantics', url: OFFICIAL_SOURCES.candlesticks }],
  status: 'open',
  mitigation: 'entry basis recorded per trade; fee stress gate G3; conservative fallbacks (close when quote missing).',
});

add({
  severity: 'medium',
  title: 'Dataset selection bias in the committed history',
  statement: `The history dataset stores ${histStats.marketsStored} markets with candles out of ${histStats.totalCandidates} swept candidates (collector selection: topic filters + candle availability). If the collector preferentially keeps active markets, edge measured on the kept subset need not exist in the full universe. The universe base rate is also asymmetric (${results.benchmarks.yes_base_rate} YES), so a strategy leaning NO can look good without skill — the always-NO benchmark (${results.benchmarks.always_no_last_preclose_mean_net}) is the honest control and it is negative after fees.`,
  evidence: [{ label: 'history dataset stats', url: REPO_BLOB_BASE + 'docs/strategy-lab/data/history-dataset.json' }],
  status: 'open',
  mitigation: 'benchmarks reported beside every verdict; collector selection documented in the dataset file.',
});

add({
  severity: 'medium',
  title: 'Demo environment prices may not reflect real markets',
  statement: 'Official Kalshi documentation states: "The price and behavior of markets in the demo environment may not be reflective of those in real markets." Every number in this project is demo-only; nothing here transfers to production without a fresh test.',
  evidence: [{ label: 'Kalshi demo environment', url: OFFICIAL_SOURCES.demoEnv }],
  status: 'open',
  mitigation: 'environment labelled on every page and record.',
});

add({
  severity: 'low',
  title: 'Fee multipliers are default for most series in this universe',
  statement: 'The official Non-Standard Fees table lists multipliers for some series (KXAAAGASM = 1/1 verified; KXBTCY/KXETHY fee-exempt); most series in the test universe are not in the table and default to M=1 per the official general rule. If a future fee update adds overrides, historical net figures shift.',
  evidence: [{ label: 'fee schedule', url: OFFICIAL_SOURCES.feeSchedule }],
  status: 'open',
  mitigation: `per-trade fee_multiplier_source recorded ('official-schedule' vs 'default-1'); fee table effective date (July 7, 2026) cited.`,
});

add({
  severity: 'low',
  title: 'Forward execution ledger is tiny and partly dry-run',
  statement: `The unified ledger holds ${stats.totals.forward_rows} forward rows (${stats.totals.forward_deduplicated_rows} after dedup), several of them dry-run decisions never submitted to the exchange. Category rankings derived from it (momentum > others) are descriptive curiosities, not evidence of edge.`,
  evidence: [{ label: 'category-stats.json', url: REPO_BLOB_BASE + 'data/session-d20b602f/category-stats.json' }],
  status: 'open',
  mitigation: 'forward vs replay classes never summed; simulated holds labelled pnl_basis.',
});

add({
  severity: 'low',
  title: 'Positive H-D-1 trades cluster in one instrument family',
  statement: `All ${h1.n_settled} qualifying H-D-1 trades are KXAAAGASD (daily gas threshold) markets. One instrument, one regime (December gas range-bound around $3.4-3.5): a single-market cluster cannot separate mechanism from instrument luck.`,
  evidence: [{ label: 'trade rows', url: REPO_BLOB_BASE + 'data/session-d20b602f/results.json' }],
  status: 'open',
  mitigation: 'split-half gate G4 passed but is weak at n=4; topic breakdown published; more data required.',
});

const out = {
  schema: 'zencoryx-challenge-log-v1',
  session: 'd20b602f',
  summary: `H-D-1 verdict ${h1.verdict} (flags: ${(h1.flags || []).join(', ') || 'none'}); H-D-2 verdict ${h2.verdict}. Fundamental reading: a directional curiosity in late gas-threshold drift, not an established edge. The honest position is "keep collecting, keep re-testing the frozen rule, do not trade size".`,
  challenges,
  verdictRegister: [
    { id: 'H-D-1', verdict: h1.verdict, flags: h1.flags || [], n: h1.n_settled, mean_net: h1.mean_net_per_contract },
    { id: 'H-D-2', verdict: h2.verdict, flags: h2.flags || [], n: h2.n_settled, mean_net: h2.mean_net_per_contract },
  ],
  officialDocs: OFFICIAL_SOURCES,
};

fs.writeFileSync(path.join(DATA, 'challenge-log.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`challenge-log.json written: ${challenges.length} challenges (${challenges.filter((c) => c.severity === 'high').length} high)`);
