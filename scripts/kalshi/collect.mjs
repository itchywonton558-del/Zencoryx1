#!/usr/bin/env node
/**
 * Zencoryx1 — Kalshi DEMO live collector (session arena-1293bff5).
 *
 * Runs on a GitHub Actions runner (open internet) or any Node >= 22 host.
 * Reads ONLY public, unauthenticated Kalshi demo REST endpoints:
 *   GET /exchange/status
 *   GET /events?status=open&limit=200&with_nested_markets=true   (paginated, full sweep)
 *   GET /events?series_ticker=<S>&status=open&with_nested_markets=true  (targeted series sweep)
 *   GET /markets?tickers=a,b,c      (refresh tracked tickers / catch settlements)
 *   GET /markets/{ticker}/orderbook?depth=10   (liquidity for markets that just alerted)
 * Official docs:
 *   https://docs.kalshi.com/getting_started/api_environments
 *   https://docs.kalshi.com/api-reference/events/get-events
 *   https://docs.kalshi.com/api-reference/market/get-markets
 *   https://docs.kalshi.com/api-reference/market/get-market-orderbook
 *
 * No API key, no signing, no account access. The pasted Ed25519 key is NOT used here
 * and must not be committed (flagged F-01: rotate it).
 *
 * Outputs (committed by the workflow so GitHub Pages serves live data):
 *   data/live/*.json              full-fidelity snapshots + engine state
 *   docs/kalshi-live/data/*.json  trimmed copies the static site reads
 *
 * Usage: node scripts/kalshi/collect.mjs [--dry-run] [--pages N] [--max-watch N]
 *          [--no-news] [--state FILE] [--out DIR] [--base URL]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TOPICS, TOPIC_LABELS, classifyTopic, parseMarket, eventDollars, num, round,
  newsSearchUrl, parseRssItems, STRATEGIES, modelScore,
} from './lib.mjs';
import { applySnapshot, newState, portfolioSummary, tradeBreakdown, CONFIG, TRADE_TYPE } from './engine.mjs';
import { writeTerminalSnapshot } from '../z7/export.mjs';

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
/**
 * Durable copy of the engine state that IS committed to git (see .github/workflows/kalshi-live.yml).
 * The Actions cache alone is not enough: a cache miss (new branch, eviction, first run) resets the
 * price baselines, so no swing can ever be detected. Committing the state keeps alert history,
 * tick history and paper positions continuous across runs, branches and manual dispatches.
 */
const GIT_STATE_FILE = path.resolve(ROOT, String(flag('git-state', 'data/live/engine-state.json')));
const DOCS_DATA_DIR = path.resolve(ROOT, String(flag('docs-dir', 'docs/kalshi-live/data')));
const DEFAULT_OUT_DIR = path.resolve(ROOT, 'data/live');
const WRITE_DOCS_COPY = OUT_DIR === DEFAULT_OUT_DIR || args.includes('--docs-dir');
const DRY = Boolean(flag('dry-run', false));
const MAX_PAGES = Math.max(1, parseInt(flag('pages', '500'), 10));
const MAX_WATCH_EVENTS = Math.max(1, parseInt(flag('max-watch', '25'), 10)); // per topic
const MARKETS_PER_EVENT = 8;
const MAX_REFRESH = 300;
const MAX_ORDERBOOKS = 12;
const MAX_NEWS = 6;
/** Published history cap per market (hourly candle history is 7 days = 168 points). */
const HISTORY_PUB_CAP = 168;
const NO_NEWS = Boolean(flag('no-news', false));
const UA = 'zencoryx1-kalshi-demo-collector/1.0 (public demo REST reads; github.com/itchywonton558-del/Zencoryx1)';
/** Series swept explicitly so sparse topics (golf/crypto/gas) are not missed by the open-events page cap. */
const SERIES_SWEEP = {
  golf: ['KXPGATOUR', 'KXPGAPLAYOFF', 'KXPGAFUTURE', 'KXPGAR1LEAD', 'KXGOLFMAJOR'],
  crypto: ['KXBTCD', 'KXETHD', 'KXBTC', 'KXETH', 'KXSOL', 'KXXRP'],
  gas: ['KXAAAGASD', 'KXAAAGASM', 'KXAAAGASW', 'KXAAAGASMINTX', 'KXAAAGASMINCA', 'KXDIESELMINY', 'KXDIESELMAXY', 'KXDIESELYE', 'KXDIESELMON', 'KXWHENWTIHIT', 'KXGASPRICES', 'KXGASPRICE', 'KXGASOLINE'],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(pathname, { tries = 3, timeout = 25000, quiet404 = false } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(API_BASE + pathname, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
      if (res.status === 429) { await sleep(1500 * (attempt + 1)); lastErr = new Error('429 rate limited'); continue; }
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 500) }; }
      if (!res.ok) {
        const e = new Error(`HTTP ${res.status} ${pathname}`);
        e.status = res.status; e.body = json; e.quiet = quiet404 && (res.status === 404 || res.status === 400);
        throw e;
      }
      return json;
    } catch (e) {
      lastErr = e;
      if (e.status && e.status >= 400 && e.status < 500 && e.status !== 429) throw e;
      await sleep(500 * (attempt + 1));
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

function readStateFrom(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (s && s.version === 1 && s.sim && s.sim.strategies) return s;
  } catch { /* missing / unreadable */ }
  return null;
}

/**
 * Pick the freshest valid state between the Actions-cache copy and the git-committed copy.
 * "Freshest" = highest runCount, then highest updatedAt. Never merges, never invents data.
 */
function readState() {
  const cached = readStateFrom(STATE_FILE);
  const committed = readStateFrom(GIT_STATE_FILE);
  if (cached && committed) {
    const a = [cached.runCount || 0, cached.updatedAt || 0];
    const b = [committed.runCount || 0, committed.updatedAt || 0];
    const cachedWins = a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1]);
    return cachedWins ? cached : committed;
  }
  return cached || committed || null;
}

/**
 * Slim, deterministic state for git: keeps every field the engine needs (baselines,
 * tick history, alerts, positions, resolutions, run log) and drops nothing silently —
 * `tracked` metadata is trimmed to the fields alert/portfolio rendering reads.
 */
function stateForGit(s, keepHistory = null) {
  const tracked = {};
  for (const [ticker, tr] of Object.entries(s.tracked || {})) {
    tracked[ticker] = {
      ticker, topic: tr.topic || null, event_ticker: tr.event_ticker || null,
      event_title: tr.event_title || '', title: tr.title || '', kalshi_url: tr.kalshi_url || '',
      firstSeen: tr.firstSeen || null, lastSeen: tr.lastSeen || null, watch: Boolean(tr.watch),
    };
  }
  // History is only needed for markets the site can chart; keep those (cap 40 like ticks.json)
  // and drop the rest so the committed state stays small.
  const history = {};
  for (const [ticker, h] of Object.entries(s.history || {})) {
    if (keepHistory && !keepHistory.has(ticker)) continue;
    if (Array.isArray(h) && h.length) history[ticker] = h.slice(-40);
  }
  return { ...s, tracked, history };
}

function writeState(next, keepHistory) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(next));
  fs.mkdirSync(path.dirname(GIT_STATE_FILE), { recursive: true });
  fs.writeFileSync(GIT_STATE_FILE, JSON.stringify(stateForGit(next, keepHistory)));
}


async function supabaseSync({ state, now, newAlerts, newTicks, openedTrades, closedUpdates, newResolutions }) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { synced: false, reason: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set' };
  const base = url.replace(/\/+$/, '') + '/rest/v1/';
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const results = [];
  const post = async (table, rows, { onConflict = null, prefer = 'return=minimal' } = {}) => {
    if (!rows.length) return { table, rows: 0, ok: true };
    const q = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
    try {
      const res = await fetch(base + table + q, {
        method: 'POST', headers: { ...headers, Prefer: `${prefer}${onConflict ? ',resolution=merge-duplicates' : ''}` },
        body: JSON.stringify(rows), signal: AbortSignal.timeout(20000),
      });
      const text = await res.text();
      return { table, rows: rows.length, ok: res.ok, status: res.status, detail: res.ok ? null : text.slice(0, 300) };
    } catch (e) { return { table, rows: rows.length, ok: false, detail: String(e.message || e).slice(0, 200) }; }
  };
  try {
    results.push(await post('live_engine_state', [{ key: 'collector_state', value: state, updated_at: new Date(now * 1000).toISOString() }], { onConflict: 'key' }));
    results.push(await post('live_ticks', newTicks));
    results.push(await post('live_alerts', newAlerts.map((a) => ({
      ts: a.iso, ticker: a.ticker, event_ticker: a.event_ticker, topic: a.topic, title: a.title,
      from_price: a.from, to_price: a.to, delta: a.delta, direction: a.direction, basis: a.basis,
      model_prob: a.model.modelProb, edge: a.model.edge, roi: a.model.roi, high_roi: a.model.highRoi,
      source_url: a.source_url, kalshi_url: a.kalshi_url, catalysts: a.catalysts || [],
    })), { onConflict: 'ticker,ts' }));
    results.push(await post('live_trades', openedTrades.map((t) => ({
      mode: 'sim', strategy: t.strategy, category: t.base, ticker: t.ticker, event_ticker: t.event_ticker,
      topic: t.topic, title: t.title, side: t.side, contracts: t.contracts, entry_price: t.entryPrice,
      cost: t.cost, status: 'open', opened_at: t.openedIso,
      note: `basis=${t.basis} from=${t.from} to=${t.to} delta=${t.delta}${t.resolutionReason ? '; ' + t.resolutionReason : ''}`,
      source_url: t.source_url, kalshi_url: t.kalshi_url,
    }))));
    for (const c of closedUpdates) {
      const filter = `mode=eq.sim&strategy=eq.${encodeURIComponent(c.strategy)}&ticker=eq.${encodeURIComponent(c.ticker)}&status=eq.open&opened_at=eq.${encodeURIComponent(c.openedIso)}`;
      try {
        const res = await fetch(base + 'live_trades?' + filter, {
          method: 'PATCH', headers, signal: AbortSignal.timeout(15000),
          body: JSON.stringify({ status: 'closed', exit_price: c.exitPrice, pnl: c.pnl, pnl_pct: c.pnlPct, closed_at: c.closedIso, resolution: c.resolution }),
        });
        results.push({ table: 'live_trades(patch)', ok: res.ok, status: res.status });
      } catch (e) { results.push({ table: 'live_trades(patch)', ok: false, detail: String(e.message || e).slice(0, 120) }); }
    }
    results.push(await post('live_resolutions', newResolutions.map((r) => ({
      ticker: r.ticker, event_ticker: r.event_ticker, topic: r.topic, title: r.title, result: r.result,
      settlement_value_dollars: r.settlementValue, resolved_at: r.settlementTs,
      first_tracked_at: r.firstTrackedAt ? new Date(r.firstTrackedAt * 1000).toISOString() : null,
      source_url: r.source_url, kalshi_url: r.kalshi_url, recorded_at: r.recordedAt,
    })), { onConflict: 'ticker' }));
    const totals = portfolioSummary(state);
    results.push(await post('live_portfolio', [{
      ts: new Date(now * 1000).toISOString(), cash: totals.cash, equity: totals.equity,
      realized_pnl: totals.realizedPnl, unrealized_pnl: totals.unrealizedPnl, open_positions: totals.openPositions,
      demo_balance: null, demo_portfolio_value: null, data: totals,
    }]));
    return { synced: results.every((r) => r.ok), results };
  } catch (e) {
    return { synced: false, reason: String(e.message || e), results };
  }
}

function mergeEvent(store, ev) {
  if (!ev || !ev.event_ticker) return;
  const prev = store[ev.event_ticker];
  if (!prev) { store[ev.event_ticker] = ev; return; }
  // keep newest data but never lose existing markets
  const seen = new Set((ev.markets || []).map((m) => m.ticker));
  const merged = { ...prev, ...ev, markets: [...(ev.markets || []), ...(prev.markets || []).filter((m) => !seen.has(m.ticker))] };
  store[ev.event_ticker] = merged;
}

async function main() {
  const now = Math.floor(Date.now() / 1000);
  const prior = DRY ? null : readState();
  const state = prior || newState(now);
  const log = { now, iso: new Date(now * 1000).toISOString(), apiBase: API_BASE, dryRun: DRY, steps: [], warnings: [] };

  // 1) Exchange status.
  let exchange = null;
  try {
    exchange = await api('/exchange/status');
    log.steps.push({ step: 'exchange_status', ok: true, exchange_active: exchange.exchange_active, trading_active: exchange.trading_active, exchange_index_statuses: (exchange.exchange_index_statuses || []).length });
  } catch (e) {
    log.steps.push({ step: 'exchange_status', ok: false, error: String(e.message || e) });
    log.warnings.push('exchange/status failed: ' + String(e.message || e));
  }

  // 2) Full open-events sweep (paginated).
  const rawEvents = {};
  let cursor = '';
  let pages = 0;
  let cursorExhausted = false;
  do {
    const qs = new URLSearchParams({ status: 'open', limit: '200', with_nested_markets: 'true' });
    if (cursor) qs.set('cursor', cursor);
    let page;
    try { page = await api('/events?' + qs.toString()); }
    catch (e) { log.warnings.push(`events page ${pages + 1} failed: ${String(e.message || e).slice(0, 160)}`); break; }
    for (const ev of page.events || []) mergeEvent(rawEvents, ev);
    cursor = page.cursor || '';
    pages++;
    if (!cursor) cursorExhausted = true;
    await sleep(100);
  } while (cursor && pages < MAX_PAGES);
  log.steps.push({ step: 'open_events_sweep', ok: true, pages, cursor_exhausted: cursorExhausted, events: Object.keys(rawEvents).length });

  // 3) Targeted series sweep for sparse topics (golf/crypto/gas candidates).
  const seriesStats = { requested: 0, ok: 0, empty: 0, missing: 0 };
  for (const [topic, seriesList] of Object.entries(SERIES_SWEEP)) {
    for (const s of seriesList) {
      seriesStats.requested++;
      try {
        const qs = new URLSearchParams({ status: 'open', series_ticker: s, limit: '200', with_nested_markets: 'true' });
        const page = await api('/events?' + qs.toString(), { quiet404: true });
        const evs = page.events || [];
        if (!evs.length) seriesStats.empty++; else seriesStats.ok++;
        for (const ev of evs) mergeEvent(rawEvents, ev);
        await sleep(80);
      } catch (e) {
        if (e.quiet) seriesStats.missing++;
        else log.warnings.push(`series ${s} failed: ${String(e.message || e).slice(0, 120)}`);
      }
    }
  }
  log.steps.push({ step: 'series_sweep', ok: true, ...seriesStats });

  // 3b) Canonical Z7 terminal artifact. Production output is all-or-nothing:
  // a capped/failed open-event sweep must never be presented as complete leaders.
  if (WRITE_DOCS_COPY && !DRY) {
    if (!cursorExhausted) {
      throw new Error(`Open-event cursor was not exhausted after ${pages} pages; refusing to publish partial rankings.`);
    }
    const z7Stats = await writeTerminalSnapshot({
      rawEvents: Object.values(rawEvents), api,
      outputDir: path.join(ROOT, 'docs', 'terminal', 'data'), now,
      sweep: { pages, cursorExhausted, globalOpenEvents: Object.keys(rawEvents).length },
    });
    log.steps.push({ step: 'z7_terminal_snapshot', ok: true, ...z7Stats });
  }

  // 4) Classify into the five topics only.
  const topicBuckets = {};
  for (const t of TOPICS) topicBuckets[t] = { events: [] };
  const markets = {};
  let classifiedEvents = 0, classifiedMarkets = 0;
  for (const ev of Object.values(rawEvents)) {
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
      p.series_ticker = ev.series_ticker || '';
      return p;
    });
    for (const p of parsed) { markets[p.ticker] = p; classifiedMarkets++; }
    const dollars = eventDollars(parsed);
    topicBuckets[topic].events.push({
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
      _markets: parsed.map((p) => ({ ticker: p.ticker, title: p.title, yes_sub_title: p.yes_sub_title, last: p.last, yes_bid: p.yes_bid, yes_ask: p.yes_ask, no_bid: p.no_bid, no_ask: p.no_ask, volume: p.volume, volume24h: p.volume24h, open_interest: p.open_interest, est_traded_dollars: p.est_traded_dollars, volume_notional: p.volume_notional, close_time: p.close_time, status: p.status, result: p.result })),
    });
  }
  for (const t of TOPICS) {
    topicBuckets[t].events.sort((a, b) => (b.est_traded_dollars - a.est_traded_dollars) || (b.volume_notional - a.volume_notional));
    topicBuckets[t].counts = {
      events: topicBuckets[t].events.length,
      markets: topicBuckets[t].events.reduce((s, e) => s + e.markets.length, 0),
      volume_notional: round(topicBuckets[t].events.reduce((s, e) => s + e.volume_notional, 0), 2),
      est_traded_dollars: round(topicBuckets[t].events.reduce((s, e) => s + e.est_traded_dollars, 0), 2),
      oi_notional: round(topicBuckets[t].events.reduce((s, e) => s + e.oi_notional, 0), 2),
    };
  }
  log.steps.push({ step: 'classify', ok: true, classifiedEvents, classifiedMarkets });

  // 5) Build the WATCH LIST: top-dollar events per topic (highest-dollar live events)
  //    + any market we already alerted on, hold a position in, or track recently.
  const watch = new Set();
  for (const t of TOPICS) {
    for (const ev of topicBuckets[t].events.slice(0, MAX_WATCH_EVENTS)) {
      const top = [...ev._markets].sort((a, b) => (b.est_traded_dollars - a.est_traded_dollars) || (b.open_interest - a.open_interest)).slice(0, MARKETS_PER_EVENT);
      for (const m of top) watch.add(m.ticker);
    }
  }
  for (const a of (state.alerts || []).slice(-250)) watch.add(a.ticker);
  for (const [ticker, tr] of Object.entries(state.tracked || {})) {
    if (tr.lastSeen != null && now - tr.lastSeen < 3 * 86400) watch.add(ticker);
  }
  for (const id of Object.keys(state.sim.strategies)) {
    for (const p of state.sim.strategies[id].positions) watch.add(p.ticker);
  }
  for (const r of state.resolutions.slice(-150)) watch.add(r.ticker);
  // Make sure every watch ticker has a market record in this snapshot when available.
  const watchTickers = [...watch].slice(0, 900);

  // 6) Refresh watch tickers that are missing from the open snapshot (closed/settled?).
  const missing = watchTickers.filter((t) => !markets[t]).slice(0, MAX_REFRESH);
  const resolvedExtra = {};
  const refreshStats = { requested: 0, found: 0, resolved: 0 };
  for (let i = 0; i < missing.length; i += 40) {
    const batch = missing.slice(i, i + 40);
    try {
      const qs = new URLSearchParams({ tickers: batch.join(',') });
      const res = await api('/markets?' + qs.toString());
      refreshStats.requested += batch.length;
      for (const m of res.markets || []) {
        const p = parseMarket(m);
        refreshStats.found++;
        const tr = state.tracked[p.ticker] || {};
        if (p.status === 'finalized' || p.status === 'settled' || p.result === 'yes' || p.result === 'no') {
          p.topic = tr.topic || null; p.kalshi_url = tr.kalshi_url || `https://kalshi.com/events/${p.event_ticker}`;
          resolvedExtra[p.ticker] = p;
          refreshStats.resolved++;
        } else if (tr.topic) {
          p.topic = tr.topic; p.event_title = tr.event_title || ''; p.kalshi_url = tr.kalshi_url || `https://kalshi.com/events/${p.event_ticker}`;
          markets[p.ticker] = p;
        }
      }
      await sleep(100);
    } catch (e) { log.warnings.push(`tickers refresh failed for ${batch.length}: ${String(e.message || e).slice(0, 140)}`); }
  }
  log.steps.push({ step: 'refresh_watch', ok: true, watch: watchTickers.length, missing: missing.length, ...refreshStats });

  // 7) Run the deterministic engine on the snapshot (only watch markets are tracked/observed).
  const snapMarkets = {};
  for (const t of watchTickers) if (markets[t]) snapMarkets[t] = markets[t];
  const snap = { markets: snapMarkets, topics: topicBuckets, resolvedExtra, watch: new Set(watchTickers) };
  const result = applySnapshot(state, snap, now);
  const next = result.state;

  // Record watch membership on tracked meta (for tracked.json output).
  for (const t of watchTickers) { if (next.tracked[t]) next.tracked[t].watch = true; }
  for (const [ticker, tr] of Object.entries(next.tracked)) { if (!watch.has(ticker)) tr.watch = false; }

  // 8) Orderbook snapshots for liquidity display: every market that alerted this run
  //    plus the top-dollar watch markets (3 per topic by est. traded dollars).
  const orderbooks = {};
  const obSet = new Set(result.newAlerts.map((a) => a.ticker));
  for (const t of TOPICS) {
    const tops = Object.values(snapMarkets)
      .filter((m) => m.topic === t)
      .sort((a, b) => (b.est_traded_dollars - a.est_traded_dollars) || (b.volume_notional - a.volume_notional))
      .slice(0, 4)
      .map((m) => m.ticker);
    for (const tk of tops) obSet.add(tk);
  }
  const obTickers = [...obSet].slice(0, MAX_ORDERBOOKS);
  for (const t of obTickers) {
    try {
      const ob = await api(`/markets/${encodeURIComponent(t)}/orderbook?depth=10`);
      const fp = (ob && ob.orderbook_fp) || {};
      const yes = (fp.yes_dollars || []).map(([p, c]) => ({ price: num(p), count: num(c) })).sort((a, b) => b.price - a.price);
      const no = (fp.no_dollars || []).map(([p, c]) => ({ price: num(p), count: num(c) })).sort((a, b) => b.price - a.price);
      orderbooks[t] = {
        fetchedAt: now, fetchedIso: new Date(now * 1000).toISOString(),
        yesBids: yes.slice(0, 10), noBids: no.slice(0, 10),
        bestYesBid: yes.length ? yes[0].price : null,
        bestNoBid: no.length ? no[0].price : null,
        impliedYesAsk: no.length ? round(1 - no[0].price, 4) : null,
        source_url: `https://external-api.demo.kalshi.co/trade-api/v2/markets/${encodeURIComponent(t)}/orderbook`,
      };
      await sleep(90);
    } catch (e) { log.warnings.push(`orderbook ${t} failed: ${String(e.message || e).slice(0, 120)}`); }
  }
  // persist latest orderbook info inside alerts + state
  for (const a of result.newAlerts) {
    if (orderbooks[a.ticker]) a.orderbook = orderbooks[a.ticker];
  }
  next.orderbooks = { ...(next.orderbooks || {}), ...orderbooks };
  const obKeys = Object.keys(next.orderbooks);
  if (obKeys.length > 60) {
    const keep = new Set([...obTickers, ...next.alerts.slice(-20).map((a) => a.ticker)]);
    for (const k of obKeys) if (!keep.has(k)) delete next.orderbooks[k];
  }
  const alertIndex = new Map(next.alerts.map((a) => [a.id, a]));
  for (const a of result.newAlerts) { if (alertIndex.has(a.id)) Object.assign(alertIndex.get(a.id), a); }

  // 9) Candidate news headlines for fresh alerts (never asserted as the cause).
  if (!NO_NEWS && result.newAlerts.length) {
    let fetched = 0;
    for (const a of result.newAlerts) {
      if (fetched >= MAX_NEWS) break;
      if (a.catalysts && a.catalysts.length) continue;
      const n = await newsFor(a.title);
      a.catalysts = n.items.map((it) => ({ ...it, feed: 'Google News RSS', note: 'candidate headline; causality NOT established' }));
      if (n.note) a.catalystsNote = n.note;
      fetched++;
      await sleep(220);
    }
    for (const a of result.newAlerts) { if (alertIndex.has(a.id)) Object.assign(alertIndex.get(a.id), a); }
  }

  // 9b) Official candlestick history for the top watch markets (real, sourced, not invented).
  //     GET /series/{series_ticker}/markets/{ticker}/candlesticks?start_ts&end_ts&period_interval=60
  //     Docs: https://docs.kalshi.com/api-reference/market/get-market-candlesticks
  //     This gives the charts a real 7-day hourly history and lets the alert chats show every
  //     completed swing >= $0.10 that Kalshi itself recorded, each labelled `candlestick` with
  //     the exact API URL it came from. No value is inferred: candles without a traded price
  //     (price.close_dollars null) are skipped.
  const candleStats = { requested: 0, ok: 0, empty: 0, failed: 0, points: 0, swings: 0, markets: 0 };
  const candleAlerts = [];
  if (!args.includes('--no-candles')) {
    const perTopic = Math.max(0, parseInt(flag('candles', '5'), 10));
    const seriesByEvent = {};
    for (const ev of Object.values(rawEvents)) if (ev && ev.event_ticker) seriesByEvent[ev.event_ticker] = ev.series_ticker;
    const candleMarkets = [];
    for (const t of TOPICS) {
      const tops = Object.values(snapMarkets)
        .filter((m) => m.topic === t && seriesByEvent[m.event_ticker])
        .sort((a, b) => (b.est_traded_dollars - a.est_traded_dollars) || (b.open_interest - a.open_interest))
        .slice(0, perTopic);
      for (const m of tops) candleMarkets.push(m);
    }
    const CANDLE_DAYS = 7;
    const CANDLE_PERIOD = 60; // minutes (documented values: 1, 60, 1440)
    const startTs = now - CANDLE_DAYS * 86400;
    candleStats.markets = Math.min(candleMarkets.length, 40);
    for (const m of candleMarkets.slice(0, 40)) {
      const series = seriesByEvent[m.event_ticker];
      const qs = new URLSearchParams({ start_ts: String(startTs), end_ts: String(now), period_interval: String(CANDLE_PERIOD) });
      const candlePath = `/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(m.ticker)}/candlesticks?${qs.toString()}`;
      candleStats.requested++;
      try {
        const res = await api(candlePath, { quiet404: true, tries: 2 });
        const candles = res.candlesticks || [];
        const pts = [];
        for (const c of candles) {
          const ts = num(c.end_period_ts);
          const close = c.price && c.price.close_dollars != null ? num(c.price.close_dollars) : null;
          if (!ts || close == null) continue; // no trade in that period: do not invent a price
          const bid = c.yes_bid && c.yes_bid.close_dollars != null ? num(c.yes_bid.close_dollars) : 0;
          const ask = c.yes_ask && c.yes_ask.close_dollars != null ? num(c.yes_ask.close_dollars) : 0;
          pts.push([ts, round(close, 4), round(bid, 4), round(ask, 4)]);
        }
        if (!pts.length) { candleStats.empty++; await sleep(80); continue; }
        candleStats.ok++;
        candleStats.points += pts.length;
        const merged = new Map();
        for (const p of (next.history[m.ticker] || [])) merged.set(p[0], p);
        for (const p of pts) merged.set(p[0], p);
        next.history[m.ticker] = [...merged.values()].sort((a, b) => a[0] - b[0]).slice(-HISTORY_PUB_CAP);
        for (let i = 1; i < pts.length; i++) {
          const from = pts[i - 1][1];
          const to = pts[i][1];
          const delta = round(to - from, 4);
          if (Math.abs(delta) < CONFIG.alertThreshold - 1e-9) continue;
          candleStats.swings++;
          const ts = pts[i][0];
          candleAlerts.push({
            id: `cnd-${m.ticker}-${ts}`,
            ts, iso: new Date(ts * 1000).toISOString(),
            ticker: m.ticker, event_ticker: m.event_ticker, topic: m.topic,
            title: m.title || m.event_title || m.ticker,
            basis: 'hourly candlestick close', origin: 'candlestick',
            from, to, delta, direction: delta > 0 ? 'up' : 'down',
            threshold: CONFIG.alertThreshold,
            model: modelScore(to, delta, CONFIG.model),
            kalshi_url: m.kalshi_url || `https://kalshi.com/events/${m.event_ticker}`,
            api_url: m.api_url,
            source_url: API_BASE + candlePath,
            catalysts: [],
            note: 'Official candlestick history (period_interval=60 minutes, last 7 days); derived, not observed live.',
          });
        }
        await sleep(120);
      } catch (e) {
        candleStats.failed++;
        log.warnings.push(`candlesticks ${m.ticker} failed: ${String(e.message || e).slice(0, 120)}`);
      }
    }
  }
  if (candleAlerts.length) {
    const seenIds = new Set(next.alerts.map((a) => a.id));
    for (const a of candleAlerts) if (!seenIds.has(a.id)) { next.alerts.push(a); seenIds.add(a.id); }
    next.alerts.sort((a, b) => a.ts - b.ts);
    if (next.alerts.length > CONFIG.alertsCap) next.alerts.splice(0, next.alerts.length - CONFIG.alertsCap);
  }
  log.steps.push({ step: 'candlesticks', ok: candleStats.failed === 0, ...candleStats });

  // 10) Build SLIM static-site documents (committed to git; GitHub Pages serves them).
  //     Full engine state lives in STATE_FILE (data/live/state.json) which is gitignored
  //     and persisted between runs by the workflow's actions/cache step.
  const topicsOut = {};
  for (const t of TOPICS) {
    topicsOut[t] = {
      topic: t, label: TOPIC_LABELS[t], counts: topicBuckets[t].counts,
      events: topicBuckets[t].events.slice(0, 8).map((ev) => ({
        event_ticker: ev.event_ticker, series_ticker: ev.series_ticker, title: ev.title, sub_title: ev.sub_title,
        category: ev.category, mutually_exclusive: ev.mutually_exclusive, kalshi_url: ev.kalshi_url, api_url: ev.api_url,
        volume_notional: ev.volume_notional, est_traded_dollars: ev.est_traded_dollars, oi_notional: ev.oi_notional,
        volume: ev.volume, open_interest: ev.open_interest, last_updated_ts: ev.last_updated_ts,
        settlement_sources: ev.settlement_sources,
        markets: ev._markets.slice(0, 12),
      })),
    };
  }
  const resByTicker = {};
  for (const r of next.resolutions) resByTicker[r.ticker] = r;
  const obsByTicker = next.lastObs || {};
  const marketRows = watchTickers
    .map((t) => markets[t])
    .filter(Boolean)
    .map((m) => {
      const tr = next.tracked[m.ticker] || {};
      const res = resByTicker[m.ticker];
      const obs = obsByTicker[m.ticker];
      return {
        ticker: m.ticker, event_ticker: m.event_ticker, event_title: m.event_title, topic: m.topic,
        title: m.title, yes_sub_title: m.yes_sub_title, status: res ? 'finalized' : m.status,
        result: res ? res.result : m.result, close_time: m.close_time,
        last: obs && obs.last ? obs.last : m.last, yes_bid: m.yes_bid, yes_ask: m.yes_ask, no_bid: m.no_bid, no_ask: m.no_ask,
        volume: m.volume, volume24h: m.volume24h, open_interest: m.open_interest,
        volume_notional: m.volume_notional, est_traded_dollars: m.est_traded_dollars, oi_notional: m.oi_notional,
        kalshi_url: m.kalshi_url, api_url: m.api_url,
        rules_primary: (m.rules_primary || '').slice(0, 280),
        first_seen_iso: tr.firstSeen ? new Date(tr.firstSeen * 1000).toISOString() : null,
        resolved_yes: res ? res.result === 'yes' : null,
        resolved_ts: res ? res.settlementTs : null,
      };
    })
    .sort((a, b) => (b.est_traded_dollars - a.est_traded_dollars) || (b.volume_notional - a.volume_notional));
  const marketRowByTicker = {};
  for (const m of marketRows) marketRowByTicker[m.ticker] = m;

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

  // Chart set: markets whose price history is published (top-dollar watch markets + alerts + positions).
  const chartSet = new Set();
  for (const t of TOPICS) {
    for (const m of marketRows.filter((x) => x.topic === t).slice(0, 12)) chartSet.add(m.ticker);
  }
  for (const a of next.alerts.slice(-60)) chartSet.add(a.ticker);
  for (const p of openPositions) chartSet.add(p.ticker);
  for (const r of next.resolutions.slice(-25)) chartSet.add(r.ticker);
  const pinned = new Set();
  for (const p of openPositions) pinned.add(p.ticker);

  const meta = {
    generatedAt: now, generatedIso: new Date(now * 1000).toISOString(),
    environment: /demo/i.test(API_BASE) ? 'demo' : 'custom',
    apiBase: API_BASE,
    dataSource: 'Kalshi DEMO public REST API — unauthenticated market data (official: https://docs.kalshi.com/getting_started/api_environments)',
    authUsed: false,
    exchange: exchange ? { exchange_active: exchange.exchange_active, trading_active: exchange.trading_active } : null,
    topics: TOPICS.map((t) => ({ topic: t, label: TOPIC_LABELS[t], ...topicBuckets[t].counts })),
    counts: {
      events: classifiedEvents, markets: classifiedMarkets, watch: marketRows.length,
      alerts: next.alerts.length, highRoiAlerts: next.alerts.filter((a) => a.model && a.model.highRoi).length,
      resolutions: next.resolutions.length, openPositions: openPositions.length, closedTrades: closedTrades.length, runs: next.runCount,
    },
    lastRun: {
      now, iso: log.iso, seen: result.stats.seen, newAlerts: result.stats.newAlerts, highRoiAlerts: result.stats.highRoiAlerts,
      newTicks: result.stats.newTicks, newResolutions: result.stats.newResolutions, opened: result.stats.opened,
      settled: result.stats.settled, skipped: result.stats.skipped.length, pages, cursorExhausted, seriesStats,
    },
    config: {
      alertThreshold: CONFIG.alertThreshold, startCash: CONFIG.startCash, contracts: CONFIG.contracts,
      model: CONFIG.model, maxOpenPerStrategy: CONFIG.maxOpenPerStrategy, maxWatchEventsPerTopic: MAX_WATCH_EVENTS,
      marketsPerEvent: MARKETS_PER_EVENT,
    },
    strategyIds: Object.keys(next.sim.strategies),
    warnings: log.warnings,
  };

  const slimTicks = {};
  for (const tk of chartSet) {
    const h = next.history[tk];
    if (h && h.length) slimTicks[tk] = h.slice(-HISTORY_PUB_CAP);
  }
  const staticFiles = {
    'meta.json': meta,
    'markets.json': marketRows,
    'events.json': { generatedAt: now, topics: topicsOut },
    'ticks.json': { generatedAt: now, cap: HISTORY_PUB_CAP, note: 'Per-market [unixSeconds, last, yesBid, yesAsk]: official hourly candlestick closes (7 days, GET /series/{series}/markets/{ticker}/candlesticks) merged with collector snapshots and live browser polls.', ticks: slimTicks },
    'alerts.json': { generatedAt: now, threshold: CONFIG.alertThreshold, alerts: [...next.alerts].reverse() },
    'resolutions.json': { generatedAt: now, resolutions: [...next.resolutions].sort((a, b) => b.resolvedAt - a.resolvedAt) },
    'portfolio.json': {
      generatedAt: now, summary: totals, breakdown, byStrategy: totals.byStrategy,
      equityCurve: next.sim.equityCurve.slice(-150), openPositions, closedTrades: closedTrades.slice(0, 150),
      note: 'Simulated paper trading only — no account orders, no money. Fees excluded (see flagged page). Entries use quoted ask prices from the public demo API.',
    },
    'strategies.json': { generatedAt: now, strategies: STRATEGIES, stats: totals.byStrategy, tradeTypes: TRADE_TYPE },
    'orderbooks.json': { generatedAt: now, note: 'Order book bids only (Kalshi returns yes bids + no bids; yes ask = 1 - best no bid). Captured by the collector for alert markets and top-dollar watch markets. Official: https://docs.kalshi.com/api-reference/market/get-market-orderbook', orderbooks: next.orderbooks || {} },
    'runs.json': { generatedAt: now, runs: next.runs.slice(-40) },
  };

  if (!DRY) {
    writeState(next, new Set([...chartSet, ...pinned]));
    for (const dir of [OUT_DIR, ...(WRITE_DOCS_COPY ? [DOCS_DATA_DIR] : [])]) {
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, data] of Object.entries(staticFiles)) {
        fs.writeFileSync(path.join(dir, name), name === 'ticks.json' ? JSON.stringify(data) : JSON.stringify(data));
      }
    }
    fs.writeFileSync(path.join(OUT_DIR, 'run-last.json'), JSON.stringify({ ...log, stats: result.stats, equity: totals.equity, counts: meta.counts, supabase: null }, null, 2));
  }

  // 11) Optional Supabase mirror (service role; server-side only).
  const newTicksRows = [];
  for (const t of watchTickers) {
    const m = markets[t];
    const h = next.history[t];
    const last = h && h[h.length - 1];
    if (m && last && last[0] === now) {
      newTicksRows.push({ ticker: m.ticker, ts: new Date(now * 1000).toISOString(), yes_bid: m.yes_bid, yes_ask: m.yes_ask, last_price: m.last, mid: round((m.yes_bid + m.yes_ask) / 2, 4), volume: m.volume, open_interest: m.open_interest });
    }
  }
  const openedTrades = [];
  const closedUpdates = [];
  for (const id of Object.keys(next.sim.strategies)) {
    for (const p of next.sim.strategies[id].positions) if (p.openedAt === now) openedTrades.push(p);
    for (const t of next.sim.strategies[id].closed) if (t.closedAt === now) closedUpdates.push(t);
  }
  const newResolutions = next.resolutions.filter((r) => r.recordedAt === log.iso);
  const sync = DRY ? { synced: false, reason: 'dry-run' } : await supabaseSync({ state: next, now, newAlerts: result.newAlerts, newTicks: newTicksRows, openedTrades, closedUpdates, newResolutions });
  log.steps.push({ step: 'supabase_sync', ok: Boolean(sync.synced), reason: sync.reason || null });

  // 12) Run record (state already written above; patch the run row in place).
  const runRecord = { ...log, stats: result.stats, equity: totals.equity, counts: meta.counts, supabase: sync.synced };
  const lastRunIdx = next.runs.length - 1;
  if (lastRunIdx >= 0) next.runs[lastRunIdx] = { ...next.runs[lastRunIdx], warnings: log.warnings.length, supabase: sync.synced };
  if (!DRY) {
    writeState(next, new Set([...chartSet, ...pinned]));
    fs.writeFileSync(path.join(OUT_DIR, 'run-last.json'), JSON.stringify(runRecord, null, 2));
    for (const dir of [OUT_DIR, ...(WRITE_DOCS_COPY ? [DOCS_DATA_DIR] : [])]) {
      fs.writeFileSync(path.join(dir, 'runs.json'), JSON.stringify({ generatedAt: now, runs: next.runs.slice(-40) }));
      fs.writeFileSync(path.join(dir, 'state-meta.json'), JSON.stringify({ generatedAt: now, generatedIso: meta.generatedIso, counts: meta.counts, lastRun: meta.lastRun, warnings: log.warnings }));
    }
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
