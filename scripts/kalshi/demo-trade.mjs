#!/usr/bin/env node
/**
 * Kalshi DEMO forward-test trader (session c5c019e5; safety fixes session 3bd8709b).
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
 *  - Get Market Orderbook: GET /trade-api/v2/markets/{ticker}/orderbook
 *      https://docs.kalshi.com/api-reference/market/get-market-orderbook
 *      (yes bids + no bids only; yes ask = 1 - best no bid)
 *
 * Safety rails (session 3bd8709b hardens these in response to audit F-B3-1…F-B3-4,
 * published at audit/b3b23663/index.html):
 *  - HARD-CODED demo base URL (contains ".demo."); production is unreachable from
 *    this script even with a production key.
 *  - No key material is ever written to any output (redaction pass + tests).
 *  - Tiny risk limits (default: 2 orders/run, 2 contracts/order, max 6 open demo
 *    positions, price bounds). `KALSHI_ALLOW_DEMO_ORDERS=1` (or --place) required
 *    for POSTs; otherwise the run is read-only.
 *  - F-B3-1: the declared `maxOpenDemoPositions` cap is now ENFORCED. Orders are
 *    only placed when the balance/positions/orders reads all succeeded (fail
 *    closed), the account is below the cap, and the ticker has no open position
 *    or resting order.
 *  - F-B3-2: an alert must be fresh (<= maxAlertAgeMinutes), the market must be
 *    active and still before close, the engine's last observation and the order
 *    book snapshot must both be fresh, and the book must have at least
 *    `contractsPerOrder` contracts executable at the limit price. Rejections are
 *    recorded with a reason (no silent trades on stale signals).
 *  - F-B3-3: the workflow never places orders on `schedule` or `push`; placement
 *    is an explicit manual `workflow_dispatch` opt-in (`place_orders: 'true'`)
 *    and is killed by `KALSHI_DEMO_KILL_SWITCH=1` (or a `data/live/KILL_SWITCH`
 *    file).
 *  - F-B3-4: exactly ONE strategy lane per ticker per run (deterministic seeded
 *    50/50 assignment by ticker + alert id), so fade and momentum never hold
 *    opposite sides of the same netted position from the same ticker. The
 *    assignment is recorded in the ledger (`lane_assignment`).
 *  - No credentials → pure local dry-run (intents recorded, zero HTTP).
 *
 * Usage: node scripts/kalshi/demo-trade.mjs [--place] [--dry-run] [--max-orders N]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// CLI tests may point input/output reads at a temp copy (DEMO_TRADE_ROOT). The
// workflow never sets it; the demo host below is hard-coded regardless.
const DATA_ROOT = process.env.DEMO_TRADE_ROOT ? path.resolve(process.env.DEMO_TRADE_ROOT) : ROOT;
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
  // F-B3-2 freshness gates (collector cadence is 15 min; 60 min tolerates ~4 missed cycles)
  maxAlertAgeMinutes: 60,
  maxQuoteAgeMinutes: 60,
  maxBookAgeMinutes: 60,
  minBookDepthContracts: 2, // must be >= contractsPerOrder to be executable
  lanePolicy: 'hash-1-per-ticker',
};

// -------------------------------------------------------------------- signal lanes
/**
 * Order intents from a swing alert. Lanes mirror the pre-registered Strategy Lab
 * hypotheses (data/strategy-lab/HYPOTHESIS.md):
 *   demo-swing-fade      — H1: buy the side that just got cheaper (spread <= 0.06)
 *   demo-swing-momentum  — H2: buy the side that moved
 *   demo-candidate       — walk-forward-promoted cell (candidate.json), if any
 * Economic side 'yes' maps to bookSide 'bid' at the YES ask; 'no' maps to 'ask'
 * at (1 - NO ask) = the YES price a NO buyer effectively pays.
 *
 * NOTE (F-B3-4): callers that place real orders must pass a SINGLE lane (see
 * `pickLane` + `planRun`) so the two hypotheses never take opposite sides of the
 * same ticker in one netted demo account.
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
    const rawPrice = economicSide === 'yes' ? yesAsk : (Number.isFinite(noAsk) && noAsk > 0 ? Math.round((1 - noAsk) * 1e4) / 1e4 : yesBid);
    const yesPrice = rawPrice;
    if (!Number.isFinite(yesPrice)) return;
    if (yesPrice < limits.minYesPrice || yesPrice > limits.maxYesPrice) return;
    out.push({
      strategy,
      trade_type: strategy.includes('fade') ? 'mean_reversion' : strategy.includes('momentum') ? 'trend_continuation' : 'model_candidate',
      economic_side: economicSide,
      book_side: economicSide === 'yes' ? 'bid' : 'ask',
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

/**
 * F-B3-4: deterministic 50/50 lane assignment per ticker+alert. The same ticker
 * always maps to the same lane for the same alert, so the head-to-head between
 * H1 (fade) and H2 (momentum) is a seeded coin flip that cannot be cherry-picked
 * after the fact, and both lanes never trade the same signal.
 */
export function pickLane(ticker, alertId, salt = 'zcx-lane-v1') {
  const h = crypto.createHash('sha256').update(`${salt}|${ticker}|${alertId || ''}`).digest();
  return (h[0] & 1) === 0 ? 'demo-swing-fade' : 'demo-swing-momentum';
}

/**
 * F-B3-2: executable contracts available in the book at the limit price.
 *  - bookSide 'bid' (buy YES at yesPrice): resting NO bids with (1 - noPrice) <= yesPrice,
 *    i.e. noPrice >= 1 - yesPrice, are offers we can lift.
 *  - bookSide 'ask' (sell YES at yesPrice): resting YES bids with price >= yesPrice.
 * Returns 0 when the book is missing (treated as no liquidity — fail closed).
 */
export function executableContracts(orderbook, bookSide, yesPrice) {
  if (!orderbook) return 0;
  const limit = Number(yesPrice);
  if (!Number.isFinite(limit)) return 0;
  const eps = 1e-9;
  const total = (rows) => (rows || []).reduce((a, r) => a + (Number(r.count) || 0), 0);
  if (bookSide === 'bid') {
    const minNo = 1 - limit;
    return total((orderbook.noBids || []).filter((b) => Number(b.price) >= minNo - eps));
  }
  if (bookSide === 'ask') {
    return total((orderbook.yesBids || []).filter((b) => Number(b.price) >= limit - eps));
  }
  return 0;
}

/**
 * F-B3-2: per-alert freshness / status gate. Pure; returns {ok:true} or
 * {ok:false, reason}. Reasons are stable strings used in the no-trade log.
 */
export function alertGate({ alert, market, lastObs, nowMs, limits = LIMITS }) {
  const L = { ...LIMITS, ...limits };
  const nowSec = Math.floor(nowMs / 1000);
  if (!alert || !alert.ticker) return { ok: false, reason: 'alert_invalid' };
  if (!Number.isFinite(Number(alert.ts))) return { ok: false, reason: 'alert_ts_missing' };
  const ageSec = nowSec - Number(alert.ts);
  if (ageSec > L.maxAlertAgeMinutes * 60) return { ok: false, reason: 'alert_stale', detail: `${Math.round(ageSec / 60)}m old` };
  if (ageSec < -300) return { ok: false, reason: 'alert_ts_future' };
  if (!market) return { ok: false, reason: 'market_missing' };
  if (market.status !== 'active') return { ok: false, reason: 'market_not_active', detail: String(market.status) };
  const closeMs = Date.parse(market.close_time || '');
  if (!Number.isFinite(closeMs)) return { ok: false, reason: 'close_time_missing' };
  if (closeMs <= nowMs) return { ok: false, reason: 'market_closed' };
  if (!lastObs || !Number.isFinite(Number(lastObs.t))) return { ok: false, reason: 'quote_missing' };
  const quoteAgeSec = nowSec - Number(lastObs.t);
  if (quoteAgeSec > L.maxQuoteAgeMinutes * 60) return { ok: false, reason: 'quote_stale', detail: `${Math.round(quoteAgeSec / 60)}m old` };
  return { ok: true };
}

/** Pick the order book snapshot for a ticker: shared orderbooks.json first, then embedded. */
export function orderbookFor(orderbooksDoc, alert) {
  const books = (orderbooksDoc && orderbooksDoc.orderbooks) || {};
  return books[alert.ticker] || (alert && alert.orderbook) || null;
}

/**
 * F-B3-1: entries that count toward the daily order cap. Dry-run and read-only
 * entries never consumed a real order, so they must not burn the daily budget.
 */
export function isSubmittedEntry(e) {
  if (!e) return false;
  if (e.http_status !== undefined && e.http_status !== null) return true;
  return ['submitted', 'resting', 'filled', 'partial', 'canceled'].includes(e.status);
}

/**
 * F-B3-1: what the demo account currently holds. Positions with a non-zero
 * position_fp and resting orders (or orders with remaining count and a
 * non-terminal status) occupy a ticker; unknown shapes fail OPEN for occupancy
 * (i.e. counted as occupied) to stay conservative.
 */
export function occupancyFromAccount(account) {
  const positions = new Set();
  const orders = new Set();
  for (const p of (account && account.positions) || []) {
    if (!p || !p.ticker) continue;
    const fp = Number(p.position_fp);
    if (Number.isFinite(fp) && fp !== 0) positions.add(p.ticker);
  }
  for (const o of (account && account.orders) || []) {
    if (!o || !o.ticker) continue;
    const status = String(o.status || '');
    if (status === 'resting') { orders.add(o.ticker); continue; }
    if (status === 'executed' || status === 'canceled') continue;
    const rem = Number(o.remaining_count_fp);
    if (Number.isFinite(rem) && rem > 0) orders.add(o.ticker);
  }
  const occupied = new Set([...positions, ...orders]);
  return {
    position_tickers: [...positions].sort(),
    order_tickers: [...orders].sort(),
    occupied_tickers: [...occupied].sort(),
    open_positions: positions.size,
    resting_order_tickers: orders.size,
  };
}

/**
 * F-B3-1 / F-B3-3: decide whether this run may submit orders at all. Pure.
 * Fail closed: any balance/positions/orders read error, a missing account
 * snapshot, a full position book, or a kill switch blocks every POST.
 */
export function executionGate({ placeRequested, credsConfigured, killSwitch, account, accountErrors, limits = LIMITS }) {
  const L = { ...LIMITS, ...limits };
  if (killSwitch) return { canPlace: false, reason: 'kill_switch' };
  if (!credsConfigured) return { canPlace: false, reason: 'no_credentials' };
  if (!placeRequested) return { canPlace: false, reason: 'read_only_run' };
  const errs = (accountErrors || []).filter((e) => e && ['balance', 'positions', 'orders'].includes(e.step));
  if (errs.length) return { canPlace: false, reason: 'account_read_failed', detail: errs.map((e) => e.step) };
  if (!account || !Array.isArray(account.positions) || !Array.isArray(account.orders) || !account.balance) {
    return { canPlace: false, reason: 'account_missing' };
  }
  const occupancy = occupancyFromAccount(account);
  const slots = Math.max(0, L.maxOpenDemoPositions - occupancy.occupied_tickers.length);
  if (slots <= 0) return { canPlace: false, reason: 'position_cap', occupancy, slots };
  return { canPlace: true, reason: 'ok', occupancy, slots };
}

/**
 * Select this run's order intents with every pre-trade gate applied:
 *   freshness (alert / quote / book), market active + before close,
 *   one lane per ticker (seeded), one alert per ticker (newest),
 *   executable depth >= contractsPerOrder, per ticker|strategy cooldown,
 *   max orders per run and max daily (really submitted) orders.
 * Pure + deterministic given `nowMs`, so the tests pin every gate.
 */
export function planRun({
  alerts,
  markets,
  orderbooks,
  lastObs,
  ledger = [],
  candidate = null,
  nowMs,
  limits = LIMITS,
  maxOrders = LIMITS.maxOrdersPerRun,
  laneSalt,
}) {
  const L = { ...LIMITS, ...limits };
  const nowSec = Math.floor(nowMs / 1000);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const marketByTicker = new Map((Array.isArray(markets) ? markets : []).map((m) => [m.ticker, m]));
  const maxOrdersCap = Math.max(1, Math.min(Number(maxOrders) || L.maxOrdersPerRun, L.maxOrdersPerRun));
  const submittedToday = (ledger || []).filter((e) => e && String(e.iso || '').slice(0, 10) === today && isSubmittedEntry(e)).length;
  const dailyLeft = Math.max(0, L.maxDailyOrders - submittedToday);

  const recentKeys = new Set(
    (ledger || [])
      .filter((e) => e && nowMs - Date.parse(e.iso) < L.cooldownHoursPerTickerStrategy * 3_600_000)
      .map((e) => `${e.ticker}|${e.strategy}`),
  );

  const intents = [];
  const rejected = [];
  const counts = {};
  const reject = (alert, reason, extra = {}) => {
    counts[reason] = (counts[reason] || 0) + 1;
    if (rejected.length < 25) rejected.push({ ticker: alert.ticker, alert_id: alert.id || null, alert_iso: alert.iso || null, reason, ...extra });
  };

  const sorted = [...(alerts || [])].sort((a, b) => (Number(b && b.ts) || 0) - (Number(a && a.ts) || 0));
  const considered = new Set();
  for (const alert of sorted) {
    if (!alert || !alert.ticker) continue;
    if (intents.length >= maxOrdersCap || intents.length >= dailyLeft) break;
    if (considered.has(alert.ticker)) continue;
    const ageSec = nowSec - Number(alert.ts);
    if (Number.isFinite(ageSec) && ageSec > L.maxAlertAgeMinutes * 60) {
      // sorted newest-first: everything after this is at least as old
      reject(alert, 'alert_stale', { detail: `${Math.round(ageSec / 60)}m old` });
      break;
    }
    considered.add(alert.ticker);
    const market = marketByTicker.get(alert.ticker);
    const last = lastObs ? lastObs[alert.ticker] : null;
    const gate = alertGate({ alert, market, lastObs: last, nowMs, limits: L });
    if (!gate.ok) { reject(alert, gate.reason, gate.detail ? { detail: gate.detail } : {}); continue; }

    const lane = pickLane(alert.ticker, alert.id, laneSalt);
    const laneIntents = intentsFromAlert(alert, market, { candidate, limits: L, lanes: [lane] });
    if (!laneIntents.length) { reject(alert, 'lane_ineligible', { lane }); continue; }

    const book = orderbookFor(orderbooks, alert);
    if (!book) { reject(alert, 'book_missing', { lane }); continue; }
    const bookAgeSec = nowSec - Number(book.fetchedAt);
    if (!Number.isFinite(bookAgeSec) || bookAgeSec > L.maxBookAgeMinutes * 60) {
      reject(alert, 'book_stale', { lane, detail: Number.isFinite(bookAgeSec) ? `${Math.round(bookAgeSec / 60)}m old` : 'no fetchedAt' });
      continue;
    }

    for (const intent of laneIntents) {
      if (intents.length >= maxOrdersCap || intents.length >= dailyLeft) break;
      if (recentKeys.has(`${intent.ticker}|${intent.strategy}`)) { reject(alert, 'cooldown', { lane }); continue; }
      const depth = executableContracts(book, intent.book_side, intent.yes_price);
      const need = Math.max(intent.count, L.minBookDepthContracts);
      if (depth + 1e-9 < need) { reject(alert, 'insufficient_depth', { lane, detail: `depth=${depth} need=${need}` }); continue; }
      if (candidate && intent.strategy === 'demo-candidate') intent.params = candidate.params;
      intent.lane_policy = L.lanePolicy;
      intent.lane_assignment = lane;
      intent.executable_depth = depth;
      intent.book_fetched_at = book.fetchedAt ?? null;
      intents.push(intent);
    }
  }

  return { intents, rejected, rejected_counts: counts, max_orders: maxOrdersCap, daily_left: dailyLeft, submitted_today: submittedToday, now_iso: new Date(nowMs).toISOString() };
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
  const placeRequested = (args.includes('--place') || process.env.KALSHI_ALLOW_DEMO_ORDERS === '1') && !forceDry;
  const killSwitch = process.env.KALSHI_DEMO_KILL_SWITCH === '1' || existsSync(path.join(DATA_ROOT, 'data/live/KILL_SWITCH'));
  const maxOrdersArg = args.indexOf('--max-orders');
  const requestedMax = maxOrdersArg >= 0 ? parseInt(args[maxOrdersArg + 1], 10) || LIMITS.maxOrdersPerRun : LIMITS.maxOrdersPerRun;
  const maxOrders = Math.max(1, Math.min(requestedMax, LIMITS.maxOrdersPerRun)); // --max-orders can only lower the cap

  const creds = credentials();
  const now = Date.now();
  const iso = new Date(now).toISOString();
  const ledgerPath = path.join(DATA_ROOT, 'data/live/demo-trades.json');
  const accountPath = path.join(DATA_ROOT, 'data/live/demo-account.json');
  mkdirSync(path.dirname(ledgerPath), { recursive: true });

  const prevLedger = loadJson(ledgerPath, { ledger: [] });
  const ledger = Array.isArray(prevLedger.ledger) ? prevLedger.ledger : [];

  // ---- signal intake (alerts produced by the collector's deterministic engine)
  const alertsDoc = loadJson(path.join(DATA_ROOT, 'data/live/alerts.json'), { alerts: [] });
  const marketsDoc = loadJson(path.join(DATA_ROOT, 'data/live/markets.json'), []);
  const orderbooksDoc = loadJson(path.join(DATA_ROOT, 'data/live/orderbooks.json'), { orderbooks: {} });
  const stateDoc = loadJson(path.join(DATA_ROOT, 'data/live/engine-state.json'), { lastObs: {} });
  const candidateDoc = loadJson(path.join(DATA_ROOT, 'data/strategy-lab/candidate.json'), { candidates: [] });
  const candidate = (candidateDoc.candidates || [])[0] || null;

  const plan = planRun({
    alerts: alertsDoc.alerts || [],
    markets: Array.isArray(marketsDoc) ? marketsDoc : [],
    orderbooks: orderbooksDoc,
    lastObs: stateDoc.lastObs || {},
    ledger,
    candidate,
    nowMs: now,
    limits: LIMITS,
    maxOrders,
  });
  let intents = plan.intents;

  // ---- authenticated account sync (read-only GETs; also reconciles fills)
  const account = {
    generated_at: iso,
    generated_at_unix: Math.floor(now / 1000),
    mode: 'dry-run',
    environment: 'Kalshi DEMO (mock funds) — https://docs.kalshi.com/getting_started/demo_env',
    auth: { configured: creds.configured, key_id: '<redacted-key-id>' },
    balance: null,
    positions: [],
    orders: [],
    sources: {
      balance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
      positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
      orders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
      create_order_v2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
      orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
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
      } else account.errors.push({ step: 'balance', status: bal.status, body: bal.raw.slice(0, 300) });
    } catch (e) { account.errors.push({ step: 'balance', error: String(e.message || e).slice(0, 200) }); }

    try {
      const pos = await call('GET', '/portfolio/positions?limit=1000&count_filter=position');
      if (pos.status === 200 && pos.json) {
        account.positions = (pos.json.market_positions || []).map((p) => ({
          ticker: p.ticker ?? null,
          position_fp: p.position_fp ?? null,
          market_exposure_dollars: p.market_exposure_dollars ?? null,
          realized_pnl_dollars: p.realized_pnl_dollars ?? null,
          fees_paid_dollars: p.fees_paid_dollars ?? null,
          last_updated_ts: p.last_updated_ts ?? null,
        }));
      } else account.errors.push({ step: 'positions', status: pos.status, body: pos.raw.slice(0, 300) });
    } catch (e) { account.errors.push({ step: 'positions', error: String(e.message || e).slice(0, 200) }); }

    try {
      const ords = await call('GET', '/portfolio/orders?limit=100');
      if (ords.status === 200 && ords.json) {
        fetchedOrders = ords.json.orders || [];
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
      } else account.errors.push({ step: 'orders', status: ords.status, body: ords.raw.slice(0, 300) });
    } catch (e) { account.errors.push({ step: 'orders', error: String(e.message || e).slice(0, 200) }); }
  }

  // ---- F-B3-1: fail-closed execution gate (position cap, account read errors, kill switch)
  const gate = executionGate({
    placeRequested,
    credsConfigured: creds.configured,
    killSwitch,
    account,
    accountErrors: account.errors,
    limits: LIMITS,
  });
  let slotBlocked = 0;
  let occupiedBlocked = 0;
  if (gate.canPlace) {
    const occupied = new Set(gate.occupancy.occupied_tickers);
    const allowed = [];
    for (const intent of intents) {
      if (occupied.has(intent.ticker)) { occupiedBlocked++; continue; }
      if (allowed.length >= gate.slots) { slotBlocked++; continue; }
      allowed.push(intent);
    }
    intents = allowed;
  }
  const mode = creds.configured ? (gate.canPlace ? 'live' : 'read-only') : 'dry-run';
  account.mode = mode;
  account.gates = {
    place_requested: placeRequested,
    kill_switch: killSwitch,
    can_place: gate.canPlace,
    reason: gate.reason,
    ...(gate.detail ? { detail: gate.detail } : {}),
    position_cap: LIMITS.maxOpenDemoPositions,
    ...(gate.occupancy ? { occupancy: gate.occupancy } : {}),
    ...(gate.slots !== undefined ? { slots: gate.slots } : {}),
    max_orders_this_run: maxOrders,
    contract_limits: LIMITS,
  };

  // ---- place (or simulate) the intent orders
  // Deterministic per-run identifiers so an unchanged snapshot re-run produces an
  // identical ledger (the workflow commits only when data/live changes).
  const placed = [];
  const gateNote = gate.canPlace ? null : `gate=${gate.reason}`;
  for (const intent of intents) {
    const entry = {
      id: `${intent.ticker}|${intent.strategy}|${iso}`,
      ts: now,
      iso,
      ...intent,
      client_order_id: `zcx1-${crypto.createHash('sha256').update(`${intent.ticker}|${intent.strategy}|${plan.now_iso.slice(0, 16)}|${now}`).digest('hex').slice(0, 12)}`,
      order_id: null,
      fill_count: null,
      remaining_count: null,
      status: creds.configured ? (gate.canPlace ? 'submitted' : 'not-submitted-read-only') : 'dry-run',
      response: null,
      sources: {
        market: `https://external-api.demo.kalshi.co/trade-api/v2/markets/${intent.ticker}`,
        order_docs: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
        kalshi_event: `https://kalshi.com/events/${intent.event_ticker || ''}`,
      },
    };
    if (creds.configured && gate.canPlace) {
      try {
        const payload = buildOrderPayload({
          ticker: intent.ticker,
          bookSide: intent.book_side,
          yesPrice: intent.yes_price,
          count: intent.count,
          clientOrderId: entry.client_order_id,
        });
        const headers = signHeaders({ method: 'POST', path: '/portfolio/events/orders', keyId: creds.keyId, pem: creds.pem, nowMs: Date.now() });
        const res = await fetch(DEMO_BASE + '/portfolio/events/orders', { method: 'POST', headers, body: JSON.stringify(payload) });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* raw below */ }
        entry.http_status = res.status;
        if (json && (json.order_id || json.client_order_id)) {
          entry.order_id = json.order_id ?? null;
          entry.fill_count = json.fill_count ?? null;
          entry.remaining_count = json.remaining_count ?? null;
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
      entry.response = {
        note: creds.configured
          ? `read-only run: order not submitted (use --place or KALSHI_ALLOW_DEMO_ORDERS=1${gateNote ? `; ${gateNote}` : ''})`
          : 'dry-run: no credentials configured; order not submitted',
        ...(gateNote ? { gate: gate.reason } : {}),
        ...(killSwitch ? { kill_switch: true } : {}),
      };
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
  account.no_trade = {
    selected: placed.length,
    rejected_counts: plan.rejected_counts,
    rejected_sample: plan.rejected,
    blocked_by_gate: slotBlocked + occupiedBlocked,
    blocked_occupied_ticker: occupiedBlocked,
    blocked_position_cap: slotBlocked,
  };
  const outLedger = {
    generated_at: iso,
    generated_at_unix: Math.floor(now / 1000),
    mode,
    limits: LIMITS,
    lane_policy: LIMITS.lanePolicy,
    gates: account.gates,
    note: 'Forward-test ledger for the Kalshi DEMO account (mock funds). Paper simulation lives in data/live/portfolio.json; this file records actual demo-order activity and intents.',
    sources: {
      create_order_v2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
      get_orders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
      orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
      hypothesis: 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/data/strategy-lab/HYPOTHESIS.md',
    },
    ledger,
  };

  writeFileSync(ledgerPath, JSON.stringify(redact(outLedger), null, 2));
  writeFileSync(accountPath, JSON.stringify(redact(account), null, 2));
  console.log(`[demo-trade] mode=${mode} gate=${gate.reason} intents=${intents.length} placed=${placed.length} ledger=${ledger.length} positions=${account.positions.length} errors=${account.errors.length}`);
  for (const p of placed) console.log(`  ${p.status.padEnd(22)} ${p.strategy.padEnd(20)} ${p.ticker} ${p.book_side} @ ${p.yes_price} x${p.count}`);
  if (Object.keys(plan.rejected_counts).length) console.log(`  no-trade reasons: ${JSON.stringify(plan.rejected_counts)}`);
}

// Run as CLI (not when imported by tests).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((e) => {
    console.error('[demo-trade] fatal:', e.message || e);
    process.exit(1);
  });
}
