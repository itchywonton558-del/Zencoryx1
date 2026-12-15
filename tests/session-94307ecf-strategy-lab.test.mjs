import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import analytics from '../docs/session-94307ecf/analytics.js';
import { BASES, POLICY, buildOrder, clientId, createClient, credentialStatus, demoExecutionConfig, orderQuote, runDemo, signature, validateBase } from '../scripts/session-94307ecf/demo.mjs';

const key = crypto.generateKeyPairSync('ed25519');
const pem = key.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const keyId = crypto.randomUUID();
const now = Date.parse('2026-12-15T07:15:00Z');
const day = '2026-12-15';
const trade = (id, event, pnl, side = 'yes', resolution = 'yes', overrides = {}) => ({ id, ticker: `T-${id}`, event_ticker: event, strategy: 'swing-reversion', topic: 'crypto', mode: 'sim', contracts: 1, cost: pnl < 0 ? -pnl : 1 - pnl, pnl, side, resolution, closedIso: '2026-12-15T06:00:00Z', source_url: `https://external-api.demo.kalshi.co/trade-api/v2/markets/T-${id}`, ...overrides });
const candidate = { ticker: 'T-1', event_ticker: 'E-1', topic: 'crypto', side: 'yes', alert_id: 'a', alert_ts: now - 5000, source: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/T-1' };
const market = { ticker: 'T-1', event_ticker: 'E-1', market_type: 'binary', status: 'active', close_time: '2026-12-16T07:15:00Z', result: '' };
const book = { orderbook_fp: { yes_dollars: [['0.20', '10.00'], ['0.30', '8.00']], no_dollars: [['0.60', '9.00'], ['0.65', '7.00']] } };
const alert = { id: 'a', ticker: 'T-1', event_ticker: 'E-1', topic: 'crypto', basis: 'last_price', iso: new Date(now - 5000).toISOString(), delta: -0.15, model: { highRoi: true } };
const compact = { ticker: 'T-1', event_ticker: 'E-1', status: 'active', result: '' };
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function accountFetch({ post = true, fill = 1, balance = '10.0000', remaining = 0, orders = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const u = new URL(url); calls.push({ url, path: u.pathname, search: u.search, options });
    if (u.pathname.endsWith('/portfolio/balance')) return response({ balance_dollars: balance, portfolio_value_dollars: balance, updated_ts: now / 1000 });
    if (u.pathname.endsWith('/portfolio/positions')) return response({ market_positions: [{ ticker: 'T-1', position_fp: '1.00', market_exposure_dollars: '0.35', realized_pnl_dollars: '0.00', fees_paid_dollars: '0.01', user_id: 'PRIVATE' }], cursor: '' });
    if (u.pathname.endsWith('/portfolio/fills')) return response({ fills: [{ ticker: 'T-1', order_id: 'order-1', fill_id: 'fill-1', outcome_side: 'yes', book_side: 'bid', count_fp: '1.00', yes_price_dollars: '0.35', fee_cost: '0.01', user_id: 'PRIVATE' }], cursor: '' });
    if (u.pathname.endsWith('/orderbook')) return response(book);
    if (u.pathname.endsWith('/markets/T-1')) return response({ market });
    if (u.pathname.endsWith('/portfolio/orders')) return response({ orders: orders || [], cursor: '' });
    if (u.pathname.endsWith('/portfolio/events/orders')) return post ? response({ order_id: 'order-1', client_order_id: clientId('T-1', 'yes', day), fill_count: String(fill), remaining_count: String(remaining), average_fill_price: '0.35', average_fee_paid: '0.01' }, 201) : response({ code: 'insufficient_balance' }, 400);
    throw new Error(`Unexpected URL ${u.pathname}`);
  };
  return { calls, fetchImpl };
}

const readOnlyExecutionEnv = Object.freeze({ KALSHI_DEMO_ROTATED: '1', STRATEGY_LAB_DEMO_EXECUTION: '0', GITHUB_EVENT_NAME: 'schedule', GITHUB_REF: 'refs/heads/main' });
const armedExecutionEnv = Object.freeze({ KALSHI_DEMO_ROTATED: '1', STRATEGY_LAB_DEMO_EXECUTION: '1', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main' });
const runReadOnlyDemo = options => runDemo({ executionEnv: readOnlyExecutionEnv, ...options });
const runOrderDemo = options => runDemo({ executionEnv: armedExecutionEnv, ...options });

test('paper rows are reconciled; duplicates, malformed rows and open positions never count', () => {
  const good = trade('1', 'E-1', 0.5, 'yes', 'yes');
  const loss = trade('2', 'E-2', -0.4, 'no', 'yes');
  const bad = { ...trade('3', 'E-3', 0.5), pnl: 9 };
  const open = { ...trade('4', 'E-4', 0.5), resolution: '' };
  const result = analytics.analyze([good, loss, bad, open, good], { friction: 0.02 });
  assert.equal(result.trades, 2); assert.equal(result.events, 2); assert.equal(result.rejected.length, 3);
  assert.equal(result.gross, 0.1); assert.equal(result.cost, 0.04); assert.equal(result.net, 0.06); assert.equal(result.leaveOneOut, -0.42);
  assert.equal(result.status, 'insufficient_evidence'); assert.equal(result.winRate, 0.5);
});

test('empty paper data stays null for unavailable ratios and confidence, never a zero or profit claim', () => {
  const empty = analytics.analyze([], { friction: 0.02 });
  assert.equal(empty.trades, 0); assert.equal(empty.winRate, null); assert.equal(empty.roi, null); assert.equal(empty.leaveOneOut, null); assert.equal(empty.interval.low, null);
  assert.equal(empty.status, 'insufficient_evidence');
});

test('event clustering and fixed-seed bootstrap are deterministic and do not treat related strikes as independent', () => {
  const rows = [trade('1', 'E-1', 0.5), trade('2', 'E-1', 0.5), trade('3', 'E-2', -0.4, 'no', 'yes')];
  const a = analytics.analyze(rows, { friction: 0, iterations: 300 });
  const b = analytics.analyze(rows, { friction: 0, iterations: 300 });
  assert.equal(a.events, 2); assert.equal(a.trades, 3); assert.deepEqual(a.interval, b.interval); assert.equal(a.leaveOneOut, -0.4);
});

test('synthetic replay is explicitly artificial, causal, and sensitive to delay and adverse slippage', () => {
  const immediate = analytics.replay(undefined, { strategy: 'fade', delay: 0, friction: 0, slippage: 0 });
  const delayed = analytics.replay(undefined, { strategy: 'fade', delay: 1, friction: 0.02, slippage: 0.01 });
  assert.match(delayed.label, /SYNTHETIC FIXTURE ONLY/); assert.equal(delayed.trades.length, 9); assert.notEqual(delayed.net, immediate.net);
  assert.notEqual(delayed.net, analytics.replay(undefined, { strategy: 'momentum', delay: 1, friction: 0.02, slippage: 0.01 }).net);
  assert.throws(() => analytics.replay(undefined, { strategy: 'bad' }));
});

test('candidate selection rejects candles, stale data, wrong topics and non-high-ROI heuristic alerts', () => {
  assert.equal(analytics.executionCandidate([alert], [compact], now).side, 'yes');
  assert.equal(analytics.executionCandidate([{ ...alert, origin: 'candlestick' }], [compact], now), null);
  assert.equal(analytics.executionCandidate([{ ...alert, topic: 'sports' }], [compact], now), null);
  assert.equal(analytics.executionCandidate([{ ...alert, iso: new Date(now - 400000).toISOString() }], [compact], now), null);
  assert.equal(analytics.executionCandidate([{ ...alert, model: { highRoi: false } }], [compact], now), null);
});

test('demo host allowlist rejects production, arbitrary hosts and redirects', async () => {
  assert.equal(BASES.length, 2); assert.throws(() => validateBase('https://api.kalshi.com/trade-api/v2'));
  assert.throws(() => validateBase('https://example.com'));
  const client = createClient({ keyId, pem, rotated: true, fetchImpl: async (url, opts) => { assert.equal(opts.redirect, 'error'); return response({}); } });
  await client('/portfolio/balance');
  await assert.rejects(() => client('/portfolio/events/orders', { method: 'POST', body: {} }), /writes are disabled/);
  await assert.rejects(() => client('//evil.example'), /Invalid API path/);
});

test('Ed25519 signs timestamp, method and full pathname without query and normalizes escaped PEM', async () => {
  const signed = signature(pem.replace(/\n/g, '\\n'), '1700000000000', 'GET', '/trade-api/v2/portfolio/orders?limit=10');
  assert.equal(crypto.verify(null, Buffer.from('1700000000000GET/trade-api/v2/portfolio/orders'), key.publicKey, Buffer.from(signed, 'base64')), true);
  const rotated = credentialStatus({ keyId, pem, rotated: true });
  assert.equal(rotated.status, 'ready'); assert.match(rotated.message, /owner assertion.*not independent proof/i);
  assert.equal(credentialStatus({ keyId, pem }).status, 'rotation_unconfirmed');
  assert.equal(credentialStatus({ keyId: '', pem: '' }).status, 'missing_credentials');
});

test('workflow execution defaults closed and requires a rotated-key marker plus explicit main dispatch', () => {
  const armed = { KALSHI_DEMO_ROTATED: '1', STRATEGY_LAB_DEMO_EXECUTION: '1', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main' };
  assert.deepEqual(demoExecutionConfig({}), { rotated: false, execute: false });
  assert.deepEqual(demoExecutionConfig({ KALSHI_DEMO_ROTATED: '1' }), { rotated: true, execute: false });
  assert.deepEqual(demoExecutionConfig({ ...armed, GITHUB_EVENT_NAME: 'schedule' }), { rotated: true, execute: false });
  assert.deepEqual(demoExecutionConfig({ ...armed, GITHUB_REF: 'refs/heads/feature' }), { rotated: true, execute: false });
  assert.deepEqual(demoExecutionConfig({ ...armed, STRATEGY_LAB_DEMO_EXECUTION: '0' }), { rotated: true, execute: false });
  assert.deepEqual(demoExecutionConfig(armed), { rotated: true, execute: true });
  assert.deepEqual(demoExecutionConfig({ ...armed, KALSHI_DEMO_ROTATED: 'true' }), { rotated: false, execute: false });

  const workflow = fs.readFileSync(new URL('../.github/workflows/session-94307ecf-strategy-lab.yml', import.meta.url), 'utf8');
  assert.match(workflow, /execute_demo:[\s\S]*?default: false/);
  assert.match(workflow, /KALSHI_DEMO_ROTATED:.*vars\.KALSHI_DEMO_KEY_ROTATED == '1'/);
  assert.match(workflow, /STRATEGY_LAB_DEMO_EXECUTION:.*github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && inputs\.execute_demo == true && vars\.KALSHI_DEMO_KEY_ROTATED == '1' && '1' \|\| '0'/);
  assert.match(workflow, /demo:[\s\S]*?if: github\.ref == 'refs\/heads\/main'/);
  assert.doesNotMatch(workflow, /vars\.STRATEGY_LAB_DEMO_EXECUTION/);
});

test('public account snapshot is never fabricated when credentials are missing, rotation is unconfirmed, or the disclosed ID is reused', async () => {
  const { calls, fetchImpl } = accountFetch();
  const missing = await runDemo({ fetchImpl, now: () => now });
  assert.equal(missing.status, 'missing_credentials'); assert.equal(missing.balance, null); assert.equal(calls.length, 0);
  const unconfirmed = await runDemo({ keyId, pem, executionEnv: { ...armedExecutionEnv, KALSHI_DEMO_ROTATED: '0' }, fetchImpl, now: () => now });
  assert.equal(unconfirmed.status, 'rotation_unconfirmed'); assert.equal(unconfirmed.balance, null); assert.equal(unconfirmed.execution, 'disabled'); assert.equal(calls.length, 0);
  assert.throws(() => createClient({ keyId, pem }), /owner-configured rotation marker/);
  const fingerprint = crypto.createHash('sha256').update(keyId).digest('hex');
  const exposed = credentialStatus({ keyId, pem, rotated: true }, { blockedFingerprint: fingerprint });
  assert.equal(exposed.status, 'exposed_key_blocked'); assert.equal(calls.length, 0);
});

test('orderbook quote uses opposite bids and V2 YES-side semantics with bounded IOC order', () => {
  const yes = orderQuote(candidate, market, book); assert.deepEqual({ side: yes.side, price: yes.orderPrice }, { side: 'bid', price: 0.35 });
  const noRejected = orderQuote({ ...candidate, side: 'no' }, market, book); assert.equal(noRejected.ok, false); assert.equal(noRejected.reason, 'outcome_price_outside_policy');
  const noBook = { orderbook_fp: { yes_dollars: [['0.65', '8.00']], no_dollars: [['0.30', '7.00']] } };
  const no = orderQuote({ ...candidate, side: 'no' }, market, noBook); assert.deepEqual({ side: no.side, price: no.orderPrice, outcome: no.outcomePrice }, { side: 'ask', price: 0.65, outcome: 0.35 });
  const order = buildOrder(candidate, yes, now); assert.equal(order.time_in_force, 'immediate_or_cancel'); assert.equal(order.count, '1'); assert.equal(order.price, '0.3500'); assert.equal(order.post_only, undefined);
  assert.equal(POLICY.maxOrdersPerDay, 3); assert.equal(POLICY.maxOrdersPerRun, 1);
});

test('demo runner reconciles reads, reports immediate fills, hashes IDs and never sends a second order in the same run', async () => {
  const { calls, fetchImpl } = accountFetch(); let persisted = false;
  const state = await runOrderDemo({ keyId, pem, fetchImpl, now: () => now, alerts: [alert], markets: [compact], snapshotAt: now / 1000 - 10, persist: () => { persisted = true; } });
  assert.equal(state.status, 'immediate_fill_reported'); assert.equal(state.balance.balance_dollars, '10.0000'); assert.equal(state.attempts.length, 1); assert.equal(state.attempts[0].fill_count, 1); assert.equal(persisted, true);
  assert.equal(calls.filter(c => c.options.method === 'POST').length, 1); assert.equal(calls.filter(c => c.path.endsWith('/portfolio/fills')).length, 2);
  assert.equal(state.positions.rows[0].user_id, undefined); assert.equal(state.fills.rows[0].order_id, undefined); assert.equal(state.fills.rows[0].order_ref.length, 16);
  assert.equal(state.fills.rows[0].fill_ref.length, 16);
});

test('read-only is the code default; stale snapshots and daily caps cannot place account orders', async () => {
  const a = accountFetch();
  const read = await runDemo({ keyId, pem, executionEnv: readOnlyExecutionEnv, fetchImpl: a.fetchImpl, now: () => now, alerts: [alert], markets: [compact], snapshotAt: now / 1000 - 5 }); assert.equal(read.status, 'read_verified'); assert.equal(read.execution, 'disabled'); assert.equal(a.calls.filter(c => c.options.method === 'POST').length, 0);
  const b = accountFetch(); const stale = await runOrderDemo({ keyId, pem, fetchImpl: b.fetchImpl, now: () => now, alerts: [alert], markets: [compact], snapshotAt: now / 1000 - 600 }); assert.equal(stale.status, 'no_fresh_snapshot'); assert.equal(b.calls.filter(c => c.options.method === 'POST').length, 0);
  const c = accountFetch(); const cap = await runOrderDemo({ keyId, pem, fetchImpl: c.fetchImpl, now: () => now, prior: { attempts: [{ day }, { day }, { day }] } }); assert.equal(cap.status, 'daily_cap_reached'); assert.equal(c.calls.filter(c => c.options.method === 'POST').length, 0);
});

test('a failed or uncertain POST is never retried and an accepted zero fill is not called a fill', async () => {
  const a = accountFetch({ post: false }); const rejected = await runOrderDemo({ keyId, pem, fetchImpl: a.fetchImpl, now: () => now, alerts: [alert], markets: [compact], snapshotAt: now / 1000 - 5 }); assert.equal(rejected.status, 'order_rejected'); assert.equal(a.calls.filter(c => c.options.method === 'POST').length, 1);
  const b = accountFetch({ fill: 0 }); const noFill = await runOrderDemo({ keyId, pem, fetchImpl: b.fetchImpl, now: () => now, alerts: [alert], markets: [compact], snapshotAt: now / 1000 - 5 }); assert.equal(noFill.status, 'accepted_no_fill'); assert.equal(noFill.attempts[0].fill_count, 0);
});

test('the checked-in paper ledger, when present, is processed without fabricated data', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../data/live/portfolio.json', import.meta.url), 'utf8'));
  const result = analytics.analyze(data.closedTrades || [], { friction: 0.02 });
  assert.equal(result.status, 'insufficient_evidence'); assert.ok(result.trades >= 0); assert.equal(result.rejected.length, 0);
});

test('uncertain prior attempts block new writes and reconcile read-only by client order ID', async () => {
  const prior = { attempts: [{ day, ticker: 'T-1', client_id: clientId('T-1', 'yes', day), status: 'unknown', checked_at: new Date(now).toISOString() }] };
  const a = accountFetch();
  const blocked = await runOrderDemo({ keyId, pem, fetchImpl: a.fetchImpl, now: () => now, prior, alerts: [alert], markets: [compact], snapshotAt: now / 1000 - 5 });
  assert.equal(blocked.status, 'order_outcome_unknown'); assert.equal(a.calls.filter(c => c.options.method === 'POST').length, 0); assert.equal(a.calls.filter(c => c.path.endsWith('/portfolio/orders')).length, 1);
  const b = accountFetch({ orders: [{ client_order_id: clientId('T-1', 'yes', day), order_id: 'order-1', status: 'executed', fill_count_fp: '1.00', remaining_count_fp: '0.00' }] });
  const reconciled = await runReadOnlyDemo({ keyId, pem, fetchImpl: b.fetchImpl, now: () => now, prior });
  assert.equal(reconciled.status, 'read_verified'); assert.equal(reconciled.attempts[0].status, 'reconciled_fill'); assert.equal(reconciled.attempts[0].fill_count, 1); assert.equal(b.calls.filter(c => c.options.method === 'POST').length, 0);
});

test('an anomalous IOC remaining count blocks further writes and no production host is used', async () => {
  const a = accountFetch({ fill: 0, remaining: 1 });
  const state = await runOrderDemo({ keyId, pem, fetchImpl: a.fetchImpl, now: () => now, alerts: [alert], markets: [compact], snapshotAt: now / 1000 - 5 });
  assert.equal(state.status, 'order_outcome_unknown'); assert.equal(state.attempts[0].status, 'accepted_unfilled_remaining'); assert.equal(a.calls.filter(c => c.options.method === 'POST').length, 1);
  assert.ok(a.calls.every(c => c.url.startsWith('https://external-api.demo.kalshi.co/')));
});
