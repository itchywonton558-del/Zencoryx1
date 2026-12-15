/**
 * Zencoryx1 Kalshi demo backend — signed proxy + portfolio + (gated) orders.
 * Deployed via Vercel rewrite /api/(.*) -> /server/index.js (see vercel.json).
 *
 * Env (set in Vercel/host, NEVER in repo):
 *   KALSHI_KEY_ID            (or KALSHI_API_KEY_ID, KALSHI_DEMO_KEY_ID)   — demo API key id
 *   KALSHI_PRIVATE_KEY       (or KALSHI_PRIVATE_KEY_PEM, KALSHI_DEMO_PRIVATE_KEY) — Ed25519/RSA PEM
 *   KALSHI_BASE_URL          default https://external-api.demo.kalshi.co/trade-api/v2
 *                            (a host-only value is normalized by appending /trade-api/v2)
 *   KALSHI_ALLOW_DEMO_ORDERS set "1" to enable POST /api/orders (demo only)
 *   ALLOW_DEMO_TRADES        "true" also enables POST /api/orders (legacy alias)
 *
 * Public route (no auth): GET /api/account/summary — fixed-schema, sanitized
 * projection of the demo account for docs/kalshi-live/account.html. It never
 * proxies arbitrary paths and never returns account identifiers (see F-32).
 * Raw signed routes below stay behind the DESK_ACCESS_TOKEN fail-closed gate.
 *
 * Official refs (verified 2026-12-14):
 * - Environments: https://docs.kalshi.com/getting_started/api_environments
 * - Auth/signing: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 * - API keys:     https://docs.kalshi.com/getting_started/api_keys
 */
const express = require('express');
const crypto = require('crypto');
const { privateRouteDecision, tokenConfigured } = require('./desk-gate.js');

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-desk-token');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

let BASE_URL = (process.env.KALSHI_BASE_URL || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/+$/, '');
if (!BASE_URL.includes('/trade-api/')) BASE_URL += '/trade-api/v2'; // host-only KALSHI_BASE_URL values (relay env) still sign/ fetch under /trade-api/v2
const KEY_ID = process.env.KALSHI_KEY_ID || process.env.KALSHI_API_KEY_ID || process.env.KALSHI_DEMO_KEY_ID || '';
const RAW_KEY = process.env.KALSHI_PRIVATE_KEY || process.env.KALSHI_PRIVATE_KEY_PEM || process.env.KALSHI_DEMO_PRIVATE_KEY || '';
const ordersFlagOn = () => process.env.KALSHI_ALLOW_DEMO_ORDERS === '1' || process.env.ALLOW_DEMO_TRADES === 'true';

function loadPrivateKey(pem) {
  if (!pem) return null;
  const normalized = pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
  return crypto.createPrivateKey(normalized);
}
let privateKey = null;
try { privateKey = loadPrivateKey(RAW_KEY); } catch (e) { console.error('Bad KALSHI private key:', e.message); }

function signRequest(pk, timestamp, method, path) {
  const pathWithoutQuery = String(path).split('?')[0];
  const msg = Buffer.from(`${timestamp}${method}${pathWithoutQuery}`, 'utf-8');
  if (pk.asymmetricKeyType === 'ed25519') return crypto.sign(null, msg, pk).toString('base64');
  if (pk.asymmetricKeyType === 'rsa') return crypto.sign('sha256', msg, { key: pk, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST }).toString('base64');
  throw new Error(`Unsupported key type: ${pk.asymmetricKeyType}`);
}
function authHeaders(method, fullPath) {
  const ts = String(Date.now());
  return {
    'KALSHI-ACCESS-KEY': KEY_ID,
    'KALSHI-ACCESS-TIMESTAMP': ts,
    'KALSHI-ACCESS-SIGNATURE': signRequest(privateKey, ts, method, fullPath),
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  };
}

async function kalshiFetch(path, { method = 'GET', body = null, signed = false } = {}) {
  const url = new URL(BASE_URL + path);
  const fullPath = url.pathname; // sign without query string (official spec)
  const headers = (signed && KEY_ID && privateKey) ? authHeaders(method, fullPath) : { 'Accept': 'application/json', 'Content-Type': 'application/json' };
  const res = await fetch(url.toString(), { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, ok: res.ok, json };
}
function send(res, r) { return res.status(r.status).json(r.json); }
function err(res, e) { return res.status(502).json({ error: 'kalshi_unreachable', detail: String(e.message || e) }); }

app.get('/api/health', (req, res) => {
  res.json({
    ok: true, service: 'zencoryx1-kalshi-backend', demo: true,
    base: BASE_URL, authConfigured: Boolean(KEY_ID && privateKey),
    privateRoutesLocked: !tokenConfigured(),
    ordersEnabled: ordersFlagOn(),
    time: new Date().toISOString(),
  });
});

// --- Public market data (no auth required by Kalshi) ---
app.get('/api/markets', async (req, res) => {
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/markets${qs ? '?' + qs : ''}`)); }
  catch (e) { err(res, e); }
});
app.get('/api/events', async (req, res) => {
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/events${qs ? '?' + qs : ''}`)); }
  catch (e) { err(res, e); }
});
app.get('/api/markets/:ticker', async (req, res) => {
  try { send(res, await kalshiFetch(`/markets/${encodeURIComponent(req.params.ticker)}`)); }
  catch (e) { err(res, e); }
});
app.get('/api/markets/:ticker/orderbook', async (req, res) => {
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/markets/${encodeURIComponent(req.params.ticker)}/orderbook${qs ? '?' + qs : ''}`)); }
  catch (e) { err(res, e); }
});
app.get('/api/markets/:ticker/trades', async (req, res) => {
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/markets/trades?${new URLSearchParams({ ticker: req.params.ticker, ...req.query }).toString()}`)); }
  catch (e) { err(res, e); }
});
app.get('/api/series/:seriesTicker/markets/:ticker/candlesticks', async (req, res) => {
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/series/${encodeURIComponent(req.params.seriesTicker)}/markets/${encodeURIComponent(req.params.ticker)}/candlesticks${qs ? '?' + qs : ''}`)); }
  catch (e) { err(res, e); }
});

// --- Authenticated portfolio (requires KALSHI_KEY_ID + KALSHI_PRIVATE_KEY) ---
// SECURITY (F-45-01, verified 2026-12-15): signed routes are fail-closed. They are served
// only when the server env sets DESK_ACCESS_TOKEN and the caller presents it
// (x-desk-token header or Authorization: Bearer). Without a token they return 403.
// See server/desk-gate.js. Public market-data routes above need no auth (official docs:
// https://docs.kalshi.com/getting_started/quick_start_market_data).
function requireAuth(req, res) {
  if (!KEY_ID || !privateKey) { res.status(401).json({ error: 'auth_not_configured', detail: 'Set KALSHI_KEY_ID and KALSHI_PRIVATE_KEY on the server (Vercel env vars). Never expose the private key in the browser.' }); return false; }
  const gate = privateRouteDecision(req);
  if (gate.status) { res.status(gate.status).json(gate.body); return false; }
  return true;
}
app.get('/api/balance', async (req, res) => {
  if (!requireAuth(req, res)) return;
  try { send(res, await kalshiFetch('/portfolio/balance', { signed: true })); } catch (e) { err(res, e); }
});
app.get('/api/portfolio/balance', async (req, res) => {
  if (!requireAuth(req, res)) return;
  try { send(res, await kalshiFetch('/portfolio/balance', { signed: true })); } catch (e) { err(res, e); }
});
app.get('/api/positions', async (req, res) => {
  if (!requireAuth(req, res)) return;
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/portfolio/positions${qs ? '?' + qs : ''}`, { signed: true })); } catch (e) { err(res, e); }
});
app.get('/api/portfolio/positions', async (req, res) => {
  if (!requireAuth(req, res)) return;
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/portfolio/positions${qs ? '?' + qs : ''}`, { signed: true })); } catch (e) { err(res, e); }
});
app.get('/api/orders', async (req, res) => {
  if (!requireAuth(req, res)) return;
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/portfolio/orders${qs ? '?' + qs : ''}`, { signed: true })); } catch (e) { err(res, e); }
});
app.get('/api/portfolio/orders', async (req, res) => {
  if (!requireAuth(req, res)) return;
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/portfolio/orders${qs ? '?' + qs : ''}`, { signed: true })); } catch (e) { err(res, e); }
});
app.get('/api/fills', async (req, res) => {
  if (!requireAuth(req, res)) return;
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/portfolio/fills${qs ? '?' + qs : ''}`, { signed: true })); } catch (e) { err(res, e); }
});
app.get('/api/portfolio/fills', async (req, res) => {
  if (!requireAuth(req, res)) return;
  try { const qs = new URLSearchParams(req.query).toString(); send(res, await kalshiFetch(`/portfolio/fills${qs ? '?' + qs : ''}`, { signed: true })); } catch (e) { err(res, e); }
});

// --- Public sanitized demo-account summary (read-only projection, no auth) ---
// Fixed schema for docs/kalshi-live/account.html (flagged for review: F-32).
// NOT a raw proxy: user_id, subaccount_number, order_id, fill_id,
// client_order_id, trade_id and free-form query passthrough are excluded by
// construction; upstream payloads are never relayed on error. Arbitrary
// signed paths remain behind the desk gate above. Signed calls are paced
// ~1.1s apart to respect Kalshi's basic-tier per-second read budget; the
// response is cached for 60s.
const SUMMARY_TTL_MS = 60000;
const SUMMARY_ERR_TTL_MS = 15000;
let summaryCache = { at: 0, status: 0, body: null };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.get('/api/account/summary', async (req, res) => {
  if (!KEY_ID || !privateKey) {
    return res.status(503).json({
      ok: false, error: 'auth_not_configured', environment: 'demo',
      detail: 'Demo signing key not configured server-side (KALSHI_KEY_ID + KALSHI_PRIVATE_KEY, or KALSHI_DEMO_*).',
      generatedAt: new Date().toISOString(),
    });
  }
  const now = Date.now();
  if (summaryCache.body && now - summaryCache.at < (summaryCache.status === 200 ? SUMMARY_TTL_MS : SUMMARY_ERR_TTL_MS)) {
    return res.status(summaryCache.status).json({ ...summaryCache.body, cached: true });
  }
  const fail = (status, error, detail) => {
    const body = { ok: false, error, detail, environment: 'demo', generatedAt: new Date().toISOString() };
    summaryCache = { at: Date.now(), status, body };
    return res.status(status).json(body);
  };
  try {
    const bal = await kalshiFetch('/portfolio/balance', { signed: true });
    if (!bal.ok) return fail(502, 'balance_read_failed', `Kalshi Get Balance returned HTTP ${bal.status}; raw payload not relayed.`);
    await sleep(1100);
    const pos = await kalshiFetch('/portfolio/positions?limit=100&count_filter=position', { signed: true });
    if (!pos.ok) return fail(502, 'positions_read_failed', `Kalshi Get Positions returned HTTP ${pos.status}; raw payload not relayed.`);
    await sleep(1100);
    const ord = await kalshiFetch('/portfolio/orders?limit=50', { signed: true });
    if (!ord.ok) return fail(502, 'orders_read_failed', `Kalshi Get Orders returned HTTP ${ord.status}; raw payload not relayed.`);

    const b = bal.json || {};
    const positions = (Array.isArray(pos.json && pos.json.market_positions) ? pos.json.market_positions : []).slice(0, 100).map((p) => ({
      ticker: p.ticker || null,
      position: p.position_fp != null ? Number(p.position_fp) : null,
      marketExposureDollars: p.market_exposure_dollars != null ? Number(p.market_exposure_dollars) : null,
      realizedPnlDollars: p.realized_pnl_dollars != null ? Number(p.realized_pnl_dollars) : null,
      feesPaidDollars: p.fees_paid_dollars != null ? Number(p.fees_paid_dollars) : null,
      lastUpdatedTs: p.last_updated_ts || null,
    }));
    const orders = (Array.isArray(ord.json && ord.json.orders) ? ord.json.orders : []).slice(0, 50).map((o) => ({
      ticker: o.ticker || null,
      side: o.side || null, // official V2 single-book side: bid = buy YES, ask = sell YES
      action: o.action || null,
      status: o.status || null,
      priceDollars: o.yes_price_dollars || null,
      initialCount: o.initial_count_fp || null,
      fillCount: o.fill_count_fp || null,
      remainingCount: o.remaining_count_fp || null,
      createdTime: o.created_time || null,
    }));
    const orderStatusCounts = orders.reduce((acc, o) => { const k = o.status || 'unknown'; acc[k] = (acc[k] || 0) + 1; return acc; }, {});
    const body = {
      ok: true, environment: 'demo', generatedAt: new Date().toISOString(),
      source: 'Kalshi demo Get Balance / Get Positions / Get Orders, signed server-side and projected to this fixed schema',
      sources: {
        balance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
        positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
        orders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
      },
      balance: {
        cashDollars: b.balance_dollars != null ? Number(b.balance_dollars) : null,
        portfolioValueDollars: b.portfolio_value_dollars != null ? Number(b.portfolio_value_dollars) : null,
        updatedTs: b.updated_ts || null,
      },
      counts: { positions: positions.length, ordersReturned: orders.length, orderStatusCounts },
      positions,
      orders,
      exclusions: 'user_id, subaccount_number, order_id, fill_id, client_order_id, trade_id and raw upstream payloads are not included (F-32).',
      cached: false,
    };
    summaryCache = { at: Date.now(), status: 200, body };
    return res.status(200).json(body);
  } catch (e) {
    return fail(502, 'kalshi_unreachable', String(e.message || e));
  }
});

// --- Order placement (DEMO ONLY, gated) ---
// Uses Kalshi Create Order V2 (official): POST /portfolio/events/orders
// https://docs.kalshi.com/api-reference/orders/create-order-v2
// V2 quotes from YES side: bid=buy YES, ask=sell YES.
async function handleCreateOrder(req, res) {
  if (!requireAuth(req, res)) return;
  if (!ordersFlagOn()) {
    return res.status(403).json({ error: 'orders_disabled', detail: 'Set KALSHI_ALLOW_DEMO_ORDERS=1 (or ALLOW_DEMO_TRADES=true) on the server to enable demo order placement. Simulated trading works without this.' });
  }
  try {
    const body = req.body || {};
    let side = body.side;
    let price = body.price;
    if (!['bid', 'ask'].includes(side)) {
      const action = String(body.action || '').toLowerCase();
      const yn = String(body.side || '').toLowerCase();
      // Legacy UI shape: {side: yes|no, action: buy|sell, yes_price/no_price cents}
      if (yn === 'yes' && action === 'buy') { side = 'bid'; price = price || (body.yes_price != null ? (Number(body.yes_price) / 100).toFixed(4) : null); }
      else if (yn === 'yes' && action === 'sell') { side = 'ask'; price = price || (body.yes_price != null ? (Number(body.yes_price) / 100).toFixed(4) : null); }
      else if (yn === 'no' && action === 'buy') { side = 'ask'; price = price || (body.no_price != null ? (1 - Number(body.no_price) / 100).toFixed(4) : null); }
      else if (yn === 'no' && action === 'sell') { side = 'bid'; price = price || (body.no_price != null ? (1 - Number(body.no_price) / 100).toFixed(4) : null); }
    }
    const count = body.count != null ? String(body.count) : null;
    if (!body.ticker || !['bid', 'ask'].includes(side) || !count || price == null || price === '') {
      return res.status(400).json({ error: 'invalid_parameters', detail: 'Required: ticker, side (bid|ask or yes/no+action), count, price. Uses Kalshi V2 POST /portfolio/events/orders.' });
    }
    // Demo bounds (session 1ee6eb68): integer contracts 1-10, price 0.01-0.99,
    // official client_order_id alphabet/length — enforced AFTER the desk gate.
    const countNum = Number(count);
    if (!Number.isInteger(countNum) || countNum < 1 || countNum > 10) {
      return res.status(400).json({ error: 'invalid_count', detail: 'count must be an integer number of contracts between 1 and 10 (demo bound).' });
    }
    const priceNum = Number(price);
    if (!Number.isFinite(priceNum) || priceNum < 0.01 || priceNum > 0.99) {
      return res.status(400).json({ error: 'invalid_price', detail: 'price must be within 0.01-0.99 (YES-side dollars, official Create Order V2).' });
    }
    const clientId = body.client_order_id != null ? String(body.client_order_id) : crypto.randomUUID();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(clientId)) {
      return res.status(400).json({ error: 'invalid_client_order_id', detail: 'client_order_id must match [A-Za-z0-9_-]{1,64} (official Create Order V2).' });
    }
    const payload = {
      ticker: body.ticker,
      client_order_id: clientId,
      side,
      count: countNum.toFixed(2),
      price: priceNum.toFixed(4),
      time_in_force: body.time_in_force || 'good_till_canceled',
      self_trade_prevention_type: body.self_trade_prevention_type || 'taker_at_cross',
      post_only: !!body.post_only,
      cancel_order_on_pause: body.cancel_order_on_pause !== false,
      reduce_only: !!body.reduce_only,
    };
    if (body.subaccount != null) payload.subaccount = Number(body.subaccount);
    const r = await kalshiFetch('/portfolio/events/orders', { method: 'POST', body: payload, signed: true });
    return send(res, r);
  } catch (e) { err(res, e); }
}
app.post('/api/orders', handleCreateOrder);
app.post('/api/portfolio/orders', handleCreateOrder);

const PORT = process.env.PORT || 8787;
if (require.main === module) app.listen(PORT, () => console.log(`zencoryx1 backend on :${PORT} auth=${Boolean(KEY_ID && privateKey)} base=${BASE_URL}`));
module.exports = app;
