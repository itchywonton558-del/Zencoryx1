// Read-only authenticated portfolio proxy. Disabled unless a rotated server-side key is configured.
// Official docs: https://docs.kalshi.com/api-reference/portfolio/get-balance
const { signingConfig, signedFetch } = require('./a9-signing');
const { privateRouteDecision } = require('../server/desk-gate.js');

const ALLOWED = new Set(['/portfolio/balance', '/portfolio/positions', '/portfolio/orders']);

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization, x-desk-token');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'GET') { res.status(405).json({ error: 'GET only' }); return; }
  const path = String(req.query.path || '/portfolio/balance');
  const basePath = path.split('?')[0];
  if (!ALLOWED.has(basePath)) { res.status(400).json({ error: 'path not allowed' }); return; }
  if (!signingConfig().configured) {
    res.status(503).json({ authConfigured: false, error: 'rotated server-side Kalshi key required', source: 'https://docs.kalshi.com/getting_started/api_keys' });
    return;
  }
  // F-45-01 (2026-12-15): signed account reads are fail-closed behind DESK_ACCESS_TOKEN.
  const gate = privateRouteDecision(req);
  if (gate.status) { res.status(gate.status).json(gate.body); return; }
  try {
    const r = await signedFetch('GET', path);
    res.status(r.status).setHeader('Content-Type', 'application/json').send(r.body);
  } catch (e) {
    res.status(502).json({ error: 'upstream_unavailable', detail: String(e) });
  }
};
