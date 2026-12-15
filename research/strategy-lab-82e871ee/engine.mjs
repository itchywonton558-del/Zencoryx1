// Independent, deterministic Kalshi DEMO paper laboratory. No I/O, secrets or wall clock.
// Input market fields and orderbook semantics: https://docs.kalshi.com/api-reference/market/get-markets
// and https://docs.kalshi.com/api-reference/market/get-market-orderbook
export const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
export const TOPIC_LABELS = { gas: 'Gas prices', elections: 'Elections', culture: 'Culture', crypto: 'Crypto', golf: 'Golf' };
export const STRATEGIES = ['fade', 'follow'];
export const CONFIG = Object.freeze({ threshold: 0.10, contracts: 1, maxGap: 1800, maxSpread: 0.20, maxOpen: 10, maxPerEvent: 1, historyCap: 288, alertCap: 500, tradeCap: 2000, costs: [0, 0.01, 0.02, 0.05], minEvents: 200, minDays: 14, bootstrap: 1000, seed: 82_871_001 });
export const SOURCES = Object.freeze({
  environment: 'https://docs.kalshi.com/getting_started/api_environments', markets: 'https://docs.kalshi.com/api-reference/market/get-markets', events: 'https://docs.kalshi.com/api-reference/events/get-events', series: 'https://docs.kalshi.com/api-reference/market/get-series', orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook', candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks', lifecycle: 'https://docs.kalshi.com/getting_started/market_lifecycle', keys: 'https://docs.kalshi.com/getting_started/api_keys', auth: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests', order: 'https://docs.kalshi.com/api-reference/orders/create-order-v2', balance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance', positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions', fills: 'https://docs.kalshi.com/api-reference/portfolio/get-fills', websocket: 'https://docs.kalshi.com/websockets/websocket-connection', fees: 'https://help.kalshi.com/en/articles/13823805-fees', github: 'https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site', actions: 'https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow', vercel: 'https://vercel.com/docs/deployments', supabase: 'https://supabase.com/docs/guides/database/postgres/row-level-security', linear: 'https://linear.app/developers/graphql', notion: 'https://developers.notion.com/reference/intro', googleDocs: 'https://developers.google.com/workspace/docs/api/how-tos/overview', googleSheets: 'https://developers.google.com/workspace/sheets/api/guides/concepts',
});
export const API_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
export const ALT_BASE = 'https://demo-api.kalshi.co/trade-api/v2';
export const marketSource = (ticker) => `${API_BASE}/markets/${encodeURIComponent(ticker)}`;
export const eventSource = (ticker) => ticker ? `${API_BASE}/events/${encodeURIComponent(ticker)}` : null;
export const iso = (t) => typeof t === 'number' && Number.isFinite(t) ? new Date(t * 1000).toISOString() : null;
export function number(value) { if (value == null || value === '' || typeof value === 'boolean') return null; const n = Number(value); return Number.isFinite(n) ? n : null; }
export function round(value, places = 4) { if (value == null || !Number.isFinite(value)) return null; const p = 10 ** places; return Math.round((value + Number.EPSILON) * p) / p; }
export const interior = (n) => n != null && n > 0 && n < 1;
const cap = (list, item, n) => { list.push(item); if (list.length > n) list.splice(0, list.length - n); };

export function classifyTopic(event = {}) {
  const cat = String(event.category || '');
  const title = String(event.title || '');
  const series = String(event.series_ticker || event.seriesTicker || '');
  const ticker = String(event.event_ticker || event.eventTicker || '');
  const hay = `${title} ${series} ${ticker}`;
  if (/\bgolf\b|\bPGA\b|\bLPGA\b|\bmasters\b|ryder cup|open championship|liv golf/i.test(`${cat} ${title}`) || /^KX(PGATOUR|PGAPLAYOFF|PGAFUTURE|PGAR\d*LEAD|GOLF|MASTERS|LPGA|RYDER|OPENCHAMP)/i.test(series || ticker)) return 'golf';
  if (/\bcrypto\b|digital asset/i.test(cat) || /bitcoin|ethereum|solana|\bXRP\b|dogecoin|\bDOGE\b|crypto|stablecoin|blockchain|binance|cardano|chainlink|litecoin/i.test(title) || /^KX(BTC|ETH|SOL|XRP|DOGE)(?:$|[0-9_-]|PRICE|MAX|MIN|[DMWHQY](?:$|[0-9_-]))/i.test(series || ticker)) return 'crypto';
  if (/gasoline|gas prices?|pump price|national average gas|\bAAA\b gas|diesel price|\bpetrol\b|natural gas price/i.test(title) || /^KX(AAAGAS|GASOLINE|GASPRICE|GASPRICES|DIESEL|PETROL)(?:$|[A-Z0-9_-]*)/i.test(series || ticker)) return 'gas';
  if (/election|electoral|nominee|presidential|governor|mayoral|senate|congress|referendum|ballot|caucus|primary election|who will win.*president/i.test(title) || /\belections?\b/i.test(cat)) return 'elections';
  if (/entertain|culture|\bmedia\b|movies|music|television/i.test(cat) || /oscar|academy award|grammy|emmy|tony award|box office|\bmovie\b|\bfilm\b|\balbum\b|billboard|song of the year|celebrity|taylor swift|coachella|eurovision|netflix|streaming|tv series|rotten tomatoes|spotify/i.test(hay)) return 'culture';
  return null;
}

function bestBook(levels) {
  if (!Array.isArray(levels)) return null;
  let best = null;
  for (const row of levels) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const price = number(row[0]), count = number(row[1]);
    if (!interior(price) || count == null || count <= 0) continue;
    if (!best || price > best.price) best = { price, count };
  }
  return best;
}

export function normalizeMarket(raw, topic, observedAt, book = null) {
  if (!raw || !raw.ticker || !raw.event_ticker) return null;
  const yes = bestBook(book && book.orderbook_fp && book.orderbook_fp.yes_dollars);
  const no = bestBook(book && book.orderbook_fp && book.orderbook_fp.no_dollars);
  const levels = (rows) => Array.isArray(rows) ? rows.map((r) => Array.isArray(r) && r.length >= 2 ? { price: number(r[0]), count: number(r[1]) } : null).filter((r) => r && r.price != null && r.price >= 0 && r.price <= 1 && r.count != null && r.count > 0).sort((a, b) => b.price - a.price).slice(0, 10) : [];
  const rawBid = number(raw.yes_bid_dollars), rawAsk = number(raw.yes_ask_dollars);
  const rawNoBid = number(raw.no_bid_dollars), rawNoAsk = number(raw.no_ask_dollars);
  const yesBid = yes ? yes.price : (interior(rawBid) ? rawBid : null);
  const noBid = no ? no.price : (interior(rawNoBid) ? rawNoBid : null);
  const yesAsk = no ? round(1 - no.price) : (interior(rawAsk) ? rawAsk : (interior(rawNoBid) ? round(1 - rawNoBid) : null));
  const noAsk = yes ? round(1 - yes.price) : (interior(rawNoAsk) ? rawNoAsk : (interior(rawBid) ? round(1 - rawBid) : null));
  const last = number(raw.last_price_dollars), volume = number(raw.volume_fp), notional = number(raw.notional_value_dollars), volume24h = number(raw.volume_24h_fp), oi = number(raw.open_interest_fp);
  const spread = yesBid != null && yesAsk != null && yesAsk >= yesBid ? round(yesAsk - yesBid) : null;
  return { ticker: raw.ticker, eventTicker: raw.event_ticker, seriesTicker: raw.series_ticker || null, title: raw.title || '', eventTitle: raw.event_title || '', eventRankNotional: number(raw.event_rank_notional), topic, observedAt, marketUpdatedAt: raw.updated_time || null, status: String(raw.status || '').toLowerCase() || null, result: String(raw.result || '').toLowerCase() || null, settlementTs: raw.settlement_ts || null, closeTime: raw.close_time || null, last, yesBid, yesAsk, noBid, noAsk, yesBidSize: yes ? yes.count : null, noBidSize: no ? no.count : null, yesAskSize: no ? no.count : null, noAskSize: yes ? yes.count : null, spread, volume, volume24h, openInterest: oi, notional, volumeNotional: volume != null && notional != null ? round(volume * notional, 2) : null, estimatedTradedDollars: volume != null && last != null ? round(volume * last, 2) : null, book: Boolean(book && book.orderbook_fp), levels: { yes: levels(book && book.orderbook_fp && book.orderbook_fp.yes_dollars), no: levels(book && book.orderbook_fp && book.orderbook_fp.no_dollars) }, sourceUrl: marketSource(raw.ticker), orderbookUrl: `${marketSource(raw.ticker)}/orderbook?depth=10`, eventUrl: eventSource(raw.event_ticker) };
}

export function detectSwings(prev, cur, threshold = CONFIG.threshold) {
  if (!prev || !cur || prev.ticker !== cur.ticker) return [];
  const out = [];
  const add = (basis, from, to) => { const delta = round(to - from); if (Math.abs(delta) >= threshold - 1e-9) out.push({ id: `${cur.ticker}|${basis}|${cur.observedAt}`, ticker: cur.ticker, eventTicker: cur.eventTicker, topic: cur.topic, title: cur.title, ts: cur.observedAt, iso: iso(cur.observedAt), basis, from, to, delta, direction: delta > 0 ? 'up' : 'down', sourceUrl: cur.sourceUrl, eventUrl: cur.eventUrl }); };
  if (interior(prev.last) && interior(cur.last)) add('last_price', prev.last, cur.last);
  const mid = (m) => interior(m.yesBid) && interior(m.yesAsk) && m.yesAsk >= m.yesBid ? round((m.yesBid + m.yesAsk) / 2) : null;
  const p = mid(prev), c = mid(cur);
  if (p != null && c != null) add('quote_mid', p, c);
  return out;
}

export function modelScore(alert) {
  if (!alert || !interior(alert.to) || !alert.delta) return { candidate: false, side: null, edge: null, roi: null };
  const side = alert.delta > 0 ? 'no' : 'yes';
  const price = side === 'yes' ? alert.to : round(1 - alert.to);
  const fairYes = Math.max(0.01, Math.min(0.99, alert.to - 0.35 * alert.delta));
  const fairSide = side === 'yes' ? fairYes : 1 - fairYes;
  const edge = round(fairSide - price), roi = interior(price) ? round(edge / price) : null;
  return { candidate: Boolean(interior(price) && edge >= 0.05 - 1e-9 && roi >= 0.25 - 1e-9), side, edge, roi };
}

export function newState() { return { version: 1, runCount: 0, updatedAt: null, lastObs: {}, history: {}, tracked: {}, alerts: [], pending: [], positions: { fade: [], follow: [] }, closed: [], resolutions: [], skipped: [], runs: [], flags: [], account: { status: 'not_requested', orders: [] } }; }
const sideAsk = (m, side) => side === 'yes' ? m.yesAsk : m.noAsk;
const sideBid = (m, side) => side === 'yes' ? m.yesBid : m.noBid;
const askDepth = (m, side) => side === 'yes' ? m.yesAskSize : m.noAskSize;
const bidDepth = (m, side) => side === 'yes' ? m.yesBidSize : m.noBidSize;
const pairedSides = (direction) => ({ fade: direction === 'up' ? 'no' : 'yes', follow: direction === 'up' ? 'yes' : 'no' });

function recordSkip(s, ticker, reason, ts, extra = {}) { cap(s.skipped, { ticker, reason, ts, iso: iso(ts), ...extra }, 1000); }
function finalized(m) { return m.status === 'finalized' && (m.result === 'yes' || m.result === 'no'); }
function flag(s, code, detail, ticker = null) { const id = `${code}|${ticker || ''}`; if (!s.flags.some((f) => f.id === id)) cap(s.flags, { id, code, detail, ticker }, 500); }

export function applySnapshot(state, observations, now) {
  const s = structuredClone(state || newState());
  s.runCount++; s.updatedAt = now;
  const stats = { observations: 0, alerts: 0, opened: 0, closed: 0, skipped: 0, resolutions: 0 };
  const rows = new Map();
  for (const m of observations || []) if (m && m.ticker && m.observedAt === now) rows.set(m.ticker, m);
  const freshAlerts = [];
  for (const m of rows.values()) {
    stats.observations++;
    const prev = s.lastObs[m.ticker];
    const alerts = prev && now - prev.observedAt <= CONFIG.maxGap ? detectSwings(prev, m) : [];
    for (const a of alerts) { a.model = modelScore(a); freshAlerts.push(a); cap(s.alerts, a, CONFIG.alertCap); stats.alerts++; }
    const tr = s.tracked[m.ticker] || { ticker: m.ticker, firstSeen: now };
    s.tracked[m.ticker] = { ...tr, eventTicker: m.eventTicker, topic: m.topic, title: m.title, eventTitle: m.eventTitle, lastSeen: now, status: m.status, result: m.result, sourceUrl: m.sourceUrl, eventUrl: m.eventUrl, closeTime: m.closeTime };
    if (finalized(m)) {
      const existing = s.resolutions.find((r) => r.ticker === m.ticker);
      if (!existing) { const r = { ticker: m.ticker, eventTicker: m.eventTicker, topic: m.topic, title: m.title, result: m.result, settlementTs: m.settlementTs, observedAt: now, sourceUrl: m.sourceUrl, eventUrl: m.eventUrl }; s.resolutions.push(r); stats.resolutions++; }
      else if (existing.result !== m.result) { flag(s, 'resolution_changed', 'Official finalized result changed across observations; retain the first and flag both.', m.ticker); existing.changedResult = m.result; }
    } else if (m.status === 'finalized') flag(s, 'finalized_without_binary_result', 'Finalized market has no YES/NO result; do not infer a payout.', m.ticker);
    if (m.status === 'determined' && (m.result === 'yes' || m.result === 'no')) s.tracked[m.ticker].determination = m.result;
    if (m.status === 'disputed' || m.status === 'amended') flag(s, 'resolution_disputed', 'Determination was disputed or amended; wait for finalized status.', m.ticker);
    s.lastObs[m.ticker] = m;
    const h = s.history[m.ticker] || (s.history[m.ticker] = []);
    if (!h.length || h[h.length - 1].t !== now) cap(h, { t: now, last: m.last, bid: m.yesBid, ask: m.yesAsk, source: m.sourceUrl }, CONFIG.historyCap);
  }
  const resolutions = new Map(s.resolutions.map((r) => [r.ticker, r]));
  for (const strategy of STRATEGIES) {
    const open = [];
    for (const p of s.positions[strategy] || []) {
      const m = rows.get(p.ticker);
      const resolution = resolutions.get(p.ticker);
      if (resolution) {
        const exitPrice = p.side === resolution.result ? 1 : 0;
        s.closed.push(closeTrade(p, exitPrice, now, 'resolution', null, false)); stats.closed++; continue;
      }
      if (!m || m.observedAt <= p.entryAt) { open.push(p); continue; }
      const gap = now - p.entryAt;
      const bid = sideBid(m, p.side), depth = bidDepth(m, p.side);
      if (m.status === 'active' && m.book && interior(bid) && depth != null && depth >= p.contracts) {
        s.closed.push(closeTrade(p, bid, now, 'quote', depth, gap <= CONFIG.maxGap)); stats.closed++;
      } else { open.push(p); if (m.status === 'active' && (!m.book || !interior(bid) || depth == null || depth < p.contracts)) recordSkip(s, p.ticker, 'exit_depth_unavailable', now, { strategy }); }
    }
    s.positions[strategy] = open;
  }
  const remaining = [];
  for (const signal of s.pending || []) {
    const m = rows.get(signal.ticker);
    if (!m) { if (now - signal.ts > CONFIG.maxGap) { recordSkip(s, signal.ticker, 'entry_gap', now, { signal: signal.id }); stats.skipped++; } else remaining.push(signal); continue; }
    if (now - signal.ts > CONFIG.maxGap) { recordSkip(s, signal.ticker, 'entry_gap', now, { signal: signal.id }); stats.skipped++; continue; }
    if (m.status !== 'active') { recordSkip(s, signal.ticker, 'entry_market_not_active', now, { signal: signal.id }); stats.skipped++; continue; }
    const sides = pairedSides(signal.direction);
    if (!m.book || m.spread == null || m.spread > CONFIG.maxSpread) { recordSkip(s, signal.ticker, !m.book ? 'entry_orderbook_unavailable' : 'entry_spread', now, { signal: signal.id }); stats.skipped++; continue; }
    if (STRATEGIES.some((st) => !interior(sideAsk(m, sides[st])) || askDepth(m, sides[st]) == null || askDepth(m, sides[st]) < CONFIG.contracts)) { recordSkip(s, signal.ticker, 'entry_depth_unavailable', now, { signal: signal.id }); stats.skipped++; continue; }
    if (STRATEGIES.some((st) => s.positions[st].length >= CONFIG.maxOpen || s.positions[st].some((p) => p.eventTicker === signal.eventTicker))) { recordSkip(s, signal.ticker, 'position_limit', now, { signal: signal.id }); stats.skipped++; continue; }
    for (const strategy of STRATEGIES) {
      const side = sides[strategy], price = sideAsk(m, side);
      s.positions[strategy].push({ id: `${strategy}|${signal.id}`, signalId: signal.id, strategy, ticker: signal.ticker, eventTicker: signal.eventTicker, topic: signal.topic, title: signal.title, side, contracts: CONFIG.contracts, entryPrice: price, entryDepth: askDepth(m, side), entryAt: now, signalAt: signal.ts, basis: signal.basis, delta: signal.delta, sourceUrl: signal.sourceUrl, eventUrl: signal.eventUrl, mode: 'paper' });
      stats.opened++;
    }
  }
  s.pending = remaining;
  const chosen = new Map();
  for (const a of freshAlerts) { const old = chosen.get(a.ticker); if (!old || (a.basis === 'last_price' && old.basis !== 'last_price')) chosen.set(a.ticker, a); }
  for (const a of chosen.values()) {
    if (s.pending.some((p) => p.ticker === a.ticker)) continue;
    if (STRATEGIES.some((st) => s.positions[st].some((p) => p.ticker === a.ticker))) continue;
    cap(s.pending, a, 500);
  }
  s.closed = s.closed.slice(-CONFIG.tradeCap);
  cap(s.runs, { t: now, iso: iso(now), ...stats }, 200);
  return { state: s, stats, alerts: freshAlerts };
}

function closeTrade(p, exitPrice, now, exitMode, depth, primary) {
  const pnl = round((exitPrice - p.entryPrice) * p.contracts);
  return { ...p, exitPrice, exitDepth: depth, exitAt: now, exitMode, gapSeconds: now - p.entryAt, primary, pnl };
}

function quantile(sorted, p) { if (!sorted.length) return null; const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return round(sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo)); }
function random(seed) { let x = seed >>> 0; return () => { x = (1664525 * x + 1013904223) >>> 0; return x / 4294967296; }; }
export function clusterBootstrap(groups, iterations = CONFIG.bootstrap, seed = CONFIG.seed) {
  const vals = [...groups.values()];
  if (vals.length < 2) return { low: null, high: null, iterations };
  const rng = random(seed), means = [];
  for (let b = 0; b < iterations; b++) { let sum = 0; for (let i = 0; i < vals.length; i++) sum += vals[Math.floor(rng() * vals.length)]; means.push(sum / vals.length); }
  means.sort((a, b) => a - b);
  return { low: quantile(means, 0.025), high: quantile(means, 0.975), iterations };
}
function eventGroups(trades, cost) { const groups = new Map(); for (const t of trades) { const key = t.eventTicker || t.ticker; groups.set(key, round((groups.get(key) || 0) + t.pnl - cost * t.contracts)); } return groups; }
function aggregate(trades, cost = 0) {
  const groups = eventGroups(trades, cost), gross = trades.reduce((a, t) => a + t.pnl, 0), net = trades.reduce((a, t) => a + t.pnl - cost * t.contracts, 0);
  const days = new Set(trades.map((t) => iso(t.exitAt)?.slice(0, 10)).filter(Boolean));
  const worst = groups.size > 1 ? round(net - Math.max(...groups.values())) : null;
  return { trades: trades.length, events: groups.size, days: days.size, wins: trades.filter((t) => t.pnl - cost * t.contracts > 0).length, losses: trades.filter((t) => t.pnl - cost * t.contracts < 0).length, gross: round(gross), net: round(net), meanPerEvent: groups.size ? round(net / groups.size) : null, worstWithoutBestEvent: worst, ci95: clusterBootstrap(groups) };
}
function paired(trades) {
  const by = new Map(); for (const t of trades) { if (!t.primary) continue; const p = by.get(t.signalId) || {}; p[t.strategy] = t; by.set(t.signalId, p); }
  return [...by.values()].filter((p) => p.fade && p.follow);
}
export function evaluate(state) {
  const closed = (state.closed || []).filter((t) => t.mode === 'paper');
  const primary = closed.filter((t) => t.primary);
  const strategies = {};
  for (const id of STRATEGIES) {
    const trades = primary.filter((t) => t.strategy === id);
    const topics = {}; for (const topic of TOPICS) { const rows = trades.filter((t) => t.topic === topic); topics[topic] = { trades: rows.length, net: rows.length ? round(rows.reduce((a, t) => a + t.pnl, 0)) : null }; }
    strategies[id] = { ...aggregate(trades), allClosed: closed.filter((t) => t.strategy === id).length, open: (state.positions?.[id] || []).length, topics, scenarios: CONFIG.costs.map((cost) => ({ extraCostPerContract: cost, ...aggregate(trades, cost) })) };
  }
  const pairs = paired(closed), differences = new Map();
  for (const p of pairs) { const k = p.fade.eventTicker || p.fade.ticker; differences.set(k, round((differences.get(k) || 0) + p.fade.pnl - p.follow.pnl)); }
  const pairedEvents = differences.size, pairedNet = [...differences.values()].reduce((a, b) => a + b, 0), pairedCi = clusterBootstrap(differences);
  const stressed = new Map(); for (const p of pairs) { const k = p.fade.eventTicker || p.fade.ticker; stressed.set(k, round((stressed.get(k) || 0) + p.fade.pnl - p.follow.pnl)); }
  const stressedCi = clusterBootstrap(stressed);
  const chronological = [...primary].sort((a, b) => a.exitAt - b.exitAt); const mid = Math.floor(chronological.length / 2);
  const split = chronological.length >= 4 ? { early: aggregate(chronological.slice(0, mid)), late: aggregate(chronological.slice(mid)) } : null;
  const fade = strategies.fade, atCost = fade.scenarios.at(-1);
  const gates = { independentEvents: { required: CONFIG.minEvents, observed: fade.events, pass: fade.events >= CONFIG.minEvents }, distinctDays: { required: CONFIG.minDays, observed: fade.days, pass: fade.days >= CONFIG.minDays }, pairedEvents: { required: CONFIG.minEvents, observed: pairedEvents, pass: pairedEvents >= CONFIG.minEvents }, pairedCiPositive: { observed: pairedCi.low, pass: pairedCi.low != null && pairedCi.low > 0 }, costStressPositive: { observed: atCost.net, pass: atCost.trades > 0 && atCost.net > 0 }, leaveBestOutPositive: { observed: atCost.worstWithoutBestEvent, pass: atCost.worstWithoutBestEvent != null && atCost.worstWithoutBestEvent > 0 } };
  return { strategies, noTrade: { net: 0, note: 'Fixed control: zero trades and zero P&L; not an account balance.' }, paired: { trades: pairs.length, events: pairedEvents, net: round(pairedNet), meanPerEvent: pairedEvents ? round(pairedNet / pairedEvents) : null, ci95: pairedCi, stressedCi95: stressedCi }, chronological: split, gates, decision: Object.values(gates).every((g) => g.pass) ? 'candidate_requires_independent_holdout' : 'not_demonstrated' };
}

export function makeReport(state, { mode = 'live', generatedAt = state.updatedAt, status = 'ok', errors = [], discovery = {}, account = null } = {}) {
  const evaluation = evaluate(state);
  const topics = {};
  for (const topic of TOPICS) { const tracked = Object.values(state.tracked).filter((m) => m.topic === topic); topics[topic] = { label: TOPIC_LABELS[topic], tracked: tracked.length, active: tracked.filter((m) => m.status === 'active').length, resolved: state.resolutions.filter((r) => r.topic === topic).length, alerts: state.alerts.filter((a) => a.topic === topic).length }; }
  return { schema: 'zencoryx.strategy-lab/1', mode, status, generatedAt, generatedIso: iso(generatedAt), runCount: state.runCount, discovery, errors, topics, evaluation, alerts: state.alerts.slice(-100).reverse(), pending: state.pending, positions: state.positions, closed: state.closed.slice(-200).reverse(), resolutions: state.resolutions.slice(-200).reverse(), tracked: Object.values(state.tracked).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0)), markets: Object.values(state.lastObs).sort((a, b) => (b.volumeNotional ?? -1) - (a.volumeNotional ?? -1)), history: state.history, flags: state.flags, account: account || state.account || { status: 'not_requested', orders: [] }, sources: SOURCES };
}
