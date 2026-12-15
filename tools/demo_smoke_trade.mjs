#!/usr/bin/env node
/**
 * Kalshi Demo Authenticated Account Check & Optional 1-Contract V2 Order Smoke Tool.
 *
 * SAFETY BY DEFAULT:
 *   - Reads credentials ONLY from environment variables:
 *       KALSHI_DEMO_KEY_ID
 *       KALSHI_DEMO_PRIVATE_KEY  (Ed25519 PEM, never logged or written to disk)
 *       ALLOW_DEMO_TRADES        (must be 'true' to send a real demo order)
 *   - Defaults to READ-ONLY balance + positions + fills inspection (--dry-run).
 *   - Never touches production Kalshi hosts; pinned to external-api.demo.kalshi.co.
 *   - Uses Create Order V2 (POST /trade-api/v2/portfolio/events/orders) with
 *     single-book side ('bid'|'ask') and fixed-point dollar prices per official docs:
 *       https://docs.kalshi.com/api-reference/orders/create-order-v2
 *       https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 *
 * Usage:
 *   node tools/demo_smoke_trade.mjs                     # dry-run balance/positions/fills check
 *   ALLOW_DEMO_TRADES=true node tools/demo_smoke_trade.mjs --execute --ticker <TICKER> --side bid --price 0.10 --count 1
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEMO_HOST = 'https://external-api.demo.kalshi.co';
const API_PREFIX = '/trade-api/v2';

function signHeaders(keyId, privateKeyPem, method, pathWithoutQuery) {
  const ts = String(Date.now());
  const fullPath = pathWithoutQuery.startsWith(API_PREFIX)
    ? pathWithoutQuery
    : `${API_PREFIX}${pathWithoutQuery.startsWith('/') ? '' : '/'}${pathWithoutQuery}`;
  const cleanPath = fullPath.split('?')[0];
  const msg = `${ts}${method.toUpperCase()}${cleanPath}`;
  const normalizedPem = privateKeyPem.includes('\\n') ? privateKeyPem.replace(/\\n/g, '\n') : privateKeyPem;
  const key = crypto.createPrivateKey(normalizedPem);
  const sig = key.asymmetricKeyType === 'ed25519'
    ? crypto.sign(null, Buffer.from(msg), key)
    : crypto.sign('sha256', Buffer.from(msg), { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST });
  return {
    'KALSHI-ACCESS-KEY': keyId,
    'KALSHI-ACCESS-TIMESTAMP': ts,
    'KALSHI-ACCESS-SIGNATURE': sig.toString('base64'),
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  };
}

export function buildV2OrderPayload({ ticker, side, priceDollars, count = 1, clientOrderId = null }) {
  const cleanTicker = String(ticker || '').trim();
  if (!cleanTicker) throw new Error('ticker is required');
  const cleanSide = String(side || '').toLowerCase();
  if (cleanSide !== 'bid' && cleanSide !== 'ask') throw new Error("V2 side must be 'bid' or 'ask'");
  const p = Number(priceDollars);
  if (!Number.isFinite(p) || p < 0.01 || p > 0.99) throw new Error('price must be between 0.01 and 0.99');
  const c = Number(count);
  if (!Number.isInteger(c) || c < 1 || c > 10) throw new Error('smoke test count must be an integer 1..10');
  if (p * c > 5.0) throw new Error('smoke test notional cap exceeded ($5.00 max)');
  const id = String(clientOrderId || `zencoryx-smoke-${crypto.randomUUID()}`);
  // Official Create Order (V2): client_order_id is optional, up to 64 characters
  // from letters, digits and _ - : + = /
  // https://docs.kalshi.com/api-reference/orders/create-order-v2#body-client-order-id
  if (id.length > 64 || !/^[A-Za-z0-9_:+=\/-]+$/.test(id)) {
    throw new Error('client_order_id must be at most 64 characters from letters, digits and _ - : + = /');
  }
  // Official Create Order (V2) request-body field names are `count` and `price`
  // (fixed-point strings, e.g. "10.00" and "0.5600"), NOT `count_fp`/`price_dollars`
  // (those suffixes appear in responses only). `self_trade_prevention_type` is a
  // required body field. Request body reference:
  // https://docs.kalshi.com/api-reference/orders/create-order-v2#body-count
  // https://docs.kalshi.com/api-reference/orders/create-order-v2#body-self-trade-prevention-type
  return {
    ticker: cleanTicker,
    side: cleanSide,
    count: c.toFixed(2),
    price: p.toFixed(4),
    time_in_force: 'good_till_canceled',
    self_trade_prevention_type: 'taker_at_cross',
    client_order_id: id,
  };
}

async function signedRequest(keyId, privateKeyPem, method, apiPath, body = null) {
  const headers = signHeaders(keyId, privateKeyPem, method, apiPath);
  const url = `${DEMO_HOST}${API_PREFIX}${apiPath}`;
  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* keep null */ }
  return { ok: res.ok, status: res.status, json, text: text.slice(0, 400) };
}

async function main() {
  const args = process.argv.slice(2);
  const hasFlag = (f) => args.includes(f);
  const flag = (name, def = '') => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] ? args[i + 1] : def;
  };
  const execute = hasFlag('--execute');
  const keyId = (process.env.KALSHI_DEMO_KEY_ID || process.env.KALSHI_KEY_ID || '').trim();
  const privKey = (process.env.KALSHI_DEMO_PRIVATE_KEY || process.env.KALSHI_PRIVATE_KEY || process.env.KALSHI_PRIVATE_KEY_PEM || '').trim();

  if (!keyId || !privKey) {
    console.log(JSON.stringify({
      ok: false,
      mode: execute ? 'execute' : 'dry-run',
      reason: 'Missing KALSHI_DEMO_KEY_ID / KALSHI_DEMO_PRIVATE_KEY in environment (never hardcode or commit keys).',
      demoHost: DEMO_HOST,
      samplePayload: flag('ticker')
        ? buildV2OrderPayload({ ticker: flag('ticker'), side: flag('side', 'bid'), priceDollars: flag('price', '0.10'), count: Number(flag('count', '1')) })
        : null,
    }, null, 2));
    process.exit(execute ? 2 : 0);
  }

  const balance = await signedRequest(keyId, privKey, 'GET', '/portfolio/balance');
  const positions = await signedRequest(keyId, privKey, 'GET', '/portfolio/positions?limit=25');
  const fills = await signedRequest(keyId, privKey, 'GET', '/portfolio/fills?limit=25');

  const report = {
    checkedIso: new Date().toISOString(),
    demoHost: DEMO_HOST,
    balanceStatus: balance.status,
    balance: balance.ok ? balance.json : null,
    positionsStatus: positions.status,
    positionCount: positions.ok ? (positions.json?.market_positions?.length ?? positions.json?.positions?.length ?? 0) : null,
    fillsStatus: fills.status,
    fillCount: fills.ok ? (fills.json?.fills?.length ?? 0) : null,
    orderSubmitted: false,
  };

  if (execute) {
    if (process.env.ALLOW_DEMO_TRADES !== 'true') {
      throw new Error('Refusing to submit demo order: set ALLOW_DEMO_TRADES=true explicitly.');
    }
    const payload = buildV2OrderPayload({
      ticker: flag('ticker'),
      side: flag('side', 'bid'),
      priceDollars: flag('price', '0.10'),
      count: Number(flag('count', '1')),
    });
    const orderRes = await signedRequest(keyId, privKey, 'POST', '/portfolio/events/orders', payload);
    report.orderSubmitted = true;
    report.orderStatus = orderRes.status;
    // Official Create Order (V2) response is flat: { order_id, client_order_id,
    // fill_count, remaining_count, ts_ms }.
    // https://docs.kalshi.com/api-reference/orders/create-order-v2#response-order-id
    report.orderResult = orderRes.ok
      ? {
          order_id: orderRes.json?.order_id || orderRes.json?.order?.order_id || null,
          client_order_id: orderRes.json?.client_order_id || orderRes.json?.order?.client_order_id || null,
          fill_count: orderRes.json?.fill_count ?? orderRes.json?.order?.fill_count ?? null,
          remaining_count: orderRes.json?.remaining_count ?? orderRes.json?.order?.remaining_count ?? null,
          ts_ms: orderRes.json?.ts_ms ?? null,
        }
      : { error: orderRes.text };
  }

  console.log(JSON.stringify(report, null, 2));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(JSON.stringify({ ok: false, error: err.message }));
    process.exit(1);
  });
}
