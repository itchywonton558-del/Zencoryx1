import crypto from 'node:crypto';
import analytics from '../../docs/session-94307ecf/analytics.js';

const { DEMO, SOURCES, finite, round, marketUrl, executionCandidate } = analytics;
export const BASES = [DEMO, 'https://demo-api.kalshi.co/trade-api/v2'];
// The key ID supplied in chat is intentionally not reproduced. Only its one-way fingerprint is stored to reject reuse.
const EXPOSED_ID_FINGERPRINT = '0be18920d3ba1d97fa57c9f64d3cc30cf1f1391ebd02e36b132ea7e98cc340fb';
const TOPICS = new Set(analytics.TOPICS);
export const POLICY = Object.freeze({ maxOrdersPerDay: 3, maxOrdersPerRun: 1, contracts: 1, maxPrice: 0.50, minPrice: 0.05, maxSpread: 0.10, maxOrderDollars: 1, feeReserve: 0.10, maxAlertAgeMs: 300000, maxHorizonDays: 7 });

export function normalizePem(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\\n/g, '\n');
}
export function demoExecutionConfig(env = process.env) {
  const rotated = String(env.KALSHI_DEMO_ROTATED || '') === '1';
  const requested = String(env.STRATEGY_LAB_DEMO_EXECUTION || '') === '1';
  const manualDispatch = env.GITHUB_EVENT_NAME === 'workflow_dispatch';
  const mainBranch = env.GITHUB_REF === 'refs/heads/main';
  return { rotated, execute: rotated && requested && manualDispatch && mainBranch };
}
export function credentialStatus({ keyId = '', pem = '', rotated = false } = {}, { blockedFingerprint = EXPOSED_ID_FINGERPRINT } = {}) {
  const id = String(keyId || '').trim();
  if (!id || !pem) return { status: 'missing_credentials', message: 'Fresh GitHub-managed demo credentials are not available to this runner.' };
  if (crypto.createHash('sha256').update(id).digest('hex') === blockedFingerprint) return { status: 'exposed_key_blocked', message: 'The disclosed key ID is blocked. Revoke it and use a replacement; no account request was sent.' };
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)) return { status: 'invalid_credentials', message: 'The GitHub demo key ID is not a valid identifier; no account request was sent.' };
  try {
    const key = crypto.createPrivateKey(normalizePem(pem));
    if (key.asymmetricKeyType !== 'ed25519') return { status: 'invalid_credentials', message: 'The GitHub demo private key is not Ed25519; no account request was sent.' };
  } catch { return { status: 'invalid_credentials', message: 'The GitHub demo private key could not be parsed; no account request was sent.' }; }
  if (rotated !== true) return { status: 'rotation_unconfirmed', message: 'The owner-configured rotation marker is absent; no signed account request was sent. Set KALSHI_DEMO_KEY_ROTATED=1 only after revoking the disclosed key and configuring its replacement. The marker is an owner assertion, not independent proof of rotation.' };
  return { status: 'ready', message: 'A format-valid demo key and owner assertion of rotation are present; the marker is not independent proof and the exchange has not yet authenticated the key.' };
}
export function validateBase(value) {
  if (!BASES.includes(value)) throw new Error('Only the two official Kalshi DEMO REST hosts are permitted.');
  return value;
}
export function signature(pem, timestamp, method, pathname) {
  const key = crypto.createPrivateKey(normalizePem(pem));
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 private key.');
  return crypto.sign(null, Buffer.from(`${timestamp}${method}${pathname.split('?')[0]}`, 'utf8'), key).toString('base64');
}
export function createClient({ keyId = '', pem = '', rotated = false, execute = false, base = DEMO, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  validateBase(base);
  if (keyId || pem) {
    const credential = credentialStatus({ keyId, pem, rotated });
    if (credential.status !== 'ready') throw new Error(`Authenticated client blocked: ${credential.message}`);
  }
  return async function request(path, { method = 'GET', body } = {}) {
    if (method !== 'GET' && execute !== true) throw new Error('Demo writes are disabled unless execution is explicitly armed.');
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('://')) throw new Error('Invalid API path.');
    const url = new URL(base + path);
    if (url.origin !== new URL(base).origin || !url.pathname.startsWith('/trade-api/v2/')) throw new Error('Non-demo URL rejected.');
    const timestamp = String(now());
    const headers = { Accept: 'application/json' };
    if (keyId && pem) {
      headers['KALSHI-ACCESS-KEY'] = keyId;
      headers['KALSHI-ACCESS-TIMESTAMP'] = timestamp;
      headers['KALSHI-ACCESS-SIGNATURE'] = signature(pem, timestamp, method, url.pathname);
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetchImpl(url.toString(), { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000) });
    const raw = await res.text();
    let json = {};
    try { json = raw ? JSON.parse(raw) : {}; } catch { json = {}; }
    if (!res.ok) {
      const code = (json && (json.code || (json.error && json.error.code))) || null;
      const e = new Error(`Kalshi HTTP ${res.status}${typeof code === 'string' ? ` (${code.slice(0, 80)})` : ''}`);
      e.status = res.status; e.code = code; throw e;
    }
    return json;
  };
}

function safeId(value) { return typeof value === 'string' ? value : null; }
export function hashId(value) { return typeof value === 'string' ? crypto.createHash('sha256').update(value).digest('hex').slice(0, 16) : null; }
export function publicOrderId(value) { return hashId(value); }
export function clientId(ticker, side, day) { return `lab-${day}-${hashId(`${ticker}:${side}`)}`; }
export function dateKey(now) { return new Date(now).toISOString().slice(0, 10); }
export function attemptedToday(state, now) { return (Array.isArray(state && state.attempts) ? state.attempts : []).filter(a => a && a.day === dateKey(now)).length; }
export function selectCandidate(alerts, markets, now, excluded = []) { return executionCandidate(alerts, markets, now, excluded); }

function level(rows) {
  const clean = (Array.isArray(rows) ? rows : []).map(x => Array.isArray(x) ? { price: finite(x[0]), quantity: finite(x[1]) } : null).filter(x => x && x.price !== null && x.quantity !== null && x.price > 0 && x.price < 1 && x.quantity > 0);
  return clean.sort((a, b) => b.price - a.price)[0] || null;
}
function cents(value) {
  const n = finite(value);
  return n === null ? null : Math.round(n * 100);
}
export function orderQuote(candidate, market, book) {
  if (!candidate || !TOPICS.has(candidate.topic) || !['yes', 'no'].includes(candidate.side)) return { ok: false, reason: 'invalid_candidate' };
  if (!market || market.ticker !== candidate.ticker || market.event_ticker !== candidate.event_ticker || market.market_type !== 'binary' || !['active', 'open'].includes(market.status) || market.result) return { ok: false, reason: 'market_not_open_binary' };
  if (market.mve_collection_ticker || market.is_provisional) return { ok: false, reason: 'multivariate_or_provisional_market_excluded' };
  const yes = level(book && book.orderbook_fp && book.orderbook_fp.yes_dollars), no = level(book && book.orderbook_fp && book.orderbook_fp.no_dollars);
  if (!yes || !no) return { ok: false, reason: 'two_sided_book_required' };
  const yesBid = cents(yes.price), noBid = cents(no.price), yesAsk = 100 - noBid;
  if (yesBid === null || noBid === null || yesAsk - yesBid < 0 || yesAsk - yesBid > Math.round(POLICY.maxSpread * 100)) return { ok: false, reason: 'spread_exceeds_policy_or_crossed' };
  if (Math.abs(yes.price * 100 - yesBid) > 0.0001 || Math.abs(no.price * 100 - noBid) > 0.0001) return { ok: false, reason: 'non_cent_price_grid' };
  const buy = candidate.side === 'yes';
  const chosen = buy ? no : yes, orderPrice = buy ? yesAsk : yesBid;
  const outcomePrice = buy ? yesAsk : 100 - yesBid;
  if (chosen.quantity < POLICY.contracts) return { ok: false, reason: 'insufficient_orderbook_quantity' };
  if (outcomePrice < Math.round(POLICY.minPrice * 100) || outcomePrice > Math.round(POLICY.maxPrice * 100)) return { ok: false, reason: 'outcome_price_outside_policy' };
  if (orderPrice <= 0 || orderPrice >= 100) return { ok: false, reason: 'invalid_order_price' };
  if (outcomePrice / 100 + POLICY.feeReserve > POLICY.maxOrderDollars) return { ok: false, reason: 'order_cap_exceeded' };
  return { ok: true, side: buy ? 'bid' : 'ask', orderPrice: orderPrice / 100, outcomePrice: outcomePrice / 100, quantity: chosen.quantity, spread: (yesAsk - yesBid) / 100, source: `${DEMO}/markets/${encodeURIComponent(candidate.ticker)}/orderbook` };
}
export function buildOrder(candidate, quote, now) {
  if (!quote || !quote.ok) throw new Error('No valid quote for order.');
  return { ticker: candidate.ticker, side: quote.side, count: String(POLICY.contracts), price: quote.orderPrice.toFixed(4), time_in_force: 'immediate_or_cancel', self_trade_prevention_type: 'taker_at_cross', client_order_id: clientId(candidate.ticker, candidate.side, dateKey(now)) };
}
function safeError(e) { return { status: e && e.status || null, code: typeof e?.code === 'string' ? e.code.slice(0, 80) : null, message: e && e.status ? `Kalshi HTTP ${e.status}` : 'Network, timeout, or malformed response; no retry of the order was attempted.' }; }
function filterFields(row, keys) { return Object.fromEntries(keys.map(k => [k, row && row[k] != null ? row[k] : null])); }
function safePositions(data) {
  return (Array.isArray(data && data.market_positions) ? data.market_positions : []).filter(p => p && typeof p.ticker === 'string').map(p => filterFields(p, ['ticker', 'position_fp', 'market_exposure_dollars', 'realized_pnl_dollars', 'fees_paid_dollars', 'last_updated_ts']));
}
function safeFills(data) {
  return (Array.isArray(data && data.fills) ? data.fills : []).filter(p => p && typeof p.ticker === 'string').map(p => ({ ...filterFields(p, ['ticker', 'outcome_side', 'book_side', 'count_fp', 'yes_price_dollars', 'no_price_dollars', 'fee_cost', 'created_time']), order_ref: publicOrderId(p.order_id), fill_ref: publicOrderId(p.fill_id || p.trade_id) }));
}
function safeBalance(data) { return filterFields(data, ['balance_dollars', 'portfolio_value_dollars', 'balance', 'portfolio_value', 'updated_ts']); }
function verified(now) { return { checked_at: new Date(now).toISOString() }; }
async function readPages(client, path, field, maxPages = 10) {
  const rows = [], seen = new Set(); let cursor = '', complete = true;
  for (let page = 0; page < maxPages; page++) {
    const separator = path.includes('?') ? '&' : '?';
    const data = await client(`${path}${cursor ? `${separator}cursor=${encodeURIComponent(cursor)}` : ''}`);
    if (!Array.isArray(data && data[field])) throw new Error('Incomplete paginated account response.');
    rows.push(...data[field]); cursor = typeof data.cursor === 'string' ? data.cursor : '';
    if (!cursor) return { rows, complete };
    if (seen.has(cursor)) { complete = false; break; }
    seen.add(cursor);
  }
  return { rows, complete: false };
}

const UNCERTAIN = new Set(['pending', 'unknown', 'accepted_unfilled_remaining', 'immediate_partial_remaining']);
async function reconcileUncertain(state, signed, now) {
  for (const attempt of state.attempts.filter(a => a && UNCERTAIN.has(a.status))) {
    const ticker = typeof attempt.ticker === 'string' ? attempt.ticker : ''; const client = typeof attempt.client_id === 'string' ? attempt.client_id : '';
    if (!ticker || !client) continue;
    const checked = Date.parse(attempt.checked_at); const min = Number.isFinite(checked) ? Math.max(0, Math.floor(checked / 1000) - 60) : 0;
    try {
      const page = await readPages(signed, `/portfolio/orders?ticker=${encodeURIComponent(ticker)}&min_ts=${min}&limit=100`, 'orders');
      const order = page.rows.find(o => o && o.client_order_id === client);
      if (!page.complete || !order) continue;
      const fill = finite(order.fill_count_fp), remaining = finite(order.remaining_count_fp);
      if (!['executed', 'canceled'].includes(order.status) || fill === null || remaining === null || remaining !== 0) continue;
      attempt.order_ref = publicOrderId(order.order_id); attempt.fill_count = fill; attempt.remaining_count = remaining; attempt.status = fill > 0 ? 'reconciled_fill' : 'reconciled_no_fill'; attempt.checked_at = new Date(now).toISOString();
    } catch (e) { state.errors.push({ field: 'order_reconciliation', ...safeError(e) }); }
  }
  return state.attempts.some(a => a && UNCERTAIN.has(a.status));
}

export async function runDemo({ keyId = '', pem = '', executionEnv = process.env, base = DEMO, fetchImpl = globalThis.fetch, now = Date.now, prior = {}, alerts = [], markets = [], snapshotAt = null, persist = () => {} } = {}) {
  const time = now();
  const { rotated, execute } = demoExecutionConfig(executionEnv);
  const credential = credentialStatus({ keyId, pem, rotated });
  const state = { schema: 1, status: credential.status === 'ready' ? 'read_only' : credential.status, checked_at: new Date(time).toISOString(), environment: 'demo', execution: execute && credential.status === 'ready' ? 'explicitly_armed' : 'disabled', credential: credential.status, message: credential.message, sources: { balance: SOURCES.balance, positions: SOURCES.positions, fills: SOURCES.fills, order: SOURCES.order, orderRead: SOURCES.orderRead, orderList: SOURCES.orderList, book: SOURCES.orderbook }, policy: POLICY, balance: null, positions: null, fills: null, attempts: Array.isArray(prior && prior.attempts) ? prior.attempts.slice(-100).map(a => a && typeof a === 'object' ? { ...a } : a) : [], errors: [], privacy: 'Only mock-demo account aggregates and ticker-level positions/fills; user IDs and raw order/fill IDs are not published.' };
  if (credential.status !== 'ready') return state;
  const client = createClient({ keyId, pem, rotated, execute, base, fetchImpl, now });
  const signed = async (path, options) => client(path, options);
  const read = async (path, field) => { try { const data = await signed(path); return data; } catch (e) { state.errors.push({ field, ...safeError(e) }); return null; } };
  const balance = await read('/portfolio/balance', 'balance');
  if (balance) state.balance = { ...safeBalance(balance), ...verified(time) };
  const positions = await readPages(signed, '/portfolio/positions?limit=100&count_filter=position', 'market_positions').catch(e => { state.errors.push({ field: 'positions', ...safeError(e) }); return null; });
  if (positions) state.positions = { rows: safePositions({ market_positions: positions.rows }), complete: positions.complete, ...verified(time) };
  const fills = await readPages(signed, '/portfolio/fills?limit=100', 'fills').catch(e => { state.errors.push({ field: 'fills', ...safeError(e) }); return null; });
  if (fills) state.fills = { rows: safeFills({ fills: fills.rows }), complete: fills.complete, ...verified(time) };
  if (!balance || !positions || !fills || !positions.complete || !fills.complete) { state.status = 'account_read_incomplete'; state.message = 'Account reads were incomplete; no order was sent.'; return state; }
  state.status = 'read_verified';
  if (await reconcileUncertain(state, signed, time)) { state.status = 'order_outcome_unknown'; state.message = 'A prior order remains uncertain; no additional order was sent. Reconciliation is read-only.'; return state; }
  if (!execute) { state.message = 'Account reads succeeded; order writes are explicitly disabled.'; return state; }
  if (attemptedToday(state, time) >= POLICY.maxOrdersPerDay) { state.status = 'daily_cap_reached'; state.message = 'The UTC daily attempt cap was reached; no additional order was sent.'; return state; }
  const age = snapshotAt == null ? null : time - snapshotAt * 1000;
  if (age === null || age < 0 || age > POLICY.maxAlertAgeMs) { state.status = 'no_fresh_snapshot'; state.message = 'No sufficiently fresh public collector snapshot; no order was sent.'; return state; }
  const excluded = state.attempts.filter(a => a && a.day === dateKey(time)).map(a => `${a.ticker}:${a.outcome_side}`);
  const candidate = selectCandidate(alerts, markets, time, excluded);
  if (!candidate) { state.status = 'no_eligible_alert'; state.message = 'No fresh, model-liked, in-scope binary alert eligible for a new attempt; no order was sent.'; return state; }
  let market, book;
  try { market = await signed(`/markets/${encodeURIComponent(candidate.ticker)}`); book = await signed(`/markets/${encodeURIComponent(candidate.ticker)}/orderbook?depth=10`); }
  catch (e) { state.errors.push({ field: 'fresh_market_or_book', ...safeError(e) }); state.status = 'quote_unavailable'; return state; }
  const m = market && market.market;
  const quote = orderQuote(candidate, m, book);
  if (!quote.ok) { state.status = 'quote_rejected'; state.message = `No order sent: ${quote.reason}.`; return state; }
  const close = m.close_time ? Date.parse(m.close_time) : NaN;
  if (!Number.isFinite(close) || close - time < 5 * 60000 || close - time > POLICY.maxHorizonDays * 86400000) { state.status = 'quote_rejected'; state.message = 'Market close time is missing or outside the 5-minute to 7-day execution horizon; no order sent.'; return state; }
  const cash = finite(balance.balance_dollars) ?? (finite(balance.balance) === null ? null : finite(balance.balance) / 100);
  if (cash === null || cash < quote.outcomePrice + POLICY.feeReserve) { state.status = 'insufficient_balance'; state.message = 'The account balance could not cover one contract plus the fee reserve; no order sent.'; return state; }
  const order = buildOrder(candidate, quote, time);
  const attempt = { day: dateKey(time), client_id: order.client_order_id, ticker: candidate.ticker, event_ticker: candidate.event_ticker, topic: candidate.topic, strategy: 'swing-reversion', outcome_side: candidate.side, order_side: order.side, price: order.price, count: POLICY.contracts, status: 'pending', checked_at: new Date(time).toISOString(), source: marketUrl(candidate.ticker), book_source: quote.source };
  state.attempts.push(attempt); state.status = 'order_pending'; state.message = 'The order is pending; an uncertain POST is never blindly retried.'; persist(state);
  try {
    const accepted = await signed('/portfolio/events/orders', { method: 'POST', body: order });
    const count = finite(accepted.fill_count), remaining = finite(accepted.remaining_count);
    if (!safeId(accepted.order_id) || count === null || remaining === null || count < 0 || remaining < 0 || count > POLICY.contracts || (accepted.client_order_id && accepted.client_order_id !== order.client_order_id)) throw new Error('Incomplete or inconsistent order acceptance response.');
    attempt.order_ref = publicOrderId(accepted.order_id); attempt.fill_count = count; attempt.remaining_count = remaining; attempt.average_fill_price = finite(accepted.average_fill_price); attempt.average_fee_paid = finite(accepted.average_fee_paid); attempt.status = remaining > 0 ? (count > 0 ? 'immediate_partial_remaining' : 'accepted_unfilled_remaining') : count > 0 ? 'immediate_fill_reported' : 'accepted_no_fill'; attempt.checked_at = new Date(now()).toISOString();
    state.status = remaining > 0 ? 'order_outcome_unknown' : count > 0 ? 'immediate_fill_reported' : 'accepted_no_fill'; state.message = remaining > 0 ? 'IOC response unexpectedly retained contracts; no further order was sent and reconciliation is required.' : 'Order response is recorded; an acceptance is not a fill unless fill_count is positive.';
  } catch (e) { attempt.status = e && e.status ? 'rejected' : 'unknown'; attempt.error = safeError(e); state.status = attempt.status === 'unknown' ? 'order_outcome_unknown' : 'order_rejected'; state.message = attempt.status === 'unknown' ? 'POST outcome is uncertain; never retry it automatically.' : 'The order was rejected; no retry was attempted.'; }
  const postFills = await readPages(signed, '/portfolio/fills?limit=100', 'fills').catch(e => { state.errors.push({ field: 'fills_after_order', ...safeError(e) }); return null; });
  if (postFills) state.fills = { rows: safeFills({ fills: postFills.rows }), complete: postFills.complete, ...verified(now()) };
  const postPositions = await readPages(signed, '/portfolio/positions?limit=100&count_filter=position', 'market_positions').catch(e => { state.errors.push({ field: 'positions_after_order', ...safeError(e) }); return null; });
  if (postPositions) state.positions = { rows: safePositions({ market_positions: postPositions.rows }), complete: postPositions.complete, ...verified(now()) };
  return state;
}
