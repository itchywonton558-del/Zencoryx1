#!/usr/bin/env node
/**
 * Offline verification for Kalshi Ed25519 signing paths and Create Order (V2) compliance.
 * Uses throwaway keys only — no real credentials, no network calls.
 * Run: node scripts/test-signers.mjs
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const a9Signing = require('../api/a9-signing.js');
const a9Order = require('../api/a9-order.js');

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`  ok - ${name}`);
}

const BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

await check('api/a9-signing.js: signPathFor prepends /trade-api/v2 and strips query string', () => {
  assert.equal(
    a9Signing.signPathFor(BASE, '/portfolio/balance'),
    '/trade-api/v2/portfolio/balance',
  );
  assert.equal(
    a9Signing.signPathFor(BASE + '/', '/portfolio/positions?limit=100&count_filter=position'),
    '/trade-api/v2/portfolio/positions',
  );
  assert.equal(
    a9Signing.signPathFor(BASE, '/portfolio/events/orders'),
    '/trade-api/v2/portfolio/events/orders',
  );
});

await check('api/a9-signing.js: signedHeaders produces valid Ed25519 signature over full path', () => {
  const prevKey = process.env.KALSHI_KEY_ID;
  const prevPem = process.env.KALSHI_PRIVATE_KEY_PEM;
  const prevBase = process.env.KALSHI_BASE_URL;
  try {
    process.env.KALSHI_KEY_ID = 'throwaway-test-id';
    process.env.KALSHI_PRIVATE_KEY_PEM = pem;
    process.env.KALSHI_BASE_URL = BASE;
    const h = a9Signing.signedHeaders('get', '/portfolio/orders?limit=5');
    assert.equal(h['KALSHI-ACCESS-KEY'], 'throwaway-test-id');
    const msg = Buffer.from(`${h['KALSHI-ACCESS-TIMESTAMP']}GET/trade-api/v2/portfolio/orders`, 'utf8');
    assert.equal(crypto.verify(null, msg, publicKey, Buffer.from(h['KALSHI-ACCESS-SIGNATURE'], 'base64')), true);
  } finally {
    if (prevKey === undefined) delete process.env.KALSHI_KEY_ID; else process.env.KALSHI_KEY_ID = prevKey;
    if (prevPem === undefined) delete process.env.KALSHI_PRIVATE_KEY_PEM; else process.env.KALSHI_PRIVATE_KEY_PEM = prevPem;
    if (prevBase === undefined) delete process.env.KALSHI_BASE_URL; else process.env.KALSHI_BASE_URL = prevBase;
  }
});

await check('server/kalshi-server.mjs, api/portfolio.js, tools/sync_portfolio.mjs sign full URL pathname', () => {
  for (const file of ['server/kalshi-server.mjs', 'api/portfolio.js', 'tools/sync_portfolio.mjs']) {
    const src = fs.readFileSync(file, 'utf8');
    assert.match(src, /new URL\([^)]+\)\.pathname/, `${file} must derive sign path via new URL(...).pathname`);
    assert.doesNotMatch(src, /sign\(ts \+ "GET" \+ p\b/, `${file} must not sign relative path without /trade-api/v2`);
  }
});

await check('api/a9-order.js fails closed without DESK_ACCESS_TOKEN and rejects legacy side="yes" with valid token', async () => {
  const prevAllow = process.env.KALSHI_ALLOW_DEMO_ORDERS;
  const prevKey = process.env.KALSHI_KEY_ID;
  const prevPem = process.env.KALSHI_PRIVATE_KEY_PEM;
  const prevToken = process.env.DESK_ACCESS_TOKEN;
  let statusCode = null;
  let payload = null;
  const res = {
    setHeader() {},
    status(c) { statusCode = c; return this; },
    json(j) { payload = j; return this; },
    end() {},
    send() {},
  };
  try {
    process.env.KALSHI_ALLOW_DEMO_ORDERS = '1';
    process.env.KALSHI_KEY_ID = 'throwaway-test-id';
    process.env.KALSHI_PRIVATE_KEY_PEM = pem;
    delete process.env.DESK_ACCESS_TOKEN;
    await a9Order({ method: 'POST', headers: {}, body: { ticker: 'KXTEST-1', side: 'yes', count: 1, price: 0.5 } }, res);
    assert.equal(statusCode, 403);
    assert.equal(payload.error, 'private_routes_locked');

    process.env.DESK_ACCESS_TOKEN = 'throwaway-desk-token-test';
    statusCode = null;
    payload = null;
    await a9Order({ method: 'POST', headers: { 'x-desk-token': 'throwaway-desk-token-test' }, body: { ticker: 'KXTEST-1', side: 'yes', count: 1, price: 0.5 } }, res);
    assert.equal(statusCode, 400);
    assert.match(payload.error, /bid\|ask/);
  } finally {
    if (prevAllow === undefined) delete process.env.KALSHI_ALLOW_DEMO_ORDERS; else process.env.KALSHI_ALLOW_DEMO_ORDERS = prevAllow;
    if (prevKey === undefined) delete process.env.KALSHI_KEY_ID; else process.env.KALSHI_KEY_ID = prevKey;
    if (prevPem === undefined) delete process.env.KALSHI_PRIVATE_KEY_PEM; else process.env.KALSHI_PRIVATE_KEY_PEM = prevPem;
    if (prevToken === undefined) delete process.env.DESK_ACCESS_TOKEN; else process.env.DESK_ACCESS_TOKEN = prevToken;
  }
});

await check('server/kalshi_client.py uses V2 /portfolio/events/orders and builds valid V2 payload', () => {
  const src = fs.readFileSync('server/kalshi_client.py', 'utf8');
  assert.doesNotMatch(src, /call\("POST",\s*"\/portfolio\/orders"/);
  assert.match(src, /call\("POST",\s*"\/portfolio\/events\/orders"/);
  const out = execFileSync('python3', ['-c', `
import json, sys
sys.path.insert(0, 'server')
import kalshi_client
p = kalshi_client.build_v2_order('KXTEST-1', 'bid', 2, 0.42)
print(json.dumps(p))
try:
    kalshi_client.build_v2_order('KXTEST-1', 'yes', 2, 0.42)
    raise SystemExit('expected ValueError for side=yes')
except ValueError:
    pass
`], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.side, 'bid');
  assert.equal(parsed.count, '2.00');
  assert.equal(parsed.price, '0.4200');
  assert.equal(parsed.time_in_force, 'good_till_canceled');
  assert.equal(parsed.self_trade_prevention_type, 'taker_at_cross');
  assert.ok(parsed.client_order_id);
});

console.log(`\ntest-signers: ${passed} checks passed`);
