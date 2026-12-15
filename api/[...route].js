/**
 * Zencoryx1 — signed Kalshi DEMO proxy (Vercel Node serverless function).
 *
 * Why this exists: the browser must never hold the Ed25519 private key, and
 * kalshi.com does not document browser CORS support for the Trade API. This
 * function signs server-side and returns JSON with permissive CORS.
 *
 * Official references (checked 2026-12-14 against docs.kalshi.com):
 *  - Environments : https://docs.kalshi.com/getting_started/api_environments
 *  - Signing      : https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 *                   sign  timestamp + METHOD + path   (path WITHOUT query string)
 *  - Public data  : https://docs.kalshi.com/getting_started/quick_start_market_data
 *  - Markets      : https://docs.kalshi.com/api-reference/market/get-markets
 *  - Orderbook    : https://docs.kalshi.com/api-reference/market/get-market-orderbook
 *                   -> { orderbook_fp: { yes_dollars: [[price,count]..], no_dollars: [...] } }
 *                      bids only, ascending, best bid last
 *  - Candlesticks : https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *                   -> GET /series/{series_ticker}/markets/{ticker}/candlesticks
 *                      period_interval in {1,60,1440} minutes, max 5000 periods, seconds
 *  - Create order : https://docs.kalshi.com/api-reference/orders/create-order-v2
 *                   -> POST /portfolio/events/orders  (legacy /portfolio/orders = 410 Gone)
 *
 * Env vars (never commit values):
 *   KALSHI_KEY_ID, KALSHI_PRIVATE_KEY_PEM  (or KALSHI_PRIVATE_KEY)
 *   KALSHI_BASE_URL       default demo recommended host
 *   KALSHI_ALLOW_DEMO_ORDERS = "1" enables POST /api/order
 *   SUPABASE_URL, SUPABASE_SERVICE_KEY  optional: persist self-test rows
 */
'use strict';
const crypto = require('crypto');
const { privateRouteDecision, tokenConfigured } = require('../server/desk-gate.js');

const DEFAULT_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
const BASE = (process.env.KALSHI_BASE_URL || DEFAULT_BASE).replace(/\/+$/, '');
const IS_DEMO = /demo/i.test(BASE);
const KEY_ID = process.env.KALSHI_KEY_ID || '';
const PEM_RAW = process.env.KALSHI_PRIVATE_KEY_PEM || process.env.KALSHI_PRIVATE_KEY || '';
const ORDERS_ENABLED = process.env.KALSHI_ALLOW_DEMO_ORDERS === '1';

function pem() {
  if (!PEM_RAW) return null;
  const body = PEM_RAW.replace(/\\n/g, '\n').replace(/\r/g, '').trim();
  if (!body) return null;
  if (body.includes('BEGIN')) return body;
  // Accept a bare base64 DER body and wrap it as PKCS#8.
  const wrapped = body.replace(/\s+/g, '').match(/.{1,64}/g).join('\n');
  return `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----\n`;
}

function signedHeaders(method, apiPath) {
  const keyPem = pem();
  if (!keyPem || !KEY_ID) return null;
  const ts = String(Date.now());
  const key = crypto.createPrivateKey(keyPem);
  const msg = Buffer.from(ts + method.toUpperCase() + apiPath, 'utf8');
  let sig;
  if (key.asymmetricKeyType === 'ed25519') {
    sig = crypto.sign(null, msg, key);
  } else {
    sig = crypto.sign('RSA-SHA256', msg, {
      key,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
    });
  }
  return {
    'KALSHI-ACCESS-KEY': KEY_ID,
    'KALSHI-ACCESS-TIMESTAMP': ts,
    'KALSHI-ACCESS-SIGNATURE': sig.toString('base64'),
  };
}

/** Only these upstream paths may be reached through this proxy. */
const ALLOWED = [
  /^\/markets$/,
  /^\/markets\/[A-Za-z0-9._-]+$/,
  /^\/markets\/[A-Za-z0-9._-]+\/orderbook$/,
  /^\/series\/[A-Za-z0-9._-]+\/markets\/[A-Za-z0-9._-]+\/candlesticks$/,
  /^\/series\/[A-Za-z0-9._-]+$/,
  /^\/events$/,
  /^\/events\/[A-Za-z0-9._-]+$/,
  /^\/exchange\/status$/,
  /^\/portfolio\/balance$/,
  /^\/portfolio\/positions$/,
  /^\/portfolio\/fills$/,
  /^\/portfolio\/orders$/,
  /^\/portfolio\/events\/orders$/,
];

function allowed(p) { return ALLOWED.some((re) => re.test(p)); }

async function call(method, route, body) {
  const [pathOnly, qs] = route.split('?');
  if (!allowed(pathOnly)) {
    const e = new Error(`Route not proxied: ${pathOnly}`);
    e.status = 400; e.code = 'route_not_allowed';
    throw e;
  }
  const apiPath = '/trade-api/v2' + pathOnly;
  const headers = { Accept: 'application/json' };
  const auth = signedHeaders(method, apiPath);
  if (auth) Object.assign(headers, auth);
  if (body) headers['Content-Type'] = 'application/json';
  const url = BASE + pathOnly + (qs ? '?' + qs : '');
  const t0 = Date.now();
  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 2000) }; }
  return { status: res.status, ok: res.ok, json, ms: Date.now() - t0, signed: Boolean(auth), path: apiPath, qs: qs || '' };
}

function fixed(str, decimals) {
  const n = Number(str);
  if (!Number.isFinite(n)) return null;
  return n.toFixed(decimals);
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-desk-token');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.end(JSON.stringify(obj));
}

async function persistHealth(row) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return { persisted: false, reason: 'supabase_env_not_set' };
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/rest/v1/desk_health`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(8000),
    });
    return { persisted: r.ok, status: r.status, reason: r.ok ? null : (await r.text()).slice(0, 400) };
  } catch (e) {
    return { persisted: false, reason: e.message };
  }
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-desk-token'); res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS'); res.statusCode = 204; return res.end(); }

  const u = new URL(req.url, 'http://localhost');
  // Catch-all route: /api/<anything> lands here. Strip the /api prefix and tolerate
  // the legacy dashboard convention /api/kalshi/<route>.
  let p = u.pathname.replace(/^\/api(?=\/|$)/, '') || '/';
  p = p.replace(/^\/kalshi(?=\/|$)/, '') || '/';
  if (p.length > 1) p = p.replace(/\/+$/, '');
  const q = u.searchParams;

  try {
    if (p === '/health') {
      let keyType = null;
      try { keyType = pem() ? crypto.createPrivateKey(pem()).asymmetricKeyType : null; } catch (e) { keyType = 'invalid: ' + e.message; }
      return send(res, 200, {
        ok: true,
        service: 'zencoryx1-kalshi-demo-desk',
        base: BASE,
        environment: IS_DEMO ? 'demo' : 'production',
        keyConfigured: Boolean(KEY_ID && pem()),
        keyType,
        signedRequests: Boolean(KEY_ID && pem()),
        privateRoutesLocked: !tokenConfigured(),
        demoOrdersEnabled: ORDERS_ENABLED,
        supabasePersistence: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY),
        time: new Date().toISOString(),
        docs: 'https://docs.kalshi.com/getting_started/api_environments',
      });
    }

    if (p === '/selftest') {
      // Signed demo-account probes only run for a caller holding DESK_ACCESS_TOKEN (F-45-01).
      const mayReadPrivate = privateRouteDecision(req).status === 0;
      const probes = [];
      const push = (name, r) => probes.push({
        name, path: r.path + (r.qs ? '?' + r.qs : ''), status: r.status,
        ok: r.ok, ms: r.ms, error: r.ok ? null : (r.json && (r.json.message || r.json.code)) || null,
        sample: r.ok ? summarize(r.json) : null,
      });
      const run = async (name, route) => {
        try { push(name, await call('GET', route)); }
        catch (e) { probes.push({ name, path: route, status: 0, ok: false, ms: 0, error: e.message, sample: null }); }
      };
      await run('exchange_status', '/exchange/status');
      await run('markets_open', '/markets?status=open&limit=5');
      let ticker = null, series = null;
      try {
        const m = await call('GET', '/markets?status=open&limit=1');
        const first = (m.json.markets || [])[0];
        if (first) { ticker = first.ticker; series = first.event_ticker; }
      } catch { /* recorded by probes above */ }
      if (ticker) {
        await run('market', `/markets/${ticker}`);
        await run('orderbook', `/markets/${ticker}/orderbook?depth=5`);
      }
      if (mayReadPrivate) {
        const bal = await (async () => { try { return await call('GET', '/portfolio/balance'); } catch (e) { return { status: 0, ok: false, json: { message: e.message }, ms: 0, path: '/portfolio/balance', qs: '' }; } })();
        push('portfolio_balance', bal);
        const pos = await (async () => { try { return await call('GET', '/portfolio/positions?limit=5'); } catch (e) { return { status: 0, ok: false, json: { message: e.message }, ms: 0, path: '/portfolio/positions', qs: '' }; } })();
        push('portfolio_positions', pos);
      }
      const summary = {
        ranAt: new Date().toISOString(),
        base: BASE,
        environment: IS_DEMO ? 'demo' : 'production',
        allOk: probes.every((x) => x.ok),
        passed: probes.filter((x) => x.ok).length,
        total: probes.length,
        tickerProbed: ticker,
        probes,
      };
      const persistence = await persistHealth({
        ran_at: summary.ranAt,
        base: summary.base,
        environment: summary.environment,
        all_ok: summary.allOk,
        passed: summary.passed,
        total: summary.total,
        detail: summary,
      });
      return send(res, 200, { ...summary, persistence });
    }

    if (p === '/markets') {
      const qs = new URLSearchParams();
      ['status', 'limit', 'cursor', 'event_ticker', 'series_ticker', 'tickers', 'min_close_ts', 'max_close_ts'].forEach((k) => {
        if (q.get(k)) qs.set(k, q.get(k));
      });
      if (!qs.has('limit')) qs.set('limit', '400');
      const r = await call('GET', '/markets?' + qs.toString());
      return send(res, r.status, r.ok ? { ...r.json, meta: meta(r) } : errBody(r));
    }

    if (p === '/market') {
      const t = q.get('ticker');
      if (!t) return send(res, 400, { error: 'ticker_required' });
      const r = await call('GET', `/markets/${encodeURIComponent(t)}`);
      return send(res, r.status, r.ok ? { ...r.json, meta: meta(r) } : errBody(r));
    }

    if (p === '/orderbook') {
      const t = q.get('ticker');
      if (!t) return send(res, 400, { error: 'ticker_required' });
      const depth = q.get('depth') || '0';
      const r = await call('GET', `/markets/${encodeURIComponent(t)}/orderbook?depth=${encodeURIComponent(depth)}`);
      return send(res, r.status, r.ok ? { ...r.json, meta: meta(r) } : errBody(r));
    }

    if (p === '/candles') {
      const ticker = q.get('ticker');
      const series = q.get('series');
      const period = q.get('period') || '1';
      if (!ticker || !series) return send(res, 400, { error: 'ticker_and_series_required', hint: 'candlesticks path is /series/{series_ticker}/markets/{ticker}/candlesticks' });
      if (!['1', '60', '1440'].includes(period)) return send(res, 400, { error: 'period_must_be_1_60_or_1440' });
      const end = q.get('end') || String(Math.floor(Date.now() / 1000));
      const span = Math.min(Number(q.get('span') || 3600), 5000 * Number(period) * 60);
      const start = q.get('start') || String(Math.floor(Date.now() / 1000) - span);
      const r = await call('GET', `/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(ticker)}/candlesticks?start_ts=${start}&end_ts=${end}&period_interval=${period}`);
      return send(res, r.status, r.ok ? { ...r.json, meta: meta(r) } : errBody(r));
    }

    if (p === '/events') {
      const qs = new URLSearchParams();
      ['status', 'limit', 'cursor', 'series_ticker', 'with_nested_markets'].forEach((k) => { if (q.get(k)) qs.set(k, q.get(k)); });
      if (!qs.has('limit')) qs.set('limit', '200');
      const r = await call('GET', '/events?' + qs.toString());
      return send(res, r.status, r.ok ? { ...r.json, meta: meta(r) } : errBody(r));
    }

    if (p === '/portfolio') {
      // F-45-01: signed demo-account data is fail-closed behind DESK_ACCESS_TOKEN.
      const gate = privateRouteDecision(req);
      if (gate.status) return send(res, gate.status, gate.body);
      const out = { fetchedAt: new Date().toISOString(), base: BASE };
      for (const [name, route] of [['balance', '/portfolio/balance'], ['positions', '/portfolio/positions?limit=200'], ['fills', '/portfolio/fills?limit=100'], ['orders', '/portfolio/orders?limit=100']]) {
        try {
          const r = await call('GET', route);
          out[name] = r.ok ? r.json : { error: true, status: r.status, detail: r.json };
        } catch (e) { out[name] = { error: true, detail: e.message }; }
      }
      return send(res, 200, out);
    }

    if (p === '/order' && req.method === 'POST') {
      // F-45-01: order placement requires BOTH the caller token and the env gate.
      const gate = privateRouteDecision(req);
      if (gate.status) return send(res, gate.status, gate.body);
      if (!ORDERS_ENABLED) return send(res, 403, { error: 'demo_orders_disabled', hint: 'Set KALSHI_ALLOW_DEMO_ORDERS=1 in the server environment.' });
      if (!IS_DEMO) return send(res, 403, { error: 'refusing_production_order', hint: 'This desk only places orders against a demo base URL.' });
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      if (!body || !body.ticker) return send(res, 400, { error: 'ticker_required' });
      const side = body.side === 'ask' ? 'ask' : 'bid';
      const count = fixed(body.count, 2);
      const price = fixed(body.price, 4);
      if (!count || Number(count) <= 0) return send(res, 400, { error: 'count_must_be_positive' });
      if (!price || Number(price) <= 0 || Number(price) >= 1) return send(res, 400, { error: 'price_must_be_between_0_and_1' });
      const payload = {
        ticker: String(body.ticker),
        side,
        count,
        price,
        time_in_force: body.time_in_force === 'good_till_canceled' ? 'good_till_canceled' : 'immediate_or_cancel',
        self_trade_prevention_type: 'taker_at_cross',
        client_order_id: body.client_order_id || ('zx-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)),
      };
      const r = await call('POST', '/portfolio/events/orders', payload);
      return send(res, r.status, { request: payload, response: r.json, meta: meta(r) });
    }

    if (p === '/') {
      return send(res, 200, {
        service: 'zencoryx1-kalshi-demo-desk',
        endpoints: [
          'GET /api/health', 'GET /api/selftest', 'GET /api/markets?status=open&limit=400',
          'GET /api/market?ticker=', 'GET /api/orderbook?ticker=&depth=',
          'GET /api/candles?series=&ticker=&period=1&span=3600',
          'GET /api/events?status=open', 'GET /api/portfolio', 'POST /api/order (gated)',
        ],
        sources: 'https://docs.kalshi.com/getting_started/api_environments',
      });
    }
    return send(res, 404, { error: 'unknown_endpoint', path: p });
  } catch (e) {
    return send(res, e.status || 502, { error: e.code || 'upstream_error', message: e.message, base: BASE });
  }
};

function errBody(r) {
  return {
    error: true,
    status: r.status,
    upstream: r.json,
    meta: meta(r),
  };
}

function meta(r) {
  return { path: r.path, query: r.qs, status: r.status, ms: r.ms, signed: r.signed, base: BASE, fetchedAt: new Date().toISOString() };
}

function summarize(j) {
  if (!j || typeof j !== 'object') return null;
  if (Array.isArray(j.markets)) return { markets: j.markets.length, first: j.markets[0] ? j.markets[0].ticker : null };
  if (Array.isArray(j.events)) return { events: j.events.length };
  if (j.orderbook_fp) return { yes_levels: (j.orderbook_fp.yes_dollars || []).length, no_levels: (j.orderbook_fp.no_dollars || []).length };
  if (j.market) return { ticker: j.market.ticker, status: j.market.status, yes_bid_dollars: j.market.yes_bid_dollars, last_price_dollars: j.market.last_price_dollars };
  if (j.balance !== undefined) return { balance: j.balance };
  if (Array.isArray(j.market_positions)) return { positions: j.market_positions.length };
  return Object.keys(j).slice(0, 8);
}
