#!/usr/bin/env node
/**
 * Session 678fb3c7 — H-678-A / H-678-B pre-registered hypothesis runner.
 *
 * Frozen plan: scripts/session-678fb3c7/HYPOTHESIS.md (committed before this run).
 * Frozen input: docs/strategy-lab/data/history-dataset.json (Kalshi DEMO, public
 * unauthenticated REST, collected 2026-12-18T05:32:17Z; authUsed=false).
 *
 * No network. No credentials. No orders. Deterministic (fixed seeds, no Math.random).
 *
 * Usage: node scripts/session-678fb3c7/run-h678.mjs [--out <path>]
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { takerFee, FEE_SCHEDULE_URL } from '../strategy-lab/fees.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const DATASET_PATH = resolve(ROOT, 'docs/strategy-lab/data/history-dataset.json');

const H72 = 72 * 3600;
const CONTRACTS = 10;
const FAV_HI = [0.8, 0.99];
const FAV_LO = [0.01, 0.2];
const PERM_DRAWS = 2000;
const BOOT_REPS = 2000;

// Deterministic PRNG (mulberry32) — fixed seeds from the pre-registration.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function feeFor(price, seriesTicker) {
  return takerFee(price, CONTRACTS, { seriesTicker, rounding: 'cent' });
}

/** Build the H-678-A tradeable set from the frozen dataset. Pure. */
function buildTrades(dataset) {
  const accounting = {
    marketsTotal: dataset.markets.length,
    settled: 0, barsOk: 0, closeTsOk: 0, eligible72h: 0,
    excl_no_bar_72h: 0, excl_gray_zone: 0, excl_null_obs: 0,
  };
  const trades = [];
  for (const m of dataset.markets) {
    if (m.result !== 'yes' && m.result !== 'no') continue;
    if (m.settlement_value === null || m.settlement_value === undefined) continue;
    accounting.settled += 1;
    const bars = (m.bars || []).filter((b) => b && b.c !== null && b.c !== undefined);
    if (bars.length < 5) continue;
    accounting.barsOk += 1;
    if (!m.close_ts) continue;
    accounting.closeTsOk += 1;
    const obs = bars.filter((b) => b.t <= m.close_ts - H72);
    if (!obs.length) { accounting.excl_no_bar_72h += 1; continue; }
    accounting.eligible72h += 1;
    const b = obs[obs.length - 1];
    const c = b.c;
    const settlementYes = m.result === 'yes';
    const base = {
      ticker: m.ticker,
      event_ticker: m.event_ticker,
      series_ticker: m.series_ticker,
      topic: m.topic || 'unknown',
      category: m.category || null,
      title: m.title,
      close_ts: m.close_ts,
      obs_t: b.t,
      c,
      bid: b.bid,
      ask: b.ask,
      settlement_value: m.settlement_value,
      settlementYes,
      kalshi_url: m.kalshi_url || null,
      api_url: m.api_url || null,
      candle_url: m.candle_url || null,
      apiBase: dataset.apiBase,
      interior: b.bid != null && b.ask != null && b.bid > 0 && b.bid < 1 && b.ask > 0 && b.ask < 1,
      priorBars72h: obs.length,
    };
    if (c >= FAV_HI[0] && c <= FAV_HI[1]) {
      trades.push({ ...base, side: 'yes', price: c, kind: 'yes-favorite' });
    } else if (c >= FAV_LO[0] && c <= FAV_LO[1]) {
      trades.push({ ...base, side: 'no', price: +(1 - c).toFixed(4), kind: 'no-favorite' });
    } else {
      accounting.excl_gray_zone += 1;
    }
  }
  return { trades, accounting };
}

function pnlFor(trade, priceOverride = null, feeMult = 1) {
  const p = priceOverride !== null ? Math.min(0.999, priceOverride) : trade.price;
  const fee = feeFor(p, trade.series_ticker) * feeMult;
  const payoff = trade.side === 'yes' ? trade.settlement_value : 1 - trade.settlement_value;
  return { p, fee, payoff, pnl: CONTRACTS * (payoff - p) - fee };
}

function permPvalue(trades, seed, mode) {
  const rnd = mulberry32(seed);
  const observed = trades.reduce((s, t) => s + pnlFor(t).pnl, 0);
  let ge = 0;
  for (let d = 0; d < PERM_DRAWS; d++) {
    let net = 0;
    for (const t of trades) {
      const p = t.price;
      const fee = feeFor(p, t.series_ticker);
      const settlementYes = rnd() < 0.5;
      const payoff = (t.side === 'yes') === settlementYes ? 1 : 0;
      net += CONTRACTS * (payoff - p) - fee;
    }
    if (net >= observed) ge += 1;
  }
  return { observedNet: observed, nullMeanPerTrade: null, p: ge / PERM_DRAWS, draws: PERM_DRAWS, seed, mode };
}

function calibratedNullPvalue(trades, seed) {
  const rnd = mulberry32(seed);
  const observed = trades.reduce((s, t) => s + pnlFor(t).pnl, 0);
  let ge = 0;
  for (let d = 0; d < PERM_DRAWS; d++) {
    let net = 0;
    for (const t of trades) {
      const p = t.price;
      const fee = feeFor(p, t.series_ticker);
      const settlementYes = rnd() < p; // null: price is calibrated
      const payoff = (t.side === 'yes') === settlementYes ? 1 : 0;
      net += CONTRACTS * (payoff - p) - fee;
    }
    if (net >= observed) ge += 1;
  }
  return { p: ge / PERM_DRAWS, draws: PERM_DRAWS, seed, mode: 'calibrated-null (sensitivity, not a gate)' };
}

function bootstrapCi(trades, seed) {
  const rnd = mulberry32(seed);
  const pnl = trades.map((t) => pnlFor(t).pnl);
  const means = [];
  for (let r = 0; r < BOOT_REPS; r++) {
    let s = 0;
    for (let i = 0; i < pnl.length; i++) s += pnl[Math.floor(rnd() * pnl.length)];
    means.push(s / pnl.length);
  }
  means.sort((a, b) => a - b);
  const q = (x) => means[Math.min(means.length - 1, Math.max(0, Math.floor(x * means.length)))];
  return { meanPerTrade: pnl.reduce((a, b) => a + b, 0) / pnl.length, ci95: [q(0.025), q(0.975)], reps: BOOT_REPS, seed };
}

function walkForward(trades) {
  const sorted = [...trades].sort((a, b) => (a.close_ts - b.close_ts) || a.ticker.localeCompare(b.ticker));
  const mid = Math.floor(sorted.length / 2);
  const halves = [sorted.slice(0, mid), sorted.slice(mid)];
  const out = halves.map((h) => ({ n: h.length, net: h.reduce((s, t) => s + pnlFor(t).pnl, 0) }));
  return { splitByMedianCloseTs: true, firstHalf: out[0], secondHalf: out[1] };
}

function slippageStress(trades, cents) {
  const add = cents / 100;
  const net = trades.reduce((s, t) => s + pnlFor(t, t.price + add).pnl, 0);
  return { addCentsPerContract: cents, net };
}

function feeStress(trades, mult) {
  const net = trades.reduce((s, t) => s + pnlFor(t, null, mult).pnl, 0);
  return { feeMult: mult, net };
}

function topicBreadth(trades) {
  const counts = {};
  for (const t of trades) counts[t.topic] = (counts[t.topic] || 0) + 1;
  const total = trades.length || 1;
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const max = sorted[0] ? { topic: sorted[0][0], share: sorted[0][1] / total } : null;
  return { counts, max, flag60: max ? max.share > 0.6 : false };
}

/** Hard gates G2–G6 for one trade set (G1 checked separately). */
function gates(trades, seedBase) {
  const net = trades.reduce((s, t) => s + pnlFor(t).pnl, 0);
  const g2 = permPvalue(trades, seedBase + 0, 'coin-flip null');
  const g3 = bootstrapCi(trades, seedBase + 1);
  const g4 = walkForward(trades);
  const g5 = slippageStress(trades, 1);
  const g6 = feeStress(trades, 1.5);
  return {
    net,
    g2_permutation: { ...g2, pass: g2.p < 0.05 },
    g2b_calibrated_null_sensitivity: calibratedNullPvalue(trades, seedBase + 9),
    g3_bootstrap: { ...g3, pass: g3.ci95[0] > 0 }, // gate: CI of mean P&L/trade entirely above 0
    g4_walkforward: { ...g4, pass: g4.firstHalf.net > 0 && g4.secondHalf.net > 0 },
    g5_slippage: { ...g5, pass: g5.net > 0 },
    g6_fee_stress: { ...g6, pass: g6.net > 0 },
  };
}

function verdictA(trades, g) {
  if (trades.length < 30) return 'INSUFFICIENT_SAMPLE';
  const all = g.g2_permutation.pass && g.g3_bootstrap.pass && g.g4_walkforward.pass && g.g5_slippage.pass && g.g6_fee_stress.pass;
  if (g.net <= 0) return 'REJECTED';
  return all ? 'ROBUST' : 'NOT_ROBUST (positive but fragile)';
}

function labelPerm(trades, seed) {
  const rnd = mulberry32(seed);
  const nInt = trades.filter((t) => t.interior).length;
  const observed = meanPnl(trades.filter((t) => t.interior)) - meanPnl(trades.filter((t) => !t.interior));
  let ge = 0;
  const pnl = trades.map((t) => pnlFor(t).pnl);
  for (let d = 0; d < PERM_DRAWS; d++) {
    const idx = trades.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    const a = idx.slice(0, nInt).reduce((s, i) => s + pnl[i], 0) / (nInt || 1);
    const b = idx.slice(nInt).reduce((s, i) => s + pnl[i], 0) / (trades.length - nInt || 1);
    if (a - b >= observed) ge += 1;
  }
  return { observedDeltaMeanPerTrade: observed, p: ge / PERM_DRAWS, draws: PERM_DRAWS, seed, nInterior: nInt, nOneSided: trades.length - nInt };
}
function meanPnl(ts) {
  if (!ts.length) return 0;
  return ts.reduce((s, t) => s + pnlFor(t).pnl, 0) / ts.length;
}

function calibrationDescriptives(dataset) {
  const obs = [];
  for (const m of dataset.markets) {
    if (m.result !== 'yes' && m.result !== 'no') continue;
    const bars = (m.bars || []).filter((b) => b && b.c !== null && b.c !== undefined);
    if (bars.length < 5 || !m.close_ts) continue;
    const cand = bars.filter((b) => b.t <= m.close_ts - H72);
    if (!cand.length) continue;
    const b = cand[cand.length - 1];
    obs.push({ c: b.c, yes: m.result === 'yes', topic: m.topic || 'unknown' });
  }
  const bins = Array.from({ length: 10 }, (_, i) => ({ lo: +(i * 0.1).toFixed(1), hi: +((i + 1) * 0.1).toFixed(1), n: 0, sumC: 0, yes: 0 }));
  let brier = 0;
  for (const o of obs) {
    brier += (o.c - (o.yes ? 1 : 0)) ** 2;
    const i = Math.min(9, Math.max(0, Math.floor(o.c / 0.1)));
    bins[i].n += 1; bins[i].sumC += o.c; bins[i].yes += o.yes ? 1 : 0;
  }
  for (const b of bins) {
    b.meanPrice = b.n ? b.sumC / b.n : null;
    b.empYesRate = b.n ? b.yes / b.n : null;
    b.binomialZ = b.n && b.meanPrice !== null && b.meanPrice > 0 && b.meanPrice < 1
      ? (b.empYesRate - b.meanPrice) / Math.sqrt((b.meanPrice * (1 - b.meanPrice)) / b.n)
      : null;
  }
  return { n: obs.length, brierScore: +(brier / (obs.length || 1)).toFixed(4), bins };
}

function timeSliceDescriptives(dataset) {
  const slices = { le24h: { n: 0, sumErr: 0 }, gt24le72h: { n: 0, sumErr: 0 }, gt72h: { n: 0, sumErr: 0 } };
  for (const m of dataset.markets) {
    if (m.result !== 'yes' && m.result !== 'no') continue;
    const bars = (m.bars || []).filter((b) => b && b.c !== null && b.c !== undefined);
    if (bars.length < 5 || !m.close_ts) continue;
    const pre = bars.filter((b) => b.t < m.close_ts);
    if (!pre.length) continue;
    const b = pre[pre.length - 1];
    const tau = m.close_ts - b.t;
    const key = tau <= 24 * 3600 ? 'le24h' : tau <= 72 * 3600 ? 'gt24le72h' : 'gt72h';
    slices[key].n += 1;
    slices[key].sumErr += Math.abs(b.c - m.settlement_value);
  }
  for (const k of Object.keys(slices)) {
    slices[k].meanAbsErr = slices[k].n ? +(slices[k].sumErr / slices[k].n).toFixed(4) : null;
  }
  return slices;
}

/** Pure end-to-end computation on a parsed dataset object. */
export function runH678(dataset) {
  const { trades, accounting } = buildTrades(dataset);
  const g = gates(trades, 6781);
  const breadth = topicBreadth(trades);
  const tradesWithPnl = trades.map((t) => {
    const r = pnlFor(t);
    return { ...t, entryFee: r.fee, payoff: r.payoff, pnl: r.pnl };
  });
  const favSplit = {
    'yes-favorite': { n: trades.filter((t) => t.kind === 'yes-favorite').length, net: trades.filter((t) => t.kind === 'yes-favorite').reduce((s, t) => s + pnlFor(t).pnl, 0) },
    'no-favorite': { n: trades.filter((t) => t.kind === 'no-favorite').length, net: trades.filter((t) => t.kind === 'no-favorite').reduce((s, t) => s + pnlFor(t).pnl, 0) },
  };
  // H-678-B
  const interior = trades.filter((t) => t.interior);
  const gB = gates(interior, 6784);
  const lb = labelPerm(trades, 6783);
  const breadthB = topicBreadth(interior);
  let verdictB;
  if (interior.length < 30) verdictB = 'LOW_N';
  else if (lb.p >= 0.05 || gB.net <= 0) verdictB = 'REJECTED';
  else verdictB = 'SUPPORTED';
  return {
    schema: 'zencoryx-h678-v1',
    datasetCollectedAt: dataset.collectedAt,
    datasetApiBase: dataset.apiBase,
    datasetAuthUsed: dataset.authUsed,
    environment: dataset.environment || 'demo',
    preRegistration: 'scripts/session-678fb3c7/HYPOTHESIS.md',
    rule: {
      horizon: 'last bar with t <= close_ts - 72h',
      contracts: CONTRACTS,
      yesFavorite: '0.80 <= c <= 0.99 -> buy YES at c',
      noFavorite: '0.01 <= c <= 0.20 -> buy NO at (1-c)',
      fee: 'official taker round_up(0.07*C*P*(1-P)), cent rounding, series overrides (scripts/strategy-lab/fees.mjs)',
      feeSource: FEE_SCHEDULE_URL,
      exit: 'settlement ($1/$0); settlement fee $0.00',
      basis: 'last-price (bar close c); slippage handled by +1c/+2c stress, not a fill model',
    },
    universe: accounting,
    h678a: {
      n: trades.length,
      verdict: verdictA(trades, g),
      netPnl: g.net,
      meanPerTrade: trades.length ? g.net / trades.length : 0,
      winRate: trades.length ? trades.filter((t) => pnlFor(t).pnl > 0).length / trades.length : 0,
      gates: g,
      topicBreadth: breadth,
      favoriteSplit: favSplit,
      slip2c: slippageStress(trades, 2),
    },
    h678b: {
      n: interior.length,
      nOneSided: trades.length - interior.length,
      verdict: verdictB,
      labelPermutation: lb,
      subsetGates: gB,
      subsetNetPnl: gB.net,
      subsetMeanPerTrade: interior.length ? gB.net / interior.length : 0,
      topicBreadth: breadthB,
    },
    descriptives: {
      calibration: calibrationDescriptives(dataset),
      timeToCloseSlices: timeSliceDescriptives(dataset),
    },
    trades: tradesWithPnl,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const raw = readFileSync(DATASET_PATH);
  const dataset = JSON.parse(raw.toString('utf8'));
  const outPath = resolve(ROOT, 'data/session-678fb3c7/h678-results.json');
  const oi = process.argv.indexOf('--out');
  const target = oi !== -1 && process.argv[oi + 1] ? resolve(process.argv[oi + 1]) : outPath;
  const result = runH678(dataset);
  result.inputSha256 = sha256(raw);
  result.runNote = 'deterministic offline replay of committed demo data; no API calls, no orders, no account reads';
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(result, null, 2) + '\n');
  const a = result.h678a, b = result.h678b;
  console.log(`H-678-A n=${a.n} net=$${a.netPnl.toFixed(2)} verdict=${a.verdict}`);
  console.log(`  gates: perm p=${a.gates.g2_permutation.p} boot=${JSON.stringify(a.gates.g3_bootstrap.ci95)} wf=${a.gates.g4_walkforward.firstHalf.net > 0 && a.gates.g4_walkforward.secondHalf.net > 0} slip=${a.gates.g5_slippage.net > 0} fee15=${a.gates.g6_fee_stress.net > 0} breadthFlag=${a.topicBreadth.flag60}`);
  console.log(`H-678-B n=${b.n} (one-sided ${b.nOneSided}) delta=$${b.labelPermutation.observedDeltaMeanPerTrade.toFixed(4)}/trade p=${b.labelPermutation.p} verdict=${b.verdict}`);
  console.log(`wrote ${target}`);
}
