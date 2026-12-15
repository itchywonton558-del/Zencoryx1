/**
 * Kalshi DEMO authenticated execution proxy — Vercel Node serverless function.
 * Session 6c13b7ea (branch arena/6c13b7ea-zencoryx1).
 *
 * Purpose: close the "authenticated demo trading unexecuted" gap (F-01/F-45-03).
 * All account-touching routes are gated by DESK_ACCESS_TOKEN (fail closed).
 * The Ed25519 key lives ONLY in Vercel environment variables — never in Git.
 *
 * Env (server-side):
 *   KALSHI_DEMO_KEY_ID       — API key id (UUID)
 *   KALSHI_DEMO_PRIVATE_KEY  — Ed25519 PKCS#8 PEM (or bare base64 DER; normalized here)
 *   DESK_ACCESS_TOKEN        — gate token required for every non-health action
 *   ALLOW_DEMO_TRADES        — must be the string 'true' for action=trade|strategy_run&execute=1
 *   KALSHI_BASE_URL          — default https://external-api.demo.kalshi.co
 *
 * Actions (GET only — the operator tooling fetches URLs; trade actions require
 * execute=1 AND the token, and are hard-capped):
 *   action=health                          public: config/status only
 *   action=account                         balance + positions + fills + orders (normalized)
 *   action=balance|positions|fills|orders  individual signed reads
 *   action=trade&execute=1&ticker=&side=bid|ask&price=&count=&strategy=
 *                                          one V2 order (POST /portfolio/events/orders)
 *   action=strategy_run&execute=1[&plan_ref=main]
 *                                          fetch data/demo-trades/plan.json from GitHub raw
 *                                          and execute its candidates (per-order caps apply)
 *
 * Signing — official scheme, verified 2026-12-15 against
 * https://docs.kalshi.com/getting_started/quick_start_authenticated_requests :
 *   message = timestamp_ms + METHOD + path (full URL path from root, NO query string)
 *   Ed25519 signs the message directly; base64 in KALSHI-ACCESS-SIGNATURE.
 * Order schema — official Create Order (V2), verified 2026-12-15 against
 * https://docs.kalshi.com/api-reference/orders/create-order-v2 :
 *   POST /trade-api/v2/portfolio/events/orders
 *   {ticker, client_order_id, side: "bid"|"ask", count: "10.00", price: "0.5600",
 *    time_in_force: "good_till_canceled", ...} -> 201 {order_id, fill_count, remaining_count, ts_ms}
 */

const crypto = require('node:crypto');

const DEFAULT_BASE = 'https://external-api.demo.kalshi.co';
const API_PREFIX = '/trade-api/v2';
const GITHUB_RAW_PLAN = 'https://raw.githubusercontent.com/itchywonton558-del/Zencoryx1';

// Hard safety caps for demo smoke/strategy orders (per invocation).
const CAPS = {
  maxOrdersPerCall: 20,
  maxCountPerOrder: 10,
  maxNotionalPerOrder: 5.0,
  minPrice: 0.01,
  maxPrice: 0.99,
};

function env(name, fallback = '') {
  const v = process.env[name];
  return v === undefined || v === null ? fallback : String(v);
}

function normalizePem(maybePem) {
  let s = String(maybePem || '').trim();
  if (!s) return '';
  // Env vars sometimes carry escaped newlines.
  if (s.includes('\\n')) s = s.replace(/\\n/g, '\n');
  if (s.includes('BEGIN PRIVATE KEY') || s.includes('BEGIN OPENSSH PRIVATE KEY') || s.includes('BEGIN RSA PRIVATE KEY')) return s;
  // Bare base64 DER (PKCS#8) supplied without PEM armor.
  return `-----BEGIN PRIVATE KEY-----\n${s.replace(/\s+/g, '')}\n-----END PRIVATE KEY-----`;
}

function signHeaders(keyId, privateKeyPem, method, fullPath) {
  const ts = String(Date.now());
  const pathNoQuery = String(fullPath).split('?')[0];
  const msg = `${ts}${method.toUpperCase()}${pathNoQuery}`;
  const key = crypto.createPrivateKey(normalizePem(privateKeyPem));
  const sig = key.asymmetricKeyType === 'ed25519'
    ? crypto.sign(null, Buffer.from(msg, 'utf8'), key)
    : crypto.sign('sha256', Buffer.from(msg, 'utf8'), {
        key,
        padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
        saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
      });
  return {
    'KALSHI-ACCESS-KEY': keyId,
    'KALSHI-ACCESS-TIMESTAMP': ts,
    'KALSHI-ACCESS-SIGNATURE': sig.toString('base64'),
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

async function kalshi(method, apiPath, body) {
  const base = env('KALSHI_BASE_URL', DEFAULT_BASE).replace(/\/+$/, '');
  const keyId = env('KALSHI_DEMO_KEY_ID') || env('KALSHI_KEY_ID');
  const pem = env('KALSHI_DEMO_PRIVATE_KEY') || env('KALSHI_PRIVATE_KEY');
  if (!keyId || !pem) {
    const err = new Error('credentials_not_configured');
    err.status = 503;
    throw err;
  }
  const fullPath = apiPath.startsWith(API_PREFIX) ? apiPath : `${API_PREFIX}${apiPath.startsWith('/') ? '' : '/'}${apiPath}`;
  const headers = signHeaders(keyId, pem, method, fullPath);
  const res = await fetch(base + fullPath, {
    method: method.toUpperCase(),
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* keep raw */ }
  return { ok: res.ok, status: res.status, json, text: text.slice(0, 400) };
}

/** Normalized read of account state. Numbers left as returned; never inferred. */
function normalizeAccount(parts) {
  const b = parts.balance && parts.balance.ok ? parts.balance.json : null;
  const p = parts.positions && parts.positions.ok ? parts.positions.json : null;
  const f = parts.fills && parts.fills.ok ? parts.fills.json : null;
  const o = parts.orders && parts.orders.ok ? parts.orders.json : null;
  return {
    balance: b ? {
      balance: b.balance ?? null,
      balance_fp: b.balance_fp ?? null,
      payout: b.payout ?? null,
      fees_paid: b.fees_paid ?? null,
      raw: b,
    } : null,
    positions: p ? (p.market_positions || p.positions || []) : [],
    fills: f ? (f.fills || []) : [],
    orders: o ? (o.orders || []) : [],
    statuses: {
      balance: parts.balance ? parts.balance.status : null,
      positions: parts.positions ? parts.positions.status : null,
      fills: parts.fills ? parts.fills.status : null,
      orders: parts.orders ? parts.orders.status : null,
    },
  };
}

/**
 * Build one Create Order (V2) payload. Field names/shape per official docs
 * (count and price are fixed-point STRINGS). Throws on cap violations.
 *
 * Side semantics (repo-standard mapping, see server/index.js handleCreateOrder;
 * V2 quotes from the YES side — "single-book bid/ask"):
 *   yes (buy YES)  -> side: "bid", price = yes ask
 *   no  (buy NO)   -> side: "ask", price = 1 − no ask   (sell YES ≡ buy NO)
 *   bid/ask        -> passed through unchanged (price already YES-quoted)
 */
function buildOrderPayload({ ticker, side, price, count, strategy }) {
  const t = String(ticker || '').trim();
  if (!t) throw new Error('ticker_required');
  const s = String(side || '').toLowerCase();
  const p = Number(price);
  if (!Number.isFinite(p) || p < CAPS.minPrice || p > CAPS.maxPrice) throw new Error('price_out_of_range');
  const c = Number(count);
  if (!Number.isInteger(c) || c < 1 || c > CAPS.maxCountPerOrder) throw new Error('count_out_of_range');
  if (p * c > CAPS.maxNotionalPerOrder) throw new Error('notional_cap_exceeded');
  let v2Side;
  let v2Price;
  if (s === 'yes') { v2Side = 'bid'; v2Price = p; }
  else if (s === 'no') { v2Side = 'ask'; v2Price = 1 - p; }
  else if (s === 'bid' || s === 'ask') { v2Side = s; v2Price = p; }
  else throw new Error('side_must_be_yes_no_bid_or_ask');
  if (v2Price * c > CAPS.maxNotionalPerOrder) throw new Error('notional_cap_exceeded');
  const strat = String(strategy || 'unspecified').replace(/[^a-z0-9-]/gi, '').slice(0, 32) || 'unspecified';
  return {
    ticker: t,
    client_order_id: `z6c13-${strat}-${crypto.randomUUID()}`,
    side: v2Side,
    count: c.toFixed(2),
    price: Number(v2Price).toFixed(4),
    time_in_force: 'good_till_canceled',
    self_trade_prevention_type: 'taker_at_cross',
    post_only: false,
    cancel_order_on_pause: false,
    reduce_only: false,
    subaccount: 0,
    exchange_index: 0,
    semantic: { side: s, price: p },
  };
}

async function executeOrder(payload, strategy) {
  const { semantic, ...orderBody } = payload;
  const res = await kalshi('POST', '/portfolio/events/orders', orderBody);
  return {
    strategy: strategy || 'unspecified',
    ticker: payload.ticker,
    side: payload.side,
    semanticSide: semantic ? semantic.side : null,
    price: payload.price,
    count: payload.count,
    client_order_id: payload.client_order_id,
    httpStatus: res.status,
    accepted: res.status === 201,
    result: res.ok ? {
      order_id: res.json?.order_id ?? res.json?.order?.order_id ?? null,
      fill_count: res.json?.fill_count ?? res.json?.order?.fill_count ?? null,
      remaining_count: res.json?.remaining_count ?? res.json?.order?.remaining_count ?? null,
      ts_ms: res.json?.ts_ms ?? null,
    } : { error: res.text },
  };
}

function gate(req) {
  const token = env('DESK_ACCESS_TOKEN');
  if (!token) return { ok: false, reason: 'desk_token_not_configured_fail_closed' };
  const supplied = req.query.token || req.headers['x-desk-token'] || '';
  if (String(supplied) !== token) return { ok: false, reason: 'invalid_token' };
  return { ok: true };
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://itchywonton558-del.github.io');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, x-desk-token, content-type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  const q = req.query || {};
  const action = String(q.action || 'health');
  const generatedIso = new Date().toISOString();
  const authConfigured = Boolean((env('KALSHI_DEMO_KEY_ID') || env('KALSHI_KEY_ID')) && (env('KALSHI_DEMO_PRIVATE_KEY') || env('KALSHI_PRIVATE_KEY')));
  const tradesAllowed = authConfigured && env('ALLOW_DEMO_TRADES') === 'true' && Boolean(env('DESK_ACCESS_TOKEN'));

  if (action === 'health') {
    res.status(200).json({
      ok: true, service: 'zencoryx-demo-exec', generatedIso, environment: 'demo',
      apiBase: env('KALSHI_BASE_URL', DEFAULT_BASE), authConfigured, tradesAllowed,
      caps: CAPS,
      docs: {
        auth: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
        createOrderV2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
        apiEnvironments: 'https://docs.kalshi.com/getting_started/api_environments',
      },
    });
    return;
  }

  const g = gate(req);
  if (!g.ok) { res.status(403).json({ ok: false, code: 'private_routes_locked', reason: g.reason, generatedIso }); return; }

  try {
    if (['account', 'balance', 'positions', 'fills', 'orders'].includes(action)) {
      const want = action === 'account' ? ['balance', 'positions', 'fills', 'orders'] : [action];
      const parts = {};
      for (const w of want) {
        const path = w === 'balance' ? '/portfolio/balance'
          : w === 'positions' ? '/portfolio/positions?limit=100&settlement_status=unsettled'
          : w === 'fills' ? '/portfolio/fills?limit=100'
          : '/portfolio/orders?limit=100&status=open';
        parts[w] = await kalshi('GET', path);
      }
      const data = action === 'account' ? normalizeAccount(parts) : parts[action].ok ? parts[action].json : { error: parts[action].text };
      res.status(200).json({ ok: true, action, generatedIso, environment: 'demo', data, statuses: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.status])) });
      return;
    }

    if (action === 'trade') {
      if (env('ALLOW_DEMO_TRADES') !== 'true' || String(q.execute) !== '1') {
        res.status(403).json({ ok: false, code: 'trades_disabled', message: 'Set ALLOW_DEMO_TRADES=true and pass execute=1.', generatedIso });
        return;
      }
      const payload = buildOrderPayload({ ticker: q.ticker, side: q.side, price: q.price, count: q.count, strategy: q.strategy });
      const exec = await executeOrder(payload, q.strategy);
      res.status(200).json({ ok: true, action, generatedIso, environment: 'demo', submitted: exec });
      return;
    }

    if (action === 'strategy_run') {
      if (env('ALLOW_DEMO_TRADES') !== 'true' || String(q.execute) !== '1') {
        res.status(403).json({ ok: false, code: 'trades_disabled', message: 'Set ALLOW_DEMO_TRADES=true and pass execute=1.', generatedIso });
        return;
      }
      const ref = String(q.plan_ref || 'main').replace(/[^a-z0-9._\/-]/gi, '').slice(0, 100) || 'main';
      const planUrl = `${GITHUB_RAW_PLAN}/${ref}/data/demo-trades/plan.json`;
      const planRes = await fetch(planUrl, { signal: AbortSignal.timeout(15000) });
      if (!planRes.ok) { res.status(502).json({ ok: false, code: 'plan_fetch_failed', planUrl, status: planRes.status, generatedIso }); return; }
      const plan = await planRes.json();
      const candidates = Array.isArray(plan?.candidates) ? plan.candidates.slice(0, CAPS.maxOrdersPerCall) : [];
      const results = [];
      for (const c of candidates) {
        try {
          const payload = buildOrderPayload({ ticker: c.ticker, side: c.side, price: c.price, count: c.count, strategy: c.strategy });
          results.push(await executeOrder(payload, c.strategy));
        } catch (e) {
          results.push({ strategy: c.strategy, ticker: c.ticker, accepted: false, skipped: true, error: e.message });
        }
      }
      res.status(200).json({ ok: true, action, generatedIso, environment: 'demo', planRef: ref, planGeneratedIso: plan?.generatedIso ?? null, planned: candidates.length, executed: results });
      return;
    }

    res.status(400).json({ ok: false, code: 'unknown_action', action, generatedIso });
  } catch (e) {
    const status = e.status || 500;
    res.status(status).json({ ok: false, code: e.message || 'internal_error', generatedIso });
  }
};

// Exported for offline unit tests (scripts/demo-trader/strategies.test.mjs).
module.exports.buildOrderPayload = buildOrderPayload;
module.exports.CAPS = CAPS;
