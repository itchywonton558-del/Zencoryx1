import { takerFee } from '../strategy-lab/fees.mjs';

export const PREREGISTRATION_SHA256 = '586b343547e38555ae374112dc8344019acfa1280f6be3ab6c061b27b86bc572';
export const EXPERIMENT_ID = 'Z902-H1A-2026-12-15';
export const DEMO_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
export const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
export const LIMITS = Object.freeze({
  artifactMaxAgeMs: 10 * 60_000, signalMaxAgeSec: 20 * 60, freshMaxAgeMs: 10_000,
  maxSpread: 0.06, minEdge: 0.03, minDepth: 1, minHoursToClose: 1,
  rotatingBatch: 35, dailyAttempts: 2, dailyReserved: 2, orderReserved: 1,
  lifetimeReserved: 20, lifetimeAttempts: 20, maxOpenPilot: 3,
  dailyLossStop: 2, lifetimeLossStop: 10,
});
export const SOURCES = Object.freeze({
  market: 'https://docs.kalshi.com/api-reference/market/get-markets',
  candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  book: 'https://docs.kalshi.com/getting_started/orderbook_responses',
  order: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  grid: 'https://docs.kalshi.com/getting_started/fixed_point_migration',
  fees: 'https://docs.kalshi.com/getting_started/fee_rounding',
  schedule: 'https://kalshi.com/fee-schedule',
});

const ROUND4 = (x) => Math.round(x * 1e4) / 1e4;
const H1A_PARAMS = Object.freeze({ swingMin: 0.10, retrace: 0.35, maxSpread: 0.06, minNetEdge: 0.03, minHoursToClose: 1 });
export const num = (x) => x === null || x === undefined || x === '' || typeof x === 'boolean' ? null : (Number.isFinite(Number(x)) ? Number(x) : null);
export const round = (x, d = 4) => Number.isFinite(x) ? Math.round((x + Number.EPSILON) * 10 ** d) / 10 ** d : null;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const marketSource = (ticker) => `${DEMO_BASE}/markets/${encodeURIComponent(ticker)}`;
export const bookSource = (ticker) => `${marketSource(ticker)}/orderbook?depth=10`;
export const candleSource = (series, ticker, start, end) => `${DEMO_BASE}/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(ticker)}/candlesticks?start_ts=${start}&end_ts=${end}&period_interval=60`;

// Same strict five-topic decisions as scripts/research/collect.mjs scopeTopic.
// Kept dependency-free so the Edge bundle does not include credential helpers.
export function scopeTopic(m) {
  const ticker = String(m?.series_ticker || m?.event_ticker || m?.ticker || '').toUpperCase();
  const title = `${m?.event_title || ''} ${m?.title || ''}`;
  if (/^(?:KX)?(?:AAAGAS|DIESEL|GASOLINE|GASPRICE|PETROL)/i.test(ticker) || (/gasoline|diesel|\bgas prices?\b|pump prices?/i.test(title) && !/natural gas|gas stove|gas ban/i.test(title))) return 'gas';
  if (/^(?:KX)?(?:BTC|ETH|SOL|XRP|DOGE|CRYPTO|BITCOIN|ETHEREUM|SATOSHI)(?:$|[0-9_-]|PRICE|MAX|MIN|[DMWHQY](?:$|[0-9_-]))/i.test(ticker) || /\b(bitcoin|ethereum|solana|ripple|dogecoin|crypto|blockchain|stablecoin)\b/i.test(title)) return 'crypto';
  if (/^(?:KX)?(?:PGA|LPGA|GOLF|RYDER|LIV(?:COMPETE|OCCUR))/i.test(ticker) || /\bgolf\b|\bPGA\b|\bLPGA\b|\bLIV golf\b|masters tournament|ryder cup|open championship/i.test(title)) return 'golf';
  if (/^(?:KX)?(?:CITRINI|HORMUZNORM|USOPENAI)/i.test(ticker)) return null;
  if (/election|electoral|nominee|nomination|governorship|gubernatorial|mayoral|mayor|senate|congressional|parliament|midterms?|referendum|ballot|voter|popular vote|presidential|primary election/i.test(title) || /^(?:KX)?(?:PRESNOM|VPRESNOM|GOV|MAYOR|SENATE|CONGRESS|ELECTION|PERUPRES|FRENCHPRES|GREECEPARLI|PARAGUAYSENATE)/i.test(ticker) || /^RSENATESEATS/i.test(ticker)) return 'elections';
  if (/oscar|academy award|grammy|emmy|tony award|rotten tomatoes|box office|movie|film|album|billboard|song|celebrity|taylor swift|nobel.*prize|coachella|eurovision|netflix|streaming|tv series|season|award show|festival|pop culture|GTA|grand theft auto|SNL|simpsons|jumanji|avengers|werwulf|stranger things|super bowl.*(?:halftime|headline)|actors?/i.test(title) || /^(?:KX)?(?:RT|OSCAR|GRAMMY|EMMY|GTA|TVSEASON|SHOWENDS|MEDIARELEASE|ARTISTCOLLAB|NOBEL)/i.test(ticker)) return 'culture';
  return null;
}

export function normalizeCandle(raw) {
  const t = num(raw?.end_period_ts);
  const c = num(raw?.price?.close_dollars);
  const bid = num(raw?.yes_bid?.close_dollars);
  const ask = num(raw?.yes_ask?.close_dollars);
  const v = num(raw?.volume_fp);
  if (!Number.isInteger(t) || t <= 0) return null;
  return { t, c: c !== null && c > 0 && c < 1 ? c : null, v: v !== null && v > 0 ? v : 0, bid: bid ?? 0, ask: ask ?? 0 };
}

export function seriesOf(m) {
  return m?.series_ticker || String(m?.event_ticker || m?.ticker || '').split('-')[0] || null;
}

export function inspectConfirmedHourly(meta, candlePayload, nowMs) {
  const nowSec = Math.floor(nowMs / 1000);
  const bars = (Array.isArray(candlePayload?.candlesticks) ? candlePayload.candlesticks : [])
    .map(normalizeCandle).filter(Boolean).filter((b) => b.t <= nowSec)
    .sort((a, b) => a.t - b.t).slice(-40);
  const topic = scopeTopic(meta);
  const closeMs = Date.parse(meta?.close_time || '');
  if (!topic || !TOPICS.includes(topic)) return { rawSwing: null, reason: 'out_of_strict_scope' };
  if (!bars.length) return { rawSwing: null, reason: 'no_confirmed_candles' };
  const barIndex = bars.length - 1, bar = bars[barIndex];
  if (nowSec - bar.t > LIMITS.signalMaxAgeSec || nowSec < bar.t) return { rawSwing: null, reason: 'no_fresh_confirmed_bar', barEnd: bar.t };
  if (bar.c === null || !(bar.v > 0)) return { rawSwing: null, reason: 'signal_bar_not_traded', barEnd: bar.t };
  let prev = null;
  for (let i = barIndex - 1; i >= Math.max(0, barIndex - 12); i--) {
    if (bars[i].c !== null) { prev = bars[i]; break; }
  }
  if (!prev) return { rawSwing: null, reason: 'no_prior_traded_bar', barEnd: bar.t };
  const delta = ROUND4(bar.c - prev.c);
  if (Math.abs(delta) < 0.10 - 1e-9) return { rawSwing: null, reason: 'below_swing_threshold', barEnd: bar.t };
  const hoursToClose = Number.isFinite(closeMs) ? (closeMs / 1000 - bar.t) / 3600 : null;
  if (hoursToClose !== null && hoursToClose < 1) return { rawSwing: null, reason: 'under_one_hour_at_signal', barEnd: bar.t };
  const signalKey = `${meta.ticker}:${bar.t}`;
  return {
    rawSwing: { signalKey, ticker: meta.ticker, eventTicker: meta.event_ticker, seriesTicker: seriesOf(meta), topic,
      barEnd: bar.t, from: prev.c, to: bar.c, delta, volume: bar.v, hoursToClose },
    bars, barIndex, bar, hoursToClose, topic,
  };
}

export function fixedPointOnGrid(value, ranges) {
  const rawValue = num(value);
  if (rawValue === null || !Array.isArray(ranges) || !ranges.length) return false;
  const v = Math.round(rawValue * 10_000);
  return ranges.some((r) => {
    const a = num(r?.start), b = num(r?.end), s = num(r?.step);
    if (a === null || b === null || s === null) return false;
    const start = Math.round(a * 10_000), end = Math.round(b * 10_000), step = Math.round(s * 10_000);
    return step > 0 && v >= start && v <= end && (v - start) % step === 0;
  });
}

export function freshBookQuote(rawBook, rawMarket) {
  const b = parseBook(rawBook);
  if (!b?.bestYes || !b?.bestNo) return { error: 'book_not_two_sided' };
  const yesBid = ROUND4(b.bestYes.price), yesAsk = ROUND4(1 - b.bestNo.price);
  const spread = ROUND4(yesAsk - yesBid);
  if (!(yesBid > 0 && yesAsk < 1 && spread >= 0)) return { error: 'invalid_reciprocal_book' };
  const marketBid = num(rawMarket?.yes_bid_dollars), marketAsk = num(rawMarket?.yes_ask_dollars);
  if (marketBid === null || marketAsk === null || Math.abs(marketBid - yesBid) > 0.00011 || Math.abs(marketAsk - yesAsk) > 0.00011) {
    return { error: 'market_book_disagree', yesBid, yesAsk, marketBid, marketAsk };
  }
  return { yesBid, yesAsk, noBid: ROUND4(1 - yesAsk), noAsk: ROUND4(1 - yesBid), spread, parsed: b };
}

function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36).padStart(7, '0');
}
export const clientIdFor = (signalKey) => `z902-${fnv1a(signalKey)}-${fnv1a([...signalKey].reverse().join(''))}`;
export const conservativeFee = (ask, contracts = 1) => takerFee(ask, contracts, { multiplier: 1, rounding: 'cent' });

// Minimal fixed-point reciprocal-book and V2 adapter. Parity is enforced against
// scripts/research/strategy.mjs and strategy-lab/strategies.mjs in CI.
export function parseBook(raw) {
  const book = raw?.orderbook_fp || raw?.orderbook || raw;
  if (!book) return null;
  const parse = (levels) => Array.isArray(levels) ? levels.map((x) => Array.isArray(x) ? { price: num(x[0]), count: num(x[1]) } : { price: num(x.price), count: num(x.count) }).filter((x) => x.price !== null && x.count !== null && x.price >= 0 && x.price <= 1 && x.count > 0).sort((a, b) => b.price - a.price) : [];
  const yes = parse(book.yes_dollars || book.yesBids), no = parse(book.no_dollars || book.noBids);
  return { yes, no, bestYes: yes[0] || null, bestNo: no[0] || null };
}
export function availableAtAsk(book, side) {
  const b = parseBook(book); if (!b) return null;
  const opposite = side === 'yes' ? b.bestNo : b.bestYes;
  return opposite ? { price: ROUND4(1 - opposite.price), count: opposite.count } : null;
}
export function orderFor(ticker, side, price, id, { count = 1, exchangeIndex = null } = {}) {
  if (!ticker || !['yes', 'no'].includes(side) || !Number.isFinite(price) || price <= 0 || price >= 1 || !id || !Number.isFinite(count) || count <= 0) return null;
  const yesPrice = side === 'yes' ? price : ROUND4(1 - price);
  if (yesPrice <= 0 || yesPrice >= 1) return null;
  const order = { ticker, side: side === 'yes' ? 'bid' : 'ask', count: count.toFixed(2), price: yesPrice.toFixed(4), time_in_force: 'immediate_or_cancel', self_trade_prevention_type: 'taker_at_cross', client_order_id: id };
  if (Number.isInteger(exchangeIndex)) order.exchange_index = exchangeIndex;
  return order;
}

function evaluateH1aAtBook(inspected, quote) {
  const { bars, barIndex, bar, hoursToClose } = inspected;
  if (bar.c === null || !(bar.v > 0) || !(quote.yesBid > 0 && quote.yesAsk > 0 && quote.yesAsk < 1 && quote.yesAsk >= quote.yesBid)) return null;
  const spread = ROUND4(quote.yesAsk - quote.yesBid);
  if (spread > H1A_PARAMS.maxSpread || hoursToClose !== null && hoursToClose < H1A_PARAMS.minHoursToClose) return null;
  let prev = null;
  for (let i = barIndex - 1; i >= Math.max(0, barIndex - 12); i--) if (bars[i].c !== null && bars[i].c > 0 && bars[i].c < 1) { prev = bars[i]; break; }
  if (!prev) return null;
  const delta = ROUND4(bar.c - prev.c); if (Math.abs(delta) < H1A_PARAMS.swingMin - 1e-9) return null;
  const side = delta > 0 ? 'no' : 'yes';
  const ask = side === 'yes' ? quote.yesAsk : ROUND4(1 - quote.yesBid);
  if (ask <= 0.02 || ask >= 0.98) return null;
  const fairYes = clamp(bar.c - H1A_PARAMS.retrace * delta, 0.01, 0.99);
  const fairSide = side === 'yes' ? fairYes : 1 - fairYes;
  // One-contract general-schedule reserve: series exemptions are deliberately ignored.
  const be = Math.min(1, ask + conservativeFee(ask));
  const netEdge = ROUND4(fairSide - be); if (netEdge < H1A_PARAMS.minNetEdge) return null;
  return { side, role: 'taker', limitPrice: ask, modelProbYes: ROUND4(fairYes), netEdge,
    reason: `|Δ|=${Math.abs(delta).toFixed(2)} spread=${spread.toFixed(2)} ask=${ask.toFixed(2)} be=${be.toFixed(3)} netEdge=+${netEdge.toFixed(3)}`,
    signal: { from: prev.c, to: bar.c, delta, spread } };
}

export function evaluateFreshMarket(meta, rawMarket, rawBook, candlePayload, nowMs, observedAtMs = nowMs) {
  const market = { ...meta, ...rawMarket, series_ticker: seriesOf({ ...meta, ...rawMarket }) };
  const base = { ticker: market.ticker, eventTicker: market.event_ticker, seriesTicker: market.series_ticker, sources: [marketSource(market.ticker), bookSource(market.ticker)] };
  if (nowMs - observedAtMs > LIMITS.freshMaxAgeMs || observedAtMs > nowMs + 1000) return { ...base, error: 'stale_execution_observation' };
  if (market.status !== 'active' || market.market_type !== 'binary' || /^KX(?:MVE|RFQ)/i.test(market.ticker || '')) return { ...base, error: 'market_not_active_binary' };
  const topic = scopeTopic(market);
  if (!topic) return { ...base, error: 'out_of_strict_scope' };
  const closeMs = Date.parse(market.close_time || '');
  if (!Number.isFinite(closeMs) || closeMs - nowMs < 3600_000) return { ...base, error: 'under_one_hour_at_entry' };
  const inspected = inspectConfirmedHourly(market, candlePayload, nowMs);
  if (!inspected.rawSwing) return { ...base, error: inspected.reason };
  const quote = freshBookQuote(rawBook, rawMarket);
  if (quote.error) return { ...base, rawSwing: inspected.rawSwing, error: quote.error };
  const signalEvaluation = evaluateH1aAtBook(inspected, { yesBid: inspected.bar.bid, yesAsk: inspected.bar.ask });
  // Re-evaluate at the executable entry book; this enforces both signal and entry spread/edge.
  const evaluation = signalEvaluation ? evaluateH1aAtBook(inspected, quote) : null;
  const raw = inspected.rawSwing;
  const paper = [];
  const makePaper = (arm, side, model = null) => {
    const avail = availableAtAsk(rawBook, side);
    const ask = avail ? ROUND4(avail.price) : null;
    if (!avail || avail.count < 1 || ask === null || ask <= 0.02 || ask >= 0.98) return;
    const fee = conservativeFee(ask);
    paper.push({ signalKey: raw.signalKey, arm, ticker: market.ticker, eventTicker: market.event_ticker, topic,
      side, contracts: 1, barEnd: raw.barEnd, entryPrice: ask, entryFee: fee, cost: ROUND4(ask + fee),
      delta: raw.delta, fromPrice: raw.from, toPrice: raw.to, spread: quote.spread, netEdge: model?.netEdge ?? null,
      modelProbYes: model?.modelProbYes ?? null, sources: [...base.sources, candleSource(market.series_ticker, market.ticker, raw.barEnd - 36 * 3600, raw.barEnd)] });
  };
  makePaper('unfiltered_fade', raw.delta > 0 ? 'no' : 'yes');
  makePaper('unfiltered_momentum', raw.delta > 0 ? 'yes' : 'no');
  if (!evaluation) return { ...base, rawSwing: raw, quote, paper, error: signalEvaluation ? 'fresh_h1a_gate_failed' : 'signal_h1a_gate_failed' };
  const side = evaluation.side, avail = availableAtAsk(rawBook, side);
  if (!avail || avail.count < LIMITS.minDepth) return { ...base, rawSwing: raw, quote, error: 'insufficient_top_depth' };
  const ask = ROUND4(avail.price), fee = conservativeFee(ask), reservedCost = ROUND4(ask + fee);
  if (!(reservedCost > 0 && reservedCost <= LIMITS.orderReserved)) return { ...base, rawSwing: raw, quote, error: 'order_cost_cap' };
  const clientOrderId = clientIdFor(raw.signalKey);
  const order = orderFor(market.ticker, side, ask, clientOrderId, { count: 1, exchangeIndex: Number.isInteger(market.exchange_index) ? market.exchange_index : null });
  if (!order || !fixedPointOnGrid(order.price, market.price_ranges)) return { ...base, rawSwing: raw, quote, error: 'missing_or_off_grid_price' };
  makePaper('h1a_filtered_fade', side, evaluation);
  return {
    ...base, topic, rawSwing: raw, quote, paper, order, clientOrderId, side, ask, fee, reservedCost,
    evaluation, signalKey: raw.signalKey, barEnd: raw.barEnd,
    candleUrl: candleSource(market.series_ticker, market.ticker, raw.barEnd - 36 * 3600, raw.barEnd),
    model: { ...evaluation.signal, modelProbYes: evaluation.modelProbYes, netEdge: evaluation.netEdge, feeReserve: fee, reservedCost, depth: avail.count },
  };
}

export function prepareUniverse(snapshot, contractPayload, nowMs, cursor = 0) {
  const generated = Date.parse(snapshot?.meta?.generated_at || '');
  const contractsGenerated = Date.parse(contractPayload?.generated_at || '');
  if (!snapshot?.meta?.complete_scan || !contractPayload?.complete_scan || !Number.isFinite(generated) || !Number.isFinite(contractsGenerated) ||
      nowMs - generated > LIMITS.artifactMaxAgeMs || nowMs - contractsGenerated > LIMITS.artifactMaxAgeMs ||
      generated > nowMs + 60_000 || contractsGenerated > nowMs + 60_000) {
    throw new Error('complete_scan_artifact_missing_or_stale');
  }
  const eventMap = new Map((snapshot.events || []).map((e) => [e.event_ticker, e]));
  const byTicker = new Map();
  const all = [...(snapshot.markets || []), ...Object.values(contractPayload.contracts || {}).flat()];
  for (const row of all) {
    const event = eventMap.get(row?.event_ticker);
    const m = { ...row, event_title: event?.title || row.event_title || '', series_ticker: seriesOf(row) };
    if (!m.ticker || m.status !== 'active' || m.market_type !== 'binary' || !eventMap.has(m.event_ticker) || !scopeTopic(m)) continue;
    const prior = byTicker.get(m.ticker);
    if (!prior || (num(m.dollar_volume_24h) ?? -1) > (num(prior.dollar_volume_24h) ?? -1)) byTicker.set(m.ticker, m);
  }
  const rank = (m) => num(eventMap.get(m.event_ticker)?.topic_rank) ?? 999;
  const activity = (m) => num(m.dollar_volume_24h) ?? (num(m.volume_24h_fp) || 0) * (num(m.notional_value_dollars) || 1);
  const sorted = [...byTicker.values()].sort((a, b) => rank(a) - rank(b) || activity(b) - activity(a) || a.ticker.localeCompare(b.ticker));
  const leaders = [], rotating = [], seenEvents = new Set();
  for (const m of sorted) { if (!seenEvents.has(m.event_ticker)) { seenEvents.add(m.event_ticker); leaders.push(m); } else rotating.push(m); }
  const n = rotating.length ? Math.min(LIMITS.rotatingBatch, rotating.length) : 0;
  const start = rotating.length ? ((Number.isInteger(cursor) && cursor >= 0 ? cursor : 0) % rotating.length) : 0;
  const rotated = Array.from({ length: n }, (_, i) => rotating[(start + i) % rotating.length]);
  return { markets: [...leaders, ...rotated], leaders: leaders.length, universe: sorted.length, nextCursor: rotating.length ? (start + n) % rotating.length : 0, generatedAt: snapshot.meta.generated_at };
}

export function reconcileFillTotals(orderRow, remoteOrder, fills) {
  const orderId = remoteOrder?.order_id || orderRow?.order_id;
  if (!orderId) return null;
  const matched = (Array.isArray(fills) ? fills : []).filter((f) => f?.order_id === orderId && f?.ticker === orderRow?.ticker);
  let contracts = 0, gross = 0, fees = 0;
  for (const f of matched) {
    const count = num(f.count_fp), side = String(f.side || '').toLowerCase();
    const price = num(side === 'no' ? f.no_price_dollars : f.yes_price_dollars), fee = num(f.fee_cost);
    if (!(count > 0) || price === null || fee === null || fee < 0 || !['yes', 'no'].includes(side)) return { incomplete: true, orderId, matched: matched.length };
    contracts += count; gross += count * price; fees += fee;
  }
  const remoteCount = num(remoteOrder?.fill_count_fp ?? remoteOrder?.fill_count);
  if (!matched.length && !(remoteCount > 0)) return { incomplete: false, orderId, matched: 0, contracts: 0, grossCost: 0, feeCost: 0 };
  if (!matched.length || remoteCount !== null && Math.abs(contracts - remoteCount) > 0.00001) return { incomplete: true, orderId, matched: matched.length };
  return { incomplete: false, orderId, matched: matched.length, contracts: round(contracts, 2), grossCost: round(gross, 6), feeCost: round(fees, 6), averagePrice: round(gross / contracts, 6) };
}

export function resolutionPnl(side, result, contracts, grossCost, feeCost) {
  if (!['yes', 'no'].includes(result) || !(contracts > 0) || grossCost === null || feeCost === null) return null;
  const payout = round(side === result ? contracts : 0, 6);
  return { payout, realizedPnl: round(payout - grossCost - feeCost, 6) };
}

export function publicOrder(row) {
  const fields = ['ticker', 'event_ticker', 'topic', 'side', 'signal_key', 'side_price', 'cost_reserve', 'fill_count', 'gross_cost', 'fee_cost', 'average_fill_price', 'balance_before', 'balance_after', 'observed_cash_delta', 'cash_reconciliation_diff', 'market_result', 'payout', 'realized_pnl', 'submitted_at', 'reconciled_at', 'settled_at', 'created_at'];
  const out = { ref: `Z902-${String(row.id).padStart(4, '0')}`, status: row.status, reconciliation_complete: Boolean(row.reconciliation_complete) };
  for (const k of fields) if (row[k] !== undefined) out[k] = row[k];
  out.source_urls = [marketSource(row.ticker), bookSource(row.ticker), SOURCES.order, SOURCES.fees];
  return out;
}

export function publicPaper(row) {
  const fields = ['signal_key', 'arm', 'ticker', 'event_ticker', 'topic', 'side', 'contracts', 'bar_end_at', 'entry_price', 'entry_fee', 'cost', 'delta', 'spread', 'net_edge', 'model_prob_yes', 'status', 'market_result', 'payout', 'net_pnl', 'opened_at', 'settled_at'];
  const out = {};
  for (const k of fields) if (row[k] !== undefined) out[k] = row[k];
  out.source_urls = [marketSource(row.ticker), SOURCES.candles, SOURCES.schedule];
  return out;
}
