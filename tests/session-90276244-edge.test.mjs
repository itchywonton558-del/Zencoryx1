import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleRequest, runAutopilot } from '../scripts/session-90276244/edge-entry.mjs';
import { PREREGISTRATION_SHA256 } from '../scripts/session-90276244/core.mjs';

const NOW = Date.parse('2026-12-15T19:05:00Z');
const END = Math.floor(NOW / 1000) - 300, PREV = END - 3600;
const TOKEN = '11111111-1111-4111-8111-111111111111';
const COMMIT = 'a'.repeat(40);
const TICKER = 'KXAAAGASW-26DEC21-3.3200', EVENT = 'KXAAAGASW-26DEC21';
const keypair = crypto.generateKeyPairSync('ed25519');
const privatePem = keypair.privateKey.export({ type: 'pkcs8', format: 'pem' });
const meta = { ticker: TICKER, event_ticker: EVENT, series_ticker: 'KXAAAGASW', title: 'Will average gas prices be above $3.3200?', status: 'active', market_type: 'binary', close_time: '2026-12-21T04:59:00Z', dollar_volume_24h: 1000, volume_24h_fp: 1000, notional_value_dollars: 1 };
const liveMarket = (ticker = TICKER) => ({ ...meta, ticker, event_ticker: EVENT, exchange_index: 0, yes_bid_dollars: '0.2100', yes_ask_dollars: '0.2400', last_price_dollars: '0.2500', result: '', price_ranges: [{ start: '0', end: '1', step: '0.01' }] });
const candlePayload = { candlesticks: [
  { end_period_ts: PREV, volume_fp: '8', price: { close_dollars: '0.5900' }, yes_bid: { close_dollars: '0.5800' }, yes_ask: { close_dollars: '0.6000' } },
  { end_period_ts: END, volume_fp: '5', price: { close_dollars: '0.2500' }, yes_bid: { close_dollars: '0.2400' }, yes_ask: { close_dollars: '0.2600' } },
] };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

class MemoryStore {
  constructor({ enabled = true } = {}) {
    this.control = { singleton: true, execute_enabled: enabled, kill_switch: false, preregistration_sha256: PREREGISTRATION_SHA256, preregistration_commit: enabled ? COMMIT : null, registered_at: '2026-12-15T18:38:36Z', pilot_ends_at: '2026-12-29T18:38:36Z' };
    this.signals = []; this.orders = []; this.paper = []; this.state = {}; this.lease = null; this.jobMeta = {}; this.reserveCalls = 0;
  }
  async all(table, query = '') {
    if (table === 'demo_autopilot_control') return [this.control];
    if (table === 'demo_autopilot_scheduler_tokens') return [{ token: TOKEN }];
    if (table === 'demo_autopilot_jobs') return [{ last_success_at: new Date(NOW).toISOString(), run_count: 1, metadata: this.jobMeta }];
    if (table === 'demo_autopilot_state') return Object.entries(this.state).filter(([k]) => !query || query.includes(`key=eq.${k}`)).map(([key, value]) => ({ key, value, updated_at: new Date(NOW).toISOString() }));
    if (table === 'demo_autopilot_signals') return this.signals.filter((r) => !query.includes('signal_key=eq.') || r.signal_key === decodeURIComponent(query.split('signal_key=eq.')[1].split('&')[0])).map((r) => ({ ...r }));
    if (table === 'demo_autopilot_paper_trades') {
      if (query.includes('arm=eq.h1a_filtered_fade')) return this.paper.filter((r) => r.arm === 'h1a_filtered_fade').map((r) => ({ ...r }));
      if (query.includes('status=eq.open')) return this.paper.filter((r) => r.status === 'open').map((r) => ({ ...r }));
      return this.paper.map((r) => ({ ...r }));
    }
    if (table === 'demo_autopilot_orders') {
      if (query.includes('id=eq.')) { const id = Number(query.match(/id=eq\.(\d+)/)[1]); return this.orders.filter((r) => r.id === id).map((r) => ({ ...r })); }
      if (query.includes('status=in.')) return this.orders.filter((r) => ['submitting', 'reconcile_required', 'accepted', 'resting'].includes(r.status)).map((r) => ({ ...r }));
      return this.orders.map((r) => ({ ...r }));
    }
    if (table === 'z7_account_snapshots') return [];
    throw new Error(`unexpected table ${table}`);
  }
  async rpc(name, body) {
    if (name === 'demo_autopilot_claim_job') { if (this.lease) return false; this.lease = body.p_owner; return true; }
    if (name === 'demo_autopilot_finish_job') { if (this.lease === body.p_owner) { this.lease = null; this.jobMeta = body.p_metadata; } return null; }
    if (name === 'demo_autopilot_reserve_order') {
      this.reserveCalls++;
      if (!this.control.execute_enabled || this.lease !== body.p_owner || this.orders.some((r) => ['submitting', 'reconcile_required', 'accepted', 'resting'].includes(r.status))) return { reserved: false, reason: 'locked_or_uncertain' };
      if (this.orders.length >= 2 || this.orders.some((r) => r.event_ticker === body.p_event_ticker || r.signal_key === body.p_signal_key)) return { reserved: false, reason: 'cap_or_duplicate' };
      const signal = this.signals.find((r) => r.signal_key === body.p_signal_key);
      if (!signal || signal.status !== 'eligible') return { reserved: false, reason: 'signal_not_eligible' };
      const id = this.orders.length + 1;
      this.orders.push({ id, client_order_id: body.p_client_order_id, signal_key: body.p_signal_key, run_id: body.p_run_id, ticker: body.p_ticker, event_ticker: body.p_event_ticker, topic: body.p_topic, side: body.p_side, status: 'submitting', yes_price: body.p_yes_price, side_price: body.p_side_price, cost_reserve: body.p_cost_reserve, request_payload: body.p_payload, evidence: body.p_model, reconciliation_complete: false, created_at: new Date(NOW).toISOString() });
      signal.status = 'reserved';
      return { reserved: true, id, client_order_id: body.p_client_order_id };
    }
    throw new Error(`unexpected rpc ${name}`);
  }
  async insert(table, rows) {
    const target = table === 'demo_autopilot_signals' ? this.signals : this.paper;
    for (const row of rows) {
      const duplicate = table === 'demo_autopilot_signals' ? target.some((r) => r.signal_key === row.signal_key) : target.some((r) => (r.signal_key === row.signal_key && r.arm === row.arm) || (r.event_ticker === row.event_ticker && r.arm === row.arm));
      if (!duplicate) target.push({ status: table === 'demo_autopilot_paper_trades' ? 'open' : row.status, opened_at: new Date(NOW).toISOString(), ...row });
    }
  }
  async upsert(table, rows) { if (table === 'demo_autopilot_state') for (const r of rows) this.state[r.key] = r.value; }
  async patch(table, query, body) {
    const rows = table === 'demo_autopilot_orders' ? this.orders : this.signals;
    const key = query.startsWith('id=eq.') ? 'id' : 'signal_key';
    const raw = query.slice(query.indexOf('=') + 1).replace(/^eq\./, '').split('&')[0];
    const value = key === 'id' ? Number(raw) : decodeURIComponent(raw);
    for (const row of rows.filter((r) => r[key] === value)) Object.assign(row, body);
  }
}

function fixture({ behavior = 'fill', positions = [], wrongCash = false } = {}) {
  const store = new MemoryStore({ enabled: behavior !== 'locked' });
  const account = { balance: 100, positions, orders: [], fills: [], posts: [], signatures: 0 };
  const artifact = { schema_version: 1, meta: { complete_scan: true, generated_at: new Date(NOW - 1000).toISOString() }, events: [{ event_ticker: EVENT, title: meta.title, topic: 'gas', topic_rank: 1 }], markets: [meta], series: [] };
  const contracts = { complete_scan: true, generated_at: new Date(NOW - 1000).toISOString(), contracts: { [EVENT]: [meta] } };
  const processOrder = (body) => {
    const price = Number(body.price), fee = 0.0128;
    const order = { order_id: 'RAW_ORDER_ID', client_order_id: body.client_order_id, ticker: body.ticker, status: 'executed', fill_count_fp: '1.00', remaining_count_fp: '0.00', yes_price_dollars: body.price, no_price_dollars: (1 - price).toFixed(4) };
    account.orders.unshift(order);
    account.fills.unshift({ order_id: order.order_id, fill_id: 'RAW_FILL_ID', ticker: body.ticker, side: body.side === 'bid' ? 'yes' : 'no', count_fp: '1.00', yes_price_dollars: body.price, no_price_dollars: (1 - price).toFixed(4), fee_cost: fee.toFixed(6) });
    account.balance = Math.round((account.balance - price - fee - (wrongCash ? 0.01 : 0)) * 10000) / 10000;
    return order;
  };
  const fetcher = async (input, options = {}) => {
    const url = new URL(String(input)), path = url.pathname, method = options.method || 'GET';
    if (url.hostname === 'raw.githubusercontent.com') return json(path.endsWith('live-markets.json') ? artifact : contracts);
    assert.equal(url.hostname, 'external-api.demo.kalshi.co', `unexpected host ${url.hostname}`);
    if (path.startsWith('/trade-api/v2/portfolio/')) {
      const headers = new Headers(options.headers);
      const timestamp = headers.get('kalshi-access-timestamp'), signature = headers.get('kalshi-access-signature');
      assert.equal(headers.get('kalshi-access-key'), 'test-key');
      const valid = crypto.verify(null, Buffer.from(timestamp + method + path), keypair.publicKey, Buffer.from(signature, 'base64'));
      assert.ok(valid, 'Ed25519 signature must cover method and full path without query'); account.signatures++;
      if (path === '/trade-api/v2/portfolio/balance') return json({ balance_dollars: account.balance.toFixed(4) });
      if (path === '/trade-api/v2/portfolio/positions') return json({ market_positions: account.positions });
      if (path === '/trade-api/v2/portfolio/orders' && method === 'GET') return json({ orders: account.orders });
      if (path === '/trade-api/v2/portfolio/fills') return json({ fills: account.fills });
      if (path === '/trade-api/v2/portfolio/settlements') return json({ settlements: [] });
      if (path === '/trade-api/v2/portfolio/events/orders' && method === 'POST') {
        const body = JSON.parse(options.body); account.posts.push(body);
        assert.equal(store.orders[0]?.status, 'submitting', 'SQL reservation must precede upstream POST');
        const order = processOrder(body);
        if (behavior === 'uncertain') throw new Error('simulated lost response');
        return json(order, 201);
      }
    }
    if (path.endsWith('/candlesticks')) return json(candlePayload);
    if (path.endsWith('/orderbook')) return json({ orderbook_fp: { yes_dollars: [['0.2100', '10.00']], no_dollars: [['0.7600', '12.00']] } });
    const single = path.match(/^\/trade-api\/v2\/markets\/([^/]+)$/);
    if (single) return json({ market: liveMarket(decodeURIComponent(single[1])) });
    if (path === '/trade-api/v2/markets') return json({ markets: (url.searchParams.get('tickers') || TICKER).split(',').map(liveMarket) });
    throw new Error(`unexpected fetch ${method} ${url}`);
  };
  const env = { KALSHI_KEY_ID: 'test-key', KALSHI_PRIVATE_KEY_PEM: privatePem, Z902_ENABLE_ORDERS: 'true', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-service-key' };
  const ids = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
  return { store, account, fetcher, env, now: () => NOW, randomUUID: () => ids.shift() || crypto.randomUUID() };
}

const runRequest = (f, mode = 'auto', token = TOKEN, origin = null) => handleRequest(new Request('https://example.supabase.co/functions/v1/demo-autopilot/run', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-autopilot-key': token, ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify({ mode }) }), f);

test('run route rejects browsers and invalid scheduler tokens before any upstream call', async () => {
  const f = fixture();
  assert.equal((await runRequest(f, 'auto', TOKEN, 'https://evil.example')).status, 403);
  assert.equal((await runRequest(f, 'auto', 'wrong')).status, 401);
  assert.equal(f.account.posts.length, 0);
});

test('end-to-end IOC fill: signed V2 order, atomic reservation, paper twins, actual fee/cash and sanitized readback', async () => {
  const f = fixture();
  const response = await runRequest(f);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.execution.submitted, true);
  assert.equal(body.execution.order.status, 'executed');
  assert.equal(f.account.posts.length, 1);
  assert.deepEqual(f.account.posts[0], {
    ticker: TICKER, side: 'bid', count: '1.00', price: '0.2400', time_in_force: 'immediate_or_cancel',
    self_trade_prevention_type: 'taker_at_cross', client_order_id: f.account.posts[0].client_order_id, exchange_index: 0,
  });
  const row = f.store.orders[0];
  assert.equal(row.fill_count, 1); assert.equal(row.gross_cost, 0.24); assert.equal(row.fee_cost, 0.0128);
  assert.equal(row.observed_cash_delta, -0.2528); assert.equal(row.cash_reconciliation_diff, 0);
  assert.equal(row.reconciliation_complete, true);
  assert.deepEqual(f.store.paper.map((p) => p.arm).sort(), ['h1a_filtered_fade', 'unfiltered_fade', 'unfiltered_momentum']);
  assert.ok(f.account.signatures >= 10);
  const snapshot = await (await handleRequest(new Request('https://example.supabase.co/functions/v1/demo-autopilot/snapshot'), f)).json();
  const text = JSON.stringify(snapshot);
  for (const secret of ['RAW_ORDER_ID', 'RAW_FILL_ID', 'test-service-key', 'test-key', 'BEGIN PRIVATE KEY', 'client_order_id', 'order_id', 'fill_id']) assert.ok(!text.includes(secret), secret);
  assert.equal(snapshot.pilot.orders[0].fee_cost, 0.0128);
  const second = await runRequest(f);
  assert.equal((await second.json()).eligible, 0);
  assert.equal(f.account.posts.length, 1, 'same confirmed signal must never be submitted twice');
});

test('observe mode and locked auto mode collect paper evidence without orders', async () => {
  for (const [behavior, mode] of [['fill', 'observe'], ['locked', 'auto']]) {
    const f = fixture({ behavior });
    const result = await runAutopilot({ ...f, mode });
    assert.equal(result.execution_enabled, false);
    assert.equal(f.account.posts.length, 0);
    assert.equal(f.store.reserveCalls, 0);
    assert.equal(f.store.paper.length, 3);
  }
});

test('lost POST response is never retried blindly and reconciles by client ID on next run', async () => {
  const f = fixture({ behavior: 'uncertain' });
  const first = await runAutopilot(f);
  assert.equal(first.execution.status, 'reconcile_required');
  assert.equal(f.account.posts.length, 1);
  assert.equal(f.store.orders[0].status, 'reconcile_required');
  const second = await runAutopilot(f);
  assert.equal(second.reconciliation.uncertain, 0);
  assert.equal(f.account.posts.length, 1, 'uncertain client ID must not be resubmitted');
  assert.equal(f.store.orders[0].status, 'executed');
  assert.equal(f.store.orders[0].fee_cost, 0.0128);
});

test('existing sibling-event position blocks reservation and upstream order', async () => {
  const f = fixture({ positions: [{ ticker: 'KXAAAGASW-26DEC21-3.3000', position_fp: '1.00' }] });
  const result = await runAutopilot(f);
  assert.equal(result.execution.skipped, 'existing_event_exposure');
  assert.equal(f.store.reserveCalls, 0);
  assert.equal(f.account.posts.length, 0);
});

test('cash attribution mismatch persists as a global execution halt', async () => {
  const f = fixture({ wrongCash: true });
  const first = await runAutopilot(f);
  assert.equal(first.execution.order.status, 'reconcile_required');
  assert.ok(Math.abs(f.store.orders[0].cash_reconciliation_diff) > 0.001);
  const second = await runAutopilot(f);
  assert.equal(second.execution_enabled, false);
  assert.equal(second.reconciliation.uncertain, 1);
  assert.equal(f.store.orders[0].status, 'reconcile_required');
  assert.equal(f.account.posts.length, 1);
});

test('active fencing lease skips the entire run without upstream calls', async () => {
  const f = fixture(); f.store.lease = '44444444-4444-4444-8444-444444444444';
  const result = await runAutopilot(f);
  assert.deepEqual(result, { skipped: 'lease_active' });
  assert.equal(f.account.posts.length, 0);
});
