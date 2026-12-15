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
const BASE = (process.env.KALSHI_API_BASE || process.env.KALSHI_BASE_URL || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/+$/, '');
function getKeyId() { return process.env.KALSHI_API_KEY_ID || process.env.KALSHI_KEY_ID || ''; }
function getPem() {
  const raw = process.env.KALSHI_PRIVATE_KEY_PEM || process.env.KALSHI_PRIVATE_KEY || '';
  return raw.includes('\\n') ? raw.replace(/\\n/g, '\n') : raw;
}
function configured() { return !!(getKeyId() && getPem()); }
function sign(method, path) {
  const ts = String(Date.now());
  // Official spec: sign full URL path from API root (e.g. /trade-api/v2/portfolio/balance), without query string.
  const rel = String(path || '').startsWith('/') ? path : '/' + path;
  const signPath = rel.startsWith('/trade-api/') ? rel.split('?')[0] : new URL(BASE + rel).pathname;
  const key = crypto.createPrivateKey(getPem());
  const msg = Buffer.from(ts + method.toUpperCase() + signPath, 'utf8');
  const sig = (key.asymmetricKeyType === 'ed25519'
    ? crypto.sign(null, msg, key)
    : crypto.sign('sha256', msg, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST })
  ).toString('base64');
  return { 'KALSHI-ACCESS-KEY': getKeyId(), 'KALSHI-ACCESS-SIGNATURE': sig, 'KALSHI-ACCESS-TIMESTAMP': ts };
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
