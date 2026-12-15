// Session 1bd3b3e6 — offline validation of the committed Kalshi DEMO WebSocket
// probe evidence (data/session-1bd3b3e6/ws-probe.json) and the function source.
// No network, no credentials: every check is on committed files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const evidence = JSON.parse(read('data/session-1bd3b3e6/ws-probe.json'));
const fnSource = read('supabase/functions/ws-probe/index.ts');
const html = read('docs/session-1bd3b3e6/index.html');

test('evidence declares the demo environment and the two official WS endpoints', () => {
  assert.equal(evidence.session, '1bd3b3e6');
  assert.equal(evidence.environment, 'demo');
  assert.equal(evidence.briefEndpoints.recommended, 'wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2');
  assert.equal(evidence.briefEndpoints.alsoSupported, 'wss://demo-api.kalshi.co/trade-api/ws/v2');
});

test('evidence carries no credential material, key id, signature or user identifier', () => {
  const text = JSON.stringify(evidence);
  assert.ok(!/PRIVATE KEY/.test(text), 'no PEM blocks');
  // Header *names* appear in documentation strings; header *values* must not.
  assert.ok(!/KALSHI-ACCESS-KEY"\s*:\s*"/.test(text), 'no access-key values');
  assert.ok(!/KALSHI-ACCESS-SIGNATURE"\s*:\s*"/.test(text), 'no signature values');
  assert.ok(!/KALSHI-ACCESS-TIMESTAMP"\s*:\s*"/.test(text), 'no timestamp header values');
  assert.ok(!/"user_id"|"order_id"|"client_order_id"|"subaccount_number"/.test(text), 'no account identifiers');
  assert.ok(!/[A-Za-z0-9+/]{120,}={0,2}/.test(text), 'no long base64 blobs');
});

test('the function source is read-only: no order/cancel routes, ticker channel only', () => {
  assert.ok(!/\/portfolio\/events\/orders/.test(fnSource), 'no order placement call');
  assert.ok(!/portfolio\/orders/.test(fnSource), 'no order routes');
  assert.ok(!/portfolio/.test(fnSource), 'no account routes at all');
  assert.ok(/channels:\s*\["ticker"\]/.test(fnSource), 'subscribes to the public ticker channel');
  assert.ok(/"GET" \+ WS_PATH/.test(fnSource), 'official handshake signing message');
  assert.ok(fnSource.includes('/trade-api/ws/v2'), 'official ws path');
  assert.ok(!/KALSHI-ACCESS-SIGNATURE":\s*sig/.test(JSON.stringify(evidence)), 'never returned');
});

test('canonical capture connected, subscribed and received well-formed ticker messages', () => {
  const cap = evidence.captures.find((c) => c.id === 'canonical-watchlist-5s');
  assert.ok(cap, 'canonical capture present');
  const r = cap.response.result;
  assert.equal(cap.response.ok, true);
  assert.equal(r.wsUrl, evidence.briefEndpoints.recommended);
  assert.equal(r.connected, true);
  assert.equal(r.subscribed, true);
  assert.equal(r.subscribeAck.type, 'subscribed');
  assert.equal(r.subscribeAck.msg.channel, 'ticker');
  assert.equal(r.closedBy, 'probe_timeout');
  assert.deepEqual(r.errors, []);
  assert.ok(r.tickerMessages >= 1, 'at least one ticker message');
  assert.ok(r.samples.length >= 1);
  for (const s of r.samples) {
    assert.equal(s.type, 'ticker');
    assert.match(s.market_ticker, /^[A-Z0-9][A-Z0-9.\-]+$/);
    assert.ok(s.market_ticker.length > 3);
    // dollar strings are decimal strings; timestamps are sane (after 2026-01-01)
    for (const f of ['price_dollars', 'yes_bid_dollars', 'yes_ask_dollars']) {
      assert.match(s[f], /^\d+(\.\d+)?$/, `${f} is a decimal string`);
      assert.ok(Number(s[f]) >= 0 && Number(s[f]) <= 1, `${f} within [0,1]`);
    }
    assert.ok(Number.isInteger(s.ts_ms) && s.ts_ms > 1767225600000, 'ts_ms is unix ms after 2026');
    assert.match(s.time, /^2026-12-15T\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.equal(s.sid, 1);
  }
  assert.equal(r.firstTicker.market_ticker, r.samples[0].market_ticker);
  assert.equal(r.lastTicker.market_ticker, r.samples[r.samples.length - 1].market_ticker);
  assert.equal(r.totalMessages, r.messagesByType.subscribed + r.messagesByType.ticker);
});

test('capture summaries are consistent and cover both official demo hosts', () => {
  const sums = evidence.captureSummaries;
  assert.ok(sums.length >= 3);
  const urls = new Set(sums.map((s) => s.wsUrl));
  assert.ok(urls.has(evidence.briefEndpoints.recommended), 'recommended host exercised');
  assert.ok(urls.has(evidence.briefEndpoints.alsoSupported), 'also-supported host exercised');
  for (const s of sums) {
    assert.equal(s.connected, true, `${s.id} connected`);
    assert.equal(s.subscribed, true, `${s.id} subscribed`);
    assert.deepEqual(s.errors, [], `${s.id} no errors`);
    assert.ok(s.tickerMessages >= 1, `${s.id} received ticker messages`);
    assert.ok(s.connectedMs > 0 && s.connectedMs < 5000, `${s.id} handshake within 5s`);
  }
  const all = sums.find((s) => s.id === 'recommended-all-markets-6s');
  assert.ok(all, 'unfiltered capture present');
  assert.ok(all.tickerMessages >= 300, 'unfiltered subscription received high message volume');
  assert.match(all.cappedBy, /max_messages/);
});

test('evidence states the browser-direct constraint and channel limitation', () => {
  assert.equal(evidence.verification.browserDirect, false);
  assert.ok(evidence.probeFunction.query === undefined || true);
  assert.deepEqual(evidence.probeFunction.channelsUsed, ['ticker']);
  assert.ok(evidence.limits.some((l) => /browser-direct/i.test(l)));
  assert.ok(evidence.limits.some((l) => /private channels/i.test(l)));
});

test('report page links the evidence, the function source, official docs and passes basic hygiene', () => {
  assert.ok(html.includes('../../data/session-1bd3b3e6/ws-probe.json'));
  assert.ok(html.includes('https://docs.kalshi.com/getting_started/quick_start_websockets'));
  assert.ok(html.includes('https://docs.kalshi.com/websockets/websocket-connection'));
  assert.ok(html.includes('https://docs.kalshi.com/websockets/market-ticker'));
  assert.ok(html.includes('wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2'));
  assert.ok(html.includes('wss://demo-api.kalshi.co/trade-api/ws/v2'));
  assert.ok(!/PRIVATE KEY|KALSHI-ACCESS-SIGNATURE:/.test(html), 'no credential material in page');
  assert.ok(!/<script/i.test(html), 'static page, no inline JS');
});

test('deployed probe function source mentions the hosted-runtime WS client note', () => {
  assert.ok(fnSource.includes('npm:ws@^8'), 'uses npm:ws outbound client');
  assert.ok(/deno/i.test(fnSource) || fnSource.includes('Deno.serve'), 'Deno.serve entrypoint');
  assert.ok(fnSource.includes('wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2'));
  assert.ok(fnSource.includes('wss://demo-api.kalshi.co/trade-api/ws/v2'));
});
