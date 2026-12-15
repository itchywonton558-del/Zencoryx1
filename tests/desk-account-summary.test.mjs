/**
 * Offline tests for the public sanitized demo-account summary + bounded demo
 * order route in server/index.js (session 1ee6eb68, flagged item F-32).
 *
 * Uses a generated throwaway Ed25519 key and a stubbed global fetch only —
 * never touches real credentials, the network, or Kalshi.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const { privateKey } = crypto.generateKeyPairSync('ed25519');
const fakePem = privateKey.export({ type: 'pkcs8', format: 'pem' });

const savedEnv = { ...process.env };
const ENV_KEYS = [
  'KALSHI_KEY_ID', 'KALSHI_API_KEY_ID', 'KALSHI_PRIVATE_KEY', 'KALSHI_PRIVATE_KEY_PEM',
  'KALSHI_DEMO_KEY_ID', 'KALSHI_DEMO_PRIVATE_KEY', 'KALSHI_BASE_URL',
  'KALSHI_ALLOW_DEMO_ORDERS', 'ALLOW_DEMO_TRADES', 'DESK_ACCESS_TOKEN',
];
function resetEnv(overrides = {}) {
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, overrides);
}
function clearModule(rel) {
  delete require.cache[require.resolve(rel)];
}

// --- fetch stub: canned official-schema payloads with injected LEAK markers ---
// Requests to the local test server pass through to the real fetch.
const realFetch = globalThis.fetch.bind(globalThis);
const captured = { requests: [] };
const LEAK = 'LEAK-IDENTIFIER-DO-NOT-SERVE';
const stubResponses = {
  balance: {
    balance: '2568.6326', balance_dollars: '2568.6326',
    portfolio_value: '0.255', portfolio_value_dollars: '1.2750',
    updated_ts: '1797318887', user_id: LEAK, subaccount_number: 7,
  },
  positions: {
    market_positions: [{
      ticker: 'KXBTCY-27JAN0100-B42500', position_fp: '5.00',
      market_exposure_dollars: '1.3000', realized_pnl_dollars: '0.0000',
      fees_paid_dollars: '0.0674', last_updated_ts: '2026-12-15T07:14:47Z',
      user_id: LEAK, subaccount_number: 7, exchange_index: 0,
    }],
    event_positions: [], cursor: '',
  },
  orders: {
    orders: [{
      order_id: LEAK, user_id: LEAK, client_order_id: LEAK, subaccount_number: 7,
      ticker: 'KXBTCY-27JAN0100-B42500', side: 'bid', action: 'buy',
      status: 'executed', yes_price_dollars: '0.2600', no_price_dollars: '0.7400',
      initial_count_fp: '5.00', fill_count_fp: '5.00', remaining_count_fp: '0.00',
      created_time: '2026-12-15T06:58:31Z',
    }],
    cursor: '',
  },
  orderAck: { order_id: LEAK, client_order_id: 'unit-test-order', fill_count: '0.00', remaining_count: '1.00', ts_ms: 1797321000000 },
};

globalThis.fetch = async (url, options = {}) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1') || u.startsWith('http://localhost')) return realFetch(url, options);
  captured.requests.push({ url: u, method: options.method || 'GET', headers: options.headers || {}, body: options.body || null });
  let payload = null;
  let status = 200;
  if (u.includes('/portfolio/events/orders')) { payload = stubResponses.orderAck; status = 201; }
  else if (u.includes('/portfolio/balance')) payload = stubResponses.balance;
  else if (u.includes('/portfolio/positions')) payload = stubResponses.positions;
  else if (u.includes('/portfolio/orders')) payload = stubResponses.orders;
  else { payload = { code: 'not_found', message: u }; status = 404; }
  return { status, ok: status >= 200 && status < 300, text: async () => JSON.stringify(payload) };
};

resetEnv({
  KALSHI_KEY_ID: 'unit-test-key-id-not-a-secret',
  KALSHI_PRIVATE_KEY: fakePem,
  // Host-only base URL on purpose: server/index.js must normalize it to
  // .../trade-api/v2 before signing and fetching (relay project env shape).
  KALSHI_BASE_URL: 'https://external-api.demo.kalshi.co',
  ALLOW_DEMO_TRADES: 'true',
  DESK_ACCESS_TOKEN: 'unit-test-desk-token',
});
clearModule('../server/index.js');
clearModule('../server/desk-gate.js');
const app = require('../server/index.js');

const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  resetEnv(savedEnv);
  globalThis.fetch = realFetch;
});
  test('GET /api/health reports normalized base, auth, lock and order flags', async () => {
    const r = await fetch(`${base}/api/health`);
    const j = await r.json();
    assert.equal(r.status, 200);
    assert.equal(j.authConfigured, true);
    assert.equal(j.privateRoutesLocked, false);
    assert.equal(j.ordersEnabled, true, 'ALLOW_DEMO_TRADES=true must enable orders');
    assert.equal(j.base, 'https://external-api.demo.kalshi.co/trade-api/v2', 'host-only KALSHI_BASE_URL must be normalized');
  });

  test('GET /api/account/summary serves the fixed schema, signs under /trade-api/v2, never leaks identifiers', async () => {
    const r = await fetch(`${base}/api/account/summary`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.environment, 'demo');
    assert.equal(j.balance.cashDollars, 2568.6326);
    assert.equal(j.balance.portfolioValueDollars, 1.275);
    assert.equal(j.counts.positions, 1);
    assert.equal(j.counts.ordersReturned, 1);
    assert.equal(j.counts.orderStatusCounts.executed, 1);
    assert.equal(j.positions[0].ticker, 'KXBTCY-27JAN0100-B42500');
    assert.equal(j.positions[0].position, 5);
    assert.equal(j.orders[0].side, 'bid');
    assert.match(j.sources.balance, /docs\.kalshi\.com/);
    assert.match(j.sources.positions, /docs\.kalshi\.com/);
    assert.match(j.sources.orders, /docs\.kalshi\.com/);

    const raw = JSON.stringify(j);
    assert.ok(!raw.includes(LEAK), 'sanitized summary must not contain injected identifiers');
    assert.ok(!raw.includes('"user_id"'), 'no user_id field may be projected');
    assert.ok(!raw.includes('"order_id"'), 'no order_id field may be projected');
    assert.ok(!raw.includes('"client_order_id"'), 'no client_order_id field may be projected');
    assert.ok(!raw.includes('"subaccount'), 'no subaccount field may be projected');

    const signed = captured.requests.filter((q) => q.url.includes('/trade-api/v2/portfolio/'));
    assert.ok(signed.length >= 3, 'balance/positions/orders must be fetched under /trade-api/v2');
    for (const q of signed) {
      assert.ok(q.headers['KALSHI-ACCESS-KEY'], 'signed requests carry the access key header');
      assert.ok(q.headers['KALSHI-ACCESS-SIGNATURE'], 'signed requests carry a signature');
      assert.ok(q.headers['KALSHI-ACCESS-TIMESTAMP'], 'signed requests carry a timestamp');
    }

    const r2 = await fetch(`${base}/api/account/summary`);
    const j2 = await r2.json();
    assert.equal(r2.status, 200);
    assert.equal(j2.cached, true, 'second call inside TTL is served from cache');
  });

  test('POST /api/orders fails closed without the desk token even when orders are enabled', async () => {
    const r = await fetch(`${base}/api/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticker: 'KXTEST-1', side: 'bid', count: 1, price: 0.5 }),
    });
    assert.equal(r.status, 401);
    assert.equal((await r.json()).error, 'invalid_desk_token');
  });

  test('POST /api/orders enforces demo bounds (count 1-10 integer, price 0.01-0.99, id alphabet)', async () => {
    const auth = { 'content-type': 'application/json', 'x-desk-token': 'unit-test-desk-token' };
    const cases = [
      [{ ticker: 'KXTEST-1', side: 'bid', count: 99, price: 0.5 }, 'invalid_count'],
      [{ ticker: 'KXTEST-1', side: 'bid', count: 2.5, price: 0.5 }, 'invalid_count'],
      [{ ticker: 'KXTEST-1', side: 'bid', count: 0, price: 0.5 }, 'invalid_count'],
      [{ ticker: 'KXTEST-1', side: 'bid', count: 1, price: 1.2 }, 'invalid_price'],
      [{ ticker: 'KXTEST-1', side: 'bid', count: 1, price: 0 }, 'invalid_price'],
      [{ ticker: 'KXTEST-1', side: 'bid', count: 1, price: 0.5, client_order_id: 'bad id!' }, 'invalid_client_order_id'],
    ];
    for (const [body, error] of cases) {
      const r = await fetch(`${base}/api/orders`, { method: 'POST', headers: auth, body: JSON.stringify(body) });
      assert.equal(r.status, 400, `${error} expected for ${JSON.stringify(body)}`);
      assert.equal((await r.json()).error, error);
    }
  });

  test('POST /api/orders normalizes a valid bounded payload to official V2 fixed-point fields', async () => {
    const before = captured.requests.filter((q) => q.url.includes('/portfolio/events/orders')).length;
    const r = await fetch(`${base}/api/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-desk-token': 'unit-test-desk-token' },
      body: JSON.stringify({ ticker: 'KXTEST-1', side: 'bid', count: 1, price: 0.26, client_order_id: 'unit-test-order-1' }),
    });
    assert.equal(r.status, 201);
    const j = await r.json();
    assert.equal(j.remaining_count, '1.00');
    const after = captured.requests.filter((q) => q.url.includes('/portfolio/events/orders'));
    assert.equal(after.length, before + 1);
    const sent = after[after.length - 1];
    assert.ok(sent.url.includes('/trade-api/v2/portfolio/events/orders'), 'order posts under normalized /trade-api/v2');
    const payload = JSON.parse(sent.body);
    assert.equal(payload.count, '1.00');
    assert.equal(payload.price, '0.2600');
    assert.equal(payload.side, 'bid');
    assert.equal(payload.client_order_id, 'unit-test-order-1');
    assert.equal(payload.time_in_force, 'good_till_canceled');
    assert.equal(payload.self_trade_prevention_type, 'taker_at_cross');
  });

  test('GET /api/account/summary returns 503 when no signing key is configured (fresh module, fail closed)', async () => {
    resetEnv({});
    clearModule('../server/index.js');
    clearModule('../server/desk-gate.js');
    const bareApp = require('../server/index.js');
    const bareServer = await new Promise((resolve) => {
      const s = bareApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const r = await fetch(`http://127.0.0.1:${bareServer.address().port}/api/account/summary`);
      assert.equal(r.status, 503);
      const j = await r.json();
      assert.equal(j.ok, false);
      assert.equal(j.error, 'auth_not_configured');
      assert.ok(!JSON.stringify(j).includes(LEAK));
    } finally {
      await new Promise((resolve) => bareServer.close(resolve));
    }
  });
