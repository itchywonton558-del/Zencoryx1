#!/usr/bin/env node
// Public Kalshi DEMO collector for the independent strategy lab. No authentication by default.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_BASE, ALT_BASE, TOPICS, TOPIC_LABELS, SOURCES, classifyTopic, normalizeMarket, newState, applySnapshot, makeReport, round, number } from './engine.mjs';
import { fixtureRun } from './fixtures.mjs';
import { accountGate, reconcile, submitBounded } from './account.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_OUT = path.join(ROOT, 'docs/session-82e871ee/data');
const SERIES = { gas: ['KXAAAGASM', 'KXAAAGASW', 'KXDIESELMINY'], elections: ['KXPRESNOMD', 'KXPRESNOMR', 'KXGOVAK'], culture: ['KXOSCARPIC', 'KXRT', 'KXGTA6UNITS'], crypto: ['KXBTCD', 'KXETHD', 'KXBTCY'], golf: ['KXPGATOUR', 'KXPGAR1LEAD', 'KXGOLFMAJOR'] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errorText = (e) => String(e?.message || e).replace(/https?:\/\/[^\s]+/g, '[url]').slice(0, 180);
const args = process.argv.slice(2);
const flag = (name, def = null) => { const i = args.indexOf(`--${name}`); if (i < 0) return def; const v = args[i + 1]; return v == null || v.startsWith('--') ? true : v; };
  const out = path.resolve(ROOT, String(flag('out', DEFAULT_OUT)));
const stateFile = path.resolve(ROOT, String(flag('state', path.join(out, 'state.json'))));
const mode = flag('fixture', false) ? 'fixture' : 'live';
const base = String(flag('base', API_BASE)).replace(/\/+$/, '');
if (![API_BASE, ALT_BASE].includes(base)) throw new Error('Only official Kalshi DEMO REST hosts are allowed');

export function readState(file) { try { const s = JSON.parse(fs.readFileSync(file, 'utf8')); if (s.version === 1 && s.positions && s.tracked) return s; } catch {} return newState(); }
export function atomicJson(file, data) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = `${file}.tmp`; fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n'); fs.renameSync(tmp, file); }

export function createPublicClient({ base = API_BASE, fetcher = fetch, delay = sleep } = {}) {
  const errors = []; let successful = 0;
  async function get(route) {
    let last;
    for (const host of [base, base === API_BASE ? ALT_BASE : API_BASE]) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetcher(host + route, { headers: { Accept: 'application/json', 'User-Agent': 'zencoryx1-strategy-lab/1 (public demo reads; github.com/itchywonton558-del/Zencoryx1)' }, signal: AbortSignal.timeout(12000) });
          if (res.status === 429) { const wait = Number(res.headers.get('retry-after')); await delay(Math.min(Number.isFinite(wait) && wait > 0 ? wait * 1000 : 1500 * (attempt + 1), 5000)); last = new Error(`HTTP 429 ${route}`); continue; }
          if (!res.ok) { last = new Error(`HTTP ${res.status} ${route}`); if (res.status >= 400 && res.status < 500) break; await delay(250 * (attempt + 1)); continue; }
          const data = await res.json(); successful++; return { data, host };
        } catch (e) { last = e; await delay(150 * (attempt + 1)); }
      }
    }
    errors.push({ route, error: errorText(last) }); throw last || new Error('Public request failed');
  }
  return { get, errors, get successful() { return successful; } };
}

export function selectMarkets(events, { perTopic = 2, marketsPerEvent = 2 } = {}) {
  const selected = [], coverage = {};
  for (const topic of TOPICS) {
    const groups = new Map();
    for (const event of events) {
      if (event.topic !== topic || !event.event_ticker) continue;
      const prev = groups.get(event.event_ticker);
      if (!prev) groups.set(event.event_ticker, event);
      else { const known = new Set((prev.markets || []).map((m) => m.ticker)); prev.markets = [...(prev.markets || []), ...(event.markets || []).filter((m) => !known.has(m.ticker))]; }
    }
    const ranked = [...groups.values()].map((e) => {
      const markets = (e.markets || []).filter((m) => m && m.ticker && m.market_type === 'binary' && m.status === 'active').map((m) => ({ ...m, event_ticker: m.event_ticker || e.event_ticker, series_ticker: e.series_ticker || m.series_ticker, event_title: e.title || '' }));
      const amounts = markets.map((m) => { const v = number(m.volume_fp), n = number(m.notional_value_dollars); return v != null && n != null ? v * n : null; });
      const known = amounts.filter((n) => n != null);
      const total = known.length ? round(known.reduce((a, b) => a + b, 0), 2) : null;
      markets.sort((a, b) => { const va = number(a.volume_fp), na = number(a.notional_value_dollars), vb = number(b.volume_fp), nb = number(b.notional_value_dollars); const aa = va != null && na != null ? va * na : -1, bb = vb != null && nb != null ? vb * nb : -1; return bb - aa || String(a.ticker).localeCompare(String(b.ticker)); });
      return { event: e, markets, total, known: known.length, missing: markets.length - known.length };
    }).filter((e) => e.markets.length).sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || String(a.event.event_ticker).localeCompare(String(b.event.event_ticker)));
    const top = ranked.slice(0, perTopic);
    coverage[topic] = { events: ranked.length, selected: top.length, missingNotional: top.reduce((a, e) => a + e.missing, 0), source: SOURCES.events };
    for (const e of top) for (const m of e.markets.slice(0, marketsPerEvent)) selected.push({ ...m, topic, event_title: e.event.title || '', event_category: e.event.category || '', event_rank_notional: e.total });
  }
  return { selected, coverage };
}

export async function discover(client, { pages = 3 } = {}) {
  const events = new Map(), requests = [];
  const add = (ev, forced = null) => { if (!ev || !ev.event_ticker) return; const topic = classifyTopic(ev) || forced; if (!topic) return; const prev = events.get(ev.event_ticker); const merged = prev ? { ...prev, ...ev, markets: [...(ev.markets || []), ...(prev.markets || []).filter((m) => !(ev.markets || []).some((n) => n.ticker === m.ticker))] } : ev; events.set(ev.event_ticker, { ...merged, topic }); };
  let cursor = null, exhausted = false;
  for (let p = 0; p < pages; p++) {
    const route = `/events?status=open&limit=200&with_nested_markets=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    try { const { data } = await client.get(route); requests.push(route); for (const e of data.events || []) add(e); cursor = data.cursor || null; if (!cursor) { exhausted = true; break; } } catch { break; }
    await sleep(100);
  }
  for (const topic of TOPICS) for (const series of SERIES[topic]) {
    const route = `/events?series_ticker=${encodeURIComponent(series)}&status=open&limit=200&with_nested_markets=true`;
    try { const { data } = await client.get(route); requests.push(route); for (const e of data.events || []) add(e, topic); } catch { /* per-series failures are retained by the client */ }
    await sleep(100);
  }
  return { events: [...events.values()], requests, exhausted, source: SOURCES.events };
}

export async function collectLive({ state = newState(), now = Math.floor(Date.now() / 1000), client = createPublicClient({ base }), pages = 3, refreshLimit = 60 } = {}) {
  const d = await discover(client, { pages });
  const { selected, coverage } = selectMarkets(d.events);
  const selectedMap = new Map(selected.map((m) => [m.ticker, m]));
  const priority = new Set([...selectedMap.keys(), ...(state.pending || []).map((p) => p.ticker), ...Object.values(state.positions || {}).flat().map((p) => p.ticker)]);
  const unresolved = Object.values(state.tracked || {}).filter((m) => m.status !== 'finalized' && !priority.has(m.ticker)).sort((a, b) => (a.lastSeen || 0) - (b.lastSeen || 0));
  for (const m of unresolved) { if (priority.size >= refreshLimit) break; priority.add(m.ticker); }
  const observations = [], bookErrors = [];
  for (const ticker of priority) {
    const selectedRow = selectedMap.get(ticker), meta = state.tracked?.[ticker];
    let raw = null;
    try { const { data } = await client.get(`/markets/${encodeURIComponent(ticker)}`); raw = data.market || null; } catch { /* recorded by client */ }
    if (!raw && selectedRow) raw = selectedRow;
    if (!raw) continue;
    if (selectedRow) { raw = { ...raw, series_ticker: selectedRow.series_ticker || raw.series_ticker, event_title: selectedRow.event_title || raw.event_title, event_rank_notional: selectedRow.event_rank_notional }; }
    let book = null;
    if (selectedRow || (state.pending || []).some((p) => p.ticker === ticker) || Object.values(state.positions || {}).flat().some((p) => p.ticker === ticker)) {
      try { const { data } = await client.get(`/markets/${encodeURIComponent(ticker)}/orderbook?depth=10`); book = data; } catch (e) { bookErrors.push({ ticker, error: errorText(e) }); }
    }
    const topic = selectedRow?.topic || meta?.topic || classifyTopic({ title: raw.title, event_ticker: raw.event_ticker, series_ticker: raw.series_ticker });
    const m = normalizeMarket(raw, topic, now, book); if (m) observations.push(m);
    await sleep(100);
  }
  const result = observations.length ? applySnapshot(state, observations, now) : { state, stats: { observations: 0, alerts: 0, opened: 0, closed: 0, skipped: 0, resolutions: 0 } };
  const errors = [...client.errors, ...bookErrors];
  const missing = TOPICS.filter((t) => !coverage[t].selected);
  const status = observations.length ? (errors.length || missing.length ? 'partial' : 'ok') : 'unavailable';
  const discovery = { source: SOURCES.events, requests: d.requests.length, broadPagesExhausted: d.exhausted, events: d.events.length, selected: selected.length, refreshed: observations.length, deferred: Math.max(0, unresolved.length - Math.max(0, refreshLimit - selectedMap.size)), coverage, missingTopics: missing, ranking: 'volume_fp × notional_value_dollars; event sum of available binary market values; no missing values inferred', sources: { markets: SOURCES.markets, series: SOURCES.series, orderbook: SOURCES.orderbook } };
  const account = accountGate(process.env, { reads: Boolean(flag('account-reads', false) || flag('execute-demo', false)), execute: Boolean(flag('execute-demo', false)) });
  if (account.reads) { const prior = result.state.account?.orders || []; result.state.account = { ...await reconcile({ env: process.env, base }), orders: prior }; }
  if (account.execute) {
    const candidate = result.state.positions.fade.find((p) => p.entryAt === now && !result.state.account?.orders?.some((o) => o.clientId && o.ticker === p.ticker));
    if (candidate) await submitBounded({ position: candidate, state: result.state, env: process.env, base, persist: (s) => atomicJson(stateFile, s) });
  }
  if (account.reason && observations.length && result.state.account?.status === 'not_requested') result.state.account = { status: account.reason, orders: [] };
  const priorAccount = result.state.account || { status: 'not_requested', orders: [] };
  const reportAccount = account.reason && priorAccount.status !== 'not_requested' ? { ...priorAccount, currentGate: account.reason } : (!observations.length && account.reason ? { status: account.reason, orders: priorAccount.orders || [] } : null);
  const report = makeReport(result.state, { mode: 'live', status, generatedAt: now, errors, discovery, account: reportAccount });
  return { state: result.state, report, stats: result.stats, success: observations.length > 0 };
}

async function main() {
  if (mode === 'fixture') { const { state, report } = fixtureRun(); atomicJson(path.join(out, 'fixture-state.json'), state); atomicJson(path.join(out, 'fixture-report.json'), report); console.log(JSON.stringify({ mode, status: report.status, trades: state.closed.length, alerts: state.alerts.length, resolutions: state.resolutions.length })); return; }
  const state = readState(stateFile);
  const result = await collectLive({ state, pages: Number(flag('pages', 3)), refreshLimit: Number(flag('refresh-limit', 60)) });
  if (result.success) atomicJson(stateFile, result.state); atomicJson(path.join(out, 'report.json'), result.report);
  console.log(JSON.stringify({ mode, status: result.report.status, observations: result.stats.observations, alerts: result.stats.alerts, opened: result.stats.opened, closed: result.stats.closed, errors: result.report.errors.length, topics: result.report.discovery.coverage }));
  if (!result.success) process.exitCode = 2;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(errorText(e)); process.exitCode = 2; });
