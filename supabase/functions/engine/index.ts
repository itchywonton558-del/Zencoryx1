// Zencoryx1 — Kalshi DEMO monitoring + paper-trading engine (Supabase Edge Function, Deno).
// Routes (path after /functions/v1/engine):
//   GET  /status                         health (no secrets)
//   GET  /snapshot                       aggregated site payload from Postgres (public)
//   GET  /market?ticker=                 live Kalshi demo market (proxied)
//   GET  /orderbook?ticker=&depth=       live orderbook (proxied) + best bid/ask summary
//   GET  /candles?ticker=&series=&interval=&hours=  live candlesticks
//   GET  /ticks?ticker=&hours=           stored ticks from Supabase
//   GET  /account                        signed demo portfolio (balance/positions/fills/orders/settlements)
//   GET  /tick?public=1 | ?key=          engine tick (public = throttled by DB lock)
//   GET  /catalog?public=1 | ?key=       catalog sweep (public = throttled)
//   POST /trade?key=                     place demo order (V2 /portfolio/events/orders)
//   POST /cancel?key=                    cancel demo order (V2 DELETE /portfolio/events/orders/{id})
//   GET  /probe?key=&method=&path=       signed proxy probe
//
// Official references:
//   Auth: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
//   Create order V2: https://docs.kalshi.com/api-reference/orders/create-order-v2
//   Cancel order V2: https://docs.kalshi.com/api-reference/orders/cancel-order-v2
//   Markets: https://docs.kalshi.com/api-reference/market/get-markets
//   Orderbook: https://docs.kalshi.com/api-reference/market/get-market-orderbook
//   Candlesticks: https://docs.kalshi.com/api-reference/market/get-market-candlesticks
//   Trades: https://docs.kalshi.com/api-reference/market/get-trades
//   Balance: https://docs.kalshi.com/api-reference/portfolio/get-balance
//   Positions: https://docs.kalshi.com/api-reference/portfolio/get-positions
//   Fills: https://docs.kalshi.com/api-reference/portfolio/get-fills
//   Orders: https://docs.kalshi.com/api-reference/orders/get-orders
//   Settlements: https://docs.kalshi.com/api-reference/portfolio/get-settlements

const DEMO_BASE = (Deno.env.get('KALSHI_BASE_URL') ?? 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/+$/, '');
const KEY_ID = Deno.env.get('KALSHI_KEY_ID') ?? '';
const PEM_RAW = Deno.env.get('KALSHI_PRIVATE_KEY_PEM') ?? Deno.env.get('KALSHI_PRIVATE_KEY') ?? '';
const SB_URL = (Deno.env.get('SUPABASE_URL') ?? 'https://feaxzaenefobyfiuyyur.supabase.co').replace(/\/+$/, '');
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_KEY') ?? '';
const ENGINE_SECRET = Deno.env.get('ENGINE_SECRET') ?? '';
const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-engine-key',
  'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: CORS });

// ---------------------------------------------------------------- helpers
const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};
const round = (n: number | null, d: number): number | null => {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
};
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const iso = (d: Date | number) => new Date(d).toISOString();
const isoNoMs = (d: Date | number) => iso(d).replace(/\.\d{3}Z$/, 'Z');
const dollarsStr = (p: number, d = 4) => Number(p).toFixed(d);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Kalshi signing (Ed25519, WebCrypto)
function pemBody(): string | null {
  if (!PEM_RAW) return null;
  const t = PEM_RAW.replace(/\\n/g, '\n').trim();
  if (!t) return null;
  if (t.includes('BEGIN')) return t;
  const wrapped = t.replace(/\s+/g, '').match(/.{1,64}/g)!.join('\n');
  return `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----\n`;
}
function der(pem: string): Uint8Array {
  const raw = atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
let keyCache: Promise<CryptoKey | null> | null = null;
function signingKey(): Promise<CryptoKey | null> {
  if (!keyCache) {
    keyCache = (async () => {
      const body = pemBody();
      if (!body) return null;
      try { return await crypto.subtle.importKey('pkcs8', der(body), { name: 'Ed25519' }, false, ['sign']); }
      catch { return null; }
    })();
  }
  return keyCache;
}
function b64(buf: ArrayBuffer): string {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
}
async function kalshiHeaders(method: string, fullUrl: string): Promise<Record<string, string>> {
  const key = await signingKey();
  if (!key || !KEY_ID) throw new Error('Kalshi signing key not configured');
  const u = new URL(fullUrl);
  const ts = String(Date.now());
  const sig = await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(ts + method.toUpperCase() + u.pathname));
  return { 'KALSHI-ACCESS-KEY': KEY_ID, 'KALSHI-ACCESS-TIMESTAMP': ts, 'KALSHI-ACCESS-SIGNATURE': b64(sig) };
}

type KRes = { ok: boolean; status: number; json: any; url: string };
async function kalshi(opts: { method?: string; path: string; query?: Record<string, any>; body?: unknown; signed?: boolean }): Promise<KRes> {
  const method = (opts.method || 'GET').toUpperCase();
  let qs = '';
  if (opts.query) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query)) {
      if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
    }
    const s = sp.toString();
    if (s) qs = '?' + s;
  }
  const url = DEMO_BASE + opts.path + qs;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.signed) Object.assign(headers, await kalshiHeaders(method, url));
  let lastErr: any = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, signal: AbortSignal.timeout(12000) });
      const text = await res.text();
      let parsed: any = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { raw: text.slice(0, 1500) }; }
      if (res.status === 429 && attempt < 2) { await sleep(700 * (attempt + 1)); continue; }
      return { ok: res.ok, status: res.status, json: parsed, url: url.replace(/\?.*$/, '') };
    } catch (e) {
      lastErr = e;
      await sleep(300 * (attempt + 1));
    }
  }
  return { ok: false, status: 0, json: { error: String(lastErr?.message ?? lastErr) }, url: url.replace(/\?.*$/, '') };
}

// ---------------------------------------------------------------- Supabase REST
function sbHeaders(extra?: Record<string, string>): Record<string, string> {
  return Object.assign({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' }, extra || {});
}
async function sbReq(method: string, pathAndQuery: string, body?: unknown, prefer?: string): Promise<any> {
  const res = await fetch(`${SB_URL}/rest/v1/${pathAndQuery}`, {
    method, headers: sbHeaders(prefer ? { Prefer: prefer } : undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { raw: text }; }
  if (!res.ok) {
    const err: any = new Error(`Supabase ${method} ${pathAndQuery.split('?')[0]} -> ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return parsed;
}
const sbSelect = async (table: string, q: string): Promise<any[]> => (await sbReq('GET', `${table}?${q}`)) || [];
async function sbSelectAll(table: string, q: string, cap = 20000): Promise<any[]> {
  const out: any[] = [];
  const page = 1000;
  for (let off = 0; off < cap; off += page) {
    const rows = await sbSelect(table, `${q ? q + '&' : ''}limit=${page}&offset=${off}`);
    for (const r of rows) out.push(r);
    if (rows.length < page) break;
  }
  return out;
}
const sbInsert = async (table: string, rows: unknown, onConflict?: string): Promise<any[]> => {
  const q = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
  return (await sbReq('POST', `${table}${q}`, rows, 'resolution=merge-duplicates,return=representation')) || [];
};
const sbInsertLight = async (table: string, rows: unknown): Promise<boolean> => {
  const res = await fetch(`${SB_URL}/rest/v1/${table}`, { method: 'POST', headers: sbHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify(rows) });
  if (!res.ok) throw new Error(`insert ${table} -> ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return true;
};
const sbPatch = async (table: string, q: string, patch: unknown): Promise<any[]> => (await sbReq('PATCH', `${table}?${q}`, patch, 'return=representation')) || [];
const sbDelete = async (table: string, q: string): Promise<any> => (await sbReq('DELETE', `${table}?${q}`, undefined, 'return=minimal'));
async function sbCount(table: string, q: string): Promise<number | null> {
  const res = await fetch(`${SB_URL}/rest/v1/${table}?${q}`, { method: 'GET', headers: sbHeaders({ Prefer: 'count=exact', 'Range-Unit': 'items', Range: '0-0' }) });
  const m = (res.headers.get('content-range') || '').match(/\/(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

// ---------------------------------------------------------------- config
async function getConfigMap(): Promise<Record<string, any>> {
  const rows = await sbSelectAll('engine_config', 'select=key,value&order=key');
  const map: Record<string, any> = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}
const setConfig = async (key: string, value: unknown) => { await sbInsert('engine_config', [{ key, value, updated_at: iso(new Date()) }], 'key'); };
const DEFAULT_MODEL = { alert_threshold: 0.10, roi_min: 0.12, edge_min: 0.04, k_revert: 0.6, k_cont: 0.4, vol_confirm_contracts: 100 };
const modelCfg = (cfg: any) => Object.assign({}, DEFAULT_MODEL, cfg.model || {});

// ---------------------------------------------------------------- topic classification
const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
const GAS_RE = /(gas\s*price|gasoline|aaa\s*gas|gasprices|natural\s+gas|nat\s*gas|pump\s*price)/i;
const GOLF_RE = /(golf|pga|lpga|ryder\s*cup|masters\s*tournament|open\s+championship|\bliv\b|tour\s+championship)/i;
function classifyEvent(ev: any, sets: { golf: Set<string>; gas: Set<string> }): string | null {
  const cat = String(ev.category || '');
  const series = String(ev.series_ticker || ev.event_ticker || '');
  const title = `${ev.title || ''} ${ev.sub_title || ''}`;
  if (/^crypto$/i.test(cat)) return 'crypto';
  if (/^elections?$/i.test(cat)) return 'elections';
  if (/^(culture|entertainment|pop culture)$/i.test(cat)) return 'culture';
  if (/^sports$/i.test(cat)) {
    if (sets.golf.has(series)) return 'golf';
    if (GOLF_RE.test(title) || GOLF_RE.test(series)) return 'golf';
    return null;
  }
  if (/^(economics|commodities)$/i.test(cat)) {
    if (sets.gas.has(series)) return 'gas';
    if (GAS_RE.test(title) || GAS_RE.test(series)) return 'gas';
    return null;
  }
  if (GAS_RE.test(title)) return 'gas';
  return null;
}

// ---------------------------------------------------------------- quote helpers
function quoteOf(m: any) {
  const last = toNum(m.last_price_dollars);
  const prev = toNum(m.previous_price_dollars);
  const yb = toNum(m.yes_bid_dollars);
  const ya = toNum(m.yes_ask_dollars);
  const nb = toNum(m.no_bid_dollars);
  const na = toNum(m.no_ask_dollars);
  const bid = (yb !== null && yb > 0) ? yb : ((na !== null && na > 0 && na < 1) ? round(1 - na, 4) : null);
  const ask = (ya !== null && ya > 0 && ya < 1) ? ya : ((nb !== null && nb > 0) ? round(1 - nb, 4) : null);
  let price: number | null = null, basis = 'none';
  if (last !== null && last > 0 && last < 1) { price = last; basis = 'last_trade'; }
  else if (bid !== null && ask !== null) { price = round((bid + ask) / 2, 4); basis = 'quote_mid'; }
  else if (prev !== null && prev > 0 && prev < 1) { price = prev; basis = 'previous_price'; }
  else if (bid !== null) { price = bid; basis = 'yes_bid'; }
  else if (ask !== null) { price = ask; basis = 'yes_ask'; }
  const mid = (bid !== null && ask !== null) ? round((bid + ask) / 2, 4) : price;
  return {
    price, basis, bid, ask, mid,
    yes_bid: yb, yes_ask: ya, no_bid: nb, no_ask: na,
    yes_bid_size: toNum(m.yes_bid_size_fp), yes_ask_size: toNum(m.yes_ask_size_fp),
    last, previous: prev,
    volume: toNum(m.volume_fp), volume_24h: toNum(m.volume_24h_fp), open_interest: toNum(m.open_interest_fp),
  };
}
function entryFor(q: any, side: string, fallbackPrice: number): { price: number; basis: string } {
  if (side === 'yes') {
    if (q.ask !== null && q.ask > 0 && q.ask < 1) return { price: q.ask, basis: 'ask' };
    return { price: fallbackPrice, basis: 'mid' };
  }
  if (q.bid !== null && q.bid > 0 && q.bid < 1) return { price: round(1 - q.bid, 4)!, basis: 'ask_no' };
  return { price: round(1 - fallbackPrice, 4)!, basis: 'mid_no' };
}
function exitFor(q: any, side: string, fallbackPrice: number): number {
  if (side === 'yes') {
    if (q.bid !== null && q.bid > 0 && q.bid < 1) return q.bid;
    return fallbackPrice;
  }
  if (q.ask !== null && q.ask > 0 && q.ask < 1) return round(1 - q.ask, 4)!;
  return round(1 - fallbackPrice, 4)!;
}

// ---------------------------------------------------------------- catalysts
const TOPIC_CATALYSTS: Record<string, { name: string; url: string }[]> = {
  gas: [{ name: 'EIA — Gasoline & petroleum data', url: 'https://www.eia.gov/petroleum/' }, { name: 'AAA Gas Prices', url: 'https://gasprices.aaa.com/' }],
  elections: [{ name: 'FEC — Election information', url: 'https://www.fec.gov/introduction/campaign-finance/election-and-voting-information/' }, { name: 'USA.gov — Voting', url: 'https://www.usa.gov/voting' }],
  culture: [{ name: 'Box Office Mojo', url: 'https://www.boxofficemojo.com/' }, { name: 'Billboard Charts', url: 'https://www.billboard.com/charts/' }],
  crypto: [{ name: 'CF Benchmarks (Kalshi settlement index source)', url: 'https://www.cfbenchmarks.com/' }, { name: 'CoinGecko', url: 'https://www.coingecko.com/' }],
  golf: [{ name: 'PGA Tour Leaderboard', url: 'https://www.pgatour.com/leaderboard' }, { name: 'USGA', url: 'https://www.usga.org/' }],
};
function catalystUrls(topic: string, event: any): { name: string; url: string }[] {
  const out: { name: string; url: string }[] = [];
  if (event && Array.isArray(event.settlement_sources)) {
    for (const s of event.settlement_sources) {
      if (s && s.url && /^https?:\/\//.test(s.url)) out.push({ name: s.name || 'Settlement source', url: s.url });
    }
  }
  for (const c of (TOPIC_CATALYSTS[topic] || [])) out.push(c);
  const seen = new Set<string>();
  return out.filter((c) => { if (seen.has(c.url)) return false; seen.add(c.url); return true; }).slice(0, 12);
}

// ---------------------------------------------------------------- locks
async function acquireLockKey(lockKey: string, cfg: any, name: string, seconds: number): Promise<boolean> {
  const lock = cfg[lockKey] || { until: '1970-01-01T00:00:00Z' };
  const now = Date.now();
  if (lock.until && Date.parse(lock.until) > now) return false;
  const until = iso(now + seconds * 1000);
  await setConfig(lockKey, { until, by: name, at: iso(now) });
  return true;
}
const releaseLockKey = async (lockKey: string) => { await setConfig(lockKey, { until: '1970-01-01T00:00:00Z', by: null }).catch(() => null); };

// ---------------------------------------------------------------- catalog sweep (series-first)
async function fetchSeriesList(topic: string, query: Record<string, string>): Promise<any[]> {
  const r = await kalshi({ path: '/series', query: Object.assign({ include_volume: 'true' }, query) });
  if (!r.ok || !r.json || !Array.isArray(r.json.series)) return [];
  const out: any[] = [];
  for (const sr of r.json.series) {
    if (!sr || !sr.ticker) continue;
    if (topic === 'gas') {
      const t = `${sr.ticker} ${sr.title || ''} ${(sr.tags || []).join(' ')}`;
      if (!GAS_RE.test(t)) continue;
    }
    out.push({ ticker: sr.ticker, title: sr.title || sr.ticker, topic, volume: toNum(sr.volume_fp) || 0, category: sr.category || null });
  }
  out.sort((a, b) => b.volume - a.volume);
  return out;
}

async function catalog(lockSeconds: number, force: boolean): Promise<any> {
  const t0 = Date.now();
  const cfg = await getConfigMap();
  const st0 = (cfg.engine_state || {}).cat2 || {};
  if (!force && st0.phase === 'done' && st0.next_due_at && Date.parse(st0.next_due_at) > Date.now()) {
    return { ok: true, skipped: 'not_due', next_due_at: st0.next_due_at, duration_ms: Date.now() - t0 };
  }
  if (!(await acquireLockKey('catalog_lock', cfg, 'catalog', lockSeconds))) return { ok: true, skipped: 'locked', duration_ms: Date.now() - t0 };
  try { return await catalogV2(t0, cfg, force); }
  finally { await releaseLockKey('catalog_lock'); }
}

async function catalogV2(t0: number, cfg: any, force: boolean): Promise<any> {
  const state = Object.assign({}, cfg.engine_state || {});
  const tracking = Object.assign({ max_events_per_topic: { gas: 12, elections: 18, culture: 15, crypto: 18, golf: 10 }, max_markets_per_event: 5, series_per_topic: { gas: 14, elections: 16, culture: 14, crypto: 16, golf: 10 } }, cfg.tracking || {});
  const summary: any = { phase: null, notes: [], series_total: 0, series_scanned: 0, events_upserted: 0, markets_upserted: 0, tracked_events: 0, tracked_markets: 0 };
  let st = state.cat2 || { phase: 'init', init_pending: ['gas', 'elections', 'culture', 'crypto', 'golf'], series_by_topic: {} };

  // A finished cycle restarts on the next due call (catalog() already handled the not-due guard).
  if (!st.phase || st.phase === 'done' || st.phase === 'idle') {
    st = { phase: 'init', init_pending: ['gas', 'elections', 'culture', 'crypto', 'golf'], series_by_topic: {}, restart_of: st.last_complete_at || null };
  }

  if (force && st.phase !== 'scan') {
    // restart a completed/idle sweep (keeps scan progress if mid-scan)
    if (st.phase === 'done' || st.phase === 'select' || !st.phase) {
      st = { phase: 'init', init_pending: ['gas', 'elections', 'culture', 'crypto', 'golf'], series_by_topic: {} };
    }
  }

  if (st.phase === 'init') {
    summary.phase = 'init';
    const pending: string[] = st.init_pending || [];
    const byTopic: Record<string, any[]> = st.series_by_topic || {};
    if (!pending.length) {
      const series: any[] = [];
      for (const t of TOPICS) {
        const max = Number((tracking.series_per_topic || {})[t] || 12);
        const list = (byTopic[t] || []).sort((a, b) => b.volume - a.volume).slice(0, max);
        for (const x of list) series.push(x);
      }
      st = { phase: 'scan', series, idx: 0, started_at: iso(new Date()), refreshed_at: iso(new Date()) };
      summary.series_total = series.length;
    } else {
      const topic = pending[0];
      const specs: Record<string, { query: Record<string, string> }[]> = {
        gas: [{ query: { tags: 'Oil and energy' } }],
        elections: [{ query: { category: 'Elections' } }],
        culture: [{ query: { category: 'Culture' } }, { query: { category: 'Entertainment' } }],
        crypto: [{ query: { category: 'Crypto' } }],
        golf: [{ query: { tags: 'Golf' } }],
      };
      const found: any[] = [];
      const seen = new Set<string>();
      for (const sp of (specs[topic] || [])) {
        const list = await fetchSeriesList(topic, sp.query);
        for (const x of list) if (!seen.has(x.ticker)) { found.push(x); seen.add(x.ticker); }
      }
      byTopic[topic] = found.sort((a, b) => b.volume - a.volume);
      st.init_pending = pending.slice(1);
      st.series_by_topic = byTopic;
      summary.notes.push(`init ${topic}: ${found.length} series found (top: ${(byTopic[topic][0] && byTopic[topic][0].ticker) || 'none'})`);
      if (!st.init_pending.length) {
        const series: any[] = [];
        for (const t of TOPICS) {
          const max = Number((tracking.series_per_topic || {})[t] || 12);
          for (const x of (byTopic[t] || []).slice(0, max)) series.push(x);
        }
        st = { phase: 'scan', series, idx: 0, started_at: iso(new Date()), refreshed_at: iso(new Date()) };
        summary.series_total = series.length;
      }
    }
    state.cat2 = st;
    await setConfig('engine_state', state);
  }

  if (st.phase === 'scan') {
    summary.phase = 'scan';
    const series: any[] = st.series || [];
    let idx = Number(st.idx || 0);
    const nowIso = iso(new Date());
    while (idx < series.length && (Date.now() - t0) < 30000) {
      const batch = series.slice(idx, idx + 3);
      const results = await Promise.all(batch.map(async (sr: any) => {
        const [mk, ev] = await Promise.all([
          kalshi({ path: '/markets', query: { series_ticker: sr.ticker, status: 'open', limit: 1000 } }),
          kalshi({ path: '/events', query: { series_ticker: sr.ticker, status: 'open', limit: 200 } }),
        ]);
        return { sr, mk, ev };
      }));
      const evRows: any[] = [];
      const mkRows: any[] = [];
      const rankRows: any[] = [];
      for (const { sr, mk, ev } of results) {
        if (!mk.ok) { summary.notes.push(`markets ${sr.ticker} -> ${mk.status}`); continue; }
        const evTitles = new Map<string, any>();
        if (ev.ok && ev.json && Array.isArray(ev.json.events)) {
          for (const e of ev.json.events) evTitles.set(e.event_ticker, e);
          for (const e of ev.json.events) {
            const sources = Array.isArray(e.settlement_sources) ? e.settlement_sources.slice(0, 12) : [];
            evRows.push({
              event_ticker: e.event_ticker, series_ticker: e.series_ticker || sr.ticker, topic: sr.topic,
              title: e.title || e.event_ticker, sub_title: e.sub_title || null, category: e.category || sr.category || null,
              mutually_exclusive: e.mutually_exclusive === true, settlement_sources: sources,
              exchange_index: e.exchange_index === undefined ? null : e.exchange_index,
              source_url: `${DEMO_BASE}/events/${encodeURIComponent(e.event_ticker)}`,
              updated_at: nowIso,
            });
          }
        }
        const byEvent = new Map<string, any[]>();
        for (const m of (mk.json && mk.json.markets ? mk.json.markets : [])) {
          const arr = byEvent.get(m.event_ticker) || [];
          arr.push(m);
          byEvent.set(m.event_ticker, arr);
        }
        for (const [et, ms] of byEvent) {
          if (!evTitles.has(et)) {
            const anyM = ms[0];
            evRows.push({
              event_ticker: et, series_ticker: sr.ticker, topic: sr.topic,
              title: (anyM && anyM.title) || et, sub_title: null, category: sr.category || null,
              mutually_exclusive: false, settlement_sources: [], exchange_index: anyM && anyM.exchange_index !== undefined ? anyM.exchange_index : null,
              source_url: `${DEMO_BASE}/events/${encodeURIComponent(et)}`, updated_at: nowIso,
            });
          }
          let est = 0, contracts = 0, oiTot = 0, mkCount = 0;
          const scored = ms.map((m: any) => { const q = quoteOf(m); const sc = (q.volume || 0) + 3 * (q.open_interest || 0); return { m, q, sc }; });
          scored.sort((a: any, b: any) => b.sc - a.sc);
          for (const { m, q } of scored) {
            const p = q.price !== null ? q.price : 0.5;
            est += (q.volume || 0) * p; contracts += q.volume || 0; oiTot += q.open_interest || 0; mkCount++;
          }
          rankRows.push({ event_ticker: et, topic: sr.topic, est_usd: Math.round(est), contracts: Math.round(contracts), open_interest: Math.round(oiTot), markets: mkCount, updated_at: nowIso });
          for (const { m, q } of scored.slice(0, 8)) {
            mkRows.push({
              ticker: m.ticker, event_ticker: m.event_ticker, series_ticker: sr.ticker, topic: sr.topic,
              title: m.title || sr.title || m.ticker, yes_sub_title: m.yes_sub_title || null,
              status: m.status || null, result: m.result || '',
              open_time: m.open_time || null, close_time: m.close_time || null, expected_expiration_time: m.expected_expiration_time || null,
              last_price: q.last, previous_price: q.previous, mark: q.mid, price_basis: q.basis,
              yes_bid: q.yes_bid, yes_ask: q.yes_ask, no_bid: q.no_bid, no_ask: q.no_ask,
              yes_bid_size: q.yes_bid_size, yes_ask_size: q.yes_ask_size,
              volume: q.volume, volume_24h: q.volume_24h, open_interest: q.open_interest,
              exchange_index: m.exchange_index === undefined ? null : m.exchange_index,
              price_ranges: m.price_ranges || null, rules_primary: m.rules_primary || null, rules_secondary: m.rules_secondary || null,
              source_url: `${DEMO_BASE}/markets/${encodeURIComponent(m.ticker)}`,
              snapshot_ts: nowIso, updated_at: nowIso,
            });
          }
        }
      }
      for (let i = 0; i < evRows.length; i += 80) await sbInsert('tracked_event', evRows.slice(i, i + 80), 'event_ticker').catch(() => null);
      for (let i = 0; i < rankRows.length; i += 80) await sbInsert('event_rank', rankRows.slice(i, i + 80), 'event_ticker').catch(() => null);
      for (let i = 0; i < mkRows.length; i += 60) await sbInsert('tracked_market', mkRows.slice(i, i + 60), 'ticker').catch(() => null);
      summary.events_upserted += evRows.length;
      summary.markets_upserted += mkRows.length;
      idx += batch.length;
      await setConfig('engine_state', Object.assign({}, state, { cat2: Object.assign({}, st, { idx, series }) }));
    }
    st.idx = idx;
    if (idx >= series.length) st.phase = 'select';
    state.cat2 = st;
    await setConfig('engine_state', state);
    summary.series_scanned = idx;
  }

  if (st.phase === 'select') {
    summary.phase = 'select';
    const ranks = await sbSelectAll('event_rank', 'select=event_ticker,topic,est_usd,open_interest,contracts&order=est_usd.desc', 20000);
    const byTopic: Record<string, any[]> = {};
    for (const t of TOPICS) byTopic[t] = [];
    for (const r of ranks) if (byTopic[r.topic]) byTopic[r.topic].push(r);
    const chosenEvents: string[] = [];
    for (const t of TOPICS) {
      const max = Number((tracking.max_events_per_topic || {})[t] || 15);
      byTopic[t].sort((a, b) => (Number(b.est_usd) || 0) - (Number(a.est_usd) || 0));
      for (const r of byTopic[t].slice(0, max)) chosenEvents.push(r.event_ticker);
    }
    const nowIso = iso(new Date());
    await sbPatch('tracked_event', 'tracked=is.true', { tracked: false, updated_at: nowIso }).catch(() => null);
    for (let i = 0; i < chosenEvents.length; i += 80) {
      await sbPatch('tracked_event', `event_ticker=in.(${chosenEvents.slice(i, i + 80).map(encodeURIComponent).join(',')})`, { tracked: true, updated_at: nowIso }).catch(() => null);
    }
    await sbPatch('tracked_market', 'is_tracked=is.true', { is_tracked: false, updated_at: nowIso }).catch(() => null);
    const maxMk = Number(tracking.max_markets_per_event || 5);
    let trackedMarkets = 0;
    for (let i = 0; i < chosenEvents.length; i += 10) {
      const batch = chosenEvents.slice(i, i + 10);
      const res = await sbSelect('tracked_market', `select=ticker,event_ticker,volume,open_interest,volume_24h&event_ticker=in.(${batch.map(encodeURIComponent).join(',')})&order=volume.desc&limit=1000`).catch(() => []);
      const perEvent: Record<string, any[]> = {};
      for (const r of res) { (perEvent[r.event_ticker] = perEvent[r.event_ticker] || []).push(r); }
      for (const et of batch) {
        const list = (perEvent[et] || []).sort((a, b) => ((Number(b.volume) || 0) + 3 * (Number(b.open_interest) || 0)) - ((Number(a.volume) || 0) + 3 * (Number(a.open_interest) || 0))).slice(0, maxMk);
        if (!list.length) continue;
        await sbPatch('tracked_market', `ticker=in.(${list.map((m: any) => encodeURIComponent(m.ticker)).join(',')})`, { is_tracked: true, updated_at: nowIso }).catch(() => null);
        trackedMarkets += list.length;
      }
    }
    summary.tracked_events = chosenEvents.length;
    summary.tracked_markets = trackedMarkets;
    const prevCat = state.cat2 || {};
    st = Object.assign({}, prevCat, { phase: 'done', idx: 0, series: prevCat.series || [], next_due_at: iso(Date.now() + 15 * 60 * 1000), last_complete_at: nowIso });
    state.cat2 = st;
    await setConfig('engine_state', state);
  }
  summary.duration_ms = Date.now() - t0;
  summary.cat2 = { phase: st.phase, idx: st.idx || 0, total: (st.series || []).length, next_due_at: st.next_due_at || null };
  return summary;
}

// ---------------------------------------------------------------- engine tick
async function tick(lockSeconds: number): Promise<any> {
  const t0 = Date.now();
  const cfg = await getConfigMap();
  if (!(await acquireLockKey('engine_lock', cfg, 'tick', lockSeconds))) return { ok: true, skipped: 'locked', duration_ms: Date.now() - t0 };
  const summary: any = { action: 'tick', markets_seen: 0, ticks_written: 0, alerts_new: 0, high_roi_new: 0, sim_trades_opened: 0, sim_trades_closed: 0, demo_orders_placed: 0, demo_order_errors: 0, resolutions_new: 0, balance_cents: null, sim_equity: null, sim_open: null, notes: [] };
  try {
    const model = modelCfg(cfg);
    const simRules = Object.assign({ contracts: 10, take_profit: 0.08, stop_loss: 0.06, max_hold_hours: 48, max_open_total: 40, max_open_per_market: 2 }, cfg.sim_rules || {});
    const realCfg = Object.assign({ enabled: false, max_per_day: 3, contracts: 10, min_roi: 0.25, min_edge: 0.05, max_spread: 0.06, min_price: 0.05, max_price: 0.90 }, cfg.real_trading || {});
    const bank = Object.assign({ start: 10000, cash: 10000 }, cfg.sim_bankroll || {});

    const tracked = await sbSelectAll('tracked_market', 'select=*&is_tracked=is.true&order=ticker', 2000);
    const openSim = await sbSelectAll('sim_trade', 'select=*&status=eq.open&order=id', 500);
    const tickers = new Set<string>(tracked.map((m) => m.ticker));
    for (const t of openSim) tickers.add(t.ticker);
    const allTickers = Array.from(tickers);
    const liveMap = new Map<string, any>();
    for (let i = 0; i < allTickers.length; i += 100) {
      const batch = allTickers.slice(i, i + 100);
      const r = await kalshi({ path: '/markets', query: { tickers: batch.join(','), limit: 1000 } });
      if (r.ok && r.json && Array.isArray(r.json.markets)) for (const m of r.json.markets) liveMap.set(m.ticker, m);
      else summary.notes.push(`markets batch ${i / 100} failed ${r.status}`);
    }
    summary.markets_seen = liveMap.size;

    const evRows = await sbSelectAll('tracked_event', 'select=event_ticker,title,topic,settlement_sources&tracked=is.true', 2000);
    const evMap = new Map<string, any>(evRows.map((e) => [e.event_ticker, e]));

    const now = new Date();
    const nowIso = iso(now);
    const tickRows: any[] = [];
    const marketPatches: any[] = [];
    const alertsNew: any[] = [];
    const resolutionsNew: any[] = [];
    const simClose: any[] = [];
    let simTradesOpened = 0;

    for (const tm of tracked) {
      const m = liveMap.get(tm.ticker);
      if (!m) continue;
      const q = quoteOf(m);
      const price = q.price;
      if (price === null) continue;
      const status = m.status || tm.status || null;
      const result = String(m.result || '').toLowerCase();
      if ((result === 'yes' || result === 'no' || result === 'scalar') && !tm.result) {
        resolutionsNew.push({
          ticker: tm.ticker, event_ticker: tm.event_ticker, topic: tm.topic, title: tm.title, result, status,
          resolved_ts: m.settlement_ts || m.updated_time || nowIso,
          source_url: `${DEMO_BASE}/markets/${encodeURIComponent(tm.ticker)}`,
          raw: { status, result, updated_time: m.updated_time || null, settlement_ts: m.settlement_ts || null, settlement_value_dollars: m.settlement_value_dollars || null },
          recorded_at: nowIso,
        });
      }
      let basis = toNum(tm.basis_price);
      let basisVol = toNum(tm.basis_volume);
      const vol = q.volume || 0;
      if (basis === null) { basis = price; basisVol = vol; }
      const delta = round(price - basis, 4)!;
      if (Math.abs(delta) >= model.alert_threshold - 1e-9 && result === '') {
        const confirmed = (vol - (basisVol || 0)) >= model.vol_confirm_contracts;
        let modelProb = confirmed ? price + model.k_cont * (price - basis) : price + model.k_revert * (basis - price);
        modelProb = round(clamp(modelProb, 0.02, 0.98), 4)!;
        const side = modelProb >= price ? 'yes' : 'no';
        const sidePrice = side === 'yes' ? price : round(1 - price, 4)!;
        const edge = round(Math.abs(modelProb - price), 4)!;
        const roi = sidePrice > 0 ? round(edge / sidePrice, 4) : null;
        const highRoi = edge >= model.edge_min - 1e-9 && roi !== null && roi >= model.roi_min - 1e-9;
        const ev = evMap.get(tm.event_ticker);
        alertsNew.push({
          ticker: tm.ticker, event_ticker: tm.event_ticker, topic: tm.topic, title: tm.title, event_title: ev ? ev.title : null,
          ts: nowIso, from_price: basis, to_price: price, delta, direction: delta > 0 ? 'up' : 'down',
          basis: confirmed ? 'volume_confirmed' : 'quiet_move',
          model_prob: modelProb, model_side: side, edge, roi, high_roi: highRoi,
          catalyst_urls: catalystUrls(tm.topic, ev),
          source_url: `${DEMO_BASE}/markets/${encodeURIComponent(tm.ticker)}`,
        });
        basis = price; basisVol = vol;
      }

      marketPatches.push({
        ticker: tm.ticker, status, result,
        last_price: q.last, previous_price: q.previous, mark: q.mid, price_basis: q.basis,
        yes_bid: q.yes_bid, yes_ask: q.yes_ask, no_bid: q.no_bid, no_ask: q.no_ask,
        yes_bid_size: q.yes_bid_size, yes_ask_size: q.yes_ask_size,
        volume: q.volume, volume_24h: q.volume_24h, open_interest: q.open_interest,
        price_ranges: m.price_ranges || tm.price_ranges || null,
        rules_primary: m.rules_primary || tm.rules_primary || null,
        rules_secondary: m.rules_secondary || tm.rules_secondary || null,
        title: m.title || tm.title, yes_sub_title: m.yes_sub_title || tm.yes_sub_title || null,
        basis_price: basis, basis_ts: nowIso, basis_volume: basisVol,
        snapshot_ts: nowIso, updated_at: nowIso,
        is_tracked: result === '' && status !== 'settled',
      });

      const changed = tm.last_price !== q.last || tm.yes_bid !== q.yes_bid || tm.yes_ask !== q.yes_ask || tm.volume !== q.volume;
      const stale = !tm.snapshot_ts || (now.getTime() - Date.parse(tm.snapshot_ts)) > 5 * 60 * 1000;
      if (changed || stale) {
        tickRows.push({
          ticker: tm.ticker, event_ticker: tm.event_ticker, topic: tm.topic, ts: nowIso,
          last_price: q.last, mark: q.mid, yes_bid: q.yes_bid, yes_ask: q.yes_ask, no_bid: q.no_bid, no_ask: q.no_ask,
          yes_bid_size: q.yes_bid_size, yes_ask_size: q.yes_ask_size,
          volume: q.volume, volume_24h: q.volume_24h, open_interest: q.open_interest,
          status, result, src: 'tick',
        });
      }
    }

    let alertRows: any[] = [];
    if (alertsNew.length) alertRows = await sbInsert('alert', alertsNew);
    summary.alerts_new = alertRows.length;
    summary.high_roi_new = alertRows.filter((a) => a.high_roi).length;

    const openCounts = new Map<string, number>();
    for (const t of openSim) openCounts.set(t.ticker, (openCounts.get(t.ticker) || 0) + 1);
    let openTotal = openSim.length;

    const strategiesFor = (a: any) => {
      const out: { strategy: string; trade_type: string; side: string }[] = [];
      if (a.basis === 'quiet_move') out.push({ strategy: 'fade_quiet', trade_type: 'mean_reversion', side: a.delta > 0 ? 'no' : 'yes' });
      if (a.basis === 'volume_confirmed') out.push({ strategy: 'follow_confirmed', trade_type: 'momentum', side: a.model_side });
      if (a.high_roi) out.push({ strategy: 'value_edge_roi', trade_type: 'value_edge', side: a.model_side });
      out.push({ strategy: 'baseline_follow_all', trade_type: 'momentum_all', side: a.delta > 0 ? 'yes' : 'no' });
      return out;
    };

    for (const a of alertRows) {
      const m = liveMap.get(a.ticker);
      if (!m) continue;
      const q = quoteOf(m);
      for (const s of strategiesFor(a)) {
        if (openTotal >= simRules.max_open_total) break;
        if ((openCounts.get(a.ticker) || 0) >= simRules.max_open_per_market) break;
        const entry = entryFor(q, s.side, q.price);
        if (!(entry.price > 0 && entry.price < 1)) continue;
        const contracts = Number(simRules.contracts);
        const cost = round(contracts * entry.price, 4)!;
        if (bank.cash < cost) break;
        bank.cash = round(bank.cash - cost, 4)!;
        const row = {
          strategy: s.strategy, trade_type: s.trade_type, ticker: a.ticker, event_ticker: a.event_ticker, topic: a.topic,
          title: a.title, side: s.side, contracts, entry_price: entry.price, entry_ts: nowIso, entry_basis: entry.basis,
          status: 'open', cost, model_prob: a.model_prob, edge: a.edge, roi: a.roi, trigger_alert_id: a.id,
          note: `${a.basis}; swing ${a.delta > 0 ? '+' : ''}${a.delta} from ${a.from_price} to ${a.to_price}`,
          source_url: a.source_url,
        };
        try {
          await sbInsert('sim_trade', [row]);
          simTradesOpened++;
          openTotal++;
          openCounts.set(a.ticker, (openCounts.get(a.ticker) || 0) + 1);
        } catch (e) { summary.notes.push(`sim insert failed: ${String((e as Error).message).slice(0, 120)}`); }
      }
    }
    summary.sim_trades_opened = simTradesOpened;

    let closedCount = 0;
    for (const t of openSim) {
      const m = liveMap.get(t.ticker);
      if (!m) continue;
      const q = quoteOf(m);
      const price = q.price;
      if (price === null) continue;
      const result = String(m.result || '').toLowerCase();
      const entry = Number(t.entry_price);
      const contracts = Number(t.contracts);
      const ageH = (now.getTime() - Date.parse(t.entry_ts)) / 3600000;
      let exitPrice: number | null = null, exitReason: string | null = null, newStatus: string | null = null;
      if (result === 'yes' || result === 'no') {
        exitPrice = (t.side === result) ? 1 : 0; exitReason = `settled_${result}`; newStatus = 'settled';
      } else {
        const bid = exitFor(q, t.side, price);
        if (bid - entry >= simRules.take_profit - 1e-9) { exitPrice = bid; exitReason = 'take_profit'; newStatus = 'closed'; }
        else if (entry - bid >= simRules.stop_loss - 1e-9) { exitPrice = bid; exitReason = 'stop_loss'; newStatus = 'closed'; }
        else if (ageH >= simRules.max_hold_hours) { exitPrice = bid; exitReason = 'max_hold_timeout'; newStatus = 'closed'; }
      }
      if (newStatus && exitPrice !== null) {
        const pnl = round(contracts * (exitPrice - entry), 4);
        simClose.push({ id: t.id, exit_price: exitPrice, exit_ts: nowIso, status: newStatus, exit_reason: exitReason, pnl });
        bank.cash = round(bank.cash + contracts * exitPrice, 4)!;
        closedCount++;
      }
    }
    for (const c of simClose) {
      await sbPatch('sim_trade', `id=eq.${c.id}`, { exit_price: c.exit_price, exit_ts: c.exit_ts, status: c.status, exit_reason: c.exit_reason, pnl: c.pnl });
    }
    summary.sim_trades_closed = closedCount;

    const stillOpen = openSim.filter((t) => !simClose.find((c: any) => c.id === t.id));
    let openMark = 0;
    for (const t of stillOpen) {
      const m = liveMap.get(t.ticker);
      if (!m) continue;
      const q = quoteOf(m);
      if (q.price === null) continue;
      openMark += Number(t.contracts) * exitFor(q, t.side, q.price);
    }
    const equity = round(bank.cash + openMark, 2);
    summary.sim_equity = equity;
    summary.sim_open = stillOpen.length;
    await setConfig('sim_bankroll', { start: bank.start, cash: round(bank.cash, 4), equity, updated_at: nowIso });

    // signed demo account
    const bal = await kalshi({ path: '/portfolio/balance', signed: true });
    if (bal.ok && bal.json) summary.balance_cents = bal.json.balance;
    else summary.notes.push(`balance failed: ${bal.status}`);

    // gated real demo orders on high-ROI alerts
    if (realCfg.enabled && alertRows.length) {
      const dayStart = new Date(now); dayStart.setUTCHours(0, 0, 0, 0);
      const todayOrders = await sbCount('demo_order', `created_at=gte.${isoNoMs(dayStart)}&kalshi_order_id=not.is.null`);
      let placed = todayOrders || 0;
      for (const a of alertRows) {
        if (!a.high_roi) continue;
        if (placed >= realCfg.max_per_day) break;
        if (!(a.edge >= realCfg.min_edge && a.roi >= realCfg.min_roi)) continue;
        const m = liveMap.get(a.ticker);
        if (!m) continue;
        const q = quoteOf(m);
        if (q.price === null) continue;
        if (q.price < realCfg.min_price || q.price > realCfg.max_price) continue;
        if (q.bid === null || q.ask === null || (q.ask - q.bid) > realCfg.max_spread + 1e-9) continue;
        if (m.status && m.status !== 'active') continue;
        const side = a.model_side;
        const orderSide = side === 'yes' ? 'bid' : 'ask';
        const limitPrice = side === 'yes' ? q.ask : q.bid;
        if (!(limitPrice > 0 && limitPrice < 1)) continue;
        const contracts = Number(realCfg.contracts);
        const clientId = `zc-${a.id}-${Date.now().toString(36)}`.slice(0, 60);
        const mShard = m.exchange_index === undefined ? null : Number(m.exchange_index);
        const fund = await ensureShardBalance(mShard as any, Math.ceil(contracts * limitPrice * 100) + 20, true).catch((e) => ({ ok: false, transferred: null, note: String((e as Error).message).slice(0, 120) } as any));
        if (fund.note) summary.notes.push(`shard ${mShard}: ${fund.note}`);
        const res = await kalshi({
          method: 'POST', path: '/portfolio/events/orders', signed: true,
          body: { ticker: a.ticker, side: orderSide, count: contracts.toFixed(2), price: dollarsStr(limitPrice, 4), time_in_force: 'immediate_or_cancel', self_trade_prevention_type: 'taker_at_cross', client_order_id: clientId, ...(mShard !== null ? { exchange_index: mShard } : {}) },
        });
        const j = res.json || {};
        const fill = toNum(j.fill_count) || 0;
        const status = res.ok ? (fill >= contracts ? 'filled' : fill > 0 ? 'partial' : 'unfilled') : 'error';
        await sbInsert('demo_order', [{
          kalshi_order_id: j.order_id || null, client_order_id: clientId,
          strategy: 'value_edge_roi', trade_type: 'demo_real_order', ticker: a.ticker, event_ticker: a.event_ticker, topic: a.topic,
          title: a.title, side, book_side: orderSide, contracts, limit_price: limitPrice, time_in_force: 'immediate_or_cancel',
          fill_count: fill, remaining_count: toNum(j.remaining_count), avg_fill_price: toNum(j.average_fill_price), avg_fee: toNum(j.average_fee_paid),
          status, http_status: res.status, raw_response: j, trigger_alert_id: a.id,
          note: res.ok ? null : `HTTP ${res.status}: ${(j.error && (j.error.code || j.error.message)) || j.message || ''}`.slice(0, 300),
          created_at: nowIso,
        }]);
        if (res.ok) { summary.demo_orders_placed++; if (fill > 0) placed++; } else summary.demo_order_errors++;
      }
    }

    try {
      const [pos, fills, orders, setts] = await Promise.all([
        kalshi({ path: '/portfolio/positions', signed: true, query: { limit: 200 } }),
        kalshi({ path: '/portfolio/fills', signed: true, query: { limit: 100 } }),
        kalshi({ path: '/portfolio/orders', signed: true, query: { limit: 100 } }),
        kalshi({ path: '/portfolio/settlements', signed: true, query: { limit: 100 } }),
      ]);
      await setConfig('demo_snapshot', {
        ts: nowIso,
        balance: bal.ok ? bal.json : null, balance_status: bal.status,
        positions: pos.ok ? pos.json : { error_status: pos.status, body: pos.json },
        fills: fills.ok ? fills.json : { error_status: fills.status, body: fills.json },
        orders: orders.ok ? orders.json : { error_status: orders.status, body: orders.json },
        settlements: setts.ok ? setts.json : { error_status: setts.status, body: setts.json },
      });
    } catch (e) { summary.notes.push(`demo snapshot failed: ${String((e as Error).message).slice(0, 140)}`); }

    for (let i = 0; i < tickRows.length; i += 500) await sbInsertLight('price_tick', tickRows.slice(i, i + 500)).catch((e) => summary.notes.push(String((e as Error).message).slice(0, 120)));
    summary.ticks_written = tickRows.length;
    for (let i = 0; i < marketPatches.length; i += 12) {
      await Promise.all(marketPatches.slice(i, i + 12).map((p) => sbPatch('tracked_market', `ticker=eq.${encodeURIComponent(p.ticker)}`, p).catch(() => null)));
    }
    if (resolutionsNew.length) {
      await sbInsert('resolution', resolutionsNew, 'ticker').catch(() => null);
      summary.resolutions_new = resolutionsNew.length;
      for (const r of resolutionsNew) await sbPatch('tracked_market', `ticker=eq.${encodeURIComponent(r.ticker)}`, { is_tracked: false }).catch(() => null);
    }

    if (Math.random() < 0.05) {
      const cutoff = iso(Date.now() - 7 * 24 * 3600 * 1000);
      await sbDelete('price_tick', `ts=lt.${cutoff}`).catch(() => null);
    }

    summary.duration_ms = Date.now() - t0;
    await sbInsert('engine_run', [{
      ts: nowIso, ok: true, action: 'tick', duration_ms: summary.duration_ms,
      markets_seen: summary.markets_seen, ticks_written: summary.ticks_written,
      alerts_new: summary.alerts_new, high_roi_new: summary.high_roi_new,
      sim_trades_opened: summary.sim_trades_opened, sim_trades_closed: summary.sim_trades_closed,
      demo_orders_placed: summary.demo_orders_placed, demo_order_errors: summary.demo_order_errors,
      resolutions_new: summary.resolutions_new, balance_cents: summary.balance_cents,
      sim_equity: summary.sim_equity, sim_open: summary.sim_open,
      note: summary.notes.join(' | ').slice(0, 500) || null,
    }]);
    return Object.assign({ ok: true }, summary);
  } catch (e) {
    const msg = String((e && (e as Error).stack) || e).slice(0, 800);
    await sbInsert('engine_run', [{ ts: iso(new Date()), ok: false, action: 'tick', duration_ms: Date.now() - t0, error: msg.slice(0, 600) }]).catch(() => null);
    return { ok: false, error: msg, duration_ms: Date.now() - t0 };
  } finally {
    await releaseLockKey('engine_lock');
  }
}

// ---------------------------------------------------------------- exchange-shard funding
/** Kalshi shards: 0 default, 1 combos, 2 Crypto+Commodities, 3 Sports(Tennis/Baseball/Basketball).
 *  Official: https://docs.kalshi.com/getting_started/exchange_sharding
 *  Transfer: POST /portfolio/intra_exchange_instance_transfer (amount in centicents, 10000 = $1.00).
 *  Official: https://docs.kalshi.com/api-reference/portfolio/intra-account-transfer */
async function ensureShardBalance(shard: number, centsNeeded: number, autoTransfer: boolean): Promise<{ ok: boolean; transferred: number | null; note: string | null }> {
  if (shard === null || shard === undefined || shard < 0) return { ok: true, transferred: null, note: 'no shard (auto-route)' };
  const bal = await kalshi({ path: '/portfolio/balance', signed: true });
  if (!bal.ok || !bal.json) return { ok: false, transferred: null, note: `balance ${bal.status}` };
  const breakdown: any[] = Array.isArray(bal.json.balance_breakdown) ? bal.json.balance_breakdown : [];
  let shardCents = 0;
  for (const b of breakdown) {
    if (Number(b.exchange_index) === Number(shard)) shardCents = Math.round((toNum(b.balance) || 0) * 100);
  }
  if (shardCents >= centsNeeded) return { ok: true, transferred: null, note: null };
  if (!autoTransfer) return { ok: false, transferred: null, note: `shard ${shard} has ${shardCents}c < ${centsNeeded}c` };
  // pick a source shard with funds (prefer 0, then any other with enough)
  let src: number | null = null;
  const sorted = breakdown.slice().sort((a, b) => (toNum(b.balance) || 0) - (toNum(a.balance) || 0));
  for (const b of sorted) {
    if (Number(b.exchange_index) === Number(shard)) continue;
    const c = Math.round((toNum(b.balance) || 0) * 100);
    if (c >= centsNeeded) { src = Number(b.exchange_index); break; }
  }
  if (src === null) return { ok: false, transferred: null, note: `no shard with ${centsNeeded}c available` };
  // move a rounded-up amount: needed + buffer (round to $5)
  const dollarsMove = Math.ceil((centsNeeded / 100 + 2) / 5) * 5;
  const amount = Math.max(10000, dollarsMove * 10000); // centicents: 10000 per $1.00
  const t = await kalshi({
    method: 'POST', path: '/portfolio/intra_exchange_instance_transfer', signed: true,
    body: { source: 'event_contract', destination: 'event_contract', amount, source_exchange_shard: src, destination_exchange_shard: Number(shard), client_transfer_id: crypto.randomUUID() },
  });
  if (!t.ok) return { ok: false, transferred: null, note: `transfer ${src}->${shard} failed HTTP ${t.status}: ${JSON.stringify(t.json).slice(0, 160)}` };
  await sleep(1500);
  const bal2 = await kalshi({ path: '/portfolio/balance', signed: true });
  let after = 0;
  if (bal2.ok && bal2.json && Array.isArray(bal2.json.balance_breakdown)) {
    for (const b of bal2.json.balance_breakdown) if (Number(b.exchange_index) === Number(shard)) after = Math.round((toNum(b.balance) || 0) * 100);
  }
  return { ok: after >= centsNeeded, transferred: amount / 10000, note: `transferred $${(amount / 10000).toFixed(2)} from shard ${src} to shard ${shard}; shard ${shard} now ${after}c` };
}

// ---------------------------------------------------------------- manual demo orders
async function placeOrder(params: any): Promise<any> {
  const ticker = params.ticker;
  const side = params.side === 'no' ? 'no' : 'yes';
  const contracts = Number(params.contracts || 10);
  if (!ticker) return { ok: false, error: 'ticker required' };
  if (!(contracts > 0 && contracts <= 100)) return { ok: false, error: 'contracts must be 1..100' };
  const r0 = await kalshi({ path: `/markets/${encodeURIComponent(ticker)}` });
  if (!r0.ok || !r0.json || !r0.json.market) return { ok: false, error: 'market lookup failed', status: r0.status, body: r0.json };
  const m = r0.json.market;
  const q = quoteOf(m);
  if (m.status !== 'active') return { ok: false, error: `market status ${m.status}` };
  const orderSide = side === 'yes' ? 'bid' : 'ask';
  const limitPrice = side === 'yes' ? q.ask : q.bid;
  if (!(limitPrice > 0 && limitPrice < 1)) return { ok: false, error: 'no executable quote', quote: q };
  const clientId = `zc-man-${Date.now().toString(36)}`.slice(0, 60);
  const mShard = m.exchange_index === undefined ? null : Number(m.exchange_index);
  const fund = await ensureShardBalance(mShard as any, Math.ceil(contracts * limitPrice * 100) + 20, params.autofund !== '0').catch((e) => ({ ok: false, transferred: null, note: String((e as Error).message).slice(0, 120) } as any));
  const res = await kalshi({
    method: 'POST', path: '/portfolio/events/orders', signed: true,
    body: { ticker, side: orderSide, count: contracts.toFixed(2), price: dollarsStr(limitPrice, 4), time_in_force: params.tif === 'fok' ? 'fill_or_kill' : 'immediate_or_cancel', self_trade_prevention_type: 'taker_at_cross', client_order_id: clientId, ...(mShard !== null ? { exchange_index: mShard } : {}) },
  });
  const j = res.json || {};
  const fill = toNum(j.fill_count) || 0;
  const status = res.ok ? (fill >= contracts ? 'filled' : fill > 0 ? 'partial' : 'unfilled') : 'error';
  await sbInsert('demo_order', [{
    kalshi_order_id: j.order_id || null, client_order_id: clientId, strategy: 'manual', trade_type: 'manual_demo_order',
    ticker, event_ticker: m.event_ticker || null, topic: params.topic || null, title: m.title || ticker,
    side, book_side: orderSide, contracts, limit_price: limitPrice, time_in_force: 'immediate_or_cancel',
    fill_count: fill, remaining_count: toNum(j.remaining_count), avg_fill_price: toNum(j.average_fill_price), avg_fee: toNum(j.average_fee_paid),
    status, http_status: res.status, raw_response: j, note: res.ok ? null : JSON.stringify(j).slice(0, 300), created_at: iso(new Date()),
  }]).catch(() => null);
  return { ok: res.ok, http_status: res.status, shard: mShard, shard_funding: fund, request: { ticker, side: orderSide, count: contracts.toFixed(2), price: dollarsStr(limitPrice, 4), time_in_force: 'immediate_or_cancel' }, response: j };
}
async function cancelOrder(params: any): Promise<any> {
  const orderId = params.order_id;
  if (!orderId) return { ok: false, error: 'order_id required' };
  const query: Record<string, any> = {};
  if (params.ticker) query.market_ticker = params.ticker;
  if (params.exchange_index !== undefined && params.exchange_index !== '') query.exchange_index = params.exchange_index;
  const res = await kalshi({ method: 'DELETE', path: `/portfolio/events/orders/${encodeURIComponent(orderId)}`, signed: true, query });
  return { ok: res.ok, http_status: res.status, response: res.json };
}

// ---------------------------------------------------------------- snapshot
async function snapshot(): Promise<any> {
  const t0 = Date.now();
  const cfg = await getConfigMap();
  const state = cfg.engine_state || {};
  const [events, markets, alertsRecent, alertCount, highRoiCount, simTrades, resolutions, runs, orders] = await Promise.all([
    sbSelectAll('tracked_event', 'select=event_ticker,series_ticker,topic,title,sub_title,category,close_time,source_url,settlement_sources,tracked&tracked=is.true&order=event_ticker', 2000),
    sbSelectAll('tracked_market', 'select=*&is_tracked=is.true&order=volume.desc', 2000),
    sbSelect('alert', 'select=*&order=ts.desc&limit=250'),
    sbCount('alert', 'select=id'),
    sbCount('alert', 'select=id&high_roi=is.true'),
    sbSelect('sim_trade', 'select=*&order=id.desc&limit=600'),
    sbSelect('resolution', 'select=*&order=recorded_at.desc&limit=300'),
    sbSelect('engine_run', 'select=*&order=ts.desc&limit=120'),
    sbSelect('demo_order', 'select=*&order=id.desc&limit=100'),
  ]);
  const ranks = await sbSelectAll('event_rank', 'select=event_ticker,topic,est_usd,contracts,open_interest,markets', 20000).catch(() => []);
  const rankMap = new Map<string, any>(ranks.map((r: any) => [r.event_ticker, r]));

  const evOut: Record<string, any[]> = {};
  for (const e of events) {
    (evOut[e.topic] = evOut[e.topic] || []).push({
      event_ticker: e.event_ticker, series_ticker: e.series_ticker, title: e.title, sub_title: e.sub_title,
      close_time: e.close_time, source_url: e.source_url, settlement_sources: e.settlement_sources || [],
      est_usd: rankMap.get(e.event_ticker) ? Number(rankMap.get(e.event_ticker).est_usd) : null,
      contracts: rankMap.get(e.event_ticker) ? Number(rankMap.get(e.event_ticker).contracts) : null,
      open_interest: rankMap.get(e.event_ticker) ? Number(rankMap.get(e.event_ticker).open_interest) : null,
      markets: [],
    });
  }
  const evIndex = new Map<string, any>();
  for (const t of TOPICS) for (const e of (evOut[t] || [])) evIndex.set(e.event_ticker, e);
  for (const m of markets) {
    const e = evIndex.get(m.event_ticker);
    if (!e) continue;
    e.markets.push({
      ticker: m.ticker, title: m.title, yes_sub_title: m.yes_sub_title, status: m.status, result: m.result,
      last_price: m.last_price, previous_price: m.previous_price, mark: m.mark, price_basis: m.price_basis,
      yes_bid: m.yes_bid, yes_ask: m.yes_ask, no_bid: m.no_bid, no_ask: m.no_ask,
      yes_bid_size: m.yes_bid_size, yes_ask_size: m.yes_ask_size,
      volume: m.volume, volume_24h: m.volume_24h, open_interest: m.open_interest,
      close_time: m.close_time, basis_price: m.basis_price, basis_ts: m.basis_ts,
      exchange_index: m.exchange_index, snapshot_ts: m.snapshot_ts, source_url: m.source_url,
      rules_primary: m.rules_primary,
    });
  }
  for (const t of TOPICS) {
    (evOut[t] || []).sort((a, b) => (Number(b.est_usd) || 0) - (Number(a.est_usd) || 0));
    for (const e of (evOut[t] || [])) e.markets.sort((a: any, b: any) => (Number(b.volume) || 0) - (Number(a.volume) || 0));
  }

  const closed = simTrades.filter((t) => t.status !== 'open');
  const open = simTrades.filter((t) => t.status === 'open');
  const realized = round(closed.reduce((a, t) => a + (Number(t.pnl) || 0), 0), 2);
  const byStrategy: Record<string, any> = {};
  for (const t of simTrades) {
    const k = t.strategy;
    if (!byStrategy[k]) byStrategy[k] = { strategy: k, trade_type: t.trade_type, trades: 0, open: 0, closed: 0, wins: 0, losses: 0, pnl: 0, open_cost: 0, by_topic: {}, by_side: { yes: 0, no: 0 } };
    const b = byStrategy[k];
    b.trades++;
    b.by_side[t.side] = (b.by_side[t.side] || 0) + 1;
    b.by_topic[t.topic] = (b.by_topic[t.topic] || 0) + 1;
    if (t.status === 'open') { b.open++; b.open_cost += Number(t.cost) || 0; }
    else {
      b.closed++;
      const p = Number(t.pnl) || 0;
      b.pnl += p;
      if (p > 0) b.wins++; else if (p < 0) b.losses++;
    }
  }
  const strategyList = Object.values(byStrategy).map((b: any) => ({
    ...b, pnl: round(b.pnl, 2), open_cost: round(b.open_cost, 2),
    win_rate: (b.wins + b.losses) > 0 ? round(b.wins / (b.wins + b.losses), 4) : null,
    avg_pnl: b.closed > 0 ? round(b.pnl / b.closed, 4) : null,
  })).sort((a: any, b: any) => b.pnl - a.pnl);
  const byTopic: Record<string, any> = {};
  for (const t of simTrades) {
    const k = t.topic || 'unknown';
    if (!byTopic[k]) byTopic[k] = { topic: k, trades: 0, closed: 0, pnl: 0, wins: 0, losses: 0 };
    byTopic[k].trades++;
    if (t.status !== 'open') {
      byTopic[k].closed++;
      byTopic[k].pnl += Number(t.pnl) || 0;
      if ((Number(t.pnl) || 0) > 0) byTopic[k].wins++; else if ((Number(t.pnl) || 0) < 0) byTopic[k].losses++;
    }
  }
  for (const k of Object.keys(byTopic)) byTopic[k].pnl = round(byTopic[k].pnl, 2);

  const bank = cfg.sim_bankroll || { start: 10000, cash: 10000 };
  const lastRun = runs[0] || null;
  const demoSnap = cfg.demo_snapshot || null;

  return {
    ts: iso(new Date()),
    duration_ms: Date.now() - t0,
    source: DEMO_BASE,
    engine: {
      last_run: lastRun, runs: runs.slice(0, 60),
      sweep: state.sweep || null,
      series_sets: cfg.series_sets ? { fetched_at: cfg.series_sets.fetched_at, golf_count: (cfg.series_sets.golf || []).length, gas_count: (cfg.series_sets.gas || []).length } : null,
    },
    config: { model: modelCfg(cfg), sim_rules: cfg.sim_rules || null, real_trading: cfg.real_trading || null, tracking: cfg.tracking || null },
    topics: evOut,
    topic_catalysts: TOPIC_CATALYSTS,
    alerts: { recent: alertsRecent, total: alertCount, high_roi_total: highRoiCount },
    sim: { bankroll: bank, realized_pnl: realized, open_count: open.length, open, closed: closed.slice(0, 200), strategies: strategyList, by_topic: Object.values(byTopic) },
    demo: { snapshot: demoSnap, orders },
    resolutions,
  };
}

// ---------------------------------------------------------------- handler
const ROUTES = ['status', 'health', 'snapshot', 'market', 'orderbook', 'ticks', 'candles', 'trades', 'account', 'tick', 'catalog', 'trade', 'cancel', 'transfer', 'probe'];
function authorized(q: URLSearchParams, req: Request): boolean {
  if (!ENGINE_SECRET) return false;
  const given = (q.get('key') || req.headers.get('x-engine-key') || '').toString();
  return given.length > 0 && given === ENGINE_SECRET;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const u = new URL(req.url);
  let p = u.pathname.replace(/^.*\/engine(?=\/|$)/, '') || '/';
  p = p.replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase();
  if (!p || p === 'index') p = 'status';
  const q = u.searchParams;
  const route = ROUTES.includes(p) ? p : 'status';
  try {
    if (route === 'status' || route === 'health') {
      let sbOk = false, sbErr: string | null = null;
      try { await sbSelect('engine_config', 'select=key&limit=1'); sbOk = true; } catch (e) { sbErr = String((e as Error).message).slice(0, 140); }
      return json(200, {
        ok: true, ts: iso(new Date()), service: 'zencoryx1-kalshi-engine',
        kalshi: { base: DEMO_BASE, key_id: KEY_ID ? KEY_ID.slice(0, 8) + '…' : null, key_configured: Boolean(KEY_ID && pemBody()), key_imported: Boolean(await signingKey()) },
        supabase: { url: SB_URL, configured: Boolean(SB_KEY), reachable: sbOk, error: sbErr },
        engine_secret_set: Boolean(ENGINE_SECRET),
        routes: ROUTES,
      });
    }
    if (route === 'snapshot') return json(200, await snapshot());
    if (route === 'market') {
      if (!q.get('ticker')) return json(400, { ok: false, error: 'ticker required' });
      const r = await kalshi({ path: `/markets/${encodeURIComponent(q.get('ticker')!)}` });
      return json(r.ok ? 200 : (r.status || 502), { ok: r.ok, source: r.url, http_status: r.status, data: r.json });
    }
    if (route === 'orderbook') {
      if (!q.get('ticker')) return json(400, { ok: false, error: 'ticker required' });
      const depth = q.get('depth') && /^\d+$/.test(q.get('depth')!) ? q.get('depth')! : '0';
      const r = await kalshi({ path: `/markets/${encodeURIComponent(q.get('ticker')!)}/orderbook`, query: { depth } });
      let summary: any = null;
      if (r.ok && r.json && r.json.orderbook_fp) {
        const ob = r.json.orderbook_fp;
        const yes = (ob.yes_dollars || []).map(([pp, c]: any) => [toNum(pp), toNum(c)]);
        const no = (ob.no_dollars || []).map(([pp, c]: any) => [toNum(pp), toNum(c)]);
        const bestYesBid = yes.length ? yes[yes.length - 1] : null;
        const bestNoBid = no.length ? no[no.length - 1] : null;
        summary = {
          best_yes_bid: bestYesBid ? bestYesBid[0] : null, best_yes_bid_size: bestYesBid ? bestYesBid[1] : null,
          best_yes_ask: bestNoBid ? round(1 - bestNoBid[0], 4) : null, best_yes_ask_size: bestNoBid ? bestNoBid[1] : null,
          yes_levels: yes.length, no_levels: no.length,
        };
      }
      return json(r.ok ? 200 : (r.status || 502), { ok: r.ok, source: r.url, http_status: r.status, summary, data: r.json });
    }
    if (route === 'ticks') {
      if (!q.get('ticker')) return json(400, { ok: false, error: 'ticker required' });
      const hours = clamp(Number(q.get('hours') || 24), 0.02, 24 * 7);
      const since = iso(Date.now() - hours * 3600 * 1000);
      const rows = await sbSelectAll('price_tick', `select=ts,last_price,mark,yes_bid,yes_ask,volume,open_interest&ticker=eq.${encodeURIComponent(q.get('ticker')!)}&ts=gte.${since}&order=ts.asc&limit=5000`, 5000);
      return json(200, { ok: true, ticker: q.get('ticker'), hours, count: rows.length, ticks: rows });
    }
    if (route === 'candles') {
      if (!q.get('ticker')) return json(400, { ok: false, error: 'ticker required' });
      const interval = [1, 60, 1440].includes(Number(q.get('interval'))) ? Number(q.get('interval')) : 1;
      const hours = clamp(Number(q.get('hours') || 6), 0.1, interval === 1 ? 80 : (interval === 60 ? 24 * 60 : 24 * 365));
      const end = q.get('end') ? Number(q.get('end')) : Math.floor(Date.now() / 1000);
      let start = q.get('start') ? Number(q.get('start')) : end - Math.floor(hours * 3600);
      const maxPeriods = 4900;
      if ((end - start) / 60 / interval > maxPeriods) start = end - Math.floor(maxPeriods * 60 * interval);
      let series = q.get('series') || '';
      if (!series) {
        const rows = await sbSelect('tracked_market', `select=series_ticker&ticker=eq.${encodeURIComponent(q.get('ticker')!)}&limit=1`).catch(() => []);
        series = (rows[0] && rows[0].series_ticker) || '';
      }
      if (!series) series = q.get('ticker')!.split('-')[0];
      const r = await kalshi({ path: `/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(q.get('ticker')!)}/candlesticks`, query: { start_ts: start, end_ts: end, period_interval: interval } });
      return json(r.ok ? 200 : (r.status || 502), { ok: r.ok, source: r.url, http_status: r.status, interval, start_ts: start, end_ts: end, data: r.json });
    }
    if (route === 'trades') {
      if (!q.get('ticker')) return json(400, { ok: false, error: 'ticker required' });
      const r = await kalshi({ path: '/markets/trades', query: { ticker: q.get('ticker'), limit: clamp(Number(q.get('limit') || 60), 1, 200) } });
      return json(r.ok ? 200 : (r.status || 502), { ok: r.ok, source: r.url, http_status: r.status, data: r.json });
    }
    if (route === 'account') {
      const [bal, pos, fills, orders, setts] = await Promise.all([
        kalshi({ path: '/portfolio/balance', signed: true }),
        kalshi({ path: '/portfolio/positions', signed: true, query: { limit: 200 } }),
        kalshi({ path: '/portfolio/fills', signed: true, query: { limit: 100 } }),
        kalshi({ path: '/portfolio/orders', signed: true, query: { limit: 100 } }),
        kalshi({ path: '/portfolio/settlements', signed: true, query: { limit: 100 } }),
      ]);
      return json(200, {
        ok: bal.ok, ts: iso(new Date()),
        balance: { status: bal.status, data: bal.json },
        positions: { status: pos.status, data: pos.json },
        fills: { status: fills.status, data: fills.json },
        orders: { status: orders.status, data: orders.json },
        settlements: { status: setts.status, data: setts.json },
      });
    }
    if (route === 'transfer') {
      if (!authorized(q, req)) return json(403, { ok: false, error: 'forbidden' });
      const from = Number(q.get('from') || 0);
      const to = Number(q.get('to') || 2);
      const dollars = Number(q.get('dollars') || 5);
      if (!(dollars > 0 && dollars <= 500)) return json(400, { ok: false, error: 'dollars must be 1..500' });
      if (from === to) return json(400, { ok: false, error: 'from and to must differ' });
      const amount = Math.round(dollars * 10000); // centicents: 10000 per $1.00 (official schema)
      const r = await kalshi({
        method: 'POST', path: '/portfolio/intra_exchange_instance_transfer', signed: true,
        body: { source: 'event_contract', destination: 'event_contract', amount, source_exchange_shard: from, destination_exchange_shard: to, client_transfer_id: crypto.randomUUID() },
      });
      return json(r.ok ? 200 : 400, { ok: r.ok, http_status: r.status, request: { source: 'event_contract', destination: 'event_contract', amount_centicents: amount, source_exchange_shard: from, destination_exchange_shard: to }, response: r.json });
    }
    if (route === 'probe') {
      if (!authorized(q, req)) return json(403, { ok: false, error: 'forbidden' });
      const method = (q.get('method') || 'GET').toUpperCase();
      const path = q.get('path') || '/portfolio/balance';
      if (!/^\/[a-z0-9_\-/]+$/i.test(path)) return json(400, { ok: false, error: 'invalid path' });
      const r = await kalshi({ method, path, signed: true, query: q.get('query') ? JSON.parse(q.get('query')!) : undefined });
      return json(200, { ok: r.ok, http_status: r.status, source: r.url, response: r.json });
    }
    if (route === 'tick' || route === 'catalog') {
      const isAuthed = authorized(q, req);
      const isPublic = q.get('public') === '1' || q.get('public') === 'true';
      if (!isAuthed && !isPublic) return json(403, { ok: false, error: 'forbidden' });
      const lockSeconds = isAuthed ? (route === 'tick' ? 20 : 60) : (route === 'tick' ? 40 : 180);
      const out = route === 'tick' ? await tick(lockSeconds) : await catalog(lockSeconds, isAuthed && (q.get('force') === '1' || q.get('force') === 'true'));
      const cfgAfter = await getConfigMap().catch(() => null);
      const sweep = cfgAfter && cfgAfter.engine_state ? (cfgAfter.engine_state.sweep || null) : null;
      return json(200, Object.assign({ route }, out, sweep ? { sweep } : {}));
    }
    if (route === 'trade') {
      if (!authorized(q, req)) return json(403, { ok: false, error: 'forbidden' });
      const params: any = {};
      for (const [k, v] of q.entries()) params[k] = v;
      if (req.method === 'POST') {
        try { Object.assign(params, await req.json()); } catch { /* ignore */ }
      }
      const out = await placeOrder(params);
      return json(out.ok ? 200 : 400, out);
    }
    if (route === 'cancel') {
      if (!authorized(q, req)) return json(403, { ok: false, error: 'forbidden' });
      const params: any = {};
      for (const [k, v] of q.entries()) params[k] = v;
      if (req.method === 'POST') {
        try { Object.assign(params, await req.json()); } catch { /* ignore */ }
      }
      const out = await cancelOrder(params);
      return json(out.ok ? 200 : 400, out);
    }
    return json(404, { ok: false, error: 'unknown route', routes: ROUTES });
  } catch (e) {
    const msg = String((e && (e as Error).stack) || e).slice(0, 900);
    try { await sbInsert('engine_run', [{ ts: iso(new Date()), ok: false, action: 'route:' + route, error: msg.slice(0, 600) }]); } catch (_) { /* ignore */ }
    return json(500, { ok: false, error: msg });
  }
});
