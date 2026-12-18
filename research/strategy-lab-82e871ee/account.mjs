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

// Project only documented, non-identifying fields. In particular, do not copy
// user_id, subaccount_number, order_id, fill_id, trade_id, or client_order_id.
const POSITION_FIELDS = ['ticker', 'exchange_index', 'total_traded_dollars', 'position_fp', 'market_exposure_dollars', 'realized_pnl_dollars', 'fees_paid_dollars', 'last_updated_ts', 'netting_enabled'];
const ORDER_FIELDS = ['ticker', 'outcome_side', 'book_side', 'type', 'status', 'yes_price_dollars', 'no_price_dollars', 'fill_count_fp', 'remaining_count_fp', 'initial_count_fp', 'taker_fill_cost_dollars', 'maker_fill_cost_dollars', 'taker_fees_dollars', 'maker_fees_dollars', 'side', 'action', 'expiration_time', 'created_time', 'last_update_time', 'cancel_order_on_pause', 'exchange_index'];
const FILL_FIELDS = ['ticker', 'market_ticker', 'outcome_side', 'book_side', 'count_fp', 'yes_price_dollars', 'no_price_dollars', 'is_taker', 'fee_cost', 'side', 'action', 'created_time', 'ts', 'exchange_index'];

function rows(data, fields) {
  if (!Array.isArray(data)) return null;
  // Do not silently truncate: positions pagination is by event, so one page
  // may contain more than 100 market rows. The API/page limits bound the read.
  return data.filter((row) => row && typeof row === 'object').map((row) => Object.fromEntries(fields.filter((key) => row[key] != null).map((key) => [key, row[key]])));
}

function cursorPath(path, cursor) {
  const [base, query = ''] = String(path).split('?');
  const params = new URLSearchParams(query);
  params.set('cursor', cursor);
  return `${base}?${params.toString()}`;
}

function sumField(list, field) {
  if (!Array.isArray(list) || !list.length) return null;
  const values = list.map((row) => number(row?.[field]));
  if (values.some((value) => value == null)) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) * 10000) / 10000;
}

export async function reconcile({ env = process.env, fetcher = fetch, base = API_BASE, delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), maxPages = 5 } = {}) {
  const result = { status: 'not_requested', observedAt: null, balance: null, portfolioValue: null, updatedTs: null, positions: null, ordersSummary: null, fills: null, errors: [], sources: { balance: SOURCES.balance, positions: SOURCES.positions, orders: 'https://docs.kalshi.com/api-reference/orders/get-orders', fills: SOURCES.fills } };
  const gate = accountGate(env, { reads: true });
  if (!gate.reads) { result.status = gate.reason || 'reads_disabled'; return result; }
  result.observedAt = Math.floor(Date.now() / 1000);
  const pageLimit = Math.max(1, Math.floor(Number(maxPages) || 5));
  let requests = 0;

  // Balance has a dedicated one-second bucket on Basic/Advanced tiers. Pace all
  // reads conservatively and back off exponentially on 429; never retry a write.
  async function get(path) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (requests++ > 0) await delay(1100);
      try { return await signedRequest(path, { env, fetcher, base }); }
      catch (error) {
        if (error?.status === 429 && attempt < 2) { await delay(500 * (2 ** attempt)); continue; }
        throw error;
      }
    }
    throw new Error('request failed after retries');
  }

  async function paged(key, path, arrayKey, fields, source) {
    const collected = [];
    let cursor = null;
    let pages = 0;
    let complete = false;
    try {
      while (pages < pageLimit) {
        const data = await get(cursor ? cursorPath(path, cursor) : path);
        if (!Array.isArray(data?.[arrayKey])) throw new Error(`${arrayKey} missing from response`);
        collected.push(...(rows(data[arrayKey], fields) || []));
        pages += 1;
        cursor = typeof data.cursor === 'string' && data.cursor ? data.cursor : null;
        if (!cursor) { complete = true; break; }
      }
    } catch (error) {
      result.errors.push({ endpoint: key, error: error.message });
    }
    return { pageCount: pages, complete, rows: collected, source };
  }

  try {
    const data = await get('/portfolio/balance');
    result.balance = number(data.balance_dollars) ?? (number(data.balance) != null ? number(data.balance) / 100 : null);
    result.portfolioValue = number(data.portfolio_value_dollars) ?? (number(data.portfolio_value) != null ? number(data.portfolio_value) / 100 : null);
    result.updatedTs = data.updated_ts ?? null;
  } catch (error) { result.errors.push({ endpoint: 'balance', error: error.message }); }

  result.positions = await paged('positions', '/portfolio/positions?limit=100&settlement_status=all', 'market_positions', POSITION_FIELDS, SOURCES.positions);
  result.ordersSummary = await paged('orders', '/portfolio/orders?limit=100', 'orders', ORDER_FIELDS, result.sources.orders);
  result.fills = await paged('fills', '/portfolio/fills?limit=100', 'fills', FILL_FIELDS, result.sources.fills);

  const incomplete = [result.positions, result.ordersSummary, result.fills].some((value) => !value?.complete);
  result.status = result.errors.length || incomplete ? 'partial' : 'verified';
  const positionRows = result.positions?.rows || [];
  const orderRows = result.ordersSummary?.rows || [];
  const fillRows = result.fills?.rows || [];
  const orderStatusCounts = {};
  for (const row of orderRows) { const status = String(row.status || 'unknown'); orderStatusCounts[status] = (orderStatusCounts[status] || 0) + 1; }
  result.summary = {
    openPositionRows: positionRows.filter((row) => { const value = Number(row.position_fp); return Number.isFinite(value) && value !== 0; }).length,
    orderStatusCounts,
    returnedFills: fillRows.length,
    returnedFeeCostSum: sumField(fillRows, 'fee_cost'),
    returnedRealizedPnlSum: sumField(positionRows, 'realized_pnl_dollars'),
    scope: 'Returned rows only; not lifetime account P&L and not a strategy return.',
  };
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
