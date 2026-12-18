#!/usr/bin/env node
/**
 * End-to-end automated paper & gated Kalshi DEMO V2 trading/reconciliation runner.
 *
 * Security & safety invariants:
 *   1. Strict demo-host allowlist (`external-api.demo.kalshi.co`, `demo-api.kalshi.co`,
 *      plus `127.0.0.1`/`localhost` only for local mock-server tests). Refuses production.
 *   2. Credentials are read strictly from environment variables (GitHub Actions secrets):
 *        KALSHI_DEMO_KEY_ID      (or KALSHI_KEY_ID)
 *        KALSHI_DEMO_PRIVATE_KEY (or KALSHI_PRIVATE_KEY_PEM / KALSHI_PRIVATE_KEY)
 *      Never printed, logged, or persisted.
 *   3. Default mode is `paper` (zero order writes). Actual demo order submission requires
 *      ALL THREE of: `--mode live-demo`, `process.env.ALLOW_DEMO_AUTO_TRADE === '1'`,
 *      AND valid signing credentials — and still passes hard risk caps:
 *        - maxContractsPerOrder (default 1, hard ceiling 10)
 *        - maxNotionalPerRun    (default $5.00, hard ceiling $25.00)
 *        - maxOrdersPerRun      (default 3, hard ceiling 5)
 *        - maxOrdersPerEvent    (default 1)
 *        - maxSpread            (default $0.06)
 *        - minBookDepth         (default >= contracts)
 *        - minPrice / maxPrice  (0.02 .. 0.96)
 *   4. Uses official Kalshi Create Order V2 (`POST /portfolio/events/orders`) with
 *      single-book `bid`/`ask` side (quoted from YES side), fixed-point dollar `price`
 *      and `count`, `post_only`, and deterministic idempotent UUIDv5-like `client_order_id`.
 *      Docs: https://docs.kalshi.com/api-reference/orders/create-order-v2
 *   5. When credentials are configured (even in `paper` mode), performs read-only
 *      reconciliation of `GET /portfolio/balance`, `/portfolio/positions`,
 *      `/portfolio/orders`, and `/portfolio/fills` to track actual demo-account performance.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takerFee, makerFee, FEE_SCHEDULE_URL } from './fees.mjs';
import { STRATEGIES, ROUND4 } from './strategies.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

export const ALLOWED_HOSTS = new Set(['external-api.demo.kalshi.co', 'demo-api.kalshi.co', '127.0.0.1', 'localhost']);
export const DEFAULT_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';

export function assertDemoBase(baseUrl) {
  const u = new URL(baseUrl);
  if (!ALLOWED_HOSTS.has(u.hostname)) {
    throw new Error(`demo_host_guard: refusing host "${u.hostname}" (only Kalshi demo hosts allowed)`);
  }
  if ((u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') && u.protocol !== 'https:') {
    throw new Error(`demo_host_guard: HTTPS required for ${u.hostname}`);
  }
  return u.toString().replace(/\/+$/, '');
}

/**
 * Normalize single-line or escaped-\n PKCS#8 PEM into a Node KeyObject.
 */
export function loadPrivateKey(rawPem) {
  if (!rawPem || !String(rawPem).trim()) return null;
  let s = String(rawPem).trim();
  if (s.includes('\\n')) s = s.replace(/\\n/g, '\n');
  // Re-wrap if caller passed single-line PEM ("-----BEGIN PRIVATE KEY----- BASE64 -----END PRIVATE KEY-----")
  const m = s.match(/^(-----BEGIN [A-Z0-9 ]+-----)\s+([A-Za-z0-9+/=\s]+?)\s+(-----END [A-Z0-9 ]+-----)$/);
  if (m && !s.includes('\n')) {
    const body = m[2].replace(/\s+/g, '').match(/.{1,64}/g).join('\n');
    s = `${m[1]}\n${body}\n${m[3]}\n`;
  }
  const key = crypto.createPrivateKey(s);
  if (key.asymmetricKeyType !== 'ed25519' && key.asymmetricKeyType !== 'rsa') {
    throw new Error(`Unsupported private key type: ${key.asymmetricKeyType}`);
  }
  return key;
}

/**
 * Sign a Kalshi REST request per official spec:
 *   pre-sign = timestampMs + METHOD + pathWithoutQuery
 *   (path starts from API root, e.g. /trade-api/v2/portfolio/balance)
 * https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 */
export function signMessage(privateKey, timestampMs, method, fullPath) {
  const pathOnly = String(fullPath).split('?')[0];
  const msg = Buffer.from(`${timestampMs}${String(method).toUpperCase()}${pathOnly}`, 'utf8');
  if (privateKey.asymmetricKeyType === 'ed25519') {
    return crypto.sign(null, msg, privateKey).toString('base64');
  }
  return crypto.sign('sha256', msg, {
    key: privateKey,
    padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
    saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
  }).toString('base64');
}

export function buildAuthHeaders({ keyId, privateKey, baseUrl, method, pathWithQuery, timestampMs = String(Date.now()) }) {
  const fullPath = new URL(baseUrl.replace(/\/+$/, '') + pathWithQuery).pathname;
  return {
    'KALSHI-ACCESS-KEY': keyId,
    'KALSHI-ACCESS-TIMESTAMP': String(timestampMs),
    'KALSHI-ACCESS-SIGNATURE': signMessage(privateKey, String(timestampMs), method, fullPath),
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}

/** Deterministic RFC-4122-shaped UUID from seed string for idempotent client_order_id. */
export function deterministicUuid(seed) {
  const h = crypto.createHash('sha256').update(String(seed)).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = h.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Convert strategy binary-outcome intent (`yes`|`no`, action `buy`) to Kalshi V2
 * single-book payload (`bid` = buy YES, `ask` = sell YES == buy NO at 1 - noPrice).
 * https://docs.kalshi.com/api-reference/orders/create-order-v2
 */
export function buildV2OrderPayload({ ticker, outcomeSide, limitOutcomePrice, contracts, postOnly = false, clientOrderId, subaccount = 0, exchangeIndex = null, timeInForce = 'good_till_canceled' }) {
  if (!/^[A-Za-z0-9._~-]+$/.test(String(ticker || ''))) throw new Error(`invalid ticker: ${ticker}`);
  const side = outcomeSide === 'yes' ? 'bid' : (outcomeSide === 'no' ? 'ask' : null);
  if (!side) throw new Error(`invalid outcomeSide: ${outcomeSide}`);
  const p = Number(limitOutcomePrice);
  const c = Number(contracts);
  if (!Number.isFinite(p) || p <= 0.001 || p >= 0.999) throw new Error(`invalid limitOutcomePrice: ${limitOutcomePrice}`);
  if (!Number.isFinite(c) || c <= 0 || !Number.isInteger(c)) throw new Error(`invalid integer contracts: ${contracts}`);
  const yesQuotedPrice = outcomeSide === 'yes' ? p : ROUND4(1 - p);
  const payload = {
    ticker,
    client_order_id: clientOrderId || crypto.randomUUID(),
    side,
    count: c.toFixed(2),
    price: yesQuotedPrice.toFixed(4),
    time_in_force: timeInForce,
    self_trade_prevention_type: 'taker_at_cross',
    post_only: Boolean(postOnly),
    cancel_order_on_pause: true,
    reduce_only: false,
    subaccount: Number(subaccount) || 0,
  };
  if (exchangeIndex !== null && exchangeIndex !== undefined && Number.isInteger(Number(exchangeIndex))) {
    payload.exchange_index = Number(exchangeIndex);
  }
  return payload;
}

/** Check orderbook depth available to immediately take `contracts` on `outcomeSide` at/better than `maxPrice`. */
export function availableTakerDepth(orderbookJson, outcomeSide, maxPrice) {
  const ob = (orderbookJson && (orderbookJson.orderbook_fp || orderbookJson.orderbook)) || null;
  if (!ob) return null;
  // Kalshi returns BIDS only: to BUY YES at <= maxPrice, match against NO bids at >= 1 - maxPrice.
  const oppLevels = outcomeSide === 'yes' ? (ob.no_dollars || ob.no || []) : (ob.yes_dollars || ob.yes || []);
  const minOppBid = ROUND4(1 - maxPrice);
  let total = 0;
  for (const lvl of oppLevels) {
    const price = parseFloat(Array.isArray(lvl) ? lvl[0] : lvl.price);
    const count = parseFloat(Array.isArray(lvl) ? lvl[1] : lvl.count);
    if (Number.isFinite(price) && Number.isFinite(count) && price >= minOppBid - 1e-9) {
      total += count;
    }
  }
  return ROUND4(total);
}

/**
 * Evaluate candidate order against hard risk caps.
 * Returns { ok: true, notional, estFee } or { ok: false, reason }.
 */
export function checkRiskGuards(candidate, state, limits) {
  const { ticker, eventTicker, outcomeSide, limitPrice, contracts, spread, bookDepth, role, seriesTicker } = candidate;
  if (!ticker || !eventTicker) return { ok: false, reason: 'missing_ticker' };
  if (contracts > limits.maxContractsPerOrder) return { ok: false, reason: `contracts_exceed_cap(${contracts}>${limits.maxContractsPerOrder})` };
  if (limitPrice < limits.minPrice || limitPrice > limits.maxPrice) return { ok: false, reason: `price_out_of_bounds(${limitPrice})` };
  if (spread === null || spread === undefined || spread > limits.maxSpread) return { ok: false, reason: `spread_too_wide(${spread})` };
  // Depth is fail-closed by default for taker orders. Paper-only proposal
  // scans may explicitly opt out; every actually armed live taker order must
  // have a finite, sufficiently deep book response.
  if (role === 'taker' && candidate.depthRequired !== false) {
    if (bookDepth === null || bookDepth === undefined || !Number.isFinite(Number(bookDepth))) {
      return { ok: false, reason: 'depth_unavailable' };
    }
    if (Number(bookDepth) < contracts) {
      return { ok: false, reason: `insufficient_depth(${bookDepth}<${contracts})` };
    }
  }
  if (state.ordersThisRun >= limits.maxOrdersPerRun) return { ok: false, reason: 'max_orders_per_run' };
  if (state.eventsUsed.has(eventTicker)) return { ok: false, reason: 'max_orders_per_event' };
  if (state.existingTickers.has(ticker)) return { ok: false, reason: 'existing_position_or_order' };
  const notional = ROUND4(contracts * limitPrice);
  const estFee = role === 'maker'
    ? makerFee(limitPrice, contracts, { seriesTicker })
    : takerFee(limitPrice, contracts, { seriesTicker });
  if (state.notionalThisRun + notional + estFee > limits.maxNotionalPerRun + 1e-9) {
    return { ok: false, reason: `notional_exceed_run_cap(${(state.notionalThisRun + notional + estFee).toFixed(2)}>${limits.maxNotionalPerRun})` };
  }
  if (state.demoBalanceDollars !== null && state.demoBalanceDollars < notional + estFee + limits.minCashReserve) {
    return { ok: false, reason: 'below_min_cash_reserve' };
  }
  return { ok: true, notional, estFee };
}

export async function runTrader({
  baseUrl = DEFAULT_BASE,
  mode = 'paper', // 'paper' | 'live-demo'
  strategyId = 'H2a-favorite-calibration-carry',
  allowLiveEnv = false,
  keyId = '',
  privateKeyPem = '',
  marketsSnapshot = [],
  fetchImpl = fetch,
  limits = {},
  nowIso = new Date().toISOString(),
  runBucket = null,
}) {
  const cleanBase = assertDemoBase(baseUrl);
  const strategy = STRATEGIES.find((s) => s.id === strategyId);
  if (!strategy) throw new Error(`Unknown strategy: ${strategyId}`);

  const risk = {
    maxContractsPerOrder: Math.min(10, Math.max(1, Number(limits.maxContractsPerOrder ?? 1))),
    maxNotionalPerRun: Math.min(25, Math.max(0.5, Number(limits.maxNotionalPerRun ?? 5))),
    maxOrdersPerRun: Math.min(5, Math.max(1, Number(limits.maxOrdersPerRun ?? 3))),
    maxSpread: Number(limits.maxSpread ?? 0.06),
    minPrice: Number(limits.minPrice ?? 0.02),
    maxPrice: Number(limits.maxPrice ?? 0.96),
    minCashReserve: Number(limits.minCashReserve ?? 100),
  };

  let privateKey = null;
  let keyError = null;
  if (keyId && privateKeyPem) {
    try { privateKey = loadPrivateKey(privateKeyPem); } catch (e) { keyError = e.message; }
  }
  const authConfigured = Boolean(keyId && privateKey);
  const liveRequested = mode === 'live-demo' && Boolean(allowLiveEnv) && authConfigured;
  let liveEnabled = liveRequested;
  let liveGateReason = mode !== 'live-demo'
    ? 'paper_mode_default'
    : !allowLiveEnv
      ? 'ALLOW_DEMO_AUTO_TRADE_not_enabled'
      : !authConfigured
        ? (keyError ? `invalid_private_key:${keyError}` : 'credentials_not_configured')
        : 'armed_demo_only';

  async function req(method, pathWithQuery, { signed = false, body = null } = {}) {
    const headers = signed
      ? buildAuthHeaders({ keyId, privateKey, baseUrl: cleanBase, method, pathWithQuery })
      : { Accept: 'application/json', 'Content-Type': 'application/json' };
    const res = await fetchImpl(cleanBase + pathWithQuery, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 300) }; }
    return { ok: res.ok, status: res.status, json };
  }

  // 1) Read-only authenticated reconciliation (whenever secrets exist)
  const reconciliation = {
    attempted: authConfigured,
    complete: false,
    keyError,
    balance: null,
    positionsCount: null,
    restingOrdersCount: null,
    fillsCount: null,
    positions: [],
    recentFills: [],
    reads: { balance: false, positions: false, orders: false, fills: false },
    pages: { positions: 0, orders: 0, fills: 0 },
    errors: [],
    sources: {
      balance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
      positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
      orders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
      fills: 'https://docs.kalshi.com/api-reference/portfolio/get-fills',
    },
  };
  const existingTickers = new Set();
  const eventsUsed = new Set();
  let demoBalanceDollars = null;

  if (authConfigured) {
    const readAllPages = async (step, basePath, listKey) => {
      const items = [];
      const seenCursors = new Set();
      let cursor = '';
      let pages = 0;
      while (pages < 5) {
        const sep = basePath.includes('?') ? '&' : '?';
        const pagePath = `${basePath}${cursor ? `${sep}cursor=${encodeURIComponent(cursor)}` : ''}`;
        let response;
        try {
          response = await req('GET', pagePath, { signed: true });
        } catch (e) {
          reconciliation.errors.push(`${step}: ${e.message}`);
          return { complete: false, items, pages };
        }
        pages++;
        if (!response.ok || !response.json || !Array.isArray(response.json[listKey])) {
          reconciliation.errors.push(`GET ${basePath} -> HTTP ${response.status} or missing ${listKey}`);
          return { complete: false, items, pages };
        }
        items.push(...response.json[listKey]);
        const nextCursor = response.json.cursor === null || response.json.cursor === undefined ? '' : String(response.json.cursor);
        if (!nextCursor) return { complete: true, items, pages };
        if (seenCursors.has(nextCursor)) {
          reconciliation.errors.push(`${step}: repeated pagination cursor`);
          return { complete: false, items, pages };
        }
        seenCursors.add(nextCursor);
        cursor = nextCursor;
      }
      reconciliation.errors.push(`${step}: pagination exceeded 5 pages`);
      return { complete: false, items, pages };
    };

    try {
      const bal = await req('GET', '/portfolio/balance', { signed: true });
      const parsedBalance = bal.json && bal.json.balance_dollars != null
        ? Number(bal.json.balance_dollars)
        : (bal.json && bal.json.balance != null ? Number(bal.json.balance) / 100 : NaN);
      if (bal.ok && bal.json && Number.isFinite(parsedBalance)) {
        demoBalanceDollars = parsedBalance;
        reconciliation.reads.balance = true;
        reconciliation.balance = {
          balance_dollars: bal.json.balance_dollars ?? null,
          portfolio_value_dollars: bal.json.portfolio_value_dollars ?? null,
          updated_ts: bal.json.updated_ts ?? null,
        };
      } else {
        reconciliation.errors.push(`GET /portfolio/balance -> HTTP ${bal.status} or invalid balance`);
      }
    } catch (e) { reconciliation.errors.push(`balance: ${e.message}`); }

    const pos = await readAllPages('positions', '/portfolio/positions?limit=200&count_filter=position', 'market_positions');
    reconciliation.pages.positions = pos.pages;
    reconciliation.reads.positions = pos.complete;
    reconciliation.positionsCount = pos.items.length;
    for (const p of pos.items) {
      existingTickers.add(p.ticker);
      reconciliation.positions.push({
        ticker: p.ticker,
        position_fp: p.position_fp ?? null,
        market_exposure_dollars: p.market_exposure_dollars ?? null,
        realized_pnl_dollars: p.realized_pnl_dollars ?? null,
        fees_paid_dollars: p.fees_paid_dollars ?? null,
      });
    }

    const ord = await readAllPages('orders', '/portfolio/orders?status=resting&limit=200', 'orders');
    reconciliation.pages.orders = ord.pages;
    reconciliation.reads.orders = ord.complete;
    reconciliation.restingOrdersCount = ord.items.length;
    for (const o of ord.items) existingTickers.add(o.ticker);

    const fl = await readAllPages('fills', '/portfolio/fills?limit=50', 'fills');
    reconciliation.pages.fills = fl.pages;
    reconciliation.reads.fills = fl.complete;
    reconciliation.fillsCount = fl.items.length;
    reconciliation.recentFills = fl.items.slice(0, 15).map((f) => ({
      ticker: f.ticker, side: f.side, action: f.action ?? null,
      count_fp: f.count_fp ?? f.count ?? null,
      yes_price_dollars: f.yes_price_dollars ?? null,
      no_price_dollars: f.no_price_dollars ?? null,
      created_time: f.created_time ?? null,
    }));
  }

  reconciliation.complete = Object.values(reconciliation.reads).every(Boolean);
  if (liveRequested && !reconciliation.complete) {
    liveEnabled = false;
    liveGateReason = 'reconciliation_incomplete';
  }

  // 2) Scan current open markets with chosen strategy
  const nowSec = Math.floor(Date.parse(nowIso) / 1000);
  const bucket = runBucket || nowIso.slice(0, 13); // hourly idempotency bucket
  const runState = { ordersThisRun: 0, notionalThisRun: 0, eventsUsed, existingTickers, demoBalanceDollars };
  const proposals = [];
  const submitted = [];
  const rejected = [];

  const active = (marketsSnapshot || []).filter((m) => (m.status === 'active' || m.status === 'open') && m.yes_bid > 0 && m.yes_ask > 0 && m.yes_ask < 1);
  // Sort by volume descending so highest-liquidity events get priority
  active.sort((a, b) => (Number(b.est_traded_dollars || b.volume || 0) - Number(a.est_traded_dollars || a.volume || 0)));

  for (const m of active) {
    if (proposals.length >= 25 && runState.ordersThisRun >= risk.maxOrdersPerRun) break;
    const closeSec = m.close_time ? Math.floor(Date.parse(m.close_time) / 1000) : null;
    const hoursToClose = closeSec !== null && Number.isFinite(closeSec) ? (closeSec - nowSec) / 3600 : null;
    const bar = {
      t: nowSec,
      o: m.last || null, h: m.last || null, l: m.last || null, c: m.last > 0 ? Number(m.last) : null,
      v: Number(m.volume24h || m.volume || 0),
      bid: Number(m.yes_bid), ask: Number(m.yes_ask),
    };
    const seriesTicker = m.series_ticker || String(m.event_ticker || '').split('-')[0];
    const sig = strategy.evaluate({
      bar, bars: [bar], barIndex: 0,
      market: Object.freeze({ ticker: m.ticker, event_ticker: m.event_ticker, series_ticker: seriesTicker, topic: m.topic, close_ts: closeSec }),
      hoursToClose, params: strategy.params, contracts: risk.maxContractsPerOrder,
    });
    if (!sig) continue;
    const spread = ROUND4(Number(m.yes_ask) - Number(m.yes_bid));
    let bookDepth = null;
    if (liveEnabled && sig.role !== 'maker') {
      try {
        const ob = await req('GET', `/markets/${encodeURIComponent(m.ticker)}/orderbook?depth=5`, { signed: false });
        if (ob.ok) bookDepth = availableTakerDepth(ob.json, sig.side, sig.limitPrice);
      } catch { bookDepth = null; }
    }
    const candidate = {
      strategy: strategyId, ticker: m.ticker, eventTicker: m.event_ticker, seriesTicker,
      topic: m.topic, title: m.title, outcomeSide: sig.side, role: sig.role || strategy.execution,
      limitPrice: sig.limitPrice, contracts: risk.maxContractsPerOrder, spread, bookDepth,
      depthRequired: liveEnabled && (sig.role || strategy.execution) !== 'maker',
      reason: sig.reason, source_url: m.api_url || `${cleanBase}/markets/${encodeURIComponent(m.ticker)}`,
    };
    const check = checkRiskGuards(candidate, runState, risk);
    if (!check.ok) {
      rejected.push({ ...candidate, rejectReason: check.reason });
      continue;
    }
    const clientOrderId = deterministicUuid(`${strategyId}|${m.ticker}|${sig.side}|${bucket}`);
    const payload = buildV2OrderPayload({
      ticker: m.ticker, outcomeSide: sig.side, limitOutcomePrice: sig.limitPrice,
      contracts: candidate.contracts, postOnly: candidate.role === 'maker',
      clientOrderId,
    });
    const record = { ...candidate, notional: check.notional, estFee: check.estFee, clientOrderId, v2Payload: payload };
    proposals.push(record);
    runState.eventsUsed.add(m.event_ticker);
    runState.existingTickers.add(m.ticker);
    runState.ordersThisRun++;
    runState.notionalThisRun = ROUND4(runState.notionalThisRun + check.notional + check.estFee);

    if (liveEnabled) {
      try {
        const resp = await req('POST', '/portfolio/events/orders', { signed: true, body: payload });
        submitted.push({
          ...record,
          httpStatus: resp.status,
          accepted: resp.status === 200 || resp.status === 201,
          orderId: resp.json && resp.json.order_id ? resp.json.order_id : null,
          fillCount: resp.json && resp.json.fill_count ? resp.json.fill_count : null,
          remainingCount: resp.json && resp.json.remaining_count ? resp.json.remaining_count : null,
          responseError: resp.ok ? null : (resp.json && (resp.json.message || resp.json.code) ? `${resp.json.code || ''}: ${resp.json.message || ''}` : `HTTP ${resp.status}`),
        });
      } catch (e) {
        submitted.push({ ...record, httpStatus: 0, accepted: false, responseError: e.message });
      }
    }
  }

  return {
    generatedIso: nowIso,
    environment: 'demo',
    apiBase: cleanBase,
    requestedMode: mode,
    strategyId,
    authConfigured,
    liveRequested,
    liveEnabled,
    liveGateReason,
    riskLimits: risk,
    scannedActiveTwoSided: active.length,
    proposalsCount: proposals.length,
    submittedCount: submitted.length,
    rejectedCount: rejected.length,
    notionalProposed: runState.notionalThisRun,
    reconciliation,
    proposals,
    submitted,
    rejected: rejected.slice(0, 20),
    feeScheduleUrl: FEE_SCHEDULE_URL,
    orderDocsUrl: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  };
}

async function cli() {
  const args = process.argv.slice(2);
  const flag = (name, def = null) => {
    const i = args.indexOf(`--${name}`);
    if (i === -1) return def;
    const v = args[i + 1];
    return v === undefined || v.startsWith('--') ? true : v;
  };
  const mode = String(flag('mode', 'paper'));
  const strategyId = String(flag('strategy', 'H2a-favorite-calibration-carry'));
  const baseUrl = String(flag('base', process.env.KALSHI_API_BASE || DEFAULT_BASE));
  const outFile = path.resolve(ROOT, String(flag('out', 'docs/strategy-lab/data/trader-last.json')));
  const marketsFile = path.resolve(ROOT, String(flag('markets', 'data/live/markets.json')));
  let marketsSnapshot = [];
  if (fs.existsSync(marketsFile)) {
    marketsSnapshot = JSON.parse(fs.readFileSync(marketsFile, 'utf8'));
  }
  const keyId = process.env.KALSHI_DEMO_KEY_ID || process.env.KALSHI_KEY_ID || '';
  const privateKeyPem = process.env.KALSHI_DEMO_PRIVATE_KEY || process.env.KALSHI_PRIVATE_KEY_PEM || process.env.KALSHI_PRIVATE_KEY || '';
  const allowLiveEnv = process.env.ALLOW_DEMO_AUTO_TRADE === '1';

  const result = await runTrader({
    baseUrl, mode, strategyId, allowLiveEnv, keyId, privateKeyPem, marketsSnapshot,
    limits: {
      maxContractsPerOrder: flag('contracts', '1'),
      maxNotionalPerRun: flag('max-notional', '5'),
      maxOrdersPerRun: flag('max-orders', '3'),
    },
  });
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({
    ok: true,
    outFile: path.relative(ROOT, outFile),
    mode: result.requestedMode,
    authConfigured: result.authConfigured,
    liveEnabled: result.liveEnabled,
    liveGateReason: result.liveGateReason,
    proposals: result.proposalsCount,
    submitted: result.submittedCount,
    rejected: result.rejectedCount,
    reconciliationErrors: result.reconciliation.errors,
  }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli().catch((e) => { console.error('[demo-trader] FAILED:', e && e.message || e); process.exit(1); });
}
