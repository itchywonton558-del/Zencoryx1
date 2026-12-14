/**
 * Zencoryx1 Kalshi demo backend — signed proxy + health.
 * Run locally:  cd server && npm install && npm start   (PORT default 8787)
 * Deploy: Vercel (see vercel.json) or any Node host. Set env vars:
 *   KALSHI_KEY_ID, KALSHI_PRIVATE_KEY (PEM, \n-escaped ok), KALSHI_BASE_URL
 * Public market endpoints work without auth; portfolio/order endpoints require keys.
 */
const express = require('express');
const { loadPrivateKey, kalshiFetch } = require('./kalshi');

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const keyId = process.env.KALSHI_KEY_ID || '';
let privateKey = null;
try { privateKey = loadPrivateKey(process.env.KALSHI_PRIVATE_KEY || ''); } catch (e) { console.error('Bad KALSHI_PRIVATE_KEY:', e.message); }

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'zencoryx1-kalshi-backend', demo: true, authConfigured: Boolean(keyId && privateKey), time: new Date().toISOString() });
});

async function proxy(path, opts = {}) {
  const r = await kalshiFetch(path, { ...opts, keyId, privateKey });
  return r;
}

app.get('/api/markets', async (req, res) => {
  try {
    const qs = new URLSearchParams(req.query).toString();
    const r = await proxy(`/markets${qs ? '?' + qs : ''}`);
    res.status(r.status).json(r.json);
  } catch (e) { res.status(502).json({ error: 'kalshi_unreachable', detail: e.message }); }
});
app.get('/api/markets/:ticker', async (req, res) => {
  try {
    const r = await proxy(`/markets/${encodeURIComponent(req.params.ticker)}`);
    res.status(r.status).json(r.json);
  } catch (e) { res.status(502).json({ error: 'kalshi_unreachable', detail: e.message }); }
});
app.get('/api/markets/:ticker/orderbook', async (req, res) => {
  try {
    const qs = new URLSearchParams(req.query).toString();
    const r = await proxy(`/markets/${encodeURIComponent(req.params.ticker)}/orderbook${qs ? '?' + qs : ''}`);
    res.status(r.status).json(r.json);
  } catch (e) { res.status(502).json({ error: 'kalshi_unreachable', detail: e.message }); }
});
app.get('/api/balance', async (req, res) => {
  if (!keyId || !privateKey) return res.status(401).json({ error: 'auth_not_configured' });
  try { const r = await proxy('/portfolio/balance'); res.status(r.status).json(r.json); }
  catch (e) { res.status(502).json({ error: 'kalshi_unreachable', detail: e.message }); }
});
app.get('/api/positions', async (req, res) => {
  if (!keyId || !privateKey) return res.status(401).json({ error: 'auth_not_configured' });
  try {
    const qs = new URLSearchParams(req.query).toString();
    const r = await proxy(`/portfolio/positions${qs ? '?' + qs : ''}`);
    res.status(r.status).json(r.json);
  } catch (e) { res.status(502).json({ error: 'kalshi_unreachable', detail: e.message }); }
});
app.get('/api/orders', async (req, res) => {
  if (!keyId || !privateKey) return res.status(401).json({ error: 'auth_not_configured' });
  try {
    const qs = new URLSearchParams(req.query).toString();
    const r = await proxy(`/portfolio/orders${qs ? '?' + qs : ''}`);
    res.status(r.status).json(r.json);
  } catch (e) { res.status(502).json({ error: 'kalshi_unreachable', detail: e.message }); }
});
app.post('/api/orders', async (req, res) => {
  if (!keyId || !privateKey) return res.status(401).json({ error: 'auth_not_configured' });
  if (process.env.KALSHI_ALLOW_DEMO_ORDERS !== '1') return res.status(403).json({ error: 'orders_disabled', message: 'Set KALSHI_ALLOW_DEMO_ORDERS=1 to enable demo orders (demo environment only).' });
  try {
    const body = req.body || {};
    // Normalize to Kalshi Create Order V2 (official): POST /portfolio/events/orders
    // https://docs.kalshi.com/api-reference/orders/create-order-v2
    // Required: ticker, side ("bid"|"ask"), count (string), price (dollar string),
    // time_in_force, self_trade_prevention_type.
    let side = body.side;
    let price = body.price;
    if (!['bid', 'ask'].includes(side)) {
      const action = String(body.action || '').toLowerCase();
      const yn = String(body.side || '').toLowerCase();
      if (yn === 'yes' && action === 'buy') { side = 'bid'; price = price || (body.yes_price != null ? (Number(body.yes_price) / 100).toFixed(4) : null); }
      else if (yn === 'yes' && action === 'sell') { side = 'ask'; price = price || (body.yes_price != null ? (Number(body.yes_price) / 100).toFixed(4) : null); }
      else if (yn === 'no' && action === 'buy') { side = 'ask'; price = price || (body.no_price != null ? (1 - Number(body.no_price) / 100).toFixed(4) : null); }
      else if (yn === 'no' && action === 'sell') { side = 'bid'; price = price || (body.no_price != null ? (1 - Number(body.no_price) / 100).toFixed(4) : null); }
    }
    if (!body.ticker || !['bid', 'ask'].includes(side) || body.count == null || !price) {
      return res.status(400).json({ error: 'invalid_parameters', message: 'Required: ticker, side (bid|ask or yes/no+action), count, price. Uses Kalshi V2 POST /portfolio/events/orders.' });
    }
    const payload = {
      ticker: body.ticker,
      client_order_id: body.client_order_id || require('crypto').randomUUID(),
      side,
      count: String(body.count),
      price: String(price),
      time_in_force: body.time_in_force || 'good_till_canceled',
      self_trade_prevention_type: body.self_trade_prevention_type || 'taker_at_cross',
      post_only: !!body.post_only,
      cancel_order_on_pause: body.cancel_order_on_pause !== false,
      reduce_only: !!body.reduce_only,
    };
    if (body.subaccount != null) payload.subaccount = Number(body.subaccount);
    const r = await proxy('/portfolio/events/orders', { method: 'POST', body: payload });
    res.status(r.status).json(r.json);
  } catch (e) { res.status(502).json({ error: 'kalshi_unreachable', detail: e.message }); }
});

const PORT = process.env.PORT || 8787;
if (require.main === module) app.listen(PORT, () => console.log(`zencoryx1 backend on :${PORT} (authConfigured=${Boolean(keyId && privateKey)})`));
module.exports = app;
