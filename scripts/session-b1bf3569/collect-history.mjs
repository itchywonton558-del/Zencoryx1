#!/usr/bin/env node
// Session b1bf3569 — research dataset collector (public DEMO data, unauthenticated GET only).
// Writes data/session-b1bf3569/research/dataset.json.gz + dataset-manifest.json.
// The frozen rules in hypotheses.json are NOT evaluated here.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import {
  compactCandle, isEligibleMarket, isoNow, normalizeBook, num, round, siteCategories, walkBook, qtyForNotional,
} from './lib/core.mjs';
import { candles, corporateActions, createPublicClient, fundingHistory, listMarkets, orderbooks, riskParameters, schedules } from './lib/http.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const OUT = path.join(ROOT, 'data/session-b1bf3569/research');
const REG = JSON.parse(await readFile(path.join(ROOT, 'scripts/session-b1bf3569/hypotheses.json'), 'utf8'));
const regSha = createHash('sha256').update(await readFile(path.join(ROOT, 'scripts/session-b1bf3569/hypotheses.json'))).digest('hex');

const c = createPublicClient({ minGapMs: 240 });
const now = Math.floor(Date.now() / 1000);
const start = REG.bars.history_start_ts;
const NOTIONAL = REG.execution_model.notional_per_leg_usd;

const all = await listMarkets(c);
const eligible = all.filter(isEligibleMarket).sort((a, b) => a.ticker.localeCompare(b.ticker));
console.log(`markets: ${all.length} listed, ${eligible.length} eligible`);

const KEEP = ['ticker', 'title', 'asset_class', 'underlying_ticker', 'contract_size', 'underlying_multiplier', 'reporting_contract_size',
  'tick_size', 'minimum_quantity', 'fractional_trading_enabled', 'funding_cap', 'funding_deadband', 'funding_limit_unit',
  'leverage_estimate', 'status', 'market_version', 'exchange_index'];
const markets = {};
for (const m of eligible) {
  const row = {}; for (const k of KEEP) row[k] = m[k] ?? null;
  row.categories = siteCategories(m);
  row.snapshot = {
    bid: num(m.bid), ask: num(m.ask), price: num(m.price),
    reference_price: num(m.reference_price?.price), settlement_mark_price: num(m.settlement_mark_price?.price),
    volume_24h_notional: num(m.volume_24h_notional_value_dollars), open_interest_notional: num(m.open_interest_notional_value_dollars),
    schedule_is_null: m.schedule === null || m.schedule === undefined,
  };
  markets[m.ticker] = row;
}

// 1) Hourly candles
const bars = {}; const barErrors = {};
let i = 0;
for (const m of eligible) {
  i += 1;
  try {
    const cs = await candles(c, m.ticker, start, now, REG.bars.interval_minutes);
    bars[m.ticker] = cs.map(compactCandle);
  } catch (err) {
    barErrors[m.ticker] = String(err.message).slice(0, 160);
    bars[m.ticker] = [];
  }
  if (i % 20 === 0) console.log(`candles ${i}/${eligible.length} (requests ${c.stats.requests}, 429s ${c.stats.http429})`);
}

// 2) Funding prints for every market, fetched in 7-day windows (the endpoint has no cursor).
const funding = {}; let fundingRows = 0; const fundingWindows = [];
for (let s = start; s < now; s += 7 * 86400) {
  const e = Math.min(now, s + 7 * 86400);
  const rows = await fundingHistory(c, { startTs: s, endTs: e });
  fundingWindows.push({ start_ts: s, end_ts: e, rows: rows.length });
  for (const r of rows) {
    if (!markets[r.market_ticker]) continue;
    const t = Math.floor(Date.parse(r.funding_time) / 1000);
    (funding[r.market_ticker] ||= []).push([t, r.funding_rate, num(r.mark_price)]);
    fundingRows += 1;
  }
}
for (const k of Object.keys(funding)) {
  const seen = new Set();
  funding[k] = funding[k].filter((x) => (seen.has(x[0]) ? false : seen.add(x[0]))).sort((a, b) => a[0] - b[0]);
}
// Cross-check the windowed all-market pull against per-ticker pulls for three markets.
const crossCheck = {};
for (const t of ['KXBTCPERP1', 'KXAAPLPERP1', 'KXWTIFUTURE1']) {
  if (!markets[t]) continue;
  const rows = await fundingHistory(c, { ticker: t, startTs: start, endTs: now });
  crossCheck[t] = { per_ticker_rows: rows.length, windowed_rows: (funding[t] || []).length };
}

// 3) Order books → depth-walk impact for one research-sized taker order.
const impact = {}; const books = await orderbooks(c, eligible.map((m) => m.ticker));
for (const m of eligible) {
  const b = normalizeBook(books[m.ticker]);
  const ba = b.asks[0]?.[0]; const bb = b.bids[0]?.[0];
  if (!(ba > 0) || !(bb > 0) || !(ba > bb)) { impact[m.ticker] = { ok: false }; continue; }
  const q = qtyForNotional(m, NOTIONAL, (ba + bb) / 2);
  const buy = walkBook(b, 'buy', q, 0.05); const sell = walkBook(b, 'sell', q, 0.05);
  const full = buy.filled >= q - 1e-9 && sell.filled >= q - 1e-9;
  impact[m.ticker] = {
    ok: full, qty: q, best_bid: bb, best_ask: ba, spread_bps: round((ba - bb) / ((ba + bb) / 2) * 1e4, 2),
    buy_slip_bps: buy.slipBps, sell_slip_bps: sell.slipBps,
    impact_bps: full ? round(Math.min(100, (buy.slipBps + sell.slipBps) / 2), 2) : 100,
    ask_levels: b.asks.length, bid_levels: b.bids.length,
  };
}

// 4) Context used for charts and the events register.
let risk = null; let corp = []; let sched = {};
try { risk = await riskParameters(c); } catch (e) { risk = { error: String(e.message).slice(0, 120) }; }
try { corp = await corporateActions(c); } catch (e) { corp = [{ error: String(e.message).slice(0, 120) }]; }
try { sched = await schedules(c, eligible.map((m) => m.ticker)); } catch (e) { sched = { error: String(e.message).slice(0, 120) }; }

const dataset = {
  session: 'b1bf3569', generated_at: isoNow(), source: c.base, registry_sha256: regSha,
  start_ts: start, end_ts: now, interval_minutes: REG.bars.interval_minutes,
  bar_columns: ['end_period_ts', 'bid_open', 'ask_open', 'bid_close', 'ask_close', 'last_close', 'volume_notional_usd'],
  funding_columns: ['funding_time_s', 'funding_rate', 'mark_price'],
  markets, bars, funding, impact,
  risk_parameters: risk, corporate_actions: corp, schedules: sched,
};
await mkdir(OUT, { recursive: true });
const raw = Buffer.from(JSON.stringify(dataset));
const gz = gzipSync(raw, { level: 9 });
await writeFile(path.join(OUT, 'dataset.json.gz'), gz);

const counts = Object.values(bars).map((b) => b.length);
const manifest = {
  session: 'b1bf3569', generated_at: dataset.generated_at, source: c.base,
  registry_sha256: regSha, registry_frozen_at: REG.frozen_at,
  run: { id: process.env.GITHUB_RUN_ID || null, sha: process.env.GITHUB_SHA || null, ref: process.env.GITHUB_REF_NAME || null },
  window: { start_ts: start, end_ts: now, start_iso: new Date(start * 1000).toISOString(), end_iso: new Date(now * 1000).toISOString() },
  markets_listed: all.length, markets_eligible: eligible.length,
  by_asset_class: eligible.reduce((a, m) => { a[m.asset_class] = (a[m.asset_class] || 0) + 1; return a; }, {}),
  bars_total: counts.reduce((a, b) => a + b, 0), bars_min: Math.min(...counts), bars_max: Math.max(...counts),
  markets_with_no_bars: Object.entries(bars).filter(([, b]) => !b.length).map(([t]) => t),
  bar_errors: barErrors,
  funding_rows: fundingRows, funding_markets: Object.keys(funding).length, funding_windows: fundingWindows, funding_cross_check: crossCheck,
  impact_ok: Object.values(impact).filter((x) => x.ok).length, impact_not_fillable: Object.entries(impact).filter(([, x]) => !x.ok).map(([t]) => t),
  corporate_actions: Array.isArray(corp) ? corp.length : 0,
  requests: c.stats,
  file: { path: 'data/session-b1bf3569/research/dataset.json.gz', bytes_gz: gz.length, bytes_raw: raw.length, sha256_gz: createHash('sha256').update(gz).digest('hex') },
  note: 'Public unauthenticated GET requests to the Kalshi DEMO host only. Demo prices need not reflect real markets.',
};
await writeFile(path.join(OUT, 'dataset-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({ eligible: eligible.length, bars_total: manifest.bars_total, funding_rows: fundingRows, gz: gz.length, requests: c.stats.requests, http429: c.stats.http429 }));
