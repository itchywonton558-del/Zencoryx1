import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { boot, buildViewModel, money, privacyViolation, renderPage } from '../docs/session-90276244/app.mjs';
import { runProbes } from '../scripts/session-90276244/probe-public.mjs';

const NOW = Date.parse('2026-12-15T19:10:00Z');
const html = fs.readFileSync(new URL('../docs/session-90276244/index.html', import.meta.url), 'utf8');
const snapshot = () => ({
  meta: { demo: true, generated_at: '2026-12-15T19:09:55Z' },
  control: { execute_enabled: true, kill_switch: false, registered_at: '2026-12-15T18:38:36Z' },
  job: { last_success_at: '2026-12-15T19:09:55Z', last_duration_ms: 5400 },
  scan: { value: { universe: 653 }, updated_at: '2026-12-15T19:09:55Z' },
  account: { connected: true, captured_at: '2026-12-15T19:09:01Z', balance_dollars: '2567.3326', portfolio_value_dollars: '2.15', positions: [{ ticker: 'KXBTCY-27JAN0100-B37500', position_fp: '5.00', market_exposure_dollars: '0.80', fees_paid_dollars: '0', realized_pnl_dollars: '0' }] },
  pilot: { attempts: 1, reserved_cost: 0.26, orders: [{ ref: 'Z902-0001', ticker: 'KXAAAGASW-26DEC21-3.3200', event_ticker: 'KXAAAGASW-26DEC21', topic: 'gas', side: 'yes', side_price: 0.24, status: 'executed', fill_count: 1, gross_cost: 0.24, fee_cost: 0.0128, observed_cash_delta: -0.2528, cash_reconciliation_diff: 0, created_at: '2026-12-15T19:05:00Z', source_urls: ['https://external-api.demo.kalshi.co/trade-api/v2/markets/KXAAAGASW-26DEC21-3.3200', 'javascript:alert(1)', 'https://evil.example/phish'] }] },
  paper_summary: [{ arm: 'h1a_filtered_fade', opened: 1, settled: 0, independent_events: 1, wins: 0, net_pnl: null, mean_pnl: null, roi: null }],
  paper_trades: [{ arm: 'h1a_filtered_fade', ticker: 'KXAAAGASW-26DEC21-3.3200', event_ticker: 'KXAAAGASW-26DEC21', topic: 'gas', side: 'yes', entry_price: 0.24, entry_fee: 0.02, net_edge: 0.109, status: 'open', bar_end_at: '2026-12-15T19:00:00Z', source_urls: [] }],
  signals: [
    { signal_key: 'gas:1', ticker: 'KXAAAGASW-26DEC21-3.3200', topic: 'gas', delta: -0.34, from_price: 0.59, to_price: 0.25, status: 'eligible', model: { netEdge: 0.109 }, bar_end_at: '2026-12-15T19:00:00Z', source_urls: [] },
    { signal_key: 'crypto:1', ticker: 'KXBTCD-26DEC1517-T45000', topic: 'crypto', delta: 0.19, from_price: 0.3, to_price: 0.49, status: 'observed', rejection: { code: 'signal_h1a_gate_failed' }, model: {}, bar_end_at: '2026-12-15T19:00:00Z', source_urls: [] },
  ],
});
const health = { execution_enabled: true };
const dom = () => new JSDOM(html, { url: 'https://itchywonton558-del.github.io/Zencoryx1/docs/session-90276244/', runScripts: 'outside-only' });

test('operator page renders separate actual, paper, signal and account ledgers without NaN or unsafe links', () => {
  const d = dom(), doc = d.window.document;
  renderPage(doc, buildViewModel(snapshot(), health, NOW));
  assert.equal(doc.getElementById('kpiCash').textContent, '$2,567.3326');
  assert.equal(doc.getElementById('kpiUniverse').textContent, '653');
  assert.match(doc.getElementById('pilotRows').textContent, /Z902-0001/);
  assert.match(doc.getElementById('pilotRows').textContent, /\$0\.012800/);
  assert.match(doc.getElementById('gateTitle').textContent, /insufficient sample/i);
  assert.equal(doc.querySelectorAll('#pilotRows a').length, 1, 'non-Kalshi and javascript URLs are dropped');
  assert.equal(doc.querySelector('#pilotRows a').hostname, 'external-api.demo.kalshi.co');
  assert.ok(!/NaN|undefined|null/.test(doc.body.textContent));
  assert.match(doc.getElementById('positionRows').textContent, /KXBTCY/);
  assert.ok(!html.match(/<script(?![^>]*src=)|\son\w+=/i), 'CSP-compatible external script and no inline handlers');
  d.window.close();
});

test('topic and ticker filters isolate evidence rows and gate requires both minima', () => {
  const all = snapshot();
  const cryptoOnly = buildViewModel(all, health, NOW, { topic: 'crypto', query: '' });
  assert.equal(cryptoOnly.signals.length, 1); assert.equal(cryptoOnly.signals[0].topic, 'crypto'); assert.equal(cryptoOnly.papers.length, 0);
  const none = buildViewModel(all, health, NOW, { topic: 'all', query: 'NO_SUCH_TICKER' });
  assert.equal(none.orders.length, 0); assert.equal(none.signals.length, 0);
  const mature = snapshot(); mature.control.registered_at = '2026-11-30T00:00:00Z';
  mature.paper_trades = Array.from({ length: 200 }, (_, i) => ({ arm: 'h1a_filtered_fade', status: 'settled', event_ticker: `EVENT-${i}`, topic: 'gas' }));
  assert.equal(buildViewModel(mature, health, NOW).gate.ready, true);
  mature.paper_trades.pop(); assert.equal(buildViewModel(mature, health, NOW).gate.ready, false);
});

test('privacy schema rejects raw identifiers anywhere before DOM rendering', () => {
  const poisoned = snapshot(); poisoned.pilot.orders[0].client_order_id = 'RAW-CLIENT-ID';
  assert.equal(privacyViolation(poisoned), '$.pilot.orders[0].client_order_id');
  assert.throws(() => buildViewModel(poisoned, health, NOW), /Privacy schema rejected/);
  const d = dom(); assert.match(d.window.document.getElementById('kpiCash').textContent, /—/); d.window.close();
});

test('unavailable account and unsettled controls stay blank rather than becoming zero profit', () => {
  const s = snapshot(); s.account = { connected: false }; s.pilot = { attempts: 0, reserved_cost: 0, orders: [] };
  const d = dom(), doc = d.window.document; renderPage(doc, buildViewModel(s, { execution_enabled: false }, NOW));
  assert.equal(doc.getElementById('kpiCash').textContent, '—');
  assert.match(doc.getElementById('positionRows').textContent, /unavailable/i);
  assert.equal(doc.querySelector('.arm-pnl').textContent, '—');
  assert.match(doc.getElementById('pilotRows').textContent, /No Z902 order/);
  assert.equal(money(null), '—'); d.window.close();
});

test('interactive boot refreshes, filters, pauses and flags network failure', async () => {
  const originalFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async (url) => { calls++; return new Response(JSON.stringify(String(url).endsWith('/health') ? health : snapshot()), { status: 200 }); };
  const d = dom(), doc = d.window.document; let controller;
  try {
    controller = boot(doc);
    await controller.ready;
    assert.match(doc.getElementById('connectionChip').textContent, /Pilot live/);
    doc.querySelector('[data-topic="crypto"]').dispatchEvent(new d.window.Event('click', { bubbles: true }));
    assert.equal(doc.querySelectorAll('#pilotRows tr').length, 1);
    assert.match(doc.getElementById('pilotRows').textContent, /No Z902 order/);
    assert.match(doc.getElementById('signalRows').textContent, /KXBTCD/);
    doc.getElementById('autoButton').dispatchEvent(new d.window.Event('click', { bubbles: true }));
    assert.equal(doc.getElementById('autoButton').getAttribute('aria-pressed'), 'false');
    await controller.refresh();
    assert.ok(calls >= 4);
    globalThis.fetch = async () => { throw new Error('offline'); };
    await controller.refresh();
    assert.match(doc.getElementById('dataNotice').className, /bad/);
    assert.match(doc.getElementById('dataNotice').textContent, /last good snapshot/i);
  } finally { controller?.stop(); globalThis.fetch = originalFetch; d.window.close(); }
});

test('root landing exposes canonical terminal, forward test, account and archive without losing live widgets', () => {
  const root = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const href of ['docs/terminal/index.html', 'docs/session-90276244/index.html', 'docs/kalshi-live/demo-account.html', 'docs/research/index.html']) assert.ok(root.includes(href), href);
  for (const id of ['statusLine', 'kpis', 'topicGrid', 'alertRows']) assert.match(root, new RegExp(`id="${id}"`));
  assert.match(root, /Earlier prototype views/);
});


test('release evidence and SQL self-test are machine-readable and privacy-safe', () => {
  const evidence = JSON.parse(fs.readFileSync(new URL('../data/session-90276244/verification.json', import.meta.url)));
  const sql = JSON.parse(fs.readFileSync(new URL('../data/session-90276244/sql-selftest.json', import.meta.url)));
  assert.equal(privacyViolation(evidence), null); assert.equal(privacyViolation(sql), null);
  assert.match(evidence.preregistration.stage1_merge_commit, /^[0-9a-f]{40}$/);
  assert.equal(sql.assertions.length, 6); assert.ok(sql.assertions.every((r) => r.pass));
  assert.equal(evidence.connected_evidence.linear.forward_gate.identifier, 'X24-35');
  assert.ok(html.includes('../../data/session-90276244/verification.json'));
});


test('public probe tolerates the Pages publish window and still returns a sanitized artifact', async () => {
  let pagesCalls = 0;
  const fetcher = async (input) => {
    const url = String(input);
    if (url.includes('github.io')) { pagesCalls++; return pagesCalls < 3 ? new Response('not yet', { status: 404 }) : new Response('<title>Z902 forward experiment</title><script src="app.mjs"></script>', { status: 200, headers: { 'Content-Type': 'text/html' } }); }
    if (url.endsWith('/health')) return Response.json({ demo_only: true, public_order_endpoint: false, preregistration_sha256: '586b343547e38555ae374112dc8344019acfa1280f6be3ab6c061b27b86bc572' });
    if (url.endsWith('/demo-autopilot/snapshot')) return Response.json({ meta: { demo: true }, paper_summary: [], pilot: { orders: [] } });
    if (url.includes('/kalshi/portfolio') || url.includes('/desk-api/selftest')) return Response.json({ error: url.includes('desk-api') ? { code: 'private_routes_locked' } : 'private_routes_locked' }, { status: 403 });
    if (url.includes('/desk-api/snapshot')) return Response.json({ meta: { account_gated: false }, account: { connected: false }, demo_orders: [] });
    return Response.json({ environment: 'demo', balance: { cashDollars: 2567.3326 }, positions: [] });
  };
  const output = await runProbes({ fetcher, requirePages: true, pageAttempts: 4, pause: async () => {}, cacheBust: 'test' });
  assert.equal(output.all_ok, true); assert.equal(pagesCalls, 3);
  assert.equal(output.checks.find((r) => r.name === 'github_pages_operator').attempts, 3);
  assert.equal(privacyViolation(output), null);
});

test('public probe fails closed on a nested raw ID without printing the body', async () => {
  const fetcher = async (input) => String(input).endsWith('/health') ? Response.json({ demo_only: true, public_order_endpoint: false, preregistration_sha256: '586b343547e38555ae374112dc8344019acfa1280f6be3ab6c061b27b86bc572' }) :
    String(input).endsWith('/demo-autopilot/snapshot') ? Response.json({ meta: { demo: true }, paper_summary: [], pilot: { orders: [{ order_id: 'RAW_SECRET_ID' }] } }) : Response.json({} , { status: 500 });
  const output = await runProbes({ fetcher, pause: async () => {} });
  assert.equal(output.all_ok, false);
  assert.equal(output.checks.find((r) => r.name === 'autopilot_public_snapshot').error, 'privacy_schema_rejected');
  assert.ok(!JSON.stringify(output).includes('RAW_SECRET_ID'));
});
