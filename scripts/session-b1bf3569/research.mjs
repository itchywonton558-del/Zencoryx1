#!/usr/bin/env node
// Session b1bf3569 — evaluates the frozen rules on the committed public DEMO dataset.
// Offline and deterministic: reads data/session-b1bf3569/research/dataset.json.gz only.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import path from 'node:path';
import { CATEGORY_LABELS, isoFromSec, rng, round } from './lib/core.mjs';
import { adjustRedenominations, buildSeries, dayNet, simulate, tradeNet, tradeNetWithSide } from './lib/engine.mjs';
import { blockBootstrapMean, holm, maxDrawdown, mean, quantile, sampleSd, sharpeDaily, sum, tStat } from './lib/stats.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DIR = path.join(ROOT, 'data/session-b1bf3569/research');
const regBuf = await readFile(path.join(ROOT, 'scripts/session-b1bf3569/hypotheses.json'));
const REG = JSON.parse(regBuf.toString('utf8'));
const regSha = createHash('sha256').update(regBuf).digest('hex');
const { amendments: _amendments, ...regCore } = REG;
const regCoreSha = createHash('sha256').update(JSON.stringify(regCore)).digest('hex');
const gz = await readFile(path.join(DIR, 'dataset.json.gz'));
const ds = JSON.parse(gunzipSync(gz).toString('utf8'));
const dsSha = createHash('sha256').update(gz).digest('hex');

const FEE = REG.execution_model.taker_fee_rate_per_side;
const NOTIONAL = REG.execution_model.notional_per_leg_usd;
const MAX_OPEN = REG.execution_model.max_open_positions_per_hypothesis;
const adjusted = adjustRedenominations(ds, { maxSpread: REG.bars.max_spread });
const unitOf = (t) => (t.group ? `${t.group}@${t.decision_ts}` : t.id);

function evaluate(sim, seedIdx) {
  const { trades, daily } = sim;
  const net = (f, m) => sum(trades.map((t) => tradeNet(t, f, m)));
  const series = daily.map((d) => dayNet(d, FEE, 1));
  const closed = trades.filter((t) => !t.open);
  const units = new Map();
  for (const t of trades) { const u = unitOf(t); (units.get(u) || units.set(u, []).get(u)).push(t); }
  const closedUnits = Array.from(units.values()).filter((legs) => legs.every((t) => !t.open));
  const unitNets = closedUnits.map((legs) => ({ net: sum(legs.map((t) => tradeNet(t, FEE, 1))), notional: sum(legs.map((t) => t.entry_notional)), hold: Math.max(...legs.map((t) => t.exit_ts)) - Math.min(...legs.map((t) => t.entry_ts)) }));
  const bps = unitNets.map((u) => (u.net / u.notional) * 1e4).sort((a, b) => a - b);

  const boot = blockBootstrapMean(series, { block: 3, resamples: 10000, seed: 31337 + seedIdx });
  const half = Math.floor(series.length / 2);
  const total = net(FEE, 1);

  // concentration
  const byTicker = {}; for (const t of trades) byTicker[t.ticker] = (byTicker[t.ticker] || 0) + tradeNet(t, FEE, 1);
  const tickRank = Object.entries(byTicker).sort((a, b) => b[1] - a[1]);
  const bestMarket = tickRank[0] || [null, 0];
  const dayRank = daily.map((d, i) => [d.day, series[i]]).sort((a, b) => b[1] - a[1]);
  const bestDay = dayRank[0] || [null, 0];

  // challenger A: random direction per unit (pairs flip together)
  const unitList = Array.from(units.values());
  const same = unitList.map((legs) => sum(legs.map((t) => tradeNet(t, FEE, 1))));
  const flip = unitList.map((legs) => sum(legs.map((t) => tradeNetWithSide(t, -t.side, FEE, 1))));
  const rand = rng(424242 + seedIdx); const draws = new Float64Array(2000);
  for (let r = 0; r < draws.length; r += 1) { let s = 0; for (let i = 0; i < same.length; i += 1) s += rand() < 0.5 ? same[i] : flip[i]; draws[r] = s; }
  const sortedDraws = Array.from(draws).sort((a, b) => a - b);
  const q95 = quantile(sortedDraws, 0.95);
  const pRand = sortedDraws.filter((x) => x >= total).length / draws.length;
  // challenger B: always long / always short in the same slots
  const allLong = sum(trades.map((t) => tradeNetWithSide(t, 1, FEE, 1)));
  const allShort = sum(trades.map((t) => tradeNetWithSide(t, -1, FEE, 1)));

  const group = (keyFn) => {
    const o = {};
    for (const t of trades) for (const k of [].concat(keyFn(t))) {
      const r = (o[k] ||= { legs: 0, net: 0, price: 0, funding: 0, fees: 0, impact: 0 });
      r.legs += 1; r.net += tradeNet(t, FEE, 1); r.price += t.price_pnl; r.funding += t.funding_pnl; r.fees += FEE * t.fee_notional; r.impact += t.impact_w;
    }
    for (const r of Object.values(o)) for (const k of ['net', 'price', 'funding', 'fees', 'impact']) r[k] = round(r[k], 2);
    return o;
  };

  const stress = {};
  for (const f of [0, 0.0006, 0.0012, 0.0024]) for (const m of [0, 1, 2]) stress[`fee_${f}_impact_x${m}`] = round(net(f, m), 2);

  return {
    legs_total: trades.length, legs_open_at_end: trades.length - closed.length,
    units_total: units.size, units_closed: closedUnits.length,
    days: series.length, first_day: daily[0]?.day ?? null, last_day: daily[daily.length - 1]?.day ?? null,
    total_net: round(total, 2), mean_daily_net: round(mean(series), 4), sd_daily_net: round(sampleSd(series), 4),
    sharpe_annualised: series.length > 2 ? round(sharpeDaily(series), 2) : null, t_stat: series.length > 2 ? round(tStat(series), 2) : null,
    max_drawdown: round(maxDrawdown(series), 2),
    bootstrap: { p_mean_le_zero: boot.p_le_zero, ci95_mean_daily: boot.ci95.map((x) => (x === null ? null : round(x, 4))), block: boot.block, resamples: boot.resamples },
    decomposition: { price: round(sum(trades.map((t) => t.price_pnl)), 2), funding: round(sum(trades.map((t) => t.funding_pnl)), 2), fees: round(-FEE * sum(trades.map((t) => t.fee_notional)), 2), impact: round(-sum(trades.map((t) => t.impact_w)), 2) },
    traded_notional: round(sum(trades.map((t) => t.fee_notional)), 2),
    per_unit: { n: unitNets.length, hit_rate: unitNets.length ? round(unitNets.filter((u) => u.net > 0).length / unitNets.length, 4) : null, mean_net_bps: bps.length ? round(mean(bps), 2) : null, median_net_bps: bps.length ? round(quantile(bps, 0.5), 2) : null, mean_hold_hours: unitNets.length ? round(mean(unitNets.map((u) => u.hold / 3600)), 1) : null },
    halves: { first: round(sum(series.slice(0, half)), 2), second: round(sum(series.slice(half)), 2), first_days: half, second_days: series.length - half },
    stress,
    concentration: {
      best_market: bestMarket[0], best_market_net: round(bestMarket[1], 2), best_market_share: total > 0 ? round(bestMarket[1] / total, 4) : null, total_without_best_market: round(total - bestMarket[1], 2),
      best_day: bestDay[0], best_day_net: round(bestDay[1], 2), total_without_best_day: round(total - bestDay[1], 2),
      top_markets: tickRank.slice(0, 5).map(([t, v]) => [t, round(v, 2)]), bottom_markets: tickRank.slice(-5).reverse().map(([t, v]) => [t, round(v, 2)]),
    },
    challenger_random_direction: { draws: draws.length, p95: round(q95, 2), median: round(quantile(sortedDraws, 0.5), 2), share_of_draws_at_or_above_actual: round(pRand, 4) },
    challenger_drift: { all_long: round(allLong, 2), all_short: round(allShort, 2) },
    by_asset_class: group((t) => t.asset_class),
    by_category: group((t) => t.categories.filter((c) => c !== 'perps')),
    skips: sim.skips,
    daily: daily.map((d, i) => [d.day, round(series[i], 4), round(d.price, 4), round(d.funding, 4), round(-FEE * d.traded, 4), round(-d.impactW, 4)]),
  };
}

const retro = REG.hypotheses.filter((h) => h.retrospective);
const started = Date.now();

function runAll(S, label) {
const results = {}; const allTrades = {};
retro.forEach((h, i) => {
  const base = simulate(h.id, S, h.params, { delay: 0, notional: NOTIONAL, maxOpen: MAX_OPEN });
  const ev = evaluate(base, i);
  const delayed = simulate(h.id, S, h.params, { delay: 1, notional: NOTIONAL, maxOpen: MAX_OPEN });
  ev.delay_one_bar = { total_net: round(sum(delayed.trades.map((t) => tradeNet(t, FEE, 1))), 2), legs: delayed.trades.length };
  ev.sensitivity = (h.sensitivity || []).map((over) => {
    const sim = simulate(h.id, S, { ...h.params, ...over }, { delay: 0, notional: NOTIONAL, maxOpen: MAX_OPEN });
    const series = sim.daily.map((d) => dayNet(d, FEE, 1));
    return { override: over, legs: sim.trades.length, total_net: round(sum(sim.trades.map((t) => tradeNet(t, FEE, 1))), 2), mean_daily_net: round(mean(series), 4), days: series.length };
  });
  results[h.id] = ev; allTrades[h.id] = base.trades;
  console.log(`[${label}] ${h.id}: legs ${ev.legs_total}, units closed ${ev.units_closed}, days ${ev.days}, total net ${ev.total_net}, p ${ev.bootstrap.p_mean_le_zero}`);
});

// Holm across the retrospective family, then the frozen verdict mapping.
const pvals = retro.map((h) => results[h.id].bootstrap.p_mean_le_zero);
const adj = holm(pvals);
retro.forEach((h, i) => {
  const r = results[h.id];
  r.holm_adjusted_p = adj[i] === null ? null : round(adj[i], 4);
  const enough = r.units_closed >= 30 && r.days >= 20;
  const gates = [
    ['sample: >= 30 closed trades and >= 20 days', enough, `${r.units_closed} closed, ${r.days} days`],
    ['mean daily net P&L > 0 at baseline costs', r.mean_daily_net > 0, `${r.mean_daily_net} USD per day`],
    ['Holm-adjusted p <= 0.05', r.holm_adjusted_p !== null && r.holm_adjusted_p <= 0.05, `p_adj = ${r.holm_adjusted_p}`],
    ['both chronological halves positive', r.halves.first > 0 && r.halves.second > 0, `${r.halves.first} / ${r.halves.second} USD`],
    ['positive at fee 0.0024 with impact x2', r.stress['fee_0.0024_impact_x2'] > 0, `${r.stress['fee_0.0024_impact_x2']} USD`],
    ['positive with a one-bar execution delay', r.delay_one_bar.total_net > 0, `${r.delay_one_bar.total_net} USD`],
    ['positive without the best market', r.concentration.total_without_best_market > 0, `${r.concentration.total_without_best_market} USD without ${r.concentration.best_market}`],
    ['positive without the best day', r.concentration.total_without_best_day > 0, `${r.concentration.total_without_best_day} USD without ${r.concentration.best_day}`],
    ['best-market share <= 50%', r.concentration.best_market_share !== null && r.concentration.best_market_share <= 0.5, r.concentration.best_market_share === null ? 'n/a (net is not positive)' : `${Math.round(r.concentration.best_market_share * 100)}% from ${r.concentration.best_market}`],
    ['above the 95th percentile of the random-direction challenger', r.total_net > r.challenger_random_direction.p95, `${r.total_net} vs p95 ${r.challenger_random_direction.p95} USD`],
  ].map(([gate, pass, value]) => ({ gate, pass: !!pass, value }));
  r.gates = gates;
  if (!enough) r.verdict = 'INSUFFICIENT_SAMPLE';
  else if (!(r.mean_daily_net > 0)) r.verdict = 'REJECTED_NET';
  else if (gates.every((x) => x.pass)) r.verdict = 'SUPPORTED_ON_DEMO';
  else r.verdict = 'INCONCLUSIVE';
  r.failed_gates = gates.filter((x) => !x.pass).map((x) => x.gate);
});
return { results, allTrades };
}

const S_RAW = buildSeries(ds, { maxSpread: REG.bars.max_spread, minBars: REG.universe.min_bars });
const S = buildSeries(adjusted.ds, { maxSpread: REG.bars.max_spread, minBars: REG.universe.min_bars });
const asRegistered = runAll(S_RAW, 'as registered');
const amended = runAll(S, 'amended A1');
const results = amended.results; const allTrades = amended.allTrades;
const ORDER = ['REJECTED_NET', 'INSUFFICIENT_SAMPLE', 'INCONCLUSIVE', 'SUPPORTED_ON_DEMO'];
for (const h of retro) {
  const a = asRegistered.results[h.id].verdict; const b = results[h.id].verdict;
  results[h.id].verdict_as_registered = a; results[h.id].verdict_amended = b;
  results[h.id].published_verdict = ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b;
}

const universe = {
  markets_in_dataset: Object.keys(ds.markets).length, markets_used: S.names.length, min_bars: REG.universe.min_bars,
  excluded_short_history: Object.keys(ds.markets).filter((t) => !S.names.includes(t)).map((t) => [t, (ds.bars[t] || []).length]),
  grid: { start: isoFromSec(S.t0), end: isoFromSec(S.t1), hours: S.G },
  by_asset_class: S.names.reduce((a, t) => { const k = ds.markets[t].asset_class; a[k] = (a[k] || 0) + 1; return a; }, {}),
  misaligned_bars: S.misaligned,
  impact_bps: { median: round(quantile(S.names.map((t) => S.m[t].impactBps).sort((a, b) => a - b), 0.5), 2), max: Math.max(...S.names.map((t) => S.m[t].impactBps)) },
};

// Demo-data anomalies (on the A1-adjusted hour grid): outsized hourly moves and funding prints at the cap.
const anomalies = S.names.map((t) => {
  const mk = S.m[t]; let jumps = 0; let n = 0;
  for (let g = 1; g < S.G; g += 1) { const a = mk.mid[g]; const b = mk.mid[g - 1]; if (!Number.isNaN(a) && !Number.isNaN(b)) { n += 1; if (Math.abs(a / b - 1) > 0.2) jumps += 1; } }
  const cap = Number(ds.markets[t].funding_cap) || null;
  const atCap = cap && ds.markets[t].funding_limit_unit !== 'dollar' ? mk.fr.filter((x) => Math.abs(x) >= cap * 0.995).length : 0;
  return { ticker: t, asset_class: ds.markets[t].asset_class, hourly_returns: n, hourly_moves_over_20pct: jumps, funding_prints: mk.fr.length, funding_prints_at_cap: atCap, funding_cap: cap, mean_funding_rate: mk.fr.length ? round(mean(mk.fr), 6) : null };
}).filter((x) => x.hourly_moves_over_20pct >= 5 || x.funding_prints_at_cap >= 20).sort((a, b) => b.hourly_moves_over_20pct - a.hourly_moves_over_20pct || b.funding_prints_at_cap - a.funding_prints_at_cap);

const out = {
  session: 'b1bf3569', generated_at: new Date().toISOString(),
  registry: { sha256: regSha, frozen_core_sha256: regCoreSha, frozen_at: REG.frozen_at, version: REG.version, amendments: REG.amendments },
  amendment_A1: { events: adjusted.events.map((e) => ({ ...e, bar_end_iso: isoFromSec(e.bar_end_ts) })) },
  dataset: { sha256_gz: dsSha, generated_at: ds.generated_at, source: ds.source, window: [isoFromSec(ds.start_ts), isoFromSec(ds.end_ts)] },
  assumptions: { taker_fee_rate_per_side: FEE, notional_per_leg_usd: NOTIONAL, impact: 'per-market depth walk measured at research time', funding_sign: 'positive rate: longs pay shorts (assumed)' },
  universe, anomalies, category_labels: CATEGORY_LABELS,
  hypotheses: REG.hypotheses.map((h) => ({ id: h.id, name: h.name, claim: h.claim, rule: h.rule, params: h.params, retrospective: h.retrospective, retrospective_reason: h.retrospective_reason || null })),
  results,
  results_as_registered: Object.fromEntries(retro.map((h) => { const { daily, ...rest } = asRegistered.results[h.id]; return [h.id, rest]; })),
  verdict_definitions: REG.verdicts,
  runtime_ms: Date.now() - started,
};
await writeFile(path.join(DIR, 'results.json'), `${JSON.stringify(out)}\n`);
const tr = gzipSync(Buffer.from(JSON.stringify({ session: 'b1bf3569', registry_sha256: regSha, dataset_sha256_gz: dsSha, columns: 'see scripts/session-b1bf3569/lib/engine.mjs tradeRow()', trades_amended_A1: allTrades, trades_as_registered: asRegistered.allTrades })), { level: 9 });
await writeFile(path.join(DIR, 'backtest-trades.json.gz'), tr);
console.log(JSON.stringify({ a1_events: adjusted.events.length, ...Object.fromEntries(retro.map((h) => [h.id, { published: results[h.id].published_verdict, as_registered: [asRegistered.results[h.id].verdict, asRegistered.results[h.id].total_net], amended: [results[h.id].verdict, results[h.id].total_net], p_adj: results[h.id].holm_adjusted_p }])) }));
