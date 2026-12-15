/**
 * Zencoryx1 — pure logic for the Kalshi DEMO live collector (session arena-1293bff5).
 * No network, no clocks, no I/O: everything here is deterministic and unit-tested
 * by scripts/kalshi/selftest.mjs.
 *
 * Official facts used (verified 2026-12-14 against docs.kalshi.com + live demo responses):
 *  - Demo REST base: https://external-api.demo.kalshi.co/trade-api/v2
 *    (https://docs.kalshi.com/getting_started/api_environments)
 *  - Market fields are fixed-point dollar strings: yes_bid_dollars, yes_ask_dollars,
 *    no_bid_dollars, no_ask_dollars, last_price_dollars, volume_fp, open_interest_fp,
 *    notional_value_dollars (https://docs.kalshi.com/api-reference/market/get-markets)
 *  - Orderbook returns bids only: {orderbook_fp:{yes_dollars:[[price,count]..], no_dollars:[...]}},
 *    ascending by price, best bid last; yes_ask = 1 - best no bid
 *    (https://docs.kalshi.com/api-reference/market/get-market-orderbook)
 *  - Settled markets expose result ("yes"|"no"), settlement_value_dollars, settlement_ts
 */

export const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
export const TOPIC_LABELS = {
  gas: 'Gas prices',
  elections: 'Elections',
  culture: 'Culture',
  crypto: 'Crypto',
  golf: 'Golf',
};

/** Keyword rules applied to event/market titles + tickers when the official category
 *  does not map to one of the five topics. Order matters (first match wins). */
const KEYWORD_RULES = [
  ['golf', /(golf|pga tour|\bPGA\b|\bLPGA\b|\bmasters\b|ryder cup|open championship|liv golf|tour championship|fedex cup|rsm classic|birdie|\bcut line\b|scottish open|presidents cup)/i],
  ['crypto', /(bitcoin|\bBTC\b|ethereum|\bETH\b|solana|\bSOL\b|\bXRP\b|ripple|dogecoin|\bDOGE\b|crypto|coinbase|stablecoin|altcoin|memecoin|blockchain|binance|cardano|chainlink|litecoin)/i],
  ['gas', /(gasoline|gas prices?|gas price|pump price|national average gas|gasbuddy|\bAAA\b gas|\bWTI\b|crude oil price|crude oil|\bbrent crude\b|diesel price|\bpetrol\b|natural gas price)/i],
  ['elections', /(election|electoral|\bvoters?\b|\bvote\b|presidential|president|senate|senator|congress|governor|mayor|parliament|prime minister|nominee|candidate|primary election|presidential primary|polling|\bpolls?\b|midterms?|referendum|ballot|caucus|speaker of the house|nato secretary general)/i],
  ['culture', /(oscar|academy award|grammy|emmy|tony award|box office|\bmovie\b|\bfilm\b|\balbum\b|billboard|song of the year|celebrity|taylor swift|person of the year|coachella|eurovision|netflix|streaming|tv series|series finale|award show|festival|pop culture|rotten tomatoes|spotify|season \d.*release)/i],
];

/** Series-ticker prefixes that identify a topic regardless of title text.
 *  Word/suffix boundaries prevent false positives like KXETHIOPIA (Ethiopia) or KXSOLO (Solo). */
const TICKER_RULES = [
  ['golf', /^KX(PGATOUR|PGAPLAYOFF|PGAFUTURE|PGAR\d*LEAD|GOLF|MASTERS|LPGA|RYDER|USOPEN|OPENCHAMP)/i],
  ['crypto', /^KX(CRYPTO|BITCOIN|ETHEREUM)(?:$|[0-9_-]|PRICE|MAX|MIN|[DMWHQY](?:$|[0-9_-]))|^KX(BTC|ETH|SOL|XRP|DOGE)(?:$|[0-9_-]|PRICE|MAX|MIN|[DMWHQY](?:$|[0-9_-]))/i],
  ['gas', /^KX(AAAGAS|GASOLINE|GASPRICE|GASPRICES|DIESEL|PETROL)(?:$|[A-Z0-9_-]*)|^KXGAS(?:$|[0-9_-]|[DMWHQY](?:$|[0-9_-]))/i],
];

/** Official Kalshi event `category` strings mapped to our five topics (checked first). */
const CATEGORY_RULES = [
  ['golf', /\bgolf\b/i],
  ['crypto', /\bcrypto\b|digital asset/i],
  ['gas', /\b(gas|energy|oil)\b/i],
  ['elections', /election|politic/i],
  ['culture', /culture|entertain|\bsocial\b|media|movies|music|television/i],
];

export function normTopic(t) {
  const s = String(t == null ? '' : t).trim().toLowerCase();
  if (TOPICS.includes(s)) return s;
  if (s === 'gas-prices' || s === 'gas prices' || s === 'gas_prices') return 'gas';
  return null;
}

/**
 * Classify an event/market into exactly one of the five topics, or null.
 * @param {{category?:string,title?:string,seriesTicker?:string,eventTicker?:string,marketTitles?:string[]}} e
 */
export function classifyTopic(e) {
  const category = String(e.category || '');
  if (category) {
    for (const [topic, re] of CATEGORY_RULES) {
      if (re.test(category)) return topic;
    }
  }
  const tick = String(e.seriesTicker || e.eventTicker || '');
  if (tick) {
    for (const [topic, re] of TICKER_RULES) {
      if (re.test(tick)) return topic;
    }
  }
  const hay = [e.title || '', e.seriesTicker || '', e.eventTicker || '', ...(e.marketTitles || [])].join(' ');
  for (const [topic, re] of KEYWORD_RULES) {
    if (re.test(hay)) return topic;
  }
  return null;
}

export function num(x) {
  const n = typeof x === 'number' ? x : parseFloat(x);
  return Number.isFinite(n) ? n : 0;
}

export function round(x, d = 4) {
  if (!Number.isFinite(x)) return 0;
  const p = Math.pow(10, d);
  return Math.round(x * p) / p;
}

export function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

/** Parse a /markets row into the compact numeric shape used everywhere else. */
export function parseMarket(m) {
  const notional = num(m.notional_value_dollars) || 1;
  const volume = num(m.volume_fp);
  const volume24h = num(m.volume_24h_fp);
  const openInterest = num(m.open_interest_fp);
  const last = num(m.last_price_dollars);
  return {
    ticker: m.ticker,
    event_ticker: m.event_ticker,
    title: m.title || '',
    yes_sub_title: m.yes_sub_title || '',
    no_sub_title: m.no_sub_title || '',
    status: m.status || '',
    result: m.result || '',
    close_time: m.close_time || '',
    updated_time: m.updated_time || '',
    settlement_value_dollars: m.settlement_value_dollars != null ? num(m.settlement_value_dollars) : null,
    settlement_ts: m.settlement_ts || '',
    last,
    yes_bid: num(m.yes_bid_dollars),
    yes_ask: num(m.yes_ask_dollars),
    no_bid: num(m.no_bid_dollars),
    no_ask: num(m.no_ask_dollars),
    volume,
    volume24h,
    open_interest: openInterest,
    notional,
    // dollar metrics (artifact arithmetic from official fields)
    volume_notional: round(volume * notional, 2),
    est_traded_dollars: round(volume * last, 2),
    oi_notional: round(openInterest * notional, 2),
    rules_primary: String(m.rules_primary || '').slice(0, 500),
    exchange_index: m.exchange_index == null ? null : m.exchange_index,
    api_url: `https://external-api.demo.kalshi.co/trade-api/v2/markets/${m.ticker}`,
  };
}

/** Dollar totals for an event, summed from its parsed markets. */
export function eventDollars(markets) {
  let volume_notional = 0, est_traded_dollars = 0, oi_notional = 0, volume = 0, open_interest = 0, volume24h = 0;
  for (const m of markets) {
    volume_notional += m.volume_notional;
    est_traded_dollars += m.est_traded_dollars;
    oi_notional += m.oi_notional;
    volume += m.volume;
    open_interest += m.open_interest;
    volume24h += m.volume24h;
  }
  return {
    volume_notional: round(volume_notional, 2),
    est_traded_dollars: round(est_traded_dollars, 2),
    oi_notional: round(oi_notional, 2),
    volume: round(volume, 2),
    open_interest: round(open_interest, 2),
    volume24h: round(volume24h, 2),
  };
}

/**
 * Swing detection between two consecutive observations of one market.
 * Tick shape: { t: unixSeconds, last, bid, yesAsk } (all dollars; bid = best YES bid;
 * yesAsk = best YES ask = 1 - best NO bid).
 * - basis "last_price": |Δ last_price_dollars| ≥ threshold, both observations > 0.
 * - basis "quote_mid":  two-sided quotes only (bid > 0 and yesAsk < 1) on both
 *   observations; mid = (bid + yesAsk) / 2; |Δ mid| ≥ threshold.
 * Returns a list of alerts (possibly empty). `threshold` is in dollars (default 0.10).
 */
export function detectSwings(prev, cur, { threshold = 0.10 } = {}) {
  const out = [];
  if (!prev || !cur) return out;
  const pLast = num(prev.last), cLast = num(cur.last);
  if (pLast > 0 && cLast > 0) {
    const d = round(cLast - pLast, 4);
    if (Math.abs(d) >= threshold - 1e-9) {
      out.push({ basis: 'last_price', from: round(pLast, 4), to: round(cLast, 4), delta: d, direction: d > 0 ? 'up' : 'down' });
    }
  }
  const pBid = num(prev.bid), pAsk = num(prev.yesAsk), cBid = num(cur.bid), cAsk = num(cur.yesAsk);
  const pTwoSided = pBid > 0 && pAsk > 0 && pAsk < 1 && pAsk >= pBid;
  const cTwoSided = cBid > 0 && cAsk > 0 && cAsk < 1 && cAsk >= cBid;
  if (pTwoSided && cTwoSided) {
    const pm = round((pBid + pAsk) / 2, 4);
    const cm = round((cBid + cAsk) / 2, 4);
    const d = round(cm - pm, 4);
    if (Math.abs(d) >= threshold - 1e-9) {
      out.push({ basis: 'quote_mid', from: pm, to: cm, delta: d, direction: d > 0 ? 'up' : 'down' });
    }
  }
  return out;
}

/**
 * Transparent HEURISTIC model ("reversion heuristic", not predictive, not financial advice).
 * After a swing of Δ, the model assumes the moved price gives back a fixed fraction
 * (retrace) of the move, so fair_yes = to - retrace * Δ (Δ = to - from, signed).
 * It favours the side that just got cheaper: NO after an upswing, YES after a downswing.
 *   price_side  = to            (side yes)  |  1 - to      (side no)
 *   fair_side   = fair_yes      (side yes)  |  1 - fair_yes (side no)
 *   edge        = fair_side - price_side  (≥ 0 by construction for retrace > 0)
 *   roi         = edge / price_side
 * highRoi = edge ≥ edgeMin AND roi ≥ roiMin AND 0 < price_side < 1.
 */
export function modelScore(toPrice, delta, { retrace = 0.35, edgeMin = 0.05, roiMin = 0.25 } = {}) {
  const to = num(toPrice), d = num(delta);
  if (!(to > 0 && to < 1) || d === 0) {
    return { side: null, modelProb: null, price: null, edge: 0, roi: 0, highRoi: false };
  }
  const side = d > 0 ? 'no' : 'yes';
  const fairYes = clamp(to - retrace * d, 0.01, 0.99);
  const priceSide = side === 'yes' ? to : 1 - to;
  const fairSide = side === 'yes' ? fairYes : 1 - fairYes;
  const edge = round(fairSide - priceSide, 4);
  const roi = priceSide > 0 ? round(edge / priceSide, 4) : 0;
  const highRoi = Boolean(priceSide > 0 && priceSide < 1 && edge >= edgeMin - 1e-9 && roi >= roiMin - 1e-9);
  return { side, modelProb: round(fairYes, 4), price: round(priceSide, 4), edge, roi, highRoi };
}

/** Price to pay for a side given the market's official ask quotes. */
export function askPriceFor(side, market) {
  const p = side === 'yes' ? num(market.yes_ask) : num(market.no_ask);
  return round(p, 4);
}

/** Paper-trade math (fees excluded in ledger — see estimateTakerFee / estimateMakerFee). */
export function openTrade({ contracts, price }) {
  const cost = round(contracts * price, 4);
  return { contracts, price: round(price, 4), cost };
}

/**
 * Estimated Kalshi quadratic trading fee, rounded UP to the cent (conservative non-direct grid).
 * Standard taker formula: ceil(M × 0.07 × C × P × (1 - P)).
 * Standard maker formula: ceil(M × 0.0175 × C × P × (1 - P)) (M = 0 on standard markets).
 * Per-series `fee_multiplier` can differ (e.g. 0 on KXBTCY, maker fees on KXAAAGASM);
 * callers should pass the series multiplier from GET /series/{series_ticker} when known.
 * Sources: https://kalshi.com/fee-schedule and https://docs.kalshi.com/getting_started/fee_rounding
 */
export function estimateTakerFee(contracts, price, multiplier = 1) {
  const c = num(contracts), p = num(price), m = num(multiplier);
  if (!(c > 0) || !(p > 0 && p < 1) || !(m > 0)) return 0;
  const raw = m * 0.07 * c * p * (1 - p);
  return Math.max(0, Math.ceil(raw * 100 - 1e-12) / 100);
}

export function estimateMakerFee(contracts, price, multiplier = 0) {
  const c = num(contracts), p = num(price), m = num(multiplier);
  if (!(c > 0) || !(p > 0 && p < 1) || !(m > 0)) return 0;
  const raw = m * 0.0175 * c * p * (1 - p);
  return Math.max(0, Math.ceil(raw * 100 - 1e-12) / 100);
}

/** Payout + P&L when a binary market settles. settlementValue is 1 or 0 (YES payout). */
export function settleTrade({ side, contracts, cost }, settlementValue) {
  const sv = settlementValue > 0.5 ? 1 : 0;
  const exitPrice = side === 'yes' ? sv : 1 - sv;
  const payout = round(contracts * exitPrice, 4);
  const pnl = round(payout - cost, 4);
  return { exitPrice, payout, pnl, pnlPct: cost > 0 ? round(pnl / cost, 4) : 0, resolution: sv ? 'yes' : 'no' };
}

/** Mark-to-market of an open position at `last` YES price (cost if no price yet). */
export function markPosition(pos, lastYes) {
  const last = num(lastYes);
  const markYes = last > 0 ? last : null;
  const markSide = markYes == null ? pos.entryPrice : (pos.side === 'yes' ? markYes : 1 - markYes);
  const value = round(pos.contracts * markSide, 4);
  const unrealized = round(value - pos.cost, 4);
  return { markSide: round(markSide, 4), value, unrealized, priced: markYes != null };
}

/** Aggregate strategy statistics from cash/positions/closed trades. */
export function strategyStats({ cash, start, positions, closedTrades, unrealized }) {
  const wins = closedTrades.filter((t) => t.pnl > 0).length;
  const losses = closedTrades.filter((t) => t.pnl < 0).length;
  const realizedPnl = round(closedTrades.reduce((s, t) => s + t.pnl, 0), 4);
  const deployed = closedTrades.reduce((s, t) => s + t.cost, 0);
  const avgRoi = deployed > 0 ? round(realizedPnl / deployed, 4) : 0;
  const openCost = positions.reduce((s, p) => s + p.cost, 0);
  const openValue = positions.reduce((s, p) => s + p.value, 0);
  return {
    cash: round(cash, 2),
    start,
    realizedPnl: round(realizedPnl, 2),
    unrealizedPnl: round(unrealized, 2),
    equity: round(cash + openValue, 2),
    openPositions: positions.length,
    openCost: round(openCost, 2),
    closedTrades: closedTrades.length,
    wins,
    losses,
    winRate: closedTrades.length ? round(wins / closedTrades.length, 4) : null,
    avgRoiOnCost: avgRoi,
  };
}

/** Build a Google News RSS search URL for catalyst lookups (candidate headlines only). */
export function newsSearchUrl(title) {
  const q = String(title || '').replace(/[?!]+$/g, '').trim();
  return 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=en-US&gl=US&ceid=US:en';
}

/** Parse <item> entries out of a Google News RSS document (tiny regex parser, no deps). */
export function parseRssItems(xml, limit = 3) {
  const items = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = itemRe.exec(String(xml || ''))) && items.length < limit) {
    const block = m[1];
    const pick = (tag) => {
      const r = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block);
      return r ? r[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : '';
    };
    const title = pick('title');
    const link = pick('link');
    const pubDate = pick('pubDate');
    const source = pick('source');
    if (title && link) items.push({ title: decodeEntities(title), url: link, published: pubDate, source: decodeEntities(source) });
  }
  return items;
}

export function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
}

export const STRATEGIES = [
  {
    id: 'swing-reversion',
    name: 'Swing Reversion (fade the move)',
    tradeType: 'Event-driven mean reversion',
    trigger: 'Every price swing alert (|Δ| ≥ $0.10, either direction)',
    entry: 'Buy the side that just got cheaper at the quoted ask: NO after an upswing, YES after a downswing.',
    exit: 'Hold until the market resolves YES/NO; marked to last price meanwhile.',
    sizing: '10 contracts per trade · max 1 open position per market · max 12 open',
  },
  {
    id: 'model-high-roi',
    name: 'High-ROI Model Picks',
    tradeType: 'Heuristic model selection',
    trigger: 'Only alerts where the reversion heuristic scores edge ≥ $0.05 and ROI ≥ 25%',
    entry: 'Buy the heuristic-favoured (cheaper) side at the quoted ask.',
    exit: 'Hold until the market resolves YES/NO.',
    sizing: '10 contracts per trade · max 1 open position per market · max 12 open',
  },
  {
    id: 'momentum',
    name: 'Swing Momentum (follow the move)',
    tradeType: 'Trend continuation',
    trigger: 'Every price swing alert (|Δ| ≥ $0.10)',
    entry: 'Buy the side that just moved: YES after an upswing, NO after a downswing, at the quoted ask.',
    exit: 'Hold until the market resolves YES/NO.',
    sizing: '10 contracts per trade · max 1 open position per market · max 12 open',
  },
  {
    id: 'resolution-hold',
    name: 'Favorite Hold to Resolution',
    tradeType: 'Resolution carry / hold',
    trigger: 'First sight of a tracked market with last price ≥ $0.70 closing within 7 days',
    entry: 'Buy the leading side (YES) at the quoted ask.',
    exit: 'Hold until the market resolves YES/NO.',
    sizing: '10 contracts per entry · one entry per market · max 3 new entries per run',
  },
];

export const STRATEGY_IDS = STRATEGIES.map((s) => s.id);

/**
 * Verified series fee overrides from Kalshi's official Fee Schedule (July 7, 2026):
 *   https://kalshi.com/fee-schedule
 *   https://kalshi.com/docs/kalshi-fee-schedule.pdf
 * Only explicitly verified examples from page 1 of the schedule are listed here;
 * unlisted series default to standard taker M=1.0, maker M=0.0 (unverified override).
 */
export const SERIES_FEE_OVERRIDES = Object.freeze({
  KXBTCY: { takerMult: 0, makerMult: 0, verified: true, note: 'Fee-free series on kalshi.com/fee-schedule (2026-12-15 fetch).' },
  KXCITRINI: { takerMult: 0, makerMult: 0, verified: true, note: 'Fee-free series on kalshi.com/fee-schedule (2026-12-15 fetch).' },
  KXAAAGASM: { takerMult: 1, makerMult: 1, verified: true, note: 'Listed with maker fee ($0.02–$0.44/100) + taker ($0.07–$1.75/100).' },
  KXBTCMAX125: { takerMult: 1, makerMult: 1, verified: true, note: 'Listed with maker fee ($0.02–$0.44/100) + taker ($0.07–$1.75/100).' },
  KXBTCMAX150: { takerMult: 1, makerMult: 1, verified: true, note: 'Listed with maker fee ($0.02–$0.44/100) + taker ($0.07–$1.75/100).' },
});

/** Extract series prefix from a market ticker or event ticker (e.g. KXBTCY-27JAN0100-B97500 -> KXBTCY). */
export function seriesFromTicker(ticker) {
  const s = String(ticker || '').toUpperCase().trim();
  if (!s) return '';
  return s.split('-')[0] || '';
}

/**
 * Official Kalshi fee formula (July 7, 2026 fee schedule PDF):
 *   taker fee = round_up(M * 0.07   * C * P * (1 - P))
 *   maker fee = round_up(M * 0.0175 * C * P * (1 - P))
 * Official rounding rounds (fee + position_cost) up to the next centicent ($0.0001).
 * `roundTo: 'cent'` rounds up to $0.01 (conservative upper bound matching lib/desk-core.mjs).
 * `overrideMode`: 'verified' (applies SERIES_FEE_OVERRIDES), 'standard' (forces M=1 taker / 0.25x maker).
 */
export function kalshiFee(price, contracts, {
  mode = 'taker',
  multiplier = null,
  seriesTicker = '',
  feeScale = 1,
  roundTo = 'centicent',
  overrideMode = 'verified',
} = {}) {
  const p = num(price);
  const c = num(contracts);
  const scale = num(feeScale, 1);
  if (!(p > 0 && p < 1) || !(c > 0) || !(scale > 0)) return 0;
  const series = seriesFromTicker(seriesTicker);
  const ov = overrideMode === 'verified' ? SERIES_FEE_OVERRIDES[series] : null;
  let m;
  if (multiplier != null) {
    m = num(multiplier);
  } else if (ov) {
    m = mode === 'maker' ? ov.makerMult : ov.takerMult;
  } else {
    m = mode === 'maker' ? 0 : 1;
  }
  if (!(m > 0)) return 0;
  const baseRate = mode === 'maker' ? 0.0175 : 0.07;
  const raw = m * scale * baseRate * c * p * (1 - p);
  const quantum = roundTo === 'cent' ? 100 : 10000;
  return Math.ceil((raw - 1e-12) * quantum) / quantum;
}

/**
 * Classify whether a ≥ $0.10 alert occurred on a liquid two-sided market or looks like
 * an illiquid dead-book flicker / wide-spread mirage. Purely descriptive — never hides alerts.
 */
export function classifyAlertQuality(alert, market = null, orderbook = null, { maxSpread = 0.08, flickerJump = 0.60 } = {}) {
  const from = num(alert && alert.from);
  const to = num(alert && alert.to);
  const absDelta = Math.abs(num(alert && alert.delta, to - from));
  const mBid = market ? num(market.yes_bid) : 0;
  const mAsk = market ? num(market.yes_ask) : 0;
  const obBid = orderbook && orderbook.bestYesBid != null ? num(orderbook.bestYesBid) : 0;
  const obAsk = orderbook && orderbook.impliedYesAsk != null ? num(orderbook.impliedYesAsk) : 0;
  const bid = mBid > 0 ? mBid : obBid;
  const ask = mAsk > 0 && mAsk < 1 ? mAsk : (obAsk > 0 && obAsk < 1 ? obAsk : 0);
  const twoSided = bid > 0 && ask > 0 && ask >= bid;
  const spread = twoSided ? round(ask - bid, 4) : null;
  const topBidSize = orderbook && Array.isArray(orderbook.yesBids) && orderbook.yesBids[0] ? num(orderbook.yesBids[0].count) : null;
  const topAskSize = orderbook && Array.isArray(orderbook.noBids) && orderbook.noBids[0] ? num(orderbook.noBids[0].count) : null;
  const extremePin = (from <= 0.02 || from >= 0.98) || (to <= 0.02 || to >= 0.98);
  const isFlicker = absDelta >= flickerJump - 1e-9 || (absDelta >= 0.40 - 1e-9 && extremePin && (!twoSided || (spread != null && spread > maxSpread)));
  let liquidityFlag = 'no_book';
  let reason = 'No two-sided live order book quote available in snapshot';
  if (isFlicker) {
    liquidityFlag = 'illiquid_flicker';
    reason = `Extreme jump ($${absDelta.toFixed(2)})${extremePin ? ' touching 1–2¢/98–99¢ pin' : ''} — likely dead-book print bounce`;
  } else if (twoSided && spread <= maxSpread + 1e-9) {
    liquidityFlag = 'liquid';
    reason = `Two-sided spread $${spread.toFixed(3)} ≤ $${maxSpread.toFixed(2)}`;
  } else if (twoSided) {
    liquidityFlag = 'wide_spread';
    reason = `Two-sided spread $${spread.toFixed(3)} > $${maxSpread.toFixed(2)}`;
  } else if (bid > 0 || ask > 0) {
    liquidityFlag = 'one_sided';
    reason = 'Only one side of the book is quoted';
  }
  return {
    spread,
    twoSided,
    topBidSize: topBidSize == null ? null : round(topBidSize, 2),
    topAskSize: topAskSize == null ? null : round(topAskSize, 2),
    extremePin,
    isFlicker,
    liquidityFlag,
    reason,
  };
}
