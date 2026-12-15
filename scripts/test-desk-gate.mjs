/**
 * Offline security gate, health truthfulness, and CORS header tests for all
 * Vercel serverless handlers + Express backend (F-45-01 / F-641-01).
 *
 * Uses fake throwaway values only — never touches real credentials or network.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function makeMockRes() {
  const headers = {};
  let statusCode = 200;
  let bodyText = '';
  return {
    get statusCode() { return statusCode; },
    set statusCode(v) { statusCode = v; },
    headers,
    setHeader(k, v) { headers[String(k).toLowerCase()] = String(v); },
    getHeader(k) { return headers[String(k).toLowerCase()]; },
    status(v) { statusCode = v; return this; },
    json(obj) { bodyText = JSON.stringify(obj); this.setHeader('content-type', 'application/json'); return this; },
    send(v) { bodyText = typeof v === 'string' ? v : JSON.stringify(v); return this; },
    end(v) { if (v != null) bodyText = String(v); return this; },
    parsed() { try { return JSON.parse(bodyText); } catch { return bodyText; } },
  };
}

function makeFakeEd25519Pem() {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  return privateKey.export({ type: 'pkcs8', format: 'pem' });
}

function clearModule(rel) {
  const resolved = require.resolve(rel);
  delete require.cache[resolved];
}

const savedEnv = { ...process.env };
function resetEnv(overrides = {}) {
  for (const k of [
    'KALSHI_KEY_ID', 'KALSHI_API_KEY_ID', 'KALSHI_PRIVATE_KEY', 'KALSHI_PRIVATE_KEY_PEM',
    'KALSHI_BASE_URL', 'KALSHI_ALLOW_DEMO_ORDERS', 'ALLOW_DEMO_TRADES',
    'DESK_ACCESS_TOKEN', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
  ]) delete process.env[k];
  Object.assign(process.env, overrides);
}

const fakePem = makeFakeEd25519Pem();
const fakeKeyId = 'test-key-id-not-a-secret';
const fakeToken = 'test-desk-token-only';

try {
  // 1) api/health.js reports actual env state (authConfigured + privateRoutesLocked)
  resetEnv({ KALSHI_KEY_ID: fakeKeyId, KALSHI_PRIVATE_KEY: fakePem });
  clearModule('../api/health.js');
  const healthHandler = require('../api/health.js');
  const hRes1 = makeMockRes();
  await healthHandler({ method: 'GET', headers: {} }, hRes1);
  assert.equal(hRes1.statusCode, 200);
  assert.equal(hRes1.parsed().authConfigured, true, 'api/health.js must reflect configured creds');
  assert.equal(hRes1.parsed().privateRoutesLocked, true, 'api/health.js must report locked when DESK_ACCESS_TOKEN unset');

  resetEnv({ KALSHI_KEY_ID: fakeKeyId, KALSHI_PRIVATE_KEY: fakePem, DESK_ACCESS_TOKEN: fakeToken });
  clearModule('../api/health.js');
  const healthHandler2 = require('../api/health.js');
  const hRes2 = makeMockRes();
  await healthHandler2({ method: 'GET', headers: {} }, hRes2);
  assert.equal(hRes2.parsed().privateRoutesLocked, false);
  console.log('PASS: api/health.js reports env-derived authConfigured and privateRoutesLocked');

  // 2) api/[...route].js fails closed on /portfolio and /order, reports locked in /health, allows auth CORS headers
  resetEnv({ KALSHI_KEY_ID: fakeKeyId, KALSHI_PRIVATE_KEY_PEM: fakePem, KALSHI_ALLOW_DEMO_ORDERS: '1' });
  clearModule('../api/[...route].js');
  const catchAll = require('../api/[...route].js');

  const cHealth = makeMockRes();
  await catchAll({ method: 'GET', url: '/api/health', headers: {} }, cHealth);
  assert.equal(cHealth.parsed().privateRoutesLocked, true);
  assert.match(cHealth.getHeader('access-control-allow-headers') || '', /x-desk-token/i);
  assert.match(cHealth.getHeader('access-control-allow-headers') || '', /authorization/i);

  const cOpt = makeMockRes();
  await catchAll({ method: 'OPTIONS', url: '/api/portfolio', headers: {} }, cOpt);
  assert.equal(cOpt.statusCode, 204);
  assert.match(cOpt.getHeader('access-control-allow-headers') || '', /x-desk-token/i);

  const cPort = makeMockRes();
  await catchAll({ method: 'GET', url: '/api/portfolio', headers: {} }, cPort);
  assert.equal(cPort.statusCode, 403);
  assert.equal(cPort.parsed().error, 'private_routes_locked');

  const cOrd = makeMockRes();
  await catchAll({ method: 'POST', url: '/api/order', headers: {}, body: { ticker: 'KXTEST', side: 'bid', count: 1, price: 0.5 } }, cOrd);
  assert.equal(cOrd.statusCode, 403);
  assert.equal(cOrd.parsed().error, 'private_routes_locked');

  // Wrong token -> 401 when token IS set
  resetEnv({ KALSHI_KEY_ID: fakeKeyId, KALSHI_PRIVATE_KEY_PEM: fakePem, DESK_ACCESS_TOKEN: fakeToken });
  clearModule('../api/[...route].js');
  const catchAllLocked = require('../api/[...route].js');
  const cWrong = makeMockRes();
  await catchAllLocked({ method: 'GET', url: '/api/portfolio', headers: { 'x-desk-token': 'wrong' } }, cWrong);
  assert.equal(cWrong.statusCode, 401);
  assert.equal(cWrong.parsed().error, 'invalid_desk_token');
  console.log('PASS: api/[...route].js fails closed (403/401), reports lock state, and allows token CORS headers');

  // 3) api/a9-portfolio.js fails closed + allows token CORS headers
  resetEnv({ KALSHI_KEY_ID: fakeKeyId, KALSHI_PRIVATE_KEY_PEM: fakePem });
  clearModule('../api/a9-portfolio.js');
  const a9Port = require('../api/a9-portfolio.js');
  const a9Res = makeMockRes();
  await a9Port({ method: 'GET', query: { path: '/portfolio/balance' }, headers: {} }, a9Res);
  assert.equal(a9Res.statusCode, 403);
  assert.equal(a9Res.parsed().error, 'private_routes_locked');
  assert.match(a9Res.getHeader('access-control-allow-headers') || '', /x-desk-token/i);
  assert.match(a9Res.getHeader('access-control-allow-headers') || '', /authorization/i);
  console.log('PASS: api/a9-portfolio.js fails closed (403) and allows token CORS headers');

  // 4) api/a9-order.js fails closed even when orders env flag enabled
  resetEnv({ KALSHI_KEY_ID: fakeKeyId, KALSHI_PRIVATE_KEY_PEM: fakePem, KALSHI_ALLOW_DEMO_ORDERS: '1' });
  clearModule('../api/a9-order.js');
  const a9Ord = require('../api/a9-order.js');
  const a9OrdRes = makeMockRes();
  await a9Ord({ method: 'POST', headers: {}, body: { ticker: 'KXTEST', side: 'bid', count: 1, price: 0.5 } }, a9OrdRes);
  assert.equal(a9OrdRes.statusCode, 403);
  assert.equal(a9OrdRes.parsed().error, 'private_routes_locked');
  console.log('PASS: api/a9-order.js fails closed (403)');

  // 5) api/portfolio.js (ESM) fails closed (403 unset, 401 wrong token)
  resetEnv({ KALSHI_KEY_ID: fakeKeyId, KALSHI_PRIVATE_KEY_PEM: fakePem, ALLOW_DEMO_TRADES: 'true' });
  const { default: portEsm } = await import(`../api/portfolio.js?t=${Date.now()}`);
  const pRes1 = makeMockRes();
  await portEsm({ method: 'GET', query: { what: 'balance' }, headers: {} }, pRes1);
  assert.equal(pRes1.statusCode, 403);
  assert.equal(pRes1.parsed().error, 'private_routes_locked');

  process.env.DESK_ACCESS_TOKEN = fakeToken;
  const pRes2 = makeMockRes();
  await portEsm({ method: 'POST', headers: { authorization: 'Bearer wrong' }, body: {} }, pRes2);
  assert.equal(pRes2.statusCode, 401);
  assert.equal(pRes2.parsed().error, 'invalid_desk_token');
  console.log('PASS: api/portfolio.js (ESM) fails closed (403/401)');

  // 6) api/sync.js (ESM) fails closed when Supabase service role key configured
  resetEnv({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'fake-service-role' });
  const { default: syncEsm } = await import(`../api/sync.js?t=${Date.now()}`);
  const sRes1 = makeMockRes();
  await syncEsm({ method: 'POST', headers: {}, body: { table: 'kalshi_markets', row: { ticker: 'X' } } }, sRes1);
  assert.equal(sRes1.statusCode, 403);
  assert.equal(sRes1.parsed().error, 'private_routes_locked');
  assert.match(sRes1.getHeader('access-control-allow-headers') || '', /x-desk-token/i);

  process.env.DESK_ACCESS_TOKEN = fakeToken;
  const sRes2 = makeMockRes();
  await syncEsm({ method: 'POST', headers: { 'x-desk-token': 'bad' }, body: { table: 'kalshi_markets', row: { ticker: 'X' } } }, sRes2);
  assert.equal(sRes2.statusCode, 401);
  assert.equal(sRes2.parsed().error, 'invalid_desk_token');
  console.log('PASS: api/sync.js (ESM) fails closed (403/401) and allows token CORS headers');

  // 7) server/index.js (Express app) reports privateRoutesLocked and fails closed on /api/balance, /api/positions, /api/orders, POST /api/orders
  resetEnv({ KALSHI_KEY_ID: fakeKeyId, KALSHI_PRIVATE_KEY: fakePem, KALSHI_ALLOW_DEMO_ORDERS: '1' });
  clearModule('../server/index.js');
  const app = require('../server/index.js');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const h = await fetch(`${base}/api/health`);
    const hj = await h.json();
    assert.equal(h.status, 200);
    assert.equal(hj.authConfigured, true);
    assert.equal(hj.privateRoutesLocked, true);

    for (const path of ['/api/balance', '/api/portfolio/balance', '/api/positions', '/api/orders', '/api/fills']) {
      const r = await fetch(`${base}${path}`);
      const j = await r.json();
      assert.equal(r.status, 403, `${path} must return 403 when unlocked`);
      assert.equal(j.error, 'private_routes_locked');
    }
    const postOrd = await fetch(`${base}/api/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticker: 'KXTEST', side: 'bid', count: 1, price: 0.5 }),
    });
    assert.equal(postOrd.status, 403);
    assert.equal((await postOrd.json()).error, 'private_routes_locked');
    console.log('PASS: server/index.js reports privateRoutesLocked and fails closed on all 6 signed routes');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('All desk-gate security tests passed (7 handlers verified).');
} finally {
  resetEnv(savedEnv);
}
