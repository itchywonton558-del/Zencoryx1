// Pure, browser/server-safe domain rules for the Zencoryx demo terminal.
// All upstream values come from Kalshi's DEMO Trade API fixed-point schema.
export const DEMO_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
export const TOPICS = Object.freeze([
  { slug: 'gas', label: 'Gas Prices', short: 'GAS', accent: '#f4b860', contextUrl: 'https://gasprices.aaa.com/', contextLabel: 'AAA Gas Prices' },
  { slug: 'elections', label: 'Elections', short: 'ELXN', accent: '#8da2fb', contextUrl: 'https://www.fec.gov/data/', contextLabel: 'Federal Election Commission' },
  { slug: 'culture', label: 'Culture', short: 'CULT', accent: '#e68cc7', contextUrl: 'https://www.oscars.org/', contextLabel: 'Academy of Motion Picture Arts and Sciences' },
  { slug: 'crypto', label: 'Crypto', short: 'CRYP', accent: '#5eead4', contextUrl: 'https://www.cfbenchmarks.com/', contextLabel: 'CF Benchmarks' },
  { slug: 'golf', label: 'Golf', short: 'GOLF', accent: '#86efac', contextUrl: 'https://www.pgatour.com/leaderboard.html', contextLabel: 'PGA TOUR leaderboard' },
]);
export const TOPIC_MAP = Object.fromEntries(TOPICS.map((topic) => [topic.slug, topic]));
export const OFFICIAL_SOURCES = Object.freeze({
  environments: 'https://docs.kalshi.com/getting_started/api_environments',
  signing: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
  series: 'https://docs.kalshi.com/api-reference/market/get-series-list',
  events: 'https://docs.kalshi.com/api-reference/events/get-events',
  markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  trades: 'https://docs.kalshi.com/api-reference/market/get-trades',
  orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
  candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  lifecycle: 'https://docs.kalshi.com/getting_started/market_lifecycle',
  ordersV2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  fees: 'https://kalshi.com/fee-schedule',
  websockets: 'https://docs.kalshi.com/getting_started/quick_start_websockets',
});

export function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function priceTicks(value) {
  const number = finite(value);
  if (number === null || number < 0 || number > 1) return null;
  return Math.round(number * 10_000);
}

export function fixed(value, digits = 4) {
  const number = finite(value);
  return number === null ? null : number.toFixed(digits);
}

export function marketSource(ticker) {
  return `${DEMO_BASE}/markets/${encodeURIComponent(ticker)}`;
}

export function eventSource(ticker) {
  return `${DEMO_BASE}/events/${encodeURIComponent(ticker)}?with_nested_markets=true`;
}

export function seriesWebsite(seriesTicker) {
  return seriesTicker ? `https://demo.kalshi.co/markets/${encodeURIComponent(String(seriesTicker).toLowerCase())}` : 'https://demo.kalshi.co/';
}

function categoriesOf(series) {
  return new Set([series?.category, ...(Array.isArray(series?.categories) ? series.categories : [])].filter(Boolean));
}

/**
 * Series-first topic mapping. Kalshi documents event.category as deprecated in
 * favor of series-level category. Gas and golf need a narrower product filter
 * inside Economics and Sports; ambiguous products are intentionally excluded.
 */
export function classifySeries(series) {
  if (!series?.ticker) return null;
  const ticker = String(series.ticker).toUpperCase();
  const title = String(series.title || '');
  const categories = categoriesOf(series);
  const haystack = `${ticker} ${title}`;

  if (categories.has('Crypto')) {
    return { topic: 'crypto', method: 'series_category', evidence: 'Kalshi series categories contains Crypto' };
  }
  if (categories.has('Elections')) {
    return { topic: 'elections', method: 'series_category', evidence: 'Kalshi series categories contains Elections' };
  }
  if (categories.has('Entertainment') || categories.has('Culture')) {
    return { topic: 'culture', method: 'series_category', evidence: 'Kalshi series categories contains Entertainment or Culture' };
  }
  if (categories.has('Sports') && /\bgolf\b|\bPGA\b|\bLPGA\b|\bLIV\b|masters tournament|ryder cup|open championship/i.test(haystack)) {
    return { topic: 'golf', method: 'series_category_and_product', evidence: 'Sports series with explicit golf/PGA/LPGA/LIV product terms' };
  }
  const retailFuel = /^(?:KX)?AAAGAS/i.test(ticker) || /^(?:KX)?DIESEL/i.test(ticker) ||
    (/gasoline|diesel|(?:^|\b)gas prices?(?:\b|$)/i.test(title) && !/natural gas|stove|ban/i.test(title));
  if (categories.has('Economics') && retailFuel) {
    return { topic: 'gas', method: 'series_category_and_product', evidence: 'Economics AAA gasoline or diesel price series; natural gas and policy bans excluded' };
  }
  return null;
}

/** Quote mark for display. Swing detection deliberately uses last trades only. */
export function quoteOf(market) {
  const bid = priceTicks(market?.yes_bid_dollars);
  const ask = priceTicks(market?.yes_ask_dollars);
  const last = priceTicks(market?.last_price_dollars);
  const validBid = bid !== null && bid > 0 && bid < 10_000 ? bid : null;
  const validAsk = ask !== null && ask > 0 && ask < 10_000 ? ask : null;
  const validLast = last !== null && last > 0 && last < 10_000 ? last : null;
  let mark = null;
  let basis = null;
  if (validBid !== null && validAsk !== null && validAsk >= validBid && validAsk - validBid <= 2_000) {
    mark = Math.round((validBid + validAsk) / 2);
    basis = 'yes_mid';
  } else if (validLast !== null) {
    mark = validLast;
    basis = 'yes_last';
  } else if (validBid !== null) {
    mark = validBid;
    basis = 'yes_bid_only';
  } else if (validAsk !== null) {
    mark = validAsk;
    basis = 'yes_ask_only';
  }
  return {
    mark_ticks: mark,
    mark: mark === null ? null : mark / 10_000,
    mark_basis: basis,
    swing_ticks: validLast,
    swing_price: validLast === null ? null : validLast / 10_000,
    yes_bid: validBid === null ? null : validBid / 10_000,
    yes_ask: validAsk === null ? null : validAsk / 10_000,
    spread: validBid === null || validAsk === null || validAsk < validBid ? null : (validAsk - validBid) / 10_000,
  };
}

export function marketActivity(market) {
  const volume24 = finite(market?.volume_24h_fp);
  const volumeAll = finite(market?.volume_fp);
  const openInterest = finite(market?.open_interest_fp);
  const contractNotional = finite(market?.notional_value_dollars);
  const last = priceTicks(market?.last_price_dollars);
  return {
    volume_24h_fp: volume24,
    volume_fp: volumeAll,
    open_interest_fp: openInterest,
    // Exact $1 payout notional (or API-supplied per-contract notional), NOT cash turnover.
    dollar_volume_24h: volume24 === null || contractNotional === null ? null : volume24 * contractNotional,
    lifetime_dollar_volume: volumeAll === null || contractNotional === null ? null : volumeAll * contractNotional,
    open_interest_dollars: openInterest === null || contractNotional === null ? null : openInterest * contractNotional,
    // Price-weighted approximation only; blank when no positive last trade exists.
    estimated_turnover_24h: volume24 === null || last === null || last === 0 ? null : volume24 * (last / 10_000),
  };
}

export function eventActivity(markets) {
  const rows = markets.map(marketActivity);
  const sum = (key) => rows.every((row) => row[key] !== null)
    ? rows.reduce((total, row) => total + row[key], 0)
    : rows.some((row) => row[key] !== null)
      ? rows.reduce((total, row) => total + (row[key] || 0), 0)
      : null;
  return {
    volume_24h_fp: sum('volume_24h_fp'),
    dollar_volume_24h: sum('dollar_volume_24h'),
    lifetime_dollar_volume: sum('lifetime_dollar_volume'),
    open_interest_dollars: sum('open_interest_dollars'),
    estimated_turnover_24h: sum('estimated_turnover_24h'),
  };
}

export function compareEventActivity(a, b) {
  const activity = (finite(b.dollar_volume_24h) || 0) - (finite(a.dollar_volume_24h) || 0);
  if (activity) return activity;
  const lifetime = (finite(b.lifetime_dollar_volume) || 0) - (finite(a.lifetime_dollar_volume) || 0);
  if (lifetime) return lifetime;
  return String(a.event_ticker).localeCompare(String(b.event_ticker));
}

/** Kalshi orderbook_fp returns YES and NO BIDS only; derive YES asks from NO bids. */
export function normalizeOrderbook(payload, side = 'yes') {
  const book = payload?.orderbook_fp || {};
  const clean = (levels) => (Array.isArray(levels) ? levels : []).map((level) => {
    const price = priceTicks(level?.[0]);
    const quantity = finite(level?.[1]);
    return price === null || quantity === null || quantity < 0 ? null : { price_ticks: price, price: price / 10_000, quantity };
  }).filter(Boolean);
  const yesBids = clean(book.yes_dollars).sort((a, b) => b.price_ticks - a.price_ticks);
  const noBids = clean(book.no_dollars).sort((a, b) => b.price_ticks - a.price_ticks);
  const yesAsks = noBids.map((level) => ({
    price_ticks: 10_000 - level.price_ticks,
    price: (10_000 - level.price_ticks) / 10_000,
    quantity: level.quantity,
    derived_from: 'no_bid_complement',
  })).sort((a, b) => a.price_ticks - b.price_ticks);
  const noAsks = yesBids.map((level) => ({
    price_ticks: 10_000 - level.price_ticks,
    price: (10_000 - level.price_ticks) / 10_000,
    quantity: level.quantity,
    derived_from: 'yes_bid_complement',
  })).sort((a, b) => a.price_ticks - b.price_ticks);
  const decorate = (rows, bookSide) => rows.map((row) => ({
    ...row,
    side: bookSide,
    cash_liquidity: row.price * row.quantity,
  }));
  return side === 'no'
    ? { bids: decorate(noBids, 'bid'), asks: decorate(noAsks, 'ask') }
    : { bids: decorate(yesBids, 'bid'), asks: decorate(yesAsks, 'ask') };
}

/** Integer-tick swing comparison avoids IEEE-754 false negatives at exactly $0.10. */
export function swingBetween(fromPrice, toPrice, threshold = 1_000) {
  const from = priceTicks(fromPrice);
  const to = priceTicks(toPrice);
  if (from === null || to === null || from === 0 || to === 0) return null;
  const deltaTicks = to - from;
  if (Math.abs(deltaTicks) < threshold) return null;
  return {
    from_price: from / 10_000,
    to_price: to / 10_000,
    delta_ticks: deltaTicks,
    delta: deltaTicks / 10_000,
    direction: deltaTicks > 0 ? 'up' : 'down',
  };
}

export function takerFee(price, contracts, multiplier = 1) {
  const ticks = priceTicks(price);
  const count = finite(contracts);
  const factor = finite(multiplier) ?? 1;
  if (ticks === null || count === null || count <= 0) return null;
  const p = ticks / 10_000;
  // Official schedule: ceil to the next cent. Series-specific terms still govern.
  return Math.max(0, Math.ceil((0.07 * factor * count * p * (1 - p)) * 100 - 1e-10) / 100);
}

export function executableEntry(market, side) {
  if (side === 'yes') {
    const ticks = priceTicks(market?.yes_ask_dollars);
    if (ticks !== null && ticks > 0 && ticks < 10_000) return ticks / 10_000;
    const noBid = priceTicks(market?.no_bid_dollars);
    return noBid !== null && noBid > 0 && noBid < 10_000 ? (10_000 - noBid) / 10_000 : null;
  }
  if (side === 'no') {
    const ticks = priceTicks(market?.no_ask_dollars);
    if (ticks !== null && ticks > 0 && ticks < 10_000) return ticks / 10_000;
    const yesBid = priceTicks(market?.yes_bid_dollars);
    return yesBid !== null && yesBid > 0 && yesBid < 10_000 ? (10_000 - yesBid) / 10_000 : null;
  }
  return null;
}

export function liquidationPrice(market, side) {
  const key = side === 'yes' ? 'yes_bid_dollars' : 'no_bid_dollars';
  const direct = priceTicks(market?.[key]);
  if (direct !== null && direct > 0 && direct < 10_000) return direct / 10_000;
  // Opposite outcome ask = $1 - this outcome's liquidation bid.
  const complement = priceTicks(side === 'yes' ? market?.no_ask_dollars : market?.yes_ask_dollars);
  return complement !== null && complement > 0 && complement < 10_000 ? (10_000 - complement) / 10_000 : null;
}

/**
 * Selective alert model: transparent execution-quality filter, NOT a probability
 * forecast. "High ROI" means >=100% gross payoff-to-cost if the contract wins;
 * expected ROI stays null because no validated probability model exists.
 */
export function scoreSwingCandidate(market, swing, observedAt = Date.now()) {
  if (!swing) return { score: 0, model_liked: false, expected_roi: null };
  const activity = marketActivity(market);
  const quote = quoteOf(market);
  const side = swing.direction === 'up' ? 'yes' : 'no';
  const entry = executableEntry(market, side);
  const bestSize = Math.max(finite(market?.yes_bid_size_fp) || 0, finite(market?.yes_ask_size_fp) || 0);
  const closeMs = Date.parse(market?.close_time || '');
  const hoursToClose = Number.isFinite(closeMs) ? (closeMs - observedAt) / 3_600_000 : null;
  const components = {
    activity: Math.min(25, Math.round(Math.log10(1 + Math.max(0, activity.dollar_volume_24h || 0)) * 5)),
    top_of_book: Math.min(20, Math.round(Math.log10(1 + bestSize) * 7)),
    move: Math.min(20, Math.round(Math.abs(swing.delta_ticks) / 1_000 * 12)),
    spread: quote.spread === null ? 0 : Math.max(0, Math.round(20 - quote.spread * 200)),
    horizon: hoursToClose === null || hoursToClose <= 0 ? 0 : hoursToClose <= 72 ? 15 : hoursToClose <= 24 * 30 ? 8 : 2,
  };
  const score = Object.values(components).reduce((sum, value) => sum + value, 0);
  const grossPayoffRoi = entry !== null && entry > 0 ? (1 - entry) / entry : null;
  const modelLiked = score >= 65 && entry !== null && entry <= 0.50 && quote.spread !== null && quote.spread <= 0.08 &&
    (activity.volume_24h_fp || 0) >= 50 && hoursToClose !== null && hoursToClose > 0 && hoursToClose <= 72 && grossPayoffRoi >= 1;
  return {
    score,
    components,
    model_liked: modelLiked,
    model_version: 'execution-quality-v1',
    candidate_side: side,
    candidate_entry: entry,
    gross_payoff_roi: grossPayoffRoi,
    expected_roi: null,
    caveat: 'Heuristic execution-quality score, not a calibrated probability or expected-return forecast.',
  };
}

export const STRATEGIES = Object.freeze({
  swing_momentum: {
    label: 'Swing momentum', tradeType: 'momentum', stake: 10, target: 0.12, stop: 0.06, maxMinutes: 30,
    description: 'Follow a >=$0.10 last-trade move; enter at the displayed ask; exit at +$0.12, -$0.06, 30 minutes, or resolution.',
  },
  swing_fade: {
    label: 'Wide-spread fade', tradeType: 'mean_reversion', stake: 10, target: 0.08, stop: 0.05, maxMinutes: 15,
    description: 'Fade a >=$0.10 move only when spread <=$0.06; enter at ask; exit at +$0.08, -$0.05, 15 minutes, or resolution.',
  },
  liquid_payoff: {
    label: 'Liquid payoff candidate', tradeType: 'model_candidate', stake: 10, target: 0.15, stop: 0.08, maxMinutes: 240,
    description: 'Follow model-liked moves with <=$0.08 spread, >=50 contracts 24h volume and >=100% gross winning payoff.',
  },
});

export function strategyOrdersForSwing(market, swing, model, at = new Date().toISOString()) {
  if (!swing) return [];
  const orders = [];
  const add = (key, side) => {
    const strategy = STRATEGIES[key];
    const entry = executableEntry(market, side);
    if (!entry) return;
    const quantity = Math.floor(strategy.stake / entry);
    if (quantity < 1) return;
    orders.push({
      strategy: key, trade_type: strategy.tradeType, side, entry_price: entry, quantity,
      entry_fee_estimate: takerFee(entry, quantity), opened_at: at,
    });
  };
  add('swing_momentum', swing.direction === 'up' ? 'yes' : 'no');
  if ((quoteOf(market).spread ?? 1) <= 0.06) add('swing_fade', swing.direction === 'up' ? 'no' : 'yes');
  if (model?.model_liked && model.candidate_entry !== null) add('liquid_payoff', model.candidate_side);
  return orders;
}

export function evaluatePaperExit(trade, market, at = new Date().toISOString()) {
  const result = String(market?.result || '').toLowerCase();
  if (['yes', 'no'].includes(result)) {
    const payout = result === trade.side ? 1 : 0;
    return { exit_price: payout, reason: `resolved_${result}`, fee: 0, resolved: true, at: market.settlement_ts || at };
  }
  const strategy = STRATEGIES[trade.strategy];
  if (!strategy) return null;
  const exitPrice = liquidationPrice(market, trade.side);
  if (exitPrice === null) return null;
  const move = exitPrice - Number(trade.entry_price);
  const ageMinutes = (Date.parse(at) - Date.parse(trade.opened_at)) / 60_000;
  if (move >= strategy.target) return { exit_price: exitPrice, reason: 'target', fee: takerFee(exitPrice, trade.quantity), at };
  if (move <= -strategy.stop) return { exit_price: exitPrice, reason: 'stop', fee: takerFee(exitPrice, trade.quantity), at };
  if (ageMinutes >= strategy.maxMinutes) return { exit_price: exitPrice, reason: 'time_exit', fee: takerFee(exitPrice, trade.quantity), at };
  return null;
}

export function paperPnl(trade, exitPrice, exitFee = 0) {
  const proceeds = Number(trade.quantity) * Number(exitPrice);
  const cost = Number(trade.quantity) * Number(trade.entry_price);
  return proceeds - cost - Number(trade.entry_fee_estimate || 0) - Number(exitFee || 0);
}

export function candlePoints(payload) {
  return (Array.isArray(payload?.candlesticks) ? payload.candlesticks : []).map((candle) => {
    const ticks = priceTicks(candle?.price?.close_dollars);
    const time = finite(candle?.end_period_ts);
    return ticks === null || time === null ? null : { t: time * 1000, p: ticks / 10_000, source: 'candlestick' };
  }).filter(Boolean).sort((a, b) => a.t - b.t);
}

export function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}
