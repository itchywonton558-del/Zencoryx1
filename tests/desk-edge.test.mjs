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

// F-45-01 (fourth surface): signed demo-account data exposed by /selftest and /snapshot
// must be fail-closed behind DESK_ACCESS_TOKEN + caller token.
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();

function mockSupabase(tables = {}) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('/rest/v1/')) {
      const table = url.split('/rest/v1/')[1].split('?')[0];
      return Response.json(tables[table] === undefined ? [] : tables[table]);
    }
    throw new Error(`Unexpected fetch ${url}`);
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

function snapshotFixture() {
  return {
    name: 'account', lease_until: '1970-01-01T00:00:00+00:00', last_started_at: iso(-60000), last_success_at: iso(-55000),
    last_duration_ms: 1190, last_error: null, run_count: 455,
    metadata: { mode: 'account', positions: 3, orders: 4, fills: 5, settlements: 0, balance_dollars: 2567.3326, portfolio_value_dollars: 2.45, execution: { enabled: true, skipped: 'none' } },
  };
}

const accountSnapshotRow = {
  captured_at: iso(-60000), balance_dollars: 2567.3326, portfolio_value_dollars: 2.45,
  balance_payload: { updated_ts: 1797319381 },
  positions_payload: { market_positions: [{ ticker: 'KXBTCY-27JAN0100-B32500', position_fp: '5.00', market_exposure_dollars: '0.500000', realized_pnl_dollars: '0.000000', fees_paid_dollars: '0.000000', total_traded_dollars: '0.500000', last_updated_ts: iso(-60000) }] },
  orders_payload: { orders: [{ order_id: 'order-1', client_order_id: 'c-1', ticker: 'KXBTCY-27JAN0100-B32500', status: 'executed', side: 'yes', yes_price_dollars: '0.1000', fill_count_fp: '5.00', remaining_count_fp: '0.00', created_time: iso(-60000) }] },
  fills_payload: { fills: [{ fill_id: 'fill-1', order_id: 'order-1', ticker: 'KXBTCY-27JAN0100-B32500', side: 'yes', count_fp: '5.00', yes_price_dollars: '0.1000', fee_cost: '0.000000', created_time: iso(-60000), is_taker: false }] },
  settlements_payload: { settlements: [] },
  source_urls: ['https://external-api.demo.kalshi.co/trade-api/v2/portfolio/balance'],
};
const demoOrderRow = { client_order_id: 'z7-test-1', ticker: 'KXBTCY-27JAN0100-B32500', strategy: 'unit', status: 'executed', request_payload: { side: 'bid', count: '5.00', price: '0.1000' } };

test('health reports private_routes_locked when DESK_ACCESS_TOKEN is unset', async () => {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const rawPkcs8 = privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  await withEnv({ KALSHI_KEY_ID: 'unit-test-key', KALSHI_PRIVATE_KEY_PEM: rawPkcs8, DESK_ACCESS_TOKEN: '' }, async () => {
    const response = await handleRequest(new Request('https://example.supabase.co/functions/v1/desk-api/health'));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.private_routes_locked, true);
  });
});

test('selftest is locked (403) without DESK_ACCESS_TOKEN and never calls upstream', async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalls = 0;
  globalThis.fetch = async (input) => { upstreamCalls += 1; throw new Error(`Unexpected fetch ${input}`); };
  try {
    await withEnv({ DESK_ACCESS_TOKEN: '' }, async () => {
      const response = await handleRequest(new Request('https://example.supabase.co/functions/v1/desk-api/selftest'));
      const body = await response.json();
      assert.equal(response.status, 403);
      assert.equal(body.error.code, 'private_routes_locked');
      assert.equal(upstreamCalls, 0);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('selftest rejects a wrong desk token with 401 and accepts the configured token as a signed probe', async () => {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const captured = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    captured.push({ url: String(input), init });
    if (String(input).includes('/exchange/status')) return Response.json({ exchange_active: true });
    if (String(input).includes('/portfolio/balance')) return Response.json({ balance: 256733, balance_dollars: '2567.3326', portfolio_value: 250, portfolio_value_dollars: '2.5000', updated_ts: 1797319225 });
    throw new Error(`Unexpected fetch ${input}`);
  };
  try {
    await withEnv({
      KALSHI_KEY_ID: 'unit-test-key', KALSHI_PRIVATE_KEY_PEM: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      DESK_ACCESS_TOKEN: 'unit-desk-token',
    }, async () => {
      const wrong = await handleRequest(new Request('https://example.supabase.co/functions/v1/desk-api/selftest', { headers: { 'x-desk-token': 'not-the-token' } }));
      assert.equal(wrong.status, 401);
      assert.equal((await wrong.json()).error.code, 'invalid_desk_token');
      assert.equal(captured.length, 0);
      const right = await handleRequest(new Request('https://example.supabase.co/functions/v1/desk-api/selftest', { headers: { Authorization: 'Bearer unit-desk-token' } }));
      const body = await right.json();
      assert.equal(right.status, 200);
      assert.equal(body.checks.find((check) => check.name === 'signed_balance').balance_dollars, 2567.3326);
      assert.equal(captured.length, 2);
      assert.ok(captured.every((call) => call.url.startsWith('https://external-api.demo.kalshi.co/trade-api/v2/portfolio/balance') || call.url.startsWith('https://external-api.demo.kalshi.co/trade-api/v2/exchange/status')));
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('snapshot without a desk token strips account data, account job metadata and desk demo orders', async () => {
  const mock = mockSupabase({
    z7_jobs: [snapshotFixture(), { name: 'quotes', metadata: { tracked: 0, duration_ms: 187 } }],
    z7_account_snapshots: [accountSnapshotRow],
    z7_demo_orders: [demoOrderRow],
  });
  try {
    await withEnv({ DESK_ACCESS_TOKEN: '', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'unit-test-service-key' }, async () => {
      const response = await handleRequest(new Request('https://example.supabase.co/functions/v1/desk-api/snapshot'));
      const body = await response.json();
      assert.equal(response.status, 200);
      assert.equal(body.meta.private_routes_locked, true);
      assert.equal(body.meta.account_gated, false);
      assert.equal(body.account.connected, false);
      assert.equal(body.account.locked, true);
      assert.equal(JSON.stringify(body).includes('2567.3326'), false);
      assert.equal(JSON.stringify(body).includes('KXBTCY-27JAN0100-B32500'), false);
      assert.deepEqual(body.demo_orders, []);
      assert.equal(body.jobs.some((job) => job.name === 'account'), false, 'account job row is hidden from ungated callers');
      assert.equal(body.jobs.find((job) => job.name === 'quotes').metadata.tracked, 0);
      assert.equal(body.jobs.some((job) => job.name === 'quotes'), true);
      assert.equal(mock.calls.some((url) => url.includes('/rest/v1/z7_account_snapshots')), false);
      assert.equal(mock.calls.some((url) => url.includes('/rest/v1/z7_demo_orders')), false);
    });
  } finally {
    mock.restore();
  }
});

test('snapshot with a valid desk token returns the account object and desk demo orders', async () => {
  const mock = mockSupabase({
    z7_jobs: [snapshotFixture()],
    z7_account_snapshots: [accountSnapshotRow],
    z7_demo_orders: [demoOrderRow],
  });
  try {
    await withEnv({ DESK_ACCESS_TOKEN: 'unit-desk-token', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'unit-test-service-key' }, async () => {
      const response = await handleRequest(new Request('https://example.supabase.co/functions/v1/desk-api/snapshot', { headers: { 'x-desk-token': 'unit-desk-token' } }));
      const body = await response.json();
      assert.equal(response.status, 200);
      assert.equal(body.meta.private_routes_locked, false);
      assert.equal(body.meta.account_gated, true);
      assert.equal(body.account.connected, true);
      assert.equal(body.account.balance_dollars, 2567.3326);
      assert.equal(body.account.positions.length, 1);
      assert.equal(body.demo_orders.length, 1);
      assert.equal(body.jobs.find((job) => job.name === 'account').metadata.balance_dollars, 2567.3326);
      assert.equal(mock.calls.some((url) => url.includes('/rest/v1/z7_account_snapshots')), true);
    });
  } finally {
    mock.restore();
  }
});
