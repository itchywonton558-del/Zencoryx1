// Vercel serverless bridge for AUTHENTICATED Kalshi demo account reads.
// Requires server-only env: KALSHI_API_KEY_ID, KALSHI_PRIVATE_KEY_PEM (rotated key!),
// optional KALSHI_API_BASE. Signs per official docs (Ed25519 over timestamp+method+path,
// path without query). If env is unset this returns configured:false — by design.
// Order placement is additionally gated by ALLOW_DEMO_TRADES=true (default off).
// Full standalone version: server/kalshi-server.mjs. Docs:
// https://docs.kalshi.com/getting_started/demo_env
// https://docs.kalshi.com/getting_started/quick_start_create_order
import crypto from 'node:crypto';
import gate from '../server/desk-gate.js';
const BASE = (process.env.KALSHI_API_BASE || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/+$/, '');
function configured() { return !!(process.env.KALSHI_API_KEY_ID && process.env.KALSHI_PRIVATE_KEY_PEM); }
function sign(method, path) {
  const ts = String(Date.now());
  const key = crypto.createPrivateKey(process.env.KALSHI_PRIVATE_KEY_PEM);
  const sig = crypto.sign(null, Buffer.from(ts + method + path), key).toString('base64');
  return { 'KALSHI-ACCESS-KEY': process.env.KALSHI_API_KEY_ID, 'KALSHI-ACCESS-SIGNATURE': sig, 'KALSHI-ACCESS-TIMESTAMP': ts };
}
async function call(method, path, jsonBody) {
  const headers = Object.assign({ Accept: 'application/json' }, sign(method, path));
  if (jsonBody) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + path, { method, headers, body: jsonBody ? JSON.stringify(jsonBody) : undefined });
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch (e) {}
  return { status: r.status, json: j, text: text.slice(0, 500) };
}
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-desk-token');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!configured()) return res.status(503).json({ configured: false, error: 'authenticated bridge not configured: set KALSHI_API_KEY_ID + KALSHI_PRIVATE_KEY_PEM (rotated key) in server env only' });
  // F-45-01 (2026-12-15): signed demo-account bridge is fail-closed behind DESK_ACCESS_TOKEN.
  // This file is ESM; server/desk-gate.js is CommonJS, so default-import exposes its fields.
  const decided = gate.privateRouteDecision(req);
  if (decided.status) return res.status(decided.status).json(decided.body);
  try {
    if (req.method === 'GET') {
      const what = String((req.query && req.query.what) || 'balance');
      const path = what === 'positions' ? '/portfolio/positions' : what === 'orders' ? '/portfolio/orders' : '/portfolio/balance';
      const out = await call('GET', path);
      return res.status(out.status).json({ configured: true, what, upstream_status: out.status, data: out.json || out.text });
    }
    if (req.method === 'POST') {
      if (process.env.ALLOW_DEMO_TRADES !== 'true') return res.status(403).json({ error: 'demo order placement disabled: set ALLOW_DEMO_TRADES=true in server env only after review (F-02)' });
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const out = await call('POST', '/portfolio/events/orders', body);
      return res.status(out.status).json({ configured: true, upstream_status: out.status, data: out.json || out.text });
    }
    return res.status(405).json({ error: 'GET/POST only' });
  } catch (e) {
    return res.status(502).json({ error: 'signed call failed', detail: String(e && e.message || e) });
  }
}
