// Standalone authenticated Kalshi DEMO signing server (zero dependencies, Node >= 18).
// SECURITY: reads the Ed25519 private key ONLY from env. Never commit a key.
// Rotate the key pasted in the original request before using this (Linear X24-2, F-02).
//
// Run:  KALSHI_API_KEY_ID=... KALSHI_PRIVATE_KEY_PEM='-----BEGIN PRIVATE KEY-----...' node server/kalshi-server.mjs
// Optional env: KALSHI_API_BASE (default demo external-api), PORT (default 8787),
//               ALLOW_DEMO_TRADES=true (required to accept POST orders; default off),
//               KALSHI_PRIVATE_KEY_FILE (alternative to inline PEM)
//
// Endpoints:
//   GET  /health
//   GET  /api/portfolio/balance | /api/portfolio/positions | /api/portfolio/orders
//   POST /api/portfolio/orders        (gated by ALLOW_DEMO_TRADES=true)
//   DELETE /api/portfolio/orders/:orderId  (also gated)
// Signing per official docs: Ed25519 over `${timestampMs}${METHOD}${path}` (no query string),
// sent as KALSHI-ACCESS-KEY / KALSHI-ACCESS-TIMESTAMP / KALSHI-ACCESS-SIGNATURE (base64).
// Docs: https://docs.kalshi.com/getting_started/quick_start_create_order
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { privateRouteDecision } = require('./desk-gate.js');

const BASE = (process.env.KALSHI_API_BASE || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/+$/, '');
const KEY_ID = process.env.KALSHI_API_KEY_ID || '';
let PEM = process.env.KALSHI_PRIVATE_KEY_PEM || '';
if (!PEM && process.env.KALSHI_PRIVATE_KEY_FILE) PEM = fs.readFileSync(process.env.KALSHI_PRIVATE_KEY_FILE, 'utf8');
const ALLOW_TRADES = process.env.ALLOW_DEMO_TRADES === 'true';
const PORT = parseInt(process.env.PORT || '8787', 10);

function sign(method, path) {
  const ts = String(Date.now());
  // Official spec: sign full URL path from API root (e.g. /trade-api/v2/portfolio/balance), without query string.
  const rel = String(path || '').startsWith('/') ? path : '/' + path;
  const signPath = rel.startsWith('/trade-api/') ? rel.split('?')[0] : new URL(BASE + rel).pathname;
  const key = crypto.createPrivateKey(PEM);
  const msg = Buffer.from(ts + method.toUpperCase() + signPath, 'utf8');
  const sig = (key.asymmetricKeyType === 'ed25519'
    ? crypto.sign(null, msg, key)
    : crypto.sign('sha256', msg, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST })
  ).toString('base64');
  return { 'KALSHI-ACCESS-KEY': KEY_ID, 'KALSHI-ACCESS-SIGNATURE': sig, 'KALSHI-ACCESS-TIMESTAMP': ts };
}
async function kalshi(method, path, jsonBody) {
  const headers = Object.assign({ Accept: 'application/json' }, sign(method, path));
  if (jsonBody) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + path, { method, headers, body: jsonBody ? JSON.stringify(jsonBody) : undefined });
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch (e) {}
  return { status: r.status, json: j, text: text.slice(0, 1000) };
}
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-desk-token' });
  res.end(body);
}
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' }); return res.end(); }
  if (u.pathname === '/health') return send(res, 200, { ok: true, configured: !!(KEY_ID && PEM), tradesEnabled: ALLOW_TRADES, base: BASE });
  if (!KEY_ID || !PEM) return send(res, 503, { error: 'not configured: set KALSHI_API_KEY_ID and KALSHI_PRIVATE_KEY_PEM (rotated key) in env' });
  // F-45-01 (2026-12-15): every route on this signer is a signed account route, so it is
  // fail-closed behind DESK_ACCESS_TOKEN (x-desk-token header or Authorization: Bearer).
  const gate = privateRouteDecision(req);
  if (gate.status) return send(res, gate.status, gate.body);
  try {
    if (req.method === 'GET' && ['/api/portfolio/balance', '/api/portfolio/positions', '/api/portfolio/orders'].includes(u.pathname)) {
      const out = await kalshi('GET', u.pathname.replace('/api', ''));
      return send(res, out.status, { upstream_status: out.status, data: out.json || out.text });
    }
    if (req.method === 'POST' && u.pathname === '/api/portfolio/orders') {
      if (!ALLOW_TRADES) return send(res, 403, { error: 'disabled: set ALLOW_DEMO_TRADES=true to enable demo order placement' });
      const chunks = []; for await (const ch of req) chunks.push(ch);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const out = await kalshi('POST', '/portfolio/events/orders', body);
      return send(res, out.status, { upstream_status: out.status, data: out.json || out.text });
    }
    const del = u.pathname.match(/^\/api\/portfolio\/orders\/(.+)$/);
    if (req.method === 'DELETE' && del) {
      if (!ALLOW_TRADES) return send(res, 403, { error: 'disabled: set ALLOW_DEMO_TRADES=true to enable demo order placement' });
      const mt = u.searchParams.get('market_ticker');
      const qs = mt ? `?market_ticker=${encodeURIComponent(mt)}` : '';
      const out = await kalshi('DELETE', '/portfolio/events/orders/' + encodeURIComponent(del[1]) + qs);
      return send(res, out.status, { upstream_status: out.status, data: out.json || out.text });
    }
    return send(res, 404, { error: 'route not found', path: u.pathname });
  } catch (e) {
    return send(res, 502, { error: 'signed call failed', detail: String(e && e.message || e) });
  }
});
server.listen(PORT, '0.0.0.0', () => console.log(`kalshi demo signer on :${PORT} configured=${!!(KEY_ID && PEM)} trades=${ALLOW_TRADES}`));
