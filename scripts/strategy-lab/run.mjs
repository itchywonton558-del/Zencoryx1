#!/usr/bin/env node
/**
 * Orchestrates the full strategy-lab pipeline from real collected Kalshi demo
 * settled-market data + existing live snapshot (`data/live/`).
 *
 * Outputs (in docs/strategy-lab/data/):
 *   - report.json        full verdict matrix, robustness critique, calibration,
 *                        live-ledger forensic audit, strategy definitions
 *   - trades.json        all historical backtest trades (capped per strategy to keep slim)
 *   - trades.csv         flat CSV export with official API source URL on every row
 *
 * Never fabricates or infers market values. If `history-dataset.json` has not yet
 * been collected (e.g. offline sandbox), it honestly builds from any resolved markets
 * that have candle bars in `docs/kalshi-live/data/ticks.json` + `data/live/resolutions.json`
 * and flags the dataset as `fallback_local_snapshot`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRATEGIES } from './strategies.mjs';
import { critiqueAll, calibrationAnalysis, auditLiveLedger } from './robustness.mjs';
import { FEE_SCHEDULE_URL, FEE_PAGE_URL, FEE_EFFECTIVE_DATE, SERIES_FEE_OVERRIDES } from './fees.mjs';
import { isStrictTopic } from './collect-history.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

const args = process.argv.slice(2);
const flag = (name, def = null) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};

const HISTORY_FILE = path.resolve(ROOT, String(flag('history', 'docs/strategy-lab/data/history-dataset.json')));
const OUT_DIR = path.resolve(ROOT, String(flag('out-dir', 'docs/strategy-lab/data')));
const CONTRACTS = Math.max(1, parseInt(flag('contracts', '10'), 10));
const STRICT_ONLY = Boolean(flag('strict-only', false));

function readJson(rel) {
  const p = path.resolve(ROOT, rel);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function buildFallbackMarkets() {
  const resDoc = readJson('data/live/resolutions.json');
  const ticksDoc = readJson('docs/kalshi-live/data/ticks.json');
  if (!resDoc || !ticksDoc) return [];
  const ticks = ticksDoc.ticks || {};
  const out = [];
  for (const r of (resDoc.resolutions || [])) {
    if (r.result !== 'yes' && r.result !== 'no') continue;
    const raw = ticks[r.ticker];
    if (!Array.isArray(raw) || raw.length < 2) continue;
    const bars = raw.map((pt) => {
      const [t, c, bid, ask] = pt;
      return {
        t, o: c > 0 ? c : null, h: c > 0 ? c : null, l: c > 0 ? c : null, c: c > 0 ? c : null,
        v: c > 0 ? 1 : 0, bid: bid || 0, bid_o: bid || 0, bid_l: bid || 0, bid_h: bid || 0,
        ask: ask || 0, ask_o: ask || 0, ask_l: ask || 0, ask_h: ask || 0,
      };
    }).sort((a, b) => a.t - b.t);
    const series = String(r.event_ticker || '').split('-')[0];
    const settleTs = r.settlementTs ? Math.floor(Date.parse(r.settlementTs) / 1000) : r.resolvedAt;
    out.push({
      ticker: r.ticker, event_ticker: r.event_ticker, series_ticker: series,
      topic: r.topic || 'unknown', topic_strict: isStrictTopic(r.topic, r, series),
      title: r.title || r.ticker, strike_type: null, floor_strike: null, cap_strike: null,
      open_ts: bars[0].t, close_ts: settleTs, settlement_ts: settleTs,
      settlement_iso: r.settlementTs || null, result: r.result,
      settlement_value: r.result === 'yes' ? 1 : 0, volume: bars.length, open_interest: 0,
      period_interval: 60, api_url: r.source_url, candle_url: r.source_url, kalshi_url: r.kalshi_url,
      bars,
    });
  }
  return out;
}

function csvEsc(v) {
  const s = String(v == null ? '' : v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function main() {
  const histDoc = fs.existsSync(HISTORY_FILE) ? JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')) : null;
  const usingFullHistory = Boolean(histDoc && Array.isArray(histDoc.markets) && histDoc.markets.length > 0);
  const markets = usingFullHistory ? histDoc.markets : buildFallbackMarkets();

  // Deduplicate by ticker and enforce topic_strict if requested
  const baseOpts = { contracts: CONTRACTS, feeMode: 'official', rounding: 'cent', slippage: 0, delayBars: 0, strictTopicsOnly: STRICT_ONLY };
  const results = critiqueAll(STRATEGIES, markets, baseOpts);

  // Also run a strict-topic-only sensitivity summary (excludes KXCITRINI/KXHORMUZNORM spillover)
  const strictResults = !STRICT_ONLY ? critiqueAll(STRATEGIES, markets, { ...baseOpts, strictTopicsOnly: true }) : null;
  const strictById = new Map((strictResults || []).map((r) => [r.strategy.id, r]));

  const calibration = calibrationAnalysis(markets);

  // Live-ledger forensic audit
  const portfolio = readJson('data/live/portfolio.json');
  const liveMarkets = readJson('data/live/markets.json');
  const liveAlerts = readJson('data/live/alerts.json');
  const liveEvents = readJson('data/live/events.json');
  const liveMeta = readJson('data/live/meta.json');
  const liveAudit = auditLiveLedger({ portfolio, markets: liveMarkets, alerts: liveAlerts, events: liveEvents });

  const allTrades = [];
  const strategiesSummary = results.map((r) => {
    const s = r.strategy;
    const bt = r.backtest;
    const strict = strictById.get(s.id);
    // Keep up to 150 trades per strategy for the browsable trades table
    for (const t of bt.trades.slice(-150)) allTrades.push(t);
    return {
      id: s.id,
      group: s.group,
      name: s.name,
      tradeType: s.tradeType,
      execution: s.execution,
      maxPerEvent: s.maxPerEvent,
      hypothesis: s.hypothesis,
      nullHypothesis: s.nullHypothesis,
      mechanism: s.mechanism,
      ruleSummary: s.ruleSummary,
      params: s.params,
      verdict: r.gates.verdict,
      gatesPassed: r.gates.passed,
      gatesTotal: r.gates.total,
      gates: r.gates.gates,
      metrics: {
        signals: bt.signals,
        unfilled: bt.unfilled,
        skippedCap: bt.skippedCap,
        fillRate: bt.fillRate,
        tradesCount: bt.tradesCount,
        eventCount: bt.eventCount,
        wins: bt.wins,
        losses: bt.losses,
        winRate: bt.winRate,
        totalCost: bt.totalCost,
        grossPnl: bt.grossPnl,
        totalFees: bt.totalFees,
        netPnl: bt.netPnl,
        roiOnCost: bt.roiOnCost,
        profitFactor: bt.profitFactor,
        maxDrawdown: bt.maxDrawdown,
        meanEventPnl: bt.meanEventPnl,
        eventTStat: bt.eventTStat,
      },
      strictTopicCheck: strict ? {
        trades: strict.backtest.tradesCount,
        events: strict.backtest.eventCount,
        netPnl: strict.backtest.netPnl,
        verdict: strict.gates.verdict,
      } : null,
      byTopic: bt.byTopic,
      split: r.split,
      boot: r.boot,
      perm: r.perm,
      multipleTesting: r.multipleTesting,
      concentration: r.conc,
      power: r.power,
      stress: r.stress,
      grid: r.grid,
      equityCurve: bt.equityCurve.slice(-250),
    };
  });

  const topicCounts = {};
  for (const m of markets) {
    const k = m.topic || 'unknown';
    const tc = topicCounts[k] || (topicCounts[k] = { markets: 0, strict: 0, events: new Set(), yes: 0, no: 0, bars: 0 });
    tc.markets++;
    if (m.topic_strict) tc.strict++;
    tc.events.add(m.event_ticker);
    if (m.result === 'yes') tc.yes++; else tc.no++;
    tc.bars += (m.bars || []).length;
  }
  const datasetTopics = Object.entries(topicCounts).map(([topic, tc]) => ({
    topic, markets: tc.markets, strictMarkets: tc.strict, uniqueEvents: tc.events.size,
    yes: tc.yes, no: tc.no, bars: tc.bars,
  }));

  const anyPass = strategiesSummary.some((s) => s.verdict === 'PASS');
  const anyExpPass = strategiesSummary.some((s) => s.verdict === 'EXPLORATORY_PASS');

  const report = {
    version: 1,
    generatedIso: new Date().toISOString(),
    environment: 'demo',
    contractsPerTrade: CONTRACTS,
    dataset: {
      mode: usingFullHistory ? 'kalshi_demo_historical_api' : 'fallback_local_snapshot',
      collectedAt: usingFullHistory ? histDoc.collectedAt : (liveMeta ? liveMeta.generatedIso : null),
      apiBase: usingFullHistory ? histDoc.apiBase : 'https://external-api.demo.kalshi.co/trade-api/v2',
      marketsCount: markets.length,
      strictMarketsCount: markets.filter((m) => m.topic_strict).length,
      uniqueEventsCount: new Set(markets.map((m) => m.event_ticker)).size,
      totalBars: markets.reduce((s, m) => s + (m.bars || []).length, 0),
      earliestSettlementIso: markets.length ? markets[0].settlement_iso : null,
      latestSettlementIso: markets.length ? markets[markets.length - 1].settlement_iso : null,
      topics: datasetTopics,
      collectorStats: usingFullHistory ? histDoc.stats : null,
      collectorWarnings: usingFullHistory ? (histDoc.warnings || []).slice(0, 20) : ['Full historical dataset not yet fetched; run .github/workflows/strategy-lab.yml on GitHub Actions to fetch settled markets and candlesticks from external-api.demo.kalshi.co.'],
    },
    headlineVerdict: anyPass
      ? 'PROVISIONAL_PASS_DEMO_ONLY'
      : anyExpPass
        ? 'EXPLORATORY_SIGNAL_NEEDS_200_EVENTS'
        : 'NO_STRATEGY_PROVEN_PROFITABLE',
    feeSchedule: {
      effectiveDate: FEE_EFFECTIVE_DATE,
      pdfUrl: FEE_SCHEDULE_URL,
      pageUrl: FEE_PAGE_URL,
      takerFormula: 'round_up(M * 0.07 * C * P * (1 - P))',
      makerFormula: 'round_up(M * 0.0175 * C * P * (1 - P))',
      defaultRounding: 'cent (matches printed table in July 7, 2026 PDF; centicent tested in stress matrix)',
      overridesCount: Object.keys(SERIES_FEE_OVERRIDES).length,
    },
    liveSnapshotMeta: liveMeta ? {
      generatedIso: liveMeta.generatedIso,
      runs: liveMeta.counts && liveMeta.counts.runs,
      alerts: liveMeta.counts && liveMeta.counts.alerts,
      highRoiAlerts: liveMeta.counts && liveMeta.counts.highRoiAlerts,
      resolutions: liveMeta.counts && liveMeta.counts.resolutions,
      openPositions: liveMeta.counts && liveMeta.counts.openPositions,
      closedTrades: liveMeta.counts && liveMeta.counts.closedTrades,
    } : null,
    strategies: strategiesSummary,
    calibration,
    liveAudit,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  allTrades.sort((a, b) => (b.exitTs - a.exitTs));
  fs.writeFileSync(path.join(OUT_DIR, 'trades.json'), JSON.stringify({
    generatedIso: report.generatedIso,
    datasetMode: report.dataset.mode,
    count: allTrades.length,
    trades: allTrades,
  }));

  const cols = ['id', 'strategy', 'ticker', 'event_ticker', 'series_ticker', 'topic', 'topic_strict', 'side', 'role', 'contracts', 'entryTs', 'entryPrice', 'spreadAtFill', 'cost', 'entryFee', 'exitTs', 'exitPrice', 'exitFee', 'totalFee', 'payout', 'grossPnl', 'netPnl', 'resolution', 'exitReason', 'reason', 'source_url', 'kalshi_url'];
  const csvLines = [cols.join(',')];
  for (const t of allTrades) csvLines.push(cols.map((c) => csvEsc(t[c])).join(','));
  fs.writeFileSync(path.join(OUT_DIR, 'trades.csv'), csvLines.join('\n') + '\n');

  console.log(JSON.stringify({
    ok: true,
    datasetMode: report.dataset.mode,
    markets: report.dataset.marketsCount,
    events: report.dataset.uniqueEventsCount,
    bars: report.dataset.totalBars,
    headlineVerdict: report.headlineVerdict,
    summary: strategiesSummary.map((s) => ({
      id: s.id, verdict: s.verdict, events: s.metrics.eventCount, trades: s.metrics.tradesCount,
      netPnl: s.metrics.netPnl, fdrQ: s.multipleTesting.fdrQ,
    })),
  }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
