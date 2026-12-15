import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import {
  DEMO_BASE,
  OFFICIAL_SOURCES,
  STRATEGIES,
  TOPICS,
  TOPIC_MAP,
  candlePoints,
  classifySeries,
  compareEventActivity,
  eventActivity,
  eventSource,
  evaluatePaperExit,
  finite,
  fixed,
  liquidationPrice,
  marketActivity,
  marketSource,
  normalizeOrderbook,
  paperPnl,
  priceTicks,
  quoteOf,
  safeHttpUrl,
  scoreSwingCandidate,
  seriesWebsite,
  strategyOrdersForSwing,
  swingBetween,
  takerFee,
} from '../../lib/desk-core.mjs';
import { runBacktest } from '../../lib/desk-backtest.mjs';

const EVENTS_PER_TOPIC = 5;
const MARKETS_PER_EVENT = 3;
const MAX_QUOTE_TICKERS = 300;
const SWING_WINDOW_MS = 300_000;
const MAX_ORDER_COST = 1;
const MAX_ORDERS_PER_DAY = 3;

class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function env(name) {
  if (globalThis.Deno?.env) return Deno.env.get(name) || '';
  return globalThis.process?.env?.[name] || '';
}

function corsHeaders(req) {
  const origin = req.headers.get('origin') || '';
  const allowed = !origin || origin === 'https://itchywonton558-del.github.io' ||
    origin === 'https://zencoryx-kalshi-demo.vercel.app' ||
    /^https:\/\/zencoryx-kalshi-demo(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.e2b\.app$/i.test(origin) ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
  if (!allowed) return null;
  return {
    ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'content-type,authorization,x-desk-token,x-desk-collector-key',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
}

function json(req, status, payload) {
  const headers = corsHeaders(req);
  if (!headers) return Response.json({ error: { code: 'origin_not_allowed', message: 'Origin is not permitted.' } }, { status: 403 });
  return new Response(status === 204 ? null : JSON.stringify(payload), { status, headers });
}

// F-45-01 (fourth surface, verified live 2026-12-15): signed demo-account data served by
// this function (/selftest balance, /snapshot account + account job metadata + demo orders)
// must be fail-closed. It answers only when DESK_ACCESS_TOKEN is set as a function secret
// AND the caller presents it as `x-desk-token: <token>` or `Authorization: Bearer <token>`.
// No token configured => locked (403). Public market-data routes are unaffected
// (Kalshi serves them without auth: https://docs.kalshi.com/getting_started/quick_start_market_data).
function deskToken() {
  return env('DESK_ACCESS_TOKEN').trim();
}

function timingSafeEqualStr(a, b) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function privateAllowed(req) {
  const token = deskToken();
  if (!token) return false;
  const direct = (req.headers.get('x-desk-token') || '').trim();
  const auth = req.headers.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  const got = direct || (match ? match[1].trim() : '');
  return Boolean(got) && got.length === token.length && timingSafeEqualStr(got, token);
}

function normalizedPem(raw) {
  if (!raw) return null;
  const text = String(raw).replace(/\\n/g, '\n').trim();
  if (!text) return null;
  if (text.includes('-----BEGIN')) return text;
  const body = text.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(body)) throw new HttpError(500, 'invalid_private_key', 'Kalshi private key is neither PEM nor base64 PKCS#8.');
  return `-----BEGIN PRIVATE KEY-----\n${(body.match(/.{1,64}/g) || []).join('\n')}\n-----END PRIVATE KEY-----`;
}

function derFromPem(pem) {
  const binary = atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

let loadedKey = null;
let loadedKeySource = null;
function signingKey() {
  const raw = env('KALSHI_PRIVATE_KEY_PEM') || env('KALSHI_PRIVATE_KEY');
  const pem = normalizedPem(raw);
  if (!pem) return null;
  if (loadedKey && loadedKeySource === pem) return loadedKey;
  const key = crypto.createPrivateKey(pem);
  if (!['ed25519', 'rsa'].includes(key.asymmetricKeyType)) {
    throw new HttpError(500, 'unsupported_key_type', 'Kalshi key must be Ed25519 or RSA.');
  }
  loadedKey = key;
  loadedKeySource = pem;
  return key;
}

let webKeyCache = null;
async function webSigningKey() {
  const raw = env('KALSHI_PRIVATE_KEY_PEM') || env('KALSHI_PRIVATE_KEY');
  const pem = normalizedPem(raw);
  if (!pem) return null;
  if (!webKeyCache || webKeyCache.source !== pem) {
    const source = pem;
    webKeyCache = {
      source,
      promise: (async () => {
        const der = derFromPem(pem);
        try {
          const key = await globalThis.crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign']);
          return { key, type: 'ed25519' };
        } catch (edError) {
          try {
            const key = await globalThis.crypto.subtle.importKey('pkcs8', der, { name: 'RSA-PSS', hash: 'SHA-256' }, false, ['sign']);
            return { key, type: 'rsa' };
          } catch {
            throw new HttpError(500, 'invalid_private_key', `Unable to import Kalshi PKCS#8 key: ${edError.name}`);
          }
        }
      })(),
    };
  }
  return webKeyCache.promise;
}

async function keyType() {
  if (!normalizedPem(env('KALSHI_PRIVATE_KEY_PEM') || env('KALSHI_PRIVATE_KEY'))) return null;
  return globalThis.Deno?.env ? (await webSigningKey()).type : signingKey().asymmetricKeyType;
}

function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function authHeaders(method, pathname) {
  const keyId = env('KALSHI_KEY_ID');
  if (!keyId) throw new HttpError(503, 'auth_not_configured', 'Kalshi demo server credentials are not configured.');
  const timestamp = String(Date.now());
  const text = `${timestamp}${method.toUpperCase()}${pathname}`;
  let signature;
  if (globalThis.Deno?.env) {
    const { key, type } = await webSigningKey();
    const message = new TextEncoder().encode(text);
    signature = type === 'ed25519'
      ? await globalThis.crypto.subtle.sign('Ed25519', key, message)
      : await globalThis.crypto.subtle.sign({ name: 'RSA-PSS', saltLength: 32 }, key, message);
    signature = bytesToBase64(signature);
  } else {
    const key = signingKey();
    if (!key) throw new HttpError(503, 'auth_not_configured', 'Kalshi demo server credentials are not configured.');
    const message = Buffer.from(text, 'utf8');
    const signed = key.asymmetricKeyType === 'ed25519'
      ? crypto.sign(null, message, key)
      : crypto.sign('sha256', message, {
        key,
        padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
        saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
      });
    signature = signed.toString('base64');
  }
  return {
    'KALSHI-ACCESS-KEY': keyId,
    'KALSHI-ACCESS-TIMESTAMP': timestamp,
    'KALSHI-ACCESS-SIGNATURE': signature,
  };
}

let upstreamQueue = Promise.resolve();
let nextUpstreamSlot = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function upstreamSlot() {
  if (!globalThis.Deno?.env) return;
  const prior = upstreamQueue;
  let release;
  upstreamQueue = new Promise((resolve) => { release = resolve; });
  await prior;
  const wait = Math.max(0, nextUpstreamSlot - Date.now());
  if (wait) await sleep(wait);
  nextUpstreamSlot = Date.now() + 175;
  release();
}

async function kalshi(route, { method = 'GET', body, signed = false, timeoutMs = 20_000, deadlineMs = null } = {}) {
  if (!String(route).startsWith('/') || String(route).startsWith('//')) throw new HttpError(400, 'invalid_route', 'Invalid route.');
  const url = new URL(DEMO_BASE + route);
  if (url.origin !== 'https://external-api.demo.kalshi.co' || !url.pathname.startsWith('/trade-api/v2/')) {
    throw new HttpError(400, 'demo_host_required', 'Only the official Kalshi demo host is permitted.');
  }
  const maxAttempts = method === 'GET' ? 6 : 3;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (deadlineMs && Date.now() >= deadlineMs) throw new HttpError(504, 'discovery_deadline', 'Overall discovery deadline reached; partial rankings were discarded.');
    if (method === 'GET') await upstreamSlot();
    const attemptTimeout = deadlineMs ? Math.max(1, Math.min(timeoutMs, deadlineMs - Date.now())) : timeoutMs;
    if (deadlineMs && attemptTimeout <= 1) throw new HttpError(504, 'discovery_deadline', 'Overall discovery deadline reached; partial rankings were discarded.');
    const headers = { Accept: 'application/json', ...(signed ? await authHeaders(method, url.pathname) : {}) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(Math.floor(attemptTimeout)),
      });
    } catch (error) {
      if (deadlineMs && Date.now() >= deadlineMs) throw new HttpError(504, 'discovery_deadline', 'Overall discovery deadline reached during upstream read.');
      if (method === 'GET' && attempt + 1 < maxAttempts) {
        await sleep(400 * (2 ** attempt));
        continue;
      }
      // Never blind-retry an ambiguous order network failure; reconciliation owns it.
      throw new HttpError(504, 'kalshi_unreachable', `Kalshi demo request failed: ${error.name}`);
    }
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text.slice(0, 200) }; }
    if (response.status === 429 && attempt + 1 < maxAttempts) {
      const retryHeader = response.headers.get('retry-after');
      const retryAfter = retryHeader === null || retryHeader.trim() === '' ? null : Number(retryHeader);
      const delay = retryAfter !== null && Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter * 1000 : 1500 * (2 ** attempt);
      const boundedDelay = Math.min(15_000, delay) + Math.floor(Math.random() * 150);
      if (deadlineMs && Date.now() + boundedDelay >= deadlineMs) throw new HttpError(504, 'discovery_deadline', 'Rate-limit backoff would exceed the discovery deadline; partial rankings were discarded.');
      await sleep(boundedDelay);
      continue;
    }
    if (!response.ok) {
      throw new HttpError(response.status, data?.code || 'kalshi_error', data?.message || data?.error || `Kalshi HTTP ${response.status}`, data?.details);
    }
    return { data, source: url.toString(), status: response.status };
  }
  throw new HttpError(429, 'rate_limited', 'Kalshi demo rate limit persisted after backoff.');
}

function dbConfig() {
  const url = env('SUPABASE_URL').replace(/\/$/, '');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new HttpError(503, 'persistence_not_configured', 'Supabase service credentials are not configured.');
  return { url, key };
}

async function dbRequest(table, { method = 'GET', query = '', body, prefer, range } = {}) {
  const { url, key } = dbConfig();
  const target = `${url}/rest/v1/${table}${query ? `?${query}` : ''}`;
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    Accept: 'application/json',
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(prefer ? { Prefer: prefer } : {}),
    ...(range ? { Range: range, 'Range-Unit': 'items' } : {}),
  };
  const response = await fetch(target, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = { message: text.slice(0, 200) }; }
  }
  if (!response.ok) {
    throw new HttpError(502, 'persistence_error', `Supabase ${method} ${table} failed: ${data?.message || response.status}`);
  }
  return data;
}

async function dbAll(table, query = '', { pageSize = 1000, maxRows = 10_000, allowPartial = false } = {}) {
  const rows = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const currentPageSize = Math.min(pageSize, maxRows - offset);
    const page = await dbRequest(table, { query, range: `${offset}-${offset + currentPageSize - 1}` });
    if (!Array.isArray(page)) throw new HttpError(502, 'persistence_shape', `Expected rows from ${table}.`);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  if (allowPartial) return rows;
  throw new HttpError(502, 'persistence_limit', `${table} exceeded the safe read limit.`);
}

async function dbUpsert(table, rows, conflict, { ignore = false, returning = false } = {}) {
  const output = [];
  for (let index = 0; index < rows.length; index += 200) {
    const chunk = rows.slice(index, index + 200);
    if (!chunk.length) continue;
    const result = await dbRequest(table, {
      method: 'POST',
      query: conflict ? `on_conflict=${encodeURIComponent(conflict)}` : '',
      body: chunk,
      prefer: `${ignore ? 'resolution=ignore-duplicates' : 'resolution=merge-duplicates'},return=${returning ? 'representation' : 'minimal'}`,
    });
    if (returning && Array.isArray(result)) output.push(...result);
  }
  return output;
}

async function dbRpc(name, body) {
  return dbRequest(`rpc/${name}`, { method: 'POST', body });
}

function assertTicker(value) {
  const ticker = String(value || '').toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{0,127}$/.test(ticker) || ticker.includes('..')) throw new HttpError(400, 'invalid_ticker', 'Invalid market/event ticker.');
  return ticker;
}

function chunks(items, size) {
  const result = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

function validBinaryMarket(market) {
  const ticker = String(market?.ticker || '');
  return market?.market_type === 'binary' && !/^KX(?:MVE|RFQ)/i.test(ticker) &&
    !/^KX(?:MVE|RFQ)/i.test(String(market?.event_ticker || '')) && !(market?.mve_selected_legs?.length);
}

async function scanAllPages(route, params, arrayKey, { maxPages, deadline, onPage }) {
  let cursor = '';
  let pages = 0;
  let count = 0;
  do {
    if (Date.now() > deadline) throw new HttpError(504, 'discovery_deadline', `Full ${route} scan exceeded its time budget; partial rankings were discarded.`);
    if (++pages > maxPages) throw new HttpError(502, 'discovery_incomplete', `Full ${route} scan exceeded ${maxPages} pages; partial rankings were discarded.`);
    const query = new URLSearchParams(params);
    if (cursor) query.set('cursor', cursor);
    const result = await kalshi(`${route}?${query}`, { deadlineMs: deadline });
    const items = result.data?.[arrayKey];
    if (!Array.isArray(items)) throw new HttpError(502, 'upstream_schema', `Kalshi ${route} omitted ${arrayKey}.`);
    count += items.length;
    // Process and release each raw page immediately. Retaining the full raw
    // open-market universe can exceed the Edge isolate memory limit.
    await onPage(items);
    cursor = result.data.cursor || '';
  } while (cursor);
  return { count, pages, complete: true };
}

function seriesRow(series, classification) {
  return {
    ticker: series.ticker,
    title: series.title || '',
    primary_category: series.category || null,
    categories: Array.isArray(series.categories) ? series.categories : [],
    tags: Array.isArray(series.tags) ? series.tags : [],
    topic: classification.topic,
    classification_method: classification.method,
    classification_evidence: classification.evidence,
    fee_type: series.fee_type || null,
    fee_multiplier: finite(series.fee_multiplier) ?? 1,
    volume_fp: finite(series.volume_fp),
    settlement_sources: Array.isArray(series.settlement_sources) ? series.settlement_sources : [],
    contract_url: safeHttpUrl(series.contract_url),
    contract_terms_url: safeHttpUrl(series.contract_terms_url),
    source_url: `${DEMO_BASE}/series/${encodeURIComponent(series.ticker)}`,
    cataloged_at: new Date().toISOString(),
  };
}

function seriesFromRow(row) {
  return {
    series: {
      ticker: row.ticker, title: row.title, category: row.primary_category,
      categories: row.categories || [], tags: row.tags || [], fee_type: row.fee_type,
      fee_multiplier: row.fee_multiplier, volume_fp: row.volume_fp,
      settlement_sources: row.settlement_sources || [], contract_url: row.contract_url,
      contract_terms_url: row.contract_terms_url,
    },
    classification: { topic: row.topic, method: row.classification_method, evidence: row.classification_evidence },
  };
}

async function loadSeriesUniverse(deadlineMs = null) {
  const cached = await dbAll('z7_series', 'select=*&order=ticker.asc', { maxRows: 20_000 });
  // Freshness is bounded by the oldest catalog row. Re-ingesting a small leader
  // subset must not indefinitely postpone the full six-hour catalog refresh.
  const catalogedAt = cached.reduce((oldest, row) => Math.min(oldest, Date.parse(row.cataloged_at) || 0), Infinity);
  if (cached.length && Date.now() - catalogedAt < 6 * 3_600_000) {
    return {
      map: new Map(cached.map((row) => [row.ticker, seriesFromRow(row)])),
      totalCount: null, cacheUsed: true, catalogedAt: new Date(catalogedAt).toISOString(),
    };
  }
  try {
    const refreshStartedAt = new Date().toISOString();
    const result = await kalshi('/series?include_volume=true', { deadlineMs });
    const all = Array.isArray(result.data.series) ? result.data.series : [];
    const map = new Map();
    const rows = [];
    for (const rawSeries of all) {
      const classification = classifySeries(rawSeries);
      if (!classification) continue;
      const series = {
        ticker: rawSeries.ticker, title: rawSeries.title, category: rawSeries.category,
        categories: rawSeries.categories, tags: rawSeries.tags, fee_type: rawSeries.fee_type,
        fee_multiplier: rawSeries.fee_multiplier, volume_fp: rawSeries.volume_fp,
        settlement_sources: rawSeries.settlement_sources, contract_url: rawSeries.contract_url,
        contract_terms_url: rawSeries.contract_terms_url,
      };
      map.set(series.ticker, { series, classification });
      rows.push(seriesRow(series, classification));
    }
    await dbUpsert('z7_series', rows, 'ticker');
    // Remove series no longer in the official in-scope catalog only after every
    // new chunk has persisted successfully.
    await dbRequest('z7_series', { method: 'DELETE', query: `cataloged_at=lt.${encodeURIComponent(refreshStartedAt)}`, prefer: 'return=minimal' });
    return { map, totalCount: all.length, cacheUsed: false, catalogedAt: refreshStartedAt };
  } catch (error) {
    if (cached.length) {
      return {
        map: new Map(cached.map((row) => [row.ticker, seriesFromRow(row)])),
        totalCount: null, cacheUsed: true, staleAfterRefreshError: error.message,
        catalogedAt: new Date(catalogedAt).toISOString(),
      };
    }
    throw error;
  }
}

function marketRow(market, event, series, quoteTracked, observedAt = new Date().toISOString()) {
  const quote = quoteOf(market);
  const activity = marketActivity(market);
  const topic = event._topic || event.topic;
  const seriesTicker = event._series?.ticker || event.series_ticker;
  const feeMultiplier = finite(event.fee_multiplier_override) ?? finite(series?.fee_multiplier) ?? 1;
  return {
    ticker: market.ticker,
    event_ticker: event.event_ticker,
    series_ticker: seriesTicker,
    topic,
    title: market.title || '',
    subtitle: market.subtitle || null,
    yes_sub_title: market.yes_sub_title || null,
    market_type: market.market_type,
    status: market.status || '',
    result: ['yes', 'no'].includes(String(market.result || '').toLowerCase()) ? String(market.result).toLowerCase() : null,
    open_time: market.open_time || null,
    close_time: market.close_time || null,
    expected_expiration_time: market.expected_expiration_time || null,
    latest_expiration_time: market.latest_expiration_time || null,
    settlement_ts: market.settlement_ts || null,
    settlement_value_dollars: finite(market.settlement_value_dollars),
    expiration_value: market.expiration_value || null,
    rules_primary: market.rules_primary || null,
    yes_bid_dollars: finite(market.yes_bid_dollars),
    yes_ask_dollars: finite(market.yes_ask_dollars),
    no_bid_dollars: finite(market.no_bid_dollars),
    no_ask_dollars: finite(market.no_ask_dollars),
    yes_bid_size_fp: finite(market.yes_bid_size_fp),
    yes_ask_size_fp: finite(market.yes_ask_size_fp),
    last_price_dollars: finite(market.last_price_dollars),
    previous_price_dollars: finite(market.previous_price_dollars),
    mark_dollars: quote.mark,
    mark_basis: quote.mark_basis,
    volume_fp: activity.volume_fp,
    volume_24h_fp: activity.volume_24h_fp,
    open_interest_fp: activity.open_interest_fp,
    notional_value_dollars: finite(market.notional_value_dollars),
    dollar_volume_24h: activity.dollar_volume_24h,
    lifetime_dollar_volume: activity.lifetime_dollar_volume,
    estimated_turnover_24h: activity.estimated_turnover_24h,
    fee_multiplier: feeMultiplier,
    is_quote_tracked: Boolean(quoteTracked),
    exchange_index: Number.isInteger(market.exchange_index) ? market.exchange_index : null,
    upstream_updated_time: market.updated_time || null,
    observed_at: observedAt,
    source_url: marketSource(market.ticker),
    website_url: event._website || event.website_url || seriesWebsite(seriesTicker),
  };
}

async function canonicalWebsite(event) {
  const fallback = seriesWebsite(event.series_ticker);
  try {
    const response = await fetch(fallback, { redirect: 'follow', signal: AbortSignal.timeout(3_000), headers: { 'User-Agent': 'ZencoryxDemoLinkVerifier/1.0' } });
    if (!response.ok) { await response.body?.cancel(); return fallback; }
    const finalUrl = safeHttpUrl(response.url) || fallback;
    await response.body?.cancel();
    const url = new URL(finalUrl);
    if (url.origin !== 'https://demo.kalshi.co') return fallback;
    return finalUrl.toLowerCase().includes(event.event_ticker.toLowerCase()) ? finalUrl : fallback;
  } catch {
    return fallback;
  }
}

export function eventRow(event, markets, rank, tracked, existing, observedAt) {
  const activity = eventActivity(markets);
  const allFinal = markets.length > 0 && markets.every((market) => market.status === 'finalized');
  const wasTracked = tracked || Boolean(existing?.is_tracked && !existing?.all_finalized_at);
  return {
    event_ticker: event.event_ticker,
    series_ticker: event.series_ticker,
    topic: event._topic || event.topic,
    title: event.title || '',
    sub_title: event.sub_title || null,
    category: event.category || null,
    mutually_exclusive: typeof event.mutually_exclusive === 'boolean' ? event.mutually_exclusive : null,
    settlement_sources: Array.isArray(event.settlement_sources) ? event.settlement_sources : [],
    strike_date: event.strike_date || null,
    strike_period: event.strike_period || null,
    ...activity,
    market_count: Array.isArray(markets) ? markets.length : null,
    topic_rank: rank,
    is_tracked: wasTracked && !allFinal,
    last_open_scan_at: markets.some((market) => market.status === 'active') ? observedAt : existing?.last_open_scan_at || null,
    tracking_stopped_at: !wasTracked || allFinal ? observedAt : null,
    all_finalized_at: allFinal ? existing?.all_finalized_at || observedAt : null,
    source_url: eventSource(event.event_ticker),
    website_url: event._website || existing?.website_url || seriesWebsite(event.series_ticker),
    updated_at: observedAt,
  };
}

function contextLinks(event, series) {
  const topic = TOPIC_MAP[event._topic || event.topic];
  const raw = [
    ...(Array.isArray(event.settlement_sources) ? event.settlement_sources : []).map((item) => ({ ...item, kind: 'official_settlement_source' })),
    ...(Array.isArray(series?.settlement_sources) ? series.settlement_sources : []).map((item) => ({ ...item, kind: 'series_settlement_source' })),
    { name: topic?.contextLabel, url: topic?.contextUrl, kind: 'topic_context' },
    { name: 'Kalshi demo event/series page', url: event._website || event.website_url, kind: 'event_website' },
  ];
  const seen = new Set();
  const links = [];
  for (const item of raw) {
    const url = safeHttpUrl(item.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    links.push({ label: String(item.name || item.label || 'Official context source').slice(0, 180), url, kind: item.kind, causality: 'unverified' });
    if (links.length >= 8) break;
  }
  return links;
}

function createEventAccumulator(unresolvedIds) {
  const leaders = Object.fromEntries(TOPICS.map((topic) => [topic.slug, []]));
  const counts = Object.fromEntries(TOPICS.map((topic) => [topic.slug, 0]));
  const watchlist = new Map();
  const processed = new Set();
  let nestedMarkets = 0;
  let activeMarkets = 0;

  function consider(event, seriesEntry) {
    if (processed.has(event.event_ticker)) return;
    if (!seriesEntry) throw new HttpError(502, 'series_mapping_missing', `No verified series mapping for ${event.event_ticker}.`);
    processed.add(event.event_ticker);
    event._topic = seriesEntry.classification.topic;
    event._series = seriesEntry.series;
    event._seriesEntry = seriesEntry;
    event._markets = (event.markets || []).filter(validBinaryMarket);
    nestedMarkets += event._markets.length;
    if (unresolvedIds.has(event.event_ticker)) watchlist.set(event.event_ticker, event);
    const activeCount = event._markets.reduce((count, market) => count + (market.status === 'active' ? 1 : 0), 0);
    if (!activeCount) return;
    activeMarkets += activeCount;
    counts[event._topic] += 1;
    const entry = { event, activity: eventActivity(event._markets) };
    const leaderboard = leaders[event._topic];
    leaderboard.push(entry);
    leaderboard.sort((a, b) => compareEventActivity(
      { event_ticker: a.event.event_ticker, ...a.activity },
      { event_ticker: b.event.event_ticker, ...b.activity },
    ));
    if (leaderboard.length > EVENTS_PER_TOPIC) leaderboard.pop();
  }

  function finalize() {
    const retained = new Map(watchlist);
    for (const rows of Object.values(leaders)) for (const { event } of rows) retained.set(event.event_ticker, event);
    return { ranked: leaders, retained, perTopicCandidates: counts, enrichedCount: processed.size, nestedMarkets, activeMarkets };
  }
  return { leaders, counts, watchlist, processed, consider, finalize };
}

export async function evaluateEventUniverse(eventMap, unresolved, seriesMap, deadline) {
  const baseMap = new Map(eventMap);
  for (const existing of unresolved) {
    if (baseMap.has(existing.event_ticker)) continue;
    const seriesEntry = seriesMap.get(existing.series_ticker) || {
      classification: { topic: existing.topic, method: 'prior_verified_series', evidence: 'Previously persisted in-scope event' },
      series: { ticker: existing.series_ticker },
    };
    baseMap.set(existing.event_ticker, { ...existing, _topic: existing.topic, _series: seriesEntry.series, _seriesEntry: seriesEntry });
  }
  const accumulator = createEventAccumulator(new Set(unresolved.map((event) => event.event_ticker)));
  const groups = chunks([...baseMap.keys()], 20);
  await mapLimit(groups, 3, async (group) => {
    if (Date.now() > deadline) throw new HttpError(504, 'discovery_deadline', 'Scoped event enrichment exceeded its time budget; partial rankings were discarded.');
    const requested = new Set(group);
    const query = new URLSearchParams({ tickers: group.join(','), with_nested_markets: 'true' });
    let cursor = '';
    let pages = 0;
    do {
      if (++pages > 5 || Date.now() > deadline) throw new HttpError(504, 'discovery_deadline', 'Event batch pagination exceeded its budget.');
      if (cursor) query.set('cursor', cursor);
      const result = await kalshi(`/events?${query}`, { deadlineMs: deadline });
      if (!Array.isArray(result.data.events)) throw new HttpError(502, 'upstream_schema', 'Scoped event response omitted events.');
      for (const event of result.data.events) {
        if (!requested.has(event.event_ticker)) continue;
        const base = baseMap.get(event.event_ticker);
        accumulator.consider(event, seriesMap.get(event.series_ticker) || base?._seriesEntry);
      }
      cursor = result.data.cursor || '';
    } while (cursor);
  });
  const missingOpen = [...eventMap.keys()].filter((id) => !accumulator.processed.has(id));
  if (missingOpen.length) throw new HttpError(502, 'discovery_incomplete', `${missingOpen.length} in-scope open events were not returned by scoped enrichment; partial rankings were discarded.`);
  return { ...accumulator.finalize(), batchCount: groups.length };
}

export async function scanNestedOpenEvents(seriesMap, unresolved, deadline) {
  const unresolvedIds = new Set(unresolved.map((event) => event.event_ticker));
  const accumulator = createEventAccumulator(unresolvedIds);
  const openScopeIds = new Set();
  const pages = await scanAllPages('/events', { limit: '200', status: 'open', with_nested_markets: 'true' }, 'events', {
    maxPages: 300, deadline,
    onPage: async (events) => {
      for (const event of events) {
        if (/^KX(?:MVE|RFQ)/i.test(event.event_ticker || '')) continue;
        const seriesEntry = seriesMap.get(event.series_ticker);
        if (!seriesEntry) continue;
        openScopeIds.add(event.event_ticker);
        accumulator.consider(event, seriesEntry);
      }
    },
  });
  // Only prior leaders absent from the open stream need targeted closed-state
  // enrichment to reach determination/finalization.
  const closedUnresolved = unresolved.filter((event) => !openScopeIds.has(event.event_ticker));
  const closedEvaluation = closedUnresolved.length
    ? await evaluateEventUniverse(new Map(), closedUnresolved, seriesMap, deadline)
    : { retained: new Map(), enrichedCount: 0, nestedMarkets: 0, batchCount: 0 };
  for (const [id, event] of closedEvaluation.retained) accumulator.watchlist.set(id, event);
  const result = accumulator.finalize();
  result.enrichedCount += closedEvaluation.enrichedCount;
  result.nestedMarkets += closedEvaluation.nestedMarkets;
  return {
    ...result,
    openEventsScanned: pages.count, openEventPages: pages.pages,
    inScopeOpenEvents: openScopeIds.size,
    closedFollowupBatches: closedEvaluation.batchCount,
  };
}

function assertOfficialSnapshotUrl(value, allowedOrigins) {
  const url = safeHttpUrl(value);
  if (!url || !allowedOrigins.includes(new URL(url).origin)) throw new HttpError(502, 'snapshot_source_invalid', 'Actions artifact contains a non-official source URL.');
  return url;
}

export function validateActionsSnapshot(snapshot, contractPayload, nowMs = Date.now()) {
  if (snapshot?.schema_version !== 1 || snapshot?.meta?.complete_scan !== true || contractPayload?.complete_scan !== true) {
    throw new HttpError(502, 'snapshot_incomplete', 'Actions snapshot is missing or incomplete.');
  }
  const generatedMs = Date.parse(snapshot.meta.generated_at);
  if (!Number.isFinite(generatedMs) || generatedMs > nowMs + 300_000 || nowMs - generatedMs > 2 * 3_600_000) {
    throw new HttpError(502, 'snapshot_stale', 'Actions snapshot timestamp is outside the two-hour verification window.');
  }
  if (!Array.isArray(snapshot.events) || !snapshot.events.length || snapshot.events.length > 25 || !Array.isArray(snapshot.series)) {
    throw new HttpError(502, 'snapshot_shape', 'Actions snapshot leader/series shape is invalid.');
  }
  for (const series of snapshot.series) {
    assertTicker(series.ticker);
    if (!TOPIC_MAP[series.topic]) throw new HttpError(502, 'snapshot_series_invalid', 'Invalid series topic in Actions artifact.');
    assertOfficialSnapshotUrl(series.source_url, ['https://external-api.demo.kalshi.co']);
  }
  const eventMap = new Map();
  const ranks = new Set();
  for (const event of snapshot.events) {
    assertTicker(event.event_ticker); assertTicker(event.series_ticker);
    if (!TOPIC_MAP[event.topic] || !Number.isInteger(event.topic_rank) || event.topic_rank < 1 || event.topic_rank > 5) {
      throw new HttpError(502, 'snapshot_topic_invalid', 'Actions event topic/rank is invalid.');
    }
    const rankKey = `${event.topic}:${event.topic_rank}`;
    if (ranks.has(rankKey) || eventMap.has(event.event_ticker)) throw new HttpError(502, 'snapshot_duplicate', 'Duplicate event/rank in Actions snapshot.');
    ranks.add(rankKey);
    assertOfficialSnapshotUrl(event.source_url, ['https://external-api.demo.kalshi.co']);
    assertOfficialSnapshotUrl(event.website_url, ['https://demo.kalshi.co']);
    eventMap.set(event.event_ticker, event);
  }
  const allRows = [];
  const quoteTickers = new Set();
  for (const [eventTicker, rows] of Object.entries(contractPayload.contracts || {})) {
    const event = eventMap.get(eventTicker);
    if (!event || !Array.isArray(rows) || !rows.length) throw new HttpError(502, 'snapshot_contracts_invalid', 'Contract group does not match a ranked event.');
    for (const row of rows) {
      if (row.ticker !== assertTicker(row.ticker) || row.event_ticker !== eventTicker || row.topic !== event.topic || !validBinaryMarket(row)) {
        throw new HttpError(502, 'snapshot_market_invalid', 'Invalid child market in Actions artifact.');
      }
      assertOfficialSnapshotUrl(row.source_url, ['https://external-api.demo.kalshi.co']);
      assertOfficialSnapshotUrl(row.website_url, ['https://demo.kalshi.co']);
      const quote = quoteOf(row), activity = marketActivity(row);
      if ((quote.mark === null) !== (row.mark_dollars === null) || (quote.mark !== null && Math.abs(quote.mark - Number(row.mark_dollars)) > 0.00001)) {
        throw new HttpError(502, 'snapshot_quote_mismatch', `Quote mismatch for ${row.ticker}.`);
      }
      if (activity.dollar_volume_24h !== null && Math.abs(activity.dollar_volume_24h - Number(row.dollar_volume_24h)) > 0.001) {
        throw new HttpError(502, 'snapshot_activity_mismatch', `Activity mismatch for ${row.ticker}.`);
      }
      if (row.is_quote_tracked) quoteTickers.add(row.ticker);
      allRows.push(row);
    }
    const expected = eventActivity(rows);
    for (const key of ['dollar_volume_24h', 'lifetime_dollar_volume', 'volume_24h_fp']) {
      if (expected[key] !== null && Math.abs(expected[key] - Number(event[key])) > 0.01) {
        throw new HttpError(502, 'snapshot_event_total_mismatch', `Event ${eventTicker} total does not match its child markets.`);
      }
    }
  }
  const publishedQuoteTickers = new Set((snapshot.markets || []).map((row) => row.ticker));
  if (quoteTickers.size !== publishedQuoteTickers.size || [...quoteTickers].some((ticker) => !publishedQuoteTickers.has(ticker)) || quoteTickers.size > MAX_QUOTE_TICKERS) {
    throw new HttpError(502, 'snapshot_quote_set_mismatch', 'Published quote set does not match full contract flags.');
  }
  return { eventMap, allRows, quoteTickers };
}

async function fetchActionsArtifact(filename) {
  if (!['live-markets.json', 'live-contracts.json'].includes(filename)) throw new HttpError(400, 'invalid_artifact', 'Invalid artifact name.');
  const ref = env('Z7_STATIC_RELEASE_REF') || 'main';
  if (!/^(?:main|[0-9a-f]{40})$/.test(ref)) throw new HttpError(500, 'invalid_release_ref', 'Z7_STATIC_RELEASE_REF must be main or a full commit SHA.');
  const url = `https://raw.githubusercontent.com/itchywonton558-del/Zencoryx1/${ref}/docs/terminal/data/${filename}?cache_bust=${Math.floor(Date.now() / 300000)}`;
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new HttpError(502, 'actions_artifact_unavailable', `Actions artifact ${filename} returned HTTP ${response.status} for ${ref.slice(0, 10)}.`);
  const text = await response.text();
  if (text.length > 12_000_000) throw new HttpError(502, 'actions_artifact_too_large', `${filename} exceeds the slim ingestion limit.`);
  try { return JSON.parse(text); } catch { throw new HttpError(502, 'actions_artifact_invalid_json', `${filename} is not valid JSON.`); }
}

async function ingestActionsDiscovery() {
  const started = Date.now();
  const deadline = started + 100_000;
  const leaseOwner = crypto.randomUUID();
  if (!(await dbRpc('z7_claim_job_v2', { p_owner: leaseOwner, p_name: 'discover', p_ttl_seconds: 180 }))) {
    return { skipped: true, reason: 'discover lease is active' };
  }
  const progress = { complete_scan: false, phase: 'fetching_actions_artifact' };
  try {
    const [snapshot, contractPayload, existingEvents, openPositions] = await Promise.all([
      fetchActionsArtifact('live-markets.json'),
      fetchActionsArtifact('live-contracts.json'),
      dbAll('z7_events', 'is_tracked=eq.true&select=*', { maxRows: 1000 }),
      dbAll('z7_sim_trades', 'status=eq.open&select=ticker', { maxRows: 1000 }),
    ]);
    const validated = validateActionsSnapshot(snapshot, contractPayload);
    Object.assign(progress, {
      phase: 'resolution_followup', artifact_generated_at: snapshot.meta.generated_at,
      open_events_scanned: snapshot.meta.open_events_scanned,
      in_scope_open_events: snapshot.meta.in_scope_open_events,
      nested_markets_evaluated: snapshot.meta.nested_markets_evaluated,
    });
    const existingMap = new Map(existingEvents.map((event) => [event.event_ticker, event]));
    const unresolvedMissing = existingEvents.filter((event) => !event.all_finalized_at && !validated.eventMap.has(event.event_ticker));
    const eventRows = [...snapshot.events];
    const marketRows = [...validated.allRows];
    if (unresolvedMissing.length) {
      const universe = await loadSeriesUniverse(deadline);
      const followup = await evaluateEventUniverse(new Map(), unresolvedMissing, universe.map, deadline);
      const pinned = new Set(openPositions.map((row) => row.ticker));
      const observedAt = new Date().toISOString();
      for (const event of followup.retained.values()) {
        const existing = existingMap.get(event.event_ticker);
        eventRows.push(eventRow(event, event._markets, null, true, existing, observedAt));
        for (const market of event._markets) marketRows.push(marketRow(market, event, event._series, pinned.has(market.ticker), observedAt));
      }
      progress.closed_followup_events = followup.retained.size;
    }
    await dbUpsert('z7_series', snapshot.series, 'ticker');
    await dbUpsert('z7_events', eventRows, 'event_ticker');
    await dbRequest('z7_markets', { method: 'PATCH', query: 'is_quote_tracked=eq.true', body: { is_quote_tracked: false }, prefer: 'return=minimal' });
    await dbUpsert('z7_markets', marketRows, 'ticker');
    const retainedIds = new Set(eventRows.filter((row) => row.is_tracked).map((row) => row.event_ticker));
    for (const event of existingEvents.filter((row) => !retainedIds.has(row.event_ticker))) {
      await dbRequest('z7_events', {
        method: 'PATCH', query: `event_ticker=eq.${encodeURIComponent(event.event_ticker)}`,
        body: { is_tracked: false, topic_rank: null, tracking_stopped_at: new Date().toISOString() }, prefer: 'return=minimal',
      });
    }
    progress.phase = 'replay';
    const backtests = await refreshBacktests();
    const summary = {
      mode: 'discover', complete_scan: true, discovery_method: 'github_actions_slim_ingest',
      artifact_generated_at: snapshot.meta.generated_at,
      series_catalog_count: snapshot.meta.series_catalog_count,
      series_cataloged_at: snapshot.meta.series_cataloged_at,
      open_events_scanned: snapshot.meta.open_events_scanned,
      open_event_pages: snapshot.meta.open_event_pages,
      in_scope_open_events: snapshot.meta.in_scope_open_events,
      nested_markets_evaluated: snapshot.meta.nested_markets_evaluated,
      candidate_events_per_topic: snapshot.meta.candidate_events_per_topic,
      persisted_events: eventRows.length, persisted_markets: marketRows.length,
      quote_ticker_count: validated.quoteTickers.size,
      closed_followup_events: progress.closed_followup_events || 0,
      backtests, duration_ms: Date.now() - started,
      leaders: snapshot.events.map((event) => ({
        event_ticker: event.event_ticker, title: event.title, market_count: event.market_count,
        dollar_volume_24h: event.dollar_volume_24h, lifetime_dollar_volume: event.lifetime_dollar_volume,
        source_url: event.source_url, website_url: event.website_url,
      })),
    };
    await dbRpc('z7_finish_job_v2', { p_owner: leaseOwner, p_name: 'discover', p_duration_ms: summary.duration_ms, p_error: null, p_metadata: summary });
    return summary;
  } catch (error) {
    await dbRpc('z7_finish_job_v2', { p_owner: leaseOwner, p_name: 'discover', p_duration_ms: Date.now() - started, p_error: String(error.message).slice(0, 800), p_metadata: progress });
    throw error;
  }
}

export async function discoverOpenEvents() {
  if (env('Z7_DISCOVERY_MODE') === 'edge_scan') return discoverOpenEventsEdgeScan();
  return ingestActionsDiscovery();
}

async function discoverOpenEventsEdgeScan() {
  const started = Date.now();
  const leaseOwner = crypto.randomUUID();
  const deadline = started + 100_000;
  if (!(await dbRpc('z7_claim_job_v2', { p_owner: leaseOwner, p_name: 'discover', p_ttl_seconds: 180 }))) {
    return { skipped: true, reason: 'discover lease is active' };
  }
  let summary;
  const progress = { complete_scan: false, phase: 'claiming' };
  try {
    const observedAt = new Date().toISOString();
    const existingEvents = await dbAll('z7_events', 'is_tracked=eq.true&select=*', { maxRows: 1000 });
    const existingMap = new Map(existingEvents.map((event) => [event.event_ticker, event]));
    const unresolved = existingEvents.filter((event) => !event.all_finalized_at);
    // Sequential scans plus upstreamSlot avoid bursting into the shared demo
    // rate budget used by other read-only sessions. The official series catalog
    // is cached for six hours; open events and markets are always fully scanned.
    Object.assign(progress, { phase: 'loading_series', prior_unresolved: unresolved.length });
    const universe = await loadSeriesUniverse(deadline);
    Object.assign(progress, { phase: 'nested_open_event_stream', series_cache_used: universe.cacheUsed });
    const seriesMap = universe.map;
    const topicSeriesCounts = Object.fromEntries(TOPICS.map((topic) => [topic.slug, 0]));
    for (const { classification } of seriesMap.values()) topicSeriesCounts[classification.topic] += 1;
    // One complete official nested-event stream avoids both the >120,000 raw
    // market download and thousands of per-event requests. Non-leaders are
    // released page by page; closed prior leaders get targeted follow-up only.
    const evaluation = await scanNestedOpenEvents(seriesMap, unresolved, deadline);
    Object.assign(progress, {
      phase: 'persisting', open_events_scanned: evaluation.openEventsScanned,
      open_event_pages: evaluation.openEventPages, in_scope_open_events: evaluation.inScopeOpenEvents,
      nested_markets_evaluated: evaluation.nestedMarkets,
    });
    const ranked = evaluation.ranked;
    const enriched = evaluation.retained;
    const perTopicCandidates = evaluation.perTopicCandidates;
    const selectedIds = new Set(enriched.keys());

    const rankById = new Map();
    for (const [topic, rows] of Object.entries(ranked)) {
      rows.forEach(({ event }, index) => rankById.set(event.event_ticker, { topic, rank: index + 1 }));
    }
    const selectedEvents = [...selectedIds].map((id) => enriched.get(id)).filter(Boolean);
    const websiteTargets = selectedEvents.filter((event) => rankById.has(event.event_ticker));
    await mapLimit(websiteTargets, 8, async (event) => {
      if (Date.now() > deadline) throw new HttpError(504, 'discovery_deadline', 'Website verification exceeded the discovery budget.');
      event._website = await canonicalWebsite(event);
    });

    const openPositions = await dbAll('z7_sim_trades', 'status=eq.open&select=ticker', { maxRows: 1000 });
    const pinnedTickers = new Set(openPositions.map((row) => row.ticker));
    const eventRows = [];
    const marketRows = [];
    let quoteTickerCount = 0;
    for (const event of selectedEvents) {
      const rankInfo = rankById.get(event.event_ticker);
      const existing = existingMap.get(event.event_ticker);
      const row = eventRow(event, event._markets, rankInfo?.rank ?? null, selectedIds.has(event.event_ticker), existing, observedAt);
      eventRows.push(row);
      const sortedMarkets = [...event._markets].sort((a, b) => (finite(b.volume_24h_fp) || 0) - (finite(a.volume_24h_fp) || 0));
      const leaders = new Set(sortedMarkets.slice(0, MARKETS_PER_EVENT).map((market) => market.ticker));
      for (const market of sortedMarkets) {
        const quoteTracked = (rankInfo && market.status === 'active' && leaders.has(market.ticker) && quoteTickerCount < MAX_QUOTE_TICKERS) || pinnedTickers.has(market.ticker);
        if (quoteTracked) quoteTickerCount += 1;
        marketRows.push(marketRow(market, event, event._series, quoteTracked, observedAt));
      }
    }

    await dbUpsert('z7_events', eventRows, 'event_ticker');
    // Clear stale quote flags before setting the new complete tracked set.
    await dbRequest('z7_markets', { method: 'PATCH', query: 'is_quote_tracked=eq.true', body: { is_quote_tracked: false }, prefer: 'return=minimal' });
    await dbUpsert('z7_markets', marketRows, 'ticker');
    const retainedIds = new Set(eventRows.filter((row) => row.is_tracked).map((row) => row.event_ticker));
    const obsolete = existingEvents.filter((event) => !retainedIds.has(event.event_ticker));
    for (const event of obsolete) {
      await dbRequest('z7_events', {
        method: 'PATCH', query: `event_ticker=eq.${encodeURIComponent(event.event_ticker)}`,
        body: { is_tracked: false, topic_rank: null, tracking_stopped_at: observedAt }, prefer: 'return=minimal',
      });
    }

    const backtests = await refreshBacktests();
    summary = {
      mode: 'discover', complete_scan: true, duration_ms: Date.now() - started,
      series_catalog_count: universe.totalCount, series_cataloged_at: universe.catalogedAt,
      series_cache_used: universe.cacheUsed, series_refresh_warning: universe.staleAfterRefreshError || null,
      in_scope_series: topicSeriesCounts,
      discovery_method: 'nested_open_event_stream',
      open_events_scanned: evaluation.openEventsScanned, open_event_pages: evaluation.openEventPages,
      closed_followup_batches: evaluation.closedFollowupBatches, nested_markets_evaluated: evaluation.nestedMarkets,
      in_scope_open_events: evaluation.inScopeOpenEvents, in_scope_active_markets: evaluation.activeMarkets,
      candidate_events_per_topic: perTopicCandidates, enriched_events: evaluation.enrichedCount,
      quote_ticker_count: quoteTickerCount, backtests,
      leaders: Object.fromEntries(Object.entries(ranked).map(([topic, rows]) => [topic, rows.map(({ event, activity }) => ({
        event_ticker: event.event_ticker, title: event.title, market_count: event._markets.length,
        dollar_volume_24h: activity.dollar_volume_24h, lifetime_dollar_volume: activity.lifetime_dollar_volume,
        source_url: eventSource(event.event_ticker), website_url: event._website,
      }))])),
    };
    await dbRpc('z7_finish_job_v2', { p_owner: leaseOwner, p_name: 'discover', p_duration_ms: summary.duration_ms, p_error: null, p_metadata: summary });
    return summary;
  } catch (error) {
    await dbRpc('z7_finish_job_v2', { p_owner: leaseOwner, p_name: 'discover', p_duration_ms: Date.now() - started, p_error: String(error.message).slice(0, 800), p_metadata: progress });
    throw error;
  }
}

async function refreshBacktests() {
  const replayCutoff = encodeURIComponent(new Date(Date.now() - 2 * 3_600_000).toISOString());
  const ticks = (await dbAll('z7_ticks', `observed_at=gte.${replayCutoff}&order=observed_at.desc&select=ticker,observed_at,last_price_dollars,yes_bid_dollars,yes_ask_dollars,volume_24h_fp,dollar_volume_24h`, { maxRows: 5000, allowPartial: true })).reverse();
  if (ticks.length < 50 || Date.parse(ticks[ticks.length - 1].observed_at) - Date.parse(ticks[0].observed_at) < SWING_WINDOW_MS) {
    return { status: 'warming_up', tick_count: ticks.length, required_ticks: 50, required_span_seconds: 300 };
  }
  const marketRows = await dbAll('z7_markets', 'select=ticker,event_ticker,series_ticker,topic,title,close_time,volume_fp,open_interest_fp,notional_value_dollars,yes_bid_size_fp,yes_ask_size_fp,fee_multiplier', { maxRows: 10_000 });
  const markets = Object.fromEntries(marketRows.map((market) => [market.ticker, market]));
  const usableTicks = ticks.filter((tick) => markets[tick.ticker]);
  const output = [];
  for (const strategy of Object.keys(STRATEGIES)) {
    const result = runBacktest({ strategy, ticks: usableTicks, markets });
    const { closed_trades, open_trade_count, ...row } = result;
    if (!row.data_start || !row.data_end) continue;
    await dbRequest('z7_backtests', {
      method: 'POST',
      body: { ...row, source_url: OFFICIAL_SOURCES.markets },
      prefer: 'return=minimal',
    });
    output.push({ strategy, tick_count: row.tick_count, trade_count: row.trade_count, closed_trade_count: row.closed_trade_count, realized_pnl: row.realized_pnl });
  }
  return { status: 'complete', strategies: output };
}

async function latestTradeJump(market, nowMs) {
  const candidate = swingBetween(market.previous_price_dollars, market.last_price_dollars);
  if (!candidate) return null;
  const result = await kalshi(`/markets/trades?ticker=${encodeURIComponent(market.ticker)}&limit=2`);
  const trades = Array.isArray(result.data.trades) ? result.data.trades : [];
  if (trades.length >= 2) {
    const [latest, previous] = trades;
    const exact = swingBetween(previous.yes_price_dollars, latest.yes_price_dollars);
    const tradeMs = Date.parse(latest.created_time);
    if (exact && Number.isFinite(tradeMs) && nowMs - tradeMs <= 600_000 && nowMs - tradeMs >= -60_000) {
      return {
        ...exact,
        baseline_at: previous.created_time,
        observed_at: latest.created_time,
        window_seconds: Math.max(0, (tradeMs - Date.parse(previous.created_time)) / 1000),
        source_url: result.source,
      };
    }
    return null;
  }
  // A single first trade can have previous_price_dollars without two returned
  // rows. Do not invent a timestamp or emit an old cached jump as a live alert.
  return null;
}

function swingRow(marketRecord, market, event, series, jump, method, observedAt) {
  const model = scoreSwingCandidate(market, jump, Date.parse(observedAt));
  return {
    row: {
      ticker: market.ticker,
      event_ticker: event.event_ticker,
      topic: event.topic || event._topic,
      detection_method: method,
      baseline_at: jump.baseline_at,
      observed_at: jump.observed_at || observedAt,
      window_seconds: jump.window_seconds ?? null,
      from_price: jump.from_price,
      to_price: jump.to_price,
      delta: jump.delta,
      direction: jump.direction,
      model_score: model.score,
      model_components: model.components,
      model_liked: model.model_liked,
      model_version: model.model_version,
      candidate_side: model.candidate_side,
      candidate_entry: model.candidate_entry,
      gross_payoff_roi: model.gross_payoff_roi,
      expected_roi: null,
      context_links: contextLinks({ ...event, _website: event.website_url }, series),
      causality_verified: false,
      source_url: jump.source_url || marketSource(market.ticker),
      event_source_url: eventSource(event.event_ticker),
      website_url: event.website_url || seriesWebsite(event.series_ticker),
    },
    model,
    jump,
    marketRecord,
  };
}

export async function collectQuotes() {
  const started = Date.now();
  const leaseOwner = crypto.randomUUID();
  if (!(await dbRpc('z7_claim_job_v2', { p_owner: leaseOwner, p_name: 'quotes', p_ttl_seconds: 50 }))) return { skipped: true, reason: 'quotes lease is active' };
  try {
    const observedAt = new Date().toISOString();
    const nowMs = Date.now();
    const tracked = await dbAll('z7_markets', 'is_quote_tracked=eq.true&select=*&order=dollar_volume_24h.desc', { maxRows: MAX_QUOTE_TICKERS });
    if (!tracked.length) {
      const empty = { mode: 'quotes', tracked: 0, need_discovery: true, duration_ms: Date.now() - started };
      await dbRpc('z7_finish_job_v2', { p_owner: leaseOwner, p_name: 'quotes', p_duration_ms: empty.duration_ms, p_error: null, p_metadata: empty });
      return empty;
    }
    const [events, seriesRows, states, openTrades] = await Promise.all([
      dbAll('z7_events', `event_ticker=in.(${[...new Set(tracked.map((row) => row.event_ticker))].join(',')})&select=*`, { maxRows: 1000 }),
      dbAll('z7_series', `ticker=in.(${[...new Set(tracked.map((row) => row.series_ticker))].join(',')})&select=*`, { maxRows: 1000 }),
      dbAll('z7_swing_state', 'select=*', { maxRows: 5000 }),
      dbAll('z7_sim_trades', 'status=eq.open&select=*', { maxRows: 1000 }),
    ]);
    const eventMap = new Map(events.map((row) => [row.event_ticker, row]));
    const seriesMap = new Map(seriesRows.map((row) => [row.ticker, row]));
    const stateMap = new Map(states.map((row) => [row.ticker, row]));
    const openByTicker = new Map();
    for (const trade of openTrades) {
      if (!openByTicker.has(trade.ticker)) openByTicker.set(trade.ticker, []);
      openByTicker.get(trade.ticker).push(trade);
    }
    const openCountByStrategy = {};
    for (const trade of openTrades) openCountByStrategy[trade.strategy] = (openCountByStrategy[trade.strategy] || 0) + 1;

    const fresh = [];
    for (const group of chunks(tracked.map((row) => row.ticker), 40)) {
      const result = await kalshi(`/markets?tickers=${encodeURIComponent(group.join(','))}`);
      for (const market of result.data.markets || []) if (validBinaryMarket(market)) fresh.push(market);
    }
    const freshMap = new Map(fresh.map((market) => [market.ticker, market]));
    const tickRows = [];
    const updatedMarkets = [];
    const stateRows = [];
    const swingCandidates = [];
    const simUpdates = [];
    const exitedNow = new Set();

    for (const prior of tracked) {
      const market = freshMap.get(prior.ticker);
      if (!market) continue;
      const event = eventMap.get(prior.event_ticker);
      const series = seriesMap.get(prior.series_ticker);
      if (!event) continue;
      const quote = quoteOf(market);
      const activity = marketActivity(market);
      const unchanged = ((prior.mark_dollars === null && quote.mark === null) || Number(prior.mark_dollars) === quote.mark) &&
        Number(prior.last_price_dollars || 0) === (quote.swing_price || 0) &&
        Number(prior.yes_bid_dollars || 0) === (quote.yes_bid || 0) &&
        Number(prior.yes_ask_dollars || 0) === (quote.yes_ask || 0) &&
        Number(prior.volume_24h_fp || 0) === (activity.volume_24h_fp || 0) &&
        prior.status === market.status && (prior.result || null) === (market.result || null);
      if (!unchanged) {
        tickRows.push({
          ticker: market.ticker, observed_at: observedAt,
          mark_dollars: quote.mark, mark_basis: quote.mark_basis,
          last_price_dollars: quote.swing_price,
          previous_price_dollars: finite(market.previous_price_dollars),
          yes_bid_dollars: quote.yes_bid, yes_ask_dollars: quote.yes_ask,
          volume_24h_fp: activity.volume_24h_fp, dollar_volume_24h: activity.dollar_volume_24h,
          source_url: marketSource(market.ticker),
        });
      }
      updatedMarkets.push(marketRow(market, event, series, true, observedAt));

      for (const trade of openByTicker.get(market.ticker) || []) {
        const exit = evaluatePaperExit(trade, market, observedAt);
        if (!exit) continue;
        const realized = paperPnl(trade, exit.exit_price, exit.fee);
        simUpdates.push({ id: trade.id, values: {
          exit_price: exit.exit_price, exit_fee_estimate: exit.fee || 0, closed_at: exit.at,
          exit_reason: exit.reason, realized_pnl: realized, status: exit.resolved ? 'resolved' : 'closed',
        } });
        openCountByStrategy[trade.strategy] = Math.max(0, (openCountByStrategy[trade.strategy] || 1) - 1);
        exitedNow.add(`${trade.strategy}:${trade.ticker}`);
      }

      let hasOfficialJump = false;
      if (quote.swing_ticks && Number(prior.last_price_dollars || 0) !== quote.swing_price) {
        const officialJump = await latestTradeJump(market, nowMs);
        if (officialJump) {
          hasOfficialJump = true;
          swingCandidates.push(swingRow(prior, market, event, series, officialJump, 'official_previous_trade', observedAt));
        }
      }

      if (quote.swing_ticks) {
        let state = stateMap.get(market.ticker);
        if (!state) {
          state = { ticker: market.ticker, anchor_price_ticks: quote.swing_ticks, anchor_at: observedAt, last_seen_trade_ticks: quote.swing_ticks, last_alert_at: null, updated_at: observedAt };
          stateRows.push(state);
          stateMap.set(market.ticker, state);
        } else if (Number(state.last_seen_trade_ticks) !== quote.swing_ticks) {
          let anchorTicks = Number(state.anchor_price_ticks);
          let anchorAt = state.anchor_at;
          let lastAlertAt = state.last_alert_at ?? null;
          if (nowMs - Date.parse(anchorAt) > SWING_WINDOW_MS) {
            anchorTicks = Number(state.last_seen_trade_ticks);
            anchorAt = observedAt;
          }
          const rolling = swingBetween(anchorTicks / 10_000, quote.swing_price);
          if (rolling) {
            if (!hasOfficialJump) {
              swingCandidates.push(swingRow(prior, market, event, series, {
                ...rolling, baseline_at: anchorAt, observed_at: observedAt,
                window_seconds: Math.max(0, (nowMs - Date.parse(anchorAt)) / 1000),
              }, 'rolling_last_trade', observedAt));
            }
            state = { ticker: market.ticker, anchor_price_ticks: quote.swing_ticks, anchor_at: observedAt, last_seen_trade_ticks: quote.swing_ticks, last_alert_at: observedAt, updated_at: observedAt };
          } else {
            // PGRST102: every row in one bulk POST must carry the same key set. The row read
            // from PostgREST had `updated_at` while the other branches did not, so a batch
            // containing both an update and an insert was rejected. All three branches now
            // emit exactly these six columns.
            state = { ticker: market.ticker, anchor_price_ticks: anchorTicks, anchor_at: anchorAt, last_seen_trade_ticks: quote.swing_ticks, last_alert_at: lastAlertAt, updated_at: observedAt };
          }
          stateRows.push(state);
          stateMap.set(market.ticker, state);
        }
      }
    }

    if (tickRows.length) await dbUpsert('z7_ticks', tickRows, 'ticker,observed_at', { ignore: true });
    if (updatedMarkets.length) await dbUpsert('z7_markets', updatedMarkets, 'ticker');
    if (stateRows.length) await dbUpsert('z7_swing_state', stateRows, 'ticker');
    for (const update of simUpdates) {
      await dbRequest('z7_sim_trades', { method: 'PATCH', query: `id=eq.${update.id}`, body: update.values, prefer: 'return=minimal' });
    }

    let alertsInserted = 0;
    let modelAlerts = 0;
    let simOpened = 0;
    const scheduledPositions = new Set();
    for (const candidate of swingCandidates) {
      const inserted = await dbUpsert('z7_swings', [candidate.row], 'ticker,detection_method,baseline_at,observed_at', { ignore: true, returning: true });
      const alert = inserted[0];
      if (!alert) continue;
      alertsInserted += 1;
      if (alert.model_liked) modelAlerts += 1;
      const market = freshMap.get(alert.ticker);
      const orders = strategyOrdersForSwing(market, candidate.jump, candidate.model, observedAt);
      const tradeRows = [];
      for (const order of orders) {
        const positionKey = `${order.strategy}:${alert.ticker}`;
        const alreadyOpen = (openByTicker.get(alert.ticker) || []).some((trade) => trade.strategy === order.strategy && !exitedNow.has(positionKey));
        if ((openCountByStrategy[order.strategy] || 0) >= 20 || exitedNow.has(positionKey) || alreadyOpen || scheduledPositions.has(positionKey)) continue;
        scheduledPositions.add(positionKey);
        const fee = takerFee(order.entry_price, order.quantity, updatedMarkets.find((row) => row.ticker === alert.ticker)?.fee_multiplier || 1) || 0;
        tradeRows.push({
          ...order, entry_fee_estimate: fee, topic: alert.topic, event_ticker: alert.event_ticker,
          ticker: alert.ticker, swing_id: alert.id, source_url: marketSource(alert.ticker),
        });
      }
      if (tradeRows.length) {
        const opened = await dbUpsert('z7_sim_trades', tradeRows, null, { ignore: true, returning: true });
        simOpened += opened.length;
        for (const trade of opened) openCountByStrategy[trade.strategy] = (openCountByStrategy[trade.strategy] || 0) + 1;
      }
    }
    const summary = {
      mode: 'quotes', tracked: tracked.length, received: fresh.length, ticks_inserted: tickRows.length,
      alerts_inserted: alertsInserted, model_alerts: modelAlerts, sim_opened: simOpened,
      sim_closed: simUpdates.length, duration_ms: Date.now() - started, observed_at: observedAt,
    };
    await dbRpc('z7_finish_job_v2', { p_owner: leaseOwner, p_name: 'quotes', p_duration_ms: summary.duration_ms, p_error: null, p_metadata: summary });
    return summary;
  } catch (error) {
    await dbRpc('z7_finish_job_v2', { p_owner: leaseOwner, p_name: 'quotes', p_duration_ms: Date.now() - started, p_error: String(error.message).slice(0, 800), p_metadata: {} });
    throw error;
  }
}

async function readDemoAccount() {
  const routes = [
    '/portfolio/balance',
    '/portfolio/positions?limit=100&count_filter=position',
    '/portfolio/orders?limit=100',
    '/portfolio/fills?limit=100',
    '/portfolio/settlements?limit=100',
  ];
  const results = await Promise.all(routes.map((route) => kalshi(route, { signed: true })));
  return {
    balance: results[0].data, positions: results[1].data, orders: results[2].data,
    fills: results[3].data, settlements: results[4].data,
    source_urls: results.map((result) => result.source),
  };
}

function orderCostGuard(payload) {
  const cost = Number(payload.count) * Number(payload.price);
  if (!Number.isFinite(cost) || cost <= 0 || cost > MAX_ORDER_COST) {
    throw new HttpError(403, 'risk_limit', `Order cost $${cost} exceeds the $${MAX_ORDER_COST.toFixed(2)} demo cap.`);
  }
  return cost;
}

export async function submitDemoOrder(candidate, strategy, clientOrderId) {
  const payload = {
    ticker: candidate.ticker,
    client_order_id: clientOrderId,
    side: 'bid',
    count: '1.00',
    price: Number(candidate.yes_ask_dollars).toFixed(4),
    time_in_force: 'immediate_or_cancel',
    self_trade_prevention_type: 'taker_at_cross',
    post_only: false,
    cancel_order_on_pause: true,
    reduce_only: false,
    exchange_index: -1,
  };
  const cost = orderCostGuard(payload);
  const intent = {
    client_order_id: clientOrderId, strategy, topic: candidate.topic,
    event_ticker: candidate.event_ticker, ticker: candidate.ticker,
    request_payload: payload, status: 'submitting', source_url: `${DEMO_BASE}/portfolio/events/orders`,
  };
  await dbRequest('z7_demo_orders', { method: 'POST', body: intent, prefer: 'return=minimal' });
  try {
    const result = await kalshi('/portfolio/events/orders', { method: 'POST', body: payload, signed: true });
    const order = result.data;
    const values = {
      order_id: order.order_id || null, response_payload: order, status: 'accepted',
      fill_count: finite(order.fill_count), remaining_count: finite(order.remaining_count),
      average_fill_price: finite(order.average_fill_price), average_fee_paid: finite(order.average_fee_paid),
      reconciled_at: new Date().toISOString(),
    };
    await dbRequest('z7_demo_orders', { method: 'PATCH', query: `client_order_id=eq.${encodeURIComponent(clientOrderId)}`, body: values, prefer: 'return=minimal' });
    return { submitted: true, client_order_id: clientOrderId, cost_cap: cost, order };
  } catch (error) {
    await dbRequest('z7_demo_orders', {
      method: 'PATCH', query: `client_order_id=eq.${encodeURIComponent(clientOrderId)}`,
      body: { status: error.status ? 'rejected' : 'reconcile_required', response_payload: { code: error.code || 'error', message: error.message } },
      prefer: 'return=minimal',
    });
    return { submitted: false, client_order_id: clientOrderId, error: { code: error.code, message: error.message } };
  }
}

async function eligibleFreshDemoCandidate(row) {
  if (!row || row.market_type !== 'binary' || row.status !== 'active' || !['gas', 'elections', 'culture', 'crypto', 'golf'].includes(row.topic)) return null;
  if (/^KX(?:MVE|RFQ)/i.test(row.ticker)) return null;
  if ((finite(row.volume_24h_fp) || 0) < 100) return null;
  if (Date.parse(row.close_time) - Date.now() < 300_000) return null;
  const result = await kalshi(`/markets/${encodeURIComponent(row.ticker)}`);
  const market = result.data.market;
  if (!validBinaryMarket(market) || market.status !== 'active') return null;
  const quote = quoteOf(market);
  const ask = priceTicks(market.yes_ask_dollars);
  if (!ask || ask < 500 || ask > 5000 || quote.spread === null || quote.spread > 0.05) return null;
  if ((finite(market.volume_24h_fp) || 0) < 100 || (finite(market.yes_ask_size_fp) || 0) < 1) return null;
  if (Date.parse(market.close_time) - Date.now() < 300_000) return null;
  return { ...row, ...market, ticker: row.ticker, topic: row.topic, event_ticker: row.event_ticker };
}

async function maybeExecuteDemo(balance) {
  if (env('DESK_DEMO_TRADING_ENABLED') !== 'true') return { enabled: false };
  if ((finite(balance?.balance_dollars) ?? 0) < 10) return { enabled: true, skipped: 'balance_guard' };
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const [today, existing] = await Promise.all([
    dbAll('z7_demo_orders', `submitted_at=gte.${encodeURIComponent(dayStart.toISOString())}&select=client_order_id,status`, { maxRows: 100 }),
    dbAll('z7_demo_orders', 'select=client_order_id,ticker,status&order=submitted_at.desc&limit=100', { maxRows: 100 }),
  ]);
  if (today.length >= MAX_ORDERS_PER_DAY) return { enabled: true, skipped: 'daily_order_cap', orders_today: today.length };
  const busyTickers = new Set(existing.filter((row) => ['submitting', 'resting', 'accepted'].includes(row.status)).map((row) => row.ticker));

  if (!existing.some((row) => row.client_order_id === 'z7-bootstrap-v2-001')) {
    const candidates = await dbAll('z7_markets', 'is_quote_tracked=eq.true&status=eq.active&order=dollar_volume_24h.desc&limit=60', { maxRows: 100 });
    for (const row of candidates) {
      if (busyTickers.has(row.ticker)) continue;
      const fresh = await eligibleFreshDemoCandidate(row);
      if (fresh) return { enabled: true, kind: 'v2_bounded_bootstrap', ...(await submitDemoOrder(fresh, 'official_v2_liquidity_probe', 'z7-bootstrap-v2-001')) };
    }
    return { enabled: true, skipped: 'no_liquid_in_scope_candidate' };
  }

  const cutoff = new Date(Date.now() - 120_000).toISOString();
  const signals = await dbAll('z7_swings', `model_liked=eq.true&candidate_side=eq.yes&observed_at=gte.${encodeURIComponent(cutoff)}&order=observed_at.desc&limit=10`, { maxRows: 20 });
  for (const signal of signals) {
    const clientId = `z7-swing-${signal.id}`;
    if (existing.some((row) => row.client_order_id === clientId) || busyTickers.has(signal.ticker)) continue;
    const rows = await dbAll('z7_markets', `ticker=eq.${encodeURIComponent(signal.ticker)}&select=*&limit=1`, { maxRows: 1 });
    const fresh = await eligibleFreshDemoCandidate(rows[0]);
    if (fresh && priceTicks(fresh.yes_ask_dollars) <= 4000) {
      return { enabled: true, kind: 'model_candidate', swing_id: signal.id, ...(await submitDemoOrder(fresh, 'execution_quality_v1_demo', clientId)) };
    }
  }
  return { enabled: true, skipped: 'no_new_actionable_signal', orders_today: today.length };
}

export async function collectAccount() {
  const started = Date.now();
  const leaseOwner = crypto.randomUUID();
  if (!(await dbRpc('z7_claim_job_v2', { p_owner: leaseOwner, p_name: 'account', p_ttl_seconds: 120 }))) return { skipped: true, reason: 'account lease is active' };
  try {
    let account = await readDemoAccount();
    const execution = await maybeExecuteDemo(account.balance);
    if (execution.submitted) account = await readDemoAccount();
    const existingOrders = await dbAll('z7_demo_orders', 'select=*&order=submitted_at.desc&limit=100', { maxRows: 100 });
    const upstreamOrders = Array.isArray(account.orders.orders) ? account.orders.orders : [];
    for (const local of existingOrders) {
      const remote = upstreamOrders.find((order) => (local.order_id && order.order_id === local.order_id) || order.client_order_id === local.client_order_id);
      if (!remote) continue;
      const fillCount = finite(remote.fill_count_fp) ?? finite(remote.fill_count) ?? finite(local.fill_count);
      const remaining = finite(remote.remaining_count_fp) ?? finite(remote.remaining_count) ?? finite(local.remaining_count);
      await dbRequest('z7_demo_orders', {
        method: 'PATCH', query: `client_order_id=eq.${encodeURIComponent(local.client_order_id)}`,
        body: {
          order_id: remote.order_id || local.order_id,
          status: remote.status || (Number(remaining) === 0 && Number(fillCount) > 0 ? 'executed' : local.status),
          fill_count: fillCount, remaining_count: remaining, reconciled_at: new Date().toISOString(),
        },
        prefer: 'return=minimal',
      });
    }
    await dbRequest('z7_account_snapshots', {
      method: 'POST',
      body: {
        environment: 'demo',
        balance_dollars: finite(account.balance.balance_dollars),
        portfolio_value_dollars: finite(account.balance.portfolio_value_dollars),
        balance_payload: account.balance, positions_payload: account.positions,
        orders_payload: account.orders, fills_payload: account.fills, settlements_payload: account.settlements,
        source_urls: account.source_urls,
      },
      prefer: 'return=minimal',
    });
    const summary = {
      mode: 'account', environment: 'demo', balance_dollars: finite(account.balance.balance_dollars),
      portfolio_value_dollars: finite(account.balance.portfolio_value_dollars),
      positions: account.positions.market_positions?.length || 0,
      orders: account.orders.orders?.length || 0, fills: account.fills.fills?.length || 0,
      settlements: account.settlements.settlements?.length || 0,
      execution, duration_ms: Date.now() - started,
    };
    await dbRpc('z7_finish_job_v2', { p_owner: leaseOwner, p_name: 'account', p_duration_ms: summary.duration_ms, p_error: null, p_metadata: summary });
    return summary;
  } catch (error) {
    await dbRpc('z7_finish_job_v2', { p_owner: leaseOwner, p_name: 'account', p_duration_ms: Date.now() - started, p_error: String(error.message).slice(0, 800), p_metadata: {} });
    throw error;
  }
}

function analyzeTrades(trades, marketRows) {
  const markets = new Map(marketRows.map((market) => [market.ticker, market]));
  const groups = new Map();
  const dimensions = [
    ['topic', (trade) => trade.topic],
    ['strategy', (trade) => trade.strategy],
    ['trade_type', (trade) => trade.trade_type],
  ];
  for (const [dimension, keyOf] of dimensions) {
    for (const trade of trades) {
      const key = keyOf(trade);
      const id = `${dimension}:${key}`;
      if (!groups.has(id)) groups.set(id, {
        dimension, key, trades: 0, open: 0, closed: 0, wins: null, win_rate: null,
        realized_pnl: 0, unrealized_pnl_after_estimated_fees: 0, closed_cost: 0,
        realized_roi: null, source_url: OFFICIAL_SOURCES.markets, source_urls: new Set(),
      });
      const group = groups.get(id);
      group.trades += 1;
      group.source_urls.add(trade.source_url);
      if (trade.status === 'open') {
        group.open += 1;
        const market = markets.get(trade.ticker);
        const exit = market ? liquidationPrice(market, trade.side) : null;
        if (exit !== null) {
          const exitFee = takerFee(exit, trade.quantity, market.fee_multiplier || 1) || 0;
          group.unrealized_pnl_after_estimated_fees += paperPnl(trade, exit, exitFee);
        }
      } else if (trade.realized_pnl !== null) {
        group.closed += 1;
        group.realized_pnl += Number(trade.realized_pnl);
        group.closed_cost += Number(trade.quantity) * Number(trade.entry_price) + Number(trade.entry_fee_estimate || 0);
      }
    }
  }
  return [...groups.values()].map((group) => {
    if (group.closed) {
      group.wins = trades.filter((trade) => trade[group.dimension] === group.key && trade.status !== 'open' && Number(trade.realized_pnl) > 0).length;
      group.win_rate = group.wins / group.closed;
      group.realized_roi = group.closed_cost > 0 ? group.realized_pnl / group.closed_cost : null;
    }
    return { ...group, source_urls: [...group.source_urls].slice(0, 20) };
  });
}

function publicAccount(snapshot) {
  if (!snapshot) return { connected: false, environment: 'demo' };
  const pick = (rows, fields) => (Array.isArray(rows) ? rows : []).slice(0, 50).map((row) => Object.fromEntries(fields.filter((field) => row[field] !== undefined).map((field) => [field, row[field]])));
  return {
    connected: true,
    environment: 'demo',
    captured_at: snapshot.captured_at,
    balance_dollars: snapshot.balance_dollars,
    portfolio_value_dollars: snapshot.portfolio_value_dollars,
    updated_ts: snapshot.balance_payload?.updated_ts ?? null,
    positions: pick(snapshot.positions_payload?.market_positions, ['ticker', 'position_fp', 'market_exposure_dollars', 'realized_pnl_dollars', 'fees_paid_dollars', 'total_traded_dollars', 'last_updated_ts']),
    orders: pick(snapshot.orders_payload?.orders, ['order_id', 'client_order_id', 'ticker', 'status', 'side', 'yes_price_dollars', 'fill_count_fp', 'remaining_count_fp', 'created_time', 'last_update_time']),
    fills: pick(snapshot.fills_payload?.fills, ['fill_id', 'order_id', 'ticker', 'side', 'count_fp', 'yes_price_dollars', 'fee_cost', 'created_time', 'is_taker']),
    settlements: pick(snapshot.settlements_payload?.settlements, ['ticker', 'event_ticker', 'market_result', 'yes_count_fp', 'no_count_fp', 'revenue_dollars', 'fee_cost', 'value_dollars', 'settled_time']),
    source_urls: snapshot.source_urls,
  };
}

// Account-scoped job rows (name "account": balance/positions/orders/fills/execution counts)
// are signed demo-account data (F-45-01) and are omitted from /snapshot for ungated callers.
const ACCOUNT_JOB_NAMES = new Set(['account']);

function publicJobs(jobs) {
  return (Array.isArray(jobs) ? jobs : []).filter((job) => !(job && typeof job === 'object' && ACCOUNT_JOB_NAMES.has(job.name)));
}

async function snapshot(reqUrl, { allowAccount = false } = {}) {
  const topic = String(reqUrl.searchParams.get('topic') || 'all');
  if (topic !== 'all' && !TOPIC_MAP[topic]) throw new HttpError(400, 'invalid_topic', 'Unknown topic.');
  const topicFilter = topic === 'all' ? '' : `&topic=eq.${encodeURIComponent(topic)}`;
  const [events, markets, swings, modelSwings, trades, resolutions, flags, jobs, backtests, accounts, demoOrders] = await Promise.all([
    dbAll('z7_events', `is_tracked=eq.true${topicFilter}&select=*&order=topic.asc,dollar_volume_24h.desc&limit=200`, { maxRows: 300 }),
    dbAll('z7_markets', `is_quote_tracked=eq.true${topicFilter}&select=*&order=dollar_volume_24h.desc&limit=400`, { maxRows: 500 }),
    dbAll('z7_swings', `select=*${topicFilter}&order=observed_at.desc&limit=100`, { maxRows: 120 }),
    dbAll('z7_swings', `model_liked=eq.true${topicFilter}&select=*&order=observed_at.desc&limit=100`, { maxRows: 120 }),
    dbAll('z7_sim_trades', `select=*${topicFilter}&order=opened_at.desc&limit=200`, { maxRows: 250 }),
    dbAll('z7_markets', `result=in.(yes,no)${topicFilter}&select=ticker,event_ticker,series_ticker,topic,title,status,result,settlement_ts,observed_at,source_url,website_url&order=observed_at.desc&limit=60`, { maxRows: 80 }),
    dbAll('z7_flags', 'select=*&order=code.asc', { maxRows: 100 }),
    dbAll('z7_jobs', 'select=*&order=name.asc', { maxRows: 20 }),
    dbAll('z7_backtests', 'select=*&order=created_at.desc&limit=30', { maxRows: 40 }),
    allowAccount ? dbAll('z7_account_snapshots', 'select=*&order=captured_at.desc&limit=1', { maxRows: 1 }) : Promise.resolve([]),
    allowAccount ? dbAll('z7_demo_orders', 'select=*&order=submitted_at.desc&limit=30', { maxRows: 40 }) : Promise.resolve([]),
  ]);
  const latestBacktests = [];
  const seenStrategies = new Set();
  for (const row of backtests) {
    if (!seenStrategies.has(row.strategy)) { seenStrategies.add(row.strategy); latestBacktests.push(row); }
  }
  return {
    meta: {
      demo: true,
      environment: 'Kalshi Demo',
      generated_at: new Date().toISOString(),
      topic,
      private_routes_locked: !deskToken(),
      account_gated: allowAccount,
      ranking: 'Complete open scan -> series-scope filter -> event aggregation of volume_24h_fp * notional_value_dollars; lifetime payout notional breaks ties. Price-weighted turnover is labeled estimated.',
      swing_definition: 'YES last-trade move >= $0.1000, using actual consecutive public trades (last 10 minutes) or a rolling observed last-trade anchor up to 5 minutes. Quote/mid changes never masquerade as trade swings.',
      model_caveat: 'Selective feed is execution-quality-v1, not calibrated probability. Gross payoff ROI != expected ROI; expected ROI is intentionally null.',
      sources: OFFICIAL_SOURCES,
      strategies: STRATEGIES,
    },
    topics: TOPICS,
    events,
    markets,
    swings,
    model_swings: modelSwings,
    trades,
    trade_analysis: analyzeTrades(trades, markets),
    backtests: latestBacktests,
    backtest_status: latestBacktests.length ? 'complete' : 'warming_up',
    resolutions,
    flags,
    jobs: allowAccount ? jobs : publicJobs(jobs),
    account: allowAccount ? publicAccount(accounts[0]) : { connected: false, environment: 'demo', locked: true },
    demo_orders: allowAccount ? demoOrders : [],
  };
}

async function eventDetail(reqUrl) {
  const ticker = assertTicker(reqUrl.searchParams.get('ticker'));
  const events = await dbAll('z7_events', `event_ticker=eq.${encodeURIComponent(ticker)}&select=*&limit=1`, { maxRows: 1 });
  if (!events[0]) throw new HttpError(404, 'event_not_tracked', 'Event is not in the tracked desk set.');
  const [markets, series] = await Promise.all([
    dbAll('z7_markets', `event_ticker=eq.${encodeURIComponent(ticker)}&select=*&order=dollar_volume_24h.desc`, { maxRows: 2000 }),
    dbAll('z7_series', `ticker=eq.${encodeURIComponent(events[0].series_ticker)}&select=*&limit=1`, { maxRows: 1 }),
  ]);
  return { event: events[0], markets, series: series[0] || null, context_links: contextLinks(events[0], series[0]), meta: { demo: true, generated_at: new Date().toISOString() } };
}

async function chartData(reqUrl) {
  const ticker = assertTicker(reqUrl.searchParams.get('ticker'));
  const windowSeconds = Number(reqUrl.searchParams.get('window') || 300);
  if (![30, 60, 300, 900, 3600, 10800, 21600, 86400].includes(windowSeconds)) throw new HttpError(400, 'invalid_window', 'Unsupported chart window.');
  const rows = await dbAll('z7_markets', `ticker=eq.${encodeURIComponent(ticker)}&select=ticker,series_ticker,topic,title,source_url&limit=1`, { maxRows: 1 });
  const market = rows[0];
  if (!market) throw new HttpError(404, 'market_not_tracked', 'Market is not in the tracked desk set.');
  const startMs = Date.now() - windowSeconds * 1000;
  const tickRows = await dbAll('z7_ticks', `ticker=eq.${encodeURIComponent(ticker)}&observed_at=gte.${encodeURIComponent(new Date(startMs).toISOString())}&order=observed_at.asc&limit=1000`, { maxRows: 1200 });
  const points = tickRows.filter((row) => row.mark_dollars !== null).map((row) => ({
    t: Date.parse(row.observed_at), p: Number(row.mark_dollars), basis: row.mark_basis, source: row.source_url, tier: 'observed_tick',
  }));
  let candleSource = null;
  if (windowSeconds >= 3600) {
    const period = windowSeconds <= 21_600 ? 1 : 60;
    const end = Math.floor(Date.now() / 1000);
    const start = Math.floor(startMs / 1000) - period * 60;
    const result = await kalshi(`/series/${encodeURIComponent(market.series_ticker)}/markets/${encodeURIComponent(ticker)}/candlesticks?start_ts=${start}&end_ts=${end}&period_interval=${period}`);
    candleSource = result.source;
    for (const point of candlePoints(result.data)) {
      if (point.t >= startMs) points.push({ ...point, basis: 'official_candle_close', source: candleSource, tier: 'official_candle' });
    }
    points.sort((a, b) => a.t - b.t || (a.tier === 'official_candle' ? -1 : 1));
  }
  return {
    ticker, window_seconds: windowSeconds, points,
    complete_tape: false,
    observation_note: windowSeconds < 3600
      ? 'Observed server ticks only; seconds/minutes windows intentionally do not backfill invented intraminute prices.'
      : 'Official fixed-point candle closes plus observed server ticks. REST is briefly cached; not an exchange-complete trade tape.',
    sources: [...new Set([market.source_url, ...(candleSource ? [candleSource] : [])])],
    meta: { demo: true, generated_at: new Date().toISOString() },
  };
}

async function orderbookData(reqUrl) {
  const ticker = assertTicker(reqUrl.searchParams.get('ticker'));
  const side = String(reqUrl.searchParams.get('side') || 'yes').toLowerCase();
  if (!['yes', 'no'].includes(side)) throw new HttpError(400, 'invalid_side', 'Side must be yes or no.');
  const depth = Number(reqUrl.searchParams.get('depth') || 25);
  if (!Number.isInteger(depth) || depth < 1 || depth > 100) throw new HttpError(400, 'invalid_depth', 'Depth must be 1-100.');
  const result = await kalshi(`/markets/${encodeURIComponent(ticker)}/orderbook?depth=${depth}`);
  const book = normalizeOrderbook(result.data, side);
  const rows = [
    ...book.asks.slice(0, depth).reverse().map((level) => ({ ...level, source_url: result.source })),
    ...book.bids.slice(0, depth).map((level) => ({ ...level, source_url: result.source })),
  ];
  return {
    ticker, outcome_side: side, rows, source_url: result.source,
    methodology: 'Kalshi returns YES and NO bids only. Displayed asks are exact $1 complements of opposite-outcome bids; quantities are unchanged.',
    meta: { demo: true, fetched_at: new Date().toISOString(), cached_by_exchange: 'briefly' },
  };
}

async function catalogSummary() {
  const result = await kalshi('/series?include_volume=true');
  const groups = Object.fromEntries(TOPICS.map((topic) => [topic.slug, []]));
  let classified = 0;
  for (const series of result.data.series || []) {
    const classification = classifySeries(series);
    if (!classification) continue;
    classified += 1;
    groups[classification.topic].push({
      ticker: series.ticker, title: series.title, category: series.category,
      categories: series.categories || [], volume_fp: series.volume_fp || null,
      method: classification.method, evidence: classification.evidence,
      source_url: `${DEMO_BASE}/series/${encodeURIComponent(series.ticker)}`,
    });
  }
  for (const rows of Object.values(groups)) rows.sort((a, b) => (finite(b.volume_fp) || 0) - (finite(a.volume_fp) || 0));
  return {
    series_count: result.data.series?.length || 0, in_scope_series_count: classified,
    topics: Object.fromEntries(Object.entries(groups).map(([topic, rows]) => [topic, { count: rows.length, top_by_series_lifetime_volume: rows.slice(0, 12) }])),
    meta: { demo: true, source: result.source, fetched_at: new Date().toISOString() },
  };
}

async function authorizeCollector(req, mode) {
  if (req.headers.get('origin')) throw new HttpError(403, 'server_only', 'Collector calls are server-to-server only.');
  if (!['quotes', 'discover', 'account'].includes(mode)) throw new HttpError(400, 'invalid_mode', 'Invalid collector mode.');
  const supplied = Buffer.from(req.headers.get('x-desk-collector-key') || '');
  const rows = await dbAll('z7_collector_tokens', 'singleton=is.true&select=token&limit=1', { maxRows: 1 });
  const expected = Buffer.from(rows[0]?.token || '');
  if (!supplied.length || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    throw new HttpError(401, 'collector_unauthorized', 'Valid collector key required.');
  }
}

export async function handleRequest(req) {
  if (req.method === 'OPTIONS') return json(req, 204, {});
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/(?:functions\/v1\/)?desk-api\/?/, '').replace(/\/$/, '') || 'health';
  try {
    if (route === 'collect') {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST.');
      const mode = url.searchParams.get('mode') || 'quotes';
      await authorizeCollector(req, mode);
      const result = mode === 'discover' ? await discoverOpenEvents() : mode === 'account' ? await collectAccount() : await collectQuotes();
      return json(req, result.skipped ? 202 : 200, result);
    }
    if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed', 'Use GET.');
    if (route === 'health') {
      let probe = null;
      if (url.searchParams.get('probe') === '1') {
        const result = await kalshi('/markets?limit=1&status=open&mve_filter=exclude');
        probe = { status: result.status, count: result.data.markets?.length ?? null, source: result.source };
      }
      let detectedKeyType = null;
      try { detectedKeyType = await keyType(); } catch { detectedKeyType = 'invalid'; }
      return json(req, detectedKeyType === 'invalid' ? 500 : 200, {
        ok: detectedKeyType !== 'invalid', service: 'zencoryx-desk-api', version: 10, demo_only: true,
        discovery_mode: env('Z7_DISCOVERY_MODE') === 'edge_scan' ? 'edge_scan_fallback' : 'github_actions_slim_ingest',
        auth_configured: Boolean(env('KALSHI_KEY_ID') && detectedKeyType && detectedKeyType !== 'invalid'), key_type: detectedKeyType,
        persistence_configured: Boolean(env('SUPABASE_URL') && env('SUPABASE_SERVICE_ROLE_KEY')),
        demo_trading_enabled: env('DESK_DEMO_TRADING_ENABLED') === 'true',
        public_order_endpoint: false,
        private_routes_locked: !deskToken(),
        probe, time: new Date().toISOString(), sources: OFFICIAL_SOURCES,
      });
    }
    if (route === 'selftest') {
      // F-45-01: signed demo-account probes are fail-closed behind DESK_ACCESS_TOKEN.
      if (!deskToken()) {
        return json(req, 403, {
          error: { code: 'private_routes_locked', message: 'Signed demo-account routes are disabled until DESK_ACCESS_TOKEN is set on this function and sent as x-desk-token or Authorization: Bearer.' },
          source: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
        });
      }
      if (!privateAllowed(req)) return json(req, 401, { error: { code: 'invalid_desk_token', message: 'Send the server-side DESK_ACCESS_TOKEN as x-desk-token or Authorization: Bearer <token>.' } });
      const status = await kalshi('/exchange/status', { signed: true });
      const balance = await kalshi('/portfolio/balance', { signed: true });
      return json(req, 200, {
        ok: true, environment: 'demo', key_type: await keyType(),
        checks: [
          { name: 'signed_exchange_status', status: status.status, source: status.source },
          { name: 'signed_balance', status: balance.status, balance_dollars: finite(balance.data.balance_dollars), source: balance.source },
        ],
        order_write_tested_separately: true, time: new Date().toISOString(),
      });
    }
    if (route === 'snapshot') return json(req, 200, await snapshot(url, { allowAccount: privateAllowed(req) }));
    if (route === 'event') return json(req, 200, await eventDetail(url));
    if (route === 'chart') return json(req, 200, await chartData(url));
    if (route === 'orderbook') return json(req, 200, await orderbookData(url));
    if (route === 'catalog') return json(req, 200, await catalogSummary());
    if (route === 'events' || route === 'markets') {
      const allowed = route === 'events'
        ? ['limit', 'cursor', 'status', 'series_ticker', 'tickers', 'with_nested_markets']
        : ['limit', 'cursor', 'status', 'series_ticker', 'event_ticker', 'tickers'];
      const params = new URLSearchParams();
      for (const key of allowed) if (url.searchParams.has(key)) params.set(key, url.searchParams.get(key).slice(0, 8000));
      if (route === 'events' && !params.has('with_nested_markets')) params.set('with_nested_markets', 'true');
      if (route === 'markets' && !params.has('tickers') && !params.has('event_ticker')) params.set('mve_filter', 'exclude');
      const result = await kalshi(`/${route}?${params}`);
      return json(req, 200, { ...result.data, meta: { demo: true, source: result.source, fetched_at: new Date().toISOString() } });
    }
    throw new HttpError(404, 'not_found', `Unknown route: ${route}`);
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error(`[desk-api:${route}]`, error.message);
    return json(req, status, {
      error: {
        code: error.code || 'internal_error',
        message: status === 500 && !(error instanceof HttpError) ? 'Unexpected server error.' : error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
  }
}

