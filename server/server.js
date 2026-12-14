#!/usr/bin/env node
/**
 * Zencoryx Kalshi Demo dashboard server.
 * - Serves the static site in ../docs (same files GitHub Pages serves).
 * - Proxies DISCRETE public Kalshi demo REST reads so the browser does not
 *   need CORS, and keeps the Ed25519 private key server-side only.
 *
 * Official references (verified 2026-12-14):
 * - Demo hosts: https://docs.kalshi.com/getting_started/api_environments
 * - Auth/signing: https://docs.kalshi.com/getting_started/api_keys
 * - Get Markets: https://docs.kalshi.com/api-reference/market/get-markets
 * - Orderbook: https://docs.kalshi.com/api-reference/market/get-market-orderbook
 * - Candlesticks: https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 * - Balance: https://docs.kalshi.com/api-reference/portfolio/get-balance
 * - Create Order V2: https://docs.kalshi.com/api-reference/orders/create-order-v2
 *
 * Env (never commit real values — see .env.example):
 *   KALSHI_BASE_URL            default https://external-api.demo.kalshi.co/trade-api/v2
 *   KALSHI_KEY_ID              demo API key id (public identifier, still keep in env)
 *   KALSHI_PRIVATE_KEY_PEM     Ed25519/RSA private key PEM (secret!)
 *   KALSHI_PRIVATE_KEY_FILE    path to PEM file (secret, gitignored)
 *   KALSHI_ALLOW_DEMO_ORDERS   must be "1" to enable POST /api/portfolio/orders (requires time_in_force and self_trade_prevention_type; see Create Order V2)
 *   PORT                       default 3000
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const BASE = (process.env.KALSHI_BASE_URL || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/$/, '');
const DOCS_DIR = path.join(__dirname, '..', 'docs');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.md': 'text/plain; charset=utf-8' };

function loadPrivateKey() {
  if (process.env.KALSHI_PRIVATE_KEY_FILE) {
    try { return fs.readFileSync(process.env.KALSHI_PRIVATE_KEY_FILE, 'utf8'); } catch { return null; }
  }
  return process.env.KALSHI_PRIVATE_KEY_PEM || null;
}

function signedHeaders(method, apiPath) {
  const pem = loadPrivateKey();
  const keyId = process.env.KALSHI_KEY_ID;
  if (!pem || !keyId) return null;
  const ts = String(Date.now());
  const msg = ts + method + apiPath; // path WITHOUT query string (official docs)
  const key = crypto.createPrivateKey(pem);
  let sig;
  if (key.asymmetricKeyType === 'ed25519') {
    sig = crypto.sign(null, Buffer.from(msg, 'utf8'), key).toString('base64');
  } else {
    sig = crypto.sign('RSA-SHA256', Buffer.from(msg, 'utf8'), {
      key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
    }).toString('base64');
  }
  return { 'KALSHI-ACCESS-KEY': keyId, 'KALSHI-ACCESS-TIMESTAMP': ts, 'KALSHI-ACCESS-SIGNATURE': sig, 'Accept': 'application/json' };
}

async function kalshi(method, route, { signed = false, body = null } = {}) {
  const apiPath = '/trade-api/v2' + route.split('?')[0];
  const headers = { 'Accept': 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (signed) {
    const h = signedHeaders(method, apiPath);
    if (!h) { const e = new Error('Kalshi credentials not configured on server (KALSHI_KEY_ID / KALSHI_PRIVATE_KEY_PEM or _FILE)'); e.status = 503; e.code = 'not_configured'; throw e; }
    Object.assign(headers, h);
  }
  const res = await fetch(BASE + route, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) { const e = new Error(json.message || json.code || ('Kalshi HTTP ' + res.status)); e.status = res.status; e.kalshi = json; throw e; }
  return json;
}

function send(res, status, obj, type = 'application/json') {
  const data = type === 'application/json' ? JSON.stringify(obj) : obj;
  const cors = process.env.ALLOWED_ORIGIN ? { 'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN } : {}; // no wildcard; set ALLOWED_ORIGIN
  res.writeHead(status, { 'Content-Type': type, ...cors, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
  res.end(data);
}
function errPayload(e) { return { error: { code: e.code || 'error', message: e.message, kalshi: e.kalshi || undefined } }; }

// tiny cache for market list (docs warn responses are cached server-side anyway)
const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.tServeTime !== undefined && Date.now() - hit.t < ttlMs) return hit.v;
  const v = await fn(); cache.set(key, { v, t: Date.now() }); return v;
}

function safeStatic(res, urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(DOCS_DIR, p));
  if (!file.startsWith(DOCS_DIR)) return send(res, 403, { error: 'forbidden' });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    const idx = path.join(file, 'index.html');
    if (fs.existsSync(idx)) return send(res, 200, fs.readFileSync(idx), MIME['.html']);
    return send(res, 404, { error: 'not found' });
  }
  return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (url.pathname === '/api/health') return send(res, 200, {
      ok: true, base: BASE, signedConfigured: !!loadPrivateKey() && !!process.env.KALSHI_KEY_ID,
      ordersEnabled: process.env.KALSHI_ALLOW_DEMO_ORDERS === '1', ts: new Date().toISOString(),
    });
    if (url.pathname === '/api/markets') {
      const qs = url.searchParams.toString();
      const data = await cached('markets:' + qs, 3000, () => kalshi('GET', '/markets' + (qs ? '?' + qs : '')));
      return send(res, 200, data);
    }
    if (url.pathname === '/api/events') {
      const qs = url.searchParams.toString();
      const data = await cached('events:' + qs, 5000, () => kalshi('GET', '/events' + (qs ? '?' + qs : '')));
      return send(res, 200, data);
    }
    const ob = url.pathname.match(/^\/api\/orderbook\/(.+)$/);
    if (ob) return send(res, 200, await kalshi('GET', '/markets/' + encodeURIComponent(ob[1]) + '/orderbook'));
    const candles = url.pathname.match(/^\/api\/candlesticks\/([^/]+)\/([^/]+)$/);
    if (candles) {
      const qs = url.searchParams.toString();
      return send(res, 200, await kalshi('GET', `/series/${encodeURIComponent(candles[1])}/markets/${encodeURIComponent(candles[2])}/candlesticks` + (qs ? '?' + qs : '')));
    }
    if (url.pathname === '/api/portfolio/balance') return send(res, 200, await kalshi('GET', '/portfolio/balance', { signed: true }));
    if (url.pathname === '/api/portfolio/positions') {
      const qs = url.searchParams.toString();
      return send(res, 200, await kalshi('GET', '/portfolio/positions' + (qs ? '?' + qs : ''), { signed: true }));
    }
    if (url.pathname === '/api/portfolio/orders') {
      if (req.method === 'GET') {
        const qs = url.searchParams.toString();
        return send(res, 200, await kalshi('GET', '/portfolio/orders' + (qs ? '?' + qs : ''), { signed: true }));
      }
      if (req.method === 'POST') {
        if (process.env.KALSHI_ALLOW_DEMO_ORDERS !== '1') return send(res, 403, { error: { code: 'orders_disabled', message: 'Set KALSHI_ALLOW_DEMO_ORDERS=1 on the server to enable demo orders.' } });
        let raw = ''; req.on('data', c => raw += c);
        await new Promise(r => req.on('end', r));
        const body = JSON.parse(raw || '{}');
        // Validate against Create Order V2 docs: ticker, side bid|ask, count, price strings
        // Official V2 required fields: ticker, side, count, price, time_in_force, self_trade_prevention_type.
        const TIF = ['fill_or_kill', 'good_till_canceled', 'immediate_or_cancel'];
        const STP = ['taker_at_cross', 'maker'];
        if (!body.ticker || !['bid', 'ask'].includes(body.side) || !body.count || !body.price
            || !TIF.includes(body.time_in_force) || !STP.includes(body.self_trade_prevention_type)) {
          return send(res, 400, { error: { code: 'invalid_parameters', message: 'Required: ticker, side (bid|ask), count, price (strings), time_in_force (fill_or_kill|good_till_canceled|immediate_or_cancel), self_trade_prevention_type (taker_at_cross|maker)' } });
        }
        const payload = { ticker: body.ticker, client_order_id: body.client_order_id || crypto.randomUUID(), side: body.side, count: String(body.count), price: String(body.price), time_in_force: body.time_in_force, self_trade_prevention_type: body.self_trade_prevention_type };
        return send(res, 201, await kalshi('POST', '/portfolio/events/orders', { signed: true, body: payload }));
      }
    }
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: { code: 'not_found', message: url.pathname } });
    return safeStatic(res, url.pathname);
  } catch (e) {
    return send(res, e.status || 502, errPayload(e));
  }
});
server.listen(PORT, '0.0.0.0', () => console.log(`Zencoryx Kalshi Demo on :${PORT}  base=${BASE} signed=${!!loadPrivateKey()}`));
