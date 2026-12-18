#!/usr/bin/env node
/**
 * Session 043a4aeb — 24/7 automated PAPER trading loop (Kalshi demo, simulated only).
 *
 * Never signs a request, never places an order, never reads credentials.
 * Market data comes from either:
 *   - the public demo REST API (live mode, used by GitHub Actions), or
 *   - committed snapshots under data/live/ (offline mode: tests / bootstrap).
 *
 * Prospective rules (out-of-sample re-test of the FROZEN pre-registration in
 * scripts/session-043a4aeb/HYPOTHESIS.md — the loop trades all three rules as a
 * prospective evaluation basket; backtest verdicts are recorded on every trade
 * and are NOT endorsement):
 *   H-Z-1-F  open market, last price in [0.85, 0.99]  -> buy YES (1 contract)
 *   H-Z-2-F  mid moved >= 0.10 vs previous cycle, two-sided book -> fade the swing
 *   H-Z-3-F  >= 3 legs of one event quoted this cycle, YES-mid sum >= 1.05
 *            -> buy NO on richest leg; max 1 entry per event per 24h
 *
 * Every decision (entered OR skipped) is logged with structured reasoning and
 * categorized for later analysis. Settlement uses the market's recorded result
 * with the official taker-fee formula.
 *
 * Outputs (all under data/session-043a4aeb/):
 *   paper-state.json    cycle bookkeeping (mids, last entries)
 *   paper-ledger.json   positions, closed trades, decisions (the reasoning log)
 *   performance.json    aggregates by hypothesis / topic / assetClass / direction
 *   actual-account.json sanitized public relay snapshot of the real demo account
 *
 * Usage:
 *   node scripts/session-043a4aeb/paper-run.mjs            # live fetch, offline fallback
 *   node scripts/session-043a4aeb/paper-run.mjs --offline  # committed snapshots only
 *   node scripts/session-043a4aeb/paper-run.mjs --check    # deterministic re-run gate
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const DATA_DIR = join(ROOT, 'data', 'session-043a4aeb');
const STATE_FILE = join(DATA_DIR, 'paper-state.json');
const LEDGER_FILE = join(DATA_DIR, 'paper-ledger.json');
const PERF_FILE = join(DATA_DIR, 'performance.json');
const ACTUAL_FILE = join(DATA_DIR, 'actual-account.json');

const DEMO_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
const RELAY_SUMMARY = 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary';
const START_CASH = 10000;
const MAX_DECISIONS = 500;
const HZ3_WINDOW_MS = 24 * 3600 * 1000;

export const SOURCES = {
  apiEnvironments: 'https://docs.kalshi.com/getting_started/api_environments',
  quickStartMarketData: 'https://docs.kalshi.com/getting_started/quick_start_market_data',
  getMarkets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  createOrderV2: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
  feeSchedule: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  feeRounding: 'https://docs.kalshi.com/getting_started/fee_rounding',
  relaySummary: RELAY_SUMMARY,
  relayDemoExec: 'https://zencoryx1-kalshi-relay.vercel.app/api/demo-exec?action=health',
  kalshiEvents: 'https://docs.kalshi.com/api-reference/events/get-events',
};

// ------------------------------------------------------------------ helpers
export function seriesMultiplier(ticker) {
  const series = String(ticker).split('-')[0];
  if (series === 'KXBTCY' || series === 'KXCITRINI') return 0;
  return 1;
}
// Scaled-space epsilon: 0.06734 must ceil to 0.0674 (live-observed $0.0674
// taker fee on 5 @ $0.26, reconciled exactly by session fc965e31).
const EPS_SCALED = 1e-6;
const ceil6 = (x) => Math.ceil(x * 1e6 - EPS_SCALED) / 1e6;
const ceilToCenticent = (x) => Math.ceil(x * 1e4 - EPS_SCALED) / 1e4;
export function takerFee(price, ticker) {
  const M = seriesMultiplier(ticker);
  if (M === 0) return 0; // fee-free series: exact +0 (never -0 from ceil paths)
  return ceilToCenticent(ceil6(M * 0.07 * 1 * price * (1 - price)));
}
const round4 = (x) => Math.round(x * 1e4) / 1e4;
const round6 = (x) => Math.round(x * 1e6) / 1e6;

export function assetClassOf(topic, ticker) {
  const t = String(topic || '').toLowerCase();
  if (t === 'gas') return 'commodity';
  if (t === 'crypto') return 'crypto';
  if (t === 'elections') return 'event-politics';
  if (t === 'culture') return 'event-culture';
  if (t === 'golf') return 'sports';
  const s = String(ticker).split('-')[0];
  if (/INX|NASDAQ|SP500|IPO|GDP|CPI|FED/.test(s)) return 'equity-index-linked';
  return 'event-other';
}

export function midOf(m) {
  const bid = typeof m.yes_bid === 'number' ? m.yes_bid : null;
  const ask = typeof m.yes_ask === 'number' ? m.yes_ask : null;
  if (bid !== null && ask !== null && bid > 0 && ask < 1 && ask >= bid) return round4((bid + ask) / 2);
  if (typeof m.last === 'number' && m.last > 0) return m.last;
  return null;
}
function twoSided(m) {
  return typeof m.yes_bid === 'number' && typeof m.yes_ask === 'number' && m.yes_bid > 0 && m.yes_ask < 1 && m.yes_ask > m.yes_bid;
}

const BACKTEST_VERDICTS = { 'H-Z-1-F': 'H-Z-1', 'H-Z-2-F': 'H-Z-2', 'H-Z-3-F': 'H-Z-3' };

// ------------------------------------------------------------------ pure logic
/**
 * Detect prospective signals.
 * @param markets array of normalized markets {ticker,event_ticker,topic,title,status,result,last,yes_bid,yes_ask,kalshi_url,api_url}
 * @param state   {mids:{ticker:px}, hz3LastEntry:{event:ts}}
 * @param nowTs   epoch ms
 * @returns {entries:[], skips:[], nextState:{...}}
 */
export const CAPS = { perCycle: 12, perRule: 4, maxOpen: 50 };

export function detectSignals(markets, state, nowTs, caps = CAPS) {
  const mids = { ...(state.mids || {}) };
  const hz3LastEntry = { ...(state.hz3LastEntry || {}) };
  const openTickers = new Set(state.openTickers || []);
  const tradedKeys = new Set(state.tradedKeys || []); // `${hyp}|${ticker}`
  const candidates = [];
  const skips = [];

  const heldOrTraded = (hyp, key) => tradedKeys.has(`${hyp}|${key}`) || openTickers.has(key);

  // ---- pass 1: single-market candidates (mids update regardless of caps)
  for (const m of markets) {
    if (!m.ticker) continue;
    if (m.result === 'yes' || m.result === 'no') continue; // settled: no new entries (no lookahead)
    const px = midOf(m);
    const url = m.kalshi_url || '';
    const apiUrl = m.api_url || '';

    // --- H-Z-1-F: observed favorite
    const lastPx = typeof m.last === 'number' ? m.last : px;
    if (lastPx !== null && lastPx >= 0.85 && lastPx <= 0.99) {
      const hyp = 'H-Z-1-F';
      if (heldOrTraded(hyp, m.ticker)) {
        skips.push({ rule: hyp, ticker: m.ticker, action: 'skip', reason: 'already held or previously entered' });
      } else {
        candidates.push({
          priority: 2,
          entry: {
            rule: hyp,
            backtestVerdict: BACKTEST_VERDICTS[hyp],
            ticker: m.ticker,
            event: m.event_ticker || '',
            topic: m.topic || '',
            side: 'yes',
            entryPrice: lastPx,
            ts: nowTs,
            reason: {
              text: `Open market last price ${lastPx} in [0.85, 0.99]; prospective H-Z-1-F buy YES at taker fee. Backtest verdict of frozen rule: ${BACKTEST_VERDICTS[hyp]} (recorded, not endorsement).`,
              signals: { lastPrice: lastPx, threshold: 0.85, maxPrice: 0.99, status: m.status || '' },
              deviation: null,
            },
            sourceUrls: { kalshiEvent: url, apiMarket: apiUrl, feeSchedule: SOURCES.feeSchedule },
          },
        });
      }
    }

    // --- H-Z-2-F: mid swing vs previous cycle
    if (px !== null && twoSided(m)) {
      const prev = mids[m.ticker];
      if (typeof prev === 'number' && Math.abs(px - prev) >= 0.1) {
        const hyp = 'H-Z-2-F';
        const direction = px > prev ? 'up' : 'down';
        const side = direction === 'up' ? 'no' : 'yes';
        const q = direction === 'up' ? round4(1 - px) : px;
        if (heldOrTraded(hyp, m.ticker)) {
          skips.push({ rule: hyp, ticker: m.ticker, action: 'skip', reason: 'already held or previously entered' });
        } else if (q < 0.01 || q > 0.99) {
          skips.push({ rule: hyp, ticker: m.ticker, action: 'skip', reason: `fade entry price ${q} outside [0.01, 0.99]` });
        } else {
          candidates.push({
            priority: 1,
            entry: {
              rule: hyp,
              backtestVerdict: BACKTEST_VERDICTS[hyp],
              ticker: m.ticker,
              event: m.event_ticker || '',
              topic: m.topic || '',
              side,
              entryPrice: q,
              ts: nowTs,
              reason: {
                text: `Mid ${prev} -> ${px} (${direction}, |delta| ${round4(Math.abs(px - prev))} >= 0.10) with two-sided book; prospective H-Z-2-F fade: buy ${side.toUpperCase()} at ${q}. Backtest verdict of frozen rule: ${BACKTEST_VERDICTS[hyp]} (recorded, not endorsement).`,
                signals: { prevMid: prev, mid: px, delta: round4(px - prev), direction, bid: m.yes_bid, ask: m.yes_ask },
                deviation: 'Forward loop cannot run the collector RSS catalyst search; catalyst-less condition UNVERIFIED in live signals (flagged F-043-02).',
              },
              sourceUrls: { kalshiEvent: url, apiMarket: apiUrl, feeSchedule: SOURCES.feeSchedule },
            },
          });
        }
      }
    }
    mids[m.ticker] = px !== null ? px : mids[m.ticker];
  }

  // ---- pass 2: H-Z-3-F same-cycle multi-leg sum >= 1.05
  const byEvent = new Map();
  for (const m of markets) {
    if (!m.event_ticker || m.result === 'yes' || m.result === 'no') continue;
    const px = midOf(m);
    if (px === null) continue;
    if (!byEvent.has(m.event_ticker)) byEvent.set(m.event_ticker, []);
    byEvent.get(m.event_ticker).push({ m, px });
  }
  for (const [ev, legs] of byEvent) {
    if (legs.length < 3) continue;
    const s = round4(legs.reduce((a, l) => a + l.px, 0));
    if (s < 1.05) continue;
    const last = hz3LastEntry[ev];
    if (typeof last === 'number' && nowTs - last < HZ3_WINDOW_MS) {
      skips.push({ rule: 'H-Z-3-F', ticker: ev, action: 'skip', reason: 'per-event 24h entry window still open' });
      continue;
    }
    const cands = legs
      .filter((l) => 1 - l.px >= 0.01 && 1 - l.px <= 0.99)
      .sort((a, b) => b.px - a.px || a.m.ticker.localeCompare(b.m.ticker));
    if (!cands.length) {
      skips.push({ rule: 'H-Z-3-F', ticker: ev, action: 'skip', reason: 'no leg with executable NO price in [0.01, 0.99]' });
      continue;
    }
    const pick = cands[0];
    const hyp = 'H-Z-3-F';
    if (heldOrTraded(hyp, pick.m.ticker)) {
      skips.push({ rule: hyp, ticker: ev, action: 'skip', reason: 'richest leg already held or previously entered' });
      continue;
    }
    const q = round4(1 - pick.px);
    candidates.push({
      priority: 0,
      onAccept: () => {
        hz3LastEntry[ev] = nowTs;
      },
      entry: {
        rule: hyp,
        backtestVerdict: BACKTEST_VERDICTS[hyp],
        ticker: pick.m.ticker,
        event: ev,
        topic: pick.m.topic || '',
        side: 'no',
        entryPrice: q,
        ts: nowTs,
        reason: {
          text: `Same-cycle event sum ${s} >= 1.05 across ${legs.length} legs; prospective H-Z-3-F buy NO on richest leg ${pick.m.ticker} (mid ${pick.px}) at ${q}. Backtest verdict of frozen rule: ${BACKTEST_VERDICTS[hyp]} (recorded, not endorsement).`,
          signals: { sum: s, legs: legs.length, legMid: pick.px, entryNo: q },
          deviation: 'Exhaustiveness heuristic: >=3 legs sharing event_ticker with quotes (declared in pre-registration).',
        },
        sourceUrls: { kalshiEvent: pick.m.kalshi_url || '', apiMarket: pick.m.api_url || '', feeSchedule: SOURCES.feeSchedule },
      },
    });
  }

  // ---- pass 3: deterministic prioritization + per-rule and global caps
  candidates.sort((a, b) => a.priority - b.priority || a.entry.ticker.localeCompare(b.entry.ticker));
  const entries = [];
  const perRuleCount = {};
  let openCount = openTickers.size;
  for (const c of candidates) {
    const rule = c.entry.rule;
    if (entries.length >= caps.perCycle) {
      skips.push({ rule, ticker: c.entry.ticker, action: 'skip', reason: `per-cycle entry cap (${caps.perCycle}) reached` });
      continue;
    }
    if ((perRuleCount[rule] || 0) >= caps.perRule) {
      skips.push({ rule, ticker: c.entry.ticker, action: 'skip', reason: `per-rule entry cap (${caps.perRule}) reached` });
      continue;
    }
    if (openCount >= caps.maxOpen) {
      skips.push({ rule, ticker: c.entry.ticker, action: 'skip', reason: `open position cap (${caps.maxOpen}) reached` });
      continue;
    }
    if (openTickers.has(c.entry.ticker)) {
      skips.push({ rule, ticker: c.entry.ticker, action: 'skip', reason: 'market already held under another rule this cycle' });
      continue;
    }
    entries.push(c.entry);
    perRuleCount[rule] = (perRuleCount[rule] || 0) + 1;
    tradedKeys.add(`${rule}|${c.entry.ticker}`);
    openTickers.add(c.entry.ticker);
    openCount++;
    if (c.onAccept) c.onAccept();
  }

  return {
    entries,
    skips,
    nextState: {
      mids,
      hz3LastEntry,
      openTickers: [...openTickers],
      tradedKeys: [...tradedKeys],
      lastCycleTs: nowTs,
    },
  };
}

/** Settle open positions whose market now carries a result (no lookahead: only recorded results). */
export function settlePositions(positions, markets) {
  const byTicker = new Map(markets.map((m) => [m.ticker, m]));
  const settled = [];
  const open = [];
  for (const p of positions) {
    const m = byTicker.get(p.ticker);
    const result = m && (m.result === 'yes' || m.result === 'no') ? m.result : null;
    if (!result) {
      open.push(p);
      continue;
    }
    const won = result === p.side;
    const fee = takerFee(p.entryPrice, p.ticker);
    const net = round4((won ? 1 - p.entryPrice : -p.entryPrice) - fee);
    settled.push({
      ...p,
      status: 'closed',
      exit: {
        result,
        net,
        fee,
        settledTs: Date.now(),
        reason: won ? `Settled ${result.toUpperCase()}: held side ${p.side.toUpperCase()} won.` : `Settled ${result.toUpperCase()}: held side ${p.side.toUpperCase()} lost.`,
        sourceUrls: { apiMarket: m.api_url || '', kalshiEvent: m.kalshi_url || '' },
      },
    });
  }
  return { settled, open };
}

export function buildPerformance(ledger, nowTs) {
  const closed = ledger.trades.filter((t) => t.status === 'closed');
  const open = ledger.trades.filter((t) => t.status === 'open');
  const agg = (keyFn) => {
    const out = {};
    for (const t of closed) {
      const k = keyFn(t) || 'unknown';
      if (!out[k]) out[k] = { n: 0, wins: 0, net: 0, fees: 0 };
      out[k].n++;
      if (t.exit.net > 0) out[k].wins++;
      out[k].net = round4(out[k].net + t.exit.net);
      out[k].fees = round4(out[k].fees + (t.exit.fee || 0));
    }
    for (const k of Object.keys(out)) {
      out[k].net = round4(out[k].net);
      out[k].fees = round4(out[k].fees);
      out[k].winRate = out[k].n ? round4(out[k].wins / out[k].n) : null;
      out[k].meanNet = out[k].n ? round4(out[k].net / out[k].n) : null;
    }
    return out;
  };
  const cash = round4(ledger.cash);
  const openCost = round4(open.reduce((a, t) => a + t.entryPrice, 0));
  const closedNet = round4(closed.reduce((a, t) => a + t.exit.net, 0));
  return {
    schema: 'zencoryx-session-043a4aeb-performance-v1',
    generatedAt: nowTs,
    generatedIso: new Date(nowTs).toISOString(),
    mode: ledger.mode,
    startCash: START_CASH,
    cash,
    openCount: open.length,
    openCost,
    closedCount: closed.length,
    overall: {
      n: closed.length,
      wins: closed.filter((t) => t.exit.net > 0).length,
      net: closedNet,
      winRate: closed.length ? round4(closed.filter((t) => t.exit.net > 0).length / closed.length) : null,
      meanNet: closed.length ? round4(closedNet / closed.length) : null,
      feesPaid: round4(closed.reduce((a, t) => a + (t.exit.fee || 0), 0)),
    },
    byHypothesis: agg((t) => t.rule),
    byTopic: agg((t) => t.topic),
    byAssetClass: agg((t) => t.assetClass),
    byDirection: agg((t) => t.side),
    equity: round4(cash + openCost),
    note: 'Paper/simulated only. Net = settlement payout minus entry cost minus official taker fee. Not Kalshi account activity.',
    sources: [SOURCES.feeSchedule, SOURCES.feeRounding, SOURCES.getMarkets],
  };
}

// ------------------------------------------------------------------ IO
function loadJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8'));
}
function saveJson(path, obj) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(obj, null, 2) + '\n');
}

function normalizeApiMarket(m) {
  const num = (v) => (typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : null);
  return {
    ticker: m.ticker,
    event_ticker: m.event_ticker || '',
    topic: m.topic || '',
    title: m.title || '',
    status: m.status || '',
    result: m.result || '',
    last: num(m.last_price_dollars) ?? num(m.last),
    yes_bid: num(m.yes_bid_dollars) ?? num(m.yes_bid),
    yes_ask: num(m.yes_ask_dollars) ?? num(m.yes_ask),
    close_time: m.close_time || '',
    kalshi_url: m.event_ticker ? `https://kalshi.com/events/${m.event_ticker}` : '',
    api_url: `${DEMO_BASE}/markets/${m.ticker}`,
    raw_status_filter_hint: undefined,
  };
}

async function fetchLiveMarkets() {
  const out = [];
  let cursor = '';
  for (let page = 0; page < 20; page++) {
    const url = `${DEMO_BASE}/markets?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`GET /markets -> HTTP ${res.status}`);
    const body = await res.json();
    for (const m of body.markets || []) out.push(normalizeApiMarket(m));
    cursor = body.cursor || '';
    if (!cursor) break;
  }
  return out;
}

async function fetchActualAccount() {
  const res = await fetch(RELAY_SUMMARY, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`relay summary -> HTTP ${res.status}`);
  return await res.json();
}

// ------------------------------------------------------------------ main
async function main() {
  const check = process.argv.includes('--check');
  const offline = process.argv.includes('--offline') || check; // --check never hits the network
  const nowTs = Date.now();

  let markets;
  let mode;
  if (offline) {
    markets = loadJson(join(ROOT, 'data/live/markets.json'), []).map((m) => ({
      ticker: m.ticker,
      event_ticker: m.event_ticker || '',
      topic: m.topic || '',
      title: m.title || '',
      status: m.status || '',
      result: m.result || '',
      last: typeof m.last === 'number' ? m.last : null,
      yes_bid: typeof m.yes_bid === 'number' ? m.yes_bid : null,
      yes_ask: typeof m.yes_ask === 'number' ? m.yes_ask : null,
      close_time: m.close_time || '',
      kalshi_url: m.kalshi_url || '',
      api_url: m.api_url || '',
    }));
    mode = 'offline-snapshot';
  } else {
    try {
      markets = await fetchLiveMarkets();
      mode = 'live-demo-rest';
    } catch (err) {
      console.warn(`live fetch failed (${err.message}); falling back to committed snapshot`);
      markets = loadJson(join(ROOT, 'data/live/markets.json'), []);
      mode = 'offline-snapshot-fallback';
    }
  }

  const state = loadJson(STATE_FILE, {
    mids: {},
    hz3LastEntry: {},
    openTickers: [],
    tradedKeys: [],
    lastCycleTs: 0,
    cycle: 0,
  });
  const ledger = loadJson(LEDGER_FILE, {
    schema: 'zencoryx-session-043a4aeb-paper-ledger-v1',
    mode,
    startCash: START_CASH,
    cash: START_CASH,
    createdAt: nowTs,
    trades: [],
    decisions: [],
    note: 'Paper/simulated trades only. Never signs, never orders. Reasoning logged for every decision.',
    sources: [SOURCES.feeSchedule, SOURCES.getMarkets, SOURCES.apiEnvironments],
  });

  if (check) {
    // Integrity gate: verify committed ledger invariants without writing or fetching.
    const problems = [];
    for (const t of ledger.trades) {
      const f = takerFee(t.entryPrice, t.ticker);
      if (Math.abs(f - t.fee) > 1e-9) problems.push(`fee mismatch on ${t.id} ${t.ticker}: ${t.fee} vs ${f}`);
      if (!(t.entryPrice >= 0.01 && t.entryPrice <= 0.99)) problems.push(`entry price out of range on ${t.id}`);
      if (!t.reason || !t.reason.text) problems.push(`missing reasoning on ${t.id}`);
      if (!t.sourceUrls || !String(t.sourceUrls.kalshiEvent || '').startsWith('https://')) {
        problems.push(`missing kalshi event source on ${t.id}`);
      }
      if (t.status === 'closed' && (t.exit === undefined || typeof t.exit.net !== 'number')) {
        problems.push(`closed trade without exit net on ${t.id}`);
      }
    }
    const closedNets = ledger.trades.filter((t) => t.status === 'closed').reduce((a, t) => a + t.exit.net, 0);
    const openEscrow = ledger.trades.filter((t) => t.status === 'open').reduce((a, t) => a + t.entryPrice, 0);
    const expectedCash = round4(START_CASH + closedNets - openEscrow);
    if (Math.abs(expectedCash - ledger.cash) > 1e-9) {
      problems.push(`cash invariant broken: ledger ${ledger.cash} vs expected ${expectedCash}`);
    }
    if (problems.length) {
      for (const p of problems) console.error('paper-run --check FAIL:', p);
      process.exit(1);
    }
    console.log(
      `paper-run --check OK (mode=${ledger.mode}, trades=${ledger.trades.length}, open=${ledger.trades.filter((t) => t.status === 'open').length}, closed=${ledger.trades.filter((t) => t.status === 'closed').length}, decisions=${ledger.decisions.length})`
    );
    return;
  }

  // 1) settle first (results recorded before this cycle)
  const openBefore = ledger.trades.filter((t) => t.status === 'open');
  const { settled, open: stillOpen } = settlePositions(openBefore, markets);
  // Cash invariant (escrow model): start + Σ closed nets − Σ open entry costs.
  // Opening a position escrows entryPrice; closing returns (won ? 1 : 0) − fee,
  // which equals entryPrice + net. Recomputing from scratch keeps cycles idempotent.
  const priorClosedNets = ledger.trades.filter((t) => t.status === 'closed').reduce((a, t) => a + t.exit.net, 0);
  const newSettledNets = settled.reduce((a, t) => a + t.exit.net, 0);
  const openEscrow = stillOpen.reduce((a, t) => a + t.entryPrice, 0);
  ledger.cash = round4(START_CASH + priorClosedNets + newSettledNets - openEscrow);
  ledger.trades = [...stillOpen, ...settled];

  // 2) detect new signals
  const openTickers = ledger.trades.filter((t) => t.status === 'open').map((t) => t.ticker);
  const sig = detectSignals(markets, { ...state, openTickers }, nowTs);

  let seq = 0;
  const nextId = () => `P-043-${nowTs.toString(36)}-${String(++seq).padStart(3, '0')}`;

  for (const e of sig.entries) {
    const fee = takerFee(e.entryPrice, e.ticker);
    if (ledger.cash < e.entryPrice) {
      ledger.decisions.push({ id: nextId(), ts: nowTs, ...e, action: 'skip', reason2: 'insufficient paper cash' });
      continue;
    }
    const trade = {
      id: nextId(),
      status: 'open',
      hypothesis: e.backtestVerdict,
      rule: e.rule,
      backtestVerdict: e.backtestVerdict,
      ticker: e.ticker,
      event: e.event,
      topic: e.topic,
      assetClass: assetClassOf(e.topic, e.ticker),
      direction: e.side === 'yes' ? 'buy-yes' : 'buy-no',
      side: e.side,
      size: 1,
      entryPrice: e.entryPrice,
      fee,
      ts: e.ts,
      iso: new Date(e.ts).toISOString(),
      reason: e.reason,
      sourceUrls: e.sourceUrls,
      mode,
    };
    ledger.trades.push(trade);
    ledger.decisions.push({
      id: trade.id,
      ts: nowTs,
      rule: e.rule,
      ticker: e.ticker,
      event: e.event,
      action: 'enter',
      entryPrice: e.entryPrice,
      side: e.side,
      reason: e.reason.text,
      deviation: e.reason.deviation || null,
    });
    ledger.cash = round4(ledger.cash - e.entryPrice);
  }
  for (const sk of sig.skips) {
    ledger.decisions.push({ id: nextId(), ts: nowTs, action: 'skip', ...sk });
  }
  if (ledger.decisions.length > MAX_DECISIONS) {
    ledger.decisions = ledger.decisions.slice(-MAX_DECISIONS);
  }

  ledger.mode = mode;
  ledger.generatedAt = nowTs;
  ledger.generatedIso = new Date(nowTs).toISOString();
  ledger.cycle = (state.cycle || 0) + 1;
  ledger.note =
    'Paper/simulated trades only — never signs a request and never places an order. Every entry and skip carries structured reasoning; backtest verdicts are recorded, not endorsement.';

  // --ci material-change gate: a quiet cycle must not create a git commit.
  // Entries, settlements, mid drift >= 0.005, or a 6h refresh always persist;
  // skip-only cycles below the drift threshold are dropped (bounded staleness
  // of the swing reference mid: <= 0.005 or 6h, both negligible vs the 0.10
  // backtest threshold and the 24h event window).
  if (process.argv.includes('--ci')) {
    const prevM = state.mids || {};
    let maxMidMove = 0;
    for (const [k, v] of Object.entries(sig.nextState.mids)) {
      maxMidMove =
        typeof prevM[k] === 'number'
          ? Math.max(maxMidMove, Math.abs(v - prevM[k]))
          : Math.max(maxMidMove, 1); // brand-new ticker counts as material
    }
    const refreshDue = nowTs - (state.lastPersistTs || 0) >= 6 * 3600_000;
    const material = settled.length > 0 || sig.entries.length > 0 || maxMidMove >= 0.005 || refreshDue;
    if (!material) {
      console.log(
        `[paper-run] mode=${mode} cycle=${state.cycle || 0} ci=quiet (maxMidMove=${maxMidMove.toFixed(4)}, entries=0, settled=0) — nothing persisted`
      );
      return;
    }
  }

  // 3) actual demo account snapshot (public sanitized relay; read-only)
  let actual = loadJson(ACTUAL_FILE, null);
  if (!offline) {
    try {
      const summary = await fetchActualAccount();
      actual = {
        schema: 'zencoryx-session-043a4aeb-actual-account-v1',
        fetchedAt: nowTs,
        fetchedIso: new Date(nowTs).toISOString(),
        mode: 'public-relay-read-only',
        source: RELAY_SUMMARY,
        docSources: summary.sources || {},
        environment: summary.environment || '',
        generatedAt: summary.generatedAt || '',
        balance: summary.balance || {},
        counts: summary.counts || {},
        positions: (summary.positions || []).map((p) => ({
          ticker: p.ticker,
          position: p.position,
          marketExposureDollars: p.marketExposureDollars,
          realizedPnlDollars: p.realizedPnlDollars,
          feesPaidDollars: p.feesPaidDollars,
          lastUpdatedTs: p.lastUpdatedTs,
        })),
        note: 'Sanitized public projection of the Kalshi demo account (read-only). No credentials used by this loop.',
      };
      saveJson(ACTUAL_FILE, actual);
    } catch (err) {
      console.warn(`actual-account relay read failed (${err.message}); keeping previous snapshot`);
    }
  }

  const perf = buildPerformance(ledger, nowTs);

  // persist
  const nextState = {
    ...sig.nextState,
    cycle: ledger.cycle,
    lastPersistTs: nowTs,
    openTickers: ledger.trades.filter((t) => t.status === 'open').map((t) => t.ticker),
  };
  saveJson(STATE_FILE, nextState);
  saveJson(LEDGER_FILE, ledger);
  saveJson(PERF_FILE, perf);

  console.log(
    `[paper-run] mode=${mode} cycle=${ledger.cycle} entries=${sig.entries.length} skips=${sig.skips.length} settled=${settled.length} open=${ledger.trades.filter((t) => t.status === 'open').length} closed=${ledger.trades.filter((t) => t.status === 'closed').length} cash=$${ledger.cash}`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
