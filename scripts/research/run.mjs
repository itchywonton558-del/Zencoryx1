#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOPICS, LABELS, API, DOCS, SCENARIOS, STRATEGIES, evaluateAll, iso, marketUrl, normalizeTicks } from './strategy.mjs';
import { collectPublic, scopeTopic, selectMarkets, terminalMarkets } from './collect.mjs';
import { accountStatus, loadKey, orderGate, placeBounded, reconcile } from './account.mjs';
import { advancePaper, newPaper, paperSummary, sanitizePaper } from './paper.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'docs/research/data');
const flags = new Set(process.argv.slice(2));
const live = flags.has('--live');
const noAccount = flags.has('--no-account');
const read = (file, fallback = null) => { try { return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')); } catch { return fallback; } };
const write = (name, data) => { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, `${name}.json`), `${JSON.stringify(data, null, 2)}\n`); };
const now = Math.floor(Date.now() / 1000);
const upstreamMeta = read('data/live/meta.json', {});
const upstreamMarkets = read('data/live/markets.json', []);
const upstreamTicks = read('docs/kalshi-live/data/ticks.json', { ticks: {} });
const upstreamAlerts = read('data/live/alerts.json', { alerts: [] });
const upstreamResolutions = read('data/live/resolutions.json', { resolutions: [] });
const upstreamBooks = read('data/live/orderbooks.json', { orderbooks: {} });
const terminal = read('docs/terminal/data/live-markets.json', {});
const terminalContracts = read('docs/terminal/data/live-contracts.json', { contracts: {} });
const previous = read('docs/research/data/markets.json', { markets: [] });
const priorCandles = read('docs/research/data/candles.json', { candles: {} });
const priorPaper = read('docs/research/data/paper.json', null);
const priorAccount = read('docs/research/data/account.json', null);
const leaders = terminalMarkets(terminal, terminalContracts.contracts || {});
const marketMap = new Map();
for (const raw of [...(previous.markets || []), ...upstreamMarkets]) if (raw?.ticker) { const topic = scopeTopic(raw); if (topic) marketMap.set(raw.ticker, { ...raw, topic }); }
for (const raw of Object.values(terminalContracts.contracts || {}).flat()) if (raw?.ticker) { const topic = scopeTopic(raw); if (topic && !marketMap.has(raw.ticker)) marketMap.set(raw.ticker, { ticker: raw.ticker, event_ticker: raw.event_ticker, title: raw.title, topic, status: raw.status, api_url: marketUrl(raw.ticker), series_ticker: raw.series_ticker }); }
for (const raw of leaders) marketMap.set(raw.ticker, raw);
const marketIndex = Object.fromEntries(marketMap);
const candidateRows = [...marketMap.values()].filter((m) => TOPICS.includes(m.topic));
let selected = selectMarkets([...leaders, ...candidateRows.filter((m) => !leaders.some((l) => l.ticker === m.ticker))]);
let collection = null;
const pendingBefore = Array.isArray(priorPaper?.pending) ? priorPaper.pending : [];
const eligiblePending = pendingBefore.filter((a) => a.origin === 'research-live' && a.model?.highRoi && a.ts >= now - 900 && a.ts <= now - 60);
if (live) {
  try { const pendingMarkets = eligiblePending.map((a) => marketIndex[a.ticker]).filter(Boolean); collection = await collectPublic([...marketMap.values()], { now, extraBooks: pendingMarkets, extraMarkets: pendingMarkets }); }
  catch (e) { collection = { generatedAt: now, markets: null, orderbooks: {}, candles: {}, warnings: [{ reason: String(e.message).slice(0, 160) }] }; }
  if (collection.markets?.length) { for (const m of collection.markets) marketIndex[m.ticker] = m; selected = selectMarkets([...leaders.map((l) => marketIndex[l.ticker] || l), ...Object.values(marketIndex).filter((m) => !leaders.some((l) => l.ticker === m.ticker))]); }
}
const candleMap = { ...(priorCandles.candles || {}), ...(collection?.candles || {}) };
const history = {};
for (const [ticker, ticks] of Object.entries(upstreamTicks.ticks || {})) { const evidence = (upstreamAlerts.alerts || []).find((a) => a.ticker === ticker) || (upstreamResolutions.resolutions || []).find((r) => r.ticker === ticker); const topic = scopeTopic(marketIndex[ticker] || evidence || { ticker }); if (topic) { if (!marketIndex[ticker]) marketIndex[ticker] = { ticker, event_ticker: evidence?.event_ticker || null, title: evidence?.title || null, topic, api_url: marketUrl(ticker) }; history[ticker] = normalizeTicks(ticks); } }
for (const [ticker, candle] of Object.entries(candleMap)) { if (!marketIndex[ticker] && !scopeTopic({ ticker })) continue; const merged = new Map((history[ticker] || []).map((p) => [p.t, p])); for (const p of normalizeTicks(candle.points || [])) merged.set(p.t, p); history[ticker] = [...merged.values()].sort((a, b) => a.t - b.t); }
const resMap = {};
for (const r of upstreamResolutions.resolutions || []) { if (!r?.ticker || !['yes', 'no'].includes(r.result)) continue; const t = r.settlementTs ? Date.parse(r.settlementTs) / 1000 : null; if (t && Number.isFinite(t)) resMap[r.ticker] = { ticker: r.ticker, result: r.result, t, source: r.source_url || marketUrl(r.ticker) }; }
const report = evaluateAll(Object.keys(history), marketIndex, history, resMap);
const compactResults = report.results.map((r) => ({ strategy: r.strategy, scenario: r.scenario, all: r.all, train: r.train, test: r.test, trades: r.trades.map((t) => ({ ...t, signalIso: iso(t.signalT), entryIso: iso(t.entryT), exitIso: t.exitT ? iso(t.exitT) : null })), skipped: r.skipped }));
const signals = report.signals.map((s) => ({ ticker: s.ticker, event: s.event, topic: s.topic, title: s.title, signalT: s.signalT, signalIso: iso(s.signalT), entryT: s.entryT, from: s.from, to: s.to, delta: s.delta, direction: s.direction, model: s.model, source: s.source, candleSource: s.candleSource, provenance: s.provenance }));
const data = { generatedAt: now, generatedIso: iso(now), mode: live ? 'github-live' : 'offline-replay', upstreamGeneratedAt: upstreamMeta.generatedAt || null, upstreamGeneratedIso: upstreamMeta.generatedIso || null, source: 'data/live/markets.json and docs/kalshi-live/data/ticks.json (GitHub snapshot); independently fetched official candles when available', official: DOCS, topics: TOPICS, strategies: STRATEGIES, scenarios: SCENARIOS, split: report.split, verdict: report.verdict, signals, results: compactResults, notes: ['Historical replay only; no account orders are represented here.', 'Mixed snapshots are explicitly labeled; official candle provenance is recorded only when independently fetched by this workflow.', 'Timestamps are observed only; missing quotes and depth are not imputed.', 'A censored trade is not a win or loss and is excluded from completed-trade statistics.', 'The general-fee scenario is conservative; series-specific fees are applied in the separate series-fee scenario.'] };
write('backtest', data);
write('markets', { generatedAt: collection?.generatedAt || upstreamMeta.generatedAt || null, generatedIso: iso(collection?.generatedAt || upstreamMeta.generatedAt), rankingSource: leaders.length ? 'docs/terminal/data/live-markets.json (complete-scan event 24h notional)' : 'data/live/markets.json (fallback; not a complete global scan)', rankingComplete: Boolean(leaders.length), rankingGeneratedIso: terminal.meta?.generated_at || null, source: collection?.markets?.length ? API : 'docs/terminal/data/live-markets.json and data/live/markets.json', topics: TOPICS.map((topic) => ({ topic, label: LABELS[topic], count: selected.filter((m) => m.topic === topic).length })), markets: selected });
const chartTickers = new Set([...selected.flatMap((m) => [m.ticker, ...(m.contracts || []).map((c) => c.ticker)]), ...signals.map((s) => s.ticker)]);
write('ticks', { generatedAt: now, source: 'mixed-collector-snapshot plus independently fetched official candles', ticks: Object.fromEntries(Object.entries(history).filter(([ticker]) => chartTickers.has(ticker)).map(([ticker, pts]) => [ticker, pts.slice(-168)])) });
const paper = live && collection?.markets?.length ? advancePaper(priorPaper, collection.markets, now, { resolutions: upstreamResolutions.resolutions || [] }) : sanitizePaper(priorPaper || newPaper());
write('paper', { ...paper, summary: paperSummary(paper), mode: 'paper-only', source: 'Kalshi demo public REST; positions are simulated, not account fills' });
const alertMap = new Map();
for (const raw of [...(upstreamAlerts.alerts || []), ...(paper.alerts || [])]) { if (!raw?.ticker || !raw.id) continue; const topic = scopeTopic(raw) || (raw.topic && TOPICS.includes(raw.topic) ? raw.topic : null); if (!topic) continue; alertMap.set(raw.id, { ...raw, topic, origin: raw.origin || 'collector' }); }
write('alerts', { generatedAt: upstreamAlerts.generatedAt || null, threshold: 0.1, alerts: [...alertMap.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 300) });
write('resolutions', { generatedAt: upstreamResolutions.generatedAt || null, resolutions: (upstreamResolutions.resolutions || []).map((r) => ({ ...r, topic: scopeTopic(r) || r.topic })).filter((r) => TOPICS.includes(r.topic)) });
const books = { ...upstreamBooks.orderbooks, ...(collection?.orderbooks || {}) };
write('orderbooks', { generatedAt: collection?.generatedAt || upstreamBooks.generatedAt || null, orderbooks: Object.fromEntries(Object.entries(books).filter(([ticker]) => chartTickers.has(ticker))) });
write('candles', { generatedAt: collection?.generatedAt || priorCandles.generatedAt || null, candles: candleMap });
let account = priorAccount || { status: 'not_configured', checkedAt: null, balance: null, portfolioValue: null, positions: null, fills: null, orders: null, note: 'No signed demo account has been verified by this research workflow.' };
let order = null;
let selectedSignal = null;
const attempts = Array.isArray(priorAccount?.attempts) ? priorAccount.attempts : [];
if (live && !noAccount) {
  const credential = accountStatus();
  if (credential.status) account = credential;
  else { try { const key = loadKey(credential.pem); account = await reconcile({ keyId: credential.id, key }); } catch { account = { status: 'error', checkedAt: new Date().toISOString(), balance: null, portfolioValue: null, positions: null, fills: null, orders: null, note: 'Signed demo authentication failed; raw errors and secrets are not published.' }; } }
  if (account.status === 'verified' && process.env.DEMO_TRADING_ENABLED !== '0') {
    const eligible = eligiblePending.find((a) => orderGate(a, account, attempts, now).allowed);
    selectedSignal = eligible || null;
    const market = eligible && collection?.markets?.find((m) => m.ticker === eligible.ticker);
    const book = eligible && collection?.orderbooks?.[eligible.ticker];
    if (eligible && market && book) { try { order = await placeBounded({ keyId: credential.id, key: loadKey(credential.pem), signal: { ticker: eligible.ticker, side: eligible.model.side, t: eligible.ts }, book, market, account, now }); } catch { order = { status: 'error', note: 'Demo order request failed; no fill is asserted.' }; } }
    else order = { status: 'skipped', reason: eligiblePending.length ? orderGate(eligiblePending[0], account, attempts, now).reason || 'no-fresh-eligible-alert-with-depth' : 'no-fresh-eligible-alert-with-depth' };
  } else order = { status: 'skipped', reason: account.status === 'verified' ? 'demo-orders-disabled' : 'account-not-verified' };
}
if (order && ['accepted', 'error'].includes(order.status)) attempts.push({ ticker: order.ticker || selectedSignal?.ticker || null, signalT: selectedSignal?.ts || null, status: order.status, t: now });
write('account', { ...account, attempts: attempts.slice(-100), order });
const publicFetch = collection ? (selected.length && selected.every((m) => collection.markets?.some((r) => r.ticker === m.ticker)) ? 'verified' : collection.markets?.length ? 'partial' : 'failed') : 'not-attempted';
write('status', { generatedAt: now, generatedIso: iso(now), mode: live ? 'github-live' : 'offline-replay', upstreamGeneratedAt: upstreamMeta.generatedAt || null, upstreamGeneratedIso: upstreamMeta.generatedIso || null, rankingComplete: Boolean(leaders.length), rankingGeneratedIso: terminal.meta?.generated_at || null, publicFetch, warnings: collection?.warnings || [], account: account.status, order: order?.status || 'not-attempted', source: API, official: DOCS, topicCounts: Object.fromEntries(TOPICS.map((t) => [t, selected.filter((m) => m.topic === t).length])) });
console.log(JSON.stringify({ mode: live ? 'github-live' : 'offline-replay', markets: selected.length, historicalSignals: signals.length, results: compactResults.map((r) => ({ strategy: r.strategy, scenario: r.scenario, test: r.test })), account: account.status, order: order?.status || 'not-attempted', warnings: collection?.warnings || [] }, null, 2));
