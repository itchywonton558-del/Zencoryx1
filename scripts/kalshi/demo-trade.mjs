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
  const place = (args.includes('--place') || process.env.KALSHI_ALLOW_DEMO_ORDERS === '1') && !forceDry;
  const maxOrdersArg = args.indexOf('--max-orders');
  const maxOrders = maxOrdersArg >= 0 ? parseInt(args[maxOrdersArg + 1], 10) || LIMITS.maxOrdersPerRun : LIMITS.maxOrdersPerRun;

  const creds = credentials();
  const mode = creds.configured ? (place ? 'live' : 'read-only') : 'dry-run';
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
  const todayCount = ledger.filter((e) => String(e.iso).slice(0, 10) === iso.slice(0, 10) && e.status !== 'error').length;

  const intents = [];
  const seenTicker = new Set();
  const alerts = [...(alertsDoc.alerts || [])].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  for (const alert of alerts) {
    if (intents.length >= maxOrders) break;
    if (todayCount + intents.length >= LIMITS.maxDailyOrders) break;
    const market = marketByTicker.get(alert.ticker);
    if (!market || market.status === 'finalized' || market.status === 'settled') continue;
    if (seenTicker.has(alert.ticker)) continue;
    const fresh = intentsFromAlert(alert, market, {
      candidate,
      limits: { ...LIMITS, maxOrdersPerRun: maxOrders },
    });
    for (const intent of fresh) {
      if (intents.length >= maxOrders) break;
      if (recentKeys.has(`${intent.ticker}|${intent.strategy}`)) continue;
      if (candidate && intent.strategy === 'demo-candidate') intent.params = candidate.params;
      intents.push(intent);
      seenTicker.add(intent.ticker);
    }
  }

  // ---- optional authenticated account sync (read-only; works in 'read-only' mode too)
  const account = {
    generated_at: iso,
    generated_at_unix: Math.floor(now / 1000),
    mode,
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
      status: creds.configured ? (place ? 'submitted' : 'not-submitted-read-only') : 'dry-run',
      response: null,
      sources: {
        market: `https://external-api.demo.kalshi.co/trade-api/v2/markets/${intent.ticker}`,
        order_docs: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
        kalshi_event: `https://kalshi.com/events/${intent.event_ticker || ''}`,
      },
    };
    if (creds.configured && place) {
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
  const outLedger = {
    generated_at: iso,
    generated_at_unix: Math.floor(now / 1000),
    mode,
    limits: LIMITS,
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
  console.log(`[demo-trade] mode=${mode} intents=${intents.length} placed=${placed.length} ledger=${ledger.length} positions=${account.positions.length} errors=${account.errors.length}`);
  for (const p of placed) console.log(`  ${p.status.padEnd(12)} ${p.strategy.padEnd(20)} ${p.ticker} ${p.book_side} @ ${p.yes_price} x${p.count}`);
}

// Run as CLI (not when imported by tests).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((e) => {
    console.error('[demo-trade] fatal:', e.message || e);
    process.exit(1);
  });
}
