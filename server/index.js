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
  // Signed account reads: only the configured origin may read them (no wildcard). Set ALLOWED_ORIGIN.
  if (process.env.ALLOWED_ORIGIN) res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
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
// POST /api/orders removed (arena-70a85a7c): it targeted the legacy /portfolio/orders route,
// which the official OpenAPI marks deprecated (no earlier than May 6, 2026), and had no order gate. Demo orders are only
// available through server/server.js (CreateOrder V2, POST /portfolio/events/orders,
// enabled only when KALSHI_ALLOW_DEMO_ORDERS=1).

const PORT = process.env.PORT || 8787;
if (require.main === module) app.listen(PORT, () => console.log(`zencoryx1 backend on :${PORT} (authConfigured=${Boolean(keyId && privateKey)})`));
module.exports = app;
