#!/usr/bin/env node
/**
 * Session 043a4aeb — deterministic hypothesis lab.
 *
 * Offline only: reads committed snapshots under data/live/, never the network.
 * Implements the pre-registration in scripts/session-043a4aeb/HYPOTHESIS.md
 * (frozen 2026-12-18, commit b51a1cf) for H-Z-1, H-Z-2, H-Z-3.
 *
 * Outputs: data/session-043a4aeb/lab-results.json
 * Usage:   node scripts/session-043a4aeb/lab.mjs [--check]
 *   --check re-runs and fails if the output would differ from the committed file.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT_DIR = join(ROOT, 'data', 'session-043a4aeb');
const OUT_FILE = join(OUT_DIR, 'lab-results.json');

const PERM_SEED = 20261218;
const BOOT_SEED = 20261219;
const PERM_DRAWS = 10000;
const BOOT_DRAWS = 10000;
const PRIMARY_SLIPPAGE = 0.01;
const MIN_PRICE = 0.01; // demo-exec relay caps, verified 2026-12-18
const MAX_PRICE = 0.99;

const SOURCES = {
  feeSchedule: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  feeRounding: 'https://docs.kalshi.com/getting_started/fee_rounding',
  apiEnvironments: 'https://docs.kalshi.com/getting_started/api_environments',
  getMarkets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  quickStartMarketData: 'https://docs.kalshi.com/getting_started/quick_start_market_data',
  createOrderV2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  demoExecHealth: 'https://zencoryx1-kalshi-relay.vercel.app/api/demo-exec?action=health',
};

// ---------------------------------------------------------------- loaders
function loadJson(rel) {
  return JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
}

// Pre-registered input snapshot: the exact data/live bytes this lab was first
// run against (branch base 0d39310, 2026-12-18). Collector commits keep
// updating data/live, so the lab pins its inputs here — otherwise --check
// would fail (inputs drifted) and the published verdicts could not be
// reproduced. Refreshing the snapshot would be a NEW experiment under a new
// pre-registration, never a silent re-run.
const SNAPSHOT_DIR = 'data/session-043a4aeb/snapshot';
const inputPath = (file) =>
  existsSync(join(ROOT, SNAPSHOT_DIR, file)) ? `${SNAPSHOT_DIR}/${file}` : `data/live/${file}`;

const markets = loadJson(inputPath('markets.json'));
const resolutionsDoc = loadJson(inputPath('resolutions.json'));
const alertsDoc = loadJson(inputPath('alerts.json'));
const engineState = loadJson(inputPath('engine-state.json'));

const history = engineState.history || {};
const tracked = engineState.tracked || {};
const resolutions = resolutionsDoc.resolutions || [];
const alerts = alertsDoc.alerts || [];

/** Union result map: markets.json (authoritative last price) + resolutions.json. */
const resultMap = new Map(); // ticker -> {result, topic, event, title, kalshiUrl, apiUrl, last, resolvedTs, source}
for (const m of markets) {
  if (m.result === 'yes' || m.result === 'no') {
    resultMap.set(m.ticker, {
      result: m.result,
      topic: m.topic || '',
      event: m.event_ticker || '',
      title: m.title || '',
      kalshiUrl: m.kalshi_url || '',
      apiUrl: m.api_url || '',
      last: typeof m.last === 'number' ? m.last : null,
      resolvedTs: m.resolved_ts || null,
      firstSeenIso: m.first_seen_iso || null,
      source: 'markets.json',
    });
  }
}
for (const r of resolutions) {
  if (!resultMap.has(r.ticker)) {
    resultMap.set(r.ticker, {
      result: r.result,
      topic: r.topic || '',
      event: r.event_ticker || '',
      title: r.title || '',
      kalshiUrl: r.kalshi_url || '',
      apiUrl: r.source_url || '',
      last: null,
      resolvedTs: r.settlementTs || null,
      firstSeenIso: r.firstTrackedAt ? new Date(r.firstTrackedAt * 1000).toISOString() : null,
      source: 'resolutions.json',
    });
  }
}

// ---------------------------------------------------------------- fees
/** Series multiplier from the official July 7, 2026 fee schedule PDF. */
export function seriesMultiplier(ticker) {
  const series = String(ticker).split('-')[0];
  if (series === 'KXBTCY' || series === 'KXCITRINI') return 0;
  return 1; // default M = 1 per the PDF
}

// Scaled-space epsilon guards floating-point noise without truncating real
// fractional centicents (0.06734 must ceil to 0.0674, matching the live-observed
// $0.0674 taker fee reconciled by session fc965e31).
const EPS_SCALED = 1e-6;
function ceil6(x) {
  return Math.ceil(x * 1e6 - EPS_SCALED) / 1e6;
}
function ceilToCenticent(x) {
  return Math.ceil(x * 1e4 - EPS_SCALED) / 1e4;
}

/** Official taker fee for 1 contract at price p, rounded to the $0.0001 grid. */
export function takerFee(price, ticker) {
  const M = seriesMultiplier(ticker);
  if (M === 0) return 0; // fee-free series: exact +0 (never -0 from ceil paths)
  const model = M * 0.07 * 1 * price * (1 - price);
  const tradeFee = ceil6(model); // ceil_6dp
  return ceilToCenticent(tradeFee); // direct-member $0.0001 alignment
}

// ---------------------------------------------------------------- stats
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

/** One-sided sign-flip permutation test: H1 mean > 0. */
function signFlipP(nets, seed = PERM_SEED, draws = PERM_DRAWS) {
  if (!nets.length) return null;
  const obs = mean(nets);
  const rnd = mulberry32(seed);
  let ge = 0;
  for (let d = 0; d < draws; d++) {
    let acc = 0;
    for (let i = 0; i < nets.length; i++) acc += rnd() < 0.5 ? -nets[i] : nets[i];
    if (acc / nets.length >= obs) ge++;
  }
  return (ge + 1) / (draws + 1);
}

/** Percentile bootstrap 95% CI of the mean. */
function bootstrapMeanCI(vals, seed = BOOT_SEED, draws = BOOT_DRAWS) {
  if (!vals.length) return { lo: null, hi: null };
  const rnd = mulberry32(seed);
  const means = [];
  for (let d = 0; d < draws; d++) {
    let acc = 0;
    for (let i = 0; i < vals.length; i++) acc += vals[Math.floor(rnd() * vals.length)];
    means.push(acc / vals.length);
  }
  means.sort((a, b) => a - b);
  const q = (p) => means[Math.min(means.length - 1, Math.floor(p * means.length))];
  return { lo: round4(q(0.025)), hi: round4(q(0.975)) };
}

/** Chronological odd/even-rank 2-fold walk-forward: both fold means must be >= 0. */
function walkForward(trades) {
  const sorted = [...trades].sort((a, b) => a.entryTs - b.entryTs || a.ticker.localeCompare(b.ticker));
  const foldA = [];
  const foldB = [];
  sorted.forEach((t, i) => (i % 2 === 0 ? foldA : foldB).push(t.net));
  const mA = round4(mean(foldA));
  const mB = round4(mean(foldB));
  return { foldA: { n: foldA.length, mean: mA }, foldB: { n: foldB.length, mean: mB }, pass: mA >= 0 && mB >= 0 };
}

/** Leave-one-event-out: minimum mean across drop-one-event recompute. */
function loeo(trades) {
  const events = [...new Set(trades.map((t) => t.event))];
  if (events.length < 2) return { events: events.length, minMean: null, pass: events.length >= 2 ? false : false };
  let min = Infinity;
  for (const ev of events) {
    const rest = trades.filter((t) => t.event !== ev);
    if (rest.length) min = Math.min(min, mean(rest.map((t) => t.net)));
  }
  return { events: events.length, minMean: round4(min), pass: min > -0.001 };
}

/** HHI of |net| by event (concentration flag > 0.25). */
function concentrationHHI(trades) {
  const byEvent = new Map();
  for (const t of trades) byEvent.set(t.event, (byEvent.get(t.event) || 0) + Math.abs(t.net));
  const total = sum([...byEvent.values()]);
  if (!total) return { hhi: null, topEvent: null, flag: false };
  let hhi = 0;
  let top = null;
  let topVal = -1;
  for (const [ev, v] of byEvent) {
    const w = v / total;
    hhi += w * w;
    if (v > topVal) {
      topVal = v;
      top = ev;
    }
  }
  return { hhi: round4(hhi), topEvent: top, flag: hhi > 0.25 };
}

function slippageSensitivity(trades) {
  const out = {};
  for (const s of [0, 0.01, 0.02]) {
    out[`slippage_${s.toFixed(2)}`] = round4(mean(trades.map((t) => t.net - s)));
  }
  return out;
}

const round4 = (x) => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 1e4) / 1e4);
const round6 = (x) => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 1e6) / 1e6);

function verdictOf({ n, meanNet, p, wf, loeoRes }) {
  if (n === 0) return 'NOT TESTABLE';
  if (n < 10) return 'INSUFFICIENT_SAMPLE';
  if (meanNet <= 0) return 'REJECTED';
  if (p === null || p >= 0.05) return 'NOT SUPPORTED';
  if (n >= 30) {
    if (!wf.pass || !loeoRes.pass) return 'NOT SUPPORTED';
    return 'ROBUST';
  }
  return 'PROMISING_LOW_N';
}

function evaluate(hypothesisId, claim, trades, extra = {}) {
  const nets = trades.map((t) => t.net);
  const n = trades.length;
  const meanNet = round4(mean(nets));
  const totalNet = round4(sum(nets));
  const wins = trades.filter((t) => t.net > 0).length;
  const p = n ? signFlipP(nets) : null;
  const ci = n ? bootstrapMeanCI(nets) : { lo: null, hi: null };
  const wf = n ? walkForward(trades) : { foldA: { n: 0, mean: null }, foldB: { n: 0, mean: null }, pass: false };
  const loeoRes = n ? loeo(trades) : { events: 0, minMean: null, pass: false };
  const hhi = n ? concentrationHHI(trades) : { hhi: null, topEvent: null, flag: false };
  const slip = n ? slippageSensitivity(trades) : {};
  const v = verdictOf({ n, meanNet: meanNet ?? 0, p, wf, loeoRes });
  const winsor = n ? round4(wins / n) : null;
  const meanEntry = n ? round4(mean(trades.map((t) => t.entryPrice))) : null;
  return {
    id: hypothesisId,
    claim,
    verdict: v,
    n,
    wins,
    winRate: winsor,
    meanEntryPrice: meanEntry,
    meanNet,
    totalNet,
    primarySlippage: PRIMARY_SLIPPAGE,
    permutation: { draws: PERM_DRAWS, seed: PERM_SEED, p: p === null ? null : round6(p), alternative: 'mean > 0 (sign-flip)' },
    bootstrap: { draws: BOOT_DRAWS, seed: BOOT_SEED, ci95: ci },
    walkForward: wf,
    loeo: loeoRes,
    concentration: hhi,
    slippageSensitivity: slip,
    sources: [SOURCES.feeSchedule, SOURCES.feeRounding, SOURCES.getMarkets],
    ...extra,
    trades,
  };
}

// ---------------------------------------------------------------- H-Z-1
const guardExcluded = { hz1: 0, hz2: 0, hz3: 0 };

function buildHZ1() {
  const trades = [];
  const seen = new Set();
  // (a) markets.json rows with final result and last >= 0.85
  for (const m of markets) {
    if (m.result !== 'yes' && m.result !== 'no') continue;
    if (!(typeof m.last === 'number' && m.last >= 0.85)) continue;
    const p = m.last;
    if (p < MIN_PRICE || p > MAX_PRICE) {
      // execution-feasibility guard (relay caps 0.01-0.99, verified 2026-12-18)
      guardExcluded.hz1++;
      continue;
    }
    const fee = takerFee(p, m.ticker);
    const net = (m.result === 'yes' ? 1 - p : -p) - fee;
    trades.push({
      hypothesis: 'H-Z-1',
      ticker: m.ticker,
      event: m.event_ticker || '',
      topic: m.topic || '',
      side: 'yes',
      entryPrice: p,
      fee,
      result: m.result,
      net: round4(net),
      entryTs: m.resolved_ts ? Date.parse(m.resolved_ts) : Date.parse(m.first_seen_iso || '1970-01-01T00:00:00Z'),
      entryIso: m.resolved_ts || m.first_seen_iso || '',
      entryTimeNote: 'entry ordered by resolved_ts (final observed price; ordering key only)',
      reason: `Last observed YES price ${p.toFixed(2)} >= 0.85 on a finalized market; buy YES at taker fee ${fee.toFixed(4)}.`,
      kalshiUrl: m.kalshi_url || '',
      apiUrl: m.api_url || '',
      source: 'markets.json',
    });
    seen.add(m.ticker);
  }
  // (b) tick-history fallback for resolved tickers absent from markets.json
  for (const [ticker, ticks] of Object.entries(history)) {
    if (seen.has(ticker) || !ticks.length) continue;
    const r = resultMap.get(ticker);
    if (!r || r.last !== null) continue; // only when markets.json has no priced row
    const lastTick = ticks[ticks.length - 1];
    const p = lastTick[1];
    if (!(p >= 0.85)) continue;
    if (p < MIN_PRICE || p > MAX_PRICE) {
      guardExcluded.hz1++;
      continue;
    }
    const fee = takerFee(p, ticker);
    const net = (r.result === 'yes' ? 1 - p : -p) - fee;
    trades.push({
      hypothesis: 'H-Z-1',
      ticker,
      event: r.event,
      topic: r.topic,
      side: 'yes',
      entryPrice: p,
      fee,
      result: r.result,
      net: round4(net),
      entryTs: lastTick[0] * 1000,
      entryIso: new Date(lastTick[0] * 1000).toISOString(),
      entryTimeNote: 'entry ordered by last committed tick timestamp',
      reason: `Last committed tick YES price ${p.toFixed(2)} >= 0.85 on a resolved market absent from markets.json; buy YES at taker fee ${fee.toFixed(4)}.`,
      kalshiUrl: r.kalshiUrl,
      apiUrl: r.apiUrl,
      source: 'engine-state.history',
    });
  }
  trades.sort((a, b) => a.entryTs - b.entryTs || a.ticker.localeCompare(b.ticker));
  return trades;
}

// ---------------------------------------------------------------- H-Z-2
function buildHZ2() {
  const trades = [];
  for (const a of alerts) {
    if (a.basis !== 'quote_mid') continue;
    if (!(Math.abs(a.delta) >= 0.1)) continue;
    if (Array.isArray(a.catalysts) && a.catalysts.length > 0) continue;
    const r = resultMap.get(a.ticker);
    if (!r) continue;
    const ob = a.orderbook || {};
    const yb = Array.isArray(ob.yesBids) ? ob.yesBids : [];
    const nb = Array.isArray(ob.noBids) ? ob.noBids : [];
    if (!yb.length || !nb.length) continue; // two-sided book required
    const side = a.direction === 'up' ? 'no' : 'yes';
    const q = a.direction === 'up' ? 1 - a.to : a.to;
    if (q < MIN_PRICE || q > MAX_PRICE) {
      guardExcluded.hz2++;
      continue;
    }
    const fee = takerFee(q, a.ticker);
    const won = r.result === side;
    const net = (won ? 1 - q : -q) - fee;
    trades.push({
      hypothesis: 'H-Z-2',
      ticker: a.ticker,
      event: a.event_ticker || r.event,
      topic: a.topic || r.topic,
      side,
      entryPrice: round4(q),
      fee,
      result: r.result,
      net: round4(net),
      entryTs: a.ts * 1000,
      entryIso: a.iso || new Date(a.ts * 1000).toISOString(),
      swing: { from: a.from, to: a.to, delta: a.delta, direction: a.direction, basis: a.basis },
      reason: `Catalyst-less quote_mid swing ${a.from.toFixed(2)} -> ${a.to.toFixed(2)} (${a.direction}, |delta| ${Math.abs(a.delta).toFixed(3)} >= 0.10) with two-sided book at alert; fade by buying ${side.toUpperCase()} at ${round4(q).toFixed(4)}, taker fee ${fee.toFixed(4)}.`,
      kalshiUrl: a.kalshi_url || r.kalshiUrl,
      apiUrl: a.source_url || r.apiUrl,
      source: 'alerts.json',
    });
  }
  trades.sort((a, b) => a.entryTs - b.entryTs || a.ticker.localeCompare(b.ticker));
  return trades;
}

// ---------------------------------------------------------------- H-Z-3
function buildHZ3() {
  // group ticks by (event, ts)
  const groups = new Map(); // "event|ts" -> Map(ticker -> px)
  const eventOf = new Map(); // ticker -> event
  for (const [ticker, meta] of Object.entries(tracked)) {
    if (meta && meta.event_ticker) eventOf.set(ticker, meta.event_ticker);
  }
  for (const [ticker, ticks] of Object.entries(history)) {
    const ev = eventOf.get(ticker);
    if (!ev) continue;
    for (const tk of ticks) {
      const key = `${ev}|${tk[0]}`;
      if (!groups.has(key)) groups.set(key, new Map());
      groups.get(key).set(ticker, tk[1]);
    }
  }
  const resolvedEvents = new Set();
  for (const [, r] of resultMap) if (r.event) resolvedEvents.add(r.event);

  const qualifying = [];
  for (const [key, legs] of groups) {
    const [ev, tsStr] = key.split('|');
    if (legs.size < 3) continue;
    if (!resolvedEvents.has(ev)) continue;
    const s = sum([...legs.values()]);
    if (s < 1.05) continue;
    qualifying.push({ ev, ts: Number(tsStr), legs, sum: round4(s) });
  }
  qualifying.sort((a, b) => a.ts - b.ts || a.ev.localeCompare(b.ev));

  const trades = [];
  const usedEvents = new Set();
  const skippedNoExecutableLeg = [];
  for (const g of qualifying) {
    if (usedEvents.has(g.ev)) continue;
    // richest leg with executable NO price (q = 1 - mid in [0.01, 0.99])
    const candidates = [...g.legs.entries()]
      .map(([t, px]) => ({ t, px }))
      .filter((x) => 1 - x.px >= MIN_PRICE && 1 - x.px <= MAX_PRICE)
      .sort((a, b) => b.px - a.px || a.t.localeCompare(b.t));
    if (!candidates.length) {
      skippedNoExecutableLeg.push({ event: g.ev, ts: g.ts, sum: g.sum });
      continue;
    }
    const pick = candidates[0];
    const r = resultMap.get(pick.t);
    if (!r) continue;
    const q = 1 - pick.px;
    const fee = takerFee(q, pick.t);
    const won = r.result === 'no';
    const net = (won ? 1 - q : -q) - fee;
    usedEvents.add(g.ev);
    trades.push({
      hypothesis: 'H-Z-3',
      ticker: pick.t,
      event: g.ev,
      topic: r.topic,
      side: 'no',
      entryPrice: round4(q),
      fee,
      result: r.result,
      net: round4(net),
      entryTs: g.ts * 1000,
      entryIso: new Date(g.ts * 1000).toISOString(),
      legs: g.legs.size,
      sumAtEntry: g.sum,
      legMid: pick.px,
      reason: `First qualifying same-timestamp group for event: ${g.legs.size} legs, YES-mid sum ${g.sum.toFixed(2)} >= 1.05; buy NO on richest leg ${pick.t} (mid ${pick.px.toFixed(2)}) at ${round4(q).toFixed(4)}, taker fee ${fee.toFixed(4)}.`,
      kalshiUrl: r.kalshiUrl,
      apiUrl: r.apiUrl,
      source: 'engine-state.history',
    });
  }
  trades.sort((a, b) => a.entryTs - b.entryTs || a.ticker.localeCompare(b.ticker));
  return { trades, qualifyingGroups: qualifying.length, skippedNoExecutableLeg };
}

// ---------------------------------------------------------------- main
export function runLab() {
  guardExcluded.hz1 = 0;
  guardExcluded.hz2 = 0;
  guardExcluded.hz3 = 0;
  const t1 = buildHZ1();
  const t2 = buildHZ2();
  const t3res = buildHZ3();
  const t3 = t3res.trades;

  const h1 = evaluate(
    'H-Z-1',
    'Markets whose last observed YES price >= 0.85 settle YES more often than price + taker fee implies (favorite-side convergence).',
    t1,
    { universe: 'markets.json finalized rows (last >= 0.85) + tick-history fallback for resolved tickers' }
  );
  const h2 = evaluate(
    'H-Z-2',
    'Catalyst-less >= $0.10 quote_mid swings confirmed by a two-sided book are overreactions; fading them to settlement has positive fee-adjusted expectancy.',
    t2,
    { universe: 'alerts.json: basis=quote_mid, |delta|>=0.10, no catalysts, two-sided stored book, final result known' }
  );
  const h3 = evaluate(
    'H-Z-3',
    'When same-timestamp YES-mid sums across >= 3 legs of a resolved event reach >= 1.05, the richest leg is overpriced; buying NO on it has positive fee-adjusted expectancy.',
    t3,
    {
      universe: 'engine-state history grouped by (event, ts); first qualifying ts per event',
      qualifyingGroups: t3res.qualifyingGroups,
      skippedNoExecutableLeg: t3res.skippedNoExecutableLeg,
    }
  );

  const byVerdict = {};
  for (const h of [h1, h2, h3]) byVerdict[h.verdict] = (byVerdict[h.verdict] || 0) + 1;

  return {
    schema: 'zencoryx-session-043a4aeb-lab-v1',
    generatedBy: 'scripts/session-043a4aeb/lab.mjs',
    preRegistration: 'scripts/session-043a4aeb/HYPOTHESIS.md (frozen 2026-12-18, commit b51a1cf)',
    environment: 'demo',
    offline: true,
    dataSummary: {
      markets: markets.length,
      marketsFinalized: markets.filter((m) => m.result === 'yes' || m.result === 'no').length,
      resolutions: resolutions.length,
      alerts: alerts.length,
      historyTickers: Object.keys(history).length,
      historyObservations: Object.values(history).reduce((a, t) => a + t.length, 0),
      resultMapSize: resultMap.size,
    },
    feeModel: {
      taker: 'ceil_to_0.0001(ceil_6dp(M * 0.07 * C * P * (1 - P))), C=1',
      multiplierNote: 'M=1 default; KXBTCY and KXCITRINI M=0 (official July 7, 2026 fee schedule PDF)',
      settlementFee: 'none (official fee schedule PDF)',
      source: SOURCES.feeSchedule,
      roundingSource: SOURCES.feeRounding,
    },
    executionGuard: {
      entryPriceRange: [MIN_PRICE, MAX_PRICE],
      source: SOURCES.demoExecHealth + ' (caps verified live 2026-12-18) + ' + SOURCES.createOrderV2,
    },
    verdictCounts: byVerdict,
    guardExcluded: { ...guardExcluded },
    executiveFinding: null, // filled below
    hypotheses: [h1, h2, h3],
    sources: Object.values(SOURCES),
  };
}

function fillExecutive(results) {
  const parts = results.hypotheses.map((h) => `${h.id}: ${h.verdict} (n=${h.n}, meanNet=$${h.meanNet ?? 'n/a'})`);
  const anyRobust = results.hypotheses.some((h) => h.verdict === 'ROBUST');
  results.executiveFinding =
    `Pre-registered re-test on committed demo snapshots (2026-12-18): ${parts.join(' · ')}. ` +
    (anyRobust
      ? 'At least one hypothesis reached ROBUST — forward paper testing required before any deployment claim.'
      : 'No hypothesis reached ROBUST; profitability is NOT demonstrated on this data. Do not deploy capital on these signals.');
  return results;
}

function main() {
  const check = process.argv.includes('--check');
  const results = fillExecutive(runLab());
  const json = JSON.stringify(results, null, 2) + '\n';
  if (check) {
    if (!existsSync(OUT_FILE)) {
      console.error('--check failed: output file missing:', OUT_FILE);
      process.exit(1);
    }
    const current = readFileSync(OUT_FILE, 'utf8');
    if (current !== json) {
      console.error('--check failed: lab output differs from committed file (re-run lab and commit).');
      process.exit(1);
    }
    console.log('lab --check OK (deterministic, matches committed output)');
    return;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_FILE, json);
  for (const h of results.hypotheses) {
    console.log(
      `${h.id}: ${h.verdict} | n=${h.n} meanNet=$${h.meanNet} total=$${h.totalNet} p=${h.permutation.p} wf=${h.walkForward.pass} loeo=${h.loeo.pass} hhi=${h.concentration.hhi}`
    );
  }
  console.log('wrote', OUT_FILE);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
