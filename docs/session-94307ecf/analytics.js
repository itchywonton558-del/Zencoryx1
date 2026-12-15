/* Shared by the browser and Node. No I/O, no wall clock, no market data is fabricated. */
(function (root, factory) {
  const api = factory();
  root.StrategyLab = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
  const TOPIC_LABELS = { gas: 'Gas prices', elections: 'Elections', culture: 'Culture', crypto: 'Crypto', golf: 'Golf' };
  const STRATEGIES = {
    'swing-reversion': 'Fade the swing',
    'momentum': 'Follow the swing',
    'model-high-roi': 'Heuristic high-ROI filter',
    'resolution-hold': 'Favorite hold to resolution',
  };
  const DEMO = 'https://external-api.demo.kalshi.co/trade-api/v2';
  const SOURCES = {
    markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
    orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
    candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
    env: 'https://docs.kalshi.com/getting_started/api_environments',
    keys: 'https://docs.kalshi.com/getting_started/api_keys',
    signing: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
    order: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
    orderRead: 'https://docs.kalshi.com/api-reference/orders/get-order',
    orderList: 'https://docs.kalshi.com/api-reference/orders/get-orders',
    balance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
    positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
    fills: 'https://docs.kalshi.com/api-reference/portfolio/get-fills',
    fees: 'https://help.kalshi.com/trading/fees',
    feesPdf: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
    websocket: 'https://docs.kalshi.com/websockets/websocket-connection',
    githubSecrets: 'https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions',
    githubPages: 'https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site',
  };
  const GATES = { minEvents: 30, minTrades: 100, minTopics: 3, minDays: 7, friction: 0.02, simulations: 4000 };

  function finite(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && !value.trim()) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function round(value, places = 4) {
    if (!Number.isFinite(value)) return null;
    const factor = 10 ** places;
    return Math.round((value + Number.EPSILON) * factor) / factor;
  }
  function marketUrl(ticker) {
    return typeof ticker === 'string' && /^[A-Za-z0-9_.:-]+$/.test(ticker) ? `${DEMO}/markets/${encodeURIComponent(ticker)}` : SOURCES.markets;
  }
  function eventUrl(ticker) {
    return typeof ticker === 'string' && /^[A-Za-z0-9_.:-]+$/.test(ticker) ? `https://kalshi.com/events/${encodeURIComponent(ticker)}` : 'https://demo.kalshi.co/';
  }
  function timestamp(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value * 1000 : null;
    if (typeof value !== 'string' || !value) return null;
    const n = Date.parse(value);
    return Number.isFinite(n) ? n : null;
  }
  function day(value) {
    const n = timestamp(value);
    return n === null ? null : new Date(n).toISOString().slice(0, 10);
  }
  function validTrade(t) {
    if (!t || t.mode !== 'sim' || !t.id || !t.ticker || !t.event_ticker || !t.strategy) return 'missing identity, strategy or paper mode';
    if (!['yes', 'no'].includes(t.side) || !['yes', 'no'].includes(t.resolution)) return 'missing binary side or settlement';
    const q = finite(t.contracts), cost = finite(t.cost), pnl = finite(t.pnl);
    if (q === null || !Number.isInteger(q) || q <= 0 || cost === null || cost < 0 || pnl === null) return 'invalid quantity, cost or P&L';
    const expected = t.side === t.resolution ? q : 0;
    if (Math.abs(expected - cost - pnl) > 0.00001) return 'payout, cost and P&L do not reconcile';
    if (t.payout != null && Math.abs(finite(t.payout) - expected) > 0.00001) return 'payout contradicts binary resolution';
    if (t.exitReason && t.exitReason !== 'resolved') return 'not explicitly settled';
    if (t.closedIso && day(t.closedIso) === null) return 'invalid settlement timestamp';
    return null;
  }
  function cleanTrades(rows) {
    const ids = new Set(), trades = [], rejected = [];
    for (const t of Array.isArray(rows) ? rows : []) {
      const reason = validTrade(t) || (ids.has(t.id) ? 'duplicate trade ID' : null);
      if (reason) { rejected.push({ id: t && t.id ? String(t.id) : null, reason }); continue; }
      ids.add(t.id);
      trades.push({ ...t, contracts: finite(t.contracts), cost: finite(t.cost), pnl: finite(t.pnl), topic: TOPICS.includes(t.topic) ? t.topic : 'unknown' });
    }
    return { trades, rejected };
  }
  function percentile(sorted, q) {
    if (!sorted.length) return null;
    const pos = (sorted.length - 1) * q, i = Math.floor(pos), f = pos - i;
    return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * f;
  }
  function bootstrap(events, iterations = GATES.simulations, seed = 0x94307ecf) {
    if (events.length < 2) return { low: null, high: null, iterations: 0, method: 'event-cluster percentile bootstrap' };
    let state = seed >>> 0 || 1;
    const random = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4294967296; };
    const values = [];
    for (let i = 0; i < iterations; i++) {
      let sum = 0;
      for (let j = 0; j < events.length; j++) sum += events[Math.floor(random() * events.length)].net;
      values.push(sum);
    }
    values.sort((a, b) => a - b);
    return { low: round(percentile(values, 0.025)), high: round(percentile(values, 0.975)), iterations, method: 'event-cluster percentile bootstrap; fixed seed; not a predictive interval' };
  }
  function analyze(trades, options = {}) {
    const friction = finite(options.friction ?? 0);
    if (friction === null || friction < 0 || friction > 1) throw new Error('Friction must be a dollar amount from 0 to 1 per contract');
    const { trades: rows, rejected } = cleanTrades(trades);
    const filtered = rows.filter(t => (!options.strategy || options.strategy === 'all' || t.strategy === options.strategy) && (!options.topic || options.topic === 'all' || t.topic === options.topic));
    const groups = new Map(), topics = new Set(), days = new Set();
    let gross = 0, cost = 0, qty = 0, wins = 0, losses = 0;
    for (const t of filtered) {
      const key = t.event_ticker;
      if (!groups.has(key)) groups.set(key, { event: key, topic: t.topic, trades: 0, gross: 0, cost: 0, quantity: 0, net: 0, source: marketUrl(t.ticker) });
      const g = groups.get(key), charge = friction * t.contracts;
      g.trades++; g.gross += t.pnl; g.cost += charge; g.quantity += t.contracts; g.net += t.pnl - charge;
      gross += t.pnl; cost += charge; qty += t.contracts;
      if (t.pnl > 0) wins++; else if (t.pnl < 0) losses++;
      if (TOPICS.includes(t.topic)) topics.add(t.topic);
      const d = day(t.closedIso || t.closedAt);
      if (d) days.add(d);
    }
    const events = Array.from(groups.values()).sort((a, b) => b.net - a.net || a.event.localeCompare(b.event));
    for (const e of events) { e.gross = round(e.gross); e.cost = round(e.cost); e.net = round(e.net); }
    const net = filtered.length ? round(gross - cost) : null, worst = events.length > 1 ? round(net - events[0].net) : null;
    const interval = bootstrap(events, options.iterations ?? GATES.simulations);
    const checks = {
      events: events.length >= GATES.minEvents,
      trades: filtered.length >= GATES.minTrades,
      topics: topics.size >= GATES.minTopics,
      days: days.size >= GATES.minDays,
      net: net > 0,
      leaveOneOut: worst !== null && worst > 0,
      confidence: interval.low !== null && interval.low > 0,
    };
    return {
      trades: filtered.length, events: events.length, topics: topics.size, days: days.size, gross: filtered.length ? round(gross) : null, cost: filtered.length ? round(cost) : null, net, quantity: qty,
      wins, losses, winRate: filtered.length ? round(wins / filtered.length) : null,
      capital: round(filtered.reduce((n, t) => n + t.cost, 0)),
      roi: filtered.reduce((n, t) => n + t.cost, 0) > 0 ? round(net / filtered.reduce((n, t) => n + t.cost, 0)) : null,
      leaveOneOut: worst, bestEvent: events.length ? events[0] : null, interval, checks,
      status: Object.values(checks).every(Boolean) ? 'candidate_for_forward_validation' : 'insufficient_evidence',
      eventsDetail: events, rejected,
    };
  }
  function strategiesFor(rows) {
    return Array.from(new Set((Array.isArray(rows) ? rows : []).map(t => t && t.strategy).filter(Boolean))).sort();
  }

  // This is intentionally artificial. Each row is a fixture, not a Kalshi observation.
  const FIXTURES = [
    { event: 'SYN-01', topic: 'gas', outcome: 'yes', prices: [0.50, 0.35, 0.42, 0.55, 0.75] },
    { event: 'SYN-02', topic: 'elections', outcome: 'no', prices: [0.50, 0.65, 0.60, 0.58, 0.48] },
    { event: 'SYN-03', topic: 'culture', outcome: 'yes', prices: [0.50, 0.35, 0.32, 0.28, 0.20] },
    { event: 'SYN-04', topic: 'crypto', outcome: 'no', prices: [0.50, 0.65, 0.72, 0.82, 0.90] },
    { event: 'SYN-05', topic: 'golf', outcome: 'yes', prices: [0.50, 0.35, 0.44, 0.55, 0.70] },
    { event: 'SYN-06', topic: 'gas', outcome: 'no', prices: [0.50, 0.65, 0.58, 0.52, 0.43] },
    { event: 'SYN-07', topic: 'elections', outcome: 'yes', prices: [0.50, 0.35, 0.29, 0.22, 0.16] },
    { event: 'SYN-08', topic: 'crypto', outcome: 'no', prices: [0.50, 0.65, 0.70, 0.78, 0.88] },
    { event: 'SYN-09', topic: 'culture', outcome: 'yes', prices: [0.50, 0.35, 0.43, 0.54, 0.66] },
  ];
  function replay(fixtures = FIXTURES, options = {}) {
    const strategy = options.strategy || 'fade', delay = Number.isInteger(options.delay) ? options.delay : 1;
    const friction = finite(options.friction) ?? 0, slippage = finite(options.slippage) ?? 0;
    if (!['fade', 'momentum'].includes(strategy)) throw new Error('Unknown fixture strategy');
    if (delay < 0 || delay > 3 || friction < 0 || friction > 1 || slippage < 0 || slippage > 1) throw new Error('Invalid replay parameters');
    const trades = [];
    for (const f of fixtures) {
      if (!f || !Array.isArray(f.prices) || f.prices.length < 2 || !['yes', 'no'].includes(f.outcome)) continue;
      const previous = f.prices[0], current = f.prices[1], delta = current - previous;
      if (Math.abs(delta) < 0.10 - 1e-9) continue;
      const entryIndex = 1 + delay;
      if (entryIndex >= f.prices.length) continue;
      const direction = delta > 0 ? 'yes' : 'no';
      const side = strategy === 'momentum' ? direction : direction === 'yes' ? 'no' : 'yes';
      const yes = f.prices[entryIndex], price = side === 'yes' ? yes : 1 - yes;
      const entry = round(price + slippage, 4);
      if (entry <= 0 || entry >= 1) continue;
      const payout = f.outcome === side ? 1 : 0;
      trades.push({ event: f.event, topic: f.topic, side, entry, payout, friction, pnl: round(payout - entry - friction), source: SOURCES.candles });
    }
    const net = round(trades.reduce((n, t) => n + t.pnl, 0));
    return { strategy, delay, friction, slippage, trades, net, wins: trades.filter(t => t.pnl > 0).length, label: 'SYNTHETIC FIXTURE ONLY — not a Kalshi observation or evidence of profitability' };
  }
  function executionCandidate(alerts, markets, now, excluded = []) {
    const timestampMs = Number(now);
    if (!Number.isFinite(timestampMs)) return null;
    const exclude = new Set(excluded);
    const byTicker = new Map((Array.isArray(markets) ? markets : []).map(m => [m && m.ticker, m]));
    const candidates = (Array.isArray(alerts) ? alerts : []).filter(a => {
      if (!a || a.origin === 'candlestick' || a.basis !== 'last_price' || !TOPICS.includes(a.topic) || !a.model || a.model.highRoi !== true) return false;
      if (exclude.has(`${a.ticker}:${a.delta > 0 ? 'no' : 'yes'}`)) return false;
      const delta = finite(a.delta), ts = timestamp(a.iso || a.ts);
      if (delta === null || Math.abs(delta) < 0.10 - 1e-9 || ts === null || timestampMs - ts < 0 || timestampMs - ts > 300000) return false;
      const m = byTicker.get(a.ticker);
      return m && m.ticker && m.event_ticker && ['active', 'open'].includes(m.status) && !m.result;
    }).sort((a, b) => (timestamp(b.iso || b.ts) - timestamp(a.iso || a.ts)) || String(a.ticker).localeCompare(String(b.ticker)));
    if (!candidates.length) return null;
    const a = candidates[0], m = byTicker.get(a.ticker);
    return { ticker: a.ticker, event_ticker: m.event_ticker, topic: a.topic, direction: a.delta > 0 ? 'up' : 'down', side: a.delta > 0 ? 'no' : 'yes', alert_id: a.id, alert_ts: timestamp(a.iso || a.ts), source: marketUrl(a.ticker) };
  }
  return { TOPICS, TOPIC_LABELS, STRATEGIES, DEMO, SOURCES, GATES, finite, round, marketUrl, eventUrl, timestamp, day, validTrade, cleanTrades, analyze, strategiesFor, bootstrap, FIXTURES, replay, executionCandidate };
});
