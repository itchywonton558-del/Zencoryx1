// Optional signed Kalshi DEMO account adapter. No key is loaded from disk or committed.
// Official: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
// Orders: https://docs.kalshi.com/api-reference/orders/create-order-v2
import crypto from 'node:crypto';
import { API_BASE, ALT_BASE, SOURCES, marketSource, number } from './engine.mjs';

export function demoBase(value = API_BASE) { const base = String(value || '').replace(/\/+$/, ''); if (![API_BASE, ALT_BASE].includes(base)) throw new Error('Only the two official Kalshi DEMO REST hosts are allowed'); return base; }
export function loadKey(env = process.env) {
  const id = env.KALSHI_DEMO_KEY_ID || env.KALSHI_KEY_ID || env.KALSHI_API_KEY_ID;
  let pem = env.KALSHI_DEMO_PRIVATE_KEY || env.KALSHI_PRIVATE_KEY || env.KALSHI_PRIVATE_KEY_PEM;
  if (!id || !pem) return null;
  pem = pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
  const key = crypto.createPrivateKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('This lab accepts Ed25519 demo keys only');
  return { id, key };
}
export function signHeaders(key, method, pathname, now = Date.now()) {
  const timestamp = String(now), path = String(pathname).split('?')[0];
  const signature = crypto.sign(null, Buffer.from(timestamp + method.toUpperCase() + path), key.key).toString('base64');
  return { 'KALSHI-ACCESS-KEY': key.id, 'KALSHI-ACCESS-TIMESTAMP': timestamp, 'KALSHI-ACCESS-SIGNATURE': signature };
}
export async function signedRequest(pathname, { method = 'GET', body = null, env = process.env, fetcher = fetch, base = API_BASE } = {}) {
  const url = new URL(demoBase(base) + pathname), key = loadKey(env);
  if (!key) throw new Error('Demo account credentials are not configured; no signed request sent');
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json', ...signHeaders(key, method, url.pathname) };
  const response = await fetcher(url.toString(), { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  let data; try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) { const e = new Error(`Kalshi ${response.status}${data.code ? ` ${data.code}` : ''}`); e.status = response.status; throw e; }
  return data;
}

export function accountGate(env = process.env, { reads = false, execute = false } = {}) {
  if (env.KALSHI_LAB_KEY_ROTATED !== '1') return { reads: false, execute: false, reason: 'exposed_key_rotation_unverified' };
  if (!env.KALSHI_DEMO_KEY_ID && !env.KALSHI_KEY_ID && !env.KALSHI_API_KEY_ID) return { reads: false, execute: false, reason: 'credentials_not_configured' };
  if (!env.KALSHI_DEMO_PRIVATE_KEY && !env.KALSHI_PRIVATE_KEY && !env.KALSHI_PRIVATE_KEY_PEM) return { reads: false, execute: false, reason: 'credentials_not_configured' };
  return { reads: Boolean(reads || env.KALSHI_LAB_ACCOUNT_READS === '1'), execute: Boolean(execute && env.KALSHI_LAB_ALLOW_DEMO_ORDERS === '1'), reason: null };
}

export function orderPayload(position, clientId) {
  if (!position || position.strategy !== 'fade' || position.mode !== 'paper' || position.contracts !== 1 || !['yes', 'no'].includes(position.side) || !Number.isFinite(position.entryPrice) || position.entryPrice <= 0 || position.entryPrice >= 1) throw new Error('Invalid bounded demo order');
  const yesPrice = position.side === 'yes' ? position.entryPrice : 1 - position.entryPrice;
  if (yesPrice <= 0 || yesPrice >= 1) throw new Error('Invalid YES price');
  return { ticker: position.ticker, side: position.side === 'yes' ? 'bid' : 'ask', count: '1', price: yesPrice.toFixed(4), time_in_force: 'immediate_or_cancel', self_trade_prevention_type: 'taker_at_cross', post_only: false, cancel_order_on_pause: true, reduce_only: false, client_order_id: clientId };
}
export function clientId(signalId) { return `lab82-${crypto.createHash('sha256').update(String(signalId)).digest('hex').slice(0, 32)}`; }

function rows(data, fields) { if (!Array.isArray(data)) return null; return data.slice(0, 100).map((row) => Object.fromEntries(fields.filter((key) => row[key] != null).map((key) => [key, row[key]]))); }

export async function reconcile({ env = process.env, fetcher = fetch, base = API_BASE } = {}) {
  const result = { status: 'not_requested', observedAt: null, balance: null, portfolioValue: null, positions: null, ordersSummary: null, fills: null, errors: [], sources: { balance: SOURCES.balance, positions: SOURCES.positions, orders: 'https://docs.kalshi.com/api-reference/orders/get-orders', fills: SOURCES.fills } };
  const gate = accountGate(env, { reads: true });
  if (!gate.reads) { result.status = gate.reason || 'reads_disabled'; return result; }
  result.observedAt = Math.floor(Date.now() / 1000);
  for (const [key, path] of [['balance', '/portfolio/balance'], ['positions', '/portfolio/positions?limit=100&settlement_status=unsettled'], ['orders', '/portfolio/orders?limit=100'], ['fills', '/portfolio/fills?limit=100']]) {
    try {
      const d = await signedRequest(path, { env, fetcher, base });
      if (key === 'balance') { result.balance = number(d.balance_dollars) ?? (number(d.balance) != null ? number(d.balance) / 100 : null); result.portfolioValue = number(d.portfolio_value_dollars) ?? (number(d.portfolio_value) != null ? number(d.portfolio_value) / 100 : null); }
      if (key === 'positions') result.positions = { pageCount: Array.isArray(d.market_positions) ? d.market_positions.length : null, complete: !d.cursor, rows: rows(d.market_positions, ['ticker', 'position', 'position_fp', 'market_exposure', 'market_exposure_dollars', 'realized_pnl', 'realized_pnl_dollars', 'resting_orders_count', 'total_traded']), source: SOURCES.positions };
      if (key === 'orders') result.ordersSummary = { pageCount: Array.isArray(d.orders) ? d.orders.length : null, complete: !d.cursor, rows: rows(d.orders, ['ticker', 'status', 'side', 'action', 'count_fp', 'remaining_count_fp', 'initial_count_fp', 'fill_count_fp', 'yes_price_dollars', 'no_price_dollars', 'created_time', 'updated_time']), source: result.sources.orders };
      if (key === 'fills') result.fills = { pageCount: Array.isArray(d.fills) ? d.fills.length : null, complete: !d.cursor, rows: rows(d.fills, ['ticker', 'side', 'action', 'count', 'count_fp', 'yes_price_dollars', 'no_price_dollars', 'price', 'created_time', 'is_taker']), source: SOURCES.fills };
    } catch (e) { result.errors.push({ endpoint: key, error: e.message }); }
  }
  const incomplete = [result.positions, result.ordersSummary, result.fills].some((v) => v?.complete === false);
  result.status = result.errors.length || incomplete ? 'partial' : 'verified';
  return result;
}

export async function submitBounded({ position, state, env = process.env, fetcher = fetch, base = API_BASE, persist = () => {} }) {
  const gate = accountGate(env, { execute: true });
  if (!gate.execute) return { status: 'blocked', reason: gate.reason || 'orders_disabled' };
  if (!position || !position.eventTicker || !position.ticker || !position.sourceUrl || position.sourceUrl !== marketSource(position.ticker)) return { status: 'blocked', reason: 'ticker_not_verified' };
  const id = clientId(position.signalId);
  if ((state.account?.orders || []).some((o) => o.clientId === id)) return { status: 'blocked', reason: 'already_attempted' };
  const payload = orderPayload(position, id);
  const record = { clientId: id, ticker: position.ticker, strategy: position.strategy, status: 'attempt_pending', requestedAt: Date.now(), source: SOURCES.order };
  state.account ||= { status: 'not_requested', orders: [] }; state.account.orders ||= []; state.account.orders.push(record); persist(state);
  try {
    const data = await signedRequest('/portfolio/events/orders', { method: 'POST', body: payload, env, fetcher, base });
    record.status = 'accepted'; record.fillCount = number(data.fill_count); record.remainingCount = number(data.remaining_count); record.averageFillPrice = number(data.average_fill_price); record.averageFeePaid = number(data.average_fee_paid);
    persist(state); return record;
  } catch (e) { record.status = e.status ? 'rejected' : 'unknown'; record.error = e.message; persist(state); return record; }
}
