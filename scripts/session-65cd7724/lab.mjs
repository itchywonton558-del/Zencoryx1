#!/usr/bin/env node
/**
 * session 65cd7724 — deterministic scorer for the frozen pre-registered
 * hypotheses H-65CD-1 (late cheap-YES longshot, 1 contract / event) and
 * H-65CD-2 (cheap-NO control). Rules, universe, seeds and gates are frozen in
 * scripts/session-65cd7724/HYPOTHESIS.md and cannot be changed at run time.
 *
 * Input (read-only): docs/strategy-lab/data/history-dataset.json
 *   Kalshi DEMO official hourly candlesticks, SHA-256 pinned below.
 * Official sources:
 *   https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *   https://docs.kalshi.com/api-reference/market/get-markets
 *   https://kalshi.com/docs/kalshi-fee-schedule.pdf
 *   https://docs.kalshi.com/getting_started/fee_rounding
 *
 * Usage: node scripts/session-65cd7724/lab.mjs [--out <path>]
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takerFee } from '../strategy-lab/fees.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATASET_PATH = path.join(ROOT, 'docs/strategy-lab/data/history-dataset.json');
export const DATASET_SHA256 = '2f13c803ad6df742ea0f691605b223c3e4c1755af22eed0a2848701c44b325b0';
export const FROZEN_INPUT_PATH = path.join(ROOT, 'scripts/session-65cd7724/frozen-input.json');

export const WINDOW_SECONDS = 86400;
export const MIN_LEAD_SECONDS = 3600;
export const MAX_ASK_CHEAP = 0.05;
export const MIN_BID_CHEAP_NO = 0.95;
export const SEEDS = Object.freeze({
  bootstrapYes: 6501,
  permutationYes: 6502,
  bootstrapNo: 6511,
  permutationNo: 6512,
});
export const DRAWS = 5000;

/** Deterministic 32-bit PRNG (mulberry32) — same sequence in every runtime. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function datasetSha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

const round4 = (x) => Math.round(x * 10000) / 10000;
const round3 = (x) => Math.round(x * 1000) / 1000;

function isoFromTs(ts) {
  return ts == null ? null : new Date(ts * 1000).toISOString();
}

/** Official taker fee for 1 contract at `price`, cent-rounded, series overrides applied. */
export function entryFee(price, seriesTicker) {
  return takerFee(price, 1, { seriesTicker, rounding: 'cent' });
}

function validQuote(bar) {
  return bar && bar.v > 0 && bar.bid > 0 && bar.ask > 0 && bar.ask < 1 && bar.bid < bar.ask;
}

/**
 * Pick the entry bar for one market under the frozen rule.
 * Returns { bar, price } or null. No field is inferred or carried forward.
 */
export function entryForMarket(market, arm) {
  const closeTs = market.close_ts;
  if (!closeTs) return null;
  const bars = (market.bars || [])
    .filter((b) => b && b.c != null && b.t <= closeTs - MIN_LEAD_SECONDS && closeTs - b.t <= WINDOW_SECONDS)
    .sort((a, b) => a.t - b.t);
  for (let i = bars.length - 1; i >= 0; i -= 1) {
    const b = bars[i];
    if (!validQuote(b)) continue;
    if (arm === 'yes' && b.ask <= MAX_ASK_CHEAP) return { bar: b, price: b.ask, side: 'yes' };
    if (arm === 'no' && b.bid >= MIN_BID_CHEAP_NO) return { bar: b, price: round4(1 - b.bid), side: 'no' };
  }
  return null;
}

/**
 * Select event-clustered rows for an arm: universe -> entry bar -> one contract
 * per event (highest bar volume v, ticker ascending tie-break).
 */
export function selectRows(markets, arm) {
  const candidates = [];
  for (const m of markets) {
    if (!m || (m.result !== 'yes' && m.result !== 'no')) continue;
    const entry = entryForMarket(m, arm);
    if (!entry) continue;
    candidates.push({ market: m, ...entry });
  }
  const byEvent = new Map();
  for (const c of candidates) {
    const key = c.market.event_ticker || c.market.ticker;
    if (!byEvent.has(key)) byEvent.set(key, []);
    byEvent.get(key).push(c);
  }
  const rows = [];
  for (const [eventTicker, list] of byEvent) {
    list.sort((a, b) => (b.bar.v - a.bar.v) || String(a.market.ticker).localeCompare(String(b.market.ticker)));
    const chosen = list[0];
    const m = chosen.market;
    const fee = entryFee(chosen.price, m.series_ticker);
    const win = arm === 'yes' ? m.result === 'yes' : m.result === 'no';
    rows.push({
      ticker: m.ticker,
      event_ticker: eventTicker,
      series_ticker: m.series_ticker || null,
      topic: m.topic || null,
      title: m.title || null,
      result: m.result,
      side: chosen.side,
      close_ts: m.close_ts,
      close_iso: isoFromTs(m.close_ts),
      settlement_iso: m.settlement_iso || isoFromTs(m.settlement_ts),
      bar_t: chosen.bar.t,
      bar_iso: isoFromTs(chosen.bar.t),
      hours_to_close: round4((m.close_ts - chosen.bar.t) / 3600),
      bar_bid: chosen.bar.bid,
      bar_ask: chosen.bar.ask,
      bar_volume: chosen.bar.v,
      price: chosen.price,
      fee,
      win: win ? 1 : 0,
      pnl: round4((win ? 1 : 0) - chosen.price - fee),
      alternatives_in_event: list.length,
      kalshi_url: m.kalshi_url || `https://kalshi.com/markets/${m.ticker}`,
      api_url: m.api_url || null,
      candle_url: m.candle_url || null,
    });
  }
  rows.sort((a, b) => (a.close_ts - b.close_ts) || a.ticker.localeCompare(b.ticker));
  return { rows, candidateBars: candidates.length, marketsWithCandidate: candidates.length };
}

function sumPnl(rows) {
  return rows.reduce((a, r) => a + r.pnl, 0);
}

/** Run the frozen gate battery for one arm. */
export function scoreArm(markets, arm, seeds) {
  const { rows, candidateBars } = selectRows(markets, arm);
  const n = rows.length;
  const wins = rows.reduce((a, r) => a + r.win, 0);
  const net = sumPnl(rows);
  const cost = rows.reduce((a, r) => a + r.price + r.fee, 0);
  const avgPrice = n ? rows.reduce((a, r) => a + r.price, 0) / n : null;
  const avgFee = n ? rows.reduce((a, r) => a + r.fee, 0) / n : null;

  // G2 — bootstrap over event P&L (rows are already one per event).
  const rngB = mulberry32(seeds.bootstrap);
  const means = [];
  for (let i = 0; i < DRAWS; i += 1) {
    let s = 0;
    for (let j = 0; j < n; j += 1) s += rows[Math.floor(rngB() * n)].pnl;
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  const ciLow = n ? means[Math.floor(0.025 * DRAWS)] : null;
  const ciHigh = n ? means[Math.floor(0.975 * DRAWS)] : null;
  const bootstrapExcludesZero = n > 0 && ciLow > 0;

  // G3 — calibrated-null permutation: settle the traded side with probability = price.
  const rngP = mulberry32(seeds.permutation);
  let ge = 0;
  for (let i = 0; i < DRAWS; i += 1) {
    let s = 0;
    for (const r of rows) {
      const w = rngP() < r.price ? 1 : 0;
      s += w - r.price - r.fee;
    }
    if (s >= net - 1e-12) ge += 1;
  }
  const pValue = n ? (ge + 1) / (DRAWS + 1) : null;

  // G4 — 4 contiguous walk-forward folds by close_ts (positions reset at boundaries).
  const folds = 4;
  const foldStats = [];
  for (let f = 0; f < folds; f += 1) {
    const part = rows.slice(Math.floor((f * n) / folds), Math.floor(((f + 1) * n) / folds));
    foldStats.push({
      fold: f + 1,
      n: part.length,
      wins: part.reduce((a, r) => a + r.win, 0),
      net: round4(sumPnl(part)),
      from: part.length ? part[0].close_iso : null,
      to: part.length ? part[part.length - 1].close_iso : null,
    });
  }
  const foldsPositive = foldStats.filter((f) => f.net > 0).length;

  // G5 — +1c slippage on every entry (fee recomputed at the slipped price).
  const netSlip1c = round4(
    rows.reduce((a, r) => {
      const p2 = Math.min(0.99, round4(r.price + 0.01));
      return a + r.win - p2 - entryFee(p2, r.series_ticker);
    }, 0),
  );

  // G6 — 1.5x fee stress.
  const netFee15 = round4(rows.reduce((a, r) => a + r.win - r.price - 1.5 * r.fee, 0));

  // G7 — concentration: largest winning event share of gross positive P&L, and topic share.
  const grossPositive = rows.filter((r) => r.pnl > 0).reduce((a, r) => a + r.pnl, 0);
  const byEventWin = new Map();
  for (const r of rows) if (r.pnl > 0) byEventWin.set(r.event_ticker, (byEventWin.get(r.event_ticker) || 0) + r.pnl);
  let topEventShare = 0;
  let topEvent = null;
  for (const [ev, v] of byEventWin) {
    if (grossPositive > 0 && v / grossPositive > topEventShare) {
      topEventShare = v / grossPositive;
      topEvent = ev;
    }
  }
  const byTopic = {};
  for (const r of rows) {
    const k = r.topic || 'unknown';
    byTopic[k] = byTopic[k] || { n: 0, wins: 0, net: 0 };
    byTopic[k].n += 1;
    byTopic[k].wins += r.win;
    byTopic[k].net = round4(byTopic[k].net + r.pnl);
  }
  const topTopicShare = n ? Math.max(...Object.values(byTopic).map((t) => t.n)) / n : 0;
  const concentrationFlag = topEventShare > 0.5;

  const gates = {
    G1_sample: n >= 30,
    G2_bootstrap_ci_excludes_zero: bootstrapExcludesZero,
    G3_permutation_p_lt_0_05: pValue != null && pValue < 0.05,
    G4_walk_forward_3_of_4: foldsPositive >= 3,
    G5_slippage_1c_positive: netSlip1c > 0,
    G6_fee_1_5x_positive: netFee15 > 0,
  };

  let verdict;
  if (net <= 0) verdict = 'REJECTED';
  else if (n < 30) verdict = 'UNDERPOWERED';
  else if (!gates.G2_bootstrap_ci_excludes_zero || !gates.G3_permutation_p_lt_0_05 || !gates.G4_walk_forward_3_of_4 || !gates.G5_slippage_1c_positive || !gates.G6_fee_1_5x_positive) {
    verdict = 'NOT ROBUST (positive but fragile)';
  } else if (concentrationFlag) verdict = 'NOT ROBUST (concentrated)';
  else verdict = 'ROBUST';

  return {
    arm,
    side: arm,
    candidateBars,
    summary: {
      events: n,
      trades: n,
      wins,
      winRate: n ? round4(wins / n) : null,
      avgPrice: avgPrice != null ? round4(avgPrice) : null,
      avgFee: avgFee != null ? round4(avgFee) : null,
      grossCost: round4(cost),
      netPnl: round4(net),
      pnlPerTrade: n ? round4(net / n) : null,
      roiOnCost: cost > 0 ? round3(net / cost) : null,
      breakevenWinRate: avgPrice != null && avgFee != null ? round4(avgPrice + avgFee) : null,
      slippage1cNet: netSlip1c,
      fee15xNet: netFee15,
    },
    gates,
    bootstrap: { draws: DRAWS, seed: seeds.bootstrap, ci95Low: ciLow != null ? round4(ciLow) : null, ci95High: ciHigh != null ? round4(ciHigh) : null, excludesZero: bootstrapExcludesZero },
    permutation: { draws: DRAWS, seed: seeds.permutation, nullModel: `settle traded side with probability = entry price`, pValue: pValue != null ? round4(pValue) : null, pFormula: '(count(null >= observed) + 1) / (draws + 1)' },
    walkForward: { folds: foldStats, positiveFolds: foldsPositive, required: 3 },
    concentration: {
      grossPositivePnl: round4(grossPositive),
      topWinningEvent: topEvent,
      topWinningEventShare: round4(topEventShare),
      flagTriggered: concentrationFlag,
      topTopic: Object.entries(byTopic).sort((a, b) => b[1].n - a[1].n)[0]?.[0] || null,
      topTopicRowShare: round4(topTopicShare),
      byTopic,
    },
    verdict,
    rows,
  };
}

/** Descriptive calibration over the whole 24 h universe (asks of every valid candidate bar). */
export function calibration(markets) {
  const bins = Array.from({ length: 10 }, (_, i) => ({ lo: round4(i * 0.1), hi: round4((i + 1) * 0.1), n: 0, sumAsk: 0, yes: 0 }));
  let brier = 0;
  let count = 0;
  for (const m of markets) {
    if (!m || m.close_ts == null) continue;
    let best = null;
    for (const b of m.bars || []) {
      if (!validQuote(b)) continue;
      if (b.t > m.close_ts - MIN_LEAD_SECONDS || m.close_ts - b.t > WINDOW_SECONDS) continue;
      if (b.ask > 0.5) continue; // left tail only — the hypothesis region
      if (!best || b.t > best.t) best = b;
    }
    if (!best) continue;
    const idx = Math.min(9, Math.max(0, Math.floor(best.ask * 10)));
    bins[idx].n += 1;
    bins[idx].sumAsk += best.ask;
    if (m.result === 'yes') bins[idx].yes += 1;
    const y = m.result === 'yes' ? 1 : 0;
    brier += (best.ask - y) ** 2;
    count += 1;
  }
  return {
    universe: count,
    brier: count ? round4(brier / count) : null,
    bins: bins
      .filter((b) => b.n > 0)
      .map((b) => ({ lo: b.lo, hi: b.hi, n: b.n, avgAsk: round4(b.sumAsk / b.n), yesRate: round4(b.yes / b.n) })),
  };
}

const rowKey = (r) => [r.ticker, r.event_ticker, r.bar_t, r.bar_bid, r.bar_ask, r.bar_volume, r.price, r.fee, r.result, r.pnl].join('|');

export function loadFrozenInput(frozenPath = FROZEN_INPUT_PATH) {
  return JSON.parse(readFileSync(frozenPath, 'utf8'));
}

export function runLab({ datasetPath = DATASET_PATH, verifyHash = true, frozenPath = FROZEN_INPUT_PATH } = {}) {
  const raw = readFileSync(datasetPath);
  const sha = datasetSha256(raw);
  const frozen = verifyHash ? loadFrozenInput(frozenPath) : null;
  const dataset = JSON.parse(raw.toString('utf8'));
  const markets = dataset.markets || [];
  const yes = scoreArm(markets, 'yes', { bootstrap: SEEDS.bootstrapYes, permutation: SEEDS.permutationYes });
  const no = scoreArm(markets, 'no', { bootstrap: SEEDS.bootstrapNo, permutation: SEEDS.permutationNo });
  let inputCheck = { mode: 'unverified', sha256: sha };
  if (verifyHash) {
    // The upstream collector refreshes the dataset every ~2 h (newly settled
    // 15-minute crypto markets churn the universe). The frozen contract is the
    // scored row set: every frozen row must be reproduced exactly. The initial
    // dataset SHA is recorded for provenance; a differing SHA is reported as a
    // refresh, not silently accepted.
    const mismatches = [];
    for (const [armName, frozenRows, liveArm] of [['primary', frozen.primary, yes], ['control', frozen.control, no]]) {
      const live = new Map(liveArm.rows.map((r) => [r.ticker, r]));
      const frozenMap = new Map(frozenRows.map((r) => [r.ticker, r]));
      for (const fr of frozenRows) {
        const lr = live.get(fr.ticker);
        if (!lr) { mismatches.push(`${armName}:${fr.ticker}: missing from refreshed public rows`); continue; }
        if (rowKey(fr) !== rowKey(lr)) mismatches.push(`${armName}:${fr.ticker}: row changed`);
      }
      for (const [t] of live) if (!frozenMap.has(t)) mismatches.push(`${armName}:${t}: NEW qualifying row not in frozen pre-registration`);
    }
    if (mismatches.length) {
      throw new Error(`Frozen pre-registered input violated (${mismatches.length}): ${mismatches.slice(0, 6).join('; ')}. The rules are fixed; refusing to re-score a changed row set.`);
    }
    inputCheck = {
      mode: sha === DATASET_SHA256 ? 'exact-dataset-sha' : 'frozen-rows-reproduced-on-refreshed-dataset',
      sha256: sha,
      frozenDatasetSha256: frozen.datasetSha256Initial,
      frozenDatasetCollectedAt: frozen.datasetCollectedAtInitial,
      frozenRows: { primary: frozen.primary.length, control: frozen.control.length },
      rowSetHash: datasetSha256(Buffer.from(JSON.stringify([...frozen.primary, ...frozen.control]))),
      allFrozenRowsReproduced: true,
      universeChanged: sha !== DATASET_SHA256,
      initialMarkets: frozen.datasetMarketsInitial,
      currentMarkets: markets.length,
      note: sha === DATASET_SHA256 ? 'Dataset byte-identical to the frozen run.' : 'The upstream collector refreshed the dataset (newly settled 15-minute markets); every frozen scored row is reproduced exactly and no new qualifying row appeared.',
    };
  }
  return {
    schema: 'zencoryx-session-65cd7724-lab-v1',
    hypothesisFile: 'scripts/session-65cd7724/HYPOTHESIS.md',
    frozenInputFile: 'scripts/session-65cd7724/frozen-input.json',
    environment: 'kalshi-demo',
    inputCheck,
    dataset: {
      path: 'docs/strategy-lab/data/history-dataset.json',
      sha256: sha,
      collectedAt: dataset.collectedAt || null,
      markets: markets.length,
      settledWithResult: markets.filter((m) => m.result === 'yes' || m.result === 'no').length,
      apiBase: dataset.apiBase || null,
      authUsed: dataset.authUsed === true,
      sourceUrl: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
    },
    rules: {
      windowSecondsBeforeClose: WINDOW_SECONDS,
      minLeadSeconds: MIN_LEAD_SECONDS,
      maxAskCheapYes: MAX_ASK_CHEAP,
      minBidCheapNo: MIN_BID_CHEAP_NO,
      oneContractPerEvent: true,
      feeModel: 'takerFee(price, 1, {seriesTicker, rounding:"cent"}) from scripts/strategy-lab/fees.mjs',
      feeSource: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
      roundingNote: 'Kalshi rounds fees to $0.000001 (https://docs.kalshi.com/getting_started/fee_rounding); cent rounding here is conservative.',
    },
    hypotheses: [
      { id: 'H-65CD-1', role: 'primary', ...yes },
      { id: 'H-65CD-2', role: 'control', ...no },
    ],
    calibration: calibration(markets),
    notes: [
      'Kalshi DEMO environment only; mock funds; not financial advice.',
      'No look-ahead: entry bar is at or before close_ts - 1h and within 24h of close_ts.',
      'Missing quotes are missing; no price is inferred or carried forward.',
      'Data-informed pre-registration: an exploratory pass preceded HYPOTHESIS.md (see its Status note).',
      'Frozen contract: the scored row set in scripts/session-65cd7724/frozen-input.json must be reproduced exactly; an upstream dataset refresh that changes any frozen row or adds a qualifying row aborts the run.',
    ],
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outIdx = process.argv.indexOf('--out');
  const outPath = outIdx > -1 && process.argv[outIdx + 1] ? path.resolve(process.argv[outIdx + 1]) : path.join(ROOT, 'data/session-65cd7724/lab-results.json');
  const result = runLab();
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`);
  for (const h of result.hypotheses) {
    console.log(`${h.id} (${h.role}) ${h.verdict} — events=${h.summary.events} wins=${h.summary.wins} winRate=${h.summary.winRate} avgPrice=${h.summary.avgPrice} net=${h.summary.netPnl} perTrade=${h.summary.pnlPerTrade} ROI=${h.summary.roiOnCost} p=${h.permutation.pValue} folds+=${h.walkForward.positiveFolds}/4 slip1c=${h.summary.slippage1cNet} fee1.5x=${h.summary.fee15xNet}`);
  }
  console.log(`Wrote ${path.relative(ROOT, outPath)}`);
}
