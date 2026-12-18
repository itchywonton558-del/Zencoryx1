#!/usr/bin/env node
/**
 * session 65cd7724 — 24/7 forward PAPER loop for the pre-registered rule
 * H-65CD-1 (late cheap-YES longshot: ask <= $0.05, live two-sided quote,
 * volume in the last 24 h before close, 1 contract per event, hold to
 * settlement). Rules frozen in scripts/session-65cd7724/HYPOTHESIS.md
 * (Appendix: forward paper protocol).
 *
 * Public, unauthenticated Kalshi DEMO REST only — no API key, no signing, no
 * account access, no order placement. Every position is simulated paper money
 * sized at 1 contract. Official docs:
 *   https://docs.kalshi.com/getting_started/demo_env
 *   https://docs.kalshi.com/getting_started/api_environments
 *   https://docs.kalshi.com/api-reference/market/get-markets
 *   https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *   https://docs.kalshi.com/getting_started/market_lifecycle
 *   https://kalshi.com/docs/kalshi-fee-schedule.pdf
 *
 * Each run:
 *   1. Reads the committed paper ledger + loop state.
 *   2. Reads live demo markets closing 1..24 h from now (public /markets),
 *      or a fixture directory when FORWARD_FIXTURES is set.
 *   3. Opens at most ONE new paper position per run (one per event ever,
 *      one per ticker ever) when the frozen rule qualifies.
 *   4. Refreshes open positions from the public API and settles ONLY from a
 *      recorded `result` (yes/no) — never inferred.
 *   5. Mirrors sanitized outputs to data/session-65cd7724/ and
 *      docs/session-65cd7724/data/ for GitHub Pages.
 *
 * Env (tests / fixtures):
 *   FORWARD_DATA_DIR=<dir>   redirect outputs
 *   FORWARD_SITE_DIR=<dir>   redirect the site mirror
 *   FORWARD_FIXTURES=<dir>   read markets.json / resolutions.json / catalogs.json / candles.json
 *   FORWARD_NOW=<ms>         pin the clock
 *   FORWARD_OFFLINE=1        do not touch the network (uses fixtures or committed snapshot)
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takerFee } from '../strategy-lab/fees.mjs';
import { classifyTopic, newsSearchUrl, parseRssItems } from '../kalshi/lib.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const API_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2'; // demo ONLY
export const RELAY_SUMMARY_URL = 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary';
export const HYPOTHESIS_ID = 'H-65CD-1';
export const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
export const RULE = Object.freeze({
  windowSeconds: 86400,
  minLeadSeconds: 3600,
  maxAskCheapYes: 0.05,
  minBidCheapNo: 0.95,
  contracts: 1,
  onePerEvent: true,
  onePerTicker: true,
  maxNewPerRun: 1,
  maxOpenPositions: 10,
  noEntryDeadlineDays: 14,
  minSettledForKill: 20,
});
export const SOURCES = Object.freeze({
  demoEnv: 'https://docs.kalshi.com/getting_started/demo_env',
  apiEnvs: 'https://docs.kalshi.com/getting_started/api_environments',
  markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
  lifecycle: 'https://docs.kalshi.com/getting_started/market_lifecycle',
  feesPdf: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  feeRounding: 'https://docs.kalshi.com/getting_started/fee_rounding',
  createOrder: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  hypothesis: 'scripts/session-65cd7724/HYPOTHESIS.md',
});

const round4 = (x) => Math.round(x * 10000) / 10000;
const num = (x) => {
  if (x == null || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
const iso = (ms) => new Date(ms).toISOString();
const sec = (ms) => Math.floor(ms / 1000);

function readJson(p, dflt) {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return dflt;
  }
}
function writeJson(p, value) {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, `${JSON.stringify(value, null, 2)}\n`);
}

export function dataDir() {
  return process.env.FORWARD_DATA_DIR ? path.resolve(process.env.FORWARD_DATA_DIR) : path.join(ROOT, 'data/session-65cd7724');
}
export function siteDataDir() {
  return process.env.FORWARD_SITE_DIR ? path.resolve(process.env.FORWARD_SITE_DIR) : path.join(ROOT, 'docs/session-65cd7724/data');
}
export function nowMs() {
  return process.env.FORWARD_NOW ? Number(process.env.FORWARD_NOW) : Date.now();
}
export function entryFeeFor(price, seriesTicker) {
  return takerFee(price, 1, { seriesTicker, rounding: 'cent' });
}

// --------------------------------------------------------------------- parse
/**
 * Normalize one public /markets row (fixed-point dollar strings) to numbers.
 * Missing fields stay null — never defaulted to 0 silently.
 */
export function parsePublicMarket(m) {
  if (!m || !m.ticker) return null;
  const closeMs = m.close_time ? Date.parse(m.close_time) : NaN;
  const series = m.series_ticker || String(m.event_ticker || m.ticker).split('-')[0];
  return {
    ticker: m.ticker,
    event_ticker: m.event_ticker || null,
    series_ticker: series || null,
    market_type: m.market_type || null,
    title: m.title || null,
    yes_sub_title: m.yes_sub_title || null,
    status: m.status || null,
    result: m.result || null,
    close_ms: Number.isFinite(closeMs) ? closeMs : null,
    close_time: m.close_time || null,
    settlement_ts: m.settlement_ts || null,
    settlement_value_dollars: num(m.settlement_value_dollars),
    yes_bid: num(m.yes_bid_dollars),
    yes_ask: num(m.yes_ask_dollars),
    no_bid: num(m.no_bid_dollars),
    no_ask: num(m.no_ask_dollars),
    last: num(m.last_price_dollars),
    volume: num(m.volume_fp),
    volume_24h: num(m.volume_24h_fp),
    open_interest: num(m.open_interest_fp),
    mve: Boolean(m.mve_collection_ticker || /MVE/i.test(m.ticker) || /MVE/i.test(m.event_ticker || '')),
    is_binary: (m.market_type || 'binary') === 'binary',
    api_url: `${API_BASE}/markets/${encodeURIComponent(m.ticker)}`,
    kalshi_url: `https://kalshi.com/events/${encodeURIComponent(m.event_ticker || m.ticker)}`,
    source_url: `${API_BASE}/markets/${encodeURIComponent(m.ticker)}`,
  };
}

/** Topic via the repo's official-category/keyword classifier; null when unknown. */
export function topicOf(market) {
  const t = classifyTopic({
    title: `${market.title || ''} ${market.yes_sub_title || ''}`,
    seriesTicker: market.series_ticker,
    eventTicker: market.event_ticker,
  });
  return t || 'other';
}

/** Is a normalized market inside the frozen 1 h .. 24 h pre-close window at `nowMs`? */
export function inWindow(m, now) {
  if (!m || m.close_ms == null) return false;
  const lead = (m.close_ms - now) / 1000;
  return lead >= RULE.minLeadSeconds && lead <= RULE.windowSeconds;
}

/**
 * Is this market a valid H-65CD-1 entry candidate right now?
 * Returns { ok, reason, ... } — reason documents every rejection.
 */
export function qualify(m, now, opts = {}) {
  if (!m) return { ok: false, reason: 'unparseable row' };
  if (m.mve) return { ok: false, reason: 'multivariate (MVE) combo market — not a single binary' };
  if (!m.is_binary) return { ok: false, reason: `market_type=${m.market_type} (not binary)` };
  if (m.result && m.result !== '') return { ok: false, reason: `result already recorded (${m.result})` };
  if (m.status && !['active', 'open'].includes(m.status)) return { ok: false, reason: `status=${m.status}` };
  if (!inWindow(m, now)) return { ok: false, reason: 'outside 1h..24h pre-close window' };
  if (m.yes_bid == null || m.yes_ask == null) return { ok: false, reason: 'missing quote' };
  if (!(m.yes_bid > 0)) return { ok: false, reason: 'no yes_bid (one-sided book)' };
  if (!(m.yes_ask > 0 && m.yes_ask < 1)) return { ok: false, reason: 'yes_ask at bound (0 or 1)' };
  if (!(m.yes_bid < m.yes_ask)) return { ok: false, reason: 'crossed/locked quote' };
  if (!(m.yes_ask <= RULE.maxAskCheapYes)) return { ok: false, reason: `yes_ask ${m.yes_ask} > ${RULE.maxAskCheapYes}` };
  if (!(m.volume_24h > 0)) return { ok: false, reason: 'no volume in last 24h (volume_24h_fp = 0 or null)' };
  if (!opts || opts.topicScope !== false) {
    const topic = topicOf(m);
    if (!TOPICS.includes(topic)) return { ok: false, reason: `topic ${topic} outside the five brief topics`, outOfTopic: true };
  }
  return { ok: true, reason: 'qualifies', side: 'yes', price: m.yes_ask };
}

/** Scan the universe, return candidates + near-miss diagnostics. */
export function scanUniverse(markets, now, opts = {}) {
  const inWin = markets.filter((m) => inWindow(m, now));
  const candidates = [];
  const rejected = {};
  const validAsks = [];
  let outOfTopic = 0;
  for (const m of inWin) {
    const q = qualify(m, now, opts);
    if (q.ok) candidates.push({ market: m, reason: q.reason });
    else {
      const key = q.reason.replace(/\d+\.\d+/g, '#');
      rejected[key] = (rejected[key] || 0) + 1;
      if (q.outOfTopic) outOfTopic += 1;
    }
    if (!m.mve && m.is_binary && m.yes_bid > 0 && m.yes_ask > 0 && m.yes_ask < 1 && m.yes_bid < m.yes_ask) {
      validAsks.push(m);
    }
  }
  validAsks.sort((a, b) => a.yes_ask - b.yes_ask || a.ticker.localeCompare(b.ticker));
  candidates.sort((a, b) => (b.market.volume_24h || 0) - (a.market.volume_24h || 0) || a.market.ticker.localeCompare(b.market.ticker));
  const cheapNo = inWin.filter(
    (m) => !m.mve && m.is_binary && !m.result && (m.volume_24h || 0) > 0 && m.yes_bid >= RULE.minBidCheapNo && m.yes_ask > m.yes_bid && m.yes_ask <= 1,
  );
  return {
    windowMarkets: inWin.length,
    scanned: markets.length,
    candidates,
    outOfTopic,
    cheapNoCandidates: cheapNo.length,
    rejectedReasons: rejected,
    validQuoteCount: validAsks.length,
    lowestAsks: validAsks.slice(0, 10).map((m) => ({
      ticker: m.ticker,
      yes_bid: m.yes_bid,
      yes_ask: m.yes_ask,
      volume_24h: m.volume_24h,
      hours_to_close: round4((m.close_ms - now) / 3600000),
    })),
  };
}

// -------------------------------------------------------------------- ledger
export function newLedger() {
  return {
    schema: 'zencoryx-session-65cd7724-paper-ledger-v1',
    hypothesis: HYPOTHESIS_ID,
    note: 'Simulated paper trades only (1 contract each, Kalshi DEMO data, public unauthenticated reads). No order was placed.',
    trades: [],
  };
}

export function openPaperTrade(market, now, { reason } = {}) {
  const price = market.yes_ask;
  const fee = entryFeeFor(price, market.series_ticker);
  const ts = sec(now);
  const topic = topicOf(market);
  const hoursToClose = round4((market.close_ms - now) / 3600000);
  const spread = round4(market.yes_ask - market.yes_bid);
  return {
    id: `${HYPOTHESIS_ID}|${market.ticker}|${ts}`,
    strategy: HYPOTHESIS_ID,
    label: 'H-65CD-1 late cheap-YES longshot (pre-registered, paper)',
    ticker: market.ticker,
    event_ticker: market.event_ticker,
    series_ticker: market.series_ticker,
    topic,
    title: market.title,
    side: 'yes',
    contracts: RULE.contracts,
    entry_price: price,
    entry_fee: fee,
    entry_bid: market.yes_bid,
    entry_spread: spread,
    volume_24h: market.volume_24h,
    hours_to_close_at_entry: hoursToClose,
    window_tag: '24h',
    price_bucket: price <= 0.02 ? '<=0.02' : price <= 0.03 ? '0.03' : '0.04-0.05',
    status: 'open',
    result: null,
    payout: null,
    pnl: null,
    opened_ts: ts,
    opened_iso: iso(now),
    close_time: market.close_time,
    settled_ts: null,
    settled_iso: null,
    reasoning: {
      rule: 'ask <= $0.05, 0 < bid < ask < 1, volume_24h > 0, 1h..24h before close_time, 1 contract, hold to settlement',
      why: reason || 'qualifies under the frozen rule',
      ask_vs_fair: `market implies ${(price * 100).toFixed(1)}% YES; historical demo calibration for this ask bucket was higher (see lab.html)`,
      fee_model: `takerFee(${price}, 1) cent-rounded = ${fee}`,
      breakeven_win_rate: round4(price + fee),
      categories: { topic, series: market.series_ticker, price_bucket: price <= 0.02 ? '<=0.02' : price <= 0.03 ? '0.03' : '0.04-0.05', hours_to_close_bucket: hoursToClose <= 3 ? '1-3h' : hoursToClose <= 12 ? '3-12h' : '12-24h' },
    },
    catalysts: [],
    sources: {
      market_api: market.api_url,
      kalshi_event: market.kalshi_url,
      candles_api: `${API_BASE}/series/${encodeURIComponent(market.series_ticker)}/markets/${encodeURIComponent(market.ticker)}/candlesticks?period_interval=60`,
      hypothesis: SOURCES.hypothesis,
      fee_schedule: SOURCES.feesPdf,
      lifecycle: SOURCES.lifecycle,
      markets_doc: SOURCES.markets,
    },
  };
}

/** Settle an open trade ONLY from a recorded result (yes/no). Returns changed trade. */
export function settlePaperTrade(trade, market, now) {
  if (!trade || trade.status !== 'open' || !market) return trade;
  const result = market.result;
  if (result !== 'yes' && result !== 'no') return trade;
  const payout = result === 'yes' ? 1 : 0;
  const pnl = round4(payout - trade.entry_price - trade.entry_fee);
  return {
    ...trade,
    status: 'settled',
    result,
    payout,
    pnl,
    settled_ts: sec(now),
    settled_iso: iso(now),
    settlement_value_dollars: market.settlement_value_dollars ?? null,
    settlement_ts: market.settlement_ts || null,
    settle_reasoning: `recorded result="${result}" on ${market.api_url}; payout $${payout} − entry $${trade.entry_price} − fee $${trade.entry_fee} = $${pnl}`,
  };
}

export function summarizeLedger(trades) {
  const settled = trades.filter((t) => t.status === 'settled');
  const open = trades.filter((t) => t.status === 'open');
  const realized = round4(settled.reduce((s, t) => s + (t.pnl || 0), 0));
  const wins = settled.filter((t) => (t.pnl || 0) > 0).length;
  const by = (keyFn) => {
    const out = {};
    for (const t of trades) {
      const k = keyFn(t) || 'unknown';
      const c = (out[k] = out[k] || { trades: 0, open: 0, settled: 0, wins: 0, realizedPnl: 0, fees: 0 });
      c.trades += 1;
      c.fees = round4(c.fees + (t.entry_fee || 0));
      if (t.status === 'settled') {
        c.settled += 1;
        c.realizedPnl = round4(c.realizedPnl + (t.pnl || 0));
        if ((t.pnl || 0) > 0) c.wins += 1;
      } else c.open += 1;
    }
    return out;
  };
  return {
    total: trades.length,
    open: open.length,
    settled: settled.length,
    wins,
    losses: settled.filter((t) => (t.pnl || 0) < 0).length,
    winRate: settled.length ? round4(wins / settled.length) : null,
    realizedPnl: realized,
    feesPaid: round4(trades.reduce((s, t) => s + (t.entry_fee || 0), 0)),
    avgEntryPrice: trades.length ? round4(trades.reduce((s, t) => s + (t.entry_price || 0), 0) / trades.length) : null,
    byTopic: by((t) => t.topic),
    bySeries: by((t) => t.series_ticker),
    byStatus: by((t) => t.status),
    byPriceBucket: by((t) => t.price_bucket),
  };
}

/** Kill / retirement rules (pre-registered in the forward protocol appendix). */
export function killCheck(state, ledger, now) {
  const trades = ledger.trades || [];
  const settled = trades.filter((t) => t.status === 'settled');
  const firstRun = state.firstRunMs || now;
  const days = (now - firstRun) / 86400000;
  if (state.killed) return { killed: true, reason: state.killReason, checkedAt: iso(now) };
  if (trades.length === 0 && days >= RULE.noEntryDeadlineDays) {
    return { killed: true, reason: `no qualifying entry within ${RULE.noEntryDeadlineDays} days of the first run`, checkedAt: iso(now) };
  }
  if (settled.length >= RULE.minSettledForKill) {
    const realized = settled.reduce((s, t) => s + (t.pnl || 0), 0);
    if (realized <= 0) return { killed: true, reason: `${settled.length} settled trades with realized paper P&L ${round4(realized)} <= 0`, checkedAt: iso(now) };
  }
  return { killed: false, reason: null, checkedAt: iso(now) };
}

// ---------------------------------------------------------------- network IO
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

/**
 * Public GET with bounded retry + backoff. The demo REST API rate-limits
 * bursts (HTTP 429); honour Retry-After when present, else exponential
 * backoff with jitter. Every attempt is a plain unauthenticated GET.
 */
async function getJson(url, { fetchImpl = fetch, timeout = 20000, tries = 4, baseDelayMs = 1200, maxDelayMs = 9000, sleepImpl = sleep } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const res = await fetchImpl(url, { headers: { Accept: 'application/json', 'User-Agent': 'zencoryx-session-65cd7724-paper/1.0' }, signal: AbortSignal.timeout(timeout) });
      if (RETRY_STATUS.has(res.status)) {
        const retryAfter = Number(res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : NaN);
        const delay = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(maxDelayMs, retryAfter * 1000)
          : Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        await sleepImpl(delay + 200);
        lastErr = new Error(`HTTP ${res.status} for ${url}`);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
      const retryable = /HTTP (429|5\d\d)|fetch failed|timeout|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(String(e.message || e));
      if (!retryable || attempt === tries - 1) break;
      await sleepImpl(Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) + 200);
    }
  }
  throw lastErr || new Error(`request failed for ${url}`);
}

export async function fetchUniverse(now, { fetchImpl = fetch, maxPagesPerWindow = 40, windows = 4, paceMs = 150, budgetMs = 480000, sleepImpl = sleep } = {}) {
  // Split the 24 h window into `windows` contiguous chunks so pagination order
  // (close-time desc) cannot hide the soonest-closing markets behind a cursor cap.
  // Pages are paced (paceMs) and retried with backoff (getJson) because the
  // public demo API returns HTTP 429 on bursts. A wall-clock budget bounds the
  // sweep; hitting it marks coverage incomplete instead of running forever.
  const out = [];
  const perWindow = [];
  const warnings = [];
  const t0 = sec(now) + RULE.minLeadSeconds;
  const t1 = sec(now) + RULE.windowSeconds;
  const span = Math.max(1, Math.floor((t1 - t0) / windows));
  const deadline = Date.now() + budgetMs;
  let coveredAll = true;
  for (let w = 0; w < windows; w += 1) {
    const lo = t0 + w * span;
    const hi = w === windows - 1 ? t1 : lo + span;
    let cursor = '';
    let pages = 0;
    let exhausted = false;
    let failed = null;
    do {
      if (Date.now() > deadline) {
        failed = 'sweep budget exhausted';
        break;
      }
      if (pages > 0) await sleepImpl(paceMs);
      const qs = new URLSearchParams({
        min_close_ts: String(lo),
        max_close_ts: String(hi),
        mve_filter: 'exclude',
        limit: '1000',
      });
      if (cursor) qs.set('cursor', cursor);
      const url = `${API_BASE}/markets?${qs.toString()}`;
      try {
        const page = await getJson(url, { fetchImpl, sleepImpl });
        out.push(...(page.markets || []).map(parsePublicMarket).filter(Boolean));
        cursor = page.cursor || '';
        pages += 1;
      } catch (e) {
        failed = String(e.message || e).slice(0, 160);
        warnings.push(`window ${w + 1}: ${failed}`);
        coveredAll = false;
        break;
      }
    } while (cursor && pages < maxPagesPerWindow);
    exhausted = !cursor && !failed;
    if (!exhausted) {
      coveredAll = false;
      if (failed) warnings.push(`window ${w + 1} incomplete (${failed}); some markets in [${lo},${hi}] may be unscanned`);
      else warnings.push(`window ${w + 1} hit the ${maxPagesPerWindow}-page cap; some markets in [${lo},${hi}] may be unscanned`);
    }
    perWindow.push({ fromTs: lo, toTs: hi, pages, exhausted, failed });
  }
  const dedup = new Map();
  for (const m of out) dedup.set(m.ticker, m);
  return {
    markets: [...dedup.values()],
    pages: perWindow.reduce((a, w) => a + w.pages, 0),
    windows: perWindow,
    cursorExhausted: coveredAll,
    warnings,
  };
}

export async function fetchTickers(tickers, { fetchImpl = fetch } = {}) {
  if (!tickers.length) return [];
  const url = `${API_BASE}/markets?tickers=${encodeURIComponent(tickers.join(','))}`;
  const r = await getJson(url, { fetchImpl });
  return (r.markets || []).map(parsePublicMarket).filter(Boolean);
}

export async function fetchCandles(series, ticker, now, { fetchImpl = fetch } = {}) {
  const start = sec(now) - 7 * 86400;
  const qs = new URLSearchParams({ start_ts: String(start), end_ts: String(sec(now)), period_interval: '60' });
  const url = `${API_BASE}/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(ticker)}/candlesticks?${qs.toString()}`;
  const r = await getJson(url, { fetchImpl, timeout: 15000 });
  const points = (r.candlesticks || [])
    .map((c) => ({
      t: c.end_period_ts,
      last: c.price?.close_dollars != null ? num(c.price.close_dollars) : null,
      bid: c.yes_bid?.close_dollars != null ? num(c.yes_bid.close_dollars) : null,
      ask: c.yes_ask?.close_dollars != null ? num(c.yes_ask.close_dollars) : null,
      v: c.volume != null ? num(c.volume) : null,
    }))
    .filter((p) => p.t != null);
  return { url, points: points.slice(-240) };
}

export async function fetchCatalysts(title, { fetchImpl = fetch } = {}) {
  try {
    const url = newsSearchUrl(title);
    const res = await fetchImpl(url, { headers: { Accept: 'application/rss+xml' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { url, items: [], error: `HTTP ${res.status}` };
    const xml = await res.text();
    const items = parseRssItems(xml, 3).map((i) => ({ ...i, note: 'candidate headline from Google News RSS; causality with the market price is NOT established' }));
    return { url, items };
  } catch (e) {
    return { url: newsSearchUrl(title), items: [], error: String(e.message || e).slice(0, 120) };
  }
}

export async function fetchExchangeStatus({ fetchImpl = fetch } = {}) {
  try {
    const r = await getJson(`${API_BASE}/exchange/status`, { fetchImpl, timeout: 10000 });
    return { exchange_active: r.exchange_active === true, trading_active: r.trading_active === true };
  } catch (e) {
    return { exchange_active: null, trading_active: null, error: String(e.message || e).slice(0, 120) };
  }
}

/** Public relay account summary (read-only, schema-validated; never credentials). */
export function validateAccountSummary(doc) {
  if (!doc || typeof doc !== 'object') return { ok: false, reason: 'no document' };
  if (!doc.balance || typeof doc.balance.cashDollars !== 'number') return { ok: false, reason: 'missing balance.cashDollars' };
  if (!doc.counts || typeof doc.counts.positions !== 'number') return { ok: false, reason: 'missing counts.positions' };
  if (!Array.isArray(doc.positions) || !Array.isArray(doc.orders)) return { ok: false, reason: 'positions/orders not arrays' };
  return { ok: true, reason: 'schema ok' };
}
export function sanitizeAccountSummary(doc, fetchedAtIso) {
  const v = validateAccountSummary(doc);
  if (!v.ok) return { status: 'unavailable', fetchedAt: fetchedAtIso, reason: v.reason, source: RELAY_SUMMARY_URL };
  const positions = doc.positions.slice(0, 50).map((p) => ({
    ticker: p.ticker,
    position: p.position,
    marketExposureDollars: p.marketExposureDollars ?? null,
    realizedPnlDollars: p.realizedPnlDollars ?? null,
    feesPaidDollars: p.feesPaidDollars ?? null,
    lastUpdatedTs: p.lastUpdatedTs ?? null,
  }));
  const orders = doc.orders.slice(0, 50).map((o) => ({
    ticker: o.ticker,
    side: o.side ?? null,
    action: o.action ?? null,
    status: o.status ?? null,
    priceDollars: o.priceDollars ?? null,
    fillCount: o.fillCount ?? null,
    createdTime: o.createdTime ?? null,
  }));
  return {
    status: 'ok',
    fetchedAt: fetchedAtIso,
    source: RELAY_SUMMARY_URL,
    relayGeneratedAt: doc.generatedAt || null,
    environment: doc.environment || null,
    sourceDescription: doc.source || null,
    note: 'Public relay projection of the signed Kalshi DEMO account (maintained by another session); read-only, no identifiers, no credentials. Not this session\'s trading.',
    balance: {
      cashDollars: doc.balance.cashDollars,
      portfolioValueDollars: doc.balance.portfolioValueDollars ?? null,
      updatedTs: doc.balance.updatedTs ?? null,
    },
    counts: doc.counts,
    positions,
    orders,
  };
}

// ------------------------------------------------------------------ run once
export async function runOnce(opts = {}) {
  const dir = dataDir();
  const siteDir = siteDataDir();
  const now = nowMs();
  const fetchImpl = opts.fetchImpl || fetch;
  const fixtures = process.env.FORWARD_FIXTURES || null;
  const offline = Boolean(opts.offline) || process.env.FORWARD_OFFLINE === '1';

  const ledgerPath = path.join(dir, 'paper-ledger.json');
  const statePath = path.join(dir, 'loop-state.json');
  const scanPath = path.join(dir, 'scan.json');
  const candlesPath = path.join(dir, 'candles.json');
  const accountPath = path.join(dir, 'actual-summary.json');

  const ledger = readJson(ledgerPath, newLedger());
  if (!Array.isArray(ledger.trades)) ledger.trades = [];
  const state = readJson(statePath, {
    schema: 'zencoryx-session-65cd7724-loop-state-v1',
    firstRunMs: now,
    runs: 0,
    lastRun: null,
    killed: false,
    killReason: null,
  });
  if (!state.firstRunMs) state.firstRunMs = now;

  const warnings = [];
  let universe = { markets: [], pages: 0, cursorExhausted: false, warnings: [] };
  let source = 'live-demo-rest';

  if (fixtures) {
    const raw = readJson(path.join(fixtures, 'markets.json'), []);
    const rows = Array.isArray(raw) ? raw : raw.markets || [];
    universe = { markets: rows.map(parsePublicMarket).filter(Boolean), pages: 1, cursorExhausted: true, warnings: [] };
    source = 'fixture';
  } else if (offline) {
    const raw = readJson(path.join(ROOT, 'data/live/markets.json'), {});
    const rows = Array.isArray(raw) ? raw : raw.markets || [];
    universe = {
      markets: rows.map((m) => normalizeSnapshotMarket(m)).filter(Boolean),
      pages: 1,
      cursorExhausted: true,
      warnings: ['offline mode: committed data/live/markets.json snapshot is not a 1..24h close filter'],
    };
    source = 'offline-snapshot';
  } else {
    try {
      universe = await fetchUniverse(now, { fetchImpl });
      warnings.push(...universe.warnings);
      if (!universe.markets.length) {
        const raw = readJson(path.join(ROOT, 'data/live/markets.json'), {});
        const rows = Array.isArray(raw) ? raw : raw.markets || [];
        universe = { ...universe, markets: rows.map((m) => normalizeSnapshotMarket(m)).filter(Boolean), warnings: [...warnings, 'live universe empty; fell back to committed snapshot'] };
        source = 'offline-snapshot-fallback';
      }
    } catch (e) {
      warnings.push(String(e.message || e).slice(0, 200));
      const raw = readJson(path.join(ROOT, 'data/live/markets.json'), {});
      const rows = Array.isArray(raw) ? raw : raw.markets || [];
      universe = { markets: rows.map((m) => normalizeSnapshotMarket(m)).filter(Boolean), pages: 0, cursorExhausted: false, warnings };
      source = 'offline-snapshot-fallback';
    }
  }

  // 1) refresh + settle open positions from the public API
  const openTrades = ledger.trades.filter((t) => t.status === 'open');
  const openTickers = [...new Set(openTrades.map((t) => t.ticker))];
  let refreshed = [];
  if (openTickers.length) {
    if (fixtures || offline) {
      const fxRes = readJson(path.join(fixtures || '', 'resolutions.json'), null);
      const local = new Map(universe.markets.map((m) => [m.ticker, m]));
      const resRows = Array.isArray(fxRes) ? fxRes : fxRes?.resolutions || [];
      for (const r of resRows) {
        if (r && r.ticker && (r.result === 'yes' || r.result === 'no')) {
          local.set(r.ticker, { ...(local.get(r.ticker) || {}), ticker: r.ticker, result: r.result, settlement_ts: r.settlementTs || null, settlement_value_dollars: r.result === 'yes' ? 1 : 0, api_url: `${API_BASE}/markets/${encodeURIComponent(r.ticker)}` });
        }
      }
      refreshed = openTickers.map((t) => local.get(t)).filter(Boolean);
    } else {
      try {
        refreshed = await fetchTickers(openTickers, { fetchImpl });
      } catch (e) {
        warnings.push(`refresh failed: ${String(e.message || e).slice(0, 120)}`);
      }
    }
  }
  const byTicker = new Map(refreshed.map((m) => [m.ticker, m]));
  const settledNow = [];
  for (let i = 0; i < ledger.trades.length; i += 1) {
    const t = ledger.trades[i];
    if (t.status !== 'open') continue;
    const m = byTicker.get(t.ticker);
    if (m && (m.result === 'yes' || m.result === 'no')) {
      const next = settlePaperTrade(t, m, now);
      if (next.status === 'settled') {
        ledger.trades[i] = next;
        settledNow.push(next.ticker);
      }
    }
  }

  // 2) scan + open at most one new position
  const scan = scanUniverse(universe.markets, now);
  for (const c of scan.candidates) c.topic = topicOf(c.market);
  const candidateTopicCounts = {};
  for (const c of scan.candidates) candidateTopicCounts[c.topic] = (candidateTopicCounts[c.topic] || 0) + 1;
  const coverage = {
    windows: universe.windows || null,
    cursorExhausted: universe.cursorExhausted === true,
    pages: universe.pages || 0,
    complete: universe.cursorExhausted === true,
  };
  const kill = killCheck(state, ledger, now);
  if (kill.killed && !state.killed) {
    state.killed = true;
    state.killReason = kill.reason;
    state.killedAtIso = iso(now);
  }

  const existingEvents = new Set(ledger.trades.map((t) => t.event_ticker));
  const existingTickers = new Set(ledger.trades.map((t) => t.ticker));
  const openCount = ledger.trades.filter((t) => t.status === 'open').length;
  let opened = null;
  if (!state.killed && openCount < RULE.maxOpenPositions) {
    for (const cand of scan.candidates) {
      const m = cand.market;
      if (existingEvents.has(m.event_ticker)) continue;
      if (existingTickers.has(m.ticker)) continue;
      const trade = openPaperTrade(m, now, { reason: cand.reason });
      ledger.trades.push(trade);
      existingEvents.add(m.event_ticker);
      existingTickers.add(m.ticker);
      opened = trade;
      break;
    }
  }

  // 3) catalysts + candles for the new trade and open positions (best effort)
  const catalystMap = {};
  const candles = readJson(candlesPath, { schema: 'zencoryx-session-65cd7724-candles-v1', candles: {} });
  if (!candles.candles) candles.candles = {};
  if (opened && opened.title && !fixtures && !offline) {
    const c = await fetchCatalysts(opened.title, { fetchImpl });
    opened.catalysts = c.items;
    if (c.error) warnings.push(`catalysts: ${c.error}`);
    catalystMap[opened.ticker] = c;
  }
  const candleTargets = [...new Set(ledger.trades.filter((t) => t.status === 'open').map((t) => t.ticker).concat(opened ? [opened.ticker] : []))].slice(0, 10);
  for (const t of candleTargets) {
    const trade = ledger.trades.find((x) => x.ticker === t);
    if (!trade || !trade.series_ticker) continue;
    if (fixtures) {
      const fx = readJson(path.join(fixtures, 'candles.json'), null);
      const entry = fx && fx.candles && fx.candles[t];
      if (entry) candles.candles[t] = entry;
    } else if (!offline) {
      try {
        const c = await fetchCandles(trade.series_ticker, t, now, { fetchImpl });
        candles.candles[t] = c;
      } catch (e) {
        warnings.push(`candles ${t}: ${String(e.message || e).slice(0, 100)}`);
      }
    }
  }

  // 4) exchange status + public account summary (best effort, never credentials)
  let exchange = null;
  if (!fixtures && !offline) exchange = await fetchExchangeStatus({ fetchImpl });
  let account;
  if (fixtures) {
    const fx = readJson(path.join(fixtures, 'account-summary.json'), null);
    account = fx ? sanitizeAccountSummary(fx, iso(now)) : { status: 'unavailable', fetchedAt: iso(now), reason: 'fixture absent', source: RELAY_SUMMARY_URL };
  } else if (offline) {
    account = readJson(accountPath, { status: 'unavailable', fetchedAt: iso(now), reason: 'offline mode', source: RELAY_SUMMARY_URL });
  } else {
    try {
      const doc = await getJson(RELAY_SUMMARY_URL, { fetchImpl, timeout: 15000 });
      account = sanitizeAccountSummary(doc, iso(now));
    } catch (e) {
      const prev = readJson(accountPath, null);
      account = prev ? { ...prev, status: 'stale', lastAttemptIso: iso(now), error: String(e.message || e).slice(0, 120) } : { status: 'unavailable', fetchedAt: iso(now), error: String(e.message || e).slice(0, 120), source: RELAY_SUMMARY_URL };
      warnings.push(`account summary: ${String(e.message || e).slice(0, 120)}`);
    }
  }

  // 5) assemble outputs
  state.runs = (state.runs || 0) + 1;
  state.lastRunMs = now;
  state.lastRunIso = iso(now);
  state.source = source;
  state.cursorExhausted = universe.cursorExhausted;
  state.pages = universe.pages;
  state.openPositions = ledger.trades.filter((t) => t.status === 'open').length;
  state.killed = Boolean(state.killed);
  state.killReason = state.killReason || null;
  state.entryDeadlineIso = iso((state.firstRunMs || now) + RULE.noEntryDeadlineDays * 86400000);
  state.lastWarningCount = warnings.length;

  const summary = summarizeLedger(ledger.trades);
  const ledgerOut = { ...ledger, generatedAtMs: now, generatedIso: iso(now), summary };
  const scanOut = {
    schema: 'zencoryx-session-65cd7724-scan-v1',
    generatedAtMs: now,
    generatedIso: iso(now),
    source,
    exchange,
    coverage,
    windowSeconds: RULE.windowSeconds,
    minLeadSeconds: RULE.minLeadSeconds,
    maxAskCheapYes: RULE.maxAskCheapYes,
    windowMarkets: scan.windowMarkets,
    scannedMarkets: scan.scanned,
    validTwoSidedQuotes: scan.validQuoteCount,
    cheapYesCandidates: scan.candidates.length,
    outOfTopicSkipped: scan.outOfTopic,
    topicScope: TOPICS,
    candidateTopicCounts,
    cheapNoCandidates: scan.cheapNoCandidates,
    candidates: scan.candidates.slice(0, 25).map((c) => ({
      ticker: c.market.ticker,
      event_ticker: c.market.event_ticker,
      topic: topicOf(c.market),
      title: c.market.title,
      yes_bid: c.market.yes_bid,
      yes_ask: c.market.yes_ask,
      volume_24h: c.market.volume_24h,
      hours_to_close: round4((c.market.close_ms - now) / 3600000),
      api_url: c.market.api_url,
      kalshi_url: c.market.kalshi_url,
    })),
    lowestAsks: scan.lowestAsks,
    rejectedReasons: scan.rejectedReasons,
    openedThisRun: opened ? opened.ticker : null,
    settledThisRun: settledNow,
    kill,
    warnings,
  };
  const candlesOut = { ...candles, generatedAtMs: now, generatedIso: iso(now) };

  writeJson(ledgerPath, ledgerOut);
  writeJson(statePath, state);
  writeJson(scanPath, scanOut);
  writeJson(candlesPath, candlesOut);
  writeJson(accountPath, account);
  for (const [name, value] of Object.entries({ 'paper-ledger.json': ledgerOut, 'scan.json': scanOut, 'loop-state.json': state, 'candles.json': candlesOut, 'actual-summary.json': account })) {
    writeJson(path.join(siteDir, name), value);
  }
  const labSrc = path.join(ROOT, 'data/session-65cd7724/lab-results.json');
  if (existsSync(labSrc)) writeJson(path.join(siteDir, 'lab-results.json'), readJson(labSrc, null));

  return { ledger: ledgerOut, state, scan: scanOut, account, candles: candlesOut, opened, settledNow, summary, warnings };
}

/** Normalize a committed data/live/markets.json row (number fields, snapshot shape). */
function normalizeSnapshotMarket(m) {
  if (!m || !m.ticker) return null;
  const closeMs = m.close_time ? Date.parse(m.close_time) : m.closeMs || null;
  return {
    ticker: m.ticker,
    event_ticker: m.event_ticker || null,
    series_ticker: m.series_ticker || String(m.event_ticker || m.ticker).split('-')[0],
    market_type: 'binary',
    title: m.title || null,
    yes_sub_title: m.yes_sub_title || null,
    status: m.status || null,
    result: m.result || null,
    close_ms: Number.isFinite(closeMs) ? closeMs : null,
    close_time: m.close_time || null,
    settlement_ts: m.settlement_ts || null,
    settlement_value_dollars: null,
    yes_bid: num(m.yes_bid),
    yes_ask: num(m.yes_ask),
    no_bid: num(m.no_bid),
    no_ask: num(m.no_ask),
    last: num(m.last),
    volume: num(m.volume),
    volume_24h: num(m.volume24h ?? m.volume_24h_fp),
    open_interest: num(m.open_interest),
    mve: /MVE/i.test(m.ticker) || /MVE/i.test(m.event_ticker || ''),
    is_binary: true,
    api_url: m.api_url || `${API_BASE}/markets/${encodeURIComponent(m.ticker)}`,
    kalshi_url: m.kalshi_url || `https://kalshi.com/events/${encodeURIComponent(m.event_ticker || m.ticker)}`,
    source_url: m.api_url || `${API_BASE}/markets/${encodeURIComponent(m.ticker)}`,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runOnce({ offline: process.argv.includes('--offline') })
    .then((r) => {
      const s = r.summary;
      console.log(`forward run ${r.state.runs}: source=${r.state.source} windowMarkets=${r.scan.windowMarkets} candidates=${r.scan.cheapYesCandidates} opened=${r.opened ? r.opened.ticker : 'none'} settledNow=${r.settledNow.length} open=${s.open} settled=${s.settled} realized=${s.realizedPnl} killed=${r.state.killed}`);
      if (r.warnings.length) console.log('warnings:', r.warnings.slice(0, 6).join(' | '));
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
