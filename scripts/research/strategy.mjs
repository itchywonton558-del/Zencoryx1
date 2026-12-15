export const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
export const LABELS = { gas: 'Gas prices', elections: 'Elections', culture: 'Culture', crypto: 'Crypto', golf: 'Golf' };
export const API = 'https://external-api.demo.kalshi.co/trade-api/v2';
export const DOCS = {
  market: 'https://docs.kalshi.com/api-reference/market/get-markets',
  candle: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  book: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
  fees: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  schedule: 'https://kalshi.com/fee-schedule',
  lifecycle: 'https://docs.kalshi.com/getting_started/market_lifecycle',
  demo: 'https://docs.kalshi.com/getting_started/demo_env',
  order: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
};
export const STRATEGIES = [
  { id: 'fade', name: 'Fade the swing', type: 'mean-reversion', direction: 'opposite' },
  { id: 'momentum', name: 'Follow the swing', type: 'momentum-control', direction: 'same' },
];
export const SCENARIOS = [
  { id: 'base', name: 'Base / general taker fees', fee: true, slippage: 0 },
  { id: 'stress', name: 'Stress / fees + $0.02 slippage', fee: true, slippage: 0.02 },
  { id: 'series-fee', name: 'Series overrides / known fee exemptions', fee: true, slippage: 0, seriesFees: true },
  { id: 'no-fee', name: 'Sensitivity / no fees (not assumed actual)', fee: false, slippage: 0 },
];
export const DEFAULTS = { threshold: 0.10, minGap: 60, maxGap: 7200, minHold: 3600, maxHold: 14400, maxSpread: 0.08, minPrice: 0.02, maxPrice: 0.98, maxOpen: 8, maxEvent: 2, contracts: 1, startingCash: 1000 };

export function number(x) { if (x === null || x === undefined || x === '') return null; const v = Number(x); return Number.isFinite(v) ? v : null; }
export function round(n, d = 4) { if (!Number.isFinite(n)) return null; const f = 10 ** d; return Math.round((n + Number.EPSILON) * f) / f; }
export function iso(t) { return Number.isFinite(t) ? new Date(t * 1000).toISOString() : null; }
export function marketUrl(ticker) { return `${API}/markets/${encodeURIComponent(ticker)}`; }
export function bookUrl(ticker) { return `${marketUrl(ticker)}/orderbook?depth=10`; }
export function eventUrl(event) { return event ? `https://kalshi.com/events/${encodeURIComponent(event)}` : null; }
export function candleUrl(series, ticker, start, end) { if (!series || !ticker) return null; const q = new URLSearchParams({ start_ts: String(Math.floor(start)), end_ts: String(Math.floor(end)), period_interval: '60' }); return `${API}/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(ticker)}/candlesticks?${q}`; }
export function seriesOf(market) { return market?.series_ticker || market?.seriesTicker || (market?.event_ticker || market?.ticker || '').split('-')[0] || null; }

export function quote(point) {
  if (!point) return null;
  const bid = number(point.bid), ask = number(point.ask);
  if (bid === null || ask === null || !(bid > 0 && ask < 1 && ask > bid)) return null;
  return { bid, ask, spread: round(ask - bid) };
}
export function executable(point, side, maxSpread = DEFAULTS.maxSpread) {
  const q = quote(point);
  if (!q || q.spread > maxSpread + 1e-9) return null;
  const ask = side === 'yes' ? q.ask : round(1 - q.bid);
  const bid = side === 'yes' ? q.bid : round(1 - q.ask);
  return ask > 0 && ask < 1 && bid > 0 && bid < 1 ? { ask, bid, spread: q.spread } : null;
}
export function normalizeTicks(input) {
  if (!Array.isArray(input)) return [];
  const by = new Map();
  for (const p of input) {
    if (!p) continue;
    const t = number(Array.isArray(p) ? p[0] : p.t);
    const last = number(Array.isArray(p) ? p[1] : p.last);
    const bid = number(Array.isArray(p) ? p[2] : p.bid);
    const ask = number(Array.isArray(p) ? p[3] : p.ask);
    if (t === null || t <= 0 || last === null || last < 0 || last > 1) continue;
    by.set(t, { t, last, bid, ask, source: Array.isArray(p) ? 'mixed-collector-snapshot' : (p.source || 'mixed-collector-snapshot'), url: Array.isArray(p) ? null : (p.url || null) });
  }
  return [...by.values()].sort((a, b) => a.t - b.t);
}
export function swing(from, to, threshold = DEFAULTS.threshold) {
  const a = number(from), b = number(to);
  if (a === null || b === null || !(a > 0 && a < 1 && b > 0 && b < 1)) return null;
  const delta = round(b - a);
  if (Math.abs(delta) < threshold - 1e-9) return null;
  return { from: a, to: b, delta, direction: delta > 0 ? 'up' : 'down' };
}
export function modelScore(to, delta, retrace = 0.35) {
  const a = number(to), d = number(delta);
  if (a === null || d === null || !(a > 0 && a < 1) || d === 0) return { side: null, edge: null, roi: null, highRoi: false };
  const side = d > 0 ? 'no' : 'yes';
  const fairYes = Math.max(0.01, Math.min(0.99, a - retrace * d));
  const price = side === 'yes' ? a : round(1 - a);
  const fair = side === 'yes' ? fairYes : round(1 - fairYes);
  const edge = round(fair - price), roi = price > 0 ? round(edge / price) : null;
  return { side, edge, roi, highRoi: price > 0 && price < 1 && edge >= 0.05 - 1e-9 && roi !== null && roi >= 0.25 - 1e-9 };
}
export function fee(price, count = 1, enabled = true, multiplier = 1) {
  if (!enabled) return 0;
  if (!Number.isFinite(price) || price <= 0 || price >= 1 || !Number.isFinite(count) || count <= 0) return null;
  const cost = Math.round(price * count * 10000) / 10000;
  return round(Math.ceil((cost + multiplier * 0.07 * count * price * (1 - price) - 1e-12) * 10000) / 10000 - cost);
}
export function feeMultiplier(series) { return ['KXBTCY', 'KXETHY', 'KXCITRINI', 'KXDOED', 'KXELECTIRAN', 'KXGAMBLINGREPEAL', 'KXGREENLAND', 'KXIRANDEMOCRACY', 'KXLLM1'].includes(String(series || '').toUpperCase()) ? 0 : 1; }
export function sideFor(strategy, direction) { return strategy === 'fade' ? (direction === 'up' ? 'no' : 'yes') : (direction === 'up' ? 'yes' : 'no'); }

export function buildSignals(ticks, market, options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const pts = normalizeTicks(ticks), out = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1], signal = pts[i], next = pts[i + 1];
    const gap = signal.t - prev.t, entryGap = next.t - signal.t;
    if (gap < opt.minGap || gap > opt.maxGap || entryGap < opt.minGap || entryGap > opt.maxGap) continue;
    const sw = swing(prev.last, signal.last, opt.threshold);
    if (!sw) continue;
    const model = modelScore(sw.to, sw.delta);
    const row = { ticker: market.ticker, event: market.event_ticker || market.event || null, series: seriesOf(market), topic: market.topic || null, title: market.title || market.event_title || market.ticker, signalT: signal.t, entryT: next.t, gap, entryGap, from: sw.from, to: sw.to, delta: sw.delta, direction: sw.direction, model, source: market.api_url || marketUrl(market.ticker), candleSource: candleUrl(seriesOf(market), market.ticker, prev.t, next.t), signalPoint: signal, entryPoint: next, provenance: signal.source === 'official-candle' && prev.source === 'official-candle' ? 'official-candle' : 'mixed-collector-snapshot' };
    out.push(row);
  }
  return out;
}

function exitTrade(trade, point, resolution, scenario) {
  if (resolution && resolution.t >= trade.entryT && resolution.t <= point.t && ['yes', 'no'].includes(resolution.result)) {
    return { t: resolution.t, price: trade.side === resolution.result ? 1 : 0, fee: 0, reason: 'official-settlement', source: resolution.source || trade.source };
  }
  const q = executable(point, trade.side, trade.maxSpread);
  if (!q || q.bid <= 0 || q.bid >= 1) return null;
  const price = round(Math.max(0.01, q.bid - scenario.slippage));
  return { t: point.t, price, fee: fee(price, trade.contracts, scenario.fee, trade.feeMultiplier), reason: 'observed-bid', source: point.url || trade.candleSource || trade.source };
}

export function backtest(signals, histories, strategy, scenario, options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const ordered = [...signals].sort((a, b) => a.entryT - b.entryT || a.ticker.localeCompare(b.ticker));
  const trades = [], skipped = [];
  for (const signal of ordered) {
    const side = sideFor(strategy, signal.direction);
    const q = executable(signal.entryPoint, side, opt.maxSpread);
    if (!q) { skipped.push({ ticker: signal.ticker, t: signal.entryT, reason: 'no-two-sided-executable-quote' }); continue; }
    const price = round(Math.min(0.99, q.ask + scenario.slippage));
    if (price < opt.minPrice || price > opt.maxPrice || price <= 0 || price >= 1) { skipped.push({ ticker: signal.ticker, t: signal.entryT, reason: 'price-outside-risk-band' }); continue; }
    if (trades.some((t) => t.ticker === signal.ticker && t.entryT === signal.entryT)) continue;
    const active = trades.filter((t) => t.entryT <= signal.entryT && (t.exitT === null || t.exitT >= signal.entryT));
    if (active.length >= opt.maxOpen || active.filter((t) => t.event === signal.event).length >= opt.maxEvent || active.some((t) => t.ticker === signal.ticker)) { skipped.push({ ticker: signal.ticker, t: signal.entryT, reason: 'concentration-or-open-limit' }); continue; }
    const multiplier = scenario.seriesFees ? feeMultiplier(signal.series) : 1;
    const cost = round(price * opt.contracts), entryFee = fee(price, opt.contracts, scenario.fee, multiplier);
    if (entryFee === null) continue;
    const trade = { strategy, scenario: scenario.id, ticker: signal.ticker, event: signal.event, series: signal.series || null, topic: signal.topic, title: signal.title, side, contracts: opt.contracts, signalT: signal.signalT, entryT: signal.entryT, entryPrice: price, cost, entryFee, feeMultiplier: multiplier, exitT: null, exitPrice: null, exitFee: null, pnl: null, outcome: 'censored', from: signal.from, to: signal.to, delta: signal.delta, model: signal.model, source: signal.source, candleSource: signal.candleSource, provenance: signal.provenance, maxSpread: opt.maxSpread };
    const hist = normalizeTicks(histories[signal.ticker] || []);
    const resolution = options.resolutions?.[signal.ticker] || null;
    for (const p of hist) {
      if (p.t <= signal.entryT) continue;
      if (resolution && resolution.t >= signal.entryT && resolution.t <= p.t && resolution.t - signal.entryT <= opt.maxHold) { const x = exitTrade(trade, p, resolution, scenario); if (x) { Object.assign(trade, { exitT: x.t, exitPrice: x.price, exitFee: x.fee, outcome: x.reason, exitSource: x.source }); break; } }
      if (p.t - signal.entryT < opt.minHold) continue;
      if (p.t - signal.entryT > opt.maxHold) break;
      const x = exitTrade(trade, p, null, scenario);
      if (x) { Object.assign(trade, { exitT: x.t, exitPrice: x.price, exitFee: x.fee, outcome: x.reason, exitSource: x.source }); break; }
    }
    if (trade.exitT === null && resolution && resolution.t >= signal.entryT && resolution.t - signal.entryT <= opt.maxHold && ['yes', 'no'].includes(resolution.result)) {
      const x = exitTrade(trade, { t: resolution.t }, resolution, scenario);
      if (x) Object.assign(trade, { exitT: x.t, exitPrice: x.price, exitFee: x.fee, outcome: x.reason, exitSource: x.source });
    }
    if (trade.exitT !== null) trade.pnl = round(trade.exitPrice * trade.contracts - cost - entryFee - trade.exitFee);
    trades.push(trade);
  }
  const completed = trades.filter((t) => t.pnl !== null);
  const pnl = round(completed.reduce((sum, t) => sum + t.pnl, 0));
  const wins = completed.filter((t) => t.pnl > 0).length, losses = completed.filter((t) => t.pnl < 0).length;
  const capital = completed.reduce((sum, t) => sum + t.cost + t.entryFee, 0);
  return { strategy, scenario: scenario.id, trades, skipped, summary: { signals: ordered.length, opened: trades.length, completed: completed.length, censored: trades.length - completed.length, wins, losses, winRate: completed.length ? round(wins / completed.length) : null, pnl, roi: capital ? round(pnl / capital) : null, capital: round(capital), meanPnl: completed.length ? round(pnl / completed.length) : null } };
}

export function splitSignals(signals) {
  const times = [...new Set(signals.map((s) => s.signalT))].sort((a, b) => a - b);
  const n = times.length;
  if (n < 4) return { train: [], test: [], cutoff: null, reason: 'at least 4 distinct signal timestamps required' };
  const split = Math.max(2, Math.min(n - 2, Math.floor(n * 0.7)));
  const cutoff = times[split];
  return { train: signals.filter((s) => s.signalT < cutoff), test: signals.filter((s) => s.signalT >= cutoff), cutoff, reason: null };
}
export function evaluateAll(tickers, marketMap, histories, resolutions = {}) {
  const signals = tickers.flatMap((ticker) => buildSignals(histories[ticker], marketMap[ticker] || { ticker }));
  const split = splitSignals(signals);
  const results = [];
  for (const strategy of STRATEGIES) for (const scenario of SCENARIOS) {
    const run = (part) => backtest(part, histories, strategy.id, scenario, { resolutions });
    const all = run(signals), train = run(split.train), test = run(split.test);
    results.push({ strategy: strategy.id, scenario: scenario.id, all: all.summary, train: train.summary, test: test.summary, trades: all.trades, skipped: all.skipped });
  }
  const base = results.find((r) => r.strategy === 'fade' && r.scenario === 'base');
  const control = results.find((r) => r.strategy === 'momentum' && r.scenario === 'base');
  const stress = results.find((r) => r.strategy === 'fade' && r.scenario === 'stress');
  const verdict = base?.test.completed >= 20 && base.test.meanPnl > 0 && stress?.test.meanPnl > 0 && control?.test.meanPnl !== null && base.test.meanPnl > control.test.meanPnl ? 'candidate only — not proof of profitability' : 'not established — insufficient or non-positive out-of-sample evidence';
  return { signals, split: { cutoff: split.cutoff, reason: split.reason, train: split.train.length, test: split.test.length }, results, verdict };
}

export function parseBook(raw) {
  const book = raw?.orderbook_fp || raw?.orderbook || raw;
  if (!book) return null;
  const parse = (levels) => Array.isArray(levels) ? levels.map((x) => Array.isArray(x) ? { price: number(x[0]), count: number(x[1]) } : { price: number(x.price), count: number(x.count) }).filter((x) => x.price !== null && x.count !== null && x.price >= 0 && x.price <= 1 && x.count > 0).sort((a, b) => b.price - a.price) : [];
  const yes = parse(book.yes_dollars || book.yesBids), no = parse(book.no_dollars || book.noBids);
  return { yes, no, bestYes: yes[0] || null, bestNo: no[0] || null };
}
export function availableAtAsk(book, side) {
  if (!book) return null;
  const b = parseBook(book);
  if (!b) return null;
  const opposite = side === 'yes' ? b.bestNo : b.bestYes;
  return opposite ? { price: round(1 - opposite.price), count: opposite.count } : null;
}
export function orderFor(ticker, side, price, id, { count = 1, exchangeIndex = null } = {}) {
  if (!ticker || !['yes', 'no'].includes(side) || !Number.isFinite(price) || price <= 0 || price >= 1 || !id || !Number.isFinite(count) || count <= 0) return null;
  const yesPrice = side === 'yes' ? price : round(1 - price);
  if (yesPrice <= 0 || yesPrice >= 1) return null;
  const order = { ticker, side: side === 'yes' ? 'bid' : 'ask', count: count.toFixed(2), price: yesPrice.toFixed(4), time_in_force: 'immediate_or_cancel', self_trade_prevention_type: 'taker_at_cross', client_order_id: id };
  if (Number.isInteger(exchangeIndex)) order.exchange_index = exchangeIndex;
  return order;
}
