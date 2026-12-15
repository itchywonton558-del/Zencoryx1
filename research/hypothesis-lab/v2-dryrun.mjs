#!/usr/bin/env node
/**
 * Offline Kalshi Create Order (V2) Ed25519 signing & risk-guardrail dry-run harness.
 *
 * SECURITY:
 *   - NEVER embeds or reads any committed private key.
 *   - Defaults to generating a throwaway ephemeral Ed25519 keypair in memory for
 *     offline verification of payload schema, signing path, and risk checks.
 *   - Refuses any non-demo host (hard allowlist: external-api.demo.kalshi.co,
 *     demo-api.kalshi.co).
 *   - Live submission is disabled unless BOTH KALSHI_ALLOW_DEMO_ORDERS=1 AND
 *     --execute-demo are explicitly passed by the operator with a rotated key in
 *     server environment variables (KALSHI_KEY_ID + KALSHI_PRIVATE_KEY).
 *
 * Official references (verified 2026-12-15):
 *   - Environments: https://docs.kalshi.com/getting_started/api_environments
 *   - Auth/signing: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 *   - Create Order V2: https://docs.kalshi.com/api-reference/orders/create-order-v2
 *   - Fee Schedule: https://kalshi.com/docs/kalshi-fee-schedule.pdf
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calcKalshiFee } from './fees.mjs';

export const DEMO_HOSTS = new Set([
  'external-api.demo.kalshi.co',
  'demo-api.kalshi.co',
]);

export const DEFAULT_DEMO_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';

export function assertDemoBase(baseUrl) {
  let u;
  try { u = new URL(baseUrl); } catch { throw new Error(`Invalid KALSHI_BASE_URL: ${baseUrl}`); }
  if (u.protocol !== 'https:') throw new Error(`Demo base must use https: ${baseUrl}`);
  if (!DEMO_HOSTS.has(u.hostname)) {
    throw new Error(`Refused non-demo host "${u.hostname}". Allowed demo hosts: ${[...DEMO_HOSTS].join(', ')}`);
  }
  return u;
}

/**
 * Build and validate a Kalshi Create Order (V2) payload (`POST /portfolio/events/orders`).
 * Single-book YES-quoted side: `bid` = buy YES / sell NO, `ask` = sell YES / buy NO.
 */
export function buildValidatedV2Order({
  ticker,
  side,
  contracts,
  price,
  postOnly = true,
  maxContracts = 10,
  maxNotionalUsd = 10,
  timeInForce = 'good_till_canceled',
  clientOrderId = null,
}) {
  const tk = String(ticker || '').trim();
  const s = String(side || '').toLowerCase();
  const c = Number(contracts);
  const p = Number(price);
  if (!/^[A-Za-z0-9._~-]+$/.test(tk)) throw new Error(`Invalid ticker: ${tk}`);
  if (s !== 'bid' && s !== 'ask') throw new Error(`V2 side must be "bid" or "ask", got "${side}"`);
  if (!Number.isInteger(c) || c < 1 || c > maxContracts) {
    throw new Error(`Risk guardrail: contracts (${c}) must be integer in [1, ${maxContracts}]`);
  }
  if (!(p > 0 && p < 1)) throw new Error(`Price (${p}) must be strictly between 0 and 1`);
  const effectiveEntryPrice = s === 'bid' ? p : (1 - p);
  const notional = Math.round(c * effectiveEntryPrice * 10000) / 10000;
  if (notional > maxNotionalUsd) {
    throw new Error(`Risk guardrail: order notional $${notional.toFixed(2)} exceeds cap $${maxNotionalUsd.toFixed(2)}`);
  }
  const role = postOnly ? 'maker' : 'taker';
  const feeEst = calcKalshiFee({ price: effectiveEntryPrice, contracts: c, role, ticker: tk, rounding: 'cent' });
  const payload = {
    ticker: tk,
    client_order_id: clientOrderId || crypto.randomUUID(),
    side: s,
    count: c.toFixed(2),
    price: p.toFixed(4),
    time_in_force: timeInForce,
    self_trade_prevention_type: 'taker_at_cross',
    post_only: Boolean(postOnly),
    cancel_order_on_pause: true,
    reduce_only: false,
  };
  return { payload, role, notionalUsd: notional, estimatedFeeUsd: feeEst.fee, feeMultiplier: feeEst.multiplier };
}

/**
 * Sign a request using Kalshi's official scheme:
 * base64(Ed25519_sign(timestampMs + METHOD + pathWithoutQuery))
 */
export function signKalshiRequest({ privateKey, keyId, method, fullUrl, timestampMs = Date.now() }) {
  const u = new URL(fullUrl);
  const pathNoQuery = u.pathname;
  const ts = String(timestampMs);
  const upperMethod = String(method).toUpperCase();
  const message = Buffer.from(`${ts}${upperMethod}${pathNoQuery}`, 'utf8');
  const sig = crypto.sign(null, message, privateKey);
  return {
    message: message.toString('utf8'),
    pathSigned: pathNoQuery,
    headers: {
      'KALSHI-ACCESS-KEY': keyId,
      'KALSHI-ACCESS-TIMESTAMP': ts,
      'KALSHI-ACCESS-SIGNATURE': sig.toString('base64'),
    },
    signatureBuffer: sig,
  };
}

export function runOfflineDryRun({
  ticker = 'KXBTCD-26DEC1517-T42499.99',
  side = 'bid',
  contracts = 5,
  price = 0.25,
  postOnly = true,
  baseUrl = DEFAULT_DEMO_BASE,
} = {}) {
  const base = assertDemoBase(baseUrl);
  const { payload, role, notionalUsd, estimatedFeeUsd, feeMultiplier } = buildValidatedV2Order({
    ticker,
    side,
    contracts,
    price,
    postOnly,
  });
  // Ephemeral throwaway Ed25519 keypair (never persisted, never matches any account).
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const fullUrl = `${base.origin}${base.pathname.replace(/\/+$/, '')}/portfolio/events/orders`;
  const signed = signKalshiRequest({
    privateKey,
    keyId: 'EPHEMERAL-DRY-RUN-KEY-ID',
    method: 'POST',
    fullUrl,
  });
  const verified = crypto.verify(
    null,
    Buffer.from(signed.message, 'utf8'),
    publicKey,
    signed.signatureBuffer,
  );
  return {
    mode: 'offline-dry-run',
    networkCallMade: false,
    ephemeralKeyUsed: true,
    verifiedSignature: verified,
    endpoint: fullUrl,
    pathSigned: signed.pathSigned,
    role,
    notionalUsd,
    estimatedFeeUsd,
    feeMultiplier,
    payload,
    requiredLiveGates: {
      rotatedKeyInEnv: ['KALSHI_KEY_ID', 'KALSHI_PRIVATE_KEY'],
      killSwitchEnv: 'KALSHI_ALLOW_DEMO_ORDERS=1',
      proxyCallerGateEnv: 'DESK_ACCESS_TOKEN',
      explicitCliFlag: '--execute-demo',
    },
    sources: {
      environments: 'https://docs.kalshi.com/getting_started/api_environments',
      signing: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
      createOrderV2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
      fees: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--execute-demo')) {
    if (process.env.KALSHI_ALLOW_DEMO_ORDERS !== '1' || !process.env.KALSHI_KEY_ID || !process.env.KALSHI_PRIVATE_KEY) {
      console.error('REFUSED: Live demo execution requires KALSHI_ALLOW_DEMO_ORDERS=1, KALSHI_KEY_ID, and KALSHI_PRIVATE_KEY in env (never in repo).');
      process.exit(2);
    }
    console.error('REFUSED in sandbox: outbound Kalshi hosts are blocked by environment allowlist. Run on a host with rotated demo env vars.');
    process.exit(2);
  }
  const receipt = runOfflineDryRun();
  const outFlagIdx = args.indexOf('--out');
  if (outFlagIdx !== -1 && args[outFlagIdx + 1]) {
    fs.writeFileSync(args[outFlagIdx + 1], JSON.stringify(receipt, null, 2));
  }
  console.log(JSON.stringify(receipt, null, 2));
}
