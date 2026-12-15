import {
  DEMO_BASE, EXPERIMENT_ID, LIMITS, PREREGISTRATION_SHA256, SOURCES, bookSource, candleSource,
  evaluateFreshMarket, inspectConfirmedHourly, marketSource, num, prepareUniverse, publicOrder,
  publicPaper, reconcileFillTotals, resolutionPnl, round, seriesOf,
} from './core.mjs';

const ARTIFACT_ROOT = 'https://raw.githubusercontent.com/itchywonton558-del/Zencoryx1/main/docs/terminal/data';
const FINAL = new Set(['finalized']);
const WORKING = new Set(['resting', 'pending', 'accepted', 'open']);
const UNCERTAIN = new Set(['submitting', 'reconcile_required', 'accepted', 'resting']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const envOf = (env, key) => String(typeof env === 'function' ? env(key) || '' : env?.[key] || '').trim();

class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

function cors(req) {
  const origin = req.headers.get('origin') || '';
  const allowed = !origin || origin === 'https://itchywonton558-del.github.io' ||
    /^https:\/\/zencoryx(?:1-kalshi-relay|-kalshi-demo)(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.e2b\.app$/i.test(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
  if (!allowed) return null;
  return {
    ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'content-type,x-autopilot-key', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  };
}
const reply = (req, status, body) => {
  const headers = cors(req);
  return headers ? new Response(status === 204 ? null : JSON.stringify(body), { status, headers }) :
    Response.json({ error: { code: 'origin_not_allowed' } }, { status: 403 });
};

async function signerFromEnv(env, now = () => Date.now()) {
  const keyId = envOf(env, 'KALSHI_KEY_ID');
  const raw = envOf(env, 'KALSHI_PRIVATE_KEY_PEM') || envOf(env, 'KALSHI_PRIVATE_KEY');
  if (!keyId || !raw) throw new HttpError(503, 'signing_not_configured', 'Demo signing credentials are not configured.');
  const pem = raw.replace(/\\n/g, '\n').trim();
  const wrapped = pem.includes('BEGIN') ? pem : `-----BEGIN PRIVATE KEY-----\n${pem}\n-----END PRIVATE KEY-----`;
  if (!wrapped.includes('BEGIN PRIVATE KEY')) throw new HttpError(503, 'unsupported_signing_key', 'PKCS8 Ed25519 key required.');
  const bytes = Uint8Array.from(atob(wrapped.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  let key;
  try { key = await crypto.subtle.importKey('pkcs8', bytes, { name: 'Ed25519' }, false, ['sign']); }
  catch { throw new HttpError(503, 'invalid_signing_key', 'Demo signing key could not be imported.'); }
  return async (method, apiPath) => {
    const timestamp = String(now());
    const signature = await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(timestamp + method.toUpperCase() + apiPath));
    let binary = ''; for (const b of new Uint8Array(signature)) binary += String.fromCharCode(b);
    return { 'KALSHI-ACCESS-KEY': keyId, 'KALSHI-ACCESS-TIMESTAMP': timestamp, 'KALSHI-ACCESS-SIGNATURE': btoa(binary) };
  };
}

async function kalshi(fetcher, path, { method = 'GET', body, sign, retries = 1 } = {}) {
  if (!String(path).startsWith('/') || String(path).startsWith('//')) throw new Error('demo_path_guard');
  const url = new URL(DEMO_BASE + path);
  if (url.origin !== new URL(DEMO_BASE).origin || !url.pathname.startsWith('/trade-api/v2/')) throw new Error('demo_host_or_path_guard');
  const headers = { Accept: 'application/json', ...(sign ? await sign(method, url.pathname) : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
  const started = Date.now();
  try {
    const response = await fetcher(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000) });
    const text = await response.text();
    let data; try { data = JSON.parse(text); } catch { data = { error: 'non_json_upstream' }; }
    if (method === 'GET' && retries > 0 && [429, 500, 502, 503, 504].includes(response.status)) {
      const retryAfter = num(response.headers.get('retry-after'));
      await sleep(Math.min(750, Math.max(100, (retryAfter || 0.25) * 1000)));
      return kalshi(fetcher, path, { method, sign, retries: retries - 1 });
    }
    return { status: response.status, ok: response.ok, data, ms: Date.now() - started };
  } catch (error) {
    if (method === 'GET' && retries > 0) { await sleep(200); return kalshi(fetcher, path, { method, sign, retries: retries - 1 }); }
    return { status: 0, ok: false, data: { error: 'network_or_timeout', message: String(error?.name || 'fetch_failed') }, ms: Date.now() - started };
  }
}

async function fetchArtifact(fetcher, filename) {
  if (!['live-markets.json', 'live-contracts.json'].includes(filename)) throw new Error('artifact_name_guard');
  const url = `${ARTIFACT_ROOT}/${filename}`;
  try {
    const response = await fetcher(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return { status: response.status, ok: false };
    const text = await response.text();
    if (text.length > 12_000_000) return { status: 502, ok: false };
    return { status: response.status, ok: true, data: JSON.parse(text) };
  } catch { return { status: 0, ok: false }; }
}

export function createRestStore({ env, fetcher }) {
  const root = envOf(env, 'SUPABASE_URL').replace(/\/+$/, ''), serviceKey = envOf(env, 'SUPABASE_SERVICE_ROLE_KEY');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(root) || !serviceKey) throw new Error('supabase_store_not_configured');
  const call = async (path, { method = 'GET', body, prefer } = {}) => {
    const response = await fetcher(`${root}/rest/v1/${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(prefer ? { Prefer: prefer } : {}) },
      signal: AbortSignal.timeout(12_000),
    });
    const text = await response.text();
    let data; try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!response.ok) throw new Error(`store_${response.status}:${String(data?.code || data?.message || 'request_failed').slice(0, 100)}`);
    return data;
  };
  return {
    all: (table, query = '') => call(`${table}${query ? `?${query}` : ''}`),
    rpc: (name, body) => call(`rpc/${name}`, { method: 'POST', body }),
    insert: (table, rows, ignore = true) => rows.length ? call(table, { method: 'POST', body: rows, prefer: `${ignore ? 'resolution=ignore-duplicates,' : ''}return=minimal` }) : Promise.resolve(),
    upsert: (table, rows, conflict) => rows.length ? call(`${table}?on_conflict=${encodeURIComponent(conflict)}`, { method: 'POST', body: rows, prefer: 'resolution=merge-duplicates,return=minimal' }) : Promise.resolve(),
    patch: (table, query, body) => call(`${table}?${query}`, { method: 'PATCH', body, prefer: 'return=minimal' }),
  };
}

async function mapLimit(rows, limit, fn) {
  const out = new Array(rows.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, rows.length) }, async () => {
    while (next < rows.length) { const i = next++; out[i] = await fn(rows[i], i); }
  }));
  return out;
}

async function readAccount(fetcher, sign) {
  const paths = ['/portfolio/balance', '/portfolio/positions?limit=100&count_filter=position', '/portfolio/orders?limit=200', '/portfolio/fills?limit=200', '/portfolio/settlements?limit=100'];
  const results = [];
  for (const path of paths) {
    const r = await kalshi(fetcher, path, { sign, retries: 1 });
    if (!r.ok) throw new HttpError(502, 'account_read_failed', `Signed account read failed (${r.status || 'network'}).`);
    results.push(r.data);
  }
  return { balance: results[0], positions: results[1].market_positions || [], orders: results[2].orders || [], fills: results[3].fills || [], settlements: results[4].settlements || [] };
}

async function fetchMarketAndBook(fetcher, meta, observedAtMs = Date.now()) {
  const [m, b] = await Promise.all([
    kalshi(fetcher, `/markets/${encodeURIComponent(meta.ticker)}`),
    kalshi(fetcher, `/markets/${encodeURIComponent(meta.ticker)}/orderbook?depth=10`),
  ]);
  const observedAt = observedAtMs;
  if (!m.ok || !b.ok || m.data?.market?.ticker !== meta.ticker) return { error: `fresh_market_or_book_http_${m.status || b.status}`, observedAt };
  return { market: m.data.market, book: b.data, observedAt };
}

async function settleMarkets(fetcher, tickers) {
  const unique = [...new Set(tickers.filter(Boolean))].slice(0, 100);
  if (!unique.length) return new Map();
  const r = await kalshi(fetcher, `/markets?tickers=${encodeURIComponent(unique.join(','))}&limit=100`);
  if (!r.ok) return new Map();
  return new Map((r.data.markets || []).map((m) => [m.ticker, m]));
}

async function reconcileExisting({ store, fetcher, sign, account: suppliedAccount = null }) {
  const rows = await store.all('demo_autopilot_orders', 'select=*&order=created_at.desc&limit=100');
  const active = rows.filter((r) => UNCERTAIN.has(r.status) || (num(r.fill_count) > 0 && !r.market_result));
  if (!active.length) return { checked: 0, uncertain: rows.filter((r) => UNCERTAIN.has(r.status)).length };
  const account = suppliedAccount || await readAccount(fetcher, sign);
  const markets = await settleMarkets(fetcher, active.map((r) => r.ticker));
  let uncertain = 0;
  for (const row of active) {
    const remote = account.orders.find((o) => (row.order_id && o.order_id === row.order_id) || o.client_order_id === row.client_order_id);
    if (!remote) {
      uncertain++;
      if (row.status !== 'reconcile_required') await store.patch('demo_autopilot_orders', `id=eq.${row.id}`, { status: 'reconcile_required', reconciliation_complete: false });
      continue;
    }
    const totals = reconcileFillTotals(row, remote, account.fills);
    const remoteStatus = String(remote.status || '').toLowerCase();
    const remaining = num(remote.remaining_count_fp ?? remote.remaining_count);
    const filled = totals && !totals.incomplete ? totals.contracts : (num(remote.fill_count_fp ?? remote.fill_count) || 0);
    const patch = {
      order_id: remote.order_id || row.order_id,
      response_payload: { status: remote.status, fill_count_fp: remote.fill_count_fp, remaining_count_fp: remote.remaining_count_fp, yes_price_dollars: remote.yes_price_dollars, no_price_dollars: remote.no_price_dollars },
      reconciled_at: new Date().toISOString(),
    };
    if (!totals || totals.incomplete) {
      Object.assign(patch, { status: 'reconcile_required', reconciliation_complete: false }); uncertain++;
    } else {
      Object.assign(patch, {
        status: filled > 0 ? (remoteStatus === 'canceled' || remaining === 0 && remoteStatus !== 'executed' ? 'partially_filled' : 'executed') : remoteStatus === 'canceled' ? 'canceled' : remoteStatus === 'executed' && filled === 0 ? 'canceled' : 'reconcile_required',
        fill_count: totals.contracts, gross_cost: totals.grossCost, fee_cost: totals.feeCost,
        average_fill_price: totals.averagePrice ?? null, reconciliation_complete: ['executed', 'canceled'].includes(remoteStatus),
      });
      if (!patch.reconciliation_complete) { patch.status = 'reconcile_required'; uncertain++; }
      if (Math.abs(num(row.cash_reconciliation_diff) || 0) > 0.00011) {
        Object.assign(patch, { status: 'reconcile_required', reconciliation_complete: false }); uncertain++;
      }
      const market = markets.get(row.ticker);
      const result = FINAL.has(String(market?.status || '').toLowerCase()) ? String(market?.result || '').toLowerCase() : '';
      if (filled > 0 && ['yes', 'no'].includes(result)) {
        const pnl = resolutionPnl(row.side, result, totals.contracts, totals.grossCost, totals.feeCost);
        Object.assign(patch, { status: 'settled', market_result: result, ...pnl && { payout: pnl.payout, realized_pnl: pnl.realizedPnl }, settled_at: market.settlement_ts || new Date().toISOString() });
      }
    }
    await store.patch('demo_autopilot_orders', `id=eq.${row.id}`, patch);
    if (patch.status === 'executed' || patch.status === 'partially_filled' || patch.status === 'settled') {
      await store.patch('demo_autopilot_signals', `signal_key=eq.${encodeURIComponent(row.signal_key)}`, { status: 'executed' });
    }
  }
  const stillUncertain = (await store.all('demo_autopilot_orders', 'status=in.(submitting,reconcile_required,accepted,resting)&select=id&limit=1')).length;
  return { checked: active.length, uncertain: stillUncertain };
}

async function settlePaper({ store, fetcher }) {
  const open = await store.all('demo_autopilot_paper_trades', 'status=eq.open&select=id,ticker,side,contracts,entry_price,entry_fee&limit=500');
  const markets = await settleMarkets(fetcher, open.map((r) => r.ticker));
  let settled = 0;
  for (const row of open) {
    const market = markets.get(row.ticker), result = FINAL.has(String(market?.status || '').toLowerCase()) ? String(market?.result || '').toLowerCase() : '';
    if (!['yes', 'no'].includes(result)) continue;
    const gross = round(num(row.entry_price) * num(row.contracts), 6);
    const pnl = resolutionPnl(row.side, result, num(row.contracts), gross, num(row.entry_fee));
    await store.patch('demo_autopilot_paper_trades', `id=eq.${row.id}`, { status: 'settled', market_result: result, payout: pnl.payout, net_pnl: pnl.realizedPnl, settled_at: market.settlement_ts || new Date().toISOString() });
    settled++;
  }
  return settled;
}

async function exposureConflict(fetcher, account, candidate) {
  const busy = new Map();
  for (const p of account.positions) if (Math.abs(num(p.position_fp) || 0) > 0) busy.set(p.ticker, null);
  for (const o of account.orders) if (WORKING.has(String(o.status || '').toLowerCase())) busy.set(o.ticker, null);
  if (busy.has(candidate.ticker)) return 'existing_ticker_exposure';
  await mapLimit([...busy.keys()], 4, async (ticker) => {
    const r = await kalshi(fetcher, `/markets/${encodeURIComponent(ticker)}`);
    if (r.ok && r.data.market?.event_ticker) busy.set(ticker, r.data.market.event_ticker);
    else busy.set(ticker, 'unknown');
  });
  if ([...busy.values()].includes(candidate.eventTicker)) return 'existing_event_exposure';
  if ([...busy.values()].includes('unknown')) return 'existing_exposure_event_unverified';
  return null;
}

function signalRow(candidate, status = 'eligible') {
  const raw = candidate.rawSwing;
  return {
    signal_key: raw.signalKey, ticker: raw.ticker, event_ticker: raw.eventTicker, series_ticker: raw.seriesTicker,
    topic: candidate.topic || raw.topic, bar_end_at: new Date(raw.barEnd * 1000).toISOString(),
    from_price: raw.from, to_price: raw.to, delta: raw.delta, status,
    model: candidate.model || { spread: candidate.quote?.spread ?? null }, rejection: candidate.error ? { code: candidate.error } : null,
    source_urls: [...(candidate.sources || []), candidate.candleUrl].filter(Boolean),
  };
}
const paperRow = (p) => ({
  signal_key: p.signalKey, arm: p.arm, ticker: p.ticker, event_ticker: p.eventTicker, topic: p.topic, side: p.side,
  contracts: p.contracts, bar_end_at: new Date(p.barEnd * 1000).toISOString(), entry_price: p.entryPrice,
  entry_fee: p.entryFee, cost: p.cost, delta: p.delta, spread: p.spread, net_edge: p.netEdge,
  model_prob_yes: p.modelProbYes, source_urls: p.sources,
});

async function executeCandidate({ candidate, candlePayload, owner, runId, store, fetcher, sign, now = () => Date.now() }) {
  const account = await readAccount(fetcher, sign);
  const balanceBefore = num(account.balance.balance_dollars);
  if (!(balanceBefore >= Math.max(10, candidate.reservedCost))) return { skipped: 'balance_guard' };
  const conflict = await exposureConflict(fetcher, account, candidate);
  if (conflict) return { skipped: conflict };
  // Re-read market + book after signed account calls; never submit the older scan quote.
  const fresh = await fetchMarketAndBook(fetcher, candidate, now());
  if (fresh.error) return { skipped: fresh.error };
  const nowMs = now();
  const latest = evaluateFreshMarket(candidate, fresh.market, fresh.book, candlePayload, nowMs, fresh.observedAt);
  if (latest.error || latest.signalKey !== candidate.signalKey) return { skipped: latest.error || 'signal_changed' };
  await store.patch('demo_autopilot_signals', `signal_key=eq.${encodeURIComponent(latest.signalKey)}`, { status: 'eligible', model: latest.model, rejection: null });
  const reservation = await store.rpc('demo_autopilot_reserve_order', {
    p_owner: owner, p_run_id: runId, p_signal_key: latest.signalKey, p_client_order_id: latest.clientOrderId,
    p_ticker: latest.ticker, p_event_ticker: latest.eventTicker, p_topic: latest.topic, p_side: latest.side,
    p_yes_price: Number(latest.order.price), p_side_price: latest.ask, p_cost_reserve: latest.reservedCost,
    p_payload: latest.order, p_model: latest.model, p_sources: [...latest.sources, latest.candleUrl],
  });
  if (!reservation?.reserved) return { skipped: reservation?.reason || 'reservation_failed' };
  if (now() - fresh.observedAt > LIMITS.freshMaxAgeMs) {
    await store.patch('demo_autopilot_orders', `id=eq.${reservation.id}`, { status: 'canceled', reconciliation_complete: true, evidence: { pre_submit_expired: true } });
    return { skipped: 'quote_expired_before_submit' };
  }
  const result = await kalshi(fetcher, '/portfolio/events/orders', { method: 'POST', body: latest.order, sign, retries: 0 });
  const basePatch = { balance_before: balanceBefore, submitted_at: new Date().toISOString() };
  if (!result.ok) {
    const definitive = [400, 401, 403, 404, 410, 422].includes(result.status);
    const status = definitive ? 'rejected' : 'reconcile_required';
    await store.patch('demo_autopilot_orders', `id=eq.${reservation.id}`, { ...basePatch, status, reconciliation_complete: definitive, response_payload: { http_status: result.status, code: result.data?.code || result.data?.error || 'upstream_rejected' } });
    return { submitted: false, status, ref: `Z902-${String(reservation.id).padStart(4, '0')}`, httpStatus: result.status };
  }
  await store.patch('demo_autopilot_orders', `id=eq.${reservation.id}`, { ...basePatch, status: 'accepted', order_id: result.data?.order?.order_id || result.data?.order_id || null, response_payload: { http_status: result.status, status: (result.data?.order || result.data)?.status || null } });
  try {
    const after = await readAccount(fetcher, sign);
    await store.patch('demo_autopilot_orders', `id=eq.${reservation.id}`, { balance_after: num(after.balance.balance_dollars), observed_cash_delta: round(num(after.balance.balance_dollars) - balanceBefore, 6) });
    const reconciled = await reconcileExisting({ store, fetcher, sign, account: after });
    const rows = await store.all('demo_autopilot_orders', `id=eq.${reservation.id}&select=*&limit=1`);
    const row = rows[0];
    if (row && row.gross_cost !== null && row.fee_cost !== null && row.observed_cash_delta !== null) {
      const expected = -(num(row.gross_cost) + num(row.fee_cost));
      const diff = round(num(row.observed_cash_delta) - expected, 6);
      await store.patch('demo_autopilot_orders', `id=eq.${reservation.id}`, { cash_reconciliation_diff: diff, ...(Math.abs(diff) > 0.00011 ? { status: 'reconcile_required', reconciliation_complete: false } : {}) });
    }
    const finalRow = (await store.all('demo_autopilot_orders', `id=eq.${reservation.id}&select=*&limit=1`))[0];
    return { submitted: true, order: publicOrder(finalRow), remainingUncertain: reconciled.uncertain };
  } catch (error) {
    await store.patch('demo_autopilot_orders', `id=eq.${reservation.id}`, { status: 'reconcile_required', reconciliation_complete: false });
    return { submitted: true, status: 'reconcile_required', ref: `Z902-${String(reservation.id).padStart(4, '0')}` };
  }
}

export async function runAutopilot({ env, fetcher = fetch, store, mode = 'auto', now = () => Date.now(), randomUUID = () => crypto.randomUUID() }) {
  const started = now(), owner = randomUUID(), runId = randomUUID();
  const claimed = await store.rpc('demo_autopilot_claim_job', { p_ttl_seconds: 90, p_owner: owner });
  if (!claimed) return { skipped: 'lease_active' };
  let summary;
  try {
    const control = (await store.all('demo_autopilot_control', 'select=*&limit=1'))[0];
    if (!control || control.preregistration_sha256 !== PREREGISTRATION_SHA256) throw new Error('preregistration_hash_mismatch');
    const sign = await signerFromEnv(env, now);
    const reconciliation = await reconcileExisting({ store, fetcher, sign });
    const paperSettled = await settlePaper({ store, fetcher });
    const [snapshot, contracts] = await Promise.all([
      fetchArtifact(fetcher, 'live-markets.json'),
      fetchArtifact(fetcher, 'live-contracts.json'),
    ]);
    if (!snapshot.ok || !contracts.ok) throw new Error(`actions_artifact_http_${snapshot.status || contracts.status}`);
    const state = (await store.all('demo_autopilot_state', 'key=eq.scan_cursor&select=value&limit=1'))[0]?.value || { cursor: 0 };
    const batch = prepareUniverse(snapshot.data, contracts.data, now(), num(state.cursor) || 0);
    const knownSignals = new Set((await store.all('demo_autopilot_signals', `detected_at=gte.${encodeURIComponent(new Date(now() - 3 * 3600_000).toISOString())}&select=signal_key&limit=1000`)).map((r) => r.signal_key));
    const h1aEvents = new Set((await store.all('demo_autopilot_paper_trades', 'arm=eq.h1a_filtered_fade&select=event_ticker&limit=2000')).map((r) => r.event_ticker));
    const signals = [], papers = [], candidates = new Map(), candleBySignal = new Map(), errors = [];
    await mapLimit(batch.markets, 2, async (meta) => {
      if (now() - started > 45_000) return;
      const series = seriesOf(meta), end = Math.floor(now() / 1000) + 60, start = end - 36 * 3600;
      const candles = await kalshi(fetcher, `/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(meta.ticker)}/candlesticks?start_ts=${start}&end_ts=${end}&period_interval=60`);
      if (!candles.ok) { errors.push({ ticker: meta.ticker, code: `candles_${candles.status}` }); return; }
      const inspected = inspectConfirmedHourly(meta, candles.data, now());
      if (!inspected.rawSwing || knownSignals.has(inspected.rawSwing.signalKey)) return;
      const fresh = await fetchMarketAndBook(fetcher, meta, now());
      if (fresh.error) { errors.push({ ticker: meta.ticker, code: fresh.error }); return; }
      const evaluated = evaluateFreshMarket(meta, fresh.market, fresh.book, candles.data, now(), fresh.observedAt);
      signals.push(signalRow(evaluated, evaluated.error ? 'observed' : 'eligible'));
      for (const p of evaluated.paper || []) papers.push(paperRow(p));
      if (!evaluated.error && !h1aEvents.has(evaluated.eventTicker)) {
        candidates.set(evaluated.signalKey, evaluated); candleBySignal.set(evaluated.signalKey, candles.data);
      }
    });
    await store.insert('demo_autopilot_signals', signals);
    await store.insert('demo_autopilot_paper_trades', papers);
    await store.upsert('demo_autopilot_state', [{ key: 'scan_cursor', value: { cursor: batch.nextCursor, universe: batch.universe, artifact_generated_at: batch.generatedAt }, updated_at: new Date().toISOString() }], 'key');
    const ranked = [...candidates.values()].sort((a, b) => b.evaluation.netEdge - a.evaluation.netEdge || a.barEnd - b.barEnd || a.ticker.localeCompare(b.ticker));
    const mayExecute = mode !== 'observe' && control.execute_enabled && !control.kill_switch && envOf(env, 'Z902_ENABLE_ORDERS') === 'true' && reconciliation.uncertain === 0;
    let execution = { enabled: mayExecute, eligible: ranked.length };
    if (mayExecute && ranked.length) execution = { enabled: true, ...(await executeCandidate({ candidate: ranked[0], candlePayload: candleBySignal.get(ranked[0].signalKey), owner, runId, store, fetcher, sign, now })) };
    summary = {
      experiment: EXPERIMENT_ID, mode, execution_enabled: mayExecute, artifact_generated_at: batch.generatedAt,
      universe: batch.universe, scanned: batch.markets.length, new_swings: signals.length, paper_opened: papers.length,
      paper_settled: paperSettled, eligible: ranked.length, execution, reconciliation,
      errors: errors.slice(0, 10), duration_ms: now() - started, time: new Date().toISOString(),
    };
    await store.rpc('demo_autopilot_finish_job', { p_duration_ms: summary.duration_ms, p_error: null, p_metadata: summary, p_owner: owner });
    return summary;
  } catch (error) {
    const message = String(error?.message || 'autopilot_failed').replace(/[A-Za-z0-9_-]{80,}/g, '[redacted]').slice(0, 300);
    await store.rpc('demo_autopilot_finish_job', { p_duration_ms: now() - started, p_error: message, p_metadata: { phase: 'failed' }, p_owner: owner });
    throw error;
  }
}

function summarizePaper(rows) {
  return ['h1a_filtered_fade', 'unfiltered_fade', 'unfiltered_momentum'].map((arm) => {
    const all = rows.filter((r) => r.arm === arm), closed = all.filter((r) => r.net_pnl !== null);
    const cost = closed.reduce((s, r) => s + (num(r.cost) || 0), 0), pnl = round(closed.reduce((s, r) => s + num(r.net_pnl), 0), 6);
    return { arm, opened: all.length, settled: closed.length, independent_events: new Set(all.map((r) => r.event_ticker)).size,
      wins: closed.filter((r) => num(r.net_pnl) > 0).length, net_pnl: closed.length ? pnl : null,
      mean_pnl: closed.length ? round(pnl / closed.length, 6) : null, roi: cost > 0 ? round(pnl / cost, 6) : null,
      efficacy_gate: 'insufficient_until_14_days_and_200_resolved_event_clusters' };
  });
}

async function publicSnapshot(store) {
  const [control, jobs, signals, orders, paper, accounts, state] = await Promise.all([
    store.all('demo_autopilot_control', 'select=execute_enabled,kill_switch,preregistration_sha256,preregistration_commit,registered_at,pilot_ends_at&limit=1'),
    store.all('demo_autopilot_jobs', 'select=last_started_at,last_success_at,last_duration_ms,run_count,metadata&limit=1'),
    store.all('demo_autopilot_signals', 'select=signal_key,ticker,event_ticker,topic,bar_end_at,detected_at,from_price,to_price,delta,status,model,rejection,source_urls&order=detected_at.desc&limit=100'),
    store.all('demo_autopilot_orders', 'select=*&order=created_at.desc&limit=50'),
    store.all('demo_autopilot_paper_trades', 'select=*&order=opened_at.desc&limit=2000'),
    store.all('z7_account_snapshots', 'select=captured_at,balance_dollars,portfolio_value_dollars,positions_payload&order=captured_at.desc&limit=1').catch(() => []),
    store.all('demo_autopilot_state', 'key=eq.scan_cursor&select=value,updated_at&limit=1'),
  ]);
  const accountRow = accounts[0], positions = Array.isArray(accountRow?.positions_payload?.market_positions) ? accountRow.positions_payload.market_positions : [];
  const publicOrders = orders.map(publicOrder), publicPapers = paper.map(publicPaper);
  return {
    meta: {
      experiment: EXPERIMENT_ID, demo: true, environment: 'Kalshi Demo — mock funds', generated_at: new Date().toISOString(),
      preregistration_sha256: PREREGISTRATION_SHA256, preregistration_url: 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/data/session-90276244/preregistration.json',
      evaluation_gate: { minimum_days: 14, minimum_resolved_event_clusters: 200, status: 'exploratory_insufficient_sample' },
      caveat: 'Execution pilot, paper controls and historical backtests are separate. No profitability is claimed. REST scan is bounded, not tick-complete.',
      sources: SOURCES,
    },
    control: control[0] || null, job: jobs[0] ? { ...jobs[0], metadata: undefined, last_summary: jobs[0].metadata ? { time: jobs[0].metadata.time, scanned: jobs[0].metadata.scanned, universe: jobs[0].metadata.universe, new_swings: jobs[0].metadata.new_swings, eligible: jobs[0].metadata.eligible, duration_ms: jobs[0].metadata.duration_ms } : null } : null,
    scan: state[0] || null,
    account: accountRow ? {
      connected: true, environment: 'demo', captured_at: accountRow.captured_at,
      balance_dollars: accountRow.balance_dollars, portfolio_value_dollars: accountRow.portfolio_value_dollars,
      positions_count: positions.length,
      positions: positions.slice(0, 20).map((p) => ({ ticker: p.ticker, position_fp: p.position_fp, market_exposure_dollars: p.market_exposure_dollars, realized_pnl_dollars: p.realized_pnl_dollars, fees_paid_dollars: p.fees_paid_dollars })),
      source: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
    } : { connected: false, environment: 'demo' },
    pilot: { orders: publicOrders, attempts: publicOrders.length, realized_pnl: round(publicOrders.reduce((s, o) => s + (num(o.realized_pnl) || 0), 0), 6), reserved_cost: round(publicOrders.reduce((s, o) => s + (num(o.cost_reserve) || 0), 0), 4) },
    paper_summary: summarizePaper(paper), signals, paper_trades: publicPapers.slice(0, 200),
  };
}

async function authorizeRun(req, store) {
  if (req.headers.get('origin')) throw new HttpError(403, 'server_only', 'Scheduled worker calls are server-to-server only.');
  const supplied = req.headers.get('x-autopilot-key') || '';
  const rows = await store.all('demo_autopilot_scheduler_tokens', 'singleton=is.true&select=token&limit=1');
  const expected = String(rows[0]?.token || '');
  if (!supplied || !expected || supplied.length !== expected.length) throw new HttpError(401, 'scheduler_unauthorized', 'Valid scheduler key required.');
  let diff = 0; for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) throw new HttpError(401, 'scheduler_unauthorized', 'Valid scheduler key required.');
}

export async function handleRequest(req, deps = {}) {
  if (req.method === 'OPTIONS') return reply(req, 204, {});
  const url = new URL(req.url), route = url.pathname.replace(/^.*\/demo-autopilot(?=\/|$)/, '').replace(/\/$/, '') || '/health';
  try {
    const env = deps.env || ((k) => globalThis.Deno?.env?.get(k));
    const fetcher = deps.fetcher || fetch;
    const store = deps.store || createRestStore({ env, fetcher });
    if (route === '/run') {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST.');
      await authorizeRun(req, store);
      let body = {}; try { body = await req.json(); } catch { body = {}; }
      const mode = ['auto', 'observe', 'execute'].includes(body?.mode) ? body.mode : 'auto';
      return reply(req, 200, await runAutopilot({ env, fetcher, store, mode, now: deps.now, randomUUID: deps.randomUUID }));
    }
    if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed', 'Use GET.');
    if (route === '/health') {
      const control = (await store.all('demo_autopilot_control', 'select=execute_enabled,kill_switch,preregistration_sha256,preregistration_commit,pilot_ends_at&limit=1'))[0];
      return reply(req, 200, { ok: control?.preregistration_sha256 === PREREGISTRATION_SHA256, service: 'zencoryx-demo-autopilot', version: 1,
        experiment: EXPERIMENT_ID, demo_only: true, public_order_endpoint: false, execution_enabled: Boolean(control?.execute_enabled && !control?.kill_switch && envOf(env, 'Z902_ENABLE_ORDERS') === 'true'),
        control_locked: !control?.execute_enabled, preregistration_sha256: PREREGISTRATION_SHA256, preregistration_commit: control?.preregistration_commit || null,
        persistence_configured: Boolean(envOf(env, 'SUPABASE_URL') && envOf(env, 'SUPABASE_SERVICE_ROLE_KEY')), time: new Date().toISOString() });
    }
    if (route === '/snapshot') return reply(req, 200, await publicSnapshot(store));
    throw new HttpError(404, 'not_found', 'Unknown route.');
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    return reply(req, status, { error: { code: error.code || 'internal_error', message: status === 500 ? 'Autopilot request failed; inspect fenced job metadata.' : error.message } });
  }
}

if (globalThis.Deno?.serve) globalThis.Deno.serve(handleRequest);
