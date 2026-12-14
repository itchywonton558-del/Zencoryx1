#!/usr/bin/env node
/**
 * Zencoryx1 — Kalshi DEMO live collector (session arena-1293bff5).
 *
 * Runs on a GitHub Actions runner (open internet) or any Node >= 20 host:
 *   1. Reads PUBLIC Kalshi demo REST data (no API key, no auth):
 *        GET /exchange/status
 *        GET /events?status=open&limit=200&with_nested_markets=true  (paginated)
 *        GET /markets?tickers=...            (refresh tracked tickers / catch settlements)
 *        GET /markets/{ticker}/orderbook?depth=10  (liquidity for markets that just alerted)
 *      Official docs: https://docs.kalshi.com/get_started/api_environments
 *                     https://docs.kalshi.com/api-reference/market/get-markets
 *                     https://docs.kalshi.com/api-reference/market/get-market-orderbook
 *                     https://docs.kalshi.com/api-reference/events/get-events
 *   2. Classifies events into the 5 topics only (gas, elections, culture, crypto, golf).
 *   3. Applies the deterministic engine (swing alerts ≥ $0.10, heuristic high-ROI model,
 *      four simulated-trading strategies, resolution tracking).
 *   4. Optionally fetches candidate news headlines (Google News RSS) for fresh alerts.
 *   5. Writes JSON files into data/live/ and docs/kalshi-live/data/ (static site reads them).
 *   6. Optionally mirrors to Supabase via REST when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 *      are set (service role only — never shipped to the browser).
 *
 * Usage: node scripts/kalshi/collect.mjs [--dry-run] [--pages N] [--max-tracked N]
 *          [--no-news] [--state FILE] [--out DIR] [--base URL]
 * Never logs or stores credentials; uses only unauthenticated public reads.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TOPICS, classifyTopic, parseMarket, eventDollars, num, round,
  newsSearchUrl, parseRssItems,
} from './lib.mjs';
import { applySnapshot, newState, portfolioSummary, tradeBreakdown, CONFIG } from './engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const flag = (name, def = null) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const API_BASE = String(flag('base', process.env.KALSHI_API_BASE || 'https://external-api.demo.kalshi.co/trade-api/v2')).replace(/\/+$/, '');
const OUT_DIR = path.resolve(ROOT, String(flag('out', 'data/live')));
const STATE_FILE = path.resolve(ROOT, String(flag('state', 'data/live/state.json')));
const DOCS_DATA_DIR = path.resolve(ROOT, 'docs/kalshi-live/data');
const MAX_PAGES = Math.max(1, parseInt(flag('pages', '3'), 10));
const MAX_TRACKED = Math.max(10, parseInt(flag('max-tracked', '180'), 10));
const DRY = Boolean(flag('dry-run', false));
const NO_NEWS = Boolean(flag('no-news', false));
const MAX_ORDERBOOKS = 12;
const MAX_NEWS = 6;
const UA = 'zencoryx1-kalshi-demo-collector/1.0 (public demo REST reads; github.com/itchywonton558-del/Zencoryx1)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(pathname, { tries = 3, timeout = 20000 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(API_BASE + pathname, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
      if (res.status === 429) { await sleep(1200 * (attempt + 1)); lastErr = new Error('429 rate limited'); continue; }
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 500) }; }
      if (!res.ok) { const e = new Error(`HTTP ${res.status} ${pathname}`); e.status = res.status; e.body = json; throw e; }
      return json;
    } catch (e) {
      lastErr = e;
      if (e.status && e.status >= 400 && e.status < 500 && e.status !== 429) throw e;
      await sleep(400 * (attempt + 1));
    }
  }
  throw lastErr || new Error('fetch failed');
}

async function newsFor(title) {
  try {
    const res = await fetch(newsSearchUrl(title), { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml' }, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return { items: [], note: `news HTTP ${res.status}` };
    const xml = await res.text();
    return { items: parseRssItems(xml, 3), note: null };
  } catch (e) {
    return { items: [], note: `news fetch failed: ${String(e.message || e).slice(0, 120)}` };
  }
}

function readState() {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const s = JSON.parse(raw);
    if (s && s.version === 1 && s.sim && s.sim.strategies) return s;
  } catch { /* first run */ }
  return null;
}

async function supabaseSync(state, runInfo, newAlerts, newTicks, closedUpdates, newResolutions) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { synced: false, reason: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set' };
  const base = url.replace(/\/+$/, '') + '/rest/v1/';
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const post = async (table, rows, { onConflict = null, prefer = 'return=minimal' } = {}) => {
    if (!rows.length) return { table, rows: 0, ok: true };
    const q = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
    const res = await fetch(base + table + q, {
      method: 'POST', headers: { ...headers, Prefer: `${prefer}${onConflict ? ',resolution=merge-duplicates' : ''}` },
      body: JSON.stringify(rows), signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    if (!res.ok) return { table, rows: rows.length, ok: false, status: res.status, detail: text.slice(0, 300) };
    return { table, rows: rows.length, ok: true };
  };
  const out = [];
  try {
    out.push(await post('live_engine_state', [{ key: 'collector_state', value: state, updated_at: new Date(runInfo.now * 1000).toISOString() }], { onConflict: 'key' }));
    out.push(await post('live_ticks', newTicks));
    out.push(await post('live_alerts', newAlerts.map((a) => ({
      ts: a.iso, ticker: a.ticker, event_ticker: a.event_ticker, topic: a.topic, title: a.title,
      from_price: a.from, to_price: a.to, delta: a.delta, direction: a.direction, basis: a.basis,
      model_prob: a.model.modelProb, edge: a.model.edge, roi: a.model.roi, high_roi: a.model.highRoi,
      source_url: a.source_url, kalshi_url: a.kalshi_url, catalysts: a.catalysts || [],
    })), { onConflict: 'ticker,ts' }));
    out.push(await post('live_trades', runInfo.openedTrades.map((t) => ({
      mode: 'sim', strategy: t.strategy, category: t.strategy === 'model-high-roi' ? 'model-selected' : t.strategy === 'momentum' ? 'momentum' : t.strategy === 'resolution-hold' ? 'resolution-carry' : 'mean-reversion',
      ticker: t.ticker, event_ticker: t.event_ticker, topic: t.topic, title: t.title, side: t.side,
      contracts: t.contracts, entry_price: t.entryPrice, cost: t.cost, status: 'open',
      opened_at: t.openedIso, note: `basis=${t.basis} from=${t.from} to=${t.to} delta=${t.delta}`,
      source_url: t.source_url, kalshi_url: t.kalshi_url,
    }))));
    for (const c of closedUpdates) {
      const filter = `mode=eq.sim&strategy=eq.${encodeURIComponent(c.strategy)}&ticker=eq.${encodeURIComponent(c.ticker)}&status=eq.open&opened_at=eq.${encodeURIComponent(c.openedIso)}`;
      const res = await fetch(base + 'live_trades?' + filter, {
        method: 'PATCH', headers, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ status: 'closed', exit_price: c.exitPrice, pnl: c.pnl, pnl_pct: c.pnlPct, closed_at: c.closedIso, resolution: c.resolution }),
      });
      out.push({ table: 'live_trades(patch)', ok: res.ok, status: res.status });
    }
    out.push(await post('live_resolutions', newResolutions.map((r) => ({
      ticker: r.ticker, event_ticker: r.event_ticker, topic: r.topic, title: r.title, result: r.result,
      settlement_value_dollars: r.settlementValue, resolved_at: r.settlementTs, first_tracked_at: r.firstTrackedAt ? new Date(r.firstTrackedAt * 1000).toISOString() : null,
      source_url: r.source_url, kalshi_url: r.kalshi_url, recorded_at: r.recordedAt,
    })), { onConflict: 'ticker' }));
    const totals = portfolioSummary(state);
    out.push(await post('live_portfolio', [{
      ts: new Date(runInfo.now * 1000).toISOString(), cash: totals.cash, equity: totals.equity,
      realized_pnl: totals.realizedPnl, unrealized_pnl: totals.unrealizedPnl, open_positions: totals.openPositions,
      demo_balance: null, demo_portfolio_value: null, data: totals,
    }]));
    return { synced: out.every((r) => r.ok), results: out };
  } catch (e) {
    return { synced: false, reason: String(e.message || e), results: out };
  }
}

async function main() {
  const now = Math.floor(Date.now() / 1000);
  const prior = DRY ? null : readState();
  const state = prior || newState(now);
  const log = { now, iso: new Date(now * 1000).toISOString(), apiBase: API_BASE, dryRun: DRY, steps: [], warnings: [] };

  // 1) Exchange status (official endpoint; documents that we reached the demo exchange).
  let exchange = null;
  try {
    exchange = await api('/exchange/status');
    log.steps.push({ step: 'exchange_status', ok: true, exchange_active: exchange.exchange_active, trading_active: exchange.trading_active });
  } catch (e) {
    log.steps.push({ step: 'exchange_status', ok: false, error: String(e.message || e) });
    log.warnings.push('exchange/status failed: ' + String(e.message || e));
  }

  // 2) Discover open events with nested markets (paginate up to MAX_PAGES).
  const events = [];
  let cursor = '';
  let pages = 0;
  do {
    const qs = new URLSearchParams({ status: 'open', limit: '200', with_nested_markets: 'true' });
    if (cursor) qs.set('cursor', cursor);
    let page;
    try { page = await api('/events?' + qs.toString()); }
    catch (e) { log.warnings.push(`events page ${pages + 1} failed: ${e.message}`); break; }
    for (const ev of page.events || []) events.push(ev);
    cursor = page.cursor || '';
    pages++;
    await sleep(120);
  } while (cursor && pages < MAX_PAGES);
  log.steps.push({ step: 'events_discovery', ok: true, pages, events: events.length });

  // 3) Classify events into the five topics.
  const topicBuckets = {};
  for (const t of TOPICS) topicBuckets[t] = { events: [] };
  const markets = {};
  const allEventsMeta = {};
  let classifiedEvents = 0, classifiedMarkets = 0;
  for (const ev of events) {
    const evMarkets = (ev.markets || []).filter((m) => m && m.ticker);
    if (!evMarkets.length) continue;
    const topic = classifyTopic({
      category: ev.category, title: ev.title, seriesTicker: ev.series_ticker, eventTicker: ev.event_ticker,
      marketTitles: evMarkets.map((m) => m.title || '').slice(0, 8),
    });
    if (!topic) continue;
    classifiedEvents++;
    const parsed = evMarkets.map((m) => {
      const p = parseMarket(m);
      p.topic = topic;
      p.event_title = ev.title || '';
      p.category = ev.category || '';
      p.kalshi_url = `https://kalshi.com/events/${ev.event_ticker}`;
      return p;
    });
    for (const p of parsed) { markets[p.ticker] = p; classifiedMarkets++; }
    const dollars = eventDollars(parsed);
    const evRec = {
      event_ticker: ev.event_ticker, series_ticker: ev.series_ticker || '', topic,
      title: ev.title || '', sub_title: ev.sub_title || '', category: ev.category || '',
      mutually_exclusive: Boolean(ev.mutually_exclusive),
      exchange_index: ev.exchange_index == null ? null : ev.exchange_index,
      kalshi_url: `https://kalshi.com/events/${ev.event_ticker}`,
      api_url: `https://external-api.demo.kalshi.co/trade-api/v2/events/${encodeURIComponent(ev.event_ticker)}`,
      settlement_sources: (ev.settlement_sources || []).slice(0, 6),
      last_updated_ts: ev.last_updated_ts || '',
      ...dollars,
      markets: parsed.map((p) => p.ticker),
    };
    allEventsMeta[ev.event_ticker] = evRec;
    topicBuckets[topic].events.push(evRec);
  }
  for (const t of TOPICS) {
    topicBuckets[t].events.sort((a, b) => (b.volume_notional - a.volume_notional) || (b.est_traded_dollars - a.est_traded_dollars));
    topicBuckets[t].counts = {
      events: topicBuckets[t].events.length,
      markets: topicBuckets[t].events.reduce((s, e) => s + e.markets.length, 0),
      volume_notional: round(topicBuckets[t].events.reduce((s, e) => s + e.volume_notional, 0), 2),
      est_traded_dollars: round(topicBuckets[t].events.reduce((s, e) => s + e.est_traded_dollars, 0), 2),
      oi_notional: round(topicBuckets[t].events.reduce((s, e) => s + e.oi_notional, 0), 2),
    };
  }
  log.steps.push({ step: 'classify', ok: true, classifiedEvents, classifiedMarkets });

  // 4) Refresh previously tracked tickers that are missing from the open snapshot
  //    (they may have closed/settled) — batched GET /markets?tickers=.
  const trackedTickers = Object.keys(state.tracked || {});
  const missing = trackedTickers.filter((t) => !markets[t]).slice(0, MAX_TRACKED);
  const resolvedExtra = {};
  const settledLookup = { requested: 0, found: 0 };
  for (let i = 0; i < missing.length; i += 40) {
    const batch = missing.slice(i, i + 40);
    try {
      const qs = new URLSearchParams({ tickers: batch.join(',') });
      const res = await api('/markets?' + qs.toString());
      settledLookup.requested += batch.length;
      for (const m of res.markets || []) {
        const p = parseMarket(m);
        settledLookup.found++;
        const tr = state.tracked[p.ticker] || {};
        if (p.status === 'finalized' || p.status === 'settled' || p.result === 'yes' || p.result === 'no') {
          resolvedExtra[p.ticker] = p;
        } else if (tr.topic) {
          p.topic = tr.topic; p.event_title = tr.event_title || ''; p.kalshi_url = tr.kalshi_url || `https://kalshi.com/events/${p.event_ticker}`;
          if (state.lastObs[p.ticker]) {
            // keep the market visible in snapshots so the engine can keep marking positions
            markets[p.ticker] = p;
            const ev = allEventsMeta[p.event_ticker];
            if (ev && topicBuckets[tr.topic]) {
              // attach to bucket only if the event is already there (avoid duplicates)
              if (!ev.markets.includes(p.ticker)) ev.markets.push(p.ticker);
            }
          }
        }
      }
      await sleep(120);
    } catch (e) { log.warnings.push(`tickers refresh failed for ${batch.length}: ${String(e.message || e).slice(0, 160)}`); }
  }
  log.steps.push({ step: 'refresh_tracked', ok: true, missing: missing.length, ...settledLookup });

  // 5) Run the deterministic engine.
  const snap = { markets, topics: topicBuckets, resolvedExtra };
  const result = applySnapshot(state, snap, now);
  const next = result.state;

  // 6) Orderbook snapshots for markets that alerted this run (liquidity display).
  const orderbooks = {};
  const obTickers = [...new Set(result.newAlerts.map((a) => a.ticker))].slice(0, MAX_ORDERBOOKS);
  for (const t of obTickers) {
    try {
      const ob = await api(`/markets/${encodeURIComponent(t)}/orderbook?depth=10`);
      const fp = (ob && ob.orderbook_fp) || {};
      const yes = (fp.yes_dollars || []).map(([p, c]) => ({ price: num(p), count: num(c) })).sort((a, b) => b.price - a.price);
      const no = (fp.no_dollars || []).map(([p, c]) => ({ price: num(p), count: num(c) })).sort((a, b) => b.price - a.price);
      orderbooks[t] = {
        fetchedAt: now,
        yesBids: yes.slice(0, 10),
        noBids: no.slice(0, 10),
        bestYesBid: yes.length ? yes[0].price : null,
        bestNoBid: no.length ? no[0].price : null,
        impliedYesAsk: no.length ? round(1 - no[0].price, 4) : null,
        source_url: `https://external-api.demo.kalshi.co/trade-api/v2/markets/${encodeURIComponent(t)}/orderbook`,
      };
      await sleep(100);
    } catch (e) { log.warnings.push(`orderbook ${t} failed: ${String(e.message || e).slice(0, 120)}`); }
  }

  // 7) Candidate news headlines for fresh alerts (never asserted as the cause).
  if (!NO_NEWS && result.newAlerts.length) {
    let fetched = 0;
    for (const a of result.newAlerts) {
      if (fetched >= MAX_NEWS) break;
      if (a.catalysts && a.catalysts.length) continue;
      const n = await newsFor(a.title);
      a.catalysts = n.items.map((it) => ({ ...it, source: 'Google News RSS', note: 'candidate headline near alert time; causality NOT established' }));
      if (n.note) a.catalystsNote = n.note;
      fetched++;
      await sleep(250);
    }
  }
  // persist new alerts with catalysts into state (replace stored copies)
  const alertIndex = new Map(next.alerts.map((a) => [a.id, a]));
  for (const a of result.newAlerts) { if (alertIndex.has(a.id)) Object.assign(alertIndex.get(a.id), a); }

  // 8) Build output documents.
  const marketList = Object.values(markets).map((m) => ({
    ticker: m.ticker, event_ticker: m.event_ticker, event_title: m.event_title, topic: m.topic,
    title: m.title, yes_sub_title: m.yes_sub_title, no_sub_title: m.no_sub_title,
    status: m.status, result: m.result, close_time: m.close_time, updated_time: m.updated_time,
    last: m.last, yes_bid: m.yes_bid, yes_ask: m.yes_ask, no_bid: m.no_bid, no_ask: m.no_ask,
    volume: m.volume, volume24h: m.volume24h, open_interest: m.open_interest,
    volume_notional: m.volume_notional, est_traded_dollars: m.est_traded_dollars, oi_notional: m.oi_notional,
    notional: m.notional, rules_primary: m.rules_primary, category: m.category,
    kalshi_url: m.kalshi_url, api_url: m.api_url,
  })).sort((a, b) => (b.est_traded_dollars - a.est_traded_dollars) || (b.volume_notional - a.volume_notional));

  const trackedRows = Object.entries(next.tracked)
    .filter(([ticker]) => next.lastObs[ticker])
    .map(([ticker, meta]) => {
      const m = markets[ticker];
      const obs = next.lastObs[ticker];
      const res = next.resolutions.find((r) => r.ticker === ticker);
      return {
        ticker, event_ticker: meta.event_ticker, topic: meta.topic, title: meta.title, event_title: meta.event_title,
        kalshi_url: meta.kalshi_url, api_url: meta.api_url,
        first_seen: meta.firstSeen, first_seen_iso: new Date(meta.firstSeen * 1000).toISOString(),
        last_obs_ts: obs.t, last: obs.last, yes_bid: obs.bid, yes_ask: obs.yesAsk,
        status: m ? m.status : (res ? 'finalized' : 'unknown'),
        result: res ? res.result : (m ? m.result : ''),
        resolved_yes: res ? res.result === 'yes' : null,
        resolved_ts: res ? res.settlementTs : null,
        latest: m || null,
      };
    })
    .sort((a, b) => ((b.latest && b.latest.est_traded_dollars) || 0) - ((a.latest && a.latest.est_traded_dollars) || 0));

  const totals = portfolioSummary(next);
  const breakdown = tradeBreakdown(next);
  const openPositions = [];
  const closedTrades = [];
  for (const id of Object.keys(next.sim.strategies)) {
    const st = next.sim.strategies[id];
    for (const p of st.positions) openPositions.push({ ...p });
    for (const t of st.closed) closedTrades.push({ ...t });
  }
  openPositions.sort((a, b) => b.openedAt - a.openedAt);
  closedTrades.sort((a, b) => b.closedAt - a.closedAt);

  const meta = {
    generatedAt: now, generatedIso: new Date(now * 1000).toISOString(),
    environment: /demo/i.test(API_BASE) ? 'demo' : 'custom',
    apiBase: API_BASE,
    dataSource: 'Kalshi DEMO public REST API (unauthenticated market data) — official: https://docs.kalshi.com/get_started/api_environments',
    authUsed: false,
    exchange,
    topics: TOPICS.map((t) => ({ topic: t, ...topicBuckets[t].counts })),
    counts: {
      events: Object.keys(allEventsMeta).length,
      markets: marketList.length,
      tracked: trackedRows.length,
      alerts: next.alerts.length,
      highRoiAlerts: next.alerts.filter((a) => a.model && a.model.highRoi).length,
      resolutions: next.resolutions.length,
      openPositions: openPositions.length,
      closedTrades: closedTrades.length,
      runs: next.runCount,
    },
    lastRun: {
      now, iso: log.iso, seen: result.stats.seen, newAlerts: result.stats.newAlerts, highRoiAlerts: result.stats.highRoiAlerts,
      newTicks: result.stats.newTicks, newResolutions: result.stats.newResolutions, opened: result.stats.opened,
      settled: result.stats.settled, skipped: result.stats.skipped.length,
    },
    config: {
      alertThreshold: CONFIG.alertThreshold, startCash: CONFIG.startCash, contracts: CONFIG.contracts,
      model: CONFIG.model, maxOpenPerStrategy: CONFIG.maxOpenPerStrategy,
    },
    strategyIds: Object.keys(next.sim.strategies),
    warnings: log.warnings,
  };

  const files = {
    'meta.json': meta,
    'markets.json': marketList,
    'events.json': { generatedAt: now, topics: Object.fromEntries(TOPICS.map((t) => [t, { counts: topicBuckets[t].counts, events: topicBuckets[t].events }])) },
    'tracked.json': trackedRows,
    'ticks.json': { generatedAt: now, cap: CONFIG.historyCap, ticks: next.history },
    'alerts.json': { generatedAt: now, threshold: CONFIG.alertThreshold, alerts: [...next.alerts].reverse() },
    'resolutions.json': { generatedAt: now, resolutions: [...next.resolutions].sort((a, b) => b.resolvedAt - a.resolvedAt) },
    'portfolio.json': {
      generatedAt: now, summary: totals, breakdown, byStrategy: totals.byStrategy,
      equityCurve: next.sim.equityCurve, openPositions, closedTrades: closedTrades.slice(0, 300),
      note: 'Simulated paper trading only. No money, no Kalshi account orders. Fees excluded (flag). Entries use quoted ask prices from the public demo API.',
    },
    'strategies.json': { generatedAt: now, strategies: (await import('./lib.mjs')).STRATEGIES, stats: totals.byStrategy },
    'orderbooks.json': { generatedAt: now, orderbooks },
    'runs.json': { generatedAt: now, runs: next.runs },
    'state.json': next,
  };

  if (!DRY) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    for (const [name, data] of Object.entries(files)) {
      fs.writeFileSync(path.join(OUT_DIR, name), JSON.stringify(data, null, name === 'state.json' || name === 'ticks.json' ? 0 : 2));
    }
    // Static-site copies (GitHub Pages publishes docs/).
    fs.mkdirSync(DOCS_DATA_DIR, { recursive: true });
    for (const [name, data] of Object.entries(files)) {
      if (name === 'state.json' || name === 'ticks.json') continue;
      fs.writeFileSync(path.join(DOCS_DATA_DIR, name), JSON.stringify(data));
    }
    fs.writeFileSync(path.join(DOCS_DATA_DIR, 'ticks.json'), JSON.stringify({ generatedAt: now, cap: CONFIG.historyCap, ticks: trimTicks(next.history, 120) }));
  }

  // 9) Optional Supabase mirror (service role; server-side only).
  const newTicksRows = [];
  for (const m of Object.values(markets)) {
    const h = next.history[m.ticker];
    const last = h && h[h.length - 1];
    if (last && last[0] === now) {
      newTicksRows.push({ ticker: m.ticker, ts: new Date(now * 1000).toISOString(), yes_bid: last[2], yes_ask: last[3], last_price: last[1], mid: round((last[2] + last[3]) / 2, 4), volume: m.volume, open_interest: m.open_interest });
    }
  }
  const openedTrades = [];
  for (const id of Object.keys(next.sim.strategies)) {
    for (const p of next.sim.strategies[id].positions) if (p.openedAt === now) openedTrades.push(p);
  }
  const closedUpdates = [];
  for (const id of Object.keys(next.sim.strategies)) {
    for (const t of next.sim.strategies[id].closed) if (t.closedAt === now) closedUpdates.push(t);
  }
  const sync = DRY ? { synced: false, reason: 'dry-run' } : await supabaseSync(next, { now, openedTrades }, result.newAlerts, newTicksRows, closedUpdates, next.resolutions.filter((r) => r.recordedAt === log.iso));
  log.steps.push({ step: 'supabase_sync', ...{ ok: Boolean(sync.synced), reason: sync.reason || null } });

  // 10) Run log (kept in state + printed).
  const runRecord = { ...log, stats: result.stats, equity: totals.equity, supabase: sync.synced };
  next.runs[next.runs.length - 1] = { ...next.runs[next.runs.length - 1], warnings: log.warnings.length, supabase: sync.synced };
  if (!DRY) {
    fs.writeFileSync(path.join(OUT_DIR, 'state.json'), JSON.stringify(next));
    fs.writeFileSync(path.join(OUT_DIR, 'run-last.json'), JSON.stringify(runRecord, null, 2));
  }

  console.log(JSON.stringify({
    ok: true, generatedAt: meta.generatedIso, environment: meta.environment,
    counts: meta.counts, lastRun: meta.lastRun, warnings: log.warnings, supabase: sync.synced,
    topics: meta.topics, equity: totals.equity, realized: totals.realizedPnl,
  }, null, 2));
}

function trimTicks(ticks, cap) {
  const out = {};
  for (const [k, v] of Object.entries(ticks || {})) out[k] = v.slice(-cap);
  return out;
}

main().catch((e) => { console.error('[collect] FAILED:', e && e.stack || e); process.exit(1); });
