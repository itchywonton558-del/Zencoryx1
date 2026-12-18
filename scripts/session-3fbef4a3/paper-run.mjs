#!/usr/bin/env node
/**
 * session 3fbef4a3 — forward paper/simulated trade loop for the pre-registered
 * H4-FL favorite-side carry rule (scripts/session-3fbef4a3/HYPOTHESIS.md).
 *
 * What it does each run:
 *  1. Reads the previous loop state (dedup: one paper trade per ticker ever).
 *  2. Reads a market snapshot — live public demo REST when reachable, otherwise
 *     the committed snapshot (clearly labelled `offline-snapshot`).
 *  3. Qualifies OPEN markets closing within [now+30min, now+24h] whose favorite
 *     side mid >= 0.85 and spread <= 0.06, opens ONE paper position per ticker
 *     ($10 notional, official taker fee) and logs the full reason + category.
 *  4. Settles open positions only when a RECORDED result appears (live REST
 *     `result` field or committed data/live/resolutions.json) — never inferred.
 *  5. Writes the categorized ledger + summary under data/session-3fbef4a3/ and
 *     the site copy under docs/session-3fbef4a3/data/.
 *
 * NO CREDENTIALS: market reads are unauthenticated public demo REST.
 * Official docs:
 *   https://docs.kalshi.com/getting_started/api_environments
 *   https://docs.kalshi.com/api-reference/market/get-markets
 *   https://docs.kalshi.com/getting_started/demo_env
 *
 * Usage:
 *   node scripts/session-3fbef4a3/paper-run.mjs [--offline]
 * Env (tests/fixtures):
 *   FL_DATA_DIR=<dir>   redirect state/ledger/summary outputs
 *   FL_FIXTURES=<dir>   read markets.json/resolutions.json from <dir>
 *   FL_PAPER_NOW=<ms>   pin the clock
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takerFee, FEE_SCHEDULE_URL } from './fees.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_DATA_DIR = path.join(ROOT, 'data/session-3fbef4a3');
const DEFAULT_SITE_DIR = path.join(ROOT, 'docs/session-3fbef4a3/data');
function siteDir() {
  return process.env.FL_SITE_DIR ? path.resolve(process.env.FL_SITE_DIR) : DEFAULT_SITE_DIR;
}
const API_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2'; // demo ONLY (contains .demo.)

export const RULE = {
  id: 'H4-FL',
  label: 'H4-FL favorite-side carry (pre-registered)',
  category: 'favorite-carry',
  windowHours: 24,
  bufferMinutes: 30,
  minFavoriteMid: 0.85,
  maxSpread: 0.06,
  stake: 10,
  hypothesisDoc: 'scripts/session-3fbef4a3/HYPOTHESIS.md',
};

function dataDir() {
  return process.env.FL_DATA_DIR ? path.resolve(process.env.FL_DATA_DIR) : DEFAULT_DATA_DIR;
}
function nowMs() {
  return process.env.FL_PAPER_NOW ? Number(process.env.FL_PAPER_NOW) : Date.now();
}
function readJson(p, dflt) {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return dflt; }
}
function writeJson(p, value) {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(value, null, 2));
}
function round2(x) { return Math.round(x * 100) / 100; }
function round4(x) { return Math.round(x * 10000) / 10000; }

// ------------------------------------------------------------------ snapshot
export async function fetchMarkets(fetchImpl = fetch) {
  const url = `${API_BASE}/markets?status=open&limit=1000`;
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`markets HTTP ${res.status}`);
  const json = await res.json();
  return { markets: json.markets || [], source: 'live-demo-rest', sourceUrl: url };
}
export function fixtureMarkets(dir) {
  const raw = readJson(path.join(dir, 'markets.json'), null);
  const markets = Array.isArray(raw) ? raw : (raw && raw.markets) || [];
  return { markets, source: 'fixture', sourceUrl: null };
}
export function committedSnapshot() {
  const raw = readJson(path.join(ROOT, 'data/live/markets.json'), []);
  const markets = Array.isArray(raw) ? raw : (raw && raw.markets) || [];
  return { markets, source: 'offline-snapshot', sourceUrl: 'data/live/markets.json' };
}
export async function fetchByTickers(tickers, fetchImpl = fetch) {
  const out = [];
  for (let i = 0; i < tickers.length; i += 50) {
    const chunk = tickers.slice(i, i + 50);
    const url = `${API_BASE}/markets?tickers=${encodeURIComponent(chunk.join(','))}`;
    const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`tracked markets HTTP ${res.status}`);
    out.push(...((await res.json()).markets || []));
  }
  return out;
}

// ------------------------------------------------------------------ rule
/**
 * Evaluate the H4-FL entry rule against one market object.
 * Returns { qualify: false, why } or { qualify: true, ...reason fields }.
 * Never reads or infers `result` for entry (entry must precede settlement).
 */
export function evaluateEntry(market, now) {
  if (!market || !market.ticker) return { qualify: false, why: 'no_ticker' };
  if (['yes', 'no'].includes(market.result) || ['finalized', 'settled'].includes(market.status)) {
    return { qualify: false, why: 'already_resolved' };
  }
  const bid = Number(market.yes_bid);
  const ask = Number(market.yes_ask);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || !(bid > 0) || !(ask < 1) || !(ask > bid)) {
    return { qualify: false, why: 'no_valid_quote' };
  }
  const closeMs = Date.parse(market.close_time || '');
  if (!Number.isFinite(closeMs)) return { qualify: false, why: 'no_close_time' };
  const minsToClose = (closeMs - now) / 60000;
  if (minsToClose < RULE.bufferMinutes) return { qualify: false, why: 'too_close_to_close' };
  if (minsToClose > RULE.windowHours * 60) return { qualify: false, why: 'outside_window' };
  const mid = (bid + ask) / 2;
  const spread = ask - bid;
  const favYes = mid >= 0.5;
  const favoriteMid = favYes ? mid : 1 - mid;
  if (favoriteMid < RULE.minFavoriteMid) return { qualify: false, why: 'favorite_mid_below_threshold' };
  if (spread > RULE.maxSpread) return { qualify: false, why: 'spread_too_wide' };
  const entry = round2(Math.min(0.99, Math.max(0.01, favYes ? ask : 1 - bid)));
  const qty = Math.max(1, Math.floor(RULE.stake / entry));
  const fee = takerFee(entry, qty, { seriesTicker: String(market.ticker).split('-')[0] });
  return {
    qualify: true,
    side: favYes ? 'yes' : 'no',
    entry,
    qty,
    fee,
    reason: {
      rule: RULE.id,
      category: RULE.category,
      windowHours: RULE.windowHours,
      bufferMinutes: RULE.bufferMinutes,
      favoriteMid: round4(favoriteMid),
      spread: round4(spread),
      yesBid: bid,
      yesAsk: ask,
      minutesToClose: Math.round(minsToClose),
      threshold: { minFavoriteMid: RULE.minFavoriteMid, maxSpread: RULE.maxSpread },
      hypothesis: RULE.hypothesisDoc,
    },
  };
}

export function openTrade(evalResult, market, now) {
  if (!evalResult || !evalResult.qualify) return null;
  return {
    id: `fl|${market.ticker}|${now}`,
    strategy: RULE.id,
    strategyLabel: RULE.label,
    tradeType: 'favorite_carry',
    category: RULE.category,
    ticker: market.ticker,
    event_ticker: market.event_ticker || null,
    topic: market.topic || null,
    title: market.title || null,
    side: evalResult.side,
    entry: evalResult.entry,
    fee: evalResult.fee,
    contracts: evalResult.qty,
    status: 'open',
    result: null,
    payout: null,
    pnl: null,
    openedAt: now,
    openedIso: new Date(now).toISOString(),
    settledAt: null,
    settledIso: null,
    mode: 'paper',
    reason: evalResult.reason,
    closeTime: market.close_time || null,
    sources: {
      market: market.api_url || `${API_BASE}/markets/${encodeURIComponent(market.ticker)}`,
      kalshi_url: market.kalshi_url || `https://kalshi.com/events/${market.event_ticker || market.ticker}`,
      hypothesis: RULE.hypothesisDoc,
      fee_schedule: FEE_SCHEDULE_URL,
      docs_market: 'https://docs.kalshi.com/api-reference/market/get-markets',
      docs_demo: 'https://docs.kalshi.com/getting_started/demo_env',
    },
  };
}

export function settleTrade(trade, result, settlementTs, now) {
  if (!['yes', 'no'].includes(result)) return trade;
  const payout = trade.side === result ? trade.contracts : 0;
  const pnl = round4(payout - trade.entry * trade.contracts - trade.fee);
  return {
    ...trade,
    status: 'settled',
    result,
    payout,
    pnl,
    settlementTs: settlementTs || null,
    settledAt: now,
    settledIso: new Date(now).toISOString(),
  };
}

export function summarizeLedger(trades) {
  const settled = trades.filter((t) => t.status === 'settled');
  const byCategory = {};
  const byTopic = {};
  const bySide = {};
  for (const t of trades) {
    const cat = (byCategory[t.category] ||= { n: 0, open: 0, settled: 0, pnl: 0, fees: 0, wins: 0 });
    cat.n++;
    if (t.status === 'settled') { cat.settled++; cat.pnl = round4(cat.pnl + (t.pnl || 0)); if (t.pnl > 0) cat.wins++; }
    else cat.open++;
    cat.fees = round4(cat.fees + (t.fee || 0));
    const topic = t.topic || 'unknown';
    const tp = (byTopic[topic] ||= { n: 0, pnl: 0 });
    tp.n++;
    if (t.status === 'settled') tp.pnl = round4(tp.pnl + (t.pnl || 0));
    const sd = (bySide[t.side] ||= { n: 0, pnl: 0 });
    sd.n++;
    if (t.status === 'settled') sd.pnl = round4(sd.pnl + (t.pnl || 0));
  }
  return {
    total: trades.length,
    open: trades.length - settled.length,
    settled: settled.length,
    realizedPnl: round4(settled.reduce((s, t) => s + (t.pnl || 0), 0)),
    totalFees: round4(trades.reduce((s, t) => s + (t.fee || 0), 0)),
    wins: settled.filter((t) => t.pnl > 0).length,
    losses: settled.filter((t) => t.pnl < 0).length,
    flat: settled.filter((t) => t.pnl === 0).length,
    winRate: settled.length ? round4(settled.filter((t) => t.pnl > 0).length / settled.length) : null,
    byCategory,
    byTopic,
    bySide,
  };
}

// ------------------------------------------------------------------ run once
export async function runOnce(opts = {}) {
  const dir = dataDir();
  const now = nowMs();
  const offline = Boolean(opts.offline);
  const fixtures = process.env.FL_FIXTURES || null;

  const statePath = path.join(dir, 'paper-state.json');
  const ledgerPath = path.join(dir, 'paper-ledger.json');
  const summaryPath = path.join(dir, 'paper-summary.json');
  const state = readJson(statePath, { version: 1, enteredTickers: {}, lastRun: null, runs: 0 });
  const ledgerDoc = readJson(ledgerPath, { version: 1, strategy: RULE.id, trades: [] });

  // 1. market snapshot
  let snap;
  let fetchError = null;
  if (fixtures) snap = fixtureMarkets(fixtures);
  else if (offline) snap = committedSnapshot();
  else {
    try { snap = await fetchMarkets(); } catch (e) {
      fetchError = String(e.message || e);
      snap = committedSnapshot();
    }
  }
  const byTicker = new Map(snap.markets.filter((m) => m && m.ticker).map((m) => [m.ticker, m]));

  // 2. settle open trades whose recorded result is now visible
  const openBefore = ledgerDoc.trades.filter((t) => t.status === 'open');
  let lookup = [];
  if (openBefore.length) {
    const need = openBefore.map((t) => t.ticker).filter((tk) => !byTicker.has(tk));
    if (need.length) {
      if (fixtures) {
        const fm = fixtureMarkets(fixtures);
        lookup = fm.markets;
      } else if (offline) {
        lookup = committedSnapshot().markets;
      } else {
        try { lookup = await fetchByTickers(need); } catch (e) { fetchError = fetchError || String(e.message || e); }
      }
    }
  }
  const lookupByTicker = new Map(lookup.filter((m) => m && m.ticker).map((m) => [m.ticker, m]));
  // committed resolution recorder (offline/fallback source of recorded results)
  const resolutions = readJson(path.join(ROOT, 'data/live/resolutions.json'), { resolutions: [] });
  const resByTicker = new Map((resolutions.resolutions || []).map((r) => [r.ticker, r]));

  let settledCount = 0;
  for (const t of ledgerDoc.trades) {
    if (t.status !== 'open') continue;
    const m = byTicker.get(t.ticker) || lookupByTicker.get(t.ticker);
    const result = m && ['yes', 'no'].includes(m.result) ? m.result : null;
    const resRec = resByTicker.get(t.ticker);
    const finalResult = result || (resRec && ['yes', 'no'].includes(resRec.result) ? resRec.result : null);
    if (!finalResult) continue;
    const settleTs = resRec && resRec.resolvedAt ? resRec.resolvedAt * 1000 : (m && m.settlement_time ? Date.parse(m.settlement_time) : null);
    const idx = ledgerDoc.trades.indexOf(t);
    ledgerDoc.trades[idx] = settleTrade(t, finalResult, settleTs, now);
    settledCount++;
  }

  // 3. open new paper positions (dedup: one ever per ticker)
  const openNow = ledgerDoc.trades.filter((t) => t.status === 'open').length;
  let openedCount = 0;
  let skippedDedup = 0;
  let evaluated = 0;
  const candidates = snap.markets.slice().sort((a, b) => String(a.ticker).localeCompare(String(b.ticker)));
  for (const m of candidates) {
    if (state.enteredTickers[m.ticker]) { skippedDedup++; continue; }
    const ev = evaluateEntry(m, now);
    evaluated++;
    if (!ev.qualify) continue;
    if (openNow + openedCount >= 10) break; // pre-registered max concurrent cap
    const trade = openTrade(ev, m, now);
    if (!trade) continue;
    ledgerDoc.trades.push(trade);
    state.enteredTickers[m.ticker] = trade.openedIso;
    openedCount++;
  }

  // 4. persist
  state.version = 1;
  state.lastRun = new Date(now).toISOString();
  state.runs = (state.runs || 0) + 1;
  state.lastSource = snap.source;
  state.lastSourceUrl = snap.sourceUrl;
  state.lastFetchError = fetchError;
  const summary = {
    generatedAt: new Date(now).toISOString(),
    rule: RULE.id,
    mode: offline || fixtures ? 'offline' : (fetchError ? 'offline-after-fetch-error' : 'live'),
    source: snap.source,
    sourceUrl: snap.sourceUrl,
    fetchError,
    snapshotMarkets: snap.markets.length,
    evaluated,
    openedThisRun: openedCount,
    settledThisRun: settledCount,
    skippedDedup,
    ...summarizeLedger(ledgerDoc.trades),
    sources: {
      hypothesis: RULE.hypothesisDoc,
      markets_docs: 'https://docs.kalshi.com/api-reference/market/get-markets',
      demo_env: 'https://docs.kalshi.com/getting_started/demo_env',
      fee_schedule: FEE_SCHEDULE_URL,
      api_base: API_BASE,
    },
  };
  writeJson(statePath, state);
  writeJson(ledgerPath, ledgerDoc);
  writeJson(summaryPath, summary);

  // site copy (static JSON for the dashboard)
  writeJson(path.join(siteDir(), 'paper-ledger.json'), ledgerDoc);
  writeJson(path.join(siteDir(), 'paper-summary.json'), summary);

  console.log(`H4-FL paper: source=${snap.source} opened=${openedCount} settled=${settledCount} total=${ledgerDoc.trades.length} realized=$${summary.realizedPnl}${fetchError ? ` (fetchError: ${fetchError})` : ''}`);
  return summary;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const offline = process.argv.includes('--offline');
  runOnce({ offline }).catch((e) => { console.error(e); process.exit(1); });
}
