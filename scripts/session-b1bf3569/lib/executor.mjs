// Session b1bf3569 — authenticated Kalshi DEMO perps executor. FAIL-CLOSED.
//
// It does nothing unless ALL of these hold:
//   1. KALSHI_DEMO_KEY_ID and KALSHI_DEMO_PRIVATE_KEY are present in the environment
//      (GitHub Actions secrets; never read from files, inputs, URLs or the repository);
//   2. KALSHI_DEMO_KEY_ROTATED == '1' (repo convention: a key that was pasted into a chat is
//      treated as exposed and must be replaced before anything is signed);
//   3. for ORDERS only: KALSHI_DEMO_EXECUTION == '1' and control.json demo_execution === true.
// Only DEMO hosts are reachable (assertDemoUrl), only allowlisted paths are signed, orders are
// immediate-or-cancel limit orders with client_order_id prefix "b1bf-", inside hard limits.
// Signing follows https://docs.kalshi.com/getting_started/api_keys (pinned in probe/).
import crypto from 'node:crypto';
import { API_ROOT, CLIENT_ORDER_PREFIX, DEMO_BASE, assertDemoUrl, num, redact, round } from './core.mjs';

export const EXEC_LIMITS = Object.freeze({
  order_notional_usd: 25,       // per order
  max_gross_usd: 500,           // sum of |position| x mark across the account after the order
  max_orders_per_cycle: 10,
  max_orders_per_day: 100,
  max_price_slip: 0.01,         // IOC limit at most 1% through the touch
});

const READ_PATHS = Object.freeze([
  '/margin/enabled', '/margin/balance', '/margin/positions', '/margin/fills', '/margin/orders',
  '/margin/fee_tiers', '/margin/funding_history', '/margin/risk', '/account/limits/perps', '/portfolio/balance',
]);
const WRITE_PATHS = Object.freeze(['/margin/orders']); // POST create only; DELETE /margin/orders/{id} for own orders

/** Decide what the executor may do. Returns booleans and reason codes only — never key material. */
export function executorMode(env = process.env, control = {}) {
  const hasId = typeof env.KALSHI_DEMO_KEY_ID === 'string' && env.KALSHI_DEMO_KEY_ID.trim().length > 0;
  const hasKey = typeof env.KALSHI_DEMO_PRIVATE_KEY === 'string' && env.KALSHI_DEMO_PRIVATE_KEY.trim().length > 0;
  const rotated = env.KALSHI_DEMO_KEY_ROTATED === '1';
  const execVar = env.KALSHI_DEMO_EXECUTION === '1';
  const execControl = control.demo_execution === true;
  const base = { key_id_present: hasId, private_key_present: hasKey, rotated_flag: rotated, execution_var: execVar, execution_control: execControl };
  if (!hasId || !hasKey) return { ...base, mode: 'off', code: 'EXEC_BLOCKED_NO_CREDENTIALS' };
  if (!rotated) return { ...base, mode: 'off', code: 'EXEC_BLOCKED_NOT_ROTATED' };
  if (!execVar || !execControl) return { ...base, mode: 'read', code: 'EXEC_BLOCKED_SWITCH_OFF' };
  return { ...base, mode: 'trade', code: null };
}

/** KALSHI-ACCESS-* headers. message = timestamp_ms + METHOD + path (from /trade-api/v2, no query). */
export function signHeaders({ keyId, privateKeyPem, method, path, timestampMs = Date.now() }) {
  if (path.includes('?')) throw new Error('sign the path without its query string');
  if (!path.startsWith(`${API_ROOT}/`)) throw new Error('signed path must start at the API root');
  const key = crypto.createPrivateKey(privateKeyPem);
  const msg = Buffer.from(`${timestampMs}${method.toUpperCase()}${path}`);
  let sig;
  if (key.asymmetricKeyType === 'ed25519') sig = crypto.sign(null, msg, key);
  else if (key.asymmetricKeyType === 'rsa' || key.asymmetricKeyType === 'rsa-pss') sig = crypto.sign('sha256', msg, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST });
  else throw new Error('unsupported key type');
  return { 'KALSHI-ACCESS-KEY': keyId, 'KALSHI-ACCESS-TIMESTAMP': String(timestampMs), 'KALSHI-ACCESS-SIGNATURE': sig.toString('base64') };
}

const fixed = (x, dp) => Number(x).toFixed(dp);

/** Build and validate one IOC limit order. Throws on anything outside the limits. */
export function buildOrder({ market, side, qty, limitPrice, reduceOnly = false, tag, limits = EXEC_LIMITS }) {
  const ticker = market?.ticker;
  if (!ticker || !/^KX[A-Z0-9-]+$/.test(ticker)) throw new Error('bad ticker');
  if (side !== 'bid' && side !== 'ask') throw new Error('side must be bid or ask');
  const tick = num(market.tick_size) ?? 0.0001;
  const px = Math.round(limitPrice / tick) * tick;
  if (!(px > 0)) throw new Error('bad price');
  const step = market.fractional_trading_enabled ? 0.01 : 1;
  const q = Math.round(qty / step) * step;
  const minq = num(market.minimum_quantity) ?? step;
  if (!(q >= minq)) throw new Error('quantity below the market minimum');
  if (!reduceOnly && q * px > limits.order_notional_usd * 1.02) throw new Error(`order notional ${round(q * px, 2)} exceeds ${limits.order_notional_usd}`);
  const cid = `${CLIENT_ORDER_PREFIX}${String(tag || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40)}-${crypto.randomUUID().slice(0, 8)}`;
  const body = {
    ticker, client_order_id: cid, side, count: fixed(q, 2), price: fixed(px, 4),
    time_in_force: 'immediate_or_cancel', self_trade_prevention_type: 'taker_at_cross',
  };
  if (reduceOnly) body.reduce_only = true;
  return body;
}

export function createExecutor({ env = process.env, control = {}, fetchImpl = globalThis.fetch, base = DEMO_BASE, now = () => Date.now() } = {}) {
  const mode = executorMode(env, control);
  const counters = { signed_requests: 0, orders_sent: 0, orders_rejected: 0 };

  async function signed(method, pathname, { query, body } = {}) {
    if (mode.mode === 'off') throw new Error(mode.code);
    const isRead = method === 'GET' && READ_PATHS.includes(pathname);
    const isCreate = method === 'POST' && WRITE_PATHS.includes(pathname);
    const isCancel = method === 'DELETE' && /^\/margin\/orders\/[A-Za-z0-9-]{8,64}$/.test(pathname);
    if (!isRead && !isCreate && !isCancel) throw new Error(`refused: ${method} ${pathname} is not on the executor allowlist`);
    if ((isCreate || isCancel) && mode.mode !== 'trade') throw new Error(mode.code || 'EXEC_BLOCKED_SWITCH_OFF');
    if (isCreate && !String(body?.client_order_id || '').startsWith(CLIENT_ORDER_PREFIX)) throw new Error('refused: client_order_id without the session prefix');
    const u = new URL(base + pathname);
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    assertDemoUrl(u);
    const headers = { accept: 'application/json', ...signHeaders({ keyId: env.KALSHI_DEMO_KEY_ID.trim(), privateKeyPem: env.KALSHI_DEMO_PRIVATE_KEY, method, path: u.pathname, timestampMs: now() }) };
    if (body) headers['content-type'] = 'application/json';
    counters.signed_requests += 1;
    let res; let text = '';
    try {
      res = await fetchImpl(u, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
      text = await res.text();
    } catch (err) {
      return { ok: false, status: 0, code: 'network_error', message: redact(err?.message || err).slice(0, 160) };
    }
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    if (!res.ok) return { ok: false, status: res.status, code: json?.error?.code || json?.code || null, message: redact(json?.error?.message || json?.message || text).slice(0, 200) };
    return { ok: true, status: res.status, json };
  }

  /** Read-only account view with whitelisted fields only (no identifiers). */
  async function account() {
    if (mode.mode === 'off') return { available: false, code: mode.code };
    const out = { available: true, fetched_at: new Date(now()).toISOString(), errors: [] };
    const take = async (name, path, query, pick) => {
      const r = await signed('GET', path, { query });
      if (!r.ok) { out.errors.push({ surface: name, status: r.status, code: r.code }); return null; }
      return pick(r.json || {});
    };
    out.margin_enabled = await take('enabled', '/margin/enabled', null, (j) => j.enabled === true);
    out.balance = await take('balance', '/margin/balance', { compute_available_balance: true }, (j) => ({
      settled_funds: num(j.settled_funds),
      subaccounts: (j.subaccount_balances || []).map((s) => ({ subaccount: s.subaccount, account_equity: num(s.account_equity), position_value: num(s.position_value), initial_margin: num(s.initial_margin), maintenance_margin: num(s.maintenance_margin), available_balance: num(s.available_balance) })),
    }));
    out.positions = await take('positions', '/margin/positions', null, (j) => (j.positions || []).map((p) => ({ ticker: p.market_ticker, position: num(p.position), entry_price: num(p.entry_price), unrealized_pnl: num(p.unrealized_pnl), fees: num(p.fees), subaccount: p.subaccount })));
    out.fee_tiers = await take('fee_tiers', '/margin/fee_tiers', null, (j) => {
      const tk = Object.values(j.taker_fee_rates || {}); const mk = Object.values(j.maker_fee_rates || {});
      const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
      return { markets: tk.length, taker_median: med(tk), taker_min: tk.length ? Math.min(...tk) : null, taker_max: tk.length ? Math.max(...tk) : null, maker_median: med(mk) };
    });
    out.limits = await take('limits', '/account/limits/perps', null, (j) => ({ usage_tier: j.usage_tier ?? null, read: j.read ?? null, write: j.write ?? null }));
    return out;
  }

  /** Recent funding rows for own positions — the only way to verify the funding sign convention. */
  async function fundingHistory() {
    if (mode.mode === 'off') return null;
    const r = await signed('GET', '/margin/funding_history');
    if (!r.ok) return { error: { status: r.status, code: r.code } };
    return (r.json?.funding_history || []).slice(0, 50).map((x) => ({ ticker: x.market_ticker, funding_time: x.funding_time, funding_rate: x.funding_rate, mark_price: num(x.mark_price), quantity: num(x.quantity), funding_amount: num(x.funding_amount) }));
  }

  /** Send one validated IOC order. Returns a sanitized result; never throws on exchange rejection. */
  async function placeOrder(order) {
    if (mode.mode !== 'trade') return { sent: false, code: mode.code || 'EXEC_BLOCKED_SWITCH_OFF' };
    const r = await signed('POST', '/margin/orders', { body: order });
    if (!r.ok) { counters.orders_rejected += 1; return { sent: true, accepted: false, status: r.status, code: r.code, message: r.message, client_order_id: order.client_order_id }; }
    counters.orders_sent += 1;
    const j = r.json || {};
    return { sent: true, accepted: true, status: r.status, client_order_id: order.client_order_id, fill_count: num(j.fill_count), remaining_count: num(j.remaining_count), average_fill_price: num(j.average_fill_price), average_fee_paid: num(j.average_fee_paid) };
  }

  return { mode, counters, account, fundingHistory, placeOrder, signed };
}

/** Mirror paper fills as small DEMO orders, inside the limits. Pure planning — no I/O. */
export function planMirrorOrders({ events, marketsByTicker, books, accountPositions = [], ordersToday = 0, limits = EXEC_LIMITS }) {
  const plan = []; const skipped = [];
  const gross = accountPositions.reduce((s, p) => s + Math.abs(p.position || 0) * (num(marketsByTicker[p.ticker]?.price) || p.entry_price || 0), 0);
  let grossAfter = gross; let n = 0;
  for (const e of events) {
    if (e.category !== 'ENTRY' && !(e.category === 'EXIT' && e.pnl)) continue;
    if (n >= limits.max_orders_per_cycle) { skipped.push({ trade_id: e.trade_id, limit: 'max_orders_per_cycle' }); continue; }
    if (ordersToday + n >= limits.max_orders_per_day) { skipped.push({ trade_id: e.trade_id, limit: 'max_orders_per_day' }); continue; }
    const m = marketsByTicker[e.ticker]; const book = books[e.ticker];
    if (!m || !book) { skipped.push({ trade_id: e.trade_id, limit: 'no_market_or_book' }); continue; }
    const isEntry = e.category === 'ENTRY';
    const buy = isEntry ? e.side === 'long' : e.side === 'short'; // an exit of a short buys back
    const touch = buy ? book.asks[0]?.[0] : book.bids[0]?.[0];
    if (!(touch > 0)) { skipped.push({ trade_id: e.trade_id, limit: 'no_touch' }); continue; }
    const step = m.fractional_trading_enabled ? 0.01 : 1;
    const qty = Math.floor(limits.order_notional_usd / touch / step + 1e-9) * step;
    if (!(qty >= (num(m.minimum_quantity) ?? step))) { skipped.push({ trade_id: e.trade_id, limit: 'below_minimum_quantity' }); continue; }
    if (isEntry && grossAfter + qty * touch > limits.max_gross_usd) { skipped.push({ trade_id: e.trade_id, limit: 'max_gross_usd' }); continue; }
    const limitPrice = buy ? touch * (1 + limits.max_price_slip) : touch * (1 - limits.max_price_slip);
    try {
      plan.push({ trade_id: e.trade_id, hyp: e.hyp, order: buildOrder({ market: m, side: buy ? 'bid' : 'ask', qty, limitPrice, reduceOnly: !isEntry, tag: `${e.hyp}-${isEntry ? 'in' : 'out'}`, limits }) });
      if (isEntry) grossAfter += qty * touch;
      n += 1;
    } catch (err) { skipped.push({ trade_id: e.trade_id, limit: String(err.message).slice(0, 80) }); }
  }
  return { plan, skipped, gross_before: round(gross, 2), gross_after: round(grossAfter, 2) };
}
