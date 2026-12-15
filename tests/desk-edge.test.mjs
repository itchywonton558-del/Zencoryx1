import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { collectQuotes, handleRequest, submitDemoOrder } from '../backend/edge/desk-api-entry.mjs';

function withEnv(values, fn) {
  const prior = {};
  for (const [key, value] of Object.entries(values)) { prior[key] = process.env[key]; process.env[key] = value; }
  return Promise.resolve().then(fn).finally(() => {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
}

test('health reports demo-only posture without exposing secret material', async () => {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const rawPkcs8 = privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  await withEnv({
    KALSHI_KEY_ID: 'unit-test-key',
    KALSHI_PRIVATE_KEY_PEM: rawPkcs8,
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'unit-test-service-key',
    DESK_DEMO_TRADING_ENABLED: 'false',
  }, async () => {
    const response = await handleRequest(new Request('https://example.supabase.co/functions/v1/desk-api/health', {
      headers: { Origin: 'https://itchywonton558-del.github.io' },
    }));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.demo_only, true);
    assert.equal(body.key_type, 'ed25519');
    assert.equal(body.public_order_endpoint, false);
    assert.equal(JSON.stringify(body).includes('unit-test-service-key'), false);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://itchywonton558-del.github.io');
  });
});

test('browser origins cannot invoke the scheduled collector', async () => {
  const response = await handleRequest(new Request('https://example.supabase.co/functions/v1/desk-api/collect?mode=quotes', {
    method: 'POST', headers: { Origin: 'https://itchywonton558-del.github.io', 'x-desk-collector-key': 'wrong' },
  }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'server_only');
});

test('Create Order V2 adapter posts all required fields and signs the official demo path', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.includes('supabase.co/rest/v1/')) {
      return new Response('', { status: init.method === 'POST' ? 201 : 200 });
    }
    captured = { url: target, init };
    return new Response(JSON.stringify({
      order_id: '3b23c1c7-f4ef-4f0d-8b9a-9e53c61f1a0d', client_order_id: 'unit-v2',
      fill_count: '0.00', remaining_count: '1.00', ts_ms: 1797290000000,
    }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    await withEnv({
      KALSHI_KEY_ID: 'unit-test-key',
      KALSHI_PRIVATE_KEY_PEM: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      KALSHI_BASE_URL: 'https://external-api.kalshi.com/trade-api/v2',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'unit-test-service-key',
    }, async () => {
      const result = await submitDemoOrder({
        ticker: 'KXBTC-26DEC15-B100', event_ticker: 'KXBTC-26DEC15', topic: 'crypto', yes_ask_dollars: '0.2500',
      }, 'unit_test', 'unit-v2');
      assert.equal(result.submitted, true);
      assert.equal(captured.url, 'https://external-api.demo.kalshi.co/trade-api/v2/portfolio/events/orders');
      const payload = JSON.parse(captured.init.body);
      assert.equal(payload.side, 'bid');
      assert.equal(payload.price, '0.2500');
      assert.equal(payload.self_trade_prevention_type, 'taker_at_cross');
      assert.equal(payload.time_in_force, 'immediate_or_cancel');
      const headers = captured.init.headers;
      const message = Buffer.from(`${headers['KALSHI-ACCESS-TIMESTAMP']}POST/trade-api/v2/portfolio/events/orders`);
      assert.equal(crypto.verify(null, message, publicKey, Buffer.from(headers['KALSHI-ACCESS-SIGNATURE'], 'base64')), true);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('public reads honor Retry-After on 429 and preserve fixed-point book mapping', async () => {
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  const delays = [];
  let calls = 0;
  globalThis.setTimeout = (fn, ms) => { delays.push(ms); queueMicrotask(fn); return 0; };
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) return new Response(JSON.stringify({ code: 'too_many_requests', message: 'slow down' }), { status: 429 });
    return new Response(JSON.stringify({ orderbook_fp: { yes_dollars: [['0.4000', '10.00']], no_dollars: [['0.5500', '20.00']] } }), { status: 200 });
  };
  try {
    const response = await handleRequest(new Request('https://example.supabase.co/functions/v1/desk-api/orderbook?ticker=KXBTC-26DEC15&depth=1'));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(calls, 2);
    assert.ok(delays[0] >= 1500, 'missing Retry-After must use exponential backoff, not zero');
    assert.equal(body.rows.find((row) => row.side === 'ask').price, 0.45);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
  }
});

test('quote collector fences claim and finish with the same per-run UUID', async () => {
  const originalFetch = globalThis.fetch;
  const rpc = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes('/rpc/z7_')) {
      const body = JSON.parse(init.body);
      rpc.push({ url, body });
      return Response.json(url.includes('claim') ? true : {});
    }
    if (url.includes('/rest/v1/z7_markets')) return Response.json([]);
    throw new Error(`Unexpected fetch ${url}`);
  };
  try {
    await withEnv({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'fixture' }, async () => {
      const result = await collectQuotes();
      assert.equal(result.need_discovery, true);
    });
    assert.equal(rpc.length, 2);
    assert.ok(rpc[0].url.includes('z7_claim_job_v2'));
    assert.ok(rpc[1].url.includes('z7_finish_job_v2'));
    assert.match(rpc[0].body.p_owner, /^[0-9a-f-]{36}$/);
    assert.equal(rpc[0].body.p_owner, rpc[1].body.p_owner);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('order cost guard blocks orders above one demo dollar before upstream submission', async () => {
  await assert.rejects(() => submitDemoOrder({
    ticker: 'KXBTC-26DEC15-B100', event_ticker: 'KXBTC-26DEC15', topic: 'crypto', yes_ask_dollars: '1.0100',
  }, 'unit_test', 'too-large'), (error) => error.code === 'risk_limit');
});
