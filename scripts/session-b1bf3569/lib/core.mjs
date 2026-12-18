// Session b1bf3569 — shared constants and pure helpers (no I/O, no secrets).
// Official references are pinned under data/session-b1bf3569/probe/ (see sources.json).

export const SESSION = 'b1bf3569';
export const CLIENT_ORDER_PREFIX = 'b1bf-';

// DEMO hosts only (https://docs.kalshi.com/getting_started/api_environments).
export const DEMO_REST_HOST = 'external-api.demo.kalshi.co';
export const DEMO_HOSTS = Object.freeze(['external-api.demo.kalshi.co', 'demo-api.kalshi.co']);
// Production hosts are listed only so they can be rejected explicitly.
export const PRODUCTION_HOSTS = Object.freeze([
  'external-api.kalshi.com',
  'api.elections.kalshi.com',
  'external-api-ws.kalshi.com',
  'user-ws.kalshi.com',
  'margin-user-ws.kalshi.com',
  'trading-api.kalshi.com',
  'api.kalshi.com',
]);
export const API_ROOT = '/trade-api/v2';
export const DEMO_BASE = `https://${DEMO_REST_HOST}${API_ROOT}`;

/** Throws unless `url` is https on an allowlisted DEMO host under /trade-api/v2. */
export function assertDemoUrl(url) {
  const u = url instanceof URL ? url : new URL(String(url));
  if (u.protocol !== 'https:') throw new Error(`refused: non-https URL (${u.protocol})`);
  if (PRODUCTION_HOSTS.includes(u.host)) throw new Error(`refused: production host ${u.host}`);
  if (!DEMO_HOSTS.includes(u.host)) throw new Error(`refused: host not on the DEMO allowlist (${u.host})`);
  if (u.username || u.password) throw new Error('refused: credentials in URL');
  if (!u.pathname.startsWith(`${API_ROOT}/`)) throw new Error(`refused: path outside ${API_ROOT}`);
  return u;
}

/** Fixed-point string → finite number, else null. Never returns NaN. */
export function num(x) {
  if (x === null || x === undefined || x === '') return null;
  const n = typeof x === 'number' ? x : Number(x);
  return Number.isFinite(n) ? n : null;
}

export function round(x, dp = 6) {
  if (x === null || x === undefined || !Number.isFinite(x)) return null;
  const f = 10 ** dp;
  return Math.round((x + Number.EPSILON) * f) / f;
}

export const isoNow = () => new Date().toISOString();
export const isoFromSec = (s) => new Date(s * 1000).toISOString();
export const dayOf = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Universe and categorisation
// ---------------------------------------------------------------------------

// Kalshi's own `asset_class` values observed on the DEMO perps exchange.
export const TRADABLE_ASSET_CLASSES = Object.freeze(['Equities', 'Indices', 'Energy', 'Metals', 'Crypto', 'FX', 'Rates', 'GPU']);

/** Kalshi's own test listings (underlying MOCK, *TEST* tickers) are never traded or analysed. */
export function isTestMarket(m) {
  const t = String(m.ticker || '').toUpperCase();
  const u = String(m.underlying_ticker || '').toUpperCase();
  return u === 'MOCK' || t.includes('MOCK') || t.includes('TEST');
}

/**
 * Site categories. This mapping is this session's interpretation of the request
 * ("stocks, commodities, futures, perps") in terms of Kalshi's own asset classes;
 * it is shown on every category page. A market can sit in more than one category.
 *   stocks      = Equities (single stocks, ETFs) + Indices
 *   commodities = Metals + Energy
 *   futures     = markets whose ticker ends in FUTURE<n> or that are futures spreads
 *                 (perpetual contracts on front-month futures indices; they have NO expiry)
 *   crypto      = Crypto perps (24/7)
 *   macro       = FX + Rates
 *   other       = GPU compute and anything unmapped
 *   perps       = every market on the exchange (the whole product is perpetual futures)
 */
export function siteCategories(m) {
  const ac = m.asset_class;
  const t = String(m.ticker || '');
  const out = ['perps'];
  if (ac === 'Equities' || ac === 'Indices') out.push('stocks');
  if (ac === 'Metals' || ac === 'Energy') out.push('commodities');
  if (/FUTURE\d*$/.test(t) || t === 'KXBRENTWTI1') out.push('futures');
  if (ac === 'Crypto') out.push('crypto');
  if (ac === 'FX' || ac === 'Rates') out.push('macro');
  if (!['Equities', 'Indices', 'Metals', 'Energy', 'Crypto', 'FX', 'Rates'].includes(ac)) out.push('other');
  return out;
}

export const CATEGORY_LABELS = Object.freeze({
  perps: 'All perps',
  stocks: 'Stocks & indices',
  commodities: 'Commodities',
  futures: 'Futures-linked',
  crypto: 'Crypto',
  macro: 'FX & rates',
  other: 'Other',
});

/** Eligible = active, tradable asset class, not a Kalshi test listing. */
export function isEligibleMarket(m) {
  return m && m.status === 'active' && TRADABLE_ASSET_CLASSES.includes(m.asset_class) && !isTestMarket(m);
}

/** Quantity step: 0.01 contracts when fractional trading is enabled, whole contracts otherwise. */
export function qtyStep(m) {
  return m.fractional_trading_enabled ? 0.01 : 1;
}

/** Largest quantity ≤ notional/price on the market's quantity grid, or 0 when below the minimum. */
export function qtyForNotional(m, notional, price) {
  if (!(price > 0) || !(notional > 0)) return 0;
  const step = qtyStep(m);
  const minq = num(m.minimum_quantity) ?? step;
  const raw = Math.floor(notional / price / step + 1e-9) * step;
  const q = round(raw, 2);
  return q >= minq ? q : 0;
}

/** A two-sided quote is usable when bid>0, ask>bid and the relative spread is within `maxSpread`. */
export function usableQuote(bid, ask, maxSpread = 0.01) {
  if (!(bid > 0) || !(ask > 0) || !(ask > bid)) return false;
  const mid = (bid + ask) / 2;
  return (ask - bid) / mid <= maxSpread;
}

/**
 * Normalise an order book. The DEMO API returns the BEST level LAST in each array
 * (observed 2026-12-18, pinned in probe/api-margin-orderbooks-multi.json) although the
 * OpenAPI description says "ordered from best"; so levels are always re-sorted here.
 */
export function normalizeBook(ob) {
  const lv = (arr) => (Array.isArray(arr) ? arr : [])
    .map((x) => [num(x[0]), num(x[1])])
    .filter((x) => x[0] > 0 && x[1] > 0);
  const asks = lv(ob?.asks).sort((a, b) => a[0] - b[0]);
  const bids = lv(ob?.bids).sort((a, b) => b[0] - a[0]);
  return { asks, bids };
}

/**
 * Walk the book for a taker order of `qty` contracts.
 * side 'buy' consumes asks upward, 'sell' consumes bids downward.
 * `maxSlip` bounds how far beyond the touch the walk may go (fraction of touch price).
 * Returns { filled, avgPrice, touch, worst, levels, slipBps } — filled can be < qty.
 */
export function walkBook(book, side, qty, maxSlip = 0.01) {
  const levels = side === 'buy' ? book.asks : book.bids;
  if (!levels.length || !(qty > 0)) return { filled: 0, avgPrice: null, touch: levels[0]?.[0] ?? null, worst: null, levels: 0, slipBps: null };
  const touch = levels[0][0];
  const limit = side === 'buy' ? touch * (1 + maxSlip) : touch * (1 - maxSlip);
  let left = qty; let cost = 0; let used = 0; let worst = null;
  for (const [p, q] of levels) {
    if (side === 'buy' ? p > limit : p < limit) break;
    const take = Math.min(left, q);
    cost += take * p; left = round(left - take, 6); used += 1; worst = p;
    if (left <= 1e-9) break;
  }
  const filled = round(qty - Math.max(left, 0), 2);
  if (!(filled > 0)) return { filled: 0, avgPrice: null, touch, worst: null, levels: 0, slipBps: null };
  const avgPrice = cost / (qty - Math.max(left, 0));
  const slipBps = (side === 'buy' ? avgPrice / touch - 1 : 1 - avgPrice / touch) * 1e4;
  return { filled, avgPrice: round(avgPrice, 6), touch, worst, levels: used, slipBps: round(slipBps, 3) };
}

// ---------------------------------------------------------------------------
// Candles
// ---------------------------------------------------------------------------

/** Compact bar: [t, bidOpen, askOpen, bidClose, askClose, lastClose, volNotional]. */
export const BAR = Object.freeze({ T: 0, BO: 1, AO: 2, BC: 3, AC: 4, PC: 5, VN: 6 });

export function compactCandle(c) {
  const r4 = (x) => { const n = num(x); return n === null ? null : round(n, 4); };
  return [
    Number(c.end_period_ts),
    r4(c.bid?.open), r4(c.ask?.open), r4(c.bid?.close), r4(c.ask?.close),
    r4(c.price?.close), round(num(c.volume_notional_value_dollars) ?? 0, 2),
  ];
}

export function barMidClose(b, maxSpread = 0.01) {
  return usableQuote(b[BAR.BC], b[BAR.AC], maxSpread) ? (b[BAR.BC] + b[BAR.AC]) / 2 : null;
}
export function barOpenQuote(b, maxSpread = 0.01) {
  return usableQuote(b[BAR.BO], b[BAR.AO], maxSpread) ? { bid: b[BAR.BO], ask: b[BAR.AO] } : null;
}

// ---------------------------------------------------------------------------
// Deterministic RNG (mulberry32) so every bootstrap / permutation is reproducible.
// ---------------------------------------------------------------------------
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Redact anything that looks like key material before it can reach a log or a file. */
export function redact(s) {
  return String(s)
    .replace(/-----BEGIN[\s\S]*?-----END[^-]*-----/g, '[REDACTED PEM]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[REDACTED UUID]')
    .replace(/[A-Za-z0-9+/=]{80,}/g, '[REDACTED B64]');
}
