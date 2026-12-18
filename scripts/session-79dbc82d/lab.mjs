#!/usr/bin/env node
/**
 * session 79dbc82d — pre-registered strategy lab (H-79-1, H-79-2).
 * Scoring rules are frozen in scripts/session-79dbc82d/HYPOTHESIS.md; this
 * runner cannot change them at run time. Deterministic (fixed seeds), zero
 * runtime dependencies, Kalshi DEMO committed data only.
 *
 * Usage: node scripts/session-79dbc82d/lab.mjs
 * Env:   LAB79_NOW=<ms>    pin the generated timestamp (tests use this)
 *        LAB79_OUT=<dir>   redirect outputs (tests use a temp dir)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = process.env.LAB79_OUT
  ? path.resolve(process.env.LAB79_OUT)
  : path.join(ROOT, 'data/session-79dbc82d');
const NOW_MS = process.env.LAB79_NOW ? Number(process.env.LAB79_NOW) : Date.now();

const SEED_BOOTSTRAP = 7902;
const SEED_PERM = 7901;
const REPS_BOOT = 2000;
const REPS_PERM = 2000;
const MIN_N = 30;
const PROJECT_TRIALS = 7; // H1, H2, H3, H-EED-1, H-EED-2, H-79-1, H-79-2

const OFFICIAL = {
  demo_env: 'https://docs.kalshi.com/getting_started/demo_env',
  api_environments: 'https://docs.kalshi.com/getting_started/api_environments',
  fee_schedule: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  events: 'https://docs.kalshi.com/api-reference/events/get-events',
  quick_start_auth: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
  create_order_v2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
};

// ------------------------------------------------------------------ utilities
function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function sha256File(p) {
  return crypto.createHash('sha256').update(readFileSync(p)).digest('hex');
}
function readJson(p) {
  return JSON.parse(readFileSync(p, 'utf8'));
}
/** Frozen official taker fee per contract: round_up(0.07 * P * (1 - P)) to $0.0001. */
export function feePerContract(price) {
  const p = Number(price);
  if (!(p > 0 && p < 1)) return 0;
  return Math.ceil(0.07 * p * (1 - p) * 10000 - 1e-9) / 10000;
}
function round4(x) {
  return Math.round(x * 10000) / 10000;
}
function wilson(w, n) {
  if (!n) return { lo: null, hi: null };
  const z = 1.959963984540054;
  const phat = w / n;
  const denom = 1 + (z * z) / n;
  const center = (phat + (z * z) / (2 * n)) / denom;
  const half =
    (z * Math.sqrt((phat * (1 - phat)) / n + (z * z) / (4 * n * n))) / denom;
  return { lo: round4(Math.max(0, center - half)), hi: round4(Math.min(1, center + half)) };
}
function quantile(sorted, q) {
  if (!sorted.length) return null;
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}
function netOf(trades, slip = 0, feeMult = 1) {
  return round4(
    trades.reduce((s, t) => s + (t.payout - (t.entry + slip)) - t.fee * feeMult, 0),
  );
}
function tradeNet(t, slip = 0, feeMult = 1) {
  return t.payout - (t.entry + slip) - t.fee * feeMult;
}

// ------------------------------------------------------------------ battery
function bootstrapMeanNet(trades, { seed, reps }) {
  const rand = mulberry32(seed);
  const n = trades.length;
  if (!n) return { n: 0, mean: null, ci95: [null, null], reps, seed };
  const means = [];
  for (let r = 0; r < reps; r++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += tradeNet(trades[Math.floor(rand() * n)]);
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  return {
    n,
    mean: round4(means.reduce((a, b) => a + b, 0) / reps),
    ci95: [round4(quantile(means, 0.025)), round4(quantile(means, 0.975))],
    reps,
    seed,
  };
}
function permutationTest(trades, { seed, reps }) {
  // Null: entry side is a coin flip (complementary side at 1-P with its own fee).
  const rand = mulberry32(seed);
  const actual = netOf(trades);
  if (!trades.length) return { actual, nullMean: null, nullP95: null, p: null, reps, seed };
  let ge = 0;
  const nulls = [];
  for (let r = 0; r < reps; r++) {
    let s = 0;
    for (const t of trades) {
      if (rand() < 0.5) s += tradeNet(t);
      else {
        const entryAlt = 1 - t.entry;
        s += 1 - t.payout - entryAlt - feePerContract(entryAlt);
      }
    }
    nulls.push(s);
    if (s >= actual - 1e-9) ge++;
  }
  nulls.sort((a, b) => a - b);
  return {
    actual,
    nullMean: round4(nulls.reduce((a, b) => a + b, 0) / reps),
    nullP95: round4(quantile(nulls, 0.95)),
    p: round4(ge / reps),
    reps,
    seed,
  };
}
function walkForwardFolds(trades, folds = 4) {
  const sorted = [...trades].sort((a, b) => (a.settleTs || 0) - (b.settleTs || 0));
  const n = sorted.length;
  const size = Math.ceil(n / folds);
  const rows = [];
  for (let f = 0; f < folds; f++) {
    const slice = sorted.slice(f * size, (f + 1) * size);
    rows.push({ fold: f + 1, n: slice.length, net: netOf(slice) });
  }
  return { folds: rows, positiveFolds: rows.filter((r) => r.n > 0 && r.net > 0).length };
}
/** Deflated Sharpe Ratio (Bailey & Lopez de Prado 2014), reported not gated. */
function deflatedSharpe(trades, trials) {
  const n = trades.length;
  if (n < 3) return { sr: null, dsr: null, trials, note: 'n<3: not computable' };
  const nets = trades.map((t) => tradeNet(t));
  const mean = nets.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(nets.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  if (!(sd > 0)) return { sr: null, dsr: null, trials, note: 'zero variance' };
  const sr = mean / sd;
  // Expected Sharpe under the null for `trials` independent trials (approx).
  const gamma = 0.5772156649;
  const v = 1 / (n - 1) - (sr * sr) / (2 * (n - 1));
  const sr0 = Math.sqrt(Math.max(v, 1e-12)) * ((1 - gamma) * 0.5 + gamma * Math.sqrt(trials));
  // Normal CDF approximation (Abramowitz-Stegun 7.1.26).
  const x = ((sr - sr0) * Math.sqrt(n - 1)) / Math.sqrt(Math.max(1 - 0.5 * sr * sr, 1e-9));
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804 * Math.exp(-(x * x) / 2);
  let cdf = 1 - d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  if (x < 0) cdf = 1 - cdf;
  return { sr: round4(sr), sr0: round4(sr0), dsr: round4(cdf), trials, note: 'reported only; sample far below T needed for a hard verdict' };
}
/** Holm-adjusted significance across the project's trials (sorted p-values). */
function holmAdjust(pValues) {
  const m = pValues.length;
  const sorted = [...pValues].sort((a, b) => a - b);
  const adj = sorted.map((p, i) => Math.min(1, (m - i) * p));
  for (let i = 1; i < adj.length; i++) adj[i] = Math.max(adj[i], adj[i - 1]);
  return { m, sorted, holmAdjusted: adj.map(round4) };
}

// ------------------------------------------------------------------ rules
function barsOf(m) {
  return (m.bars || []).filter((b) => typeof b.c === 'number' && typeof b.t === 'number')
    .sort((a, b) => a.t - b.t);
}
function entryPrice(bar, side) {
  const askYes = typeof bar.ask === 'number' && bar.ask > 0 && bar.ask < 1 ? bar.ask : bar.c;
  if (side === 'yes') return { price: askYes, source: askYes === bar.c ? 'bar_close' : 'bar_ask' };
  const noPrice = 1 - askYes;
  return { price: noPrice, source: askYes === bar.c ? 'bar_close' : 'bar_ask' };
}
function baseTrade(m, bar, side, reason) {
  const { price, source } = entryPrice(bar, side);
  const payout = m.result === side ? 1 : 0;
  return {
    ticker: m.ticker,
    event_ticker: m.event_ticker,
    topic: m.topic,
    title: m.title,
    side,
    entry: round4(price),
    entrySource: source,
    entryTs: bar.t,
    entryIso: new Date(bar.t * 1000).toISOString(),
    fee: round4(feePerContract(price)),
    payout,
    result: m.result,
    settleTs: m.settlement_ts || null,
    settleIso: m.settlement_iso || null,
    net: round4(payout - price - feePerContract(price)),
    reason,
    kalshi_url: m.kalshi_url,
    source_url: m.api_url,
    candle_url: m.candle_url,
  };
}
/** H-79-1: last bar within 24h of close with close >= 0.85 -> buy YES. */
export function buildH79_1(markets) {
  const trades = [];
  let eligible = 0;
  for (const m of markets) {
    if (m.result !== 'yes' && m.result !== 'no') continue;
    if (typeof m.close_ts !== 'number') continue;
    const bars = barsOf(m);
    const window = bars.filter((b) => b.t >= m.close_ts - 86400 && b.t <= m.close_ts);
    if (!window.length) continue;
    const qualifying = window.filter((b) => b.c >= 0.85);
    if (!qualifying.length) continue;
    eligible++;
    const bar = qualifying[qualifying.length - 1];
    trades.push(
      baseTrade(m, bar, 'yes', `favorite-longshot-bias: last bar close ${bar.c} >= 0.85 within 24h of close; buy YES, hold to resolution`),
    );
  }
  return { trades, eligible };
}
/** H-79-2: first-6h move >= 0.15 from first bar -> fade, hold to resolution. */
export function buildH79_2(markets) {
  const trades = [];
  let eligible = 0;
  for (const m of markets) {
    if (m.result !== 'yes' && m.result !== 'no') continue;
    if (typeof m.open_ts !== 'number') continue;
    const bars = barsOf(m);
    const window = bars.filter((b) => b.t >= m.open_ts && b.t <= m.open_ts + 21600);
    if (!window.length) continue;
    const first = window[0];
    let best = null;
    for (const b of window) {
      const mv = b.c - first.c;
      if (!best || Math.abs(mv) > Math.abs(best.mv)) best = { bar: b, mv };
    }
    if (!best || Math.abs(best.mv) < 0.15) continue;
    eligible++;
    const side = best.mv > 0 ? 'no' : 'yes';
    trades.push(
      baseTrade(
        m,
        best.bar,
        side,
        `opening-overreaction-fade: first-6h move ${round4(best.mv)} from first bar ${first.c}; fade to ${side.toUpperCase()}, hold to resolution`,
      ),
    );
  }
  return { trades, eligible };
}

// ------------------------------------------------------------------ scoring
function scoreHypothesis(id, name, claim, built) {
  const trades = built.trades;
  const n = trades.length;
  const wins = trades.filter((t) => t.net > 0).length;
  const base = {
    n,
    eligible: built.eligible,
    wins,
    losses: n - wins,
    winRate: n ? round4(wins / n) : null,
    wilson95: wilson(wins, n),
    net: netOf(trades),
    meanPerTrade: n ? round4(netOf(trades) / n) : null,
    grossPayout: round4(trades.reduce((s, t) => s + t.payout, 0)),
    totalFees: round4(trades.reduce((s, t) => s + t.fee, 0)),
    totalStake: round4(trades.reduce((s, t) => s + t.entry, 0)),
  };
  const boot = bootstrapMeanNet(trades, { seed: SEED_BOOTSTRAP, reps: REPS_BOOT });
  const perm = permutationTest(trades, { seed: SEED_PERM, reps: REPS_PERM });
  const wf = walkForwardFolds(trades);
  const costStress = { slip02: { net: netOf(trades, 0.02), ok: netOf(trades, 0.02) > 0 } };
  const feeStress = { fee1_5x: { net: netOf(trades, 0, 1.5), ok: netOf(trades, 0, 1.5) > 0 } };
  const dsr = deflatedSharpe(trades, PROJECT_TRIALS);
  const gates = {
    permutation_p_lt_0_05: perm.p !== null && perm.p < 0.05,
    bootstrap_ci_excludes_zero:
      boot.ci95[0] !== null && (boot.ci95[0] > 0 || boot.ci95[1] < 0),
    positive_in_2_of_4_folds: wf.positiveFolds >= 2,
    survives_2tick_slip: costStress.slip02.ok,
    survives_1_5x_fees: feeStress.fee1_5x.ok,
  };
  const allGates = Object.values(gates).every(Boolean);
  let verdict;
  if (base.net <= 0) verdict = 'REJECTED — negative expected value after costs on recorded data';
  else if (n < MIN_N) verdict = 'UNDERPOWERED — positive but n < 30; no profitability claim';
  else if (allGates) verdict = 'SUPPORTED (provisional) — all gates pass; forward demo fills still required';
  else verdict = 'NOT ROBUST — positive but fragile (gate failure)';
  return {
    id,
    name,
    claim,
    base,
    battery: { bootstrap: boot, permutation: perm, walkForward: wf, costStress, feeStress, dsr },
    gates,
    verdict,
    trades,
  };
}

// ------------------------------------------------------------------ main
function main() {
  const datasetPath = path.join(ROOT, 'docs/strategy-lab/data/history-dataset.json');
  const hypPath = path.join(ROOT, 'scripts/session-79dbc82d/HYPOTHESIS.md');
  const dataset = readJson(datasetPath);
  const markets = dataset.markets || [];

  const h1 = scoreHypothesis(
    'H-79-1',
    'Favorite-longshot bias, late favorite hold',
    'Last hourly bar close >= $0.85 within 24h of close -> buy YES, hold to resolution, net-positive after official taker fees.',
    buildH79_1(markets),
  );
  const h2 = scoreHypothesis(
    'H-79-2',
    'Opening overreaction fade',
    'First-6h move >= $0.15 from first bar -> fade (buy the side that got cheaper), hold to resolution, net-positive after official taker fees.',
    buildH79_2(markets),
  );

  // Project-wide multiplicity critique: Holm across all 7 project hypotheses.
  // Prior p-values are read from committed results where stored; H1/H2/H3 only
  // stored pass/fail booleans, so they enter as p >= 0.05 (conservative: the
  // exact value is unknown, recorded as such).
  const priorP = [
    { id: 'H1', p: null, note: 'committed record stores gate booleans only (all fail); p >= 0.05' },
    { id: 'H2', p: null, note: 'committed record stores gate booleans only (all fail); p >= 0.05' },
    { id: 'H3', p: null, note: 'committed record stores gate booleans only (all fail); p >= 0.05' },
    { id: 'H-EED-1', p: 0.0045, note: 'original run (data/session-eed557b7/results.json); FFE rerun on refreshed inputs: p=0.6245, REJECTED' },
    { id: 'H-EED-2', p: null, note: 'REJECTED in committed record; exact p not stored' },
  ];
  const knownP = [h1.battery.permutation.p, h2.battery.permutation.p].filter((p) => p !== null);
  const holm = holmAdjust([...knownP, 0.0045, 0.05, 0.05, 0.05, 0.05]);
  const multiplicity = {
    trials: PROJECT_TRIALS,
    prior: priorP,
    current: [
      { id: 'H-79-1', p: h1.battery.permutation.p },
      { id: 'H-79-2', p: h2.battery.permutation.p },
    ],
    holm,
    note: 'Holm correction uses the two current p-values plus the one stored prior p (0.0045) and 0.05 placeholders for hypotheses whose committed records store only pass/fail booleans. Placeholders are conservative (they can only make the correction stricter for the smallest p-values).',
  };

  const results = {
    schema: 'zencoryx-79-lab-v1',
    generatedAt: NOW_MS,
    generatedIso: new Date(NOW_MS).toISOString(),
    environment: 'kalshi-demo',
    preRegistration: 'scripts/session-79dbc82d/HYPOTHESIS.md',
    seeds: { bootstrap: SEED_BOOTSTRAP, permutation: SEED_PERM, repsBoot: REPS_BOOT, repsPerm: REPS_PERM },
    inputs: [
      {
        path: 'docs/strategy-lab/data/history-dataset.json',
        sha256: sha256File(datasetPath),
        bytes: readFileSync(datasetPath).length,
      },
      {
        path: 'scripts/session-79dbc82d/HYPOTHESIS.md',
        sha256: sha256File(hypPath),
        bytes: readFileSync(hypPath).length,
      },
    ],
    datasetStats: {
      markets: markets.length,
      marketsWithResult: markets.filter((m) => m.result === 'yes' || m.result === 'no').length,
      totalBars: markets.reduce((s, m) => s + (m.bars || []).length, 0),
      collectedAt: dataset.collectedAt || null,
    },
    officialDocs: OFFICIAL,
    feeFormula: 'round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule)',
    hypotheses: [h1, h2],
    multiplicity,
  };

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, 'results.json'), JSON.stringify(results, null, 2) + '\n');
  console.log(
    `lab79: H-79-1 n=${h1.base.n} net=${h1.base.net} verdict=${h1.verdict}\n` +
      `lab79: H-79-2 n=${h2.base.n} net=${h2.base.net} verdict=${h2.verdict}`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
