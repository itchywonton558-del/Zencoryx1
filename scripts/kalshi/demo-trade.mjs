#!/usr/bin/env node
/**
 * Kalshi DEMO forward-test trader (session c5c019e5).
 *
 * Places small authenticated orders on the Kalshi DEMO exchange (mock funds) for
 * the pre-registered Strategy Lab rules, and records actual account state so the
 * site can compare paper simulation vs real demo fills.
 *
 * Official contracts used (verified 2026-12-15 against docs.kalshi.com):
 *  - Auth headers + signing: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 *      msg = timestampMs + METHOD + "/trade-api/v2/…" (full path from API root, no query)
 *      headers: KALSHI-ACCESS-KEY / KALSHI-ACCESS-TIMESTAMP / KALSHI-ACCESS-SIGNATURE
 *  - Create Order (V2): POST /trade-api/v2/portfolio/events/orders
 *      https://docs.kalshi.com/api-reference/orders/create-order-v2
 *      side "bid" = buy YES, "ask" = sell YES (= buy NO at 1 - price; the endpoint
 *      quotes everything from the YES side). count/price are fixed-point STRINGS.
 *      201 = accepted, not necessarily resting — check remaining_count/fill_count.
 *      Legacy POST /portfolio/orders is removed (410) — never used here.
 *  - Get Balance:    GET /trade-api/v2/portfolio/balance     (balance in cents)
 *      https://docs.kalshi.com/api-reference/portfolio/get-balance
 *  - Get Positions:  GET /trade-api/v2/portfolio/positions   (position_fp: +YES / −NO)
 *      https://docs.kalshi.com/api-reference/portfolio/get-positions
 *  - Get Orders:     GET /trade-api/v2/portfolio/orders?limit=…
 *      https://docs.kalshi.com/api-reference/orders/get-orders
 *
 * Safety rails:
 *  - HARD-CODED demo base URL (contains ".demo."); production is unreachable from
 *    this script even with a production key.
 *  - No key material is ever written to any output (redaction pass + tests).
 *  - Tiny risk limits (default: 2 orders/run, 2 contracts/order, max 6 open demo
 *    positions, price bounds). `KALSHI_ALLOW_DEMO_ORDERS=1` (or --place) required
 *    for POSTs; otherwise the run is read-only.
 *  - No credentials → pure local dry-run (intents recorded, zero HTTP).
 *
 * Usage: node scripts/kalshi/demo-trade.mjs [--place] [--dry-run] [--max-orders N]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEMO_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2'; // demo ONLY

// ---------------------------------------------------------------- credential env
function credentials() {
  const keyId = process.env.KALSHI_DEMO_KEY_ID || process.env.KALSHI_KEY_ID || process.env.KALSHI_API_KEY_ID || '';
  let pem = process.env.KALSHI_DEMO_PRIVATE_KEY || process.env.KALSHI_PRIVATE_KEY_PEM || process.env.KALSHI_PRIVATE_KEY || '';
  if (pem.includes('\\n')) pem = pem.replace(/\\n/g, '\n');
  return { keyId, pem, configured: Boolean(keyId && pem) };
}

/** Ed25519 sign per official quick-start (verified against api/a9-signing.js semantics). */
export function signHeaders({ method, path: reqPath, keyId, pem, nowMs = Date.now() }) {
  const key = crypto.createPrivateKey(pem.trim());
  if (key.asymmetricKeyType !== 'ed25519') throw new Error(`expected ed25519 key, got ${key.asymmetricKeyType}`);
  const fullPath = new URL(DEMO_BASE + reqPath).pathname; // /trade-api/v2/… without query
  const ts = String(nowMs);
  const sig = crypto.sign(null, Buffer.from(ts + method.toUpperCase() + fullPath, 'utf8'), key).toString('base64');
  return {
    'KALSHI-ACCESS-KEY': keyId,
    'KALSHI-ACCESS-TIMESTAMP': ts,
    'KALSHI-ACCESS-SIGNATURE': sig,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

// ------------------------------------------------------------- V2 payload builders
export function fixed4(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error(`price out of range: ${value}`);
  return n.toFixed(4);
}
export function fixed2(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 100) throw new Error(`count out of range: ${value}`);
  return n.toFixed(2);
}

/**
 * Build a Create Order (V2) payload. `bookSide` is the endpoint's YES-leg side:
 * 'bid' = buy YES at `yesPrice`; 'ask' = sell YES at `yesPrice` (economically
 * buying NO at 1 - yesPrice). Price/count are fixed-point strings (official shape).
 */
export function buildOrderPayload({ ticker, bookSide, yesPrice, count, clientOrderId }) {
  if (!ticker || typeof ticker !== 'string') throw new Error('ticker required');
  if (bookSide !== 'bid' && bookSide !== 'ask') throw new Error('bookSide must be bid|ask');
  return {
    ticker,
    client_order_id: clientOrderId,
    side: bookSide,
    count: fixed2(count),
    price: fixed4(yesPrice),
    time_in_force: 'good_till_canceled',
    self_trade_prevention_type: 'taker_at_cross',
    post_only: false,
    cancel_order_on_pause: false,
    reduce_only: false,
    subaccount: 0,
    exchange_index: 0,
  };
}

export function newClientOrderId(tag = 'zcx') {
  return `${tag}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

// ------------------------------------------------------------------- risk limits
export const LIMITS = {
  maxOrdersPerRun: 2,
  contractsPerOrder: 2,
  maxOpenDemoPositions: 6,
  maxDailyOrders: 8,
  minYesPrice: 0.05,
  maxYesPrice: 0.95,
  maxSpread: 0.08,
  cooldownHoursPerTickerStrategy: 24,
  // Freshness gates (issue #118 / F-B3-2): a saved alert or a stale quote must
  // never drive a new order. 0 disables a gate only if an operator sets it.
  maxSignalAgeSeconds: 900,
  maxQuoteAgeSeconds: 120,
  maxAccountPages: 5,
};

// ------------------------------------------------------------- safety gates
// Pure functions (issue #118): every gate is unit-tested offline in
// tests/demo-runner-safety.test.mjs. Official references:
//   positions https://docs.kalshi.com/api-reference/portfolio/get-positions
//   orders    https://docs.kalshi.com/api-reference/orders/get-orders
//   orderbook https://docs.kalshi.com/api-reference/market/get-market-orderbook

/** True when a Get Positions row represents an open (non-zero) position. */
export function hasOpenPosition(p) {
  if (!p || typeof p !== 'object') return false;
  const raw = p.position_fp ?? p.position;
  const n = Number(raw);
  return Number.isFinite(n) && n !== 0;
}

/** True when a Get Orders row may still rest on the book (fail closed). */
export function isRestingOrder(o) {
  if (!o || typeof o !== 'object') return false;
  const status = String(o.status || '').toLowerCase();
  if (status === 'executed' || status === 'canceled' || status === 'cancelled' || status === 'rejected') return false;
  if (status === 'resting' || status === 'open' || status === 'pending' || status === 'submitted') return true;
  // Unknown/blank status: only treat as resting if a remaining count exists.
  const remaining = Number(o.remaining_count_fp ?? o.remaining_count ?? NaN);
  return Number.isFinite(remaining) ? remaining > 0 : false;
}

/**
 * Fail-closed account gate. Every read must have succeeded and returned its
 * list; otherwise `ok` is false and the caller must not submit any order.
 */
export function evaluateAccountState({ reads = {}, balance = null, positions = null, orders = null } = {}) {
  const errors = [];
  if (!reads.balance || !balance || !Number.isFinite(Number(balance.balance))) errors.push('balance');
  if (!reads.positions || !Array.isArray(positions)) errors.push('positions');
  if (!reads.orders || !Array.isArray(orders)) errors.push('orders');
  const openPositions = Array.isArray(positions) ? positions.filter(hasOpenPosition) : [];
  const restingOrders = Array.isArray(orders) ? orders.filter(isRestingOrder) : [];
  return { ok: errors.length === 0, errors, openPositions, restingOrders };
}

/**
 * How many new orders the declared limits still allow right now.
 * Open positions AND resting orders consume the position cap; orders already
 * recorded today consume the daily cap.
 */
export function limitRoom({ openPositionCount = 0, restingOrderCount = 0, dailyOrders = 0, limits = LIMITS } = {}) {
  const cap = Number(limits.maxOpenDemoPositions);
  const openUsed = Math.max(0, Number(openPositionCount) || 0) + Math.max(0, Number(restingOrderCount) || 0);
  const positionRoom = Math.max(0, cap - openUsed);
  const dailyRoom = Math.max(0, Number(limits.maxDailyOrders) - Math.max(0, Number(dailyOrders) || 0));
  const room = Math.min(positionRoom, dailyRoom, Number(limits.maxOrdersPerRun));
  return { room, positionRoom, dailyRoom, maxOrdersPerRun: Number(limits.maxOrdersPerRun) };
}

/** Alert timestamp in ms (collector writes unix seconds; accept ms too). */
function stampMs(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? n : n * 1000;
}

/** Fresh-signal gate: reject saved/old/future alerts. */
export function signalFreshness(alert, { nowMs = Date.now(), limits = LIMITS } = {}) {
  const reasons = [];
  const ts = stampMs(alert && alert.ts);
  const ageSeconds = ts === null ? null : Math.round((nowMs - ts) / 1000);
  if (ts === null) reasons.push('alert-ts-missing');
  else if (ts - nowMs > 120000) reasons.push('alert-future');
  else if (limits.maxSignalAgeSeconds > 0 && nowMs - ts > limits.maxSignalAgeSeconds * 1000) reasons.push('alert-stale');
  return { ok: reasons.length === 0, reasons, ageSeconds };
}

/** Contracts available to cross on the side we would trade, from an orderbook snapshot. */
export function availableSize(book, economicSide) {
  if (!book || typeof book !== 'object') return null;
  if (economicSide === 'yes') {
    // Buying YES crosses NO bids; best NO bid implies the YES ask (1 - bestNoBid).
    const bestNoBid = Number(book.bestNoBid);
    const levels = Array.isArray(book.noBids) ? book.noBids : null;
    if (!Number.isFinite(bestNoBid) || !levels) return null;
    return levels.filter((l) => Number(l.price) === bestNoBid).reduce((s, l) => s + Number(l.count || 0), 0);
  }
  if (economicSide === 'no') {
    // Buying NO crosses YES bids; best YES bid implies the NO ask (1 - bestYesBid).
    const bestYesBid = Number(book.bestYesBid);
    const levels = Array.isArray(book.yesBids) ? book.yesBids : null;
    if (!Number.isFinite(bestYesBid) || !levels) return null;
    return levels.filter((l) => Number(l.price) === bestYesBid).reduce((s, l) => s + Number(l.count || 0), 0);
  }
  return null;
}

/**
 * Quote-freshness gate: the orderbook snapshot used for the entry price must
 * carry a timestamp within `maxQuoteAgeSeconds`, and must be two-sided.
 */
export function quoteFreshness({ book = null, nowMs = Date.now(), limits = LIMITS } = {}) {
  const reasons = [];
  const ts = stampMs(book && book.fetchedAt);
  const ageSeconds = ts === null ? null : Math.round((nowMs - ts) / 1000);
  if (!book) reasons.push('orderbook-missing');
  else if (ts === null) reasons.push('quote-ts-missing');
  else if (ts - nowMs > 120000) reasons.push('quote-future');
  else if (limits.maxQuoteAgeSeconds > 0 && nowMs - ts > limits.maxQuoteAgeSeconds * 1000) reasons.push('quote-stale');
  return { ok: reasons.length === 0, reasons, ageSeconds };
}

/** Only markets the exchange still reports as open may be traded. */
export function marketTradable(market) {
  if (!market || typeof market !== 'object') return false;
  const status = String(market.status || '').toLowerCase();
  return status === 'active' || status === 'open';
}

// -------------------------------------------------------------------- signal lanes
/**
 * Order intents from a swing alert. Lanes mirror the pre-registered Strategy Lab
 * hypotheses (data/strategy-lab/HYPOTHESIS.md):
 *   demo-swing-fade      — H1: buy the side that just got cheaper (spread <= 0.06)
 *   demo-swing-momentum  — H2: buy the side that moved
 *   demo-candidate       — walk-forward-promoted cell (candidate.json), if any
 * Economic side 'yes' maps to bookSide 'bid' at the YES ask; 'no' maps to 'ask'
 * at (1 - NO ask) = the YES price a NO buyer effectively pays.
 */
export function intentsFromAlert(alert, market, opts = {}) {
  const limits = { ...LIMITS, ...opts.limits };
  const lanes = opts.lanes || ['demo-swing-fade', 'demo-swing-momentum', ...(opts.candidate ? ['demo-candidate'] : [])];
  const out = [];
  if (!alert || !market) return out;
  const yesAsk = Number(market.yes_ask);
  const yesBid = Number(market.yes_bid);
  const noAsk = Number(market.no_ask);
  const spread = Number.isFinite(yesAsk) && Number.isFinite(yesBid) ? yesAsk - yesBid : null;
  if (spread === null || spread > limits.maxSpread) return out;
  if (!Number.isFinite(yesAsk) || !Number.isFinite(yesBid) || yesAsk <= 0 || yesBid < 0 || yesAsk >= 1) return out;

  const dir = alert.direction; // 'up' | 'down'
  if (dir !== 'up' && dir !== 'down') return out;

  const mk = (strategy, economicSide) => {
    // YES-leg quoting per official docs: buy YES = bid @ yes_ask; buy NO = ask @ (1 - no_ask).
    const yesPrice = economicSide === 'yes' ? yesAsk : (Number.isFinite(noAsk) && noAsk > 0 ? 1 - noAsk : yesBid);
    if (!Number.isFinite(yesPrice)) return;
    if (yesPrice < limits.minYesPrice || yesPrice > limits.maxYesPrice) return;
    out.push({
      strategy,
      trade_type: strategy.includes('fade') ? 'mean_reversion' : strategy.includes('momentum') ? 'trend_continuation' : 'model_candidate',
      economic_side: economicSide,
      book_side: economicSide === 'yes' ? 'bid' : 'ask',
      // Keep the economic outcome price separate from the YES-book price.
      // Create Order V2 always quotes `price` from the YES leg, including ask.
      outcome_price: Number((economicSide === 'yes' ? yesPrice : 1 - yesPrice).toFixed(4)),
      yes_price: yesPrice,
      count: limits.contractsPerOrder,
      ticker: market.ticker,
      event_ticker: market.event_ticker || alert.event_ticker || null,
      topic: alert.topic || market.topic || null,
      alert_id: alert.id || null,
      alert_delta: alert.delta ?? null,
    });
  };

  for (const lane of lanes) {
    if (lane === 'demo-swing-fade') {
      if (spread <= 0.06) mk(lane, dir === 'up' ? 'no' : 'yes');
    } else if (lane === 'demo-swing-momentum') {
      mk(lane, dir === 'up' ? 'yes' : 'no');
    } else if (lane === 'demo-candidate') {
      const side = opts.candidateSide || (dir === 'up' ? 'no' : 'yes'); // default: promote reversion side
      mk(lane, side);
    }
  }
  return out;
}

// ------------------------------------------------------------------ redaction pass
const PEM_RE = /-----BEGIN[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
const KEYID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

export function redact(value) {
  if (typeof value === 'string') return value.replace(PEM_RE, '<redacted>').replace(KEYID_RE, '<redacted-key-id>');
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = /private|pem|secret|token/i.test(k) && typeof v === 'string' ? '<redacted>' : redact(v);
    }
    return out;
  }
  return value;
}

// ------------------------------------------------------------------ ledger helpers
function loadJson(p, dflt) {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return dflt; }
}

function attributionFromLedger(ledger) {
  const byStrategy = {};
  for (const e of ledger) {
    const s = (byStrategy[e.strategy] ||= { orders: 0, filled: 0, unfilled: 0, errors: 0, contracts: 0 });
    s.orders++;
    if (e.status === 'filled' || e.status === 'partial') { s.filled++; s.contracts += Number(e.fill_count || 0); }
    else if (e.status === 'error') s.errors++;
    else s.unfilled++;
  }
  return byStrategy;
}

// ------------------------------------------------------------------------ main
async function main() {
  const args = process.argv.slice(2);
  const forceDry = args.includes('--dry-run');
  // Double opt-in (issue #118 / F-B3-3): an order POST needs BOTH the explicit
  // --place flag AND KALSHI_ALLOW_DEMO_ORDERS=1 in the environment. Anything
  // less runs read-only (account sync still happens when credentials exist).
  let place = args.includes('--place') && process.env.KALSHI_ALLOW_DEMO_ORDERS === '1' && !forceDry;
  const maxOrdersArg = args.indexOf('--max-orders');
  const maxOrders = maxOrdersArg >= 0 ? parseInt(args[maxOrdersArg + 1], 10) || LIMITS.maxOrdersPerRun : LIMITS.maxOrdersPerRun;

  const creds = credentials();
  let mode = creds.configured ? (place ? 'live' : 'read-only') : 'dry-run';
  const now = Date.now();
  const iso = new Date(now).toISOString();
  const ledgerPath = path.join(ROOT, 'data/live/demo-trades.json');
  const accountPath = path.join(ROOT, 'data/live/demo-account.json');
  mkdirSync(path.dirname(ledgerPath), { recursive: true });

  const prevLedger = loadJson(ledgerPath, { ledger: [] });
  const ledger = Array.isArray(prevLedger.ledger) ? prevLedger.ledger : [];

  // ---- signal intake (alerts produced by the collector's deterministic engine)
  const alertsDoc = loadJson(path.join(ROOT, 'data/live/alerts.json'), { alerts: [] });
  const marketsDoc = loadJson(path.join(ROOT, 'data/live/markets.json'), []);
  const marketByTicker = new Map((Array.isArray(marketsDoc) ? marketsDoc : []).map((m) => [m.ticker, m]));
  const candidateDoc = loadJson(path.join(ROOT, 'data/strategy-lab/candidate.json'), { candidates: [] });
  const candidate = (candidateDoc.candidates || [])[0] || null;

  const recentKeys = new Set(
    ledger
      .filter((e) => now - Date.parse(e.iso) < LIMITS.cooldownHoursPerTickerStrategy * 3_600_000)
      .map((e) => `${e.ticker}|${e.strategy}`),
  );
  // Only entries that actually reached the exchange count against the daily
  // order cap; dry-run/read-only/error/blocked intents do not.
  const SUBMITTED = new Set(['submitted', 'resting', 'partial', 'filled', 'canceled']);
  const countsDaily = (e) => SUBMITTED.has(String(e.status)) || (Number(e.http_status) >= 200 && Number(e.http_status) < 300);
  const todayCount = ledger.filter((e) => String(e.iso).slice(0, 10) === iso.slice(0, 10) && countsDaily(e)).length;

  // Signal intake with freshness + order-book gates (issue #118 / F-B3-2).
  // Every rejected candidate is recorded with its reason so the ledger shows
  // exactly why nothing was traded.
  const orderbooksDoc = loadJson(path.join(ROOT, 'data/live/orderbooks.json'), { orderbooks: {} });
  const bookByTicker = orderbooksDoc.orderbooks || {};
  const blocked = [];
  const intents = [];
  const seenTicker = new Set();
  const alerts = [...(alertsDoc.alerts || [])].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  for (const alert of alerts) {
    if (intents.length >= maxOrders) break;
    if (todayCount + intents.length >= LIMITS.maxDailyOrders) break;
    const market = marketByTicker.get(alert.ticker);
    if (!market || !marketTradable(market)) { blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, reasons: ['market-not-open'] }); continue; }
    if (seenTicker.has(alert.ticker)) { blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, reasons: ['lane-already-taken-this-run'] }); continue; }
    const sf = signalFreshness(alert, { nowMs: now, limits: LIMITS });
    if (!sf.ok) { blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, reasons: sf.reasons, ageSeconds: sf.ageSeconds }); continue; }

    // Freshest order book for this ticker: prefer the collector's embedded
    // alert snapshot, fall back to orderbooks.json; both carry fetchedAt.
    const embedded = alert.orderbook || null;
    const stored = bookByTicker[alert.ticker] || null;
    let book = null;
    if (embedded && stored) book = (stampMs(embedded.fetchedAt) || 0) >= (stampMs(stored.fetchedAt) || 0) ? embedded : stored;
    else book = embedded || stored;
    const qf = quoteFreshness({ book, nowMs: now, limits: LIMITS });
    if (!qf.ok) { blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, reasons: qf.reasons, ageSeconds: qf.ageSeconds }); continue; }
    if (!(Number.isFinite(Number(book.bestYesBid)) && Number.isFinite(Number(book.bestNoBid)) && Number(book.bestYesBid) > 0 && Number(book.bestNoBid) > 0)) {
      blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, reasons: ['orderbook-one-sided'] }); continue;
    }
    // Executable YES-side prices from the two-sided book (official: yes ask =
    // 1 - best no bid; no ask = 1 - best yes bid).
    const execYesAsk = 1 - Number(book.bestNoBid);
    const execNoAsk = 1 - Number(book.bestYesBid);
    const execSpread = Math.max(0, execYesAsk - (1 - execNoAsk));
    if (execSpread > LIMITS.maxSpread) { blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, reasons: ['spread-too-wide'], spread: Number(execSpread.toFixed(4)) }); continue; }

    const fresh = intentsFromAlert(alert, market, {
      candidate,
      limits: { ...LIMITS, maxOrdersPerRun: maxOrders },
    });
    // One lane per ticker per run (issue #118 / F-B3-4): the first allowed lane
    // is kept; the opposite lane is recorded as skipped, never submitted against
    // the same ticker in the same run.
    let takenThisTicker = false;
    for (const intent of fresh) {
      if (intents.length >= maxOrders) break;
      if (recentKeys.has(`${intent.ticker}|${intent.strategy}`)) { blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, strategy: intent.strategy, reasons: ['cooldown'] }); continue; }
      if (takenThisTicker) { blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, strategy: intent.strategy, reasons: ['opposing-lane-skipped'] }); continue; }
      // Re-price at the fresh executable quote and require enough depth.
      // execPrice is the economic YES/NO outcome price. V2 instead requires the
      // YES-book price, so a NO ask of 0.40 becomes an ask at YES price 0.60.
      const execPrice = intent.economic_side === 'yes' ? execYesAsk : execNoAsk;
      const execYesPrice = intent.economic_side === 'yes' ? execPrice : 1 - execPrice;
      const size = availableSize(book, intent.economic_side);
      if (!Number.isFinite(execPrice) || execPrice <= 0 || execPrice >= 1 ||
          !Number.isFinite(execYesPrice) || execYesPrice < LIMITS.minYesPrice || execYesPrice > LIMITS.maxYesPrice) {
        blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, strategy: intent.strategy, reasons: ['exec-price-out-of-bounds'], execPrice, yesPrice: execYesPrice }); continue;
      }
      if (size === null || size < intent.count) {
        blocked.push({ ticker: alert.ticker, alert_id: alert.id || null, strategy: intent.strategy, reasons: ['insufficient-depth'], available: size }); continue;
      }
      intent.outcome_price = Number(execPrice.toFixed(4));
      intent.yes_price = Number(execYesPrice.toFixed(4));
      intent.quote = { fetchedAt: book.fetchedAt, quoteAgeSeconds: qf.ageSeconds, available: size, source: 'orderbook-implied-ask' };
      if (candidate && intent.strategy === 'demo-candidate') intent.params = candidate.params;
      intents.push(intent);
      seenTicker.add(intent.ticker);
      takenThisTicker = true;
    }
  }

  // ---- optional authenticated account sync (read-only; works in 'read-only' mode too)
  // Paginated and fail-closed (issue #118 / F-B3-1): each read records whether
  // the full list was retrieved. Any failed or truncated read blocks order
  // submission for this run.
  const account = {
    generated_at: iso,
    generated_at_unix: Math.floor(now / 1000),
    mode,
    environment: 'Kalshi DEMO (mock funds) — https://docs.kalshi.com/getting_started/demo_env',
    auth: { configured: creds.configured, key_id: '<redacted-key-id>' },
    balance: null,
    positions: [],
    orders: [],
    reads: { balance: false, positions: false, orders: false },
    sources: {
      balance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
      positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
      orders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
      create_order_v2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
      signing: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
    },
    errors: [],
  };

  let fetchedOrders = [];
  if (creds.configured) {
    const call = async (method, reqPath, body) => {
      const headers = signHeaders({ method, path: reqPath, keyId: creds.keyId, pem: creds.pem, nowMs: Date.now() });
      const res = await fetch(DEMO_BASE + reqPath, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* keep raw */ }
      return { status: res.status, json, raw: text.slice(0, 2000) };
    };
    // Cursor pagination (official: `cursor` response field + `cursor` query
    // param on Get Positions / Get Orders). Incomplete pagination => fail closed.
    const readAll = async (step, basePath, listKey) => {
      const items = [];
      let cursor = '';
      for (let page = 0; page < LIMITS.maxAccountPages; page++) {
        const sep = basePath.includes('?') ? '&' : '?';
        const r = await call('GET', `${basePath}${cursor ? `${sep}cursor=${encodeURIComponent(cursor)}` : ''}`);
        if (r.status !== 200 || !r.json) {
          account.errors.push({ step, status: r.status, body: r.raw.slice(0, 300) });
          return { complete: false, items };
        }
        const pageItems = Array.isArray(r.json[listKey]) ? r.json[listKey] : null;
        if (!pageItems) {
          account.errors.push({ step, status: r.status, error: `missing ${listKey}` });
          return { complete: false, items };
        }
        items.push(...pageItems);
        cursor = r.json.cursor ? String(r.json.cursor) : '';
        if (!cursor) return { complete: true, items };
      }
      account.errors.push({ step, status: 200, error: `pagination exceeded ${LIMITS.maxAccountPages} pages` });
      return { complete: false, items };
    };

    try {
      const bal = await call('GET', '/portfolio/balance');
      if (bal.status === 200 && bal.json) {
        account.balance = {
          balance: bal.json.balance ?? null,
          balance_dollars: bal.json.balance_dollars ?? null,
          portfolio_value: bal.json.portfolio_value ?? null,
          portfolio_value_dollars: bal.json.portfolio_value_dollars ?? null,
          updated_ts: bal.json.updated_ts ?? null,
        };
        account.reads.balance = Number.isFinite(Number(bal.json.balance));
      } else account.errors.push({ step: 'balance', status: bal.status, body: bal.raw.slice(0, 300) });
    } catch (e) { account.errors.push({ step: 'balance', error: String(e.message || e).slice(0, 200) }); }

    try {
      const pos = await readAll('positions', '/portfolio/positions?limit=1000&count_filter=position', 'market_positions');
      account.positions = pos.items.map((p) => ({
        ticker: p.ticker ?? null,
        position_fp: p.position_fp ?? null,
        market_exposure_dollars: p.market_exposure_dollars ?? null,
        realized_pnl_dollars: p.realized_pnl_dollars ?? null,
        fees_paid_dollars: p.fees_paid_dollars ?? null,
        last_updated_ts: p.last_updated_ts ?? null,
      }));
      account.reads.positions = pos.complete;
    } catch (e) { account.errors.push({ step: 'positions', error: String(e.message || e).slice(0, 200) }); }

    try {
      const ords = await readAll('orders', '/portfolio/orders?limit=100', 'orders');
      fetchedOrders = ords.items;
      account.orders = fetchedOrders.map((o) => ({
        order_id: o.order_id ?? null,
        client_order_id: o.client_order_id ?? null,
        ticker: o.ticker ?? null,
        book_side: o.book_side ?? null,
        outcome_side: o.outcome_side ?? null,
        action: o.action ?? null,
        status: o.status ?? null,
        yes_price_dollars: o.yes_price_dollars ?? null,
        fill_count_fp: o.fill_count_fp ?? null,
        remaining_count_fp: o.remaining_count_fp ?? null,
        taker_fees_dollars: o.taker_fees_dollars ?? null,
        created_time: o.created_time ?? null,
        last_update_time: o.last_update_time ?? null,
      }));
      account.reads.orders = ords.complete;
    } catch (e) { account.errors.push({ step: 'orders', error: String(e.message || e).slice(0, 200) }); }
  }

  // ---- account-state gate + limit enforcement (issue #118 / F-B3-1)
  const acctState = evaluateAccountState({
    reads: account.reads,
    balance: account.balance,
    positions: account.positions,
    orders: account.orders,
  });
  const room = limitRoom({
    openPositionCount: acctState.openPositions.length,
    restingOrderCount: acctState.restingOrders.length,
    dailyOrders: todayCount,
    limits: LIMITS,
  });
  const execution = {
    requested: place ? 'place' : 'read-only',
    accountStateOk: acctState.ok,
    accountStateErrors: acctState.errors,
    openPositions: acctState.openPositions.length,
    restingOrders: acctState.restingOrders.length,
    dailyOrdersToday: todayCount,
    room: room.room,
    positionRoom: room.positionRoom,
    dailyRoom: room.dailyRoom,
  };
  // Fail closed: if the account could not be fully read, no order may be sent.
  if (place && !acctState.ok) {
    execution.blocked = `account-read-incomplete:${acctState.errors.join('+')}`;
    place = false;
  } else if (place && room.room <= 0) {
    execution.blocked = room.positionRoom <= 0 ? 'position-cap-reached' : 'daily-order-cap-reached';
    place = false;
  }
  // Cap this run's intents to the remaining limit room.
  const allowedIntents = intents.slice(0, Math.max(0, Math.min(maxOrders, room.room)));
  const skippedByRoom = intents.slice(allowedIntents.length);
  for (const s of skippedByRoom) blocked.push({ ticker: s.ticker, alert_id: s.alert_id || null, strategy: s.strategy, reasons: [room.positionRoom <= 0 ? 'position-cap-reached' : room.dailyRoom <= 0 ? 'daily-order-cap-reached' : 'max-orders-per-run'] });
  intents.length = 0;
  intents.push(...allowedIntents);

  // Mode reflects the final decision after the fail-closed gate: if execution
  // was blocked, the run is a read-only sync even though --place was passed.
  mode = creds.configured ? (place ? 'live' : 'read-only') : 'dry-run';
  account.mode = mode;

  // ---- place (or simulate) the intent orders
  const placed = [];
  for (const intent of intents) {
    const entry = {
      id: `${intent.ticker}|${intent.strategy}|${iso}`,
      ts: now,
      iso,
      ...intent,
      client_order_id: newClientOrderId('zcx1'),
      order_id: null,
      fill_count: null,
      remaining_count: null,
      status: creds.configured
        ? (place ? 'submitted' : (execution.blocked ? 'blocked-by-gate' : 'not-submitted-read-only'))
        : 'dry-run',
      response: null,
      sources: {
        market: `https://external-api.demo.kalshi.co/trade-api/v2/markets/${intent.ticker}`,
        order_docs: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
        kalshi_event: `https://kalshi.com/events/${intent.event_ticker || ''}`,
      },
    };
    // Build the exact V2 body for dry-run/read-only evidence as well as live
    // submission. Tests can therefore verify the payload without any network.
    entry.v2_payload = buildOrderPayload({
      ticker: intent.ticker,
      bookSide: intent.book_side,
      yesPrice: intent.yes_price,
      count: intent.count,
      clientOrderId: entry.client_order_id,
    });
    if (creds.configured && place) {
      try {
        const headers = signHeaders({ method: 'POST', path: '/portfolio/events/orders', keyId: creds.keyId, pem: creds.pem, nowMs: Date.now() });
        const res = await fetch(DEMO_BASE + '/portfolio/events/orders', { method: 'POST', headers, body: JSON.stringify(entry.v2_payload) });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* raw below */ }
        entry.http_status = res.status;
        if (json && (json.order_id || json.client_order_id)) {
          entry.order_id = json.order_id ?? null;
          entry.fill_count = json.fill_count ?? null;
          entry.remaining_count = json.remaining_count ?? null;
          const remaining = Number(json.remaining_count);
          const filled = Number(json.fill_count);
          entry.status = Number.isFinite(filled) && filled >= intent.count ? 'filled'
            : Number.isFinite(filled) && filled > 0 ? 'partial'
              : 'submitted';
          entry.response = { ts_ms: json.ts_ms ?? null };
        } else {
          entry.status = 'error';
          entry.response = { error: json ? (json.message || json.code || JSON.stringify(json)).slice(0, 300) : text.slice(0, 300) };
        }
      } catch (e) {
        entry.status = 'error';
        entry.response = { error: String(e.message || e).slice(0, 300) };
      }
    } else {
      entry.response = { note: creds.configured ? 'read-only run: order not submitted (use --place or KALSHI_ALLOW_DEMO_ORDERS=1)' : 'dry-run: no credentials configured; order not submitted' };
    }
    ledger.push(entry);
    placed.push(entry);
  }

  // ---- update ledger entry statuses from fetched orders (fill reconciliation)
  if (fetchedOrders.length) {
    const byClient = new Map(fetchedOrders.map((o) => [o.client_order_id, o]));
    for (const e of ledger) {
      const o = e.client_order_id ? byClient.get(e.client_order_id) : null;
      if (!o) continue;
      e.fill_count = o.fill_count_fp ?? e.fill_count;
      e.remaining_count = o.remaining_count_fp ?? e.remaining_count;
      e.order_id = o.order_id ?? e.order_id;
      if (o.status === 'executed') e.status = 'filled';
      else if (o.status === 'canceled') e.status = e.status === 'filled' ? e.status : 'canceled';
      else if (o.status === 'resting' && e.status === 'submitted') e.status = 'resting';
    }
  }

  account.attribution = { by_strategy: attributionFromLedger(ledger) };
  account.execution = execution;
  const outLedger = {
    generated_at: iso,
    generated_at_unix: Math.floor(now / 1000),
    mode,
    limits: LIMITS,
    execution,
    blocked: blocked.slice(0, 200),
    note: 'Forward-test ledger for the Kalshi DEMO account (mock funds). Paper simulation lives in data/live/portfolio.json; this file records actual demo-order activity and intents.',
    sources: {
      create_order_v2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
      get_orders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
      hypothesis: 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/data/strategy-lab/HYPOTHESIS.md',
    },
    ledger,
  };

  writeFileSync(ledgerPath, JSON.stringify(redact(outLedger), null, 2));
  writeFileSync(accountPath, JSON.stringify(redact(account), null, 2));
  console.log(`[demo-trade] mode=${mode} intents=${intents.length} placed=${placed.length} blocked=${blocked.length} ledger=${ledger.length} positions=${account.positions.length} errors=${account.errors.length}${execution.blocked ? ` gate=${execution.blocked}` : ''}`);
  for (const p of placed) console.log(`  ${p.status.padEnd(12)} ${p.strategy.padEnd(20)} ${p.ticker} ${p.economic_side} @ ${p.outcome_price} (V2 YES ${p.book_side} @ ${p.yes_price}) x${p.count}`);
}

// Run as CLI (not when imported by tests).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((e) => {
    console.error('[demo-trade] fatal:', e.message || e);
    process.exit(1);
  });
}
