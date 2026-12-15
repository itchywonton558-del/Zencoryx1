#!/usr/bin/env node
/**
 * session eed557b7 — forward paper/simulated trade loop for the pre-registered
 * H-EED-1 rule (fade the ≥$0.10 swing, entry at the model price, hold to
 * resolution; see scripts/session-eed557b7/HYPOTHESIS.md).
 *
 * What it does each run:
 *  1. Reads the previous state (last observed price per ticker).
 *  2. Reads a market snapshot — live demo REST when reachable, otherwise the
 *     committed snapshot (clearly labelled `offline-snapshot`).
 *  3. Detects NEW ≥$0.10 swings and appends them to forward-alerts.json.
 *  4. Opens paper positions on deduped tickers (1 contract, official taker fee)
 *     and settles them when a recorded result appears — never inferred.
 *  5. Writes the categorized ledger + summary to data/ and the site copy.
 *
 * Optional authenticated demo placement (double-gated, default OFF):
 *   EED_PLACE_DEMO_ORDERS=1 plus KALSHI_DEMO_KEY_ID / KALSHI_DEMO_PRIVATE_KEY.
 *   Signing reuses the audited helpers in scripts/kalshi/demo-trade.mjs.
 *
 * Usage:
 *   node scripts/session-eed557b7/paper-run.mjs [--offline]
 * Env (tests/fixtures):
 *   EED_DATA_DIR=<dir>     redirect state/ledger/alerts outputs
 *   EED_FIXTURES=<dir>     read markets.json/resolutions.json from <dir>
 *   EED_PAPER_NOW=<ms>     pin the clock
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelScore } from '../kalshi/lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_DATA_DIR = path.join(ROOT, 'data/session-eed557b7');
const SITE_DIR = path.join(ROOT, 'docs/session-eed557b7/data');
const API_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2'; // demo ONLY (contains .demo.)
const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
const SWING_THRESHOLD = 0.10;
const MIN_CONTRACTS = 1;

function dataDir() {
  return process.env.EED_DATA_DIR ? path.resolve(process.env.EED_DATA_DIR) : DEFAULT_DATA_DIR;
}
function nowMs() {
  return process.env.EED_PAPER_NOW ? Number(process.env.EED_PAPER_NOW) : Date.now();
}
function readJson(p, dflt) {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return dflt; }
}
function writeJson(p, value) {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(value, null, 2));
}
function feePerContract(price) {
  const p = Number(price);
  if (!(p > 0 && p < 1)) return 0;
  return Math.ceil(0.07 * p * (1 - p) * 10000 - 1e-9) / 10000;
}
function round4(x) { return Math.round(x * 10000) / 10000; }

// ------------------------------------------------------------------ market IO
async function fetchMarkets(fetchImpl = fetch) {
  const res = await fetchImpl(`${API_BASE}/markets?status=open&limit=1000`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`markets HTTP ${res.status}`);
  const json = await res.json();
  return { markets: json.markets || [], source: 'live-demo-rest', sourceUrl: `${API_BASE}/markets?status=open&limit=1000` };
}
function fixtureMarkets(dir) {
  const raw = readJson(path.join(dir, 'markets.json'), null);
  const markets = Array.isArray(raw) ? raw : (raw && raw.markets) || [];
  return { markets, source: 'fixture', sourceUrl: null };
}
async function fetchTracked(tickers, fetchImpl = fetch) {
  if (!tickers.length) return [];
  const out = [];
  for (let i = 0; i < tickers.length; i += 50) {
    const chunk = tickers.slice(i, i + 50);
    const res = await fetchImpl(`${API_BASE}/markets?tickers=${encodeURIComponent(chunk.join(','))}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`tracked markets HTTP ${res.status}`);
    out.push(...((await res.json()).markets || []));
  }
  return out;
}

// ------------------------------------------------------------------ swings
export function detectSwings(markets, prices) {
  // returns new swing alerts given previous last-price state
  const out = [];
  for (const m of markets) {
    if (!m || !m.ticker || !TOPICS.includes(m.topic)) continue;
    // never trade a market with a recorded result (entry must precede settlement)
    if (['yes', 'no'].includes(m.result) || ['finalized', 'settled'].includes(m.status)) continue;
    const raw = m.last_price ?? m.last; // live REST: last_price; committed snapshot: last
    const last = Number(raw);
    if (!Number.isFinite(last) || !(last > 0 && last < 1)) continue;
    const prev = prices[m.ticker];
    if (!prev || !Number.isFinite(prev.last)) continue;
    const delta = round4(last - prev.last);
    if (Math.abs(delta) < SWING_THRESHOLD) continue;
    const direction = delta > 0 ? 'up' : 'down';
    const model = modelScore(last, delta);
    out.push({
      id: `${m.ticker}|last_price|${m.last_price_ts || m.updated_time || ''}|${prev.ts}`,
      ticker: m.ticker, event_ticker: m.event_ticker || null, topic: m.topic,
      title: m.title || null, ts: Math.floor(nowMs() / 1000), iso: new Date(nowMs()).toISOString(),
      basis: 'last_price', from: prev.last, to: last, delta, direction, model,
      kalshi_url: `https://kalshi.com/events/${m.event_ticker || m.ticker}`,
      source_url: `${API_BASE}/markets/${encodeURIComponent(m.ticker)}`,
      loopSource: null, // filled by caller (live-demo-rest | offline-snapshot | fixture)
    });
  }
  return out.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

// ------------------------------------------------------------------ ledger
export function openTrade(alert, now) {
  if (!alert.model || !alert.model.side || !(alert.model.price > 0 && alert.model.price < 1)) return null;
  const entry = round4(alert.model.price);
  const fee = round4(feePerContract(entry));
  return {
    id: `eed-h1|${alert.ticker}|${alert.ts}`,
    strategy: 'eed-consensus-fade',
    strategyLabel: 'H-EED-1 fade (pre-registered)',
    tradeType: 'mean_reversion',
    ticker: alert.ticker, event_ticker: alert.event_ticker, topic: alert.topic,
    title: alert.title, side: alert.model.side,
    entry, fee, contracts: MIN_CONTRACTS,
    ts: alert.ts, iso: alert.iso,
    status: 'open', result: null, payout: null, pnl: null,
    alertId: alert.id, delta: alert.delta, direction: alert.direction,
    modelProb: alert.model.modelProb ?? null, modelEdge: alert.model.edge ?? null,
    openedAt: now, openedIso: new Date(now).toISOString(),
    settledAt: null, settledIso: null,
    mode: 'paper',
    sources: {
      market: `${API_BASE}/markets/${encodeURIComponent(alert.ticker)}`,
      hypothesis: 'scripts/session-eed557b7/HYPOTHESIS.md',
      fee_schedule: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
      docs_market: 'https://docs.kalshi.com/api-reference/market/get-markets',
    },
  };
}
export function settleTrade(trade, result, settlementTs, now) {
  if (!['yes', 'no'].includes(result)) return trade;
  const payout = trade.side === result ? 1 : 0;
  const pnl = round4(payout - trade.entry - trade.fee);
  return {
    ...trade, status: 'settled', result, payout, pnl,
    settlementTs: settlementTs || null,
    settledAt: now, settledIso: new Date(now).toISOString(),
  };
}
export function summarizeLedger(tradeList) {
  const by = (key) => {
    const out = {};
    for (const t of tradeList) {
      const k = t[key] ?? 'unknown';
      const cell = out[k] ||= { n: 0, open: 0, settled: 0, pnl: 0, fees: 0, wins: 0 };
      cell.n++;
      if (t.status === 'settled') { cell.settled++; cell.pnl = round4(cell.pnl + (t.pnl || 0)); if (t.pnl > 0) cell.wins++; }
      else cell.open++;
      cell.fees = round4(cell.fees + (t.fee || 0));
    }
    return out;
  };
  const settled = tradeList.filter((t) => t.status === 'settled');
  const realized = round4(settled.reduce((s, t) => s + (t.pnl || 0), 0));
  return {
    total: tradeList.length, open: tradeList.length - settled.length, settled: settled.length,
    realizedPnl: realized, totalFees: round4(tradeList.reduce((s, t) => s + (t.fee || 0), 0)),
    wins: settled.filter((t) => t.pnl > 0).length,
    losses: settled.filter((t) => t.pnl < 0).length,
    flat: settled.filter((t) => t.pnl === 0).length,
    byStrategy: by('strategy'), byTopic: by('topic'), bySide: by('side'), byStatus: by('status'),
  };
}

// ------------------------------------------------------------------ run once
export async function runOnce(opts = {}) {
  const dir = dataDir();
  const now = nowMs();
  const offline = Boolean(opts.offline);
  const fixtures = process.env.EED_FIXTURES || null;

  const statePath = path.join(dir, 'loop-state.json');
  const alertsPath = path.join(dir, 'forward-alerts.json');
  const ledgerPath = path.join(dir, 'paper-ledger.json');
  const state = readJson(statePath, { version: 1, prices: {}, lastRun: null });
  const alertsDoc = readJson(alertsPath, { version: 1, threshold: SWING_THRESHOLD, alerts: [] });
  const ledgerDoc = readJson(ledgerPath, { version: 1, strategy: 'H-EED-1', trades: [] });

  // 1. market snapshot
  let snap;
  let fetchError = null;
  if (fixtures) snap = fixtureMarkets(fixtures);
  else if (offline) {
    const raw = readJson(path.join(ROOT, 'data/live/markets.json'), []);
    snap = { markets: Array.isArray(raw) ? raw : (raw.markets || []), source: 'offline-snapshot', sourceUrl: 'data/live/markets.json' };
  } else {
    try { snap = await fetchMarkets(opts.fetchImpl || fetch); }
    catch (e) {
      fetchError = String(e.message || e);
      const raw = readJson(path.join(ROOT, 'data/live/markets.json'), []);
      snap = { markets: Array.isArray(raw) ? raw : (raw.markets || []), source: 'offline-snapshot-fallback', sourceUrl: 'data/live/markets.json' };
    }
  }

  // 2. new swings
  const fresh = detectSwings(snap.markets, state.prices);
  for (const a of fresh) a.loopSource = snap.source;
  const seen = new Set(alertsDoc.alerts.map((a) => a.id));
  const added = fresh.filter((a) => !seen.has(a.id));
  alertsDoc.alerts.push(...added);
  alertsDoc.alerts = alertsDoc.alerts.slice(-500);
  alertsDoc.generatedAt = now;
  alertsDoc.generatedIso = new Date(now).toISOString();
  alertsDoc.source = snap.source;

  // 3. open paper positions on new alerts (dedupe: one open/closed position per ticker ever)
  const heldTickers = new Set(ledgerDoc.trades.map((t) => t.ticker));
  const opened = [];
  for (const a of added) {
    if (heldTickers.has(a.ticker)) continue;
    const trade = openTrade(a, now);
    if (!trade) continue;
    ledgerDoc.trades.push(trade);
    heldTickers.add(a.ticker);
    opened.push(trade);
  }

  // 4. settle open trades from recorded results (never inferred)
  const openTrades = ledgerDoc.trades.filter((t) => t.status === 'open');
  const settledNow = [];
  if (openTrades.length) {
    let resultMarkets = [];
    if (fixtures) {
      const raw = readJson(path.join(fixtures, 'resolutions.json'), null);
      const list = Array.isArray(raw) ? raw : (raw && (raw.resolutions || raw.markets)) || [];
      resultMarkets = list;
    } else if (offline) {
      const raw = readJson(path.join(ROOT, 'data/live/resolutions.json'), { resolutions: [] });
      resultMarkets = raw.resolutions || [];
    } else {
      try { resultMarkets = await fetchTracked(openTrades.map((t) => t.ticker), opts.fetchImpl || fetch); }
      catch (e) { fetchError = fetchError || `settlement-fetch: ${String(e.message || e)}`; }
      if (!resultMarkets.length) {
        const raw = readJson(path.join(ROOT, 'data/live/resolutions.json'), { resolutions: [] });
        resultMarkets = raw.resolutions || [];
      }
    }
    const byTicker = new Map(resultMarkets.map((r) => [r.ticker, r]));
    for (const t of openTrades) {
      const r = byTicker.get(t.ticker);
      const result = r ? (r.result ?? null) : (r && ['yes', 'no'].includes(r.status) ? r.status : null);
      if (!['yes', 'no'].includes(result)) continue;
      const settlementTs = r.settlementTs || r.settlement_ts || r.resolved_at || null;
      const idx = ledgerDoc.trades.findIndex((x) => x.id === t.id);
      ledgerDoc.trades[idx] = settleTrade(t, result, settlementTs, now);
      settledNow.push(ledgerDoc.trades[idx]);
    }
  }

  // 5. refresh price state for swing detection
  for (const m of snap.markets) {
    if (!m || !m.ticker || !TOPICS.includes(m.topic)) continue;
    const raw = m.last_price ?? m.last;
    const last = Number(raw);
    if (!Number.isFinite(last) || !(last > 0 && last < 1)) continue;
    state.prices[m.ticker] = { last, ts: Math.floor(now / 1000) };
  }
  const tickers = Object.keys(state.prices);
  if (tickers.length > 3000) {
    for (const k of tickers.slice(0, tickers.length - 3000)) delete state.prices[k];
  }
  state.lastRun = now;
  state.lastRunIso = new Date(now).toISOString();
  state.source = snap.source;
  state.fetchError = fetchError;

  const summary = summarizeLedger(ledgerDoc.trades);
  ledgerDoc.generatedAt = now;
  ledgerDoc.generatedIso = new Date(now).toISOString();
  ledgerDoc.source = snap.source;
  ledgerDoc.summary = summary;
  alertsDoc.summary = { total: alertsDoc.alerts.length, byTopic: countBy(alertsDoc.alerts, 'topic') };

  writeJson(statePath, state);
  writeJson(alertsPath, alertsDoc);
  writeJson(ledgerPath, ledgerDoc);

  // site copies (best-effort mirror; skipped in test/fixture mode)
  if (!process.env.EED_DATA_DIR) {
    try {
      mkdirSync(SITE_DIR, { recursive: true });
      writeJson(path.join(SITE_DIR, 'forward-alerts.json'), alertsDoc);
      writeJson(path.join(SITE_DIR, 'paper-ledger.json'), ledgerDoc);
      writeJson(path.join(SITE_DIR, 'loop-state.json'), { lastRun: state.lastRun, lastRunIso: state.lastRunIso, source: state.source, fetchError: state.fetchError, pricesTracked: tickers.length });
    } catch { /* site mirror best-effort */ }
  }

  return { source: snap.source, fetchError, swingsDetected: fresh.length, swingsAdded: added.length, opened: opened.length, settled: settledNow.length, summary, alerts: alertsDoc.alerts, trades: ledgerDoc.trades };
}
function countBy(list, key) {
  const out = {};
  for (const x of list) { const k = x[key] ?? 'unknown'; out[k] = (out[k] || 0) + 1; }
  return out;
}

// ------------------------------------------------------------------ optional demo placement
export async function placeDemoOrder(trade) {
  // Double-gated: explicit env + credentials. Imports audited helpers (read-only use).
  if (process.env.EED_PLACE_DEMO_ORDERS !== '1') return { placed: false, reason: 'placement-not-enabled' };
  const keyId = process.env.KALSHI_DEMO_KEY_ID || '';
  const pemRaw = process.env.KALSHI_DEMO_PRIVATE_KEY || '';
  if (!keyId || !pemRaw) return { placed: false, reason: 'credentials-not-configured' };
  const { signHeaders, buildOrderPayload, newClientOrderId } = await import('../kalshi/demo-trade.mjs');
  const pem = pemRaw.includes('\\n') ? pemRaw.replace(/\\n/g, '\n') : pemRaw;
  const bookSide = trade.side === 'yes' ? 'bid' : 'ask';
  const yesPrice = trade.side === 'yes' ? trade.entry : round4(1 - trade.entry);
  const clientOrderId = newClientOrderId('eed');
  const payload = buildOrderPayload({ ticker: trade.ticker, bookSide, yesPrice, count: trade.contracts, clientOrderId });
  const headers = signHeaders({ method: 'POST', path: '/portfolio/events/orders', keyId, pem, nowMs: Date.now() });
  const res = await fetch(`${API_BASE}/portfolio/events/orders`, { method: 'POST', headers, body: JSON.stringify(payload) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* raw */ }
  return {
    placed: true, httpStatus: res.status,
    orderId: json && json.order_id ? json.order_id : null,
    fillCount: json && json.fill_count != null ? json.fill_count : null,
    error: json && (json.message || json.code) ? String(json.message || json.code).slice(0, 200) : (res.ok ? null : text.slice(0, 200)),
    clientOrderId, // safe: not key material
  };
}

// ------------------------------------------------------------------ CLI
async function main() {
  const args = process.argv.slice(2);
  const offline = args.includes('--offline');
  const out = await runOnce({ offline });
  console.log(`[paper-run] source=${out.source} swings=+${out.swingsAdded} opened=${out.opened} settled=${out.settled} ledger=${out.trades.length} (open ${out.summary.open} / settled ${out.summary.settled}, realized $${out.summary.realizedPnl})`);
  if (out.fetchError) console.log(`[paper-run] fetch note: ${out.fetchError}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((e) => { console.error('[paper-run] fatal:', e.message || e); process.exit(1); });
}
