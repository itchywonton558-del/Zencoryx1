#!/usr/bin/env node
/**
 * Build the slim, source-linked snapshot for the isolated session desk page
 * (docs/session-3bd8709b/data/snapshot.json). Session 3bd8709b.
 *
 * Reads ONLY committed repo data (data/live/*.json, data/session-3bd8709b/*,
 * data/strategy-lab/report.json) — no network, no credentials, nothing inferred:
 * every value in the output is copied verbatim from its source file (the page
 * links each row to the file + official doc).
 *
 * Usage: node scripts/robustness-lab/build-desk-snapshot.mjs [--check]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = path.join(ROOT, 'docs/session-3bd8709b/data');
const OUT_PATH = path.join(OUT_DIR, 'snapshot.json');
const CHECK = process.argv.includes('--check');

const j = (rel, dflt) => {
  try { return JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return dflt; }
};

const meta = j('data/live/meta.json', {});
const alertsDoc = j('data/live/alerts.json', { alerts: [] });
const orderbooksDoc = j('data/live/orderbooks.json', { orderbooks: {} });
const resolutionsDoc = j('data/live/resolutions.json', { resolutions: [] });
const markets = j('data/live/markets.json', []);
const state = j('data/live/engine-state.json', { history: {}, lastObs: {}, tracked: {} });
const portfolio = j('data/live/portfolio.json', {});
const strategies = j('data/live/strategies.json', {});
const demoAccount = j('data/live/demo-account.json', {});
const demoTrades = j('data/live/demo-trades.json', {});
const lab = j('data/session-3bd8709b/robustness-lab.json', null);
const strategyLab = j('data/strategy-lab/report.json', null);

const alerts = (alertsDoc.alerts || []).map((a) => ({
  id: a.id, ts: a.ts, iso: a.iso, ticker: a.ticker, event_ticker: a.event_ticker, topic: a.topic,
  title: a.title, kalshi_url: a.kalshi_url, source_url: a.source_url, basis: a.basis,
  from: a.from, to: a.to, delta: a.delta, direction: a.direction,
  model: a.model || null,
  catalysts: (a.catalysts || []).slice(0, 3).map((c) => ({ title: c.title, url: c.url, source: c.source || null, published: c.published || null })),
}));
const alertTickers = new Set(alerts.map((a) => a.ticker));
const resolutionTickers = new Set((resolutionsDoc.resolutions || []).map((r) => r.ticker));

// Markets: every alert ticker, every resolved ticker, plus the top 240 by 24h volume.
const ranked = [...markets].sort((a, b) => (Number(b.volume24h) || 0) - (Number(a.volume24h) || 0));
const keep = new Set([...alertTickers, ...resolutionTickers]);
for (const m of ranked) { if (keep.size >= 420) break; keep.add(m.ticker); }
const marketRows = markets.filter((m) => keep.has(m.ticker)).map((m) => ({
  ticker: m.ticker, event_ticker: m.event_ticker, event_title: m.event_title, topic: m.topic, title: m.title,
  status: m.status, result: m.result, close_time: m.close_time, last: m.last, yes_bid: m.yes_bid, yes_ask: m.yes_ask,
  no_bid: m.no_bid, no_ask: m.no_ask, volume: m.volume, volume24h: m.volume24h, open_interest: m.open_interest,
  kalshi_url: m.kalshi_url, api_url: m.api_url, resolved_ts: m.resolved_ts,
}));

// Price history for the chart: only tickers we show (alert / resolved / tracked-watch), verbatim arrays.
const history = {};
for (const [ticker, pts] of Object.entries(state.history || {})) {
  if (!Array.isArray(pts) || !pts.length) continue;
  if (alertTickers.has(ticker) || resolutionTickers.has(ticker)) history[ticker] = pts;
}
const historyTickers = Object.keys(history);

const labLite = lab ? {
  lab_version: lab.lab_version,
  generated_at: lab.generated_at,
  preregistration: lab.preregistration,
  dataset: lab.dataset,
  parameters: lab.parameters,
  verdicts: lab.verdicts,
  deflated_sharpe: lab.deflated_sharpe,
  limitations: lab.limitations,
  results: Object.fromEntries(Object.entries(lab.results).map(([k, r]) => [k, {
    hypothesis: r.hypothesis, mode: r.mode, verdict: r.verdict, total_pnl: r.total_pnl, mean_pnl: r.mean_pnl,
    n: r.n, n_events: r.n_events, wins: r.wins, win_rate: r.win_rate,
    avg_entry_price: r.avg_entry_price, avg_fee_per_trade: r.avg_fee_per_trade,
    power: r.power, gates: r.gates, permutation: r.permutation, bootstrap: r.bootstrap,
    folds: r.folds, positive_folds: r.positive_folds, stress: r.stress, by_topic: r.by_topic,
  }])),
} : null;

const stratLabLite = strategyLab ? {
  lab_version: strategyLab.lab_version,
  generated_at: strategyLab.generated_at,
  dataset: strategyLab.dataset,
  hypotheses: (strategyLab.hypotheses || []).map((h) => ({
    id: h.hypothesis && h.hypothesis.id, name: h.hypothesis && h.hypothesis.name,
    verdict: h.verdict, realized_pnl: h.base && h.base.realized_pnl, trades: h.base && h.base.trades,
    permutation_p: h.robustness && h.robustness.permutation && h.robustness.permutation.p_value,
  })),
  meta: strategyLab.meta || null,
} : null;

const snapshot = {
  schema: 'zencoryx.session-3bd8709b.snapshot/1',
  generated_at: new Date().toISOString(),
  sources: {
    meta: 'data/live/meta.json',
    alerts: 'data/live/alerts.json',
    orderbooks: 'data/live/orderbooks.json',
    resolutions: 'data/live/resolutions.json',
    markets: 'data/live/markets.json',
    history: 'data/live/engine-state.json',
    portfolio: 'data/live/portfolio.json',
    strategies: 'data/live/strategies.json',
    demo_account: 'data/live/demo-account.json',
    demo_trades: 'data/live/demo-trades.json',
    robustness_lab: 'data/session-3bd8709b/robustness-lab.json',
    strategy_lab: 'data/strategy-lab/report.json',
    kalshi_demo_env: 'https://docs.kalshi.com/getting_started/demo_env',
    candlesticks_doc: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
    orderbook_doc: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
    create_order_v2_doc: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
    fee_schedule: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  },
  relay: { account_summary_url: 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary' },
  meta: {
    generatedAt: meta.generatedAt, generatedIso: meta.generatedIso, environment: meta.environment, apiBase: meta.apiBase,
    authUsed: meta.authUsed, exchange: meta.exchange || null, topics: meta.topics || [], counts: meta.counts || null,
    config: meta.config || null, warnings: meta.warnings || [],
  },
  alerts: {
    generatedAt: alertsDoc.generatedAt ?? null,
    threshold: alertsDoc.threshold ?? null,
    total: alerts.length,
    high_roi: alerts.filter((a) => a.model && a.model.highRoi).length,
    items: alerts,
  },
  orderbooks: orderbooksDoc.orderbooks || {},
  resolutions: { generatedAt: resolutionsDoc.generatedAt ?? null, items: resolutionsDoc.resolutions || [] },
  markets: marketRows,
  history,
  history_tickers: historyTickers,
  portfolio: {
    generatedAt: portfolio.generatedAt ?? null,
    summary: portfolio.summary || null,
    byStrategy: portfolio.byStrategy || null,
    breakdown: portfolio.breakdown || null,
    openPositions: portfolio.openPositions || [],
    closedTrades: portfolio.closedTrades || [],
    equityCurve: portfolio.equityCurve || [],
    note: portfolio.note || null,
  },
  strategies: { generatedAt: strategies.generatedAt ?? null, strategies: strategies.strategies || [], stats: strategies.stats || null, tradeTypes: strategies.tradeTypes || null },
  demoAccount,
  demoTrades: { generated_at: demoTrades.generated_at, mode: demoTrades.mode, limits: demoTrades.limits || null, execution: demoTrades.execution || null, blocked: demoTrades.blocked || [], ledger: demoTrades.ledger || [] },
  robustnessLab: labLite,
  strategyLab: stratLabLite,
};

const text = JSON.stringify(snapshot);

if (CHECK) {
  if (!existsSync(OUT_PATH)) { console.error('snapshot missing:', OUT_PATH); process.exit(1); }
  const cur = readFileSync(OUT_PATH, 'utf8');
  // generated_at changes every run; compare without it
  const strip = (s) => s.replace(/"generated_at":"[^"]+"/, '"generated_at":""');
  if (strip(cur) !== strip(text)) { console.error('snapshot out of date; re-run build-desk-snapshot.mjs'); process.exit(1); }
  console.log(`snapshot up to date (${Buffer.byteLength(cur)} bytes)`);
} else {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_PATH, text);
  console.log(`wrote ${path.relative(ROOT, OUT_PATH)} (${Buffer.byteLength(text)} bytes): alerts=${alerts.length} markets=${marketRows.length} history=${historyTickers.length} resolutions=${snapshot.resolutions.items.length} ledger=${snapshot.demoTrades.ledger.length}`);
}
