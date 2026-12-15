#!/usr/bin/env node
/**
 * session eed557b7 — pre-registered strategy lab.
 * Scoring rules are frozen in scripts/session-eed557b7/HYPOTHESIS.md; this
 * runner cannot change them at run time. Deterministic (fixed seeds), zero
 * runtime dependencies, Kalshi DEMO data only.
 *
 * Usage: node scripts/session-eed557b7/lab.mjs
 * Env:   EED_LAB_NOW=<ms>   pin the generated timestamp (tests use this)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// EED_LAB_OUT redirects outputs (tests use a temp dir); site copy is skipped then.
const OUT_DIR = process.env.EED_LAB_OUT ? path.resolve(process.env.EED_LAB_OUT) : path.join(ROOT, 'data/session-eed557b7');
const SITE_DIR = path.join(ROOT, 'docs/session-eed557b7/data');
const NOW_MS = process.env.EED_LAB_NOW ? Number(process.env.EED_LAB_NOW) : Date.now();

const SEED_BOOTSTRAP = 5577;
const SEED_PERM = 5578;
const SEED_BOOTSTRAP2 = 5579;
const SEED_PERM2 = 5580;
const REPS_BOOT = 2000;
const REPS_PERM = 2000;
const MIN_N = 30;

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
function round4(x) { return Math.round(x * 10000) / 10000; }
function wilson(w, n) {
  if (!n) return { lo: null, hi: null };
  const z = 1.959963984540054;
  const phat = w / n;
  const denom = 1 + (z * z) / n;
  const center = (phat + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((phat * (1 - phat)) / n + (z * z) / (4 * n * n))) / denom;
  return { lo: round4(Math.max(0, center - half)), hi: round4(Math.min(1, center + half)) };
}
function quantile(sorted, q) {
  if (!sorted.length) return null;
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}
function netOf(trades, slip = 0) {
  return round4(trades.reduce((s, t) => s + (t.payout - (t.entry + slip)) - t.fee, 0));
}
function tradeNet(t, slip = 0) {
  return (t.payout - (t.entry + slip)) - t.fee;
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
    n, mean: round4(means.reduce((a, b) => a + b, 0) / reps),
    ci95: [round4(quantile(means, 0.025)), round4(quantile(means, 0.975))],
    reps, seed,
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
        s += (1 - t.payout - entryAlt) - feePerContract(entryAlt);
      }
    }
    nulls.push(s);
    if (s >= actual - 1e-9) ge++;
  }
  nulls.sort((a, b) => a - b);
  return {
    actual, nullMean: round4(nulls.reduce((a, b) => a + b, 0) / reps),
    nullP95: round4(quantile(nulls, 0.95)), p: round4(ge / reps), reps, seed,
  };
}
function walkForwardHalves(trades) {
  const sorted = [...trades].sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const cut = Math.floor(sorted.length / 2);
  const train = sorted.slice(0, cut), test = sorted.slice(cut);
  return {
    trainN: train.length, testN: test.length,
    trainNet: netOf(train), testNet: netOf(test),
    oosPositive: test.length > 0 && netOf(test) > 0,
  };
}
function leaveOneTopicOut(trades) {
  const topics = [...new Set(trades.map((t) => t.topic))].sort();
  const overall = netOf(trades);
  const rows = topics.map((tp) => ({ topic: tp, netWithout: netOf(trades.filter((t) => t.topic !== tp)) }));
  const flips = overall > 0 ? rows.filter((r) => r.netWithout <= 0).map((r) => r.topic) : topics;
  return { overall, rows, signFlipsWhenRemoved: flips, ok: overall > 0 && flips.length === 0 };
}
function topicBreadth(trades) {
  const byTopic = {};
  for (const t of trades) byTopic[t.topic] = (byTopic[t.topic] || 0) + 1;
  const n = trades.length;
  const topicsWith3 = Object.entries(byTopic).filter(([, c]) => c >= 3).map(([k]) => k);
  const maxShare = n ? round4(Math.max(...Object.values(byTopic)) / n) : null;
  return { byTopic, topicsWith3, maxShare, ok: topicsWith3.length >= 3 && maxShare !== null && maxShare <= 0.6 };
}
function costStress(trades) {
  const s1 = netOf(trades, 0.01), s2 = netOf(trades, 0.02);
  return { slip1: { net: s1, ok: s1 > 0 }, slip2: { net: s2, ok: s2 > 0 } };
}
function verdictOf({ n, net, topicGate, boot, perm, wf, stress }) {
  if (n === 0) return 'INCONCLUSIVE';
  if (net <= 0) return 'REJECTED';
  if (n >= MIN_N && perm.p !== null && perm.p >= 0.05) return 'REJECTED';
  if (n < MIN_N || !topicGate) return 'LOW_N';
  const all = boot.ci95[0] !== null && boot.ci95[0] > 0
    && perm.p !== null && perm.p < 0.05
    && wf.oosPositive
    && stress.slip1.ok && stress.slip2.ok;
  return all ? 'ROBUST' : 'INCONCLUSIVE';
}
function summarize(trades) {
  const n = trades.length;
  const wins = trades.filter((t) => tradeNet(t) > 0).length;
  const net = netOf(trades);
  const stake = round4(trades.reduce((s, t) => s + t.entry, 0));
  return {
    n, wins, losses: n - wins, winRate: n ? round4(wins / n) : null,
    wilson95: wilson(wins, n), net, meanPerTrade: n ? round4(net / n) : null,
    grossPayout: round4(trades.reduce((s, t) => s + t.payout, 0)),
    totalFees: round4(trades.reduce((s, t) => s + t.fee, 0)),
    totalStake: stake, roiOnStake: stake > 0 ? round4(net / stake) : null,
  };
}
function scoreBattery(trades, seeds) {
  const boot = bootstrapMeanNet(trades, { seed: seeds.boot, reps: REPS_BOOT });
  const perm = permutationTest(trades, { seed: seeds.perm, reps: REPS_PERM });
  const wf = walkForwardHalves(trades);
  const loo = leaveOneTopicOut(trades);
  const breadth = topicBreadth(trades);
  const stress = costStress(trades);
  const gates = {
    sampleGate: trades.length >= MIN_N,
    topicBreadth: breadth.ok,
    bootstrapCiAboveZero: boot.ci95[0] !== null && boot.ci95[0] > 0,
    permutationP_lt_005: perm.p !== null && perm.p < 0.05,
    oosPositive: wf.oosPositive,
    looNoSignFlip: loo.ok,
    survivesSlip1: stress.slip1.ok,
    survivesSlip2: stress.slip2.ok,
  };
  const verdict = verdictOf({ n: trades.length, net: netOf(trades), topicGate: breadth.ok, boot, perm, wf, stress });
  return { battery: { bootstrap: boot, permutation: perm, walkForward: wf, leaveOneTopicOut: loo, topicBreadth: breadth, costStress: stress }, gates, verdict };
}

// ------------------------------------------------------ H-EED-1: consensus fade
function buildH1({ alertsPath, resolutionsPath }) {
  const alertsDoc = readJson(alertsPath);
  const resDoc = readJson(resolutionsPath);
  const resMap = new Map();
  for (const r of resDoc.resolutions || []) {
    if (r && r.ticker && ['yes', 'no'].includes(r.result)) resMap.set(r.ticker, r);
  }
  const sorted = [...(alertsDoc.alerts || [])].sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const first = new Map();
  for (const a of sorted) if (!first.has(a.ticker)) first.set(a.ticker, a);

  const all = [];      // full deduped resolved universe (controls B1/B2)
  const agreement = [];// H-EED-1 primary trades (fade side == model side)
  const accounting = {
    alertsTotal: sorted.length, uniqueTickers: first.size,
    excludedDirection: 0, excludedModel: 0, excludedPrice: 0,
    pendingUnresolved: 0, resolvedUniverse: 0, agreementTrades: 0,
  };
  for (const a of first.values()) {
    if (!['up', 'down'].includes(a.direction)) { accounting.excludedDirection++; continue; }
    const m = a.model;
    if (!m || !['yes', 'no'].includes(m.side)) { accounting.excludedModel++; continue; }
    const price = Number(m.price);
    if (!(price > 0 && price < 1)) { accounting.excludedPrice++; continue; }
    const res = resMap.get(a.ticker);
    if (!res) { accounting.pendingUnresolved++; continue; }
    accounting.resolvedUniverse++;
    const fadeSide = a.direction === 'up' ? 'no' : 'yes';
    const yesLast = Number(a.to);
    const fadeEntryLast = a.direction === 'up'
      ? (Number.isFinite(yesLast) ? 1 - yesLast : null)
      : yesLast;
    const base = {
      ticker: a.ticker, topic: a.topic, ts: a.ts, iso: a.iso,
      direction: a.direction, fadeSide, modelSide: m.side,
      agree: m.side === fadeSide,
      modelPrice: round4(price),
      fadeEntryLast: fadeEntryLast != null && fadeEntryLast > 0 && fadeEntryLast < 1 ? round4(fadeEntryLast) : null,
      settlementTs: res.settlementTs || null, result: res.result,
      delta: a.delta ?? null, alertId: a.id || null,
      kalshi_url: a.kalshi_url || null, source_url: a.source_url || null,
    };
    // B2: model side at model price, full universe
    const entryB2 = price, feeB2 = feePerContract(entryB2);
    all.push({
      ...base, strategy: 'B2-model-only', side: m.side, entry: round4(entryB2),
      fee: round4(feeB2), payout: res.result === m.side ? 1 : 0,
    });
    if (m.side === fadeSide) {
      accounting.agreementTrades++;
      agreement.push({
        ...base, strategy: 'H-EED-1', side: m.side, entry: round4(entryB2),
        fee: round4(feeB2), payout: res.result === m.side ? 1 : 0,
      });
    }
  }
  all.sort((x, y) => x.ts - y.ts);
  agreement.sort((x, y) => x.ts - y.ts);
  // B1: fade-only on full universe at last-price basis (erratum §1); drop rows lacking a price
  const b1 = all.filter((t) => t.fadeEntryLast != null).map((t) => ({
    ...t, strategy: 'B1-fade-only', side: t.fadeSide, entry: t.fadeEntryLast,
    fee: round4(feePerContract(t.fadeEntryLast)), payout: t.result === t.fadeSide ? 1 : 0,
  }));
  return { agreement, b1, all, accounting, threshold: alertsDoc.threshold ?? 0.1 };
}

function scoreH1(build) {
  const primary = build.agreement;
  const base = summarize(primary);
  const { battery, gates, verdict } = scoreBattery(primary, { boot: SEED_BOOTSTRAP, perm: SEED_PERM });
  const b1sum = summarize(build.b1);
  const b2sum = summarize(build.all);
  const agreeCount = build.agreement.length;
  const resolvedUniverse = build.accounting.resolvedUniverse;
  return {
    id: 'H-EED-1',
    name: 'Two-signal consensus fade (agreement filter)',
    claim: 'Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.',
    universe: { ...build.accounting, b1PricedRows: build.b1.length },
    threshold: build.threshold,
    base,
    controls: {
      B1_fade_only: { ...b1sum, note: 'full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)' },
      B2_model_only: { ...b2sum, note: 'full deduped resolved universe, model side at model price' },
      B3: 'coin-flip null scored by the permutation test',
    },
    agreement: {
      resolvedUniverse, agreeCount,
      agreeRate: resolvedUniverse ? round4(agreeCount / resolvedUniverse) : null,
      wilson95: wilson(agreeCount, resolvedUniverse),
      structuralNote: 'model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.',
      sideIsAlwaysFade: agreeCount === resolvedUniverse && resolvedUniverse > 0,
    },
    battery, gates, verdict,
    trades: primary,
  };
}

// ------------------------------------- H-EED-2: liquidity-filtered candlestick fade
function topicVolThresholds(markets, beforeTs = null) {
  const byTopic = {};
  for (const m of markets) {
    if (!m.topic_strict) continue;
    for (const b of m.bars || []) {
      if (beforeTs != null && b.t >= beforeTs) continue;
      const v = Number(b.v);
      if (Number.isFinite(v) && v >= 0) (byTopic[m.topic] ||= []).push(v);
    }
  }
  const out = {};
  for (const [tp, vols] of Object.entries(byTopic)) {
    vols.sort((a, b) => a - b);
    out[tp] = { threshold: quantile(vols, 0.75), bars: vols.length };
  }
  return out;
}
function firstSwing(m, volThreshold) {
  const bars = [...(m.bars || [])].sort((a, b) => a.t - b.t);
  let prevMid = null;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const bid = Number(b.bid), ask = Number(b.ask);
    const valid = Number.isFinite(bid) && Number.isFinite(ask) && ask > bid && bid >= 0 && ask <= 1;
    const mid = valid ? (bid + ask) / 2 : null;
    if (prevMid != null && mid != null && Math.abs(mid - prevMid) >= 0.10) {
      const dir = mid > prevMid ? 'up' : 'down';
      const vol = Number(b.v);
      const filtered = Number.isFinite(volThreshold) ? !(vol >= volThreshold) : false;
      return { i, bar: b, mid, prevMid, dir, vol, filtered };
    }
    prevMid = mid;
  }
  return null;
}
function evaluateSwing(m, swing, volThreshold) {
  const bars = [...(m.bars || [])].sort((a, b) => a.t - b.t);
  const next = bars[swing.i + 1];
  let excluded = null, entry = null, side = null;
  if (swing.filtered) excluded = 'volume-below-tercile';
  else if (!next) excluded = 'no-next-bar';
  else {
    const nb = Number(next.bid), na = Number(next.ask);
    if (!Number.isFinite(nb) || !Number.isFinite(na) || na <= nb) excluded = 'next-bar-quotes-missing';
    else if (na - nb > 0.06) excluded = 'spread-over-0.06';
    else {
      side = swing.dir === 'up' ? 'no' : 'yes';
      const price = side === 'yes' ? na : 1 - nb;
      if (!(price > 0 && price < 1)) excluded = 'entry-price-out-of-range';
      else if (price > 0.99) excluded = 'entry-price-over-0.99';
      else entry = round4(price);
    }
  }
  return {
    ticker: m.ticker, topic: m.topic, result: m.result,
    swingTs: swing.bar.t, swingMid: round4(swing.mid),
    prevMid: round4(swing.prevMid),
    delta: round4(swing.mid - swing.prevMid),
    direction: swing.dir, swingVolume: swing.vol,
    volThreshold: Number.isFinite(volThreshold) ? volThreshold : null,
    excluded, side, entry, entryTs: excluded ? null : next ? next.t : null,
    settlementTs: m.settlement_ts || null, settlementIso: m.settlement_iso || null,
    api_url: m.api_url || null, kalshi_url: m.kalshi_url || null, title: m.title || null,
  };
}
function h2Scan(doc, { thresholds, sideOverride = null, ignoreVolume = false }) {
  const trades = [];
  const excluded = { noSwing: 0, volume: 0, other: 0 };
  for (const m of doc.markets || []) {
    if (!m.topic_strict) continue;
    if (!['yes', 'no'].includes(m.result)) continue;
    const th = ignoreVolume ? Infinity : (thresholds[m.topic] ? thresholds[m.topic].threshold : Infinity);
    const swing = firstSwing(m, th);
    if (!swing) { excluded.noSwing++; continue; }
    const row = evaluateSwing(m, swing, ignoreVolume ? Infinity : th);
    if (row.excluded === 'volume-below-tercile') { excluded.volume++; continue; }
    if (row.excluded) { excluded.other++; continue; }
    let side = row.side, entry = row.entry;
    if (sideOverride) {
      side = swing.dir === 'up' ? 'yes' : 'no'; // momentum: the side that moved
      const bars = [...(m.bars || [])].sort((a, b) => a.t - b.t);
      const idx = swing.i + 1;
      const nb = Number(bars[idx]?.bid), na = Number(bars[idx]?.ask);
      if (!Number.isFinite(nb) || !Number.isFinite(na) || na <= nb || na - nb > 0.06) continue;
      entry = round4(side === 'yes' ? na : 1 - nb);
      if (!(entry > 0 && entry < 1) || entry > 0.99) continue;
    }
    const fee = feePerContract(entry);
    trades.push({
      ...row, side, entry, fee: round4(fee), payout: m.result === side ? 1 : 0, ts: row.entryTs,
    });
  }
  trades.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  return { trades, excluded };
}

function renderReport(r) {
  const lines = [];
  lines.push('# Session eed557b7 — pre-registered lab report');
  lines.push('');
  lines.push(`- Generated: ${r.generatedIso} (deterministic run; seeds fixed)`);
  lines.push(`- Pre-registration: \`${r.preRegistration}\``);
  lines.push(`- Environment: Kalshi **demo** — ${r.officialDocs.demo_env}`);
  lines.push(`- Fee formula: ${r.feeFormula}`);
  lines.push('');
  lines.push('## Inputs (SHA-256)');
  lines.push('');
  lines.push('| File | SHA-256 | Bytes |');
  lines.push('|---|---|---|');
  for (const i of r.inputs) lines.push(`| \`${i.path}\` | \`${i.sha256}\` | ${i.bytes} |`);
  lines.push('');
  for (const h of r.hypotheses) {
    lines.push(`## ${h.id} — ${h.name}`);
    lines.push('');
    lines.push(`**Claim:** ${h.claim}`);
    lines.push('');
    lines.push(`**Verdict: \`${h.verdict}\`** — n=${h.base.n}, net=$${h.base.net}, mean/trade=$${h.base.meanPerTrade}, win rate=${h.base.winRate ?? '—'} (Wilson95 ${h.base.wilson95.lo ?? '—'}–${h.base.wilson95.hi ?? '—'}), fees=$${h.base.totalFees}.`);
    lines.push('');
    lines.push(`Universe accounting: ${JSON.stringify(h.universe)}`);
    lines.push('');
    lines.push('| Gate | Result |');
    lines.push('|---|---|');
    for (const [k, v] of Object.entries(h.gates)) lines.push(`| ${k} | ${v} |`);
    lines.push('');
    const b = h.battery;
    lines.push(`- Bootstrap (seed ${b.bootstrap.seed}, ${b.bootstrap.reps} reps): mean $${b.bootstrap.mean}, 95% CI [$${b.bootstrap.ci95[0]}, $${b.bootstrap.ci95[1]}]`);
    lines.push(`- Permutation (seed ${b.permutation.seed}, ${b.permutation.reps} reps): actual $${b.permutation.actual}, null mean $${b.permutation.nullMean}, p=${b.permutation.p}`);
    lines.push(`- Walk-forward halves: train n=${b.walkForward.trainN} net $${b.walkForward.trainNet} → test n=${b.walkForward.testN} net $${b.walkForward.testNet} (OOS positive: ${b.walkForward.oosPositive})`);
    lines.push(`- Leave-one-topic-out: sign flips when removed: ${b.leaveOneTopicOut.signFlipsWhenRemoved.join(', ') || 'none'}`);
    lines.push(`- Topic breadth: ${JSON.stringify(b.topicBreadth.byTopic)} (max share ${b.topicBreadth.maxShare}, ok=${b.topicBreadth.ok})`);
    lines.push(`- Cost stress: +1¢ → net $${b.costStress.slip1.net}; +2¢ → net $${b.costStress.slip2.net}`);
    if (b.filterRobustness) {
      lines.push(`- Filter robustness (item 8): full-data OOS n=${b.filterRobustness.fullDataOos.n} net $${b.filterRobustness.fullDataOos.net}; fold-derived OOS n=${b.filterRobustness.foldDerivedOos.n} net $${b.filterRobustness.foldDerivedOos.net}; signFlipped=${b.filterRobustness.signFlipped}`);
    }
    lines.push('');
    if (h.controls) {
      lines.push('Controls:');
      lines.push('');
      for (const [k, v] of Object.entries(h.controls)) {
        if (v && typeof v === 'object' && 'n' in v) lines.push(`- ${k}: n=${v.n} net=$${v.net} mean=$${v.meanPerTrade}${v.note ? ` — ${v.note}` : ''}`);
        else lines.push(`- ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
      }
      lines.push('');
    }
    if (h.agreement) {
      lines.push(`Agreement diagnostic: ${h.agreement.agreeCount}/${h.agreement.resolvedUniverse} resolved deduped alerts are consensus (${h.agreement.agreeRate}), Wilson95 [${h.agreement.wilson95.lo}, ${h.agreement.wilson95.hi}].`);
      if (h.agreement.structuralNote) lines.push(`> **Structural note:** ${h.agreement.structuralNote}`);
      lines.push('');
    }
  }
  lines.push('## Vigorous critique');
  lines.push('');
  for (const x of r.critique) lines.push(`- ${x}`);
  lines.push('');
  lines.push('## Prior art (for comparison)');
  lines.push('');
  for (const [k, v] of Object.entries(r.priorArt)) lines.push(`- \`${k}\`: ${v}`);
  lines.push('');
  return lines.join('\n');
}

function buildCritique(h1, h2) {
  const c = [];
  const n1 = h1.base.n, n2 = h2.base.n;
  if (h1.agreement && h1.agreement.sideIsAlwaysFade) {
    c.push('STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.');
  }
  c.push(`Sample sizes at run time: H-EED-1 n=${n1}, H-EED-2 n=${n2}; promotion gate is N>=${MIN_N}.`);
  if (n1 < MIN_N) c.push(`H-EED-1 is under-powered (n=${n1}): the frozen sample gate caps the verdict at LOW_N; a positive sign at this N proves nothing — every prior session hit the same wall.`);
  if (n2 < MIN_N) c.push(`H-EED-2 is under-powered (n=${n2}): same cap.`);
  c.push('Multiple comparisons: this is the fourth independent hypothesis family in this repo; raw p-values are reported and a lone p<0.05 would not constitute discovery without prospective confirmation.');
  c.push('Fees use the frozen standard taker formula without series overrides (erratum §3); any fee-free series present makes reported costs conservative (higher than actual).');
  c.push('H-EED-1 entries are the model ask at alert time — an observed quote, but fills are assumed at that price with no queue/latency model; the ±1¢/±2¢ stress is the only slippage model.');
  c.push('H-EED-1 agreement entries exist only where the model and the swing agree; the resolved universe is still tiny, so the agreement rate itself has a wide Wilson interval.');
  c.push('H-EED-2 volume terciles are computed in-sample by the frozen rule; battery item 8 re-derives them on the first chronological half to check the filter definition is not overfit.');
  c.push('H-EED-2 uses one swing per market (first eligible), which avoids overlapping positions but discards later swings; results do not generalize to multi-entry scaling.');
  c.push('Demo-exchange prices are noisy (known F-17) and do not imply production-market behaviour; nothing here is deployable without prospective confirmation via the paper-run loop.');
  c.push('Resolutions are taken only from recorded Kalshi results; unresolved candidates stay in the accounting as pending and are never scored.');
  return c;
}

// --------------------------------------------------------------------------- run
function main() {
  const alertsPath = path.join(ROOT, 'data/live/alerts.json');
  const resolutionsPath = path.join(ROOT, 'data/live/resolutions.json');
  const historyPath = path.join(ROOT, 'docs/strategy-lab/data/history-dataset.json');
  const hypPath = path.join(ROOT, 'scripts/session-eed557b7/HYPOTHESIS.md');

  const inputs = [
    { path: 'data/live/alerts.json', sha256: sha256File(alertsPath), bytes: readFileSync(alertsPath).length },
    { path: 'data/live/resolutions.json', sha256: sha256File(resolutionsPath), bytes: readFileSync(resolutionsPath).length },
    { path: 'docs/strategy-lab/data/history-dataset.json', sha256: sha256File(historyPath), bytes: readFileSync(historyPath).length },
    { path: 'scripts/session-eed557b7/HYPOTHESIS.md', sha256: sha256File(hypPath), bytes: readFileSync(hypPath).length },
  ];

  // ---- H-EED-1
  const h1 = scoreH1(buildH1({ alertsPath, resolutionsPath }));

  // ---- H-EED-2
  const doc = readJson(historyPath);
  const thresholds = topicVolThresholds(doc.markets);
  const mainScan = h2Scan(doc, { thresholds });
  const base = summarize(mainScan.trades);
  const { battery, gates, verdict } = scoreBattery(mainScan.trades, { boot: SEED_BOOTSTRAP2, perm: SEED_PERM2 });

  const unfiltered = h2Scan(doc, { thresholds, ignoreVolume: true });
  const momentum = h2Scan(doc, { thresholds, sideOverride: 'momentum' });

  // battery item 8: fold-derived tercile (first chronological half only)
  const mainTs = mainScan.trades.map((t) => t.ts).filter(Boolean).sort((a, b) => a - b);
  const halfTs = mainTs.length ? mainTs[Math.floor(mainTs.length / 2)] : null;
  const foldThresholds = topicVolThresholds(doc.markets, halfTs);
  const foldScan = h2Scan(doc, { thresholds: foldThresholds });
  const fullOos = mainScan.trades.filter((t) => halfTs != null && t.ts >= halfTs);
  const foldOos = foldScan.trades.filter((t) => halfTs != null && t.ts >= halfTs);
  const filterRobustness = {
    halfTs, fullDataOos: { n: fullOos.length, net: netOf(fullOos) },
    foldDerivedOos: { n: foldOos.length, net: netOf(foldOos) },
    signFlipped: fullOos.length > 0 && foldOos.length > 0 && Math.sign(netOf(fullOos)) !== Math.sign(netOf(foldOos)),
    note: 'Sign comparison only when both scans produce OOS trades; an empty scan is recorded and the gate is not applicable.',
  };
  battery.filterRobustness = filterRobustness;
  gates.filterRobustnessNoSignFlip = filterRobustness.signFlipped !== true;

  const h2 = {
    id: 'H-EED-2',
    name: 'Liquidity-filtered swing fade on settled candlesticks',
    claim: 'First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.',
    universe: {
      marketsTotal: (doc.markets || []).length,
      strictWithResult: (doc.markets || []).filter((m) => m.topic_strict && ['yes', 'no'].includes(m.result)).length,
      trades: mainScan.trades.length,
      excluded: mainScan.excluded,
      datasetStats: doc.stats ? {
        totalBars: doc.stats.totalBars, marketsStored: doc.stats.marketsStored,
        earliestSettlementIso: doc.stats.earliestSettlementIso, latestSettlementIso: doc.stats.latestSettlementIso,
      } : null,
    },
    volumeThresholds: thresholds,
    base, controls: {
      B1_unfiltered_fade: { ...summarize(unfiltered.trades), note: 'same first-swing trigger, no volume filter', excluded: unfiltered.excluded },
      B2_momentum: { ...summarize(momentum.trades), note: 'same trigger + filter, opposite (moved) side', excluded: momentum.excluded },
    },
    battery, gates, verdict,
    trades: mainScan.trades,
    sourceDocs: doc.sourceDocs || [],
  };

  // ---- fee-free series note (erratum §3)
  const feeFreeNote = [];
  for (const [tag, list] of [['H-EED-1', h1.trades], ['H-EED-2', h2.trades]]) {
    for (const t of list) {
      const series = String(t.ticker).split('-')[0].toUpperCase();
      if (series === 'KXBTCY') feeFreeNote.push(`${tag}:${t.ticker}`);
    }
  }

  const results = {
    schema: 'zencoryx-eed-lab-v1',
    generatedAt: NOW_MS,
    generatedIso: new Date(NOW_MS).toISOString(),
    environment: 'kalshi-demo',
    preRegistration: 'scripts/session-eed557b7/HYPOTHESIS.md',
    seeds: { bootstrap: SEED_BOOTSTRAP, permutation: SEED_PERM, bootstrap2: SEED_BOOTSTRAP2, permutation2: SEED_PERM2 },
    inputs, officialDocs: OFFICIAL,
    feeFormula: 'round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)',
    feeFreeSeriesNoted: feeFreeNote,
    hypotheses: [h1, h2],
    priorArt: {
      'data/strategy-lab/report.json': 'swing-fade on tick data: permutation p=0.080, CI includes 0 -> NOT ROBUST',
      'research/strategy-lab-82e871ee': 'candlestick variants REJECTED; calibration near-random',
      'data/live/strategy-lab.json': 'H0-H6: 4 INSUFFICIENT_SAMPLE, 2 PROMISING_LOW_N, 1 REJECTED',
    },
    critique: buildCritique(h1, h2),
  };

  mkdirSync(OUT_DIR, { recursive: true });
  const json = JSON.stringify(results, null, 2);
  writeFileSync(path.join(OUT_DIR, 'results.json'), json);
  const md = renderReport(results);
  writeFileSync(path.join(OUT_DIR, 'report.md'), md);
  if (!process.env.EED_LAB_OUT) {
    mkdirSync(SITE_DIR, { recursive: true });
    writeFileSync(path.join(SITE_DIR, 'results.json'), json);
    writeFileSync(path.join(SITE_DIR, 'report.md'), md);
  }

  for (const h of results.hypotheses) {
    console.log(`[${h.id}] ${h.name}: verdict=${h.verdict} n=${h.base.n} net=$${h.base.net} mean=$${h.base.meanPerTrade}`);
    console.log(`  gates: ${Object.entries(h.gates).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  }
  console.log(`[lab] wrote ${path.relative(ROOT, path.join(OUT_DIR, 'results.json'))} and site copy.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
