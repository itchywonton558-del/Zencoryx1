import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { TOPICS, CONFIG, SOURCES, API_BASE, ALT_BASE, classifyTopic, normalizeMarket, detectSwings, modelScore, newState, applySnapshot, evaluate, clusterBootstrap, makeReport, eventSource } from '../research/strategy-lab-82e871ee/engine.mjs';
import { fixtureRun, fixtureSnapshots } from '../research/strategy-lab-82e871ee/fixtures.mjs';
import { selectMarkets, createPublicClient, collectLive } from '../research/strategy-lab-82e871ee/collect.mjs';
import { demoBase, signHeaders, orderPayload, clientId, accountGate, submitBounded, reconcile } from '../research/strategy-lab-82e871ee/account.mjs';

const market = (overrides = {}) => ({ ticker: 'T-A', event_ticker: 'E-A', title: 'Bitcoin price', market_type: 'binary', status: 'active', last_price_dollars: '0.5000', yes_bid_dollars: '0.4900', yes_ask_dollars: '0.5100', no_bid_dollars: '0.4900', no_ask_dollars: '0.5100', volume_fp: '100.00', notional_value_dollars: '1.0000', ...overrides });
const book = (yes = '0.4900', no = '0.4900', size = '10.00') => ({ orderbook_fp: { yes_dollars: [[yes, size]], no_dollars: [[no, size]] } });
const obs = (raw, t, b = book()) => normalizeMarket(raw, 'crypto', t, b);
const testPrivateKey = crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

test('topic scope is exact and avoids generic politics and ticker false positives', () => {
  assert.deepEqual(TOPICS, ['gas', 'elections', 'culture', 'crypto', 'golf']);
  assert.equal(classifyTopic({ category: 'Politics', title: 'When will a diplomatic dispute end?' }), null);
  assert.equal(classifyTopic({ category: 'Politics', title: 'Who will win the governorship in Alaska?' }), 'elections');
  assert.equal(classifyTopic({ category: 'Entertainment', title: 'Oscar for Best Picture?' }), 'culture');
  assert.equal(classifyTopic({ title: 'Gas prices in the US?' }), 'gas');
  assert.equal(classifyTopic({ title: 'The Masters Champion', series_ticker: 'KXPGATOUR' }), 'golf');
  assert.equal(classifyTopic({ title: 'Ethiopia election', series_ticker: 'KXETHIOPIA' }), 'elections');
});

test('normalization uses bids-only book and does not infer missing notional or depth', () => {
  const m = obs(market({ volume_fp: null, notional_value_dollars: null }), 1);
  assert.equal(m.volumeNotional, null); assert.equal(m.yesAsk, 0.51); assert.equal(m.noAsk, 0.51); assert.equal(m.yesAskSize, 10); assert.equal(m.noAskSize, 10); assert.deepEqual(m.levels.yes, [{ price: 0.49, count: 10 }]); assert.equal(eventSource('E-A'), `${API_BASE}/events/E-A`);
  const empty = normalizeMarket(market({ yes_bid_dollars: '0', yes_ask_dollars: '1', no_bid_dollars: '0', no_ask_dollars: '1' }), 'crypto', 1, { orderbook_fp: { yes_dollars: [], no_dollars: [] } });
  assert.equal(empty.yesBid, null); assert.equal(empty.yesAsk, null); assert.equal(empty.yesBidSize, null); assert.equal(empty.spread, null);
});

test('swing threshold includes exactly ten cents and both directions without sentinel alerts', () => {
  const a = obs(market(), 1), b = obs(market({ last_price_dollars: '0.6000', yes_bid_dollars: '0.5900', yes_ask_dollars: '0.6100' }), 2, book('0.5900', '0.3900'));
  assert.deepEqual(detectSwings(a, b).map((x) => [x.basis, x.delta]), [['last_price', 0.1], ['quote_mid', 0.1]]);
  assert.equal(detectSwings(b, a)[0].direction, 'down');
  assert.equal(detectSwings(obs(market({ last_price_dollars: '0' }), 1), obs(market({ last_price_dollars: '0.10' }), 2)).filter((x) => x.basis === 'last_price').length, 0);
});

test('heuristic flag is explicit and never a measured ROI', () => {
  const score = modelScore({ to: 0.2, delta: -0.3 });
  assert.equal(score.side, 'yes'); assert.equal(score.candidate, true); assert.equal(score.edge, 0.105); assert.equal(score.roi, 0.525);
  assert.equal(modelScore({ to: 0.9, delta: -0.1 }).candidate, false);
});

test('fixture is deterministic, causal, paired, depth-gated and does not claim profitability', () => {
  const first = fixtureRun(), second = fixtureRun(); assert.deepEqual(first.report, second.report);
  assert.equal(first.state.closed.length, 10); assert.equal(first.state.alerts.length, 10); assert.equal(first.state.resolutions.length, 5);
  assert.equal(first.report.evaluation.decision, 'not_demonstrated'); assert.equal(first.report.mode, 'fixture');
  for (const t of first.state.closed) { assert.ok(t.entryAt > t.signalAt); assert.ok(t.exitAt > t.entryAt); assert.equal(t.mode, 'paper'); assert.equal(t.primary, true); assert.equal(t.sourceUrl, SOURCES.markets); }
  assert.equal(first.report.evaluation.paired.events, 5); assert.equal(first.report.evaluation.paired.trades, 5);
  assert.equal(first.report.evaluation.strategies.fade.events, 5); assert.equal(first.report.evaluation.strategies.follow.events, 5);
  assert.equal(first.report.evaluation.noTrade.net, 0); assert.equal(first.state.alerts.filter((a) => a.model.candidate).length, 2);
});

test('stale gaps cannot create a signal; pending entries expire and are never backfilled', () => {
  let s = newState(); s = applySnapshot(s, [obs(market(), 1)], 1).state;
  s = applySnapshot(s, [obs(market({ last_price_dollars: '0.7000' }), CONFIG.maxGap + 2)], CONFIG.maxGap + 2).state;
  assert.equal(s.alerts.length, 0); assert.equal(s.pending.length, 0);
  const snapshots = fixtureSnapshots(); let f = newState(); f = applySnapshot(f, snapshots[0].markets, snapshots[0].t).state; f = applySnapshot(f, snapshots[1].markets, snapshots[1].t).state;
  f = applySnapshot(f, snapshots[2].markets.map((m) => ({ ...m, observedAt: snapshots[1].t + CONFIG.maxGap + 1 })), snapshots[1].t + CONFIG.maxGap + 1).state;
  assert.equal(f.positions.fade.length, 0); assert.equal(f.pending.length, 0); assert.ok(f.skipped.some((x) => x.reason === 'entry_gap'));
});

test('entry and exit require actual displayed depth; settlement waits for finalized', () => {
  const snaps = fixtureSnapshots(); let s = newState(); s = applySnapshot(s, snaps[0].markets, snaps[0].t).state; s = applySnapshot(s, snaps[1].markets, snaps[1].t).state;
  s = applySnapshot(s, snaps[2].markets.map((m) => ({ ...m, book: false })), snaps[2].t).state;
  assert.equal(s.positions.fade.length, 0); assert.ok(s.skipped.some((x) => x.reason === 'entry_orderbook_unavailable'));
  let q = newState(); q = applySnapshot(q, [obs(market({ status: 'determined', result: 'yes' }), 1)], 1).state; assert.equal(q.resolutions.length, 0); assert.equal(q.tracked['T-A'].determination, 'yes');
  q = applySnapshot(q, [obs(market({ status: 'finalized', result: 'yes' }), 2)], 2).state; assert.equal(q.resolutions.length, 1); assert.equal(q.resolutions[0].result, 'yes');
});

test('cluster bootstrap is deterministic and cost sensitivity is explicitly hypothetical', () => {
  const groups = new Map([['A', 0.1], ['B', -0.05], ['C', 0.04]]); assert.deepEqual(clusterBootstrap(groups, 100), clusterBootstrap(groups, 100));
  const f = fixtureRun().report.evaluation; assert.deepEqual(f.strategies.fade.scenarios.map((s) => s.extraCostPerContract), [0, 0.01, 0.02, 0.05]);
  assert.ok(f.strategies.fade.scenarios.at(-1).net < f.strategies.fade.scenarios[0].net);
  assert.equal(f.gates.independentEvents.pass, false); assert.equal(f.gates.distinctDays.pass, false);
});

test('selection ranks event notional and never fabricates missing values', () => {
  const events = [{ event_ticker: 'E-H', title: 'Bitcoin', topic: 'crypto', markets: [market({ ticker: 'H', event_ticker: 'E-H', volume_fp: '200' })] }, { event_ticker: 'E-L', title: 'Bitcoin', topic: 'crypto', markets: [market({ ticker: 'L', event_ticker: 'E-L', volume_fp: '10' })] }, { event_ticker: 'E-X', title: 'Bitcoin', topic: 'crypto', markets: [market({ ticker: 'X', event_ticker: 'E-X', volume_fp: '999', notional_value_dollars: null })] }];
  const s = selectMarkets(events, { perTopic: 2, marketsPerEvent: 1 }); assert.deepEqual(s.selected.map((m) => m.ticker), ['H', 'L']); assert.equal(s.coverage.crypto.events, 3); assert.equal(s.coverage.gas.selected, 0);
});

test('public client falls back only between official demo hosts and records errors', async () => {
  const calls = []; const client = createPublicClient({ delay: async () => {}, fetcher: async (url) => { calls.push(url); if (url.startsWith(API_BASE)) return { ok: false, status: 500, headers: new Map() }; return { ok: true, status: 200, headers: new Map(), json: async () => ({ ok: true }) }; } });
  assert.deepEqual(await client.get('/markets'), { data: { ok: true }, host: ALT_BASE }); assert.ok(calls.some((u) => u.startsWith(ALT_BASE))); assert.equal(client.successful, 1);
});

test('demo-only host allowlist, Ed25519 signature and V2 NO complement are verified', () => {
  assert.equal(demoBase(API_BASE), API_BASE); assert.equal(demoBase(ALT_BASE), ALT_BASE); assert.throws(() => demoBase('https://external-api.kalshi.com/trade-api/v2'));
  const keys = crypto.generateKeyPairSync('ed25519'); const headers = signHeaders({ id: 'fixture-id', key: keys.privateKey }, 'GET', '/trade-api/v2/portfolio/orders?limit=5', 1700000000000);
  assert.equal(crypto.verify(null, Buffer.from('1700000000000GET/trade-api/v2/portfolio/orders'), keys.publicKey, Buffer.from(headers['KALSHI-ACCESS-SIGNATURE'], 'base64')), true);
  const p = { strategy: 'fade', mode: 'paper', contracts: 1, ticker: 'T-A', side: 'no', entryPrice: 0.4 };
  assert.equal(orderPayload(p, 'fixture').side, 'ask'); assert.equal(orderPayload(p, 'fixture').price, '0.6000'); assert.equal(orderPayload(p, 'fixture').time_in_force, 'immediate_or_cancel'); assert.equal(clientId('same'), clientId('same'));
});

test('account reads and orders fail closed without rotation confirmation and never call network', async () => {
  let calls = 0; const fetcher = async () => { calls++; throw new Error('must not call'); };
  assert.equal(accountGate({}, { reads: true, execute: true }).execute, false);
  assert.equal((await reconcile({ env: {}, fetcher })).status, 'exposed_key_rotation_unverified');
  assert.equal((await submitBounded({ position: null, state: newState(), env: {}, fetcher })).status, 'blocked'); assert.equal(calls, 0);
});

test('account reconciliation projects official fields, paginates safely and never exports identifiers', async () => {
  const keyMaterial = testPrivateKey;
  const calls = [];
  const payload = (path, query = '') => {
    if (path.startsWith('/portfolio/balance')) return { balance: 123456, portfolio_value: 234567, updated_ts: 1700000000123 };
    if (path.startsWith('/portfolio/positions')) return { cursor: '', market_positions: [{ ticker: 'T-A', position_fp: '2.00', total_traded_dollars: '1.0000', market_exposure_dollars: '1.0000', realized_pnl_dollars: '0.0200', fees_paid_dollars: '0.0030', last_updated_ts: '2026-12-18T00:00:00Z', netting_enabled: true, resting_orders_count: 7, user_id: 'private-user' }] };
    if (path.startsWith('/portfolio/orders')) return { cursor: query.includes('cursor=') ? '' : 'next', orders: [{ order_id: 'private-order', ticker: 'T-A', status: 'resting', fill_count_fp: '0.00', remaining_count_fp: '1.00', initial_count_fp: '1.00', yes_price_dollars: '0.5000', no_price_dollars: '0.5000', created_time: '2026-12-18T00:00:00Z', last_update_time: '2026-12-18T00:00:01Z', updated_time: 'wrong-field', user_id: 'private-user' }] };
    if (path.startsWith('/portfolio/fills')) return { cursor: '', fills: [{ fill_id: 'private-fill', market_ticker: 'T-A', count_fp: '1.00', yes_price_dollars: '0.5000', no_price_dollars: '0.5000', fee_cost: '0.0170', created_time: '2026-12-18T00:00:00Z', ts: 1700000000000, price: 'wrong-field' }] };
    return {};
  };
  const env = { KALSHI_LAB_KEY_ROTATED: '1', KALSHI_DEMO_KEY_ID: 'fixture-id', KALSHI_DEMO_PRIVATE_KEY: keyMaterial };
  const fetcher = async (url, options) => {
    calls.push(String(url));
    assert.equal(options.method, 'GET');
    const path = new URL(url).pathname.replace('/trade-api/v2', '');
    return { ok: true, status: 200, headers: new Map(), json: async () => payload(path, new URL(url).search) };
  };
  const result = await reconcile({ env, fetcher, delay: async () => {} });
  assert.equal(result.status, 'verified'); // both order pages were consumed; the separate capped test covers partial status
  assert.equal(calls.length, 5);
  assert.ok(calls.some((url) => url.includes('settlement_status=all')));
  assert.equal(result.balance, 1234.56); assert.equal(result.portfolioValue, 2345.67); assert.equal(result.updatedTs, 1700000000123);
  assert.equal(result.positions.rows[0].position_fp, '2.00'); assert.equal(result.positions.rows[0].total_traded_dollars, '1.0000');
  assert.equal(result.ordersSummary.rows[0].last_update_time, '2026-12-18T00:00:01Z'); assert.equal(result.ordersSummary.rows[0].updated_time, undefined);
  assert.equal(result.fills.rows[0].fee_cost, '0.0170'); assert.equal(result.fills.rows[0].count_fp, '1.00'); assert.equal(result.fills.rows[0].price, undefined);
  const serialized = JSON.stringify(result);
  for (const forbidden of ['private-user', 'private-order', 'private-fill', 'user_id', 'order_id', 'fill_id', keyMaterial]) assert.ok(!serialized.includes(forbidden), forbidden);
});

test('account reconciliation marks capped pagination partial and preserves no-data distinctions', async () => {
  const env = { KALSHI_LAB_KEY_ROTATED: '1', KALSHI_DEMO_KEY_ID: 'fixture-id', KALSHI_DEMO_PRIVATE_KEY: testPrivateKey };
  const fetcher = async (url) => {
    const path = new URL(url).pathname;
    let body;
    if (path.endsWith('/balance')) body = { balance_dollars: '0.0000', portfolio_value_dollars: '0.0000' };
    else if (path.endsWith('/positions')) body = { market_positions: [], cursor: '' };
    else if (path.endsWith('/orders')) body = { orders: [{ ticker: 'T-A', status: 'canceled', remaining_count_fp: '0.00', initial_count_fp: '1.00' }], cursor: 'more' };
    else body = { fills: [], cursor: '' };
    return { ok: true, status: 200, headers: new Map(), json: async () => body };
  };
  const result = await reconcile({ env, fetcher, maxPages: 1, delay: async () => {} });
  assert.equal(result.status, 'partial'); assert.equal(result.ordersSummary.complete, false); assert.equal(result.ordersSummary.pageCount, 1);
  assert.equal(result.balance, 0); assert.equal(result.portfolioValue, 0); assert.equal(result.fills.complete, true); assert.equal(result.fills.rows.length, 0);
  assert.equal(result.summary.returnedFills, 0); assert.equal(result.summary.returnedFeeCostSum, null); assert.equal(result.summary.scope, 'Returned rows only; not lifetime account P&L and not a strategy return.');
});

test('an unavailable public run preserves durable state and labels account activity unverified', async () => {
  const state = newState(); const client = { errors: [], get: async () => { throw new Error('offline'); } };
  const r = await collectLive({ state, client, pages: 0, now: 1234 });
  assert.equal(r.success, false); assert.equal(r.report.status, 'unavailable'); assert.equal(r.state.runCount, 0); assert.equal(r.state.updatedAt, null); assert.equal(r.report.generatedAt, 1234);
});

const lab = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../docs/session-82e871ee');
const app = fs.readFileSync(path.join(lab, 'app.js'), 'utf8');
async function page(name) {
  const html = fs.readFileSync(path.join(lab, name), 'utf8').replace(/<script src="app\.js"><\/script>/, '');
  const dom = new JSDOM(html, { url: `https://example.test/docs/session-82e871ee/${name}`, runScripts: 'dangerously', pretendToBeVisual: true });
  const { window } = dom, errors = [];
  window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_t, key) => key === 'canvas' ? { width: 900, height: 330 } : () => {}, set: () => true });
  window.fetch = async (url) => { const file = path.join(lab, String(url)); if (!fs.existsSync(file)) return { ok: false, status: 404 }; return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) }; };
  window.console.error = (...args) => errors.push(args.join(' ')); window.addEventListener('error', (e) => errors.push(e.message)); window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
  window.eval(app); await new Promise((r) => setTimeout(r, 35)); return { dom, window, errors };
}
async function fixture(window) { const select = window.document.getElementById('modeSelect'); if (select) { select.value = 'fixture'; select.dispatchEvent(new window.Event('change')); await new Promise((r) => setTimeout(r, 35)); } }

test('all lab pages render without runtime errors and static tables have official sources', async () => {
  const pages = fs.readdirSync(lab).filter((n) => n.endsWith('.html'));
  assert.equal(pages.length, 13);
  for (const name of pages) { const { dom, window, errors } = await page(name); assert.deepEqual(errors, [], name); assert.ok(!/Loading report…/.test(window.document.body.textContent), name); if (['flagged.html','verification.html','suggestions.html'].includes(name)) for (const r of window.document.querySelectorAll('tbody tr')) assert.ok(r.querySelector('a[href^="https://"]'), `${name} source row`); dom.window.close(); }
});

test('dashboard fixture renders grouped markets, unique dual chats, ladder, chart and resolutions', async () => {
  const { dom, window, errors } = await page('dashboard.html'); await fixture(window); const d = window.document;
  assert.match(d.getElementById('status').textContent, /SYNTHETIC FIXTURE/); assert.equal(d.querySelectorAll('#topicCards .topic-card').length, 5);
  assert.equal(d.querySelectorAll('#marketsBody tr').length, 10); assert.equal(d.querySelectorAll('#chatAll .msg').length, 5); assert.equal(d.querySelectorAll('#chatRoi .msg').length, 1);
  assert.equal(d.querySelectorAll('#orderbook .level').length, 2); assert.match(d.getElementById('chartCurrent').textContent, /Last observed YES/); assert.equal(d.querySelectorAll('#resolutionBody tr').length, 5);
  const select = d.getElementById('marketSelect'); select.value = 'FIX-CRYPTO-A'; select.dispatchEvent(new window.Event('change')); assert.match(d.getElementById('chartCurrent').textContent, /0\.3600/);
  d.querySelector('[data-window="60"]').click(); assert.equal(d.querySelector('[data-window="60"]').classList.contains('active'), true); assert.deepEqual(errors, []); dom.window.close();
});

test('topic and portfolio pages keep fixture categories and paper/account data separate', async () => {
  const gas = await page('gas.html'); await fixture(gas.window); assert.equal(gas.window.document.querySelectorAll('#marketsBody tr').length, 1); assert.equal(gas.window.document.querySelectorAll('#chatAll .msg').length, 1); assert.equal(gas.window.document.querySelectorAll('#resolutionBody tr').length, 1); gas.dom.window.close();
  const p = await page('portfolio.html'); await fixture(p.window); assert.equal(p.window.document.querySelectorAll('#tradeBody tr').length, 10); assert.equal(p.window.document.querySelectorAll('#strategyBody tr').length, 3); assert.match(p.window.document.getElementById('account').textContent, /Unverified/); assert.match(p.window.document.getElementById('accountPositions').textContent, /Unverified/); p.dom.window.close();
});
