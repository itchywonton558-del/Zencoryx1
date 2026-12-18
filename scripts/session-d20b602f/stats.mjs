// Session d20b602f — category performance + derivation for the
// strategy-from-trade-type generator. Reads data/session-d20b602f/unified-ledger.json
// and writes category-stats.json + derivation.json.
//
// forward_execution and offline_replay rows are NEVER summed together: they
// answer different questions (live decisions vs. historical rule tests).
// Within forward_execution, a deduplicated view prefers rows with realized
// settlement PnL over dry-run simulated holds of the same (ticker, category).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  bootstrapMeanCI,
  mean,
  round4,
  nowIso,
  takerFee,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = path.join(ROOT, 'data', 'session-d20b602f');

const ledger = JSON.parse(fs.readFileSync(path.join(DATA, 'unified-ledger.json'), 'utf8'));
const rows = ledger.rows;

function perf(subset, seedBase) {
  const settled = subset.filter((r) => typeof r.net_per_contract === 'number');
  const nets = settled.map((r) => r.net_per_contract);
  const wins = settled.filter((r) => r.outcome === 'win').length;
  const losses = settled.filter((r) => r.outcome === 'loss').length;
  const ci = bootstrapMeanCI(nets, seedBase, 2000);
  const netTotal = round4(settled.reduce((a, r) => a + (r.net_total ?? r.net_per_contract), 0));
  // fee x2 stress: recompute net with double fees where entry price exists
  const stressed = settled
    .filter((r) => typeof r.entry_price === 'number')
    .map((r) => {
      const side = r.side;
      const payout = r.settlement_result === side ? 1 : 0;
      const fee2 = takerFee(r.entry_price, 1, r.fee_multiplier ?? 1) * 2;
      return round4(payout - r.entry_price - fee2);
    });
  return {
    rows: subset.length,
    settled: settled.length,
    open_or_unsettled: subset.length - settled.length,
    wins,
    losses,
    win_rate: settled.length ? round4(wins / settled.length) : null,
    net_total: netTotal,
    net_per_contract: settled.length ? round4(mean(nets)) : null,
    net_per_contract_ci95: settled.length ? ci : null,
    fee2x_net_per_contract: stressed.length ? round4(mean(stressed)) : null,
  };
}

function groupBy(list, keyFn) {
  const m = new Map();
  for (const r of list) {
    const k = keyFn(r) ?? 'unknown';
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

// Primary view: deduplicated forward rows (prefer realized over simulated holds).
const forward = rows.filter((r) => r.evidence_class === 'forward_execution');
const replay = rows.filter((r) => r.evidence_class === 'offline_replay');

function dedupeForward(list) {
  const groups = groupBy(list, (r) => `${r.ticker}|${r.category}|${r.strategy_id}`);
  const kept = [];
  for (const g of groups.values()) {
    const realized = g.filter((r) => String(r.pnl_basis || '').startsWith('realized'));
    if (realized.length) {
      kept.push(...realized);
    } else {
      kept.push(...g);
    }
  }
  return kept;
}
const forwardDeduped = dedupeForward(forward);

const byCategory = {};
const cats = new Set([...forward.map((r) => r.category), ...replay.map((r) => r.category)]);
let seed = 20261218;
for (const c of [...cats].sort()) {
  byCategory[c] = {
    forward_all: perf(forward.filter((r) => r.category === c), (seed += 1)),
    forward_deduplicated: perf(forwardDeduped.filter((r) => r.category === c), (seed += 1)),
    offline_replay: perf(replay.filter((r) => r.category === c), (seed += 1)),
  };
}

const byTopic = {};
const topics = new Set(rows.map((r) => r.topic).filter(Boolean));
for (const t of [...topics].sort()) {
  byTopic[t] = {
    forward_all: perf(forward.filter((r) => r.topic === t), (seed += 1)),
    forward_deduplicated: perf(forwardDeduped.filter((r) => r.topic === t), (seed += 1)),
    offline_replay: perf(replay.filter((r) => r.topic === t), (seed += 1)),
  };
}

const categoryStats = {
  schema: 'zencoryx-category-stats-v1',
  generatedAt: Date.now(),
  generatedIso: nowIso(),
  session: 'd20b602f',
  method: {
    bootstrap: 'percentile bootstrap of the mean, 2000 resamples, seeded 20261218+',
    fee_stress: 'nets recomputed with 2x the official taker fee (official formula, centicent rounding)',
    dedup: 'within forward_execution, rows for the same (ticker, category, strategy) prefer realized settlement PnL over simulated holds',
    separation: 'forward_execution and offline_replay are never summed',
  },
  totals: {
    rows: rows.length,
    forward_rows: forward.length,
    forward_deduplicated_rows: forwardDeduped.length,
    replay_rows: replay.length,
  },
  byCategory,
  byTopic,
};

fs.writeFileSync(path.join(DATA, 'category-stats.json'), JSON.stringify(categoryStats, null, 1) + '\n');

// -------------------------------------------------------------- derivation --
// H-D-2 is derived from forward_execution rows ONLY (disjoint from the history
// candle dataset the candidate lab tests on). The derivation is recorded so the
// lab and the challenge log can disclose the data-dependent selection.

const fwdCats = [...groupBy(forwardDeduped, (r) => r.category).entries()]
  .map(([cat, list]) => {
    const p = perf(list, (seed += 1));
    return { category: cat, ...p };
  })
  .filter((x) => x.settled > 0)
  .sort((a, b) => (b.net_per_contract ?? -99) - (a.net_per_contract ?? -99));

const fwdTopics = [...groupBy(forwardDeduped, (r) => r.topic).entries()]
  .map(([topic, list]) => {
    const p = perf(list, (seed += 1));
    return { topic, ...p };
  })
  .filter((x) => x.settled > 0)
  .sort((a, b) => (b.net_per_contract ?? -99) - (a.net_per_contract ?? -99));

const derivation = {
  schema: 'zencoryx-derivation-v1',
  generatedIso: nowIso(),
  session: 'd20b602f',
  basis: 'forward_execution deduplicated rows only (live dry-run + forward paper). Offline replay rows are excluded because they replay the same history family the candidate lab tests on.',
  best_category: fwdCats[0] ?? null,
  category_ranking: fwdCats,
  topic_ranking: fwdTopics,
  h_d2_topic_restriction: fwdTopics.slice(0, 2).map((x) => x.topic),
  caveats: [
    'forward ledger is small; category ranking is descriptive, not inferential',
    'analyst had seen prior replay verdicts (H1/H2/H3, H-EED-1/2, H-79-1/2) before this derivation — residual contamination disclosed in the challenge log',
  ],
};

fs.writeFileSync(path.join(DATA, 'derivation.json'), JSON.stringify(derivation, null, 1) + '\n');
console.log(`category-stats.json + derivation.json written. forward settled rows: ${forwardDeduped.filter((r) => typeof r.net_per_contract === 'number').length}`);
console.log('derivation: best_category =', JSON.stringify(derivation.best_category), 'topics =', derivation.h_d2_topic_restriction.join(', ') || '(none)');
