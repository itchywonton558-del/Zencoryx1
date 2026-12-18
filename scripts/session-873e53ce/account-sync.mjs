#!/usr/bin/env node
/** Fail-closed, sanitized Kalshi Demo account READ adapter.
 * Credentials come only from rotated GitHub environment variables. This file
 * has no order-placement function and never accepts a key from a file or CLI.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEMO_BASE, OFFICIAL, finite, round, marketSourceUrl,
} from './lib.mjs';
import { DEFAULT_DATA_DIR, DEFAULT_SITE_DIR, readJson, writeJson } from './collect.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EVENT_PATHS = new Set([
  '/trade-api/v2/portfolio/balance', '/trade-api/v2/portfolio/positions',
  '/trade-api/v2/portfolio/fills', '/trade-api/v2/portfolio/orders',
]);
const MARGIN_PATHS = new Set([
  '/trade-api/v2/margin/balance', '/trade-api/v2/margin/positions',
  '/trade-api/v2/margin/fills', '/trade-api/v2/margin/orders',
]);

export function credentialsFromEnv(env = process.env) {
  if (env.KALSHI_DEMO_ROTATED !== '1') {
    return { status: 'not_configured', note: 'No rotated demo-specific credentials were approved for this run; no signed request was attempted.' };
  }
  const keyId = env.KALSHI_DEMO_KEY_ID || '';
  const privateKey = env.KALSHI_DEMO_PRIVATE_KEY || '';
  if (!keyId || !privateKey) {
    return { status: 'not_configured', note: 'Rotated credential gate is set but credentials are absent; no signed request was attempted.' };
  }
  return { status: 'configured', keyId, privateKey };
}

function parsePrivateKey(pem) {
  const normalized = pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
  return crypto.createPrivateKey(normalized);
}

export function signHeaders({ keyId, privateKey, method = 'GET', pathname, nowMs = Date.now() }) {
  if (method !== 'GET') throw new Error('This adapter permits GET reads only');
  if (!pathname.startsWith('/trade-api/v2/') || (!EVENT_PATHS.has(pathname) && !MARGIN_PATHS.has(pathname))) {
    throw new Error('Unapproved account path');
  }
  const timestamp = String(nowMs);
  const message = Buffer.from(`${timestamp}${method}${pathname}`);
  const key = parsePrivateKey(privateKey);
  let signature;
  if (key.asymmetricKeyType === 'ed25519') signature = crypto.sign(null, message, key);
  else if (key.asymmetricKeyType === 'rsa') {
    signature = crypto.sign('sha256', message, {
      key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
    });
  } else throw new Error('Unsupported demo key algorithm');
  return {
    'KALSHI-ACCESS-KEY': keyId,
    'KALSHI-ACCESS-TIMESTAMP': timestamp,
    'KALSHI-ACCESS-SIGNATURE': signature.toString('base64'),
    Accept: 'application/json',
  };
}

export async function signedGet(pathname, { keyId, privateKey, fetcher = fetch, nowMs = Date.now(), query = {} } = {}) {
  const url = new URL(`${new URL(DEMO_BASE).origin}${pathname}`);
  if (url.origin !== new URL(DEMO_BASE).origin || url.pathname !== pathname || !pathname.startsWith('/trade-api/v2/')) {
    throw new Error('Invalid Demo account URL');
  }
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  const headers = signHeaders({ keyId, privateKey, pathname, nowMs });
  const response = await fetcher(url.href, { method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* sanitized below */ }
  return { ok: response.ok, status: response.status, data: json, code: json?.code || json?.error?.code || null };
}

function blankSurface(status, note, checkedAt) {
  return {
    status, checkedAt, balance: null, portfolioValue: null, settledFunds: null,
    positions: null, fills: null, orders: null, performance: null, note,
  };
}

function publicError(result) {
  return { status: 'error', http: finite(result.status), code: typeof result.code === 'string' ? result.code.slice(0, 100) : null };
}

function eventBalance(data) {
  if (!data || typeof data !== 'object') return null;
  if (finite(data.balance_dollars) !== null) return finite(data.balance_dollars);
  // Official legacy field is cents; use it only when the dollar field is absent.
  return finite(data.balance) !== null ? round(finite(data.balance) / 100, 6) : null;
}

function sanitizeEventPosition(p) {
  if (!p?.ticker) return null;
  return {
    ticker: p.ticker, position: finite(p.position_fp), exposure: finite(p.market_exposure_dollars),
    realizedPnl: finite(p.realized_pnl_dollars), fees: finite(p.fees_paid_dollars),
    sourceUrl: marketSourceUrl(p.ticker).replace('/margin/markets/', '/markets/'),
    accountSource: OFFICIAL.binaryPositions,
  };
}

function sanitizeEventFill(f) {
  const ticker = f?.ticker || f?.market_ticker;
  if (!ticker) return null;
  return {
    ticker, side: f.outcome_side || f.side || null, action: f.action || null,
    count: finite(f.count_fp), yesPrice: finite(f.yes_price_dollars), noPrice: finite(f.no_price_dollars),
    fee: finite(f.fee_cost), isTaker: typeof f.is_taker === 'boolean' ? f.is_taker : null,
    createdTime: f.created_time || null,
    sourceUrl: marketSourceUrl(ticker).replace('/margin/markets/', '/markets/'), accountSource: OFFICIAL.binaryFills,
  };
}

function sanitizeEventOrder(o) {
  if (!o?.ticker) return null;
  return {
    ticker: o.ticker, side: o.outcome_side || o.side || null, status: o.status || null,
    fillCount: finite(o.fill_count_fp ?? o.fill_count), remaining: finite(o.remaining_count_fp ?? o.remaining_count),
    sourceUrl: marketSourceUrl(o.ticker).replace('/margin/markets/', '/markets/'), accountSource: OFFICIAL.binaryOrders,
  };
}

function sanitizeMarginBalance(data) {
  if (!data || !Array.isArray(data.subaccount_balances)) return null;
  return {
    settledFunds: finite(data.settled_funds),
    subaccounts: data.subaccount_balances.slice(0, 100).map((b) => ({
      positionValue: finite(b.position_value), accountEquity: finite(b.account_equity),
      maintenanceMargin: finite(b.maintenance_margin), initialMargin: finite(b.initial_margin),
      restingOrdersMargin: finite(b.resting_orders_margin), availableBalance: finite(b.available_balance),
    })),
  };
}

function sanitizeMarginPosition(p) {
  const ticker = p?.market_ticker || p?.ticker;
  if (!ticker) return null;
  return {
    ticker, position: finite(p.position), entryPrice: finite(p.entry_price),
    unrealizedPnl: finite(p.unrealized_pnl), fees: finite(p.fees), marginUsed: finite(p.margin_used),
    sourceUrl: marketSourceUrl(ticker), accountSource: OFFICIAL.marginPositions,
  };
}

function sanitizeMarginFill(f) {
  if (!f?.ticker) return null;
  return {
    ticker: f.ticker, side: f.side || null, count: finite(f.count), price: finite(f.price),
    entryPrice: finite(f.entry_price), fees: finite(f.fees), realizedPnl: finite(f.realized_pnl),
    isTaker: typeof f.is_taker === 'boolean' ? f.is_taker : null, createdTime: f.created_time || null,
    sourceUrl: marketSourceUrl(f.ticker), accountSource: OFFICIAL.marginFills,
  };
}

function sanitizeMarginOrder(o) {
  if (!o?.ticker) return null;
  return {
    ticker: o.ticker, side: o.side || null, status: o.status || null,
    price: finite(o.price), fillCount: finite(o.fill_count), remaining: finite(o.remaining_count),
    createdTime: o.created_time || null, sourceUrl: marketSourceUrl(o.ticker), accountSource: OFFICIAL.marginOrders,
  };
}

function performanceFromFills(fills, kind) {
  if (!Array.isArray(fills)) return null;
  const field = kind === 'margin' ? 'realizedPnl' : null;
  if (kind === 'margin' && fills.some((f) => finite(f[field]) === null)) return null;
  if (kind === 'event') return null; // event fills do not expose a universal realized-PnL field
  return { fills: fills.length, realizedPnl: round(fills.reduce((sum, f) => sum + finite(f[field]), 0), 6) };
}

async function readSurface(kind, credentials, fetcher, nowMs) {
  const checkedAt = new Date(nowMs).toISOString();
  const margin = kind === 'margin';
  const paths = margin
    ? ['/trade-api/v2/margin/balance', '/trade-api/v2/margin/positions?limit=100', '/trade-api/v2/margin/fills?limit=100', '/trade-api/v2/margin/orders?limit=100']
    : ['/trade-api/v2/portfolio/balance', '/trade-api/v2/portfolio/positions?limit=100&settlement_status=all', '/trade-api/v2/portfolio/fills?limit=100', '/trade-api/v2/portfolio/orders?limit=100'];
  const results = [];
  for (const item of paths) {
    const pathname = item.split('?')[0];
    const query = Object.fromEntries(new URLSearchParams(item.split('?')[1] || ''));
    try {
      const result = await signedGet(pathname, { ...credentials, query, fetcher, nowMs });
      if (!result.ok || !result.data) return { ...blankSurface('error', 'A signed Demo read failed; no account value is asserted.', checkedAt), ...publicError(result) };
      results.push(result.data);
    } catch {
      return blankSurface('error', 'A signed Demo read failed; no account value is asserted.', checkedAt);
    }
  }
  const [balance, positions, fills, orders] = results;
  if (margin) {
    const cleanBalance = sanitizeMarginBalance(balance);
    const cleanPositions = Array.isArray(positions?.positions) ? positions.positions.map(sanitizeMarginPosition).filter(Boolean) : null;
    const cleanFills = Array.isArray(fills?.fills) ? fills.fills.map(sanitizeMarginFill).filter(Boolean) : null;
    const cleanOrders = Array.isArray(orders?.orders) ? orders.orders.map(sanitizeMarginOrder).filter(Boolean) : null;
    if (!cleanBalance || !cleanPositions || !cleanFills || !cleanOrders) return blankSurface('error', 'A signed margin response did not match the documented schema; no account value is asserted.', checkedAt);
    return {
      status: 'verified', checkedAt, balance: null, portfolioValue: null,
      settledFunds: cleanBalance.settledFunds, subaccounts: cleanBalance.subaccounts,
      positions: cleanPositions, fills: cleanFills, orders: cleanOrders,
      performance: performanceFromFills(cleanFills, 'margin'),
      note: 'Signed margin reads only. Identifiers and raw account responses are not published.',
      sources: { balance: OFFICIAL.marginBalance, positions: OFFICIAL.marginPositions, fills: OFFICIAL.marginFills, orders: OFFICIAL.marginOrders },
    };
  }
  const cleanPositions = Array.isArray(positions?.market_positions) ? positions.market_positions.map(sanitizeEventPosition).filter(Boolean) : null;
  const cleanFills = Array.isArray(fills?.fills) ? fills.fills.map(sanitizeEventFill).filter(Boolean) : null;
  const cleanOrders = Array.isArray(orders?.orders) ? orders.orders.map(sanitizeEventOrder).filter(Boolean) : null;
  const cleanBalance = eventBalance(balance);
  if (cleanBalance === null || !cleanPositions || !cleanFills || !cleanOrders) return blankSurface('error', 'A signed event-contract response did not match the documented schema; no account value is asserted.', checkedAt);
  return {
    status: 'verified', checkedAt, balance: cleanBalance,
    portfolioValue: finite(balance.portfolio_value_dollars) ?? (finite(balance.portfolio_value) !== null ? round(finite(balance.portfolio_value) / 100, 6) : null),
    settledFunds: null, positions: cleanPositions, fills: cleanFills, orders: cleanOrders,
    performance: performanceFromFills(cleanFills, 'event'),
    note: 'Signed event-contract reads only. Identifiers and raw account responses are not published.',
    sources: { balance: OFFICIAL.binaryBalance, positions: OFFICIAL.binaryPositions, fills: OFFICIAL.binaryFills, orders: OFFICIAL.binaryOrders },
  };
}

export async function reconcile({ credentials = null, fetcher = fetch, nowMs = Date.now() } = {}) {
  const checkedAt = new Date(nowMs).toISOString();
  const credential = credentials || credentialsFromEnv();
  if (credential.status !== 'configured') {
    return {
      schema: 'zencoryx-873-account-v1', checkedAt, environment: 'kalshi-demo', mode: 'read-only',
      credentialsConfigured: false, ordersSubmitted: 0,
      eventContracts: blankSurface('not_configured', credential.note, checkedAt),
      perps: blankSurface('not_configured', credential.note, checkedAt),
      note: 'No authenticated account performance is asserted. No order was submitted.',
    };
  }
  const safeCredentials = { keyId: credential.keyId, privateKey: credential.privateKey };
  const [eventContracts, perps] = await Promise.all([
    readSurface('event', safeCredentials, fetcher, nowMs),
    readSurface('margin', safeCredentials, fetcher, nowMs),
  ]);
  return {
    schema: 'zencoryx-873-account-v1', checkedAt, environment: 'kalshi-demo', mode: 'read-only',
    credentialsConfigured: true, ordersSubmitted: 0, eventContracts, perps,
    note: 'Signed Demo reads only; no order was submitted and no production account was accessed.',
  };
}

async function main() {
  const args = process.argv.slice(2);
  const outputIndex = args.indexOf('--output');
  const outputDir = outputIndex >= 0 ? path.resolve(args[outputIndex + 1]) : (process.env.SESSION_873_OUT ? path.resolve(process.env.SESSION_873_OUT) : DEFAULT_DATA_DIR);
  const result = await reconcile();
  writeJson(path.join(outputDir, 'account.json'), result);
  if (outputDir === DEFAULT_DATA_DIR) writeJson(path.join(DEFAULT_SITE_DIR, 'account.json'), result);
  console.log(JSON.stringify({ checkedAt: result.checkedAt, credentialsConfigured: result.credentialsConfigured, eventContracts: result.eventContracts.status, perps: result.perps.status, ordersSubmitted: result.ordersSubmitted }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => { console.error(`[account-873] ${error.message}`); process.exitCode = 1; });
}
