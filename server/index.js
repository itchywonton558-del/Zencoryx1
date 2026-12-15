/**
 * Zencoryx1 Kalshi demo backend — signed proxy + portfolio + (gated) orders.
 * Deployed via Vercel rewrite /api/(.*) -> /server/index.js (see vercel.json).
 *
 * Env (set in Vercel/host, NEVER in repo):
 *   KALSHI_KEY_ID            (or KALSHI_API_KEY_ID)   — demo API key id
 *   KALSHI_PRIVATE_KEY       (or KALSHI_PRIVATE_KEY_PEM) — Ed25519/RSA PEM
 *   KALSHI_BASE_URL          default https://external-api.demo.kalshi.co/trade-api/v2
 *   KALSHI_ALLOW_DEMO_ORDERS set "1" to enable POST /api/orders (demo only)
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

const BASE_URL = (process.env.KALSHI_BASE_URL || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/$/, '');
const KEY_ID = process.env.KALSHI_KEY_ID || process.env.KALSHI_API_KEY_ID || '';
const RAW_KEY = process.env.KALSHI_PRIVATE_KEY || process.env.KALSHI_PRIVATE_KEY_PEM || '';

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
    ordersEnabled: process.env.KALSHI_ALLOW_DEMO_ORDERS === '1',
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

// --- Order placement (DEMO ONLY, gated) ---
// Uses Kalshi Create Order V2 (official): POST /portfolio/events/orders
// https://docs.kalshi.com/api-reference/orders/create-order-v2
// V2 quotes from YES side: bid=buy YES, ask=sell YES.
async function handleCreateOrder(req, res) {
  if (!requireAuth(req, res)) return;
  if (process.env.KALSHI_ALLOW_DEMO_ORDERS !== '1') {
    return res.status(403).json({ error: 'orders_disabled', detail: 'Set KALSHI_ALLOW_DEMO_ORDERS=1 on the server to enable demo order placement. Simulated trading works without this.' });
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
    if (!body.ticker || !['bid', 'ask'].includes(side) || !count || !price) {
      return res.status(400).json({ error: 'invalid_parameters', detail: 'Required: ticker, side (bid|ask or yes/no+action), count, price. Uses Kalshi V2 POST /portfolio/events/orders.' });
    }
    const payload = {
      ticker: body.ticker,
      client_order_id: body.client_order_id || crypto.randomUUID(),
      side,
      count,
      price: String(price),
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
