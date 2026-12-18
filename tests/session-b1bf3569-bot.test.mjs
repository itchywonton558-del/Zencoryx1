// Session b1bf3569 — offline tests for the live paper engine, the reason ledger and the
// fail-closed DEMO executor. No network. Keys are generated in memory and thrown away.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { siteCategories } from '../scripts/session-b1bf3569/lib/core.mjs';
import { applyFunding, decideBasis, executePaper, newState, retryDeferred, rollDay, sleeveEquity, summarize } from '../scripts/session-b1bf3569/lib/paper.mjs';
import { CATEGORIES, REASON_CODES, categoryOf, reasonText } from '../scripts/session-b1bf3569/lib/reasons.mjs';
import { EXEC_LIMITS, buildOrder, createExecutor, executorMode, planMirrorOrders, signHeaders } from '../scripts/session-b1bf3569/lib/executor.mjs';

const CFG = { fee: 0.0012, notional: 100, maxOpen: 40, maxSpread: 0.01, entrySlip: 0.01, exitSlip: 0.05, dailyLossStop: 50 };
const NOW = 1797580000;
const ctx = (cycle = 1, nowSec = NOW) => ({ nowIso: new Date(nowSec * 1000).toISOString(), nowSec, cycle, categoriesOf: siteCategories });
const mkt = (ticker, over = {}) => ({ ticker, asset_class: 'Crypto', status: 'active', fractional_trading_enabled: true, minimum_quantity: '0.01', tick_size: '0.0001', bid: '9.99', ask: '10.01', price: '10.00', schedule: null, halt_sources: [], reference_price: { price: '10.00', ts_ms: NOW * 1000 }, ...over });
// API order: best level LAST
const book = (bid = 9.99, ask = 10.01, size = 50) => ({ asks: [[String(ask + 0.5), '100'], [String(ask + 0.01), String(size)], [String(ask), '1']], bids: [[String(bid - 0.5), '100'], [String(bid - 0.01), String(size)], [String(bid), '1']] });
const fresh = () => { const s = newState(new Date(NOW * 1000).toISOString(), ['XA-H1', 'XA-H5', 'XA-H6']); rollDay(s, '2026-12-18'); return s; };

test('paper: entry walks the public book, exit realises P&L, both carry a categorised reason', () => {
  const s = fresh(); const M = { AAA: mkt('AAA') };
  const inputs = { mean_funding: 0.002, prints_used: 3, enter_abs_rate: 0.001, exit_abs_rate: 0.0005 };
  const r1 = executePaper(s, [{ hyp: 'XA-H1', ticker: 'AAA', target: -1, code: 'ENTRY_FUNDING_CARRY_SHORT', inputs, decision_ts: NOW }], { AAA: book() }, M, ctx(), CFG);
  assert.equal(r1.events.length, 1);
  const e = r1.events[0];
  assert.equal(e.category, 'ENTRY'); assert.equal(e.side, 'short'); assert.equal(e.qty, 10.01);
  // sells 1 @ 9.99 then 9.01 @ 9.98 → average below the touch
  assert.ok(e.price < 9.99 && e.price > 9.98); assert.ok(e.slip_bps > 0); assert.equal(e.touch, 9.99);
  assert.match(e.text, /0\.200% per period/); assert.ok(e.evidence.every((u) => u.startsWith('https://external-api.demo.kalshi.co/')));
  const pos = s.sleeves['XA-H1'].positions.AAA; assert.ok(pos); assert.ok(Math.abs(pos.entry_fee - 0.0012 * pos.qty * pos.entry_px) < 1e-6);
  // price falls to 9.00/9.02 → short closes with a gain
  M.AAA = mkt('AAA', { bid: '9.00', ask: '9.02' });
  const r2 = executePaper(s, [{ hyp: 'XA-H1', ticker: 'AAA', target: 0, code: 'EXIT_FUNDING_FADED', inputs: { mean_funding: 0.0001, exit_abs_rate: 0.0005 }, decision_ts: NOW + 3600 }], { AAA: book(9.0, 9.02) }, M, ctx(2, NOW + 3600), CFG);
  assert.equal(r2.closed.length, 1);
  const t = r2.closed[0];
  assert.ok(t.price_pnl > 9 && t.price_pnl < 10); assert.ok(t.fees > 0.2); assert.ok(Math.abs(t.net - (t.price_pnl + t.funding_pnl - t.fees)) < 1e-6);
  assert.equal(t.code_in, 'ENTRY_FUNDING_CARRY_SHORT'); assert.equal(t.code_out, 'EXIT_FUNDING_FADED'); assert.ok(t.text_in.length > 20 && t.text_out.length > 20);
  assert.equal(Object.keys(s.sleeves['XA-H1'].positions).length, 0);
  assert.ok(Math.abs(sleeveEquity(s.sleeves['XA-H1']) - t.net) < 1e-6);
  assert.equal(summarize(s, M, siteCategories).sleeves['XA-H1'].closed_trades, 1);
});

test('paper: closed, halted, thin or missing books produce SKIP reasons, never a fill', () => {
  const s = fresh();
  const M = { CLOSED: mkt('CLOSED', { schedule: { is_open: false, next_open_ts: NOW + 7200 } }), HALT: mkt('HALT', { halt_sources: ['admin'] }), THIN: mkt('THIN'), WIDE: mkt('WIDE'), BIG: mkt('BIG', { fractional_trading_enabled: false, minimum_quantity: '1.00', bid: '249', ask: '250' }) };
  const o = (ticker) => ({ hyp: 'XA-H1', ticker, target: 1, code: 'ENTRY_FUNDING_CARRY_LONG', inputs: {}, decision_ts: NOW });
  const books = { CLOSED: book(), HALT: book(), THIN: { asks: [['10.01', '0.5'], ['11.50', '100']], bids: [['9.99', '1']] }, WIDE: { asks: [['10.60', '9']], bids: [['9.99', '9']] }, BIG: { asks: [['250', '9']], bids: [['249', '9']] } };
  const r = executePaper(s, ['CLOSED', 'HALT', 'THIN', 'WIDE', 'BIG'].map(o), books, M, ctx(), CFG);
  assert.deepEqual(r.events.map((e) => e.code), ['SKIP_MARKET_CLOSED', 'SKIP_MARKET_HALTED', 'SKIP_INSUFFICIENT_DEPTH', 'SKIP_NO_USABLE_QUOTE', 'SKIP_QTY_BELOW_MINIMUM']);
  assert.ok(r.events.every((e) => e.category === 'SKIP' && e.text !== e.code));
  assert.equal(Object.keys(s.sleeves['XA-H1'].positions).length, 0);
});

test('paper: pair legs are all-or-nothing; deferred exits are retried; daily loss stop blocks entries', () => {
  const s = fresh();
  const M = { A: mkt('A'), B: mkt('B', { schedule: { is_open: false, next_open_ts: NOW + 600 } }) };
  const pair = [{ hyp: 'XA-H5', ticker: 'A', target: -1, code: 'ENTRY_PAIR_SHORT_RICH_LEG', inputs: { z: 2.4, obs: 72, z_enter: 2, leg_a: 'A', leg_b: 'B' }, group: 'pair:A|B', atomic: true, decision_ts: NOW },
    { hyp: 'XA-H5', ticker: 'B', target: 1, code: 'ENTRY_PAIR_LONG_CHEAP_LEG', inputs: { z: 2.4, obs: 72, z_enter: 2, leg_a: 'A', leg_b: 'B' }, group: 'pair:A|B', atomic: true, decision_ts: NOW }];
  let r = executePaper(s, pair, { A: book(), B: book() }, M, ctx(), CFG);
  assert.deepEqual(r.events.map((e) => e.code).sort(), ['SKIP_MARKET_CLOSED', 'SKIP_PAIR_LEG_NOT_FILLABLE']);
  assert.equal(Object.keys(s.sleeves['XA-H5'].positions).length, 0);
  M.B = mkt('B');
  r = executePaper(s, pair, { A: book(), B: book() }, M, ctx(2), CFG);
  assert.equal(Object.keys(s.sleeves['XA-H5'].positions).length, 2);
  // exit while A is closed → deferred once, then retried and filled
  M.A = mkt('A', { schedule: { is_open: false, next_open_ts: NOW + 900 } });
  const exits = ['A', 'B'].map((t) => ({ hyp: 'XA-H5', ticker: t, target: 0, code: 'EXIT_PAIR_REVERTED', inputs: { z: 0.3, z_exit: 0.5 }, decision_ts: NOW + 3600 }));
  r = executePaper(s, exits, { A: book(), B: book() }, M, ctx(3, NOW + 3600), CFG);
  assert.equal(r.closed.length, 1); assert.ok(r.events.some((e) => e.code === 'EXIT_DEFERRED'));
  assert.equal(s.sleeves['XA-H5'].positions.A.deferred, true);
  M.A = mkt('A');
  const retry = retryDeferred(s, NOW + 4500);
  assert.equal(retry.length, 1); assert.equal(retry[0].code, 'EXIT_PAIR_REVERTED');
  r = executePaper(s, retry, { A: book() }, M, ctx(4, NOW + 4500), CFG);
  assert.equal(r.closed.length, 1); assert.equal(Object.keys(s.sleeves['XA-H5'].positions).length, 0);
  // daily loss stop
  s.sleeves['XA-H1'].realized.fees = 60; // equity −60 vs start-of-day 0
  r = executePaper(s, [{ hyp: 'XA-H1', ticker: 'A', target: 1, code: 'ENTRY_FUNDING_CARRY_LONG', inputs: {}, decision_ts: NOW }], { A: book() }, M, ctx(5), CFG);
  assert.deepEqual(r.events.map((e) => e.code), ['RISK_DAILY_LOSS_STOP']);
  assert.equal(Object.keys(s.sleeves['XA-H1'].positions).length, 0);
});

test('paper: funding is booked only on positions opened before the print, with the assumed sign', () => {
  const s = fresh(); const M = { AAA: mkt('AAA') };
  executePaper(s, [{ hyp: 'XA-H1', ticker: 'AAA', target: -1, code: 'ENTRY_FUNDING_CARRY_SHORT', inputs: {}, decision_ts: NOW }], { AAA: book() }, M, ctx(), CFG);
  const qty = s.sleeves['XA-H1'].positions.AAA.qty;
  s.last_funding_ts = NOW - 10;
  const ev = applyFunding(s, [{ ticker: 'AAA', t: NOW - 5, rate: 0.01, mark: 10 }, { ticker: 'AAA', t: NOW + 100, rate: 0.002, mark: 10 }, { ticker: 'ZZZ', t: NOW + 100, rate: 0.5, mark: 10 }], ctx(2, NOW + 200), M);
  assert.equal(ev.length, 1); assert.equal(ev[0].category, 'FUNDING'); assert.equal(ev[0].inputs.prints, 1);
  assert.ok(Math.abs(s.sleeves['XA-H1'].positions.AAA.funding - qty * 10 * 0.002) < 1e-9, 'short receives a positive rate; the print before entry is ignored');
  assert.equal(s.last_funding_ts, NOW + 100);
  assert.equal(applyFunding(s, [{ ticker: 'AAA', t: NOW + 100, rate: 0.002, mark: 10 }], ctx(3, NOW + 300), M).length, 0, 'a print is never booked twice');
});

test('paper: XA-H6 basis rule uses a fresh reference price only', () => {
  const s = fresh(); const p = { enter_abs_premium: 0.0075, exit_abs_premium: 0.0025, max_hold_hours: 24, max_reference_age_seconds: 180 };
  const rich = mkt('RICH', { bid: '10.09', ask: '10.11' }); const stale = mkt('STALE', { bid: '10.09', ask: '10.11', reference_price: { price: '10.00', ts_ms: (NOW - 900) * 1000 } }); const fair = mkt('FAIR');
  const cheap = mkt('CHEAP', { bid: '9.89', ask: '9.91' });
  const o = decideBasis(s, [rich, stale, fair, cheap], NOW, p, 0.01);
  assert.deepEqual(o.map((x) => [x.ticker, x.target, x.code]), [['RICH', -1, 'ENTRY_BASIS_SHORT_PREMIUM'], ['CHEAP', 1, 'ENTRY_BASIS_LONG_DISCOUNT']]);
  executePaper(s, o, { RICH: book(10.09, 10.11), CHEAP: book(9.89, 9.91) }, { RICH: rich, CHEAP: cheap }, ctx(), CFG);
  const later = decideBasis(s, [mkt('RICH', { bid: '10.00', ask: '10.02', reference_price: { price: '10.00', ts_ms: (NOW + 600) * 1000 } }), cheap], NOW + 600, p, 0.01);
  assert.deepEqual(later.map((x) => [x.ticker, x.code]), [['RICH', 'EXIT_BASIS_CONVERGED']]);
  const timeout = decideBasis(s, [cheap], NOW + 25 * 3600, p, 0.01);
  assert.deepEqual(timeout.map((x) => x.code), ['EXIT_BASIS_TIME_STOP']);
});

test('reason ledger: every code has a category and a sentence', () => {
  for (const code of REASON_CODES) {
    assert.ok(CATEGORIES[categoryOf(code)], `${code} has a category`);
    const txt = reasonText(code, { prints_used: 3, mean_funding: 0.001, enter_abs_rate: 0.001, exit_abs_rate: 0.0005, z: 2.1, sigma: 0.01, hourly_return: -0.03, k_sigma: 2.5, obs: 40, leg_a: 'A', leg_b: 'B', z_enter: 2, z_exit: 0.5, z_stop: 4, max_hold_bars: 48, hold_bars: 4, premium: 0.01, enter_abs_premium: 0.0075, exit_abs_premium: 0.0025, max_hold_hours: 24, qty: 1, fillable: 0, max_slip: 0.01, notional: 100, price: 1, open: 40, limit: 40, day_pnl: -60, prints: 1, positions: 1, cash: 0.1, missing: 1, markets: 2, message: 'x', side: 'bid', count: '1', fill_count: 1, status: 409, code: 'market_inactive', why: 'SKIP_MARKET_CLOSED', rank: 1, markets_ranked: 20, legs_each_side: 3, funding_rate: 0.01, return_lookback: 0.02, min_abs_return: 0.01, bid: 1, ask: 2, max_spread: 0.01, halt_sources: [] });
    assert.ok(txt.length > 15 && txt !== code, `${code} has a sentence`);
  }
  assert.equal(reasonText('UNKNOWN_CODE', {}), 'UNKNOWN_CODE');
});

// ---------------------------------------------------------------------------
// Executor
// ---------------------------------------------------------------------------
const ed = crypto.generateKeyPairSync('ed25519');
const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k) => k.privateKey.export({ type: 'pkcs8', format: 'pem' });
const KEY_ID = crypto.randomUUID();
const envWith = (over = {}) => ({ KALSHI_DEMO_KEY_ID: KEY_ID, KALSHI_DEMO_PRIVATE_KEY: pem(ed), KALSHI_DEMO_KEY_ROTATED: '1', KALSHI_DEMO_EXECUTION: '1', ...over });

test('executor: mode is off / read / trade exactly as documented', () => {
  assert.deepEqual([executorMode({}, {}).mode, executorMode({}, {}).code], ['off', 'EXEC_BLOCKED_NO_CREDENTIALS']);
  assert.equal(executorMode({ KALSHI_DEMO_KEY_ID: KEY_ID }, { demo_execution: true }).mode, 'off');
  assert.deepEqual([executorMode(envWith({ KALSHI_DEMO_KEY_ROTATED: '' }), { demo_execution: true }).mode, executorMode(envWith({ KALSHI_DEMO_KEY_ROTATED: '0' }), {}).code], ['off', 'EXEC_BLOCKED_NOT_ROTATED']);
  assert.equal(executorMode(envWith({ KALSHI_DEMO_EXECUTION: '' }), { demo_execution: true }).mode, 'read');
  assert.equal(executorMode(envWith(), { demo_execution: false }).mode, 'read');
  assert.equal(executorMode(envWith(), {}).mode, 'read');
  assert.equal(executorMode(envWith(), { demo_execution: true }).mode, 'trade');
  const m = executorMode(envWith(), { demo_execution: true });
  assert.ok(!JSON.stringify(m).includes(KEY_ID) && !JSON.stringify(m).includes('PRIVATE'), 'mode object carries booleans only');
});

test('executor: signature is timestamp + METHOD + path (no query) for Ed25519 and RSA-PSS', () => {
  const path_ = '/trade-api/v2/margin/orders';
  const h = signHeaders({ keyId: KEY_ID, privateKeyPem: pem(ed), method: 'post', path: path_, timestampMs: 1797580000123 });
  assert.equal(h['KALSHI-ACCESS-KEY'], KEY_ID); assert.equal(h['KALSHI-ACCESS-TIMESTAMP'], '1797580000123');
  assert.ok(crypto.verify(null, Buffer.from(`1797580000123POST${path_}`), ed.publicKey, Buffer.from(h['KALSHI-ACCESS-SIGNATURE'], 'base64')));
  const r = signHeaders({ keyId: KEY_ID, privateKeyPem: pem(rsa), method: 'GET', path: '/trade-api/v2/margin/balance', timestampMs: 5 });
  assert.ok(crypto.verify('sha256', Buffer.from('5GET/trade-api/v2/margin/balance'), { key: rsa.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST }, Buffer.from(r['KALSHI-ACCESS-SIGNATURE'], 'base64')));
  assert.throws(() => signHeaders({ keyId: KEY_ID, privateKeyPem: pem(ed), method: 'GET', path: '/trade-api/v2/margin/orders?limit=5' }), /without its query/);
  assert.throws(() => signHeaders({ keyId: KEY_ID, privateKeyPem: pem(ed), method: 'GET', path: '/margin/orders' }), /API root/);
});

function mockFetch(handler) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url: String(url), method: init.method, headers: init.headers, body: init.body }); const r = handler(String(url), init) || { status: 200, json: {} }; return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => JSON.stringify(r.json) }; };
  f.calls = calls; return f;
}

test('executor: fail-closed — nothing is signed without credentials, rotation flag and switches', async () => {
  const f = mockFetch(() => ({ status: 200, json: { enabled: true } }));
  const off = createExecutor({ env: {}, control: { demo_execution: true }, fetchImpl: f });
  await assert.rejects(() => off.signed('GET', '/margin/balance'), /EXEC_BLOCKED_NO_CREDENTIALS/);
  assert.deepEqual(await off.account(), { available: false, code: 'EXEC_BLOCKED_NO_CREDENTIALS' });
  assert.equal((await off.placeOrder({ client_order_id: 'b1bf-x' })).sent, false);
  const notRotated = createExecutor({ env: envWith({ KALSHI_DEMO_KEY_ROTATED: '' }), control: { demo_execution: true }, fetchImpl: f });
  await assert.rejects(() => notRotated.signed('GET', '/margin/balance'), /EXEC_BLOCKED_NOT_ROTATED/);
  const read = createExecutor({ env: envWith({ KALSHI_DEMO_EXECUTION: '' }), control: { demo_execution: true }, fetchImpl: f });
  await assert.rejects(() => read.signed('POST', '/margin/orders', { body: { client_order_id: 'b1bf-x' } }), /EXEC_BLOCKED_SWITCH_OFF/);
  assert.equal((await read.placeOrder({ client_order_id: 'b1bf-x' })).sent, false);
  assert.equal(f.calls.length, 0, 'no request left the process');
  const ok = await read.signed('GET', '/margin/enabled');
  assert.equal(ok.ok, true); assert.equal(f.calls.length, 1);
  assert.equal(new URL(f.calls[0].url).host, 'external-api.demo.kalshi.co');
});

test('executor: allowlist — transfers, key management, foreign prefixes and production hosts are refused', async () => {
  const f = mockFetch(() => ({ status: 201, json: { order_id: 'o1', client_order_id: 'x', fill_count: '1.00', remaining_count: '0.00' } }));
  const ex = createExecutor({ env: envWith(), control: { demo_execution: true }, fetchImpl: f });
  for (const [m, p] of [['POST', '/portfolio/intra_exchange_instance_transfer'], ['POST', '/api_keys'], ['DELETE', '/margin/orders'], ['PUT', '/margin/cross/positions/KXBTCPERP1/exit_trigger'], ['GET', '/api_keys'], ['POST', '/portfolio/events/orders']]) {
    await assert.rejects(() => ex.signed(m, p, { body: { client_order_id: 'b1bf-x' } }), /not on the executor allowlist/);
  }
  await assert.rejects(() => ex.signed('POST', '/margin/orders', { body: { client_order_id: 'other-1' } }), /session prefix/);
  assert.equal(f.calls.length, 0);
  const prod = createExecutor({ env: envWith(), control: { demo_execution: true }, fetchImpl: f, base: 'https://external-api.kalshi.com/trade-api/v2' });
  await assert.rejects(() => prod.signed('GET', '/margin/balance'), /production host/);
  assert.equal(f.calls.length, 0);
  const order = buildOrder({ market: { ticker: 'KXBTCPERP1', tick_size: '0.0001', fractional_trading_enabled: true, minimum_quantity: '0.01' }, side: 'bid', qty: 5.5, limitPrice: 4.54321, tag: 'XA-H1-in' });
  const r = await ex.placeOrder(order);
  assert.equal(r.accepted, true); assert.equal(f.calls.length, 1);
  const sent = JSON.parse(f.calls[0].body);
  assert.match(sent.client_order_id, /^b1bf-XA-H1-in-[0-9a-f]{8}$/);
  assert.deepEqual([sent.ticker, sent.side, sent.count, sent.price, sent.time_in_force, sent.self_trade_prevention_type], ['KXBTCPERP1', 'bid', '5.50', '4.5432', 'immediate_or_cancel', 'taker_at_cross']);
  assert.equal(f.calls[0].url, 'https://external-api.demo.kalshi.co/trade-api/v2/margin/orders');
});

test('executor: order builder and mirror planner enforce the hard limits', () => {
  const m = { ticker: 'KXBTCPERP1', tick_size: '0.0001', fractional_trading_enabled: true, minimum_quantity: '0.01', price: '4.5' };
  assert.throws(() => buildOrder({ market: m, side: 'bid', qty: 20, limitPrice: 4.5, tag: 't' }), /exceeds 25/);
  assert.throws(() => buildOrder({ market: m, side: 'buy', qty: 1, limitPrice: 4.5, tag: 't' }), /bid or ask/);
  assert.throws(() => buildOrder({ market: { ...m, ticker: 'bad ticker' }, side: 'bid', qty: 1, limitPrice: 4.5 }), /bad ticker/);
  assert.throws(() => buildOrder({ market: { ...m, fractional_trading_enabled: false, minimum_quantity: '1.00' }, side: 'bid', qty: 0.4, limitPrice: 4.5 }), /minimum/);
  assert.equal(buildOrder({ market: m, side: 'ask', qty: 50, limitPrice: 4.5, reduceOnly: true, tag: 't' }).reduce_only, true, 'reduce-only exits are not capped by the entry notional');
  const books = { KXBTCPERP1: { asks: [[4.51, 100]], bids: [[4.49, 100]] } };
  const ev = Array.from({ length: 14 }, (_, i) => ({ category: 'ENTRY', side: 'long', ticker: 'KXBTCPERP1', hyp: 'XA-H1', trade_id: `t${i}` }));
  const plan = planMirrorOrders({ events: ev, marketsByTicker: { KXBTCPERP1: m }, books });
  assert.equal(plan.plan.length, EXEC_LIMITS.max_orders_per_cycle);
  assert.ok(plan.plan.every((p) => Number(p.order.count) * Number(p.order.price) <= EXEC_LIMITS.order_notional_usd * 1.02 && p.order.side === 'bid'));
  assert.ok(plan.skipped.every((s) => s.limit === 'max_orders_per_cycle'));
  const full = planMirrorOrders({ events: ev.slice(0, 3), marketsByTicker: { KXBTCPERP1: m }, books, accountPositions: [{ ticker: 'KXBTCPERP1', position: 108, entry_price: 4.5 }] });
  assert.equal(full.plan.length, 0); assert.ok(full.skipped.every((s) => s.limit === 'max_gross_usd'));
  const capped = planMirrorOrders({ events: ev.slice(0, 3), marketsByTicker: { KXBTCPERP1: m }, books, ordersToday: EXEC_LIMITS.max_orders_per_day });
  assert.equal(capped.plan.length, 0);
});

test('executor: account view is whitelisted and error text is redacted', async () => {
  const leaky = `error for key ${KEY_ID} ${pem(ed)}`;
  const f = mockFetch((url) => {
    if (url.includes('/margin/enabled')) return { status: 200, json: { enabled: true } };
    if (url.includes('/margin/balance')) return { status: 200, json: { settled_funds: '1000.0000', member_id: 'SECRET-MEMBER', subaccount_balances: [{ subaccount: 0, account_equity: '1000.00', position_value: '0', initial_margin: '0', maintenance_margin: '0', available_balance: '990.00', user_id: 'SECRET-USER' }] } };
    if (url.includes('/margin/positions')) return { status: 403, json: { error: { code: 'forbidden', message: leaky } } };
    return { status: 500, json: { message: leaky } };
  });
  const ex = createExecutor({ env: envWith({ KALSHI_DEMO_EXECUTION: '' }), control: {}, fetchImpl: f });
  const a = await ex.account();
  const s = JSON.stringify(a);
  assert.equal(a.margin_enabled, true); assert.equal(a.balance.settled_funds, 1000); assert.equal(a.balance.subaccounts[0].available_balance, 990);
  assert.ok(!s.includes(KEY_ID) && !s.includes('PRIVATE KEY') && !s.includes('SECRET-'), 'no identifier or key material in the published view');
  assert.ok(a.errors.some((e) => e.surface === 'positions' && e.status === 403));
  const raw = await ex.signed('GET', '/margin/risk');
  assert.ok(!JSON.stringify(raw).includes(KEY_ID) && !JSON.stringify(raw).includes('PRIVATE KEY'));
});

test('hygiene: no key material or key-ID-shaped text anywhere in this session\'s tracked files', () => {
  const root = new URL('..', import.meta.url).pathname;
  const dirs = ['scripts/session-b1bf3569', 'data/session-b1bf3569', 'docs/session-b1bf3569', '.github/workflows'];
  const bad = [];
  const pemRe = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{40,}?-----END/;
  const keyIdRe = /(?:key\s*id|KALSHI_KEY_ID|KALSHI-ACCESS-KEY)[^0-9a-f]{0,100}[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  const walk = (d) => { for (const n of readdirSync(d)) { const p = path.join(d, n); const st = statSync(p); if (st.isDirectory()) walk(p); else if (st.size < 3_000_000 && !/\.(gz|png|jpg)$/.test(n) && (d.includes('b1bf3569') || n.includes('b1bf3569'))) { const t = readFileSync(p, 'utf8'); if (pemRe.test(t) || t.split('\n').some((l) => keyIdRe.test(l))) bad.push(path.relative(root, p)); } } };
  for (const d of dirs) { try { walk(path.join(root, d)); } catch { /* directory may not exist yet */ } }
  assert.deepEqual(bad, []);
});

// ---------------------------------------------------------------------------
// Trigger guard
// ---------------------------------------------------------------------------
test('guard: a trigger runs a cycle only when it should', async () => {
  const { shouldRun } = await import('../scripts/session-b1bf3569/guard.mjs');
  const at = (iso) => Date.parse(iso);
  const status = { generated_at: '2026-12-18T08:44:06Z', last_decided_hour: '2026-12-18T08:00:00.000Z' };
  const c = { enabled: true, min_interval_seconds: 600 };
  assert.equal(shouldRun({ control: c, status, nowMs: at('2026-12-18T08:53:11Z'), event: 'workflow_run', ref: 'main' }).run, false, '9 minutes after the last cycle, same hour');
  assert.equal(shouldRun({ control: c, status, nowMs: at('2026-12-18T08:54:07Z'), event: 'schedule', ref: 'main' }).run, true, '10 minutes after');
  const soon = { generated_at: '2026-12-18T08:58:00Z', last_decided_hour: '2026-12-18T08:00:00.000Z' };
  assert.equal(shouldRun({ control: c, status: soon, nowMs: at('2026-12-18T09:00:40Z'), event: 'workflow_run', ref: 'main' }).run, false, 'the new hour is not yet 90 s old');
  const r = shouldRun({ control: c, status: soon, nowMs: at('2026-12-18T09:01:35Z'), event: 'workflow_run', ref: 'main' });
  assert.equal(r.run, true); assert.match(r.reason, /completed hour/);
  assert.equal(shouldRun({ control: c, status: { generated_at: '2026-12-18T09:02:00Z', last_decided_hour: '2026-12-18T09:00:00.000Z' }, nowMs: at('2026-12-18T09:05:00Z'), event: 'workflow_run', ref: 'main' }).run, false, 'hour already decided');
  assert.equal(shouldRun({ control: c, status, nowMs: at('2026-12-18T08:45:00Z'), event: 'push', ref: 'main' }).run, true);
  assert.equal(shouldRun({ control: c, status, nowMs: at('2026-12-18T08:45:00Z'), event: 'workflow_dispatch', ref: 'main' }).run, true);
  assert.equal(shouldRun({ control: { enabled: false }, status, nowMs: at('2026-12-18T12:00:00Z'), event: 'workflow_dispatch', ref: 'main' }).run, false, 'kill switch beats everything');
  assert.equal(shouldRun({ control: c, status: null, nowMs: at('2026-12-18T12:00:00Z'), event: 'schedule', ref: 'main' }).run, true, 'first run ever');
  assert.equal(shouldRun({ control: { ...c, continuous: true }, status, nowMs: at('2026-12-18T12:00:00Z'), event: 'schedule', ref: 'main' }).continuous, true);
  assert.equal(shouldRun({ control: { ...c, continuous: true }, status, nowMs: at('2026-12-18T12:00:00Z'), event: 'push', ref: 'some-branch' }).continuous, false, 'continuous mode only on main');
  assert.equal(shouldRun({ control: {}, status, nowMs: at('2026-12-18T12:00:00Z'), event: 'schedule', ref: 'main' }).continuous, false, 'continuous is off unless switched on');
});
