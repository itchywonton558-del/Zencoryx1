import crypto from 'node:crypto';
import { API, availableAtAsk, fee, marketUrl, number, orderFor } from './strategy.mjs';

export const DEMO_HOSTS = new Set(['external-api.demo.kalshi.co', 'demo-api.kalshi.co']);
export function demoBase(value = API) { const u = new URL(value); if (u.protocol !== 'https:' || !DEMO_HOSTS.has(u.hostname) || u.port || u.pathname !== '/trade-api/v2' || u.search || u.hash || u.username || u.password) throw new Error('Only the official Kalshi demo REST base is allowed'); return u.href; }
export function loadKey(pem) { if (!pem) return null; const normalized = pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem; const key = crypto.createPrivateKey(normalized); if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 demo private key'); return key; }
export function headers(keyId, key, method, pathname, timestamp = Date.now()) { if (!keyId || !key) throw new Error('Missing demo key'); const ts = String(timestamp); const path = pathname.split('?')[0]; if (!path.startsWith('/trade-api/v2/')) throw new Error('Invalid signing path'); const sig = crypto.sign(null, Buffer.from(`${ts}${method.toUpperCase()}${path}`), key).toString('base64'); return { 'KALSHI-ACCESS-KEY': keyId, 'KALSHI-ACCESS-TIMESTAMP': ts, 'KALSHI-ACCESS-SIGNATURE': sig, Accept: 'application/json', 'Content-Type': 'application/json' }; }
export async function request(path, { base = API, keyId, key, method = 'GET', body, fetcher = fetch } = {}) {
  const safe = demoBase(base); const target = new URL(path.replace(/^\//, ''), `${safe}/`); if (target.origin !== new URL(safe).origin || !target.pathname.startsWith('/trade-api/v2/')) throw new Error('Only same-origin demo API paths are allowed');
  const h = keyId && key ? headers(keyId, key, method, target.pathname) : { Accept: 'application/json' };
  const res = await fetcher(target.href, { method, headers: h, body: body ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(15000) });
  let data = null; try { data = await res.json(); } catch { data = null; }
  return { ok: res.ok, status: res.status, data, retryAfter: res.headers?.get?.('retry-after') || null };
}
export function accountStatus(env = process.env) { const id = env.KALSHI_DEMO_KEY_ID; const pem = env.KALSHI_DEMO_PRIVATE_KEY; if (!id || !pem || env.KALSHI_DEMO_ROTATED !== '1') return { status: 'not_configured', checkedAt: new Date().toISOString(), balance: null, portfolioValue: null, positions: null, fills: null, orders: null, note: 'No rotated demo-specific credentials were available to this GitHub Actions run; no authenticated call or order was attempted.' }; return { id, pem }; }
const pick = (obj, names) => names.map((n) => obj?.[n]).find((v) => v !== undefined && v !== null && v !== '');
export function safeAccount(balance, positions, fills, orders) {
  if (!balance || (balance.balance_dollars == null && balance.balance == null) || !Array.isArray(positions?.market_positions) || !Array.isArray(fills?.fills) || !Array.isArray(orders?.orders)) return { status: 'error', checkedAt: new Date().toISOString(), balance: null, portfolioValue: null, positions: null, fills: null, orders: null, note: 'Signed demo response did not match the documented schema; no account value is asserted.' };
  const pos = (positions?.market_positions || []).filter((p) => p.ticker && (p.position_fp == null || Number(p.position_fp) !== 0)).slice(0, 100).map((p) => ({ ticker: p.ticker, position: number(p.position_fp), exposure: number(p.market_exposure_dollars), realizedPnl: number(p.realized_pnl_dollars), fees: number(p.fees_paid_dollars), source: marketUrl(p.ticker), account_source: 'https://docs.kalshi.com/api-reference/portfolio/get-positions' }));
  const fs = (fills?.fills || []).filter((f) => f.ticker || f.market_ticker).slice(0, 100).map((f) => ({ ticker: f.ticker || f.market_ticker, side: f.outcome_side || f.side, action: f.action, count: number(f.count_fp), yesPrice: number(f.yes_price_dollars), noPrice: number(f.no_price_dollars), fee: number(f.fee_cost), isTaker: f.is_taker, time: f.created_time || null, source: marketUrl(f.ticker || f.market_ticker), account_source: 'https://docs.kalshi.com/api-reference/portfolio/get-fills' }));
  const os = (orders?.orders || []).filter((o) => o.ticker).slice(0, 100).map((o) => ({ ticker: o.ticker, side: o.outcome_side || o.side, status: o.status, fillCount: number(pick(o, ['fill_count_fp', 'fill_count'])), remaining: number(pick(o, ['remaining_count_fp', 'remaining_count'])), source: marketUrl(o.ticker), account_source: 'https://docs.kalshi.com/api-reference/orders/get-orders' }));
  const dollars = (field, cents) => balance?.[field] != null ? number(balance[field]) : (balance?.[cents] != null && number(balance[cents]) !== null ? number(balance[cents]) / 100 : null);
  return { status: 'verified', checkedAt: new Date().toISOString(), balance: dollars('balance_dollars', 'balance'), portfolioValue: dollars('portfolio_value_dollars', 'portfolio_value'), positions: pos, fills: fs, orders: os, note: 'Signed demo-account reads only; identifiers and raw account data are not published.' };
}
export async function reconcile({ base = API, keyId, key, fetcher = fetch } = {}) {
  const calls = [ ['balance', '/portfolio/balance'], ['positions', '/portfolio/positions?limit=100&settlement_status=all'], ['fills', '/portfolio/fills?limit=100'], ['orders', '/portfolio/orders?limit=100'] ];
  const results = {};
  for (const [name, path] of calls) { const r = await request(path, { base, keyId, key, fetcher }); if (!r.ok) return { status: 'error', checkedAt: new Date().toISOString(), endpoint: name, http: r.status, code: r.data?.code || null, balance: null, portfolioValue: null, positions: null, fills: null, orders: null, note: 'A signed demo endpoint failed; no unverified account value is shown.' }; results[name] = r.data; }
  return safeAccount(results.balance, results.positions, results.fills, results.orders);
}
export function clientId(prefix, ticker, timestamp) { const suffix = crypto.createHash('sha256').update(`${prefix}|${ticker}|${timestamp}`).digest('hex').slice(0, 24); return `zrx-${prefix}-${suffix}`; }
export function orderGate(signal, account, attempts = [], now = Math.floor(Date.now() / 1000), maxOpen = 8, maxDaily = 4) {
  if (!signal?.ticker || !['yes', 'no'].includes(signal.model?.side || signal.side)) return { allowed: false, reason: 'no-eligible-signal' };
  const t = Number.isFinite(signal.ts) ? signal.ts : signal.t;
  if (!Number.isFinite(t) || t < now - 900 || t > now - 60) return { allowed: false, reason: 'signal-outside-next-observation-window' };
  if (account?.status !== 'verified') return { allowed: false, reason: 'account-not-verified' };
  if ((account.positions || []).some((p) => p.ticker === signal.ticker && Number(p.position) !== 0)) return { allowed: false, reason: 'ticker-already-open' };
  if ((account.positions || []).filter((p) => Number(p.position) !== 0).length >= maxOpen) return { allowed: false, reason: 'account-open-limit' };
  if (attempts.some((a) => a.ticker === signal.ticker && a.signalT === t)) return { allowed: false, reason: 'signal-already-attempted' };
  if (attempts.filter((a) => a.t >= now - 86400 && ['accepted', 'error'].includes(a.status)).length >= maxDaily) return { allowed: false, reason: 'daily-order-attempt-limit' };
  return { allowed: true };
}
export async function placeBounded({ base = API, keyId, key, signal, book, market, account, now = Math.floor(Date.now() / 1000), maxCost = 1, fetcher = fetch }) {
  if (!signal?.ticker || !['yes', 'no'].includes(signal.side)) return { status: 'skipped', reason: 'no-eligible-signal' };
  if (!Number.isFinite(signal.t) || signal.t < now - 900 || signal.t > now - 60 || !market || market.status !== 'active') return { status: 'skipped', reason: 'stale-or-inactive-market' };
  if (account?.status !== 'verified' || !Number.isFinite(account.balance) || account.balance < maxCost) return { status: 'skipped', reason: 'balance-unverified-or-insufficient' };
  if ((account.positions || []).some((p) => p.ticker === signal.ticker && Number(p.position) !== 0)) return { status: 'skipped', reason: 'ticker-already-open' };
  if (!Number.isFinite(book?.fetchedAt) || book.fetchedAt < now - 120 || book.fetchedAt > now + 5) return { status: 'skipped', reason: 'orderbook-not-fresh' };
  const cap = Math.min(1, Number.isFinite(maxCost) ? maxCost : 1);
  const ask = availableAtAsk(book, signal.side);
  if (!ask || ask.price <= 0 || ask.price >= 1 || ask.price + (fee(ask.price, 1, true) ?? 1) > cap || ask.count < 1) return { status: 'skipped', reason: 'no-sufficient-depth-or-price-cap' };
  const id = clientId('demo', signal.ticker, signal.t);
  const order = orderFor(signal.ticker, signal.side, ask.price, id, { exchangeIndex: market.exchange_index ?? null });
  if (!order) return { status: 'skipped', reason: 'invalid-order' };
  const r = await request('/portfolio/events/orders', { base, keyId, key, method: 'POST', body: order, fetcher });
  return { status: r.ok ? 'accepted' : 'error', http: r.status, code: r.data?.code || null, ticker: signal.ticker, side: signal.side, requested: 1, fillCount: number(r.data?.fill_count), remaining: number(r.data?.remaining_count), averageFillPrice: number(r.data?.average_fill_price), averageFee: number(r.data?.average_fee_paid), note: r.ok ? 'Accepted does not imply a fill; reconciliation is required.' : 'No fill is asserted on an error.' };
}
