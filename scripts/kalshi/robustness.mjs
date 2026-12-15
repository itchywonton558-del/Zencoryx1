#!/usr/bin/env node
/**
 * Zencoryx1 — strategy robustness report (session 1e572744).
 * Deterministic, offline, no network. Reads the committed collector snapshot
 * (data/live/engine-state.json + data/live/portfolio.json) and writes
 * data/live/robustness.json with the exact numbers the Hypothesis page shows.
 *
 * What it computes (all arithmetic over SIMULATED paper trades only):
 *   - per-strategy: closed n, wins/losses, win rate, Wilson 95% CI,
 *     mean P&L per trade (expectancy), total P&L, ROI on cost, avg hold hours,
 *     max single-trade loss, open count, unrealized P&L
 *   - overall + by-topic breakdowns (same stats)
 *   - alert funnel: total alerts, high-ROI alerts, by topic / by basis
 *   - equity-curve max drawdown (paper, all strategies combined)
 *   - verdict: "insufficient sample" unless n >= 30 closed trades AND the
 *     Wilson lower bound clears the breakeven win rate implied by average
 *     entry price. Breakeven for a binary paying $1: win rate must exceed
 *     mean(entryPrice) — computed from the trades themselves, no external claim.
 *   - fee sensitivity: P&L recomputed after subtracting a hypothetical
 *     $0.01 / $0.02 per-contract cost (labelled hypothetical, NOT a Kalshi fee
 *     schedule — see flagged F-27).
 *
 * Usage: node scripts/kalshi/robustness.mjs [--out FILE] [--state FILE]
 * Exit 0 always (report is informational); prints a human summary.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const flag = (name, def = null) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const STATE_FILE = path.resolve(ROOT, String(flag('state', 'data/live/engine-state.json')));
const OUT_FILE = path.resolve(ROOT, String(flag('out', 'data/live/robustness.json')));

const round = (x, d = 4) => {
  if (!Number.isFinite(x)) return 0;
  const p = Math.pow(10, d);
  return Math.round(x * p) / p;
};
const num = (x) => {
  const n = typeof x === 'number' ? x : parseFloat(x);
  return Number.isFinite(n) ? n : 0;
};

/** Wilson score interval for a binomial proportion (95%, z=1.96). */
function wilson(wins, n, z = 1.96) {
  if (n <= 0) return { lo: null, hi: null };
  const p = wins / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { lo: round(Math.max(0, centre - half), 4), hi: round(Math.min(1, centre + half), 4) };
}

function statsFor(trades) {
  const closed = trades || [];
  const n = closed.length;
  const wins = closed.filter((t) => num(t.pnl) > 0).length;
  const losses = closed.filter((t) => num(t.pnl) < 0).length;
  const totalPnl = round(closed.reduce((a, t) => a + num(t.pnl), 0), 2);
  const totalCost = round(closed.reduce((a, t) => a + num(t.cost), 0), 2);
  const expectancy = n ? round(totalPnl / n, 4) : 0;
  const roiOnCost = totalCost > 0 ? round(totalPnl / totalCost, 4) : 0;
  const meanEntry = n ? round(closed.reduce((a, t) => a + num(t.entryPrice), 0) / n, 4) : null;
  const holds = closed
    .map((t) => (num(t.closedAt) > 0 && num(t.openedAt) > 0 ? (num(t.closedAt) - num(t.openedAt)) / 3600 : null))
    .filter((h) => h != null);
  const avgHoldHours = holds.length ? round(holds.reduce((a, b) => a + b, 0) / holds.length, 2) : null;
  const maxLoss = n ? round(Math.min(...closed.map((t) => num(t.pnl))), 2) : null;
  const winRate = n ? round(wins / n, 4) : null;
  const ci = wilson(wins, n);
  // Breakeven win rate for a $1 binary: must win more often than the average
  // entry price (you pay entryPrice, receive $1 on a win, $0 on a loss).
  const breakeven = meanEntry;
  const clearsBreakeven = n > 0 && ci.lo != null && breakeven != null && ci.lo > breakeven;
  return {
    n, wins, losses, winRate, wilson95: ci,
    totalPnl, totalCost, expectancy, roiOnCost,
    meanEntry, breakevenWinRate: breakeven, clearsBreakeven,
    avgHoldHours, maxLoss,
  };
}

function feeSensitivity(trades, perContract) {
  // Hypothetical cost only — NOT a Kalshi fee schedule (see F-27).
  const adj = (trades || []).map((t) => ({ ...t, pnl: round(num(t.pnl) - perContract * num(t.contracts), 2) }));
  const s = statsFor(adj);
  return { perContract, totalPnl: s.totalPnl, expectancy: s.expectancy, roiOnCost: s.roiOnCost };
}

function main() {
  const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const sim = state.sim || {};
  const strategies = sim.strategies || {};
  const alerts = state.alerts || [];
  const curve = sim.equityCurve || [];

  const byStrategy = {};
  const allClosed = [];
  for (const [id, st] of Object.entries(strategies)) {
    const closed = st.closed || [];
    allClosed.push(...closed);
    const s = statsFor(closed);
    byStrategy[id] = {
      ...s,
      open: (st.positions || []).length,
      cash: num(st.cash),
      equity: null, // filled below from portfolio.json if present
      unrealized: null,
    };
  }

  // Attach equity/unrealized from portfolio.json when available.
  try {
    const pf = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/live/portfolio.json'), 'utf8'));
    const byS = (pf.summary && pf.summary.byStrategy) || {};
    for (const id of Object.keys(byStrategy)) {
      if (byS[id]) {
        byStrategy[id].equity = num(byS[id].equity);
        byStrategy[id].unrealized = num(byS[id].unrealizedPnl);
      }
    }
  } catch { /* portfolio.json optional */ }

  const overall = statsFor(allClosed);

  // By-topic breakdown over closed trades.
  const topics = {};
  for (const t of allClosed) {
    const k = t.topic || 'unknown';
    (topics[k] = topics[k] || []).push(t);
  }
  const byTopic = {};
  for (const [k, list] of Object.entries(topics)) byTopic[k] = statsFor(list);

  // Alert funnel.
  const alertByTopic = {};
  const alertByBasis = {};
  let highRoi = 0;
  for (const a of alerts) {
    const tk = a.topic || 'unknown';
    alertByTopic[tk] = (alertByTopic[tk] || 0) + 1;
    const bk = a.basis || 'unknown';
    alertByBasis[bk] = (alertByBasis[bk] || 0) + 1;
    if (a.model && a.model.highRoi) highRoi++;
  }

  // Equity-curve max drawdown (paper, combined).
  let maxDrawdown = 0;
  let peak = -Infinity;
  for (const p of curve) {
    const e = num(p.equity);
    if (e > peak) peak = e;
    if (peak > 0) maxDrawdown = Math.max(maxDrawdown, (peak - e) / peak);
  }
  maxDrawdown = round(maxDrawdown, 4);

  const MIN_N = 30;
  const verdict = overall.n < MIN_N
    ? 'insufficient-sample'
    : overall.clearsBreakeven
      ? 'clears-breakeven-on-paper'
      : 'does-not-clear-breakeven';

  const out = {
    generatedAt: state.updatedAt || null,
    generatedIso: state.updatedAt ? new Date(state.updatedAt * 1000).toISOString() : null,
    source: 'data/live/engine-state.json (SIMULATED paper trades only; no Kalshi account orders)',
    minNForClaim: MIN_N,
    verdict,
    overall,
    byStrategy,
    byTopic,
    alerts: { total: alerts.length, highRoi, byTopic: alertByTopic, byBasis: alertByBasis },
    equityCurve: { points: curve.length, maxDrawdown },
    feeSensitivity: {
      note: 'Hypothetical per-contract cost subtracted from P&L. NOT a Kalshi fee schedule (F-27).',
      at01: feeSensitivity(allClosed, 0.01),
      at02: feeSensitivity(allClosed, 0.02),
    },
    critique: [
      'n is far below the 30-trade minimum for any profitability claim.',
      'All closed trades so far are crypto (2 distinct markets) — topic concentration, not diversification.',
      'Four strategies were compared on the same tiny sample — multiple-comparison risk; the best of four on n=6 proves nothing.',
      'Fees excluded from paper P&L; entries at quoted ask with no slippage model.',
      'Demo-exchange prices are noisy (F-17) and do not imply production-market behaviour.',
    ],
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2) + '\n');

  // Human summary.
  console.log(`robustness: verdict=${verdict} overall n=${overall.n} wins=${overall.wins} losses=${overall.losses} winRate=${overall.winRate} wilson95=[${overall.wilson95.lo}, ${overall.wilson95.hi}] breakeven=${overall.breakevenWinRate} totalPnl=${overall.totalPnl} expectancy=${overall.expectancy}`);
  for (const [id, s] of Object.entries(byStrategy)) {
    console.log(`  ${id}: n=${s.n} W/L=${s.wins}/${s.losses} winRate=${s.winRate} wilson=[${s.wilson95.lo}, ${s.wilson95.hi}] pnl=${s.totalPnl} open=${s.open}`);
  }
  console.log(`  alerts: total=${alerts.length} highRoi=${highRoi} byTopic=${JSON.stringify(alertByTopic)}`);
  console.log(`  equityCurve: points=${curve.length} maxDrawdown=${maxDrawdown}`);
  console.log(`  wrote ${OUT_FILE}`);
}

main();
